// One MCP server (Streamable HTTP, loopback only) in front of every Sculta server listed in servers.json.
// Tools are discovered at run time, so tools added by a Sculta update show up by themselves.
//
// A scene belongs to a chat, not to a connection. Some apps, ChatGPT among them, open a new MCP session for every
// call, so the app's own chat id comes first. Programs start on first use: connecting alone costs nothing.
import http from "node:http";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { History, TOOLS, createProjects, revision } from "./projects.mjs";
import { createOpenFile, createPreviews, createView } from "./previews.mjs";
import { createStudio } from "./studio.mjs";
import { createMotion } from "./motion.mjs";

const { SCULTA_BIN, SCULTA_WORK, PUBLIC_URL, CREDENTIALS_DIRECTORY, MCP_PORT = "9201" } = process.env;
const BIN = realpathSync(SCULTA_BIN), WORK = realpathSync(SCULTA_WORK);
const KEY = readFileSync(join(CREDENTIALS_DIRECTORY, "linkkey"), "utf8").trim();
const IDLE = 30 * 60_000, MAX_SCENES = 40, MAX_BODY = 16 * 1024 * 1024, MAX_CALL = 10 * 60_000, MAX_BATCH = 20, MAX_WAITING = 20;
const INTERNAL = createHmac("sha256", KEY).update("plinth-internal").digest("hex"), hash = s => createHash("sha256").update(s).digest();
// Sculta never sees the service's own environment.
const env = { PATH: process.env.PATH, HOME: "/tmp", TMPDIR: "/tmp", LANG: "C.UTF-8" };
const log = m => process.stderr.write(`[plinth] ${m}\n`);
const text = (t, isError = false) => ({ result: { content: [{ type: "text", text: t }], isError } });
let seq = 0;

const DEFS = JSON.parse(readFileSync(new URL("./servers.json", import.meta.url))).filter(d => {
  if (existsSync(join(BIN, d.bin))) return true;
  if (d.required) throw Error(`${d.bin} is missing from ${BIN}`);
  log(`${d.bin} is not in this Sculta version; skipping it`);
});

class Child {
  constructor(def) { this.def = def; this.pending = new Map(); }
  start() {
    const p = this.p = spawn(join(BIN, this.def.bin), this.def.args.map(a => a.replace("{work}", WORK)), { cwd: WORK, env, stdio: ["pipe", "pipe", "inherit"] });
    p.stdin.on("error", () => {});
    createInterface({ input: p.stdout }).on("line", l => {
      let m; try { m = JSON.parse(l); } catch { return; }
      const done = this.pending.get(m.id); if (done) { this.pending.delete(m.id); done(m); }
    });
    const down = () => {
      if (this.p !== p) return; this.p = null; this.onDown?.();
      for (const done of this.pending.values()) done({ error: { code: -32603, message: `${this.def.bin} stopped. It restarts on the next call with an empty scene` } });
      this.pending.clear();
    };
    p.on("error", down); p.on("exit", down);
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 0, method: "initialize", params: {} }) + "\n");
  }
  stop() { this.p?.kill("SIGKILL"); }
  ask(method, params = {}) {
    if (this.dead) return Promise.resolve({ error: { code: -32603, message: "this chat was closed" } });
    if (!this.p) this.start();
    const id = ++seq, line = JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n";
    if (line.length > MAX_BODY) return Promise.resolve({ error: { code: -32600, message: "request too large" } });
    return new Promise(r => {
      const late = setTimeout(() => { log(`${this.def.bin} took too long and was stopped`); this.stop(); }, MAX_CALL);
      this.pending.set(id, m => { clearTimeout(late); r(m); }); this.p.stdin.write(line);
    });
  }
}

// One set of Sculta programs. The catalog only answers questions about tools; every chat gets a set of its own.
const MAIN = DEFS.findIndex(d => d.required);
function newScene() {
  const s = { kids: DEFS.map(d => new Child(d)), busy: 0, used: Date.now(), history: new History() };
  const watch = kid => { kid.onDown = () => { if (s.kids[MAIN] === kid) s.history.clear(); }; }; // its model is gone too
  s.modeler = () => s.kids[MAIN];
  // One call at a time on the modeler, so the history always matches it.
  let line = Promise.resolve(); s.alone = job => { const mine = line.then(job); line = mine.catch(() => {}); return mine; };
  s.swap = (kid, steps, rev) => { if (s.dead) throw Error("this chat was closed"); const old = s.kids[MAIN]; s.kids[MAIN] = kid; watch(kid); s.history.start(steps, rev); old.stop(); };
  watch(s.kids[MAIN]); return s;
}
const catalog = newScene(), scenes = new Map();
const drop = key => { const s = scenes.get(key); if (!s) return; s.dead = true; scenes.delete(key); s.kids.forEach(k => { k.dead = true; k.stop(); }); };
function sceneFor(key) {
  let s = scenes.get(key);
  if (!s) {
    if (scenes.size >= MAX_SCENES) { const old = [...scenes].filter(([, x]) => !x.busy).sort((a, b) => a[1].used - b[1].used)[0]; if (!old) throw Error("the server is busy, try again in a minute"); drop(old[0]); }
    scenes.set(key, s = newScene());
  }
  return s;
}
setInterval(() => { for (const [key, s] of scenes) if (!s.busy && Date.now() - s.used > IDLE) drop(key); }, 60_000).unref();

// The gateway says who is calling: the token, or one signed-in app. Ids from the app itself only count within that.
const keyOf = (headers, kind, id) => JSON.stringify([headers["x-plinth-caller"] ?? "local", kind, id]);
function chatKey(params, headers) {
  const meta = params?._meta ?? {};
  for (const name of ["openai/session", "com.anthropic/session"]) if (typeof meta[name] === "string" && meta[name]) return keyOf(headers, name, meta[name]);
  // Apps that send neither id still keep their scene, one per signed-in app.
  return headers["mcp-session-id"] ? keyOf(headers, "session", headers["mcp-session-id"]) : keyOf(headers, "app", "");
}

// Resolve a path and refuse anything that lands outside the work folder, symlinks included.
function confine(p) {
  let head = resolve(WORK, p), tail = [];
  for (;;) {
    try { head = realpathSync(head); break; } catch (e) {
      if (e.code !== "ENOENT" || head === dirname(head)) throw e;
      tail.unshift(basename(head)); head = dirname(head);
    }
  }
  const full = join(head, ...tail);
  if (full !== WORK && !full.startsWith(WORK + sep)) throw Error(`'${p}' is outside the work folder`);
  return full;
}

const LINK = { name: "file_link", description: "Get a download link, valid for 1 hour, for a file exported to the server's work folder. Use after eval/export so the user can download the model.", inputSchema: { type: "object", properties: { path: { type: "string", description: "Path as passed to eval.out or export.path, e.g. part.glb" } }, required: ["path"] }, annotations: { readOnlyHint: true, openWorldHint: false } };
const sign = t => createHmac("sha256", KEY).update(t).digest("hex");
const view = createView(PUBLIC_URL);
const newModeler = () => new Child(DEFS[MAIN]);
// Jobs that need an extra Sculta program run one at a time, so they can't use up a small machine.
let queue = Promise.resolve(), waiting = 0;
const inTurn = job => {
  if (waiting >= MAX_WAITING) throw Error("the server is busy, try again in a minute");
  waiting++; const mine = queue.then(job).finally(() => waiting--); queue = mine.catch(() => {}); return mine;
};
const link = (rel, seconds) => { const exp = Math.floor(Date.now() / 1000) + seconds; return `${PUBLIC_URL}/dl/${exp}/${sign(`${exp}\n${rel}`)}/${rel.split(sep).map(encodeURIComponent).join("/")}`; };
const openFile = createOpenFile({ work: WORK, confine }), studio = createStudio({ work: WORK, confine, link, newModeler, openFile, inTurn, env, log });
const show3d = createPreviews({ work: WORK, confine, sign, publicUrl: PUBLIC_URL, newModeler, openFile, inTurn });
const motion = createMotion({ work: WORK, kit: studio.kit, model: studio.model, preview: show3d.fromGlb, inTurn });
const own = { ...createProjects({ work: WORK, confine, newModeler, inTurn }), show_3d: show3d, ...studio.own, ...motion.own };
const OWN = [LINK, view.tool, ...studio.tools, ...motion.tools, ...TOOLS], reserved = new Set(OWN.map(t => t.name));
const owner = new Map(); // public tool name -> { server, name }
async function listTools() {
  const replies = await Promise.all(catalog.kids.map(k => k.ask("tools/list"))), all = [], found = new Map();
  replies.forEach((r, i) => {
    const def = DEFS[i];
    if (r.error) { if (def.required) throw Error(r.error.message); return log(`${def.bin}: ${r.error.message}`); }
    for (const t of r.result.tools) {
      const name = found.has(t.name) || reserved.has(t.name) ? `${def.bin.replaceAll("-", "_")}_${t.name}` : t.name;
      found.set(name, { server: i, name: t.name }); all.push({ ...t, name });
    }
  });
  owner.clear(); for (const [name, t] of found) owner.set(name, t);
  return [...all, ...OWN];
}

async function callTool(params, headers) {
  const args = { ...params.arguments };
  if (params.name === LINK.name) {
    try {
      if (typeof args.path !== "string" || !args.path) throw Error("missing path");
      const file = confine(args.path);
      if (!statSync(file, { throwIfNoEntry: false })?.isFile()) throw Error(`no such file '${args.path}'`);
      return text(link(relative(WORK, file), 3600));
    } catch (e) { return text(`ERR: ${e.message}`, true); }
  }
  if (Object.hasOwn(own, params.name)) {
    const scene = ["save_project", "open_project"].includes(params.name) || (["show_3d", "render_photo", "animate_model"].includes(params.name) && args.path === undefined && args.check === undefined) ? sceneFor(chatKey(params, headers)) : null;
    if (scene) scene.busy++;
    try { const content = await own[params.name](args, scene); return { result: { content: [...content], ...(content.structured ? { structuredContent: content.structured } : {}), isError: false } }; }
    catch (e) { return text(`ERR: ${e.message}`, true); }
    finally { if (scene) { scene.busy--; scene.used = Date.now(); } }
  }
  if (!owner.size) await listTools();
  const t = owner.get(params.name);
  if (!t) return text(`ERR: unknown tool '${params.name}'`, true);
  // Servers without a --root of their own: any text that isn't known to be plain text is treated as a path.
  const def = DEFS[t.server];
  try { if (def.noRoot) for (const [k, v] of Object.entries(args)) if (typeof v === "string" && !def.plainText.includes(k)) args[k] = confine(v); } catch (e) { return text(`ERR: ${e.message}`, true); }
  const scene = sceneFor(chatKey(params, headers));
  scene.busy++;
  try {
    const run = () => scene.kids[t.server].ask("tools/call", { ...params, name: t.name, arguments: args });
    if (t.server !== MAIN || !["eval", "tx"].includes(t.name)) return await run();
    return await scene.alone(async () => {
      const r = await run(), after = await scene.modeler().ask("tools/call", { name: "inspect", arguments: {} });
      scene.history.record(t.name, args, r.result, revision(after.result?.content?.[0]?.text));
      return r;
    });
  }
  finally { scene.busy--; scene.used = Date.now(); }
}

async function answer(m, headers) {
  if (m?.jsonrpc !== "2.0" || typeof m.method !== "string") return { jsonrpc: "2.0", id: m?.id ?? null, error: { code: -32600, message: "invalid request" } };
  if (m.id === undefined) return null; // notifications: Sculta's servers ignore them
  let r;
  try {
    r = m.method === "tools/list" ? { result: { tools: await listTools() } }
      : m.method === "tools/call" ? await callTool(m.params ?? {}, headers)
      : m.method === "resources/read" && view.read(m.params?.uri) ? { result: view.read(m.params.uri) }
      : await catalog.kids[0].ask(m.method, m.params ?? {}); // initialize, ping, prompts/*, resources/*
    if (m.method === "resources/list" && r.result?.resources) r.result.resources.push(view.listing);
  } catch (e) { r = { error: { code: -32603, message: e.message } }; }
  return { jsonrpc: "2.0", id: m.id, ...(r.error ? { error: r.error } : { result: r.result }) };
}

http.createServer(async (req, res) => {
  const reply = (code, body, extra = {}) => { res.writeHead(code, { "content-type": "application/json", ...extra }); res.end(body === undefined ? undefined : JSON.stringify(body)); };
  try {
    if (req.url === "/health") return reply(200, { ok: true, scenes: scenes.size });
    if (req.url !== "/mcp") return reply(404, { error: "not found" });
    if (!timingSafeEqual(hash(req.headers["x-plinth-internal"] ?? ""), hash(INTERNAL))) return reply(401, { error: "use the gateway" });
    if (req.method === "DELETE") { drop(keyOf(req.headers, "session", req.headers["mcp-session-id"])); return res.writeHead(204).end(); }
    if (req.method !== "POST") return reply(405, { error: "use POST" }, { allow: "POST, DELETE" });
    const parts = []; let size = 0;
    for await (const c of req) { if ((size += c.length) > MAX_BODY) return reply(413, { error: "request too large" }, { connection: "close" }); parts.push(c); }
    let msg; try { msg = JSON.parse(Buffer.concat(parts)); } catch { return reply(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); }
    if (Array.isArray(msg) && msg.length > MAX_BATCH) return reply(400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: `send up to ${MAX_BATCH} messages at once` } });
    const many = Array.isArray(msg), out = (await Promise.all((many ? msg : [msg]).map(m => answer(m, req.headers)))).filter(Boolean);
    if (!out.length) return res.writeHead(202).end();
    const started = (many ? msg : [msg]).some(m => m?.method === "initialize");
    reply(200, many ? out : out[0], started ? { "mcp-session-id": randomUUID() } : {});
  } catch (e) { log(e.message); if (!res.headersSent) reply(500, { error: "internal error" }); }
}).listen(Number(MCP_PORT), "127.0.0.1");
const stop = () => { for (const s of [catalog, ...scenes.values()]) s.kids.forEach(k => k.stop()); process.exit(0); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);
