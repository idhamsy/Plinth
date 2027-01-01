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
