// Checks a running install from the outside: node test/http.mjs https://your-address < token-file
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { checks } from "./checks.mjs";

// The address may carry the secret part: https://example.com/mcp/0123abc
const [, url, secretPart] = /^(.*?)(?:\/mcp(\/[0-9a-f]+)?)?$/.exec(process.argv[2].replace(/\/$/, "")), entry = `/mcp${secretPart ?? ""}`, closed = secretPart ? 404 : 401;
const auth = { Authorization: `Bearer ${readFileSync(0, "utf8").trim()}` };
const connect = async (headers = auth) => { const c = new Client({ name: "http", version: "1" }); await c.connect(new StreamableHTTPClientTransport(new URL(`${url}${entry}`), { requestInit: { headers } })); return c; };
const a = await connect(), b = await connect(), t = await checks(a);
const status = async (path, init) => (await fetch(url + path, init)).status;
t.ok("no token is refused", await status(entry, { method: "POST", body: "{}" }) === 401);
t.ok("wrong token is refused", await status(entry, { method: "POST", body: "{}", headers: { "X-API-Key": "wrong" } }) === 401);
const visit = accept => fetch(`${url}${entry}`, { headers: { accept } }), person = await visit("text/html,*/*;q=0.8"), robot = await visit("application/json, text/event-stream"), page = await person.text();
t.ok("a browser gets a page, an app gets JSON", person.status === 401 && /^text\/html/.test(person.headers.get("content-type")) && page.includes(`${entry}</code>`) && !/plinth|sculta-|github/i.test(page.replace(url, "")) && person.headers.has("www-authenticate") && robot.status === 401 && (await robot.json()).error === "unauthorized" && robot.headers.has("www-authenticate"), page);
t.ok("upload without a token is refused", await status("/files/t_up.stl", { method: "PUT", body: "x" }) === closed);
const other = await t.call("inspect", {}, b); t.ok("sessions are separate", !/\bpa:/.test(other.text), other.text);
// ChatGPT opens a new session for every call and sends a chat id instead
const say = async (chat, name, args) => { const c = await connect(), r = await c.callTool({ name, arguments: args, _meta: { "openai/session": chat } }); await c.close(); return r.content[0].text; };
const chat = `t-${Date.now()}`; await say(chat, "eval", { code: "pc = box(2,2,2)" });
const later = await say(chat, "inspect", {}), elsewhere = await say(`${chat}x`, "inspect", {});
t.ok("a chat keeps its scene across sessions", /\bpc:/.test(later), later); t.ok("another chat starts empty", !/\bpc:/.test(elsewhere), elsewhere);
await say(chat, "save_project", { name: chat }); const reopened = await say(`${chat}y`, "open_project", { name: chat }), then = await say(`${chat}y`, "eval", { code: "pc = pc | cut(cyl(0.5,4))" });
t.ok("open a project in another chat and change it", /Opened/.test(reopened) && /\bpc:.*g=1/.test(then), reopened + then); await say(chat, "trash", { type: "project", name: chat });
const link = (await t.call("file_link", { path: "t_plate.stl" })).text, path = new URL(link).pathname, file = Buffer.from(await (await fetch(url + path)).arrayBuffer());
t.ok("download", file.length > 500, file); t.ok("changed link is refused", await status(path.replace(".stl", ".glb")) === 403);
const shownAt = new URL((await t.call("show_3d", { title: '<b>"Plate' })).text.split("\n")[0]).pathname, pv = await fetch(url + shownAt), pageText = await pv.text();
t.ok("preview page", pv.status === 200 && pageText.includes("&#60;b&#62;") && !pageText.includes("<b>\"") && /script-src 'self'/.test(pv.headers.get("content-security-policy")), pageText.slice(0, 200));
const glb = await fetch(`${url}${shownAt}model.glb`), usdz = await fetch(`${url}${shownAt}model.usdz`), stl = await fetch(`${url}${shownAt}model.stl?download`);
t.ok("preview files", Buffer.from(await glb.arrayBuffer()).subarray(0, 4).equals(Buffer.from("glTF")) && usdz.headers.get("content-type") === "model/vnd.usdz+zip" && !usdz.headers.has("content-disposition") && /attachment/.test(stl.headers.get("content-disposition")));
t.ok("viewer files", (await fetch(`${url}/viewer/three.min.js`)).status === 200 && await status("/viewer/../gateway.mjs") === closed && await status("/viewer/page.html") === closed);
t.ok("changed preview link is refused", await status(shownAt.replace(/[0-9a-f]\/$/, c => `${c[0] === "0" ? "1" : "0"}/`)) === 403 && await status(shownAt.replace(/\/preview\/\d/, "/preview/9")) === 403 && await status(`${shownAt}title.txt`) === 404 && await status(`${shownAt}..%2f..%2fx`) === 404);
t.ok("upload", await status("/files/t_up.stl", { method: "PUT", headers: auth, body: file }) === 201);
t.ok("bad upload name is refused", await status("/files/..%2Fx", { method: "PUT", headers: auth, body: "x" }) === 400);
const loaded = await t.call("eval", { code: 'pu = load("t_up.stl")' }); t.ok("use an uploaded file", !loaded.bad && /\bpu:/.test(loaded.text), loaded.text);

// Sign-in, the way ChatGPT and other OAuth apps do it
const get = async p => (await fetch(url + p)).json(), form = (p, data) => fetch(url + p, { method: "POST", body: new URLSearchParams(data), redirect: "manual" });
const local = u => new URL(u).pathname, sha = s => createHash("sha256").update(s).digest("base64url"), token = auth.Authorization.slice(7);
const challenge = (await fetch(`${url}${entry}`, { method: "POST", body: "{}" })).headers.get("www-authenticate") ?? "", metaUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];
t.ok("401 points to sign-in", !!metaUrl, challenge);
const as = await get(`/.well-known/oauth-authorization-server${secretPart ? entry : ""}`), pr = await get(local(metaUrl));
t.ok("sign-in details", pr.resource.endsWith(entry) && pr.authorization_servers[0] === as.issuer && as.code_challenge_methods_supported.includes("S256"), JSON.stringify(pr));
const signup = uris => fetch(url + local(as.registration_endpoint), { method: "POST", body: JSON.stringify({ client_name: "<b>x", redirect_uris: uris }) });
t.ok("unsafe return address is refused", (await signup(["http://evil.example/cb"])).status === 400 && (await signup(["javascript:alert(1)"])).status === 400);
const redirect_uri = "https://app.example/callback", client_id = (await (await signup([redirect_uri, "http://127.0.0.1:1/cb"])).json()).client_id, verifier = "v".repeat(50);
const ask = { response_type: "code", client_id, redirect_uri, state: 's"<1', code_challenge: sha(verifier), code_challenge_method: "S256", resource: pr.resource };
const show = async q => { const r = await fetch(`${url}${local(as.authorization_endpoint)}?${new URLSearchParams(q)}`, { redirect: "manual" }); return { status: r.status, text: await r.text(), headers: r.headers }; };
const shown = await show(ask); t.ok("sign-in page", !/plinth|sculta modeling/i.test(shown.text) && shown.status === 200 && shown.text.includes("app.example") && !shown.text.includes('s"<1') && /frame-ancestors 'none'/.test(shown.headers.get("content-security-policy")), shown.text);
t.ok("other return address is refused", (await show({ ...ask, redirect_uri: "https://evil.example/callback" })).status === 400);
t.ok("any port on this computer is fine", (await show({ ...ask, redirect_uri: "http://127.0.0.1:5555/cb" })).status === 200);
t.ok("edited app id is refused", (await show({ ...ask, client_id: `x${client_id}` })).status === 400);
t.ok("sign-in without PKCE is refused", (await show({ ...ask, code_challenge: "" })).status === 400);
t.ok("sign-in for another server is refused", (await show({ ...ask, resource: "https://other.example/mcp" })).status === 400);
t.ok("wrong token can't sign in", (await form(local(as.authorization_endpoint), { ...ask, token: "wrong" })).status === 401);
const signIn = async () => { const r = await form(local(as.authorization_endpoint), { ...ask, token }); return new URL(r.headers.get("location") ?? "http://none"); };
const back = await signIn(); t.ok("sign-in returns to the app", back.origin === "https://app.example" && back.searchParams.get("state") === ask.state && !!back.searchParams.get("code"), back);
const trade = (code, more = {}) => form(local(as.token_endpoint), { grant_type: "authorization_code", code, client_id, redirect_uri, code_verifier: verifier, ...more });
t.ok("wrong PKCE proof is refused", (await trade((await signIn()).searchParams.get("code"), { code_verifier: "w".repeat(50) })).status === 400);
const got = await (await trade(back.searchParams.get("code"))).json(); t.ok("app gets its own token", !!got.access_token && !!got.refresh_token && !JSON.stringify(got).includes(token), Object.keys(got));
t.ok("a code works once", (await trade(back.searchParams.get("code"))).status === 400);
if (secretPart) {
  const seen = await Promise.all(["/", "/mcp", "/mcp/0000000000000000", "/authorize", "/register", "/token", "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server"].map(p => status(p, { headers: { accept: "text/html" } })));
  t.ok("without the secret part there is nothing to find", seen.every(s => s === 404), seen);
}
const c = await connect({ Authorization: `Bearer ${got.access_token}` }); t.ok("signed-in app can use the tools", (await c.listTools()).tools.length > 4); await c.close();
const bearer = v => ({ method: "POST", body: "{}", headers: { Authorization: `Bearer ${v}` } });
t.ok("refresh token, code and app id aren't access", (await Promise.all([got.refresh_token, back.searchParams.get("code"), client_id].map(v => status(entry, bearer(v))))).every(s => s === 401));
t.ok("app token can't upload", await status("/files/t_x.stl", { ...bearer(got.access_token), method: "PUT" }) === closed);
const more = await (await form(local(as.token_endpoint), { grant_type: "refresh_token", refresh_token: got.refresh_token, client_id })).json(); t.ok("refresh", !!more.access_token, JSON.stringify(more));
t.ok("refresh for another app is refused", (await form(local(as.token_endpoint), { grant_type: "refresh_token", refresh_token: got.refresh_token, client_id: (await (await signup(["https://two.example/"])).json()).client_id })).status === 400);
// Knowing another app's chat or session id isn't enough to see or clear its model
const raw = async (headers, name, args, meta, method = "POST") => { const r = await fetch(`${url}${entry}`, { method, headers: { ...headers, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: method === "POST" ? JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args, ...(meta ? { _meta: meta } : {}) } }) : undefined }); return method === "POST" ? (await r.json()).result.content[0].text : ""; };
const app = { Authorization: `Bearer ${got.access_token}` }, renewed = { Authorization: `Bearer ${more.access_token}` }, mark = /\bps:/;
for (const [kind, meta, extra] of [["chat", { "openai/session": `${chat}z` }, {}], ["Claude chat", { "com.anthropic/session": `${chat}z` }, {}], ["session", null, { "mcp-session-id": `${chat}z` }]]) {
  await raw({ ...app, ...extra }, "eval", { code: "ps = box(1,1,1)" }, meta);
  const seen = await raw({ ...auth, ...extra }, "inspect", {}, meta); await raw({ ...auth, ...extra }, "", {}, null, "DELETE");
  const kept = await raw({ ...renewed, ...extra }, "inspect", {}, meta);
  t.ok(`another app can't use this ${kind} id`, !mark.test(seen) && mark.test(kept), seen + kept);
}
await a.close(); await b.close(); process.exit(t.done());
