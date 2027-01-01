// Checks a running install from the outside: node test/http.mjs https://your-address < token-file
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { readFileSync } from "node:fs";
import { checks } from "./checks.mjs";

const url = process.argv[2].replace(/\/$/, ""), auth = { Authorization: `Bearer ${readFileSync(0, "utf8").trim()}` };
const connect = async () => { const c = new Client({ name: "http", version: "1" }); await c.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: auth } })); return c; };
const a = await connect(), b = await connect(), t = await checks(a);
const status = async (path, init) => (await fetch(url + path, init)).status;
t.ok("no token is refused", await status("/mcp", { method: "POST", body: "{}" }) === 401);
t.ok("wrong token is refused", await status("/mcp", { method: "POST", body: "{}", headers: { "X-API-Key": "wrong" } }) === 401);
t.ok("upload without a token is refused", await status("/files/t_up.stl", { method: "PUT", body: "x" }) === 401);
const other = await t.call("inspect", {}, b); t.ok("sessions are separate", !/\bpa:/.test(other.text), other.text);
const link = (await t.call("file_link", { path: "t_plate.stl" })).text, path = new URL(link).pathname, file = Buffer.from(await (await fetch(url + path)).arrayBuffer());
t.ok("download", file.length > 500, file); t.ok("changed link is refused", await status(path.replace(".stl", ".glb")) === 403);
t.ok("upload", await status("/files/t_up.stl", { method: "PUT", headers: auth, body: file }) === 201);
t.ok("bad upload name is refused", await status("/files/..%2Fx", { method: "PUT", headers: auth, body: "x" }) === 400);
const loaded = await t.call("eval", { code: 'pu = load("t_up.stl")' }); t.ok("use an uploaded file", !loaded.bad && /\bpu:/.test(loaded.text), loaded.text);
await a.close(); await b.close(); process.exit(t.done());
