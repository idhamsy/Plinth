// One stdio MCP server in front of every Sculta MCP server listed in servers.json.
// Tools are discovered at run time, so tools added by a Sculta update show up by themselves.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createHmac } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

const { SCULTA_BIN, SCULTA_WORK, PUBLIC_URL, CREDENTIALS_DIRECTORY } = process.env;
const BIN = realpathSync(SCULTA_BIN), WORK = realpathSync(SCULTA_WORK);
const KEY = readFileSync(join(CREDENTIALS_DIRECTORY, "linkkey"), "utf8").trim();
// Children never see the service's own environment.
const env = { PATH: process.env.PATH, HOME: WORK, TMPDIR: "/tmp", LANG: "C.UTF-8" };
const log = m => process.stderr.write(`[plinth] ${m}\n`);
const send = m => process.stdout.write(JSON.stringify(m) + "\n");
const text = (id, t, isError = false) => send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: t }], isError } });
const pass = (id, r) => send({ jsonrpc: "2.0", id, ...(r.error ? { error: r.error } : { result: r.result }) });
let seq = 0;

class Child {
  constructor(def) { this.def = def; this.pending = new Map(); this.start(); }
  start() {
    const p = this.p = spawn(join(BIN, this.def.bin), this.def.args.map(a => a.replace("{work}", WORK)), { cwd: WORK, env, stdio: ["pipe", "pipe", "inherit"] });
    p.stdin.on("error", () => {});
    createInterface({ input: p.stdout }).on("line", l => {
      let m; try { m = JSON.parse(l); } catch { return; }
      const done = this.pending.get(m.id); if (done) { this.pending.delete(m.id); done(m); }
    });
    const down = () => {
      if (this.p !== p) return; this.p = null;
      for (const done of this.pending.values()) done({ error: { code: -32603, message: `${this.def.bin} stopped. It restarts on the next call with an empty scene` } });
      this.pending.clear();
    };
    p.on("error", down); p.on("exit", down);
  }
  ask(method, params = {}) {
    if (!this.p) this.start();
    const id = ++seq;
    return new Promise(r => { this.pending.set(id, r); this.p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
  }
}

const kids = JSON.parse(readFileSync(new URL("./servers.json", import.meta.url))).filter(d => {
  if (existsSync(join(BIN, d.bin))) return true;
  if (d.required) throw Error(`${d.bin} is missing from ${BIN}`);
  log(`${d.bin} is not in this Sculta version; skipping it`);
}).map(d => new Child(d));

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

const LINK = { name: "file_link", description: "Get a download link, valid for 1 hour, for a file exported to the server's work folder. Use after eval/export so the user can download the model.", inputSchema: { type: "object", properties: { path: { type: "string", description: "Path as passed to eval.out or export.path, e.g. part.glb" } }, required: ["path"] } };
const owner = new Map(); // public tool name -> { kid, name }
async function listTools() {
  const replies = await Promise.all(kids.map(k => k.ask("tools/list"))), all = [];
  owner.clear();
  replies.forEach((r, i) => {
    const kid = kids[i];
    if (r.error) { if (kid.def.required) throw Error(r.error.message); return log(`${kid.def.bin}: ${r.error.message}`); }
    for (const t of r.result.tools) {
      const name = owner.has(t.name) || t.name === LINK.name ? `${kid.def.bin.replaceAll("-", "_")}_${t.name}` : t.name;
      owner.set(name, { kid, name: t.name }); all.push({ ...t, name });
    }
  });
  return [...all, LINK];
}

async function callTool(id, params) {
  const args = { ...params.arguments };
  if (params.name === LINK.name) {
    try {
      if (typeof args.path !== "string" || !args.path) throw Error("missing path");
      const file = confine(args.path);
      if (!statSync(file, { throwIfNoEntry: false })?.isFile()) throw Error(`no such file '${args.path}'`);
      const rel = relative(WORK, file), exp = Math.floor(Date.now() / 1000) + 3600;
      const sig = createHmac("sha256", KEY).update(`${exp}\n${rel}`).digest("hex");
      return text(id, `${PUBLIC_URL}/dl/${exp}/${sig}/${rel.split(sep).map(encodeURIComponent).join("/")}`);
    } catch (e) { return text(id, `ERR: ${e.message}`, true); }
  }
  if (!owner.size) await listTools();
  const t = owner.get(params.name);
  if (!t) return text(id, `ERR: unknown tool '${params.name}'`, true);
  try { for (const k of t.kid.def.confine ?? []) if (typeof args[k] === "string") args[k] = confine(args[k]); } catch (e) { return text(id, `ERR: ${e.message}`, true); }
  pass(id, await t.kid.ask("tools/call", { ...params, name: t.name, arguments: args }));
}

async function handle({ id, method, params = {} }) {
  if (id === undefined) return; // notifications: Sculta's servers ignore them
  if (method === "initialize") return pass(id, (await Promise.all(kids.map(k => k.ask(method, params))))[0]);
  if (method === "tools/list") return send({ jsonrpc: "2.0", id, result: { tools: await listTools() } });
  if (method === "tools/call") return callTool(id, params);
  pass(id, await kids[0].ask(method, params)); // ping, prompts/*, resources/*
}

let open = 0, closed = false;
const quit = () => { if (closed && !open) { for (const k of kids) k.p?.kill(); process.exit(0); } };
createInterface({ input: process.stdin }).on("line", l => {
  let m; try { m = JSON.parse(l); } catch { return; }
  open++;
  handle(m).catch(e => m.id !== undefined && send({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: e.message } })).finally(() => { open--; quit(); });
}).on("close", () => { closed = true; quit(); });
