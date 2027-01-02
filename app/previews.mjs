// 3D preview pages. A preview is a snapshot of a model in a few formats, in .previews/<id>/, deleted after a day.
// mcp.mjs makes them; gateway.mjs shows them at a signed link.
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

export const LIFE = 24 * 3600, MAX_KEPT = 200, MAX_BYTES = 500 * 1024 * 1024; // whichever comes first; the oldest go
export const signedText = (exp, id) => `preview\n${exp}\n${id}`;
// name on disk -> what it is. STEP is left out for very detailed models, where the file would be enormous.
export const FILES = { "model.glb": "model/gltf-binary", "model.usdz": "model/vnd.usdz+zip", "model.stl": "model/stl", "model.3mf": "model/3mf", "model.step": "model/step" };
const STEP_LIMIT = 20_000, LOADS = /\.(glb|gltf|stl|obj|3mf|ply|off|usda|usdz|dae|amf|x3d|wrl|vox)$/i;

export const TOOL = {
  name: "show_3d",
  description: "Show the model in this chat, or a file, as interactive 3D: rotate, zoom, dimensions, AR, downloads. Apps that support it show the 3D view in the chat; it also returns a link that works in any phone or computer browser for up to 24 hours. Use it whenever the user wants to see or show a model. Always give the user the link too, because their app may not display the view.",
  inputSchema: { type: "object", properties: { title: { type: "string", description: "Short title for the page, e.g. Wall bracket" }, path: { type: "string", description: "Optional file from list_files. Default: the model in this chat" } } },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
};

// The same viewer inside the chat, for apps that support MCP Apps (modelcontextprotocol.io/docs/extensions/apps).
export function createView(publicUrl) {
  const at = f => readFileSync(new URL(`./viewer/${f}`, import.meta.url), "utf8");
  const v = createHash("sha256").update(["page.html", "viewer.js", "viewer.css"].map(at).join()).digest("hex").slice(0, 8); // a new name when the viewer changes, as apps cache it
  const uri = `ui://plinth/viewer-${v}.html`, mimeType = "text/html;profile=mcp-app", _meta = { ui: { prefersBorder: true, csp: { resourceDomains: [publicUrl], connectDomains: [publicUrl] } } };
  const text = at("page.html").replaceAll('="/viewer/', `="${publicUrl}/viewer/`).replaceAll(/\.(js|css)"/g, `.$1?v=${v}"`).replaceAll("@TITLE@", "3D model").replace("@FILES@", "").replace("<body>", `<body class="chat" data-home="${publicUrl}">`);
  return { tool: { ...TOOL, _meta: { ui: { resourceUri: uri }, "ui/resourceUri": uri } }, listing: { uri, name: "3D viewer", mimeType, _meta }, read: wanted => wanted === uri ? { contents: [{ uri, mimeType, text, _meta }] } : null };
}

// Loads a file from the work folder into a Sculta program. Returns its path.
export const createOpenFile = ({ work, confine }) => async (modeler, path) => {
  if (typeof path !== "string" || !path) throw Error("path must be a file from list_files");
  const rel = relative(work, confine(path));
  if (!LOADS.test(rel)) throw Error(/\.ste?p$/i.test(rel) ? "STEP files can't be used here directly. Use the model in its chat or project, or its GLB or STL" : "this kind of file can't be shown in 3D");
  if (/["\\\n\r]/.test(rel)) throw Error("rename the file without quotes or backslashes first");
  // Most of these formats have no unit, and millimetres is the usual one. The ones that do have a unit are converted.
  const r = await modeler.ask("tools/call", { name: "eval", arguments: { code: `units("mm")\nmodel = load("${rel}")`, strict: false } }); if (r.error) throw Error(r.error.message);
  const said = r.result.content[0].text; if (!/^OK \[/.test(said)) throw Error(said.replace(/^ERR: /, "").slice(0, 300));
  return rel;
};

export function createPreviews({ work, confine, sign, publicUrl, newModeler, openFile, inTurn }) {
  const HOME = join(work, ".previews"), ids = () => { try { return readdirSync(HOME); } catch { return []; } };
  const age = id => { try { return Date.now() - statSync(join(HOME, id)).mtimeMs; } catch { return Infinity; } };
  const drop = id => rmSync(join(HOME, id), { recursive: true, force: true });
  function clean() {
    const left = ids().filter(id => age(id) > LIFE * 1000 ? drop(id) : true).sort((a, b) => age(a) - age(b));
    const weight = id => { try { return readdirSync(join(HOME, id)).reduce((n, f) => n + statSync(join(HOME, id, f)).size, 0); } catch { return 0; } };
    let total = 0; left.forEach((id, i) => { total += weight(id); if (i >= MAX_KEPT - 1 || total > MAX_BYTES) drop(id); });
  }
  setInterval(() => ids().forEach(id => age(id) > LIFE * 1000 && drop(id)), 600_000).unref();
  const call = async (modeler, name, args) => { const r = await modeler.ask("tools/call", { name, arguments: args }); if (r.error) throw Error(r.error.message); return r.result; };

  // Shows a GLB exactly as it is, movement and textures included. Sculta would keep neither.
  function fromGlb(bytes, title) {
    const id = randomBytes(12).toString("hex"), exp = Math.floor(Date.now() / 1000) + LIFE;
    clean(); mkdirSync(join(HOME, id), { recursive: true }); writeFileSync(join(HOME, id, "model.glb"), bytes); writeFileSync(join(HOME, id, "title.txt"), title.slice(0, 80));
    return `${publicUrl}/preview/${exp}/${sign(signedText(exp, id))}/${id}/`;
  }
  // A GLB file that moves or has textures of its own.
  function lively(path) {
    const file = confine(path), info = statSync(file, { throwIfNoEntry: false });
    if (!info?.isFile() || info.size > 60 * 1024 * 1024 || info.size < 20) return null;
    const bytes = readFileSync(file), size = bytes.readUInt32LE(12);
    if (bytes.readUInt32LE(0) !== 0x46546c67 || size > 8 * 1024 * 1024) return null;
    try { const j = JSON.parse(bytes.subarray(20, 20 + size)); return j.animations?.length || j.images?.length ? bytes : null; } catch { return null; }
  }

  // A file needs a Sculta program of its own, so those wait their turn.
  const show = async (args, scene) => {
    if (typeof args.path === "string" && /\.glb$/i.test(args.path)) {
      const bytes = lively(args.path);
      if (bytes) {
        const name = String(args.title ?? "").trim().slice(0, 80) || args.path.replace(/^.*\//, "").replace(/\.\w+$/, ""), link = fromGlb(bytes, name);
        return Object.assign([{ type: "text", text: `${link}\n\n3D view of '${name}'. Give the user this link: it opens in any browser for up to 24 hours, and plays any movement. Anyone with the link can see this model.` }], { structured: { link, title: name } });
      }
    }
    return args.path === undefined ? preview(args, scene) : inTurn(() => preview(args, scene));
  };
  return Object.assign(show, { fromGlb });

  async function preview({ title, path }, scene) {
    if (title !== undefined && (typeof title !== "string" || title.length > 80)) throw Error("titles can have up to 80 characters");
    let modeler = null, own = null, name = title?.trim();
    if (path !== undefined) {
      own = modeler = newModeler(); const rel = await openFile(own, path).catch(e => { own.stop(); throw e; });
      name ||= rel.replace(/^.*\//, "").replace(/\.\w+$/, "");
    } else modeler = scene.modeler();
    const id = randomBytes(12).toString("hex"), dir = join(HOME, id);
    try {
      const facts = (await call(modeler, "inspect", {})).content[0].text;
      if (/^OK \[[\d.]+ms\] parts=0/.test(facts)) throw Error("there is nothing to preview: this chat has no model yet. Open a project, or give a file path");
      clean(); mkdirSync(dir, { recursive: true });
      const faces = [...facts.matchAll(/ F=(\d+)/g)].reduce((n, m) => n + Number(m[1]), 0);
      for (const f of Object.keys(FILES)) {
        if (f === "model.step" && faces > STEP_LIMIT) continue;
        const r = await call(modeler, "export", { path: `.previews/${id}/${f}`, scene: true });
        if (f === "model.glb" && !statSync(join(dir, f), { throwIfNoEntry: false })) throw Error(r.content[0].text.replace(/^ERR: /, "").slice(0, 300));
      }
      const image = (await call(modeler, "export", { path: `.previews/${id}/image.png`, scene: true, size: 512 })).content.filter(c => c.type === "image");
      name ||= "3D model"; writeFileSync(join(dir, "title.txt"), name);
      const exp = Math.floor(Date.now() / 1000) + LIFE;
      const link = `${publicUrl}/preview/${exp}/${sign(signedText(exp, id))}/${id}/`;
      return Object.assign([{ type: "text", text: `${link}\n\n3D preview of '${name}'. Give the user this link: it opens in any browser, also on a phone, for up to 24 hours. Anyone with the link can see this model. It's a snapshot, so show it again after changes.` }, ...image], { structured: { link, title: name } });
    } catch (e) { drop(id); throw e; } finally { own?.stop(); }
  }
}
