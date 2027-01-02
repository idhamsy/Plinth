{
const $ = id => document.getElementById(id), view = $("view"), home = document.body.dataset.home, here = location.pathname.replace(/\/?$/, "/"), T = THREE;
const fail = t => { $("size").textContent = t; };
const shade = { dark: matchMedia("(prefers-color-scheme: dark)").matches, tell: () => {} };
const setDark = d => { shade.dark = d; shade.tell(); };
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", e => home || setDark(e.matches));

// "View in your room" uses the phone's own AR viewer: Quick Look on iPhone and iPad, Scene Viewer on Android.
if (!home) {
  const ar = $("ar"), ios = document.createElement("a").relList?.supports?.("ar"), has = f => !!document.querySelector(`#get a[href*="${f}"]`);
  if (ios && has("model.usdz")) { ar.rel = "ar"; ar.href = `${here}model.usdz`; ar.prepend(document.createElement("img")); ar.hidden = false; } // Quick Look needs an image inside the link
  else if (/Android/i.test(navigator.userAgent)) {
    ar.href = `intent://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(location.origin + here + "model.glb")}&mode=ar_preferred&title=${encodeURIComponent(document.querySelector("h1").textContent)}#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(location.href)};end;`;
    ar.hidden = false;
  }
}
document.addEventListener("click", e => { if (!$("get").contains(e.target)) $("get").open = false; });

const start = url => {
  const gl = new T.WebGLRenderer({ canvas: view, antialias: true, alpha: true });
  gl.setPixelRatio(Math.min(devicePixelRatio, 2)); gl.outputEncoding = T.sRGBEncoding; gl.toneMapping = T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, .01, 1000), ctl = new T.OrbitControls(cam, view);
  // A plain studio for metal to reflect: a light room with three bright panels.
  const room = new T.Scene(), glow = (c, i) => new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i), side: T.DoubleSide });
  room.add(new T.Mesh(new T.BoxGeometry(20, 20, 20), glow(0xffffff, .38)));
  for (const [x, y, z, s, i] of [[0, 9, 0, 9, 5], [-9, 3, 4, 6, 3], [9, 2, -3, 5, 2]]) { const p = new T.Mesh(new T.PlaneGeometry(s, s), glow(0xffffff, i)); p.position.set(x, y, z); p.lookAt(0, 0, 0); room.add(p); }
  const pm = new T.PMREMGenerator(gl); scene.environment = pm.fromScene(room, .03).texture; pm.dispose();
  const sun = new T.DirectionalLight(0xffffff, .9); sun.position.set(-2, 4, 3); cam.add(sun); scene.add(cam);

  new T.GLTFLoader().load(url, g => {
    const box = new T.Box3().setFromObject(g.scene), mid = box.getCenter(new T.Vector3()), real = box.getSize(new T.Vector3()), R = real.length() / 2 || 1;
    // Everything is drawn at a radius of 1, so tiny screws and houses behave the same.
    const k = 1 / R, whole = new T.Group(); g.scene.position.copy(mid).negate(); whole.add(g.scene); whole.scale.setScalar(k); scene.add(whole);
    const ink = new T.LineBasicMaterial({ color: 0x1b1a19, transparent: true, opacity: .55 }); let tris = 0;
    g.scene.traverse(o => { if (o.isSkinnedMesh) o.frustumCulled = false; if (o.isMesh) { const n = (o.geometry.index ?? o.geometry.attributes.position).count / 3; tris += n; o.material.polygonOffset = true; o.material.polygonOffsetFactor = 1; o.material.polygonOffsetUnits = 1; } });
    // Leaves, bark and ground are matte. The bright reflections that suit metal would wash them out.
    const painted = !!g.parser.json.images?.length;
    if (painted) { gl.toneMapping = T.NoToneMapping; g.scene.traverse(o => { if (o.isMesh) o.material.envMapIntensity = .35; }); scene.add(new T.HemisphereLight(0xffffff, 0x777066, .55)); }
    if (tris < 60000 && !painted) { const meshes = []; g.scene.traverse(o => o.isMesh && !o.isSkinnedMesh && meshes.push(o)); for (const m of meshes) m.add(new T.LineSegments(new T.EdgesGeometry(m.geometry, 28), ink)); }

    const unit = Object.entries(g.parser.json.asset?.extras ?? {}).find(([k]) => k.endsWith("_unit"))?.[1], per = { m: 1, cm: 100, mm: 1000, um: 1e6, in: 1 / .0254, ft: 1 / .3048 };
    const u = per[unit] ? unit : Math.max(real.x, real.y, real.z) < 1 ? "mm" : "m", say = v => `${Number((v * per[u]).toPrecision(4))}`;
    // glTF is y-up; people give width x depth x height.
    $("size").textContent = `${say(real.x)} × ${say(real.z)} × ${say(real.y)} ${u}. Drag to rotate, pinch or scroll to zoom.`;

    const s = real.clone().multiplyScalar(k / 2), gap = .1, pts = [], tags = [], dims = new T.Group();
    const dim = (a, b, off, label) => { const p = a.clone().add(off), q = b.clone().add(off), e = off.clone().multiplyScalar(1.25); pts.push(p, q, a.clone().addScaledVector(off, .25), a.clone().add(e), b.clone().addScaledVector(off, .25), b.clone().add(e)); const el = document.createElement("span"); el.textContent = label; $("tags").append(el); tags.push({ el, at: p.add(q).multiplyScalar(.5) }); };
    const V = (x, y, z) => new T.Vector3(x, y, z);
    dim(V(-s.x, -s.y, s.z), V(s.x, -s.y, s.z), V(0, 0, gap), `${say(real.x)} ${u}`); dim(V(s.x, -s.y, -s.z), V(s.x, -s.y, s.z), V(gap, 0, 0), `${say(real.z)} ${u}`); dim(V(-s.x, -s.y, s.z), V(-s.x, s.y, s.z), V(-gap, 0, 0), `${say(real.y)} ${u}`);
    const line = new T.LineBasicMaterial(), tint = () => { line.color.set(shade.dark ? 0xf4f2ee : 0x1b1a19); ask(); };
    dims.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), line)); scene.add(dims);

    let due = 0, now = "angle", moving = false; const at = new T.Vector3();
    const draw = () => { due = 0; gl.render(scene, cam); const w = view.clientWidth, h = view.clientHeight;
      for (const t of tags) { at.copy(t.at).project(cam); const half = t.el.offsetWidth / 2 + 4; t.el.style.transform = `translate(${Math.min(w - half, Math.max(half, (at.x + 1) * w / 2))}px,${Math.min(h - 14, Math.max(14, (1 - at.y) * h / 2))}px) translate(-50%,-50%)`; } };
    const ask = () => { due ||= requestAnimationFrame(draw); };
    const dirs = { angle: [.75, .6, 1], front: [0, 0, 1], right: [1, 0, 0], top: [0, 1, .0001] };
    const mark = () => { for (const b of document.querySelectorAll("[data-v]")) b.setAttribute("aria-pressed", b.dataset.v === now); };
    const go = n => { now = n; const t = Math.tan(cam.fov * Math.PI / 360); moving = true; ctl.target.set(0, 0, 0); cam.position.set(...dirs[n]).normalize().multiplyScalar(1.12 / Math.min(t, t * cam.aspect)); ctl.update(); moving = false; mark(); ask(); };
    ctl.minDistance = 1.1; ctl.maxDistance = 30; ctl.addEventListener("change", () => { if (!moving && now) { now = ""; mark(); } ask(); });
    const size = new ResizeObserver(() => { const w = view.clientWidth, h = view.clientHeight; if (!w || !h) return; gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); now ? go(now) : ask(); });
    size.observe(view.parentElement); shade.tell = tint; tint();
    // Movement starts by itself, unless the device asks for less motion.
    if (g.animations?.length) {
      const mixer = new T.AnimationMixer(g.scene), clock = new T.Clock(), play = $("play"); let on = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      for (const clip of g.animations) mixer.clipAction(clip).play(); mixer.update(0);
      const tick = () => { if (!on) return; mixer.update(Math.min(clock.getDelta(), .1)); ask(); requestAnimationFrame(tick); };
      const set = v => { on = v; play.textContent = on ? "Pause" : "Play"; play.setAttribute("aria-pressed", on); if (on) { clock.getDelta(); tick(); } };
      play.hidden = false; play.addEventListener("click", () => set(!on)); set(on);
    }
    $("views").addEventListener("click", e => e.target.dataset.v && go(e.target.dataset.v));
    $("dims").addEventListener("click", e => { dims.visible = !dims.visible; e.target.setAttribute("aria-pressed", dims.visible); $("tags").hidden = !dims.visible; ask(); });
    view.addEventListener("keydown", e => { const s = new T.Spherical().setFromVector3(cam.position.clone().sub(ctl.target)), k = e.key;
      if (k === "ArrowLeft") s.theta -= .12; else if (k === "ArrowRight") s.theta += .12; else if (k === "ArrowUp") s.phi -= .12; else if (k === "ArrowDown") s.phi += .12; else if (k === "+" || k === "=") s.radius *= .9; else if (k === "-") s.radius *= 1.1; else return;
      e.preventDefault(); s.radius = Math.min(30, Math.max(1.1, s.radius)); s.makeSafe(); cam.position.setFromSpherical(s).add(ctl.target); ctl.update(); });
  }, undefined, () => fail(home ? "This view has expired. Ask to see the model again." : "The model could not be loaded. The link may have expired."));
};
const run = url => { try { start(url); } catch (e) { console.error(e); fail(home ? "This app can't show 3D here. Use Open page instead." : "This browser can't show 3D. You can still download the model below."); } };
if (!home) run("model.glb");
else {
  // Inside a chat: the AI app sends the tool's result here, and opens links and full screen for us.
  let n = 0, link = null; const waiting = new Map(), post = m => parent.postMessage({ jsonrpc: "2.0", ...m }, "*");
  const ask = (method, params) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); post({ id: n, method, params }); });
  const context = c => {
    if (!c) return;
    if (c.theme) { document.documentElement.dataset.theme = c.theme; setDark(c.theme === "dark"); }
    if (c.availableDisplayModes) $("full").hidden = !c.availableDisplayModes.includes("fullscreen");
    if (c.displayMode) { document.body.classList.toggle("full", c.displayMode === "fullscreen"); if (c.displayMode === "fullscreen") $("full").hidden = true; }
  };
  const show = r => {
    const s = r?.structuredContent;
    if (r?.isError || !s) return fail(r?.content?.find(c => c.type === "text")?.text ?? "There is no model to show.");
    if (link || typeof s.link !== "string" || !s.link.startsWith(`${home}/preview/`)) return;
    link = s.link; $("title").textContent = s.title; $("open").hidden = false; run(`${link}model.glb`);
  };
  addEventListener("message", e => {
    const m = e.data; if (e.source !== parent || m?.jsonrpc !== "2.0") return;
    if (m.method === "ui/notifications/tool-result") show(m.params);
    else if (m.method === "ui/notifications/tool-cancelled") fail("Cancelled.");
    else if (m.method === "ui/notifications/host-context-changed") context(m.params);
    else if (m.method && m.id !== undefined) post({ id: m.id, result: {} }); // ping, teardown
    else if (waiting.has(m.id)) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.no(m.error) : w.ok(m.result); }
  });
  $("open").addEventListener("click", () => ask("ui/open-link", { url: link }).catch(() => fail(`Open this link in your browser: ${link}`)));
  $("full").addEventListener("click", () => ask("ui/request-display-mode", { mode: "fullscreen" }).then(r => context({ displayMode: r?.mode }), () => {}));
  ask("ui/initialize", { protocolVersion: "2026-01-26", appInfo: { name: "3D viewer", version: "1" }, appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] } })
    .then(r => { context(r?.hostContext); post({ method: "ui/notifications/initialized" }); post({ method: "ui/notifications/size-changed", params: { width: innerWidth, height: 420 } }); }, () => fail("This app can't show the view."));
}
}
