// Checks a set of Sculta binaries through app/mcp.mjs. Run by update.sh before every switch.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { readFileSync, statSync } from "node:fs";
import { checks } from "./checks.mjs";

const port = await new Promise(r => { const s = createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
const server = spawn(process.execPath, [fileURLToPath(new URL("../app/mcp.mjs", import.meta.url))], { env: { ...process.env, MCP_PORT: String(port) }, stdio: ["ignore", "inherit", "inherit"] });
const end = code => { server.kill(); process.exit(code); };
server.on("exit", () => { console.error("FAIL: the server stopped"); process.exit(1); });
setTimeout(() => { console.error("FAIL: the test timed out"); end(1); }, 120_000);
const url = `http://127.0.0.1:${port}`, scenes = async () => (await (await fetch(`${url}/health`)).json()).scenes;
for (let i = 0; i < 100; i++) { try { await scenes(); break; } catch { await new Promise(r => setTimeout(r, 100)); } }

const pass = createHmac("sha256", readFileSync(`${process.env.CREDENTIALS_DIRECTORY}/linkkey`, "utf8").trim()).update("plinth-internal").digest("hex");
const connect = async () => { const c = new Client({ name: "smoke", version: "1" }); await c.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { "x-plinth-internal": pass } } })); return c; };
for (let i = 0; i < 30; i++) await (await connect()).listTools();
const skipped = (await fetch(`${url}/mcp`, { method: "POST", body: "{}" })).status;
const idle = await scenes(), t = await checks(await connect());
t.ok("connecting alone opens no scenes", idle === 0, idle);
t.ok("skipping the gateway is refused", skipped === 401, skipped);
t.ok("exported files exist", ["glb", "step", "stl", "png"].every(e => statSync(`${process.env.SCULTA_WORK}/t_plate.${e}`).size > 500));
end(t.done());
