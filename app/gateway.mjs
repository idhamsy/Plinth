// Public edge: a token or sign-in for /mcp, the token for uploads, signed links that expire for downloads.
// Listens on loopback only; put HTTPS in front of it.
import http from "node:http";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { constants, createReadStream, createWriteStream, readFileSync, realpathSync } from "node:fs";
import { open, rename, unlink } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { basename, join, resolve, sep } from "node:path";
import { createOAuth } from "./oauth.mjs";

const { CREDENTIALS_DIRECTORY: CREDS, SCULTA_WORK, PUBLIC_URL, PORT = "8090", MCP_PORT = "9201" } = process.env;
const WORK = realpathSync(SCULTA_WORK), secret = n => readFileSync(join(CREDS, n), "utf8").trim();
const TOKEN = secret("token"), KEY = secret("linkkey"), MAX_UPLOAD = 100 * 1024 * 1024;
if (TOKEN.length < 32 || KEY.length < 32) throw Error("token and linkkey must be at least 32 characters");
const oauth = createOAuth({ publicUrl: PUBLIC_URL, token: TOKEN, secret: KEY });
const INTERNAL = createHmac("sha256", KEY).update("plinth-internal").digest("hex"); // proves to mcp.mjs that a request came through here
const hash = s => createHash("sha256").update(s).digest(), same = (a, b) => timingSafeEqual(hash(a), hash(b));
const reply = (res, code, body, extra = {}) => { res.writeHead(code, { "content-type": "application/json", ...extra }); res.end(JSON.stringify(body) + "\n"); };

async function download(req, res, path) {
  const [, , exp, sig = "", ...rest] = path.split("/"), rel = rest.map(decodeURIComponent).join("/");
  const good = same(sig, createHmac("sha256", KEY).update(`${exp}\n${rel}`).digest("hex"));
  if (!good || !(Number(exp) > Date.now() / 1000)) return reply(res, 403, { error: "link invalid or expired" });
  // Open first, then check what was actually opened, so the file can't be swapped in between.
  const f = await open(resolve(WORK, rel), constants.O_RDONLY | constants.O_NONBLOCK);
  let file, size;
  try {
    const info = await f.stat(); size = info.size; file = realpathSync(`/proc/self/fd/${f.fd}`);
    if (!info.isFile() || !file.startsWith(WORK + sep)) throw Object.assign(Error("forbidden"), { status: 403 });
  } catch (e) { await f.close(); throw e; }
  res.writeHead(200, { "content-type": "application/octet-stream", "content-length": size, "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(basename(file))}`, "x-content-type-options": "nosniff", "cache-control": "private, no-store" });
  if (req.method === "HEAD") { await f.close(); return res.end(); }
  await pipeline(createReadStream(null, { fd: f }), res);
}

async function upload(req, res, path) {
  const name = decodeURIComponent(path.slice("/files/".length));
  if (!/^\w[\w. -]{0,120}$/.test(name)) return reply(res, 400, { error: "use a plain file name" });
  const tmp = join(WORK, `.upload-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`); let n = 0;
  const limit = new Transform({ transform(c, _, cb) { (n += c.length) > MAX_UPLOAD ? cb(Object.assign(Error("file over 100 MB"), { status: 413 })) : cb(null, c); } });
  try { await pipeline(req, limit, createWriteStream(tmp, { mode: 0o660, flags: "wx" })); await rename(tmp, join(WORK, name)); }
  catch (e) { await unlink(tmp).catch(() => {}); throw e; }
  reply(res, 201, { path: name, bytes: n });
}

function proxy(req, res, caller) {
  const { authorization, "x-api-key": apiKey, host, connection, ...headers } = req.headers; // the token stops here
  const up = http.request({ host: "127.0.0.1", port: MCP_PORT, method: req.method, path: "/mcp", headers: { ...headers, host: `127.0.0.1:${MCP_PORT}`, "x-plinth-caller": caller, "x-plinth-internal": INTERNAL } }, r => {
    res.writeHead(r.statusCode, r.headers); res.flushHeaders(); r.pipe(res); r.on("error", () => res.destroy());
  });
  up.on("error", () => res.headersSent ? res.destroy() : reply(res, 502, { error: "MCP service unavailable" }));
  res.on("close", () => up.destroy()); req.pipe(up);
}

async function route(req, res) {
  const [path, query = ""] = req.url.split("?");
  if (path === "/health") return reply(res, 200, { ok: true });
  if (path.startsWith("/dl/") && ["GET", "HEAD"].includes(req.method)) return download(req, res, path);
  if (await oauth.handle(req, res, path, query)) return;
  const key = req.headers["x-api-key"] ?? (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  const owner = same(key, TOKEN), app = !owner && path === "/mcp" ? oauth.open(key) : null;
  if (!owner && !app) return reply(res, 401, { error: "unauthorized" }, { "www-authenticate": oauth.challenge });
  if (path === "/mcp") return proxy(req, res, app ? app.g : "token");
  if (path.startsWith("/files/") && req.method === "PUT") return upload(req, res, path);
  reply(res, 404, { error: "not found" });
}

const server = http.createServer((req, res) => route(req, res).catch(e => {
  if (res.headersSent) return res.destroy();
  reply(res, e.status ?? (e.code === "ENOENT" ? 404 : 400), { error: e.status ? e.message : "bad request" });
}));
server.requestTimeout = 15 * 60_000; // time to send a request, long enough for a slow 100 MB upload
server.headersTimeout = 15_000;
server.maxConnections = 2000;
server.listen(Number(PORT), "127.0.0.1");
