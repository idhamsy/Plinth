// Checks a running install from the outside: node test/http.mjs https://your-address < token-file
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { checks } from "./checks.mjs";

const url = process.argv[2].replace(/\/$/, ""), auth = { Authorization: `Bearer ${readFileSync(0, "utf8").trim()}` };
const connect = async (headers = auth) => { const c = new Client({ name: "http", version: "1" }); await c.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers } })); return c; };
const a = await connect(), b = await connect(), t = await checks(a);
const status = async (path, init) => (await fetch(url + path, init)).status;
t.ok("no token is refused", await status("/mcp", { method: "POST", body: "{}" }) === 401);
t.ok("wrong token is refused", await status("/mcp", { method: "POST", body: "{}", headers: { "X-API-Key": "wrong" } }) === 401);
t.ok("upload without a token is refused", await status("/files/t_up.stl", { method: "PUT", body: "x" }) === 401);
const other = await t.call("inspect", {}, b); t.ok("sessions are separate", !/\bpa:/.test(other.text), other.text);
// ChatGPT opens a new session for every call and sends a chat id instead
const say = async (chat, name, args) => { const c = await connect(), r = await c.callTool({ name, arguments: args, _meta: { "openai/session": chat } }); await c.close(); return r.content[0].text; };
const chat = `t-${Date.now()}`; await say(chat, "eval", { code: "pc = box(2,2,2)" });
const later = await say(chat, "inspect", {}), elsewhere = await say(`${chat}x`, "inspect", {});
t.ok("a chat keeps its scene across sessions", /\bpc:/.test(later), later); t.ok("another chat starts empty", !/\bpc:/.test(elsewhere), elsewhere);
const link = (await t.call("file_link", { path: "t_plate.stl" })).text, path = new URL(link).pathname, file = Buffer.from(await (await fetch(url + path)).arrayBuffer());
t.ok("download", file.length > 500, file); t.ok("changed link is refused", await status(path.replace(".stl", ".glb")) === 403);
t.ok("upload", await status("/files/t_up.stl", { method: "PUT", headers: auth, body: file }) === 201);
t.ok("bad upload name is refused", await status("/files/..%2Fx", { method: "PUT", headers: auth, body: "x" }) === 400);
const loaded = await t.call("eval", { code: 'pu = load("t_up.stl")' }); t.ok("use an uploaded file", !loaded.bad && /\bpu:/.test(loaded.text), loaded.text);

// Sign-in, the way ChatGPT and other OAuth apps do it
const get = async p => (await fetch(url + p)).json(), form = (p, data) => fetch(url + p, { method: "POST", body: new URLSearchParams(data), redirect: "manual" });
const local = u => new URL(u).pathname, sha = s => createHash("sha256").update(s).digest("base64url"), token = auth.Authorization.slice(7);
const challenge = (await fetch(`${url}/mcp`, { method: "POST", body: "{}" })).headers.get("www-authenticate") ?? "", metaUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];
t.ok("401 points to sign-in", !!metaUrl, challenge);
const as = await get("/.well-known/oauth-authorization-server"), pr = await get(local(metaUrl));
t.ok("sign-in details", pr.resource.endsWith("/mcp") && pr.authorization_servers[0] === as.issuer && as.code_challenge_methods_supported.includes("S256"), JSON.stringify(pr));
const signup = uris => fetch(url + local(as.registration_endpoint), { method: "POST", body: JSON.stringify({ client_name: "<b>x", redirect_uris: uris }) });
t.ok("unsafe return address is refused", (await signup(["http://evil.example/cb"])).status === 400 && (await signup(["javascript:alert(1)"])).status === 400);
const redirect_uri = "https://app.example/callback", client_id = (await (await signup([redirect_uri, "http://127.0.0.1:1/cb"])).json()).client_id, verifier = "v".repeat(50);
const ask = { response_type: "code", client_id, redirect_uri, state: 's"<1', code_challenge: sha(verifier), code_challenge_method: "S256", resource: pr.resource };
const show = async q => { const r = await fetch(`${url}/authorize?${new URLSearchParams(q)}`, { redirect: "manual" }); return { status: r.status, text: await r.text(), headers: r.headers }; };
const shown = await show(ask); t.ok("sign-in page", shown.status === 200 && shown.text.includes("app.example") && !shown.text.includes('s"<1') && /frame-ancestors 'none'/.test(shown.headers.get("content-security-policy")), shown.text);
t.ok("other return address is refused", (await show({ ...ask, redirect_uri: "https://evil.example/callback" })).status === 400);
t.ok("any port on this computer is fine", (await show({ ...ask, redirect_uri: "http://127.0.0.1:5555/cb" })).status === 200);
t.ok("edited app id is refused", (await show({ ...ask, client_id: `x${client_id}` })).status === 400);
t.ok("sign-in without PKCE is refused", (await show({ ...ask, code_challenge: "" })).status === 400);
t.ok("sign-in for another server is refused", (await show({ ...ask, resource: "https://other.example/mcp" })).status === 400);
t.ok("wrong token can't sign in", (await form("/authorize", { ...ask, token: "wrong" })).status === 401);
const signIn = async () => { const r = await form("/authorize", { ...ask, token }); return new URL(r.headers.get("location") ?? "http://none"); };
const back = await signIn(); t.ok("sign-in returns to the app", back.origin === "https://app.example" && back.searchParams.get("state") === ask.state && !!back.searchParams.get("code"), back);
const trade = (code, more = {}) => form("/token", { grant_type: "authorization_code", code, client_id, redirect_uri, code_verifier: verifier, ...more });
t.ok("wrong PKCE proof is refused", (await trade((await signIn()).searchParams.get("code"), { code_verifier: "w".repeat(50) })).status === 400);
const got = await (await trade(back.searchParams.get("code"))).json(); t.ok("app gets its own token", !!got.access_token && !!got.refresh_token && !JSON.stringify(got).includes(token), Object.keys(got));
t.ok("a code works once", (await trade(back.searchParams.get("code"))).status === 400);
const c = await connect({ Authorization: `Bearer ${got.access_token}` }); t.ok("signed-in app can use the tools", (await c.listTools()).tools.length > 4); await c.close();
const bearer = v => ({ method: "POST", body: "{}", headers: { Authorization: `Bearer ${v}` } });
t.ok("refresh token, code and app id aren't access", (await Promise.all([got.refresh_token, back.searchParams.get("code"), client_id].map(v => status("/mcp", bearer(v))))).every(s => s === 401));
t.ok("app token can't upload", await status("/files/t_x.stl", { ...bearer(got.access_token), method: "PUT" }) === 401);
const more = await (await form("/token", { grant_type: "refresh_token", refresh_token: got.refresh_token, client_id })).json(); t.ok("refresh", !!more.access_token, JSON.stringify(more));
t.ok("refresh for another app is refused", (await form("/token", { grant_type: "refresh_token", refresh_token: got.refresh_token, client_id: (await (await signup(["https://two.example/"])).json()).client_id })).status === 400);
await a.close(); await b.close(); process.exit(t.done());
