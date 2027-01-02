// Shared by smoke.mjs (over stdio) and http.mjs (over the network).
export async function checks(client) {
  let failed = 0;
  const ok = (name, pass, detail = "") => { if (!pass) failed++; console.log(`${pass ? "  ok  " : " FAIL "} ${name}${pass ? "" : `: ${String(detail).slice(0, 300)}`}`); };
  const call = async (name, args = {}, c = client) => {
    try { const r = await c.callTool({ name, arguments: args }); return { bad: !!r.isError, text: r.content.filter(x => x.type === "text").map(x => x.text).join("\n"), image: r.content.some(x => x.type === "image") }; }
    catch (e) { return { bad: true, text: e.message }; }
  };
  const names = (await client.listTools()).tools.map(t => t.name);
  ok(`${names.length} tools`, ["eval", "inspect", "tx", "export", "file_link"].every(n => names.includes(n)), names);
  let r = await call("eval", { code: "pa = box(40,20,6) | cut(cyl(5,10))", out: ["glb", "step", "stl", "png"].map(e => `t_plate.${e}`) });
  ok("build a part and export it", !r.bad && !/^ERR/m.test(r.text), r.text); ok("preview image", r.image);
  await call("eval", { code: "pb = box(1,1,1)" }); await call("tx", { action: "undo" });
  r = await call("inspect"); ok("undo keeps the earlier part", /\bpa:/.test(r.text) && !/\bpb:/.test(r.text), r.text);
  r = await call("export", { path: "/etc/escape.glb" }); ok("no export outside the work folder", r.bad, r.text);
  r = await call("file_link", { path: "t_plate.glb" }); ok("download link", !r.bad && /\/dl\/\d+\/[0-9a-f]{64}\/t_plate\.glb$/.test(r.text), r.text);
  r = await call("file_link", { path: "../../etc/passwd" }); ok("no link outside the work folder", r.bad, r.text);
  r = await call("export", { path: "t_plate.blend" });
  if (/Blender executable not found/i.test(r.text)) console.log(" skip  .blend export (Blender isn't installed)"); else ok(".blend export", !r.bad, r.text);
  // Saved projects: save, change, go back, and keep everything inside the work folder
  const p = `t-project ${Date.now()}`, saved = await call("save_project", { name: p, note: "first" }); ok("save a project", !saved.bad && saved.image, saved.text);
  r = await call("list_projects", { query: p }); ok("list projects", r.text.includes(p) && r.text.includes("first"), r.text);
  const plain = t => t.replace(/\[[\d.]+ms\]/, "").split("\n").filter(l => !l.startsWith("sync:")).join("\n"), before = plain((await call("inspect")).text);
  await call("eval", { code: "pa = pa | cut(cyl(2,10), at=[(12,0,0)])" });
  r = await call("open_project", { name: p }); ok("unsaved work is protected", r.bad && /unsaved/.test(r.text), r.text);
  r = await call("save_project", { name: p.toUpperCase(), note: "second" }); ok("save a new version", /version 2/.test(r.text), r.text);
  r = await call("open_project", { name: p, version: 1 }); ok("open an older version", !r.bad && r.image && r.text.includes("cut(cyl(5,10))") && plain((await call("inspect")).text) === before, r.text);
  await call("tx", { action: "checkpoint", tag: "t" }); await call("eval", { code: "pc = box(3,3,3)" }); await call("tx", { action: "rollback", tag: "t" }); await call("tx", { action: "undo" });
  r = await call("save_project", { name: p }); ok("undo and rollback are followed", !r.bad && /version 3/.test(r.text) && /parts=2/.test((await call("inspect")).text), r.text);
  await call("open_project", { name: p, version: 2, replace: true }); await call("tx", { action: "undo" }); await call("eval", { code: "pa = pa | color(1,0,0)" }); await call("eval", { code: "volume(pa)" }); await call("tx", { action: "undo" }); await call("eval", { code: "pe = box(1,1,1)" });
  r = await call("save_project", { name: p }); const last = await call("open_project", { name: p }); ok("undo after opening, and questions, keep the recipe right", !r.bad && !last.bad && !last.text.includes("color(1,0,0)") && !last.text.includes("volume(pa)") && last.text.includes("pe = box"), r.text + last.text);
  r = await call("save_project", { name: p.replace(" ", ".") }); ok("similar names don't mix", r.bad && /too close/.test(r.text) && (await call("trash", { type: "project", name: p.replace(" ", ".") })).bad, r.text);
  r = await call("save_project", { name: "../../etc/x" }); ok("project names can't be paths", !r.bad && !/\.\./.test((await call("list_files", { query: "etc" })).text), r.text); await call("trash", { type: "project", name: "../../etc/x" });
  r = await call("list_files", { query: "t_plate" }); ok("list files", r.text.includes("t_plate.glb") && !r.text.includes(".json"), r.text);
  await call("trash", { type: "file", name: "t_plate.svg" }); await call("export", { path: "t_bin.stl" }); r = await call("trash", { type: "file", name: "t_bin.stl" });
  ok("trash a file", !r.bad && !(await call("list_files", { query: "t_bin" })).text.includes("KB"), r.text);
  r = await call("trash", { type: "file", name: "t_bin.stl", restore: true }); ok("restore a file", !r.bad && !(await call("file_link", { path: "t_bin.stl" })).bad, r.text);
  r = await Promise.all(["/etc/passwd", "../x", ".projects", ".", ".trash/x"].map(name => call("trash", { type: "file", name }))); ok("trash can't touch anything else", r.every(x => x.bad), JSON.stringify(r));
  r = await call("trash", { type: "project", name: p }); ok("trash a project", !r.bad && (await call("open_project", { name: p, replace: true })).bad, r.text);
  r = await call("show_3d", { title: "Test" }); ok("3D preview link", !r.bad && r.image && /\/preview\/\d+\/[0-9a-f]{64}\/[0-9a-f]{24}\/\n/.test(r.text), r.text);
  const ui = (await client.listTools()).tools.find(x => x.name === "show_3d")._meta?.ui?.resourceUri, seen = (await client.listResources()).resources.some(x => x.uri === ui), got = (await client.readResource({ uri: ui })).contents[0];
  ok("3D view for the chat", seen && got.mimeType === "text/html;profile=mcp-app" && got._meta.ui.csp.connectDomains.length === 1 && !got.text.includes("@TITLE@"), ui);
  r = await call("show_3d", { path: "t_plate.stl" }); ok("3D preview of a file", !r.bad && r.text.includes("t_plate"), r.text);
  r = await Promise.all(["/etc/passwd", "../x.stl", "t_plate.step", 'a").stl'].map(path => call("show_3d", { path }))); ok("no preview of anything else", r.every(x => x.bad), JSON.stringify(r));
  // Optional extras: --with-photos and --with-labels
  if (names.includes("render_photo")) {
    r = await call("render_photo", { path: "t_plate.stl", shape: "square" }); ok("photo of a file", !r.bad && r.image && r.text.includes('import("@model")'), r.text);
    r = await Promise.all(['a = import("/etc/passwd.obj")', 'a = import("../x.obj")', "env(/etc/x.png)", 'a = import("\\x2fetc.obj")', 'a = import("x.blend")', 'a = import("t_plate.glb")', 'a = import("@model")\nrender(w=4096, h=4096)'].map(script => call("render_photo", { path: "t_plate.stl", script })).concat(call("render_photo", { path: "/etc/x.glb" }))); ok("photo scripts can't leave the work folder", r.every(x => x.bad && /can't|outside|only load|set the size/.test(x.text)), JSON.stringify(r));
    r = await call("render_photo", { path: "t_plate.stl", quality: "full", name: "t_photo", script: 'a = import("@model") | scale(10)\ncam = camera(fov=30) | frame(a, fill=0.7)\nrender(engine="fast", res=(200,200))' }); const file = /check="(t_photo[\w-]*\.png)"/.exec(r.text)?.[1]; let done = r;
    for (let i = 0; file && i < 40 && !/^Ready/.test(done.text); i++) { await new Promise(x => setTimeout(x, 500)); done = await call("render_photo", { check: file }); }
    ok("full photo in the background", /^Ready: http/.test(done.text), r.text + done.text);
  } else console.log(" skip  render_photo");
  if (names.includes("make_label")) {
    r = await call("make_label", { title: "Café\nTest", bottom: "60 ml", width_mm: 60, height_mm: 40, name: "t_label" }); ok("label", !r.bad && r.image && /SVG: .*\nPDF: .*\nDXF: /.test(r.text) && /60 x 40 mm/.test(r.text), r.text);
    r = await call("make_label", { title: "../../t_out", width_mm: 40, height_mm: 20, name: "!" }); ok("label names can't leave the work folder", !r.bad && /Saved as 't_out-label(-\d+)?'/.test(r.text), r.text);
    r = await Promise.all([{ script: 'font("/etc/passwd")' }, { script: "a = load('../x.svg')" }, { title: "瓶", width_mm: 50, height_mm: 50 }, { title: 'a") | b("', width_mm: 50, height_mm: 50 }].map(x => call("make_label", x))); ok("label scripts can't leave the work folder", r.every(x => x.bad), JSON.stringify(r));
  } else console.log(" skip  make_label");
  // Optional extras: --with-animation and --with-nature
  if (names.includes("animate_model")) {
    await call("eval", { code: 'pl = box(30,20,2,z0=10)' });
    r = await call("animate_model", { action: "swing", part: "pl", name: "t_swing" }); ok("open a lid", !r.bad && /\/preview\//.test(r.text) && /t_swing[\w-]*\.glb/.test(r.text), r.text);
    r = await call("animate_model", { action: "walk", name: "t_walk", target: "unity" }); ok("walking figure", !r.bad && r.image && /t_walk[\w-]*\.unity\.glb/.test(r.text), r.text);
    r = await Promise.all([{ script: 'a = load("/etc/passwd")' }, { script: 'a = load("../x.glb")' }, { script: 'a = load("t_plate.glb")' }, { action: "spin", part: "nope" }, { path: "/etc/x.glb" }].map(x => call("animate_model", x))); ok("animation scripts can't reach other files", r.every(x => x.bad), JSON.stringify(r));
  } else console.log(" skip  animate_model");
  if (names.includes("make_scene")) {
    r = await call("make_scene", { kind: "rock", size_m: 1, name: "t_rock" }); ok("make a rock", !r.bad && r.image && /t_rock[\w-]*\.glb/.test(r.text), r.text);
    r = await Promise.all([{ script: 'h = import_heightmap(path="/etc/passwd")' }, { script: 'h = import_heightmap(path="../x.asc")' }, { kind: "tree", species: 'a") | rock("' }, { script: 'a = rock(size_m=1, res=16)\nb = rock(size_m=2, res=16)' }].map(x => call("make_scene", x))); ok("scene scripts can't reach other files", r.every(x => x.bad), JSON.stringify(r));
  } else console.log(" skip  make_scene");
  // These servers are optional: a Sculta version may not have them.
  const has = async (name, args, good) => { if (!names.includes(name)) return console.log(` skip  ${name}`); const x = await call(name, args); ok(name, good(x), x.text); };
  await has("cad_inspect_step", { input: "t_plate.step" }, x => !x.bad);
  await has("print_check", { input: "t_plate.stl" }, x => !x.bad);
  await has("sheet_bend_calc", { thickness: 2, inside_radius: 2, angle_deg: 90 }, x => !x.bad);
  const load = { material: "steel1018", fixed: "min_x", load_face: "max_x", force_n: [0, 0, -10], max_grid_cells: 12 };
  await has("fem_check", { path: "t_plate.stl", ...load }, x => !x.bad);
  await has("fem_check", { path: "/etc/passwd", ...load }, x => x.bad && /outside the work folder/.test(x.text));
  return { ok, call, done: () => { console.log(failed ? `${failed} failed` : "All checks passed"); return failed ? 1 : 0; } };
}
