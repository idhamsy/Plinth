// Two optional tools: render_photo (Jolteon) and make_label (Clipen), installed with --with-photos and --with-labels.
//
// Neither program can be told to stay in one folder, so Plinth does that: it picks every output path itself, runs the
// programs inside the work folder, and refuses scripts that point anywhere else (see guard).
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { deflate, inflate } from "node:zlib";

const HIDDEN = ".photos", DAY = 24 * 3600, MAX_SCRIPT = 20_000, MAX_MODEL = 50 * 1024 * 1024, MAX_JSON = 8 * 1024 * 1024, MAX_PARTS = 5000, MAX_KEPT = 200, MAX_BYTES = 300 * 1024 * 1024;
const pack = promisify(deflate), unpack = promisify(inflate);
const FONT = fileURLToPath(new URL("./fonts/label.ttf", import.meta.url)), LETTERS = new Set(readFileSync(new URL("./fonts/label.txt", import.meta.url), "utf8"));
// Where the "still working" note for a photo is kept. gateway.mjs shows a waiting page when it finds one.
export const noteFor = rel => `${HIDDEN}/note-${createHash("sha256").update(rel).digest("hex").slice(0, 24)}`;

const LOOKS = { green: ["(0.10,0.16,0.13)", -1, 1], cream: ["(0.82,0.80,0.76)", -0.2, 1], warm: ["(0.80,0.56,0.32)", -0.5, 1], dark: ["(0.03,0.032,0.036)", -1.2, 1], white: ["(0.96,0.96,0.96)", 0.3, 0] };
const VIEWS = { front: [-14, 9], left: [-62, 12], right: [62, 12], back: [166, 9], above: [-28, 42] };
const SHAPES = { portrait: [[480, 600], [1080, 1350]], square: [[540, 540], [1200, 1200]], wide: [[680, 454], [1500, 1000]] };

const PHOTO = {
  name: "render_photo",
  description: "Make a realistic studio photo of the model in this chat, or of a GLB or other 3D file, for product pictures and mockups. Glass, liquids and labels are handled for you. Start with quality 'preview' (small, seconds to a minute) and show it. Use 'full' only when the user is happy with it: it runs in the background for 1 to 10 minutes and returns a link straight away. Each answer includes the script it used; to change light, materials or camera beyond the options, edit that script and send it back as `script`.",
  inputSchema: { type: "object", properties: {
    path: { type: "string", description: "Optional 3D file from list_files. Default: the model in this chat" },
    background: { type: "string", description: `${Object.keys(LOOKS).join(", ")}, or a colour like #1f4d3a. Default cream` },
    view: { type: "string", enum: Object.keys(VIEWS), description: "Default front, or above for flat things" },
    shape: { type: "string", enum: Object.keys(SHAPES), description: "Default portrait" },
    quality: { type: "string", enum: ["preview", "full"], description: "Default preview" },
    hide: { type: "array", items: { type: "string" }, description: "Names of parts to leave out" },
    name: { type: "string", description: "File name for a full photo, e.g. massage-oil-green" },
    script: { type: "string", description: "Advanced: a complete Jolteon script. Use import(\"@model\") for the model, and res=@res, spp=@spp for the quality setting. Other files must be in the work folder" },
    check: { type: "string", description: "Only ask whether a full photo is ready: the file name from the earlier answer" } } },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
};
const LABEL = {
  name: "make_label",
  description: "Design a flat label, sticker, tag or sign and save it at real size as SVG, PDF and DXF (print shops, laser and vinyl cutters), with a preview picture. Text is fitted and turned into outlines. For logos or other artwork, send a Clipen script instead. Ask for the size in millimetres if the user hasn't given it.",
  inputSchema: { type: "object", properties: {
    title: { type: "string", description: "Main text. A line break starts a new line" },
    top: { type: "string", description: "Small text above the title" },
    bottom: { type: "string", description: "Small text below the title, e.g. 60 ml. Can have line breaks" },
    width_mm: { type: "number" }, height_mm: { type: "number" },
    shape: { type: "string", enum: ["rounded", "pill", "rectangle", "oval"], description: "Default rounded" },
    background: { type: "string", description: "Colour like #e9dfc4" }, color: { type: "string", description: "Main colour for the band and text, like #0b5a35" },
    band: { type: "boolean", description: "Put the title on a coloured band. Default true" },
    name: { type: "string", description: "File name, e.g. massage-oil-label" },
    script: { type: "string", description: "Advanced: a complete Clipen script instead of the fields above. Start with artboard(w=, h=, units=\"mm\"). font(\"@font\") is a clean sans-serif; other files must be in the work folder" } } },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
};

// Scripts can open files by name, so nothing in one may lead out of the work folder. A "/" is only allowed as a
// division sign. That holds wherever it stands, so no quote or comment can hide a path from this check.
export function guard(script) {
  if (typeof script !== "string" || !script.trim()) throw Error("the script is empty");
  if (script.length > MAX_SCRIPT) throw Error("scripts can have up to 20,000 characters");
  if (/[\\\0]/.test(script)) throw Error("scripts can't contain backslashes");
  if (script.includes("..")) throw Error("scripts can't contain '..': files must be in the work folder");
  if (/(^|[^\s\w)\]])\s*\//.test(script)) throw Error("scripts can't contain paths that start with '/', or comments with '//' (use #). Files must be in the work folder");
  if (/\.(blend|gltf|usd[acz]?)\b/i.test(script)) throw Error("scripts can't load .blend, .gltf or .usd files. Use GLB, STL or OBJ");
  return script;
}
// 3D files can name other files, so photos only get the model that Plinth has cleaned.
function guardPhoto(script) {
  guard(script);
  if (/\b(import|load)\b(?!\s*\(\s*"@model"\s*[,)])/i.test(script)) throw Error('photo scripts can only load import("@model"). Choose the file with path');
  if (/\bres\s*=(?!\s*(@res|\(\s*\d+\s*,\s*\d+\s*\)))/.test(script) || /\brender\s*\([^]*?\b[wh]\s*=/.test(script)) throw Error("set the size with res=@res or res=(800,600)");
  return script;
}

const pick = (value, options, other, what) => { if (value === undefined) return other; if (!Object.hasOwn(options, value)) throw Error(`${what} must be one of: ${Object.keys(options).join(", ")}`); return value; };
const hex = (v, other, what) => { if (v === undefined) return other; if (typeof v !== "string" || !/^#[0-9a-f]{6}$/i.test(v)) throw Error(`${what} must be a colour like #1f4d3a`); return v; };
const linear = h => `(${[1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (0.6 * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).toFixed(4)).join(",")})`;

// Both programs write PNGs with little or no compression, which is too big to put in a chat.
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const sizeOf = png => png.length > 33 && png.toString("latin1", 12, 16) === "IHDR" ? [png.readUInt32BE(16), png.readUInt32BE(20)] : [0, 0];
async function picture(png) {
  const [w, h] = sizeOf(png); if (!w || w * h > 1_100_000) return [];
  const data = [], keep = [];
  for (let i = 8; i + 12 <= png.length;) { const size = png.readUInt32BE(i), type = png.toString("latin1", i + 4, i + 8), body = png.subarray(i + 8, i + 8 + size); if (type === "IDAT") data.push(body); else if (type === "IHDR") keep.push([type, body]); i += size + 12; }
  const chunk = ([type, body]) => { const b = Buffer.alloc(body.length + 12); b.writeUInt32BE(body.length, 0); b.write(type, 4, "latin1"); body.copy(b, 8); let c = 0xffffffff; for (const x of b.subarray(4, -4)) c = CRC[(c ^ x) & 255] ^ (c >>> 8); b.writeUInt32BE((c ^ 0xffffffff) >>> 0, b.length - 4); return b; };
  const tight = await pack(await unpack(Buffer.concat(data), { maxOutputLength: 10_000_000 }), { level: 9 });
  const small = Buffer.concat([png.subarray(0, 8), ...[...keep, ["IDAT", tight], ["IEND", Buffer.alloc(0)]].map(chunk)]);
  return small.length < 1_000_000 ? [{ type: "image", data: small.toString("base64"), mimeType: "image/png" }] : [];
}

// Clipen's DXF files lack parts that strict readers need, and the unit. This writes the same outlines (within 0.05 units)
// as DXF R12, which nearly every laser and vinyl cutter reads.
function plainDxf(dxf, unit) {
  const raw = dxf.split(/\r?\n/), items = []; for (let i = 0; i + 1 < raw.length; i += 2) { const code = raw[i].trim(), value = raw[i + 1]; code === "0" ? items.push([value.trim(), []]) : items.at(-1)?.[1].push([code, value]); }
  const out = ["0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1009", "9", "$INSUNITS", "70", String(unit), "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES"];
  for (const [kind, pairs] of items) {
    const get = c => pairs.find(p => p[0] === c)?.[1] ?? "0", layer = get("8");
    if (["CIRCLE", "ARC", "LINE"].includes(kind)) out.push("0", kind, ...pairs.flat());
    if (kind !== "LWPOLYLINE") continue;
    out.push("0", "POLYLINE", "8", layer, "66", "1", "70", get("70"));
    pairs.forEach(([c, x], i) => { if (c === "10") out.push("0", "VERTEX", "8", layer, "10", x, "20", pairs[i + 1][1]); });
    out.push("0", "SEQEND", "8", layer);
  }
  return [...out, "0", "ENDSEC", "0", "EOF", ""].join("\n");
}

// Read a GLB and write a clean one: one description, one block of data, no private notes (Jolteon follows file paths in
// those) and no links to other files. Nothing else from the original reaches Jolteon.
export function openGlb(bytes) {
  const bad = why => { throw Error(`this GLB can't be used: ${why}`); };
  if (bytes.length < 20 || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) bad("it's damaged or not a GLB");
  const chunks = []; for (let i = 12; i < bytes.length;) { if (i + 8 > bytes.length) bad("it's damaged"); const size = bytes.readUInt32LE(i), next = i + 8 + size; if (next > bytes.length) bad("it's damaged"); chunks.push([bytes.readUInt32LE(i + 4), bytes.subarray(i + 8, next)]); i = next; }
  if (chunks[0]?.[0] !== 0x4e4f534a || chunks.length > 2 || (chunks[1] && chunks[1][0] !== 0x004e4942)) bad("it has unexpected contents");
  if (chunks[0][1].length > MAX_JSON) bad("it has too many parts");
  const json = JSON.parse(chunks[0][1], (k, v) => k === "extras" ? undefined : k === "uri" && !(typeof v === "string" && v.startsWith("data:")) ? bad("it needs other files. Export it as one self-contained file") : v), data = chunks[1]?.[1];
  if (!json || typeof json !== "object" || (json.nodes?.length ?? 0) > MAX_PARTS || (json.meshes?.length ?? 0) > MAX_PARTS) bad("it has too many parts");
  const nodes = json.nodes ?? [], still = nodes.every(n => !n.matrix && !n.rotation && !n.translation && !n.scale);
  if (nodes.reduce((n, x) => n + (json.meshes?.[x.mesh]?.primitives?.length ?? 0), 0) > MAX_PARTS * 4) bad("it has too many parts");
  const parts = nodes.flatMap(n => {
    const mesh = json.meshes?.[n.mesh]; if (!mesh) return [];
    const boxes = mesh.primitives.map(p => json.accessors?.[p.attributes.POSITION]).filter(a => a?.min && a?.max), m = json.materials?.[mesh.primitives[0].material] ?? {};
    if (!boxes.length) return [];
    const base = m.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1], low = [0, 1, 2].map(i => Math.min(...boxes.map(b => b.min[i]))), high = [0, 1, 2].map(i => Math.max(...boxes.map(b => b.max[i])));
    return [{ n, name: n.name ?? mesh.name ?? "", low, high, base, clear: (m.extensions?.KHR_materials_transmission?.transmissionFactor ?? 0) > 0 || (m.alphaMode === "BLEND" && base[3] < 0.9) }];
  });
  return { parts, still, without(gone) {
    for (const p of gone) delete p.n.mesh;
    const even = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4, fill)]), word = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
    const text = even(Buffer.from(JSON.stringify(json)), 32), rest = data ? even(data, 0) : null, body = [word(text.length, 0x4e4f534a), text, ...(rest ? [word(rest.length, 0x004e4942), rest] : [])];
    return Buffer.concat([word(0x46546c67, 2, 12 + body.reduce((n, b) => n + b.length, 0)), ...body]);
  } };
}

// Clear parts come out dull or dark by default. Find the glass, what's inside it, and labels seen from behind.
// Sizes here are glTF's: x right, y up, z towards the front.
function arrange({ parts, still }, turn) {
  const size = p => p.high.map((h, i) => h - p.low[i]), volume = p => size(p).reduce((a, b) => a * b, 1), mid = p => p.low.map((l, i) => (l + p.high[i]) / 2);
  const count = new Map(); for (const p of parts) count.set(p.name, (count.get(p.name) ?? 0) + 1);
  const clear = still ? parts.filter(p => p.clear && /^[A-Za-z]\w{0,60}$/.test(p.name) && count.get(p.name) === 1).slice(0, 50) : [];
  const glass = clear.sort((a, b) => volume(b) - volume(a))[0]; if (!glass) return { lines: [], gone: [] };
  const slack = Math.max(...size(glass)) * 0.02, fits = (p, axes) => axes.every(i => p.low[i] >= glass.low[i] - slack && p.high[i] <= glass.high[i] + slack);
  // A thin panel on a side of the glass that faces away from the camera.
  const away = [-Math.sin(turn), 0, -Math.cos(turn)], behind = p => {
    const s = size(p), flat = s.indexOf(Math.min(...s)), off = mid(p)[flat] - mid(glass)[flat], deep = size(glass)[flat] / 2;
    return s[flat] < deep * 0.4 && Math.abs(off) > deep * 0.5 && Math.sign(off) * away[flat] > 0.1;
  };
  const gone = parts.filter(p => p !== glass && fits(p, [0, 1, 2]) && behind(p));
  const lines = [`${glass.name} | mat("clear_glass", base=(0.98,0.995,0.985), metallic=0, rough=0.02, trans=1.0, ior=1.5)`];
  clear.filter(p => p !== glass && !gone.includes(p) && fits(p, [0, 1, 2])).forEach((p, i) => {
    const top = Math.max(...p.base.slice(0, 3), 0.01), c = p.base.slice(0, 3).map(x => 0.8 * (x / top) ** 0.65), list = k => c.map(x => (x * k).toFixed(3)).join(",");
    lines.push(`${p.name} | mat("liquid_${i}", base=(${list(1)}), metallic=0, rough=0.12, trans=0, ior=1.33, coat=1, emission=(${list(0.25)}))`);
  });
  return { lines, gone };
}

export function createStudio({ work, confine, link, newModeler, openFile, inTurn, env, log }) {
  const DIR = process.env.EXTRAS_DIR ?? "/opt/plinth/extras", wanted = (process.env.EXTRAS ?? "").split(",");
  const bins = Object.fromEntries(JSON.parse(readFileSync(new URL("./extras.json", import.meta.url))).map(x => [x.extra, join(DIR, `${x.name}-${x.rev}`, x.bin)]));
  const on = x => { if (!wanted.includes(x)) return false; if (existsSync(bins[x])) return true; log(`${x} is switched on but not installed; run the installer again`); return false; };
  const HOME = join(work, HIDDEN), call = async (m, name, args) => { const r = await m.ask("tools/call", { name, arguments: args }); if (r.error) throw Error(r.error.message); return r.result.content[0].text; };
  const age = f => { try { return Date.now() - statSync(join(HOME, f)).mtimeMs; } catch { return Infinity; } }, all = () => { try { return readdirSync(HOME); } catch { return []; } };
  const drop = f => rmSync(join(HOME, f), { recursive: true, force: true });
  all().filter(f => !f.endsWith(".png")).forEach(drop); // left over from before a restart
  const bytesOf = f => { try { return statSync(join(HOME, f)).size; } catch { return 0; } };
  const clean = () => { let total = 0; all().filter(f => age(f) > DAY * 1000).forEach(drop); all().filter(f => f.endsWith(".png")).sort((a, b) => age(a) - age(b)).filter((f, i) => { total += bytesOf(f); return i >= MAX_KEPT || total > MAX_BYTES; }).forEach(drop); };
  setInterval(clean, 600_000).unref();

  // Runs with low priority, a memory limit and a time limit, and gets its script on stdin.
  const run = (bin, args, script, { seconds, nice, cwd = work }) => new Promise((done, fail) => {
    const p = spawn("prlimit", ["--as=1500000000", "--core=0", "nice", "-n", String(nice), bin, ...args], { cwd, env, stdio: ["pipe", "pipe", "pipe"] }); let out = "", late = false;
    const timer = setTimeout(() => { late = true; p.kill("SIGKILL"); }, seconds * 1000), add = d => { if (out.length < 20_000) out += d; };
    p.stdin.on("error", () => {}); p.stdout.on("data", add); p.stderr.on("data", add); p.on("error", e => { clearTimeout(timer); fail(e); });
    p.on("close", code => { clearTimeout(timer); late ? fail(Error("TIME")) : done({ code, out: out.trim() }); }); p.stdin.end(script);
  });
  // One photo and one preview at a time, so a long photo doesn't hold up everyone's previews.
  // A place in line is taken before the model is read, and models wait on disk, so a long line doesn't fill the memory.
  const queue = () => { let line = Promise.resolve(); return job => { const mine = line.then(job); line = mine.catch(() => {}); return mine; }; };
  const lines = { full: queue(), preview: queue() }, waiting = { full: 0, preview: 0 }, MOST = { full: 5, preview: 10 }, oneModel = queue(), oneLabel = queue();
  const enter = which => { if (waiting[which] >= MOST[which]) throw Error("too many photos are waiting, try again in a few minutes"); waiting[which]++; let left = false; return () => { if (!left) { left = true; waiting[which]--; } }; };
  // Gives a finished file its name. Unlike a rename, this can't replace a file that appeared in the meantime.
  const place = (from, to) => { linkSync(join(work, from), join(work, to)); rmSync(join(work, from), { force: true }); };
  // A free file name in the work folder. Nothing that exists is ever overwritten.
  const taken = new Set();
  function freeName(name, other, ends) {
    // Both the name asked for and the one used instead come from outside, so both are cleaned.
    const tidy = s => [...String(s).normalize("NFKC").toLowerCase().replace(/\.(png|svg|pdf|dxf|glb)$/, "").replace(/[^\p{L}\p{N}_]+/gu, "-").replace(/^-+|-+$/g, "")].slice(0, 60).join("");
    const short = tidy(name ?? other) || tidy(other) || "file";
    for (let i = 1; ; i++) { const n = i === 1 ? short : `${short}-${i}`; if (ends.every(e => !taken.has(n + e) && !statSync(join(work, n + e), { throwIfNoEntry: false }))) { ends.forEach(e => taken.add(n + e)); return n; } }
  }

  async function model(path, scene) {
    if (path !== undefined && /\.glb$/i.test(path)) {
      const file = confine(path), info = statSync(file, { throwIfNoEntry: false }); if (!info?.isFile()) throw Error(`no such file '${path}'`);
      if (info.size > MAX_MODEL) throw Error("this file is too large for a photo (50 MB at most)");
      return readFileSync(file); // straight from the file: loading it in Sculta would merge its parts
    }
    const tmp = `${HIDDEN}/${randomBytes(12).toString("hex")}.glb`, save = async m => {
      const facts = await call(m, "inspect", {}); if (/^OK \[[\d.]+ms\] parts=0/.test(facts)) throw Error("there is nothing to photograph: this chat has no model yet. Open a project, or give a file path");
      const said = await call(m, "export", { path: tmp, scene: true }); try { return readFileSync(join(work, tmp)); } catch { throw Error(said.replace(/^ERR: /, "").slice(0, 300)); }
    };
    mkdirSync(HOME, { recursive: true });
    try { return path === undefined ? await save(scene.modeler()) : await inTurn(async () => { const own = newModeler(); try { await openFile(own, path); return await save(own); } finally { own.stop(); } }); } finally { rmSync(join(work, tmp), { force: true }); }
  }

  async function photo(a, scene) {
    if (a.check !== undefined) {
      const rel = relative(work, confine(String(a.check)));
      let note = null; try { note = readFileSync(join(work, noteFor(rel)), "utf8"); } catch { /* no note: the photo is finished or never existed */ }
      if (note === "working") return [{ type: "text", text: "Still working on it. Check again in a minute." }];
      if (note) throw Error(note.slice(0, 400));
      if (/^[^.]/.test(rel) && statSync(join(work, rel), { throwIfNoEntry: false })?.isFile()) return [{ type: "text", text: `Ready: ${link(rel, DAY)}` }];
      throw Error(`there is no photo called '${a.check}'. Make it again`);
    }
    const quality = pick(a.quality, { preview: 1, full: 1 }, "preview", "quality"), shape = pick(a.shape, SHAPES, "portrait", "shape"), full = quality === "full";
    const look = a.background === undefined ? LOOKS.cream : Object.hasOwn(LOOKS, a.background) ? LOOKS[a.background] : [linear(hex(a.background, null, `background must be one of ${Object.keys(LOOKS).join(", ")}, or it`)), -1, 1];
    if (a.view !== undefined) pick(a.view, VIEWS, null, "view");
    if (a.hide !== undefined && (!Array.isArray(a.hide) || a.hide.some(h => typeof h !== "string"))) throw Error("hide must be a list of part names");
    if (a.path !== undefined && (typeof a.path !== "string" || !a.path)) throw Error("path must be a file from list_files");
    const custom = a.script === undefined ? null : guardPhoto(a.script);
    for (const [, x, y] of (custom ?? "").matchAll(/\bres\s*=\s*\(?\s*(\d+)\s*,\s*(\d+)/g)) if (x * y > 4_000_000 || (!full && x * y > 600_000)) throw Error(`this size is too large for a ${full ? "photo" : "preview"}. Use res=@res`);
    const leave = enter(full ? "full" : "preview"); let kept = false;
    try { const ready = await oneModel(() => prepare()); return await finish(ready); } finally { if (!kept) leave(); }

    async function prepare() {
    const glb = openGlb(await model(a.path, scene)), low = [0, 1, 2].map(i => Math.min(...glb.parts.map(p => p.low[i]))), high = [0, 1, 2].map(i => Math.max(...glb.parts.map(p => p.high[i])));
    if (!glb.parts.length) throw Error("there is nothing to photograph in this model");
    const unknown = (a.hide ?? []).filter(h => !glb.parts.some(p => p.name === h)); if (unknown.length) throw Error(`no part called ${unknown.join(", ")}. Parts: ${glb.parts.map(p => p.name).join(", ").slice(0, 400)}`);
    const dims = high.map((h, i) => h - low[i]), [az, el] = VIEWS[a.view ?? (dims[1] < 0.35 * Math.max(dims[0], dims[2]) ? "above" : "front")], clear = custom ? { lines: [], gone: [] } : arrange(glb, az * Math.PI / 180);
    const turn = VIEWS.front[0] - az; // the studio has an open side, so the object turns and the camera stays
    const gone = glb.parts.filter(p => a.hide?.includes(p.name) || clear.gone.includes(p)); if (gone.length === glb.parts.length) throw Error("every part is hidden");
    const hidden = clear.gone.map(p => p.name).filter(n => n && !a.hide?.includes(n)), id = randomBytes(12).toString("hex"), input = `${HIDDEN}/${id}.glb`, output = `${HIDDEN}/${id}.png`;
    mkdirSync(HOME, { recursive: true }); writeFileSync(join(work, input), glb.without(gone));
    const write = tweaks => `stage = studio_cyclorama(size=24, color=${look[0]}, rough=0.7)
subject = import("@model") | scale(${(1.2 / Math.max(...dims, 1e-9)).toPrecision(4)}) ${turn ? ` | rot(0,0,${turn})` : ""} | place(z=0)
${tweaks.map(l => l + "\n").join("")}rig = env("studio_soft", ev=${look[1]}, rot=20) + area_light("key", size=(2.2,3.2), ev=4.2, temp=5600) | aim(subject, az=-50, el=38, dist=5) + area_light("rim", size=(0.7,3.4), ev=4.8, temp=6200) | aim(subject, az=125, el=25, dist=4.5)${look[2] ? ` + area_light("back", size=(3,2.4), ev=3.8, temp=4300) | aim(subject, az=185, el=22, dist=4)` : ""}
cam = camera(fov=24) | frame(subject, fill=0.74, az=${VIEWS.front[0]}, el=${el})
render(engine="pt", res=@res, spp=@spp, bounces=10, tone="agx_punchy", denoise="atrous", strict=false, bloom=0.02)`;
    return { id, input, output, hidden, gone: gone.map(p => p.name), script: custom ?? write(clear.lines), plain: custom || !clear.lines.length ? null : write([]) };
    }

    async function finish({ id, input, output, hidden, gone, script, plain }) {
    const [w, h] = SHAPES[shape][full ? 1 : 0], most = full ? 4_000_000 : 600_000;
    const make = async () => {
      const end = Date.now() + (full ? 1800 : 55) * 1000, shoot = async text => {
        let r; const ready = text.replaceAll("@model", input).replaceAll("@res", `(${w},${h})`).replaceAll("@spp", full ? "72" : "24");
        try { r = await run(bins.photos, ["eval", "--no-strict", "--backend", "cpu", "--out", output], ready, { seconds: Math.max(1, (end - Date.now()) / 1000), nice: full ? 15 : 5 }); }
        catch (e) { throw Error(e.message !== "TIME" ? e.message : full ? "the photo took more than 30 minutes and was stopped. Try a simpler model" : "the preview took too long and was stopped. Use quality 'full', which runs in the background"); }
        const head = r.code === 0 && bytesOf(`${id}.png`) ? sizeOf(readFileSync(join(work, output))) : [0, 0];
        if (!head[0] && /memory allocation/.test(r.out)) throw Error("this model is too detailed for a photo on this server. Simplify it or hide parts");
        if (!head[0]) throw Error(r.out.replaceAll(input, "@model").replace(/^ERR:?\s*/, "").slice(0, 400) || "the photo could not be made. The model may be too complex for this server");
        if (head[0] * head[1] > most) { drop(`${id}.png`); throw Error("this size is too large. Use res=@res"); }
      };
      // A part whose name means something else in a script can break the material lines. The photo still works without them.
      try { await shoot(script).catch(e => { if (!plain || !/\[dsl\]/.test(e.message)) throw e; return shoot(plain); }); }
      catch (e) { drop(`${id}.png`); throw e; } finally { drop(`${id}.glb`); }
    };
    const about = `${hidden.length ? `\nLeft out because it would show through the glass from behind: ${hidden.join(", ")}.` : ""}\n\nScript, for changes (send it as 'script'${gone.length ? `, with hide=${JSON.stringify(gone)}` : ""}):\n${script}`;
    clean();
    if (!full) {
      await lines.preview(make); const image = readFileSync(join(work, output));
      return [{ type: "text", text: `${link(output, DAY)}\n\nPreview photo. Give the user this link too, as their app may not show the picture; it works for 24 hours. It's small and a little grainy. If they like it, ask for quality 'full'.${about}` }, ...await picture(image)];
    }
    const other = a.path === undefined ? "photo" : `${a.path.replace(/^.*\//, "").replace(/\.\w+$/, "")}-photo`, rel = `${freeName(a.name, other, [".png"])}.png`, note = join(work, noteFor(rel));
    writeFileSync(note, "working"); kept = true;
    lines.full(make).then(() => {
      try { place(output, rel); rmSync(note, { force: true }); } catch (e) {
        if (e.code !== "EEXIST") throw e;
        const next = `${freeName(rel, other, [".png"])}.png`; place(output, next); taken.delete(next); writeFileSync(note, `another file called '${rel}' was saved in the meantime, so this photo is '${next}'. Get it with file_link`);
      }
    }).catch(e => { log(`photo: ${e.message}`); drop(`${id}.png`); try { writeFileSync(note, e.message); } catch { /* best effort: the error is already logged */ } }).finally(() => { taken.delete(rel); leave(); });
    return [{ type: "text", text: `${link(rel, DAY)}\n\nThe full photo is being made in the background, usually in 1 to 10 minutes. Give the user this link now: it shows the photo when it's done and works for 24 hours. The file is saved as '${rel}'. To see if it's ready, call render_photo with check="${rel}".${about}` }];
    }
  }

  const quote = t => { if (!t.includes('"')) return `"${t}"`; throw Error("use ' instead of \" in the text"); };
  const textOf = (v, what) => { if (v === undefined) return []; if (typeof v !== "string" || v.length > 300) throw Error(`${what} can have up to 300 characters`); const l = v.split(/\r?\n/).map(x => x.trim()).filter(Boolean), odd = [...new Set(l.join(""))].filter(c => !LETTERS.has(c)); if (odd.length) throw Error(`the label font doesn't have: ${odd.join(" ")}. Leave it out, or try an uploaded .ttf font in a script and check the picture for missing letters`); return l; };
  const clipen = async (script, args) => { let r; try { r = await run(bins.labels, ["eval", ...args], script.replace(/\bfont\(\s*"@font"\s*\)/g, `font("${FONT}")`), { seconds: 20, nice: 5 }); } catch (e) { throw Error(e.message === "TIME" ? "the label took too long and was stopped" : e.message); } if (r.code !== 0) throw Error(r.out.replaceAll(FONT, "@font").slice(0, 400) || "the label could not be made"); return r.out; };
  const n = x => String(Number(x.toFixed(3)));

  async function design(a) {
    const title = textOf(a.title, "title"), top = textOf(a.top, "top"), bottom = textOf(a.bottom, "bottom"), w = a.width_mm, h = a.height_mm;
    if (!title.length) throw Error("give the label a title, or send a script");
    for (const [k, v] of [["width_mm", w], ["height_mm", h]]) if (!(typeof v === "number" && v >= 5 && v <= 2000)) throw Error(`${k} must be between 5 and 2000`);
    const shape = pick(a.shape, { rounded: 1, pill: 1, rectangle: 1, oval: 1 }, "rounded", "shape"), bg = hex(a.background, "#f4efe3", "background"), ink = hex(a.color, "#0b5a35", "color"), band = a.band !== false;
    if (bg.toLowerCase() === ink.toLowerCase()) throw Error("background and color are the same, so the text would be invisible");
    const r = shape === "pill" ? Math.min(w, h) / 2 : shape === "rounded" ? Math.min(w, h) * 0.08 : 0;
    // How wide the label is at height y, so text stays inside round shapes.
    const wide = y => { if (shape === "oval") return w * Math.sqrt(Math.max(0, 1 - ((y - h / 2) / (h / 2)) ** 2)); const d = Math.max(r - y, y - (h - r), 0); return w - 2 * (r - Math.sqrt(Math.max(0, r * r - d * d))); };
    const lines = [...top, ...title, ...bottom], said = await clipen(`artboard(w=2000, h=2000, units="mm")\nfont("@font")\n${lines.map((t, i) => `m${i} = text(${quote(t)}, size=10, at=(1000,1000), outlines=true)`).join("\n")}`, []);
    const width = lines.map((_, i) => Number(new RegExp(`^\\s*m${i}: .*?size=\\(([\\d.]+),`, "m").exec(said)?.[1] ?? 0) / 10), CAP = 0.7, GAP = 1.05;
    // The largest letter size at which a block of lines fits in the strip from y0 to y1.
    const fit = (from, list, y0, y1, most) => { const room = Math.min(wide(y0), wide(y1)) * 0.84; return Math.min(most, (y1 - y0) / (CAP + GAP * (list.length - 1)), ...list.map((_, i) => room / Math.max(width[from + i], 0.01))); };
    const set = (from, list, y0, y1, size, color) => list.map((t, i) => `t${from + i} = text(${quote(t)}, size=${n(size)}, at=(${n(w / 2)},${n((y0 + y1) / 2 - size * (CAP + GAP * (list.length - 1)) / 2 + size * (CAP + GAP * i))}), align="center", outlines=true) | fill("${color}") | no_stroke()`);
    const b = [top.length ? 0.36 : 0.33, bottom.length ? 0.64 : 0.67].map(x => x * h), pad = (b[1] - b[0]) * (band ? 0.17 : 0), big = fit(top.length, title, b[0] + pad, b[1] - pad, Infinity), small = big * 0.55;
    const strips = [[0, top, h * 0.13, h * 0.3], [top.length + title.length, bottom, h * 0.7, h * 0.87]].filter(s => s[1].length);
    const plate = shape === "oval" ? `ellipse(${n(w / 2)}, ${n(h / 2)}, at=(${n(w / 2)},${n(h / 2)}))` : `rect(${n(w)}, ${n(h)}, r=${n(r)}, at=(0,0))`;
    return `artboard("label", w=${n(w)}, h=${n(h)}, units="mm", bg="none")
font("@font")
plate = ${plate} | fill("${bg}") | no_stroke()
${band ? `band = rect(${n(w)}, ${n(b[1] - b[0])}, at=(0,${n(b[0])})) | fill("${ink}") | no_stroke()${shape === "oval" ? " | intersect(plate)" : ""}\n` : ""}${[...set(top.length, title, ...b, big, band ? bg : ink), ...strips.flatMap(([from, list, y0, y1]) => set(from, list, y0, y1, fit(from, list, y0, y1, small), ink))].join("\n")}`;
  }

  async function label(a) {
    const script = a.script === undefined ? await design(a) : guard(a.script), tmp = `${HIDDEN}/${randomBytes(12).toString("hex")}`, ends = [".svg", ".pdf", ".dxf"]; let name;
    clean(); mkdirSync(join(work, tmp), { recursive: true });
    try {
      const said = await clipen(script, ["--strict", "--out", "svg,pdf,dxf_poly", "--out-dir", tmp]), [, aw = 1, ah = 1, unit = ""] = /artboard=([\d.]+)x([\d.]+)([a-z]+)/.exec(said) ?? [];
      const k = 700 / Math.max(aw, ah), side = x => String(Math.max(60, Math.round(x * k)));
      // The picture gets a white page; the files themselves keep a clear background.
      await clipen(script.replace(/bg\s*=\s*"none"/, 'bg="#ffffff"'), ["--out", "png", "--size", `${side(aw)}x${side(ah)}`, "--out-dir", tmp]);
      const image = readFileSync(join(work, tmp, "preview.png")); name = freeName(a.name, a.script === undefined ? `${textOf(a.title, "title").join("-")}-label` : "label", ends);
      writeFileSync(join(work, tmp, "output.dxf"), plainDxf(readFileSync(join(work, tmp, "output_poly.dxf"), "latin1"), { mm: 4, in: 1 }[unit] ?? 0), "latin1");
      for (const e of ends) place(`${tmp}/output${e}`, name + e);
      return [{ type: "text", text: `${ends.map(e => `${e.slice(1).toUpperCase()}: ${link(name + e, 3600)}`).join("\n")}\n\nSaved as '${name}' at ${aw} x ${ah} ${unit}. Give the user the links they need (valid for 1 hour; file_link makes new ones): PDF for a print shop, SVG for editing or vinyl, DXF for laser cutting.${/\bfont\s*\(/.test(script.replaceAll('font("@font")', "")) ? " IMPORTANT: with fonts other than @font, letters can be missing without any error, often accented ones. Compare every letter in the picture with the text, and tell the user if any is gone." : ""}\n\nScript, for changes (send it as 'script'):\n${script}` }, ...await picture(image)];
    } finally { rmSync(join(work, tmp), { recursive: true, force: true }); if (name) ends.forEach(e => taken.delete(name + e)); }
  }
  const release = (base, ends) => ends.forEach(e => taken.delete(base + e));
  return { model, kit: { run, freeName, release, place, picture, on, bins }, tools: [...(on("photos") ? [PHOTO] : []), ...(on("labels") ? [LABEL] : [])], own: { ...(on("photos") ? { render_photo: photo } : {}), ...(on("labels") ? { make_label: a => oneLabel(() => label(a)) } : {}) } };
}
