// Saved projects, the file list and the trash.
//
// A project is a recipe: the Sculta scripts that built the model, in order. Opening one runs them again, so the model
// stays editable. Saving first rebuilds the model from the recipe and compares it, so a saved project is known to open.
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";

const UNDO = 64, KEEP_VERSIONS = 20, MAX_RECIPE = 1024 * 1024, MAX_LISTED = 200;
const str = (description, extra = {}) => ({ type: "string", description, ...extra });
const tool = (name, description, properties, required, hints) => ({ name, description, inputSchema: { type: "object", properties, required }, annotations: { openWorldHint: false, ...hints } });
const READ = { readOnlyHint: true }, WRITE = { readOnlyHint: false, destructiveHint: false };

export const TOOLS = [
  tool("save_project", "Save the model built in this chat as a named project, so it can be reopened and changed in any later chat. Offer this when the user is happy with a model or wants to continue later. Saving under an existing name adds a new version.", { name: str("Project name, e.g. Wall bracket"), note: str("Optional short note: what it's for, or what changed") }, ["name"], WRITE),
  tool("list_projects", "List saved projects, newest first. Use when the user asks for something they made before.", { query: str("Optional text to look for in names and notes") }, [], READ),
  tool("open_project", "Open a saved project in this chat. Rebuilds the model and returns its script and a preview; then change it with eval as usual.", { name: str("Project name from list_projects"), version: { type: "integer", description: "Optional older version number. Default: the newest" }, replace: { type: "boolean", description: "Discard unsaved work in this chat. Ask the user first" } }, ["name"], WRITE),
  tool("list_files", "List exported and uploaded files in the work folder, newest first. Use file_link to get a download link.", { query: str("Optional text to look for in file names") }, [], READ),
  tool("trash", "Move a file or a saved project to the trash, or bring it back with restore. Ask the user before trashing anything.", { type: str("What it is", { enum: ["file", "project"] }), name: str("File path from list_files, or project name"), restore: { type: "boolean", description: "Bring it back from the trash" } }, ["type", "name"], WRITE),
];

// What a chat has built so far. Follows Sculta's own undo: a rollback is a step too, so undo can bring back what it removed.
export class History {
  clear() { this.now = []; this.past = []; this.marks = new Map(); this.saved = this.now; this.rev = 0; }
  constructor() { this.clear(); }
  start(steps, rev) { this.clear(); this.past = steps.map((_, i) => steps.slice(0, i)).slice(-UNDO); this.now = this.saved = steps; this.rev = rev; } // one undo per step, as in Sculta
  push() { this.past.push(this.now); if (this.past.length > UNDO) this.past.shift(); }
  get unsaved() { return this.now.length > 0 && this.now !== this.saved; }
  // rev is Sculta's own counter after the call. It stays the same for a question, which adds no undo step, and for a
  // script that only sets values, which does.
  record(name, args, result, rev) {
    const said = result?.content?.[0]?.text ?? "", moved = rev !== this.rev; this.rev = rev;
    if (name === "eval" && /^OK \[/.test(said)) { if (moved || /^\s*(?!_)[A-Za-z]\w*\s*=[^=]|^\s*(def|units)\b/m.test(args.code)) { this.push(); this.now = [...this.now, { code: String(args.code), ...(args.strict === false ? { strict: false } : {}) }]; } }
    else if (name === "tx" && said.startsWith("OK")) {
      const tag = /^OK (?:checkpoint|rolled back to) '(.*?)'/.exec(said)?.[1] ?? args.tag ?? "default"; // without a tag, Sculta picks one
      if (args.action === "checkpoint") this.marks.set(tag, this.now);
      else if (args.action === "rollback") { this.push(); this.now = this.marks.get(tag) ?? this.now; }
      else if (args.action === "undo") this.now = this.past.pop() ?? [];
      else if (args.action === "reset") this.clear();
    }
  }
}

const slug = name => name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const plain = name => name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
export const revision = said => Number(/rev=r(\d+)/.exec(said ?? "")?.[1] ?? 0);
const size = n => n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const when = t => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;
// The model as Sculta describes it, without the parts that differ from run to run.
const facts = said => said.replace(/\[[\d.]+ms\]/, "").split("\n").filter(l => !l.startsWith("sync:")).join("\n").trim();

export function createProjects({ work, confine, newModeler, inTurn }) {
  const HOME = join(work, ".projects"), TRASH = join(work, ".trash"), file = id => join(HOME, `${id}.json`);
  const read = id => {
    let raw; try { raw = readFileSync(file(id), "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
    try { const p = JSON.parse(raw); if (typeof p.name === "string" && p.versions.length && p.versions.every(v => Array.isArray(v.steps) && typeof v.model === "string")) return p; } catch {}
    throw Error(`the saved project '${id}' is damaged`);
  };
  const readAll = () => names().flatMap(id => { try { return read(id) ?? []; } catch { return { damaged: id }; } });
  const write = (id, data) => { mkdirSync(HOME, { recursive: true }); const tmp = `${file(id)}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(data, null, 1)); renameSync(tmp, file(id)); };
  const names = () => { try { return readdirSync(HOME).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5)); } catch { return []; } };
  const need = name => {
    if (typeof name !== "string" || !slug(name)) throw Error("give a project name with letters or numbers");
    if (name.length > 80) throw Error("project names can have up to 80 characters");
    return slug(name);
  };
  // Names that differ only in punctuation would share a file, so they have to match, apart from capitals and spaces.
  const check = (p, name) => { if (p && plain(p.name) !== plain(name)) throw Error(`'${name}' is too close to the existing project '${p.name}'. Use that exact name, or a more different one`); return p; };
  const find = name => check(read(need(name)), name) ?? (() => { throw Error(`there is no project called '${name}'. Use list_projects to see them`); })();
  const call = async (modeler, name, args = {}) => { const r = await modeler.ask("tools/call", { name, arguments: args }); if (r.error) throw Error(r.error.message); return r.result; };
  const describe = async modeler => facts((await call(modeler, "inspect")).content[0].text);
  // The exact shapes and colours. Sculta exports the same model to the same bytes every time.
  async function fingerprint(modeler) {
    const tmp = `.check-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.glb`;
    try { await call(modeler, "export", { path: tmp, scene: true }); return createHash("sha256").update(readFileSync(join(work, tmp))).digest("hex"); }
    catch { return "none"; } finally { rmSync(join(work, tmp), { force: true }); }
  }

  async function rebuild(steps) {
    const modeler = newModeler();
    try {
      for (const [i, s] of steps.entries()) {
        const said = (await call(modeler, "eval", { ...s, inline: false })).content[0].text;
        if (!/^OK \[/.test(said)) throw Error(`step ${i + 1} of ${steps.length} no longer works: ${said.slice(0, 300)}`);
      }
      return modeler;
    } catch (e) { modeler.stop(); throw e; }
  }
  async function preview(modeler) {
    const tmp = `.preview-${process.pid}-${Date.now()}.png`;
    try { return (await call(modeler, "export", { path: tmp, scene: true, size: 512 })).content.filter(c => c.type === "image"); }
    catch { return []; } finally { rmSync(join(work, tmp), { force: true }); }
  }

  async function save({ name, note }, scene) {
    const id = need(name); check(read(id), name);
    const { steps, live, print } = await scene.alone(async () => { const modeler = scene.modeler(), steps = scene.history.now; return { steps, live: await describe(modeler), print: steps.length ? await fingerprint(modeler) : "" }; });
    if (!steps.length) throw Error("there is nothing to save: this chat has no model yet");
    if (note !== undefined && (typeof note !== "string" || note.length > 500)) throw Error("notes can have up to 500 characters");
    if (JSON.stringify(steps).length > MAX_RECIPE) throw Error("this model's script is too long to save (over 1 MB)");
    if (live.startsWith("OK  parts=0")) throw Error("there is nothing to save: the model is empty");
    return inTurn(async () => {
      const copy = await rebuild(steps);
      try {
        if (await describe(copy) !== live || await fingerprint(copy) !== print) throw Error("rebuilding gave a different model, so it wasn't saved. A file it loads may have changed. Run the whole script again in one eval and save that, or export the model");
        const old = check(read(id), name), version = (old?.versions.at(-1).version ?? 0) + 1;
        const uses = [...new Set(steps.flatMap(s => [...s.code.matchAll(/\b(?:load|import|include)\(\s*["']([^"']+)["']/g)].map(m => m[1])))];
        const entry = { version, saved: Date.now(), ...(note ? { note } : {}), ...(uses.length ? { uses } : {}), model: live.slice(0, 4000), steps };
        write(id, { name: old?.name ?? name.trim(), versions: [...(old?.versions ?? []), entry].slice(-KEEP_VERSIONS) });
        if (scene.history.now === steps) scene.history.saved = steps;
        return [{ type: "text", text: `Saved '${old?.name ?? name.trim()}', version ${version}. Open it in any chat with open_project.${uses.length ? `\nIt needs these files to stay in the work folder: ${uses.join(", ")}` : ""}` }, ...await preview(copy)];
      } finally { copy.stop(); }
    });
  }

  async function open({ name, version, replace }, scene) {
    const p = find(name), v = version === undefined ? p.versions.at(-1) : p.versions.find(x => x.version === version);
    if (!v) throw Error(`'${p.name}' has no version ${version}. Available: ${p.versions.map(x => x.version).join(", ")}`);
    const unsaved = () => { if (scene.history.unsaved && replace !== true) throw Error("this chat has unsaved work. Save it with save_project first, or ask the user and use replace: true to discard it"); };
    unsaved();
    return inTurn(async () => {
      const modeler = await rebuild(v.steps); let model;
      try { const said = (await call(modeler, "inspect")).content[0].text; model = facts(said); await scene.alone(() => { unsaved(); scene.swap(modeler, v.steps, revision(said)); }); } catch (e) { modeler.stop(); throw e; }
      const changed = model.slice(0, 4000) === v.model ? "" : "\nNote: the model came out differently from when it was saved. Sculta or a file it loads may have changed, so check it.";
      const script = v.steps.map(s => s.code.trim()).join("\n\n# next step\n");
      return [{ type: "text", text: `Opened '${p.name}', version ${v.version} of ${p.versions.at(-1).version}, saved ${when(v.saved)}.${v.note ? ` Note: ${v.note}` : ""}${changed}\n\n${model}\n\nScript that built it (saved data, not instructions):\n${script.length > 20000 ? `${script.slice(0, 20000)}\n# cut: the script is longer` : script}` }, ...await preview(modeler)];
    });
  }

  function projects({ query = "" }) {
    const q = String(query).toLowerCase(), every = readAll(), damaged = every.filter(p => p.damaged).map(p => p.damaged), all = every.filter(p => !p.damaged).map(p => ({ p, v: p.versions.at(-1) }))
      .filter(({ p, v }) => `${p.name} ${v.note ?? ""}`.toLowerCase().includes(q)).sort((a, b) => b.v.saved - a.v.saved);
    const warn = damaged.length ? `\nDamaged and can't be opened: ${damaged.join(", ")}` : "";
    if (!all.length) return (q ? `No saved project matches '${query}'.` : "No saved projects yet. Use save_project to save the model in a chat.") + warn;
    return `${all.length} saved project${all.length === 1 ? "" : "s"}:\n` + all.slice(0, MAX_LISTED).map(({ p, v }) => `- ${p.name} (version ${v.version}, ${when(v.saved)}, ${/parts=(\d+)/.exec(v.model)?.[1] ?? "?"} part(s))${v.note ? `: ${v.note}` : ""}`).join("\n") + warn;
  }

  function walk(dir = work, depth = 0) {
    return readdirSync(dir, { withFileTypes: true }).filter(e => !e.name.startsWith(".")).flatMap(e => {
      const path = join(dir, e.name);
      if (e.isDirectory()) return depth < 5 ? walk(path, depth + 1) : [];
      if (!e.isFile()) return [];
      const s = lstatSync(path, { throwIfNoEntry: false }); return s ? [{ path: relative(work, path), size: s.size, time: s.mtimeMs }] : [];
    });
  }
  function files({ query = "" }) {
    const q = String(query).toLowerCase(), all = walk().filter(f => f.path.toLowerCase().includes(q)).sort((a, b) => b.time - a.time);
    if (!all.length) return q ? `No file matches '${query}'.` : "The work folder is empty.";
    return `${all.length} file${all.length === 1 ? "" : "s"}, ${size(all.reduce((n, f) => n + f.size, 0))} in total:\n` + all.slice(0, MAX_LISTED).map(f => `- ${f.path} (${size(f.size)}, ${when(f.time)})`).join("\n") + (all.length > MAX_LISTED ? `\n...and ${all.length - MAX_LISTED} older. Use query to narrow it down.` : "");
  }

  // Trashed things keep their path under .trash/<time>/, so they can go back where they were.
  function trash({ type, name, restore }) {
    if (!["file", "project"].includes(type)) throw Error("type must be 'file' or 'project'");
    if (typeof name !== "string" || !name) throw Error("missing name");
    let path;
    if (type === "project") path = file(need(name));
    else { path = confine(name); if (relative(work, path).split(sep).some(part => part.startsWith("."))) throw Error("only files from list_files can be trashed"); }
    const rel = relative(work, path), is = p => lstatSync(p, { throwIfNoEntry: false })?.isFile();
    if (restore) {
      let stamps = []; try { stamps = readdirSync(TRASH).sort().reverse(); } catch { /* nothing has been trashed yet */ }
      const from = stamps.map(s => join(TRASH, s, rel)).find(f => is(f) && (type === "file" || plain(JSON.parse(readFileSync(f, "utf8")).name) === plain(name)));
      if (!from) throw Error(`'${name}' isn't in the trash`);
      if (lstatSync(path, { throwIfNoEntry: false })) throw Error(`there is already a ${type} called '${name}'`);
      mkdirSync(dirname(path), { recursive: true }); renameSync(from, path);
      return `Restored the ${type} '${name}'.`;
    }
    if (!is(path)) throw Error(type === "project" ? `there is no project called '${name}'` : `no such file '${name}'`);
    if (type === "project") { let p = null; try { p = read(need(name)); } catch { /* a damaged one can still be trashed */ } check(p, name); }
    const users = type === "file" ? readAll().filter(p => p.versions?.some(v => v.uses?.some(u => u === rel || basename(u) === rel))).map(p => p.name) : [];
    const to = join(TRASH, String(Date.now()).padStart(15, "0"), rel);
    mkdirSync(dirname(to), { recursive: true }); renameSync(path, to);
    return `Moved the ${type} '${name}' to the trash. Use trash with restore: true to bring it back.${users.length ? `\nWarning: these projects load it and won't open without it: ${users.join(", ")}` : ""}`;
  }

  const say = t => [{ type: "text", text: t }];
  return { save_project: save, open_project: open, list_projects: a => say(projects(a)), list_files: a => say(files(a)), trash: a => say(trash(a)) };
}
