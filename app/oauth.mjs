// A small OAuth 2.1 server, for apps that can't send a fixed token (ChatGPT on the web is one).
// The app opens a sign-in page, the owner pastes the Plinth token, and the app gets its own short-lived one.
// Nothing is stored: clients, codes and tokens are signed. Changing the Plinth token signs every app out.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ACCESS = 3600, REFRESH = 90 * 86400, CODE = 120;
const sha = s => createHash("sha256").update(s).digest(), now = () => Math.floor(Date.now() / 1000);
const same = (a, b) => timingSafeEqual(sha(a), sha(b));
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const bad = (error, description, status = 400) => Object.assign(Error(description), { oauth: error, status });

// `hidden` is the secret part of the connector address, if there is one. Sign-in then lives under it as well, so
// nothing about it shows to someone who doesn't know the address.
export function createOAuth({ publicUrl, token, secret, hidden = "" }) {
  const entry = hidden ? `/mcp/${hidden}` : "/mcp", issuer = hidden ? `${publicUrl}${entry}` : publicUrl, under = hidden ? entry : "";
  const key = createHmac("sha256", secret).update(`plinth-oauth\n${token}`).digest(), resource = `${publicUrl}${entry}`, used = new Map();
  const mac = body => createHmac("sha256", key).update(body).digest("base64url");
  const sign = data => { const body = Buffer.from(JSON.stringify(data)).toString("base64url"); return `${body}.${mac(body)}`; };
  // The type is part of what's signed, so a code can't pass as a token, or a refresh token as an access token.
  const open = (value, type) => {
    const [body, sig, extra] = String(value ?? "").split(".");
    if (!body || !sig || extra !== undefined || !same(sig, mac(body))) return null;
    const data = JSON.parse(Buffer.from(body, "base64url")); return data.t === type && (!data.exp || data.exp > now()) ? data : null;
  };

  const redirectOk = uri => { try { const u = new URL(uri); return !u.hash && !u.username && !u.password && (u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK.has(u.hostname))); } catch { return false; } };
  // Apps on your own computer pick a new port each time, so the port is ignored for loopback addresses only.
  const matches = (registered, uri) => {
    if (registered === uri) return true;
    const a = new URL(registered), b = new URL(uri);
    if (a.protocol !== "http:" || b.protocol !== "http:" || !LOOPBACK.has(a.hostname) || a.hostname !== b.hostname) return false;
    a.port = b.port = ""; return a.href === b.href;
  };

  function register(body) {
    let data; try { data = JSON.parse(body); } catch { throw bad("invalid_client_metadata", "send JSON"); }
    const uris = data?.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every(u => typeof u === "string" && u.length < 500 && redirectOk(u))) throw bad("invalid_redirect_uri", "redirect_uris must be https, or http on localhost");
    const name = typeof data.client_name === "string" ? data.client_name.slice(0, 80) : undefined;
    return { client_id: sign({ t: "client", r: uris }), client_id_issued_at: now(), client_name: name, redirect_uris: uris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
  }

  // Everything here is checked before any redirect, so a bad request never sends anyone elsewhere.
  function request(p) {
    const client = open(p.get("client_id"), "client"), redirect = p.get("redirect_uri") ?? "";
    if (!client) throw bad("invalid_client", "This app isn't registered here. Remove the connector and add it again.");
    if (!redirectOk(redirect) || !client.r.some(r => matches(r, redirect))) throw bad("invalid_request", "The return address doesn't match the app.");
    if (p.get("response_type") !== "code" || p.get("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(p.get("code_challenge") ?? "")) throw bad("invalid_request", "The app sent an incomplete sign-in request.");
    checkResource(p);
    return { redirect, challenge: p.get("code_challenge"), state: p.get("state"), client: p.get("client_id") };
  }
  const checkResource = p => { const r = p.get("resource"); if (r && ![resource, publicUrl, issuer].includes(r.replace(/\/$/, ""))) throw bad("invalid_target", "The request is for a different server."); };

  function page(p, { redirect }, wrong) {
    const host = new URL(redirect).host, hidden = [...p].filter(([k]) => k !== "token").map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect your app</title><style>
:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;box-sizing:border-box;font:16px/1.5 system-ui,sans-serif;background:light-dark(#eceae6,#1b1a19);color:light-dark(#1b1a19,#f4f2ee)}
main{width:100%;max-width:400px}h1{font-size:30px;line-height:1.1;margin:0 0 12px}label{display:block;font-weight:600;margin:20px 0 6px}
input[type=password],button{width:100%;box-sizing:border-box;min-height:48px;font:inherit;border-radius:8px;padding:0 14px}input[type=password]{border:1.5px solid light-dark(#77736c,#99958d);background:light-dark(#fff,#282624);color:inherit}
button{margin-top:14px;border:0;background:light-dark(#1b1a19,#f4f2ee);color:light-dark(#fff,#1b1a19);font-weight:600;cursor:pointer}:focus-visible{outline:3px solid #d9642c;outline-offset:2px}.err{color:light-dark(#a8321a,#ff9d84);font-weight:600}code{font-size:14px;overflow-wrap:anywhere}</style></head><body><main>
<h1>Connect your app</h1><p><strong>${esc(host)}</strong> wants to use the tools and files on this server. Continue only if you just started this from an app you trust.</p>
<form method="post" action="${esc(issuer)}/authorize">${hidden}<label for="token">Access token</label><input id="token" name="token" type="password" autocomplete="off" required autofocus>${wrong ? '<p class="err" role="alert">That token isn\'t right. Copy it again, without spaces.</p>' : ""}
<button>Connect</button></form><p>Your token was created when this server was set up. The installer showed the command that prints it: run that on the server.</p></main></body></html>`;
  }

  function exchange(p) {
    const client = p.get("client_id"); let grant;
    if (!open(client, "client")) throw bad("invalid_client", "unknown client", 401);
    checkResource(p);
    if (p.get("grant_type") === "authorization_code") {
      const code = open(p.get("code"), "code"), proof = sha(p.get("code_verifier") ?? "").toString("base64url");
      if (!code || used.has(code.id) || code.c !== client || code.r !== p.get("redirect_uri") || !same(proof, code.h)) throw bad("invalid_grant", "the code is wrong, expired or already used");
      for (const [id, exp] of used) if (exp < now()) used.delete(id);
      used.set(code.id, code.exp); grant = code.id;
    } else if (p.get("grant_type") === "refresh_token") {
      const old = open(p.get("refresh_token"), "refresh");
      if (old?.c !== client) throw bad("invalid_grant", "the refresh token is wrong or expired");
      grant = old.g ?? old.id;
    } else throw bad("unsupported_grant_type", "use authorization_code or refresh_token");
    const id = randomBytes(9).toString("base64url");
    return { access_token: sign({ t: "access", exp: now() + ACCESS, id, g: grant }), token_type: "Bearer", expires_in: ACCESS, refresh_token: sign({ t: "refresh", exp: now() + REFRESH, c: client, id, g: grant }) };
  }

  const read = async req => {
    const late = setTimeout(() => req.destroy(), 10_000); let s = "";
    try { req.setEncoding("utf8"); for await (const c of req) if ((s += c).length > 32768) throw bad("invalid_request", "request too large", 413); return s; } finally { clearTimeout(late); }
  };
  const json = (res, status, body) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
  const html = (res, status, body, redirect) => {
    // form-action also covers the redirect that follows the form, so it has to name the app's address.
    res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "x-content-type-options": "nosniff", "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${redirect ? ` ${new URL(redirect).origin}` : ""}; frame-ancestors 'none'; base-uri 'none'` });
    res.end(body);
  };

  const meta = { resource, authorization_servers: [issuer], bearer_methods_supported: ["header"] };
  const server = { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, registration_endpoint: `${issuer}/register`, response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"] };

  // Returns false when the path isn't part of sign-in.
  async function handle(req, res, path, query) {
    const inside = under && path.startsWith(`${under}/`) ? path.slice(under.length) : under ? "" : path, route = `${req.method} ${inside}`, found = `${req.method} ${path}`;
    try {
      if (found === `GET /.well-known/oauth-protected-resource${entry}` || (!hidden && found === "GET /.well-known/oauth-protected-resource")) json(res, 200, meta);
      else if (found === `GET /.well-known/oauth-authorization-server${under}`) json(res, 200, server);
      else if (route === "POST /register") json(res, 201, register(await read(req)));
      else if (route === "POST /token") json(res, 200, exchange(new URLSearchParams(await read(req))));
      else if (route === "GET /authorize") { const p = new URLSearchParams(query), r = request(p); html(res, 200, page(p, r), r.redirect); }
      else if (route === "POST /authorize") {
        const p = new URLSearchParams(await read(req)), r = request(p);
        if (!same((p.get("token") ?? "").trim(), token)) html(res, 401, page(p, r, true), r.redirect);
        else {
          const to = new URL(r.redirect);
          to.searchParams.set("code", sign({ t: "code", exp: now() + CODE, id: randomBytes(16).toString("base64url"), c: r.client, r: r.redirect, h: r.challenge }));
          if (r.state !== null) to.searchParams.set("state", r.state);
          res.writeHead(303, { location: to.href, "cache-control": "no-store", "referrer-policy": "no-referrer" }); res.end();
        }
      } else return false;
    } catch (e) {
      if (!e.oauth) throw e;
      if (inside === "/authorize") html(res, e.status, `<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Can't connect</title><body style="font:16px/1.5 system-ui,sans-serif;max-width:400px;margin:15vh auto;padding:16px"><h1>Can't connect</h1><p>${esc(e.message)}</p>`);
      else json(res, e.status, { error: e.oauth, error_description: e.message });
    }
    return true;
  }
  return { handle, open: value => { const t = open(value, "access"); return t && { g: t.g ?? t.id }; }, challenge: `Bearer resource_metadata="${publicUrl}/.well-known/oauth-protected-resource${entry}"` };
}
