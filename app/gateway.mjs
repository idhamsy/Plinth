// Public edge: a token or sign-in for /mcp, the token for uploads, signed links that expire for downloads.
// Listens on loopback only; put HTTPS in front of it.
import http from "node:http";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { constants, createReadStream, createWriteStream, readFileSync, readdirSync, realpathSync } from "node:fs";
import { open, rename, unlink } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { basename, join, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { createOAuth } from "./oauth.mjs";
import { FILES, signedText } from "./previews.mjs";
import { noteFor } from "./studio.mjs";

const { CREDENTIALS_DIRECTORY: CREDS, SCULTA_WORK, PUBLIC_URL, PORT = "8090", MCP_PORT = "9201" } = process.env;
const WORK = realpathSync(SCULTA_WORK), secret = n => readFileSync(join(CREDS, n), "utf8").trim();
const TOKEN = secret("token"), KEY = secret("linkkey"), MAX_UPLOAD = 100 * 1024 * 1024;
if (TOKEN.length < 32 || KEY.length < 32) throw Error("token and linkkey must be at least 32 characters");
// Optional secret part of the connector address (--secret-address). Without it, nothing here says what is running.
const HIDDEN = (() => { try { return secret("address"); } catch { return ""; } })();
if (HIDDEN && !/^[0-9a-f]{16,64}$/.test(HIDDEN)) throw Error("address must be 16 or more hex characters, or empty");
const ENTRY = HIDDEN ? `/mcp/${HIDDEN}` : "/mcp";
const oauth = createOAuth({ publicUrl: PUBLIC_URL, token: TOKEN, secret: KEY, hidden: HIDDEN });
const INTERNAL = createHmac("sha256", KEY).update("plinth-internal").digest("hex"); // proves to mcp.mjs that a request came through here
const hash = s => createHash("sha256").update(s).digest(), same = (a, b) => timingSafeEqual(hash(a), hash(b));
const reply = (res, code, body, extra = {}) => { res.writeHead(code, { "content-type": "application/json", ...extra }); res.end(JSON.stringify(body) + "\n"); };

async function download(req, res, path) {
  const [, , exp, sig = "", ...rest] = path.split("/"), rel = rest.map(decodeURIComponent).join("/");
  const good = same(sig, createHmac("sha256", KEY).update(`${exp}\n${rel}`).digest("hex"));
  if (!good || !(Number(exp) > Date.now() / 1000)) return reply(res, 403, { error: "link invalid or expired" });
  // Open first, then check what was actually opened, so the file can't be swapped in between.
  if (/\.png$/i.test(rel)) return picture(req, res, rel);
  await sendFile(req, res, rel);
}

// Pictures open in the browser. One that is still being made gets a page that checks again by itself.
async function picture(req, res, rel) {
  try { return await sendFile(req, res, rel, "image/png", null, { "content-security-policy": "default-src 'none'; sandbox" }); }
  catch (e) { if (e.code !== "ENOENT") throw e; }
  const note = await readText(noteFor(rel), 20);
  if (note === "working") return sorry(res, 200, "Your photo is being made", "This usually takes 1 to 10 minutes. This page checks again by itself, so you can leave it open.", { refresh: "10" });
  sorry(res, 404, note ? "This photo didn't work" : "This picture is gone", "Ask your AI app to make it again.");
}
const readText = async (rel, most) => { try { const { f } = await openSafely(rel); try { const { buffer, bytesRead } = await f.read(Buffer.alloc(most), 0, most, 0); return buffer.subarray(0, bytesRead).toString("utf8"); } finally { await f.close(); } } catch { return ""; } };

// Everything from the work folder goes through here: open it, check what was really opened, and only then use it.
async function openSafely(rel) {
  const f = await open(resolve(WORK, rel), constants.O_RDONLY | constants.O_NONBLOCK);
  let file, size;
  try {
    const info = await f.stat(); size = info.size; file = realpathSync(`/proc/self/fd/${f.fd}`);
    if (!info.isFile() || !file.startsWith(WORK + sep)) throw Object.assign(Error("forbidden"), { status: 403 });
  } catch (e) { await f.close(); throw e; }
  return { f, file, size };
}

async function sendFile(req, res, rel, type = "application/octet-stream", name, extra = {}) {
  const { f, file, size } = await openSafely(rel);
  res.writeHead(200, { "content-type": type, "content-length": size, ...(name === null ? {} : { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name ?? basename(file))}` }), "x-content-type-options": "nosniff", "cache-control": "private, no-store", ...extra });
  if (req.method === "HEAD") { await f.close(); return res.end(); }
  await pipeline(createReadStream(null, { fd: f }), res);
}

// 3D preview pages. The viewer's own files are the same for everyone; models need a signed link.
const VIEWER = new Map([["three.min.js", "text/javascript"], ["OrbitControls.js", "text/javascript"], ["GLTFLoader.js", "text/javascript"], ["viewer.js", "text/javascript"], ["viewer.css", "text/css"]].map(([n, type]) => [n, { type, body: gzipSync(readFileSync(new URL(`./viewer/${n}`, import.meta.url))) }]));
const PAGE = readFileSync(new URL("./viewer/page.html", import.meta.url), "utf8");
const LABELS = { "model.glb": ["GLB", "3D viewers, web and games"], "model.stl": ["STL", "3D printing"], "model.3mf": ["3MF", "3D printing, with colours"], "model.step": ["STEP", "CAD apps"], "model.usdz": ["USDZ", "iPhone and iPad"] };
const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const html = (res, code, body, extra = {}) => { res.writeHead(code, { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-robots-tag": "noindex", "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self' blob:; img-src 'self' data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", ...extra }); res.end(body); };
const sorry = (res, code, title, t, extra) => html(res, code, `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="stylesheet" href="/viewer/viewer.css"><header><h1>${title}</h1><p>${t}</p></header>`, extra);

const WELCOME = `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Nothing to open here</title><link rel="stylesheet" href="/viewer/viewer.css"><body class="note"><header><h1>Nothing to open here</h1><p>This address is for apps, not for browsers. Add it to your app as a connector or remote MCP server:</p><p><code class="address">${esc(`${PUBLIC_URL}${ENTRY}`)}</code></p><p>Your app then asks you for your access token.</p></header>`;

// The in-chat view runs on the AI app's own address, so it may read these. They hold nothing without a signed link.
const SHARED = { "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin" };

async function preview(req, res, path, query) {
  const [, , exp, sig = "", id = "", file, ...more] = path.split("/"), page = !file;
  const good = same(sig, createHmac("sha256", KEY).update(signedText(exp, id)).digest("hex")) && /^[0-9a-f]{24}$/.test(id) && !more.length;
  if (!good) return page ? sorry(res, 403, "This link doesn't work", "Check that you copied all of it, or ask for a new one.") : reply(res, 403, { error: "link invalid" });
  if (!(Number(exp) > Date.now() / 1000)) return page ? sorry(res, 410, "This preview has expired", "Previews last 24 hours. Ask your AI app for a new link.") : reply(res, 410, { error: "link expired" }, SHARED);
  const dir = join(".previews", id), title = (await readText(join(dir, "title.txt"), 400)).slice(0, 80);
  if (!title) return page ? sorry(res, 410, "This preview is gone", "Ask your AI app for a new link.") : reply(res, 404, { error: "not found" });
  if (page) {
    if (!path.endsWith("/")) { res.writeHead(308, { location: `${path}/` }); return res.end(); }
    const have = readdirSync(resolve(WORK, dir)), list = Object.keys(LABELS).filter(f => have.includes(f)).map(f => `<li><a href="${f}?download" download><b>${LABELS[f][0]}</b><span>${LABELS[f][1]}</span></a></li>`).join("");
    return html(res, 200, PAGE.replaceAll(/@(TITLE|FILES)@/g, (_, k) => k === "TITLE" ? esc(title) : list));
  }
  if (!Object.hasOwn(FILES, file)) return reply(res, 404, { error: "not found" });
  // Phone AR viewers open the file directly, so only the download links ask the browser to save it.
  const save = query === "download" ? `${title.replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() || "model"}${file.slice(5)}` : null;
  await sendFile(req, res, join(dir, file), FILES[file], save, SHARED);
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
  if (path.startsWith("/viewer/") && VIEWER.has(path.slice(8)) && ["GET", "HEAD"].includes(req.method)) {
    const v = VIEWER.get(path.slice(8)); res.writeHead(200, { "content-type": `${v.type}; charset=utf-8`, "content-encoding": "gzip", "content-length": v.body.length, "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff", ...SHARED });
    return res.end(req.method === "HEAD" ? undefined : v.body);
  }
  if (path.startsWith("/preview/") && ["GET", "HEAD"].includes(req.method)) return preview(req, res, path, query);
  if (await oauth.handle(req, res, path, query)) return;
  const key = req.headers["x-api-key"] ?? (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  const entry = same(path, ENTRY), owner = same(key, TOKEN), app = !owner && entry ? oauth.open(key) : null;
  // With a secret address, everything else looks like there is nothing there.
  if (HIDDEN && !entry && !(owner && path.startsWith("/files/"))) return reply(res, 404, { error: "not found" });
  // Someone opened the address in a browser. Apps don't ask for a web page, so they still get the plain answer.
  if (!owner && !app && req.method === "GET" && (HIDDEN ? same(path, ENTRY) : ["/", "/mcp"].includes(path)) && /\btext\/html\b/.test(req.headers.accept ?? "")) return html(res, 401, WELCOME, { "www-authenticate": oauth.challenge, vary: "accept" });
  if (!owner && !app) return reply(res, 401, { error: "unauthorized" }, { "www-authenticate": oauth.challenge });
  if (entry) return proxy(req, res, app ? app.g : "token");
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
