// Two more optional tools: animate_model (moving models) and make_scene (Rootcause: trees, rocks, landscapes),
// installed with --with-animation and --with-nature.
//
// Turning and hinged parts are added to the model's own file, so its colours and materials stay. BoneDry makes walking
// figures and runs custom rig scripts. Both programs run in an empty folder of their own, deleted afterwards, and their
// scripts can't point anywhere above it.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { guard, openGlb } from "./studio.mjs";

const BUILD = ".build", MAX_OUT = 60 * 1024 * 1024;
const TARGETS = { unity: ["unity.glb", "unity"], unreal: ["ue.glb", "unreal5"], godot: ["godot.glb", "godot4"] };
const ACTIONS = ["turn", "spin", "swing", "slide", "walk"];

const ANIMATE = {
  name: "animate_model",
  description: "Make something move and save it as an animated GLB (for the web, games and editing apps), with a 3D link where it plays. On the model in this chat or a GLB file, which keeps its colours: turn (the whole model rotates), spin (a named part rotates), swing (a lid or door opens and closes), slide (a part moves out and back). Several parts can move together. Or walk: a simple walking figure. Advanced: a BoneDry script for custom rigs. Parts must be separate named parts of the model.",
  inputSchema: { type: "object", properties: {
    action: { type: "string", enum: ACTIONS, description: "Default turn" },
    path: { type: "string", description: "Optional GLB file from list_files. Default: the model in this chat" },
    part: { type: "string", description: "Part to move, for spin, swing and slide. Separate parts that move together with commas, the main one first, e.g. lid,knob" },
    hinge: { type: "string", enum: ["back", "front", "left", "right", "door_left", "door_right"], description: "For swing: the edge of the part it turns on. Default back (a lid)" },
    angle: { type: "number", description: "For swing: how far it opens, in degrees. Default 100" },
    axis: { type: "string", enum: ["x", "y", "z"], description: "For spin and slide. x is width, y is depth, z is up. Default z" },
    distance_mm: { type: "number", description: "For slide. Negative goes the other way" },
    seconds: { type: "number", description: "Length of one loop. Default 4, walk 1" },
    target: { type: "string", enum: Object.keys(TARGETS), description: "For walk and script: also save a file prepared for this game engine" },
    name: { type: "string", description: "File name, e.g. box-opening" },
    script: { type: "string", description: "Advanced: a BoneDry script instead of the options. load(\"@model\") is the model. The last step must be a rig or clip" } } },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
};
const BIOMES = ["tropical_moist", "tropical_dry", "tropical_conifer", "temperate_broadleaf", "temperate_conifer", "boreal_taiga", "tropical_savanna", "temperate_grassland", "flooded_grassland", "montane", "tundra", "mediterranean", "desert", "mangrove", "coastal_headland"]
  .map((n, i) => [n, `${String(i + 1).padStart(2, "0")}_${n}`]);
const SCENE = {
  name: "make_scene",
  description: "Make nature for games, films and product scenes: a tree, a rock or a small landscape, saved as GLB with a preview picture and a 3D link. Same seed, same result. Advanced: a Rootcause script.",
  inputSchema: { type: "object", properties: {
    kind: { type: "string", enum: ["tree", "rock", "landscape"] },
    species: { type: "string", description: "For a tree, e.g. silver_birch, japanese_maple, weeping_willow, scots_pine, live_oak, banana. Default silver_birch" },
    height_m: { type: "number", description: "For a tree" },
    season: { type: "string", enum: ["spring", "summer", "autumn", "winter"], description: "For a tree. Default summer" },
    stone: { type: "string", enum: ["granite", "sandstone", "limestone", "basalt", "slate"], description: "For a rock. Default granite" },
    size_m: { type: "number", description: "For a rock. Default 3" },
    biome: { type: "string", enum: BIOMES.map(b => b[0]), description: "For a landscape. Default temperate_broadleaf" },
    weather: { type: "string", enum: ["fair", "cloudy", "overcast", "rain_storm", "winter_snow"], description: "For a landscape" },
    seed: { type: "integer", description: "Change it for a different one. Default 1" },
    target: { type: "string", enum: Object.keys(TARGETS), description: "Game engine it's for" },
    name: { type: "string", description: "File name, e.g. autumn-maple" },
    script: { type: "string", description: "Advanced: a Rootcause script instead of the options. It can make one object" } } },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
};

const pick = (v, options, other, what) => { if (v === undefined) return other; if (!options.includes(v)) throw Error(`${what} must be one of: ${options.join(", ")}`); return v; };
const within = (v, low, high, other, what) => { if (v === undefined) return other; if (!(typeof v === "number" && v >= low && v <= high)) throw Error(`${what} must be between ${low} and ${high}`); return v; };

// Adds the movement to a cleaned GLB. Everything else in the file stays as it was.
export function move(bytes, { action, part, hinge, angle, axis, distance, seconds }) {
  const jl = bytes.readUInt32LE(12), json = JSON.parse(bytes.subarray(20, 20 + jl)), bin = bytes.length > 20 + jl ? bytes.subarray(28 + jl) : Buffer.alloc(0);
  if ((json.buffers?.length ?? 0) > 1 || json.buffers?.[0]?.uri !== undefined) throw Error("this file keeps its shape data in a form that can't be animated. Export it as a standard GLB");
  const nodes = json.nodes ??= [], scene = json.scenes?.[json.scene ?? 0]; if (!scene?.nodes?.length) throw Error("there is nothing to move in this model");
  if (nodes.some(n => n.skin !== undefined) || json.animations?.length) throw Error("this file already has movement of its own. Use a still model");
  // Where each node really is, after its own and its parents' positions. Matrices are column by column, as in glTF.
  const times4 = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((n, k) => n + a[k * 4 + i % 4] * b[(i >> 2) * 4 + k], 0));
  const local = n => {
    if (n.matrix) return n.matrix;
    const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = n.scale ?? [1, 1, 1], [u, v, t] = n.translation ?? [0, 0, 0];
    return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, u, v, t, 1];
  };
  const world = new Map(), walk = (i, above, depth) => { if (depth > 64 || world.has(i) || !nodes[i]) return; const m = times4(above, local(nodes[i])); world.set(i, m); (nodes[i].children ?? []).forEach(c => walk(c, m, depth + 1)); };
  scene.nodes.forEach(i => walk(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0));
  const named = nodes.map((n, i) => [n.name ?? json.meshes?.[n.mesh]?.name, i, n]).filter(x => x[2].mesh !== undefined);
  const bounds = list => {
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (const [, i, n] of list) for (const p of json.meshes[n.mesh].primitives) {
      const a = json.accessors?.[p.attributes.POSITION], m = world.get(i); if (!a?.min || !a.max || !m) continue;
      for (let corner = 0; corner < 8; corner++) { const q = [0, 1, 2].map(k => corner >> k & 1 ? a.max[k] : a.min[k]); for (let k = 0; k < 3; k++) { const v = m[k] * q[0] + m[4 + k] * q[1] + m[8 + k] * q[2] + m[12 + k]; low[k] = Math.min(low[k], v); high[k] = Math.max(high[k], v); } }
    }
    if (!(low[0] <= high[0])) throw Error("there is nothing to move in this model"); return [low, high];
  };
  let targets = null;
  if (action !== "turn") {
    const wanted = [...new Set(String(part ?? "").split(",").map(p => p.trim()).filter(Boolean))].slice(0, 100), list = named.map(x => x[0]).join(", ").slice(0, 400);
    if (!wanted.length) throw Error(`say which part to move. Parts: ${list}`);
    targets = wanted.map(w => { const found = named.filter(x => x[0] === w); if (found.length !== 1) throw Error(`no single part called ${w}. Parts: ${list}`); return found[0]; });
  }
  // The first part named decides where the turning point is.
  const [low, high] = bounds(targets ? [targets[0]] : named), mid = low.map((l, i) => (l + high[i]) / 2);
  // Sculta is z-up, GLB is y-up: x stays, y (depth, towards the back) is -z, z (up) is y.
  const direction = { x: [1, 0, 0], y: [0, 0, -1], z: [0, 1, 0] };
  let pivot = mid, around = direction[axis ?? "z"];
  if (action === "swing") {
    const h = hinge ?? "back";
    [pivot, around] = {
      back: [[mid[0], low[1], low[2]], [-1, 0, 0]],
      front: [[mid[0], low[1], high[2]], [1, 0, 0]],
      left: [[low[0], low[1], mid[2]], [0, 0, 1]],
      right: [[high[0], low[1], mid[2]], [0, 0, -1]],
      door_left: [[low[0], mid[1], high[2]], [0, -1, 0]],
      door_right: [[high[0], mid[1], high[2]], [0, 1, 0]],
    }[h];
  }
  const N = 60, times = Float32Array.from({ length: N + 1 }, (_, i) => i / N * seconds), there = i => (1 - Math.cos(2 * Math.PI * i / N)) / 2;
  const turning = action !== "slide", size = turning ? 4 : 3, values = new Float32Array((N + 1) * size);
  for (let i = 0; i <= N; i++) {
    if (turning) { const a = (action === "swing" ? there(i) * angle : 360 * i / N) * Math.PI / 360; values.set([...around.map(v => v * Math.sin(a)), Math.cos(a)], i * 4); }
    else values.set(direction[axis ?? "z"].map((v, k) => pivot[k] + v * distance * there(i)), i * 3);
  }
  const add = (array, type) => {
    const before = (json.bufferViews ??= []).length, offset = data.reduce((n, b) => n + b.length, 0), raw = Buffer.from(array.buffer);
    data.push(raw); json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: raw.length });
    const width = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type];
    (json.accessors ??= []).push({ bufferView: before, componentType: 5126, count: array.length / width, type, ...(type === "SCALAR" ? { min: [0], max: [array.at(-1)] } : {}) });
    return json.accessors.length - 1;
  };
  const data = [Buffer.concat([bin, Buffer.alloc((4 - bin.length % 4) % 4)])], input = add(times, "SCALAR"), output = add(values, turning ? "VEC4" : "VEC3");
  // moving node at the pivot, and inside it a node that shifts the part back, so it turns around the pivot
  const ids = targets?.map(t => t[1]) ?? scene.nodes;
  // A part taken out of a group keeps its place.
  for (const i of targets ? ids : []) { const n = nodes[i], m = world.get(i); if (!m) throw Error("that part isn't in the model"); delete n.translation; delete n.rotation; delete n.scale; n.matrix = m; }
  const back = nodes.push({ translation: pivot.map(v => -v), children: ids }) - 1;
  const mover = nodes.push({ name: "moving", translation: pivot, children: [back] }) - 1;
  if (targets) { for (const n of nodes) if (n !== nodes[back] && n.children) { n.children = n.children.filter(c => !ids.includes(c)); if (!n.children.length) delete n.children; } }
  scene.nodes = targets ? [...scene.nodes.filter(c => !ids.includes(c)), mover] : [mover];
  json.animations = [{ name: action, samplers: [{ input, output, interpolation: "LINEAR" }], channels: [{ sampler: 0, target: { node: mover, path: turning ? "rotation" : "translation" } }] }];
  const body = Buffer.concat(data); json.buffers = [{ byteLength: body.length }];
  let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 32)]);
  const word = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
  return Buffer.concat([word(0x46546c67, 2, 28 + text.length + body.length, text.length, 0x4e4f534a), text, word(body.length, 0x004e4942), body]);
}

export function createMotion({ work, kit, model, preview, inTurn }) {
  const { run, freeName, release, place, picture, on, bins } = kit, BASE = join(work, BUILD);
  rmSync(BASE, { recursive: true, force: true }); // left over from before a restart
  const tidy = async job => { const id = randomBytes(12).toString("hex"), dir = join(BASE, id); mkdirSync(dir, { recursive: true }); try { return await job(dir, `${BUILD}/${id}`); } finally { rmSync(dir, { recursive: true, force: true }); } };
  const read = (file, what) => { const info = statSync(file, { throwIfNoEntry: false }); if (!info?.isFile() || !info.size) throw Error(what); if (info.size > MAX_OUT) throw Error("the result is too large (60 MB at most). Make it smaller"); return readFileSync(file); };
  const program = async (bin, args, dir) => {
    let r; try { r = await run(bin, args, "", { seconds: 120, nice: 10, cwd: dir }); } catch (e) { throw Error(e.message === "TIME" ? "this took more than 2 minutes and was stopped. Make it smaller" : e.message); }
    const said = r.out.replaceAll(work, ".").slice(0, 400);
    if (r.code !== 0) throw Error(/memory allocation/.test(said) ? "this is too large for this server. Make it smaller" : said || "it could not be made");
    return said;
  };
  // Saves files under free names and gives a 3D link for the first one.
  const deliver = async (files, { name, other, title, image, note, still }) => {
    const ends = files.map(f => f[0]), base = freeName(name, other, ends);
    try {
      return await tidy(async (dir, rel) => {
        files.forEach(([end, bytes], i) => { writeFileSync(join(dir, `${i}`), bytes); place(`${rel}/${i}`, base + end); });
        const link = preview(files[0][1], title);
        return Object.assign([{ type: "text", text: `${link}\n\nOpen this link to ${still ? "see it in 3D" : "see it move in 3D"}; it works for 24 hours. Give the user the link.\nSaved as ${ends.map(e => `'${base}${e}'`).join(", ")}. Use file_link for a download link.${note ? `\n${note}` : ""}` }, ...(image ? await picture(image) : [])], { structured: { link, title } });
      });
    } finally { release(base, ends); }
  };

  async function animate(a, scene) {
    const action = a.script === undefined ? pick(a.action, ACTIONS, "turn", "action") : "script";
    const target = a.target === undefined ? null : TARGETS[pick(a.target, Object.keys(TARGETS), null, "target")];
    if (a.path !== undefined && (typeof a.path !== "string" || !/\.glb$/i.test(a.path))) throw Error("path must be a GLB file from list_files");
    if (a.part !== undefined && typeof a.part !== "string") throw Error("part must be a name");
    if (["turn", "spin", "swing", "slide"].includes(action)) {
      const options = { action, part: a.part, hinge: pick(a.hinge, ANIMATE.inputSchema.properties.hinge.enum, undefined, "hinge"), axis: pick(a.axis, ["x", "y", "z"], undefined, "axis"),
        angle: within(a.angle, -180, 180, 100, "angle"), seconds: within(a.seconds, 0.5, 60, 4, "seconds"), distance: within(a.distance_mm, -10000, 10000, undefined, "distance_mm") };
      if (action === "slide" && options.distance === undefined) throw Error("say how far to slide, with distance_mm");
      options.distance /= 1000;
      const bytes = move(openGlb(await model(a.path, scene)).without([]), options), what = a.part ?? "model";
      return deliver([[".glb", bytes]], { name: a.name, other: `${what}-${action}`, title: `${what} ${action}` });
    }
    const script = a.script === undefined
      ? `rig = biped_rig("hero", res=32, mode="cor")\nclip = rig | animate(name="walk", duration=${within(a.seconds, 0.5, 10, 1, "seconds")}, fps=30, loop=true) | walk_cycle(stride=0.9, speed=1.2)`
      : guard(a.script);
    const input = script.includes("@model") ? openGlb(await model(a.path, scene)).without([]) : null;
    return inTurn(() => tidy(async dir => {
      if (input) writeFileSync(join(dir, "model.glb"), input);
      const outs = ["out.glb", "out.png", ...(target ? [`out.${target[0]}`] : [])];
      await program(bins.animation, ["eval", "-e", script.replaceAll("@model", "model.glb"), ...outs.flatMap(o => ["--out", o])], dir);
      const files = [[".glb", read(join(dir, "out.glb"), "the script made nothing to save. End it with a rig or a clip")], ...(target ? [[`.${target[0]}`, read(join(dir, `out.${target[0]}`), "the game engine file could not be made")]] : [])];
      let image = null; try { image = readFileSync(join(dir, "out.png")); } catch {}
      return deliver(files, { name: a.name, other: action === "walk" ? "walking-figure" : "animation", title: action === "walk" ? "Walking figure" : "Animation", image, note: input ? "Models moved by a script get plain materials." : "" });
    }));
  }

  async function nature(a) {
    const target = a.target === undefined ? null : TARGETS[pick(a.target, Object.keys(TARGETS), null, "target")];
    const seed = within(a.seed, 0, 1e9, 1, "seed"); let script, what;
    if (a.script !== undefined) [script, what] = [guard(a.script), "scene"];
    else {
      const kind = pick(a.kind, ["tree", "rock", "landscape"], null, "kind");
      if (kind === "tree") {
        const species = a.species ?? "silver_birch"; if (typeof species !== "string" || !/^[a-z_]{3,60}$/.test(species)) throw Error("species must be a name like japanese_maple");
        const height = within(a.height_m, 0.3, 100, undefined, "height_m"), season = pick(a.season, SCENE.inputSchema.properties.season.enum, "summer", "season");
        [script, what] = [`t = tree("${species}", age=0.85, ${height === undefined ? "" : `height=${height}, `}season="${season}", seed=${Math.floor(seed)})`, species.replaceAll("_", " ")];
      } else if (kind === "rock") {
        const stone = pick(a.stone, SCENE.inputSchema.properties.stone.enum, "granite", "stone");
        [script, what] = [`r = rock(preset="${stone}", size_m=${within(a.size_m, 0.2, 50, 3, "size_m")}, seed=${Math.floor(seed)})`, `${stone} rock`];
      } else if (kind === "landscape") {
        const biome = pick(a.biome, BIOMES.map(b => b[0]), "temperate_broadleaf", "biome"), weather = pick(a.weather, SCENE.inputSchema.properties.weather.enum, "fair", "weather");
        [script, what] = [`w = biome_world(biome="${BIOMES.find(b => b[0] === biome)[1]}", weather="${weather}", size=65, tex_res=256, seed=${Math.floor(seed)})`, `${biome.replaceAll("_", " ")} landscape`];
      } else throw Error("say what to make: kind tree, rock or landscape");
    }
    if (target) script = `target("${target[1]}")\n${script}`;
    return inTurn(() => tidy(async dir => {
      await program(bins.nature, ["eval", "-e", script, "--out", "glb,quad_png", "--out-dir", "out"], dir);
      let made = []; try { made = readdirSync(join(dir, "out")).filter(f => f.endsWith(".glb")); } catch { /* nothing was made; the next lines say so */ }
      if (made.length > 1) throw Error("the script made more than one object. Make one object per call");
      if (!made.length) throw Error("the script made nothing to save");
      let image = null; try { image = readFileSync(join(dir, "out", made[0].replace(/\.glb$/, "_quad.png"))); } catch {}
      return deliver([[".glb", read(join(dir, "out", made[0]), "it could not be made")]], { name: a.name, other: what.replaceAll(" ", "-"), title: what[0].toUpperCase() + what.slice(1), image, still: true });
    }));
  }
  return { tools: [...(on("animation") ? [ANIMATE] : []), ...(on("nature") ? [SCENE] : [])], own: { ...(on("animation") ? { animate_model: animate } : {}), ...(on("nature") ? { make_scene: nature } : {}) } };
}
