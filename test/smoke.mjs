// Checks a set of Sculta binaries through merge.mjs. Run by update.sh before every switch.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { statSync } from "node:fs";
import { checks } from "./checks.mjs";

const limit = setTimeout(() => { console.error("FAIL: the test timed out"); process.exit(1); }, 120_000);
const client = new Client({ name: "smoke", version: "1" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../app/merge.mjs", import.meta.url))], env: process.env, stderr: "inherit" }));
const t = await checks(client);
t.ok("exported files exist", ["glb", "step", "stl", "png"].every(e => statSync(`${process.env.SCULTA_WORK}/t_plate.${e}`).size > 500));
await client.close(); clearTimeout(limit);
process.exit(t.done());
