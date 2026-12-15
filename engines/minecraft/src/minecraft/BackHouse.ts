// itw-03 Wave A R1a: back-houses. Every villager carries a house strapped to his / her back (1 house block = 1 world
// block, whatever the wearer's size); Ruby's is one red gem block. The house is a prop group with named, hinged parts
// (door, shutter_front / _left / _right, shutter_f1..f3, chimney) so R1b can open / slam / peek them; `on` keys attach
// or detach it. Field doc + examples: projects/itw-03/FX.md "## R1a back-houses".
//
// Mount (BackHouse space): origin = the bottom centre of the house's strap face, x = the wearer's right, y = up,
// z = away from the wearer's back. It is a child of the wearer's posed "body" part, so it follows lean, hunch, tilt and
// breath; on top it bobs with the gait and lags / overshoots on starts, stops and turns (houseSway, a damped spring
// driven by the path's own acceleration: a pure function of the frame). Forward tip (toward the head) is soft-clamped.
import * as THREE from "three";
import type { LoadedWorld } from "./VoxelWorld";
import type { BackHouseKind, BackHouseSpec, ShutAct } from "./types";
import { keyed } from "./direction";

type V3 = [number, number, number];
export type BackHouseCue = {
  spec: BackHouseSpec; on: boolean; f: number;
  /** inertial sway [pitch, roll, yaw] rad and the wearer's speed (blocks / frame) */
  sway: [number, number, number]; speed: number;
  /** extra tip / roll (rad) from the spec keys */
  tip: number; roll: number;
  /** hinge angle per part (deg) */
  hinges: Record<string, number>;
  // ---- R1b (house acts; projects/itw-03/FX.md "## R1b house acts")
  /** the wearer's feet + yaw (rad) this frame, from the path */
  at: V3; yaw: number;
  /** extra storeys now (overshoots past a step while popping), the pop's dip (blocks, - = squashed down), slam rock (rad) */
  grow: number; dip: number; kick: number;
  /** hide: 0 worn .. 1 ducked in (overshoots; < 0 = the anticipation lift); face 0..1 popped into the window */
  hideK: number; faceK: number;
  /** unstrap: straps 0..1 slid off, the house 0..1 moved to its ground spot (to, yaw), landing settle (blocks) */
  strapK: number; moveK: number; settle: number; unTo: V3; unYaw: number;
};

// ---------------------------------------------------------------------------------------------- R1b curves (pure)
const c01 = (x: number) => Math.max(0, Math.min(1, x));
const sm = (x: number) => { const t = c01(x); return t * t * (3 - 2 * t); };
/** 0 -> 1 past 1 and back (backOut) */
const over = (x: number, s = 1.6) => { const t = c01(x) - 1; return 1 + t * t * ((s + 1) * t + s); };
const bump = (x: number) => (x <= 0 || x >= 1 ? 0 : Math.sin(x * Math.PI));
const lead = (a: ShutAct) => (a.act === "close" ? a.len ?? 6 : { open: 6, fling: 3, slam: 7, peek: 4 }[a.act]);
/** one hinge act's angle at t = f - a.f, starting from the angle a0 the part had when the act began */
const shutCurve = (a: ShutAct, t: number, a0: number): number => {
  const k = a.amt ?? 1;
  switch (a.act) {
    case "open": case "fling": {
      const d = lead(a), T = (a.act === "open" ? 100 : 115) * k;
      if (t < 0) return a0 + (T - a0) * over((t + d) / d, a.act === "open" ? 1.8 : 2.8);
      return T + (a.act === "open" ? 3 : 7) * Math.exp(-t / 5) * Math.sin(t * 1.1);
    }
    case "slam": {
      // grab and pull it a little further open (anticipation), then accelerate shut; bounce + rattle on the frame
      if (t < -3) return a0 + 12 * k * sm((t + 7) / 4);
      if (t < 0) { const u = (t + 3) / 3; return (a0 + 12 * k) * (1 - u * u); }
      return 10 * k * Math.exp(-t / 2.6) * Math.abs(Math.sin((t * Math.PI) / 3.2));
    }
    case "peek": {
      const T = 26 * k, L = a.len ?? 12, wob = (x: number) => (2.5 * Math.sin(x * 0.7) + 1.2 * Math.sin(x * 1.9)) * Math.min(1, x / 3);
      if (t < 0) return a0 + (T - a0) * over((t + 4) / 4, 1.4);
      if (L <= 0 || t < L) return T + wob(t);
      const u = (t - L) / 4;
      if (u < 1) return (T + wob(L) * (1 - u)) * (1 - u * u);
      return 4 * Math.exp(-(t - L - 4) / 2.5) * Math.abs(Math.sin(((t - L - 4) * Math.PI) / 3));
    }
    case "close": {
      const L = lead(a);
      if (t < 0) return a0 * (1 - sm((t + L) / L));
      return 3 * Math.exp(-t / 2.5) * Math.abs(Math.sin((t * Math.PI) / 3));
    }
  }
  return a0;
};
/** a part's hinge angle (deg): its `hinges` keys, then each `shut` act takes over from the angle it found */
export const shutAngle = (spec: BackHouseSpec, part: string, f: number): number => {
  const list = (spec.shut ?? []).filter((a) => (Array.isArray(a.part) ? a.part : [a.part]).includes(part)).sort((a, b) => a.f - lead(a) - (b.f - lead(b)));
  const ev = (n: number, g: number): number => {
    for (let i = n - 1; i >= 0; i--) { const a = list[i], s0 = a.f - lead(a); if (g >= s0) return shutCurve(a, g - a.f, ev(i, s0)); }
    return keyed(spec.hinges?.[part], g, 0);
  };
  return Math.max(-2, ev(list.length, f));
};
/** growth: storeys now (with the pop's overshoot) and the dip (anticipation squash, spring up, landing sag) */
export const growAt = (spec: BackHouseSpec, f: number) => {
  let g = 0, dip = 0, prev = 0;
  for (const [kf, n] of [...(spec.grow ?? [])].sort((a, b) => a[0] - b[0])) {
    const d = n - prev, t = f - kf; prev = n;
    if (!d) continue;
    g += d * (t < 0 ? 0 : over(t / 6, 2.2));
    const a = Math.abs(d);
    if (t >= -5 && t < 0) dip += -0.07 * a * sm((t + 5) / 5);
    else if (t >= 0 && t < 4) dip += -0.07 * a * (1 - sm(t / 4));
    if (t >= 5 && t < 14) dip += -0.05 * a * bump((t - 5) / 9);
    else if (t >= 14 && t < 30) dip += 0.012 * a * Math.exp(-(t - 14) / 4) * Math.sin((t - 14) * 1.3);
  }
  return { g, dip };
};

// ---------------------------------------------------------------------------------------------- the cue (McShort)
const h = (i: number) => Math.exp(-0.15 * i) * Math.sin(((2 * Math.PI) / 15) * i);
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const softMin = (x: number, lo: number) => (x >= 0 ? x : lo * Math.tanh(x / lo));
const clampS = (x: number, m: number) => m * Math.tanh(x / m);

/** the house's lag + overshoot from the wearer's path (sampled back 36 frames), in the body frame now */
export const houseSway = (sample: (f: number) => { at: V3; facing?: number } | null, f: number, k = 1): { sway: [number, number, number]; speed: number } => {
  const N = 36, P: ({ at: V3; facing?: number } | null)[] = [];
  for (let i = 0; i <= N + 2; i++) P.push(sample(f - i));
  const cur = P[0];
  if (!cur) return { sway: [0, 0, 0], speed: 0 };
  const yaw = (-(cur.facing ?? 0) * Math.PI) / 180, fx = Math.sin(yaw), fz = Math.cos(yaw), lx = Math.cos(yaw), lz = -Math.sin(yaw);
  const v = (i: number): V3 => { const a = P[i], b = P[i + 1]; return a && b ? [a.at[0] - b.at[0], a.at[1] - b.at[1], a.at[2] - b.at[2]] : [0, 0, 0]; };
  const r = (i: number) => { const a = P[i], b = P[i + 1]; return a && b ? wrap((a.facing ?? 0) - (b.facing ?? 0)) : 0; };
  let sp = 0, sl = 0, sy = 0;
  for (let i = 0; i <= N; i++) {
    const a = v(i), b = v(i + 1), w = h(i);
    const ax = a[0] - b[0], az = a[2] - b[2];
    sp += (ax * fx + az * fz) * w; sl += (ax * lx + az * lz) * w; sy += (r(i) - r(i + 1)) * w;
  }
  const v0 = v(0), v3 = v(3), speed = (Math.hypot(v0[0], v0[2]) + Math.hypot(v3[0], v3[2])) / 2;
  // forward accel -> the top lags back (+pitch); stops lurch it forward, soft-clamped (the head is in front of it)
  const pitch = softMin(clampS(5 * sp * k, 0.14), -0.06 * Math.min(1, k));
  const roll = clampS(-7 * sl * k, 0.12), yawL = clampS(((-0.6 * sy * Math.PI) / 180) * k, 0.12);
  return { sway: [pitch, roll, yawL], speed };
};

/** the per-frame cue for one wearer (shot-local frame f) */
export const backHouseCue = (spec: BackHouseSpec, f: number, sample: (f: number) => { at: V3; facing?: number } | null): BackHouseCue => {
  let on = true;
  for (const [kf, v] of spec.on ?? []) if (f >= kf) on = v >= 0.5;
  const { sway, speed } = houseSway(sample, f, spec.sway ?? 1);
  const hinges: Record<string, number> = {};
  const names = new Set([...Object.keys(spec.hinges ?? {}), ...(spec.shut ?? []).flatMap((a) => (Array.isArray(a.part) ? a.part : [a.part]))]);
  for (const name of names) hinges[name] = shutAngle(spec, name, f);
  const rad = Math.PI / 180;
  // R1b: where the wearer is, growth, slam rock, hide, unstrap (all pure functions of f)
  const p = sample(f), at: V3 = p ? p.at : [0, 0, 0], yaw = (-(p?.facing ?? 0) * Math.PI) / 180;
  const { g, dip } = growAt(spec, f);
  let kick = 0;
  for (const a of spec.shut ?? []) { const t = f - a.f; if (a.act === "slam" && t >= 0 && t < 30) kick += 0.035 * (a.amt ?? 1) * Math.exp(-t / 5) * Math.sin(t * 0.9); }
  let hideK = 0, faceK = 0;
  const hd = spec.hide;
  if (hd) {
    const t = f - hd.f, ein = hd.ein ?? 8;
    hideK = t < -ein - 4 ? 0 : t < -ein ? -0.12 * bump((t + ein + 4) / 4) : t < 0 ? over((t + ein) / ein, 1.3) : 1;
    if (hd.f2 !== undefined && f > hd.f2) hideK = Math.max(-0.15, 1 - over((f - hd.f2) / (hd.eout ?? 6), 1.6));
    const tf = f - (hd.face ?? hd.f + 2);
    faceK = hd.window && tf >= -1 && (hd.f2 === undefined || f < hd.f2 - 1) ? over((tf + 1) / 4, 2) : 0;
  }
  let strapK = 0, moveK = 0, settle = 0, unTo: V3 = at, unYaw = yaw;
  const un = spec.unstrap;
  if (un) {
    const t = f - un.f, L = un.len ?? 16, pu = sample(un.f), uy = un.facing !== undefined ? (-un.facing * Math.PI) / 180 : (-(pu?.facing ?? 0) * Math.PI) / 180;
    strapK = sm(t / (0.45 * L)); moveK = sm((t - 0.3 * L) / (0.7 * L));
    settle = t > L ? -0.035 * Math.exp(-(t - L) / 3) * Math.abs(Math.sin((t - L) * 1.1)) : 0;
    const pa = pu?.at ?? at;
    unTo = un.to ?? [pa[0] - Math.sin(uy) * 1.1, pa[1], pa[2] - Math.cos(uy) * 1.1];
    unYaw = uy;
  }
  return { spec, on, f, sway, speed, tip: keyed(spec.tip, f, 0) * rad, roll: keyed(spec.roll, f, 0) * rad, hinges,
    at, yaw, grow: g, dip, kick, hideK, faceK, strapK, moveK, settle, unTo, unYaw };
};

// ---------------------------------------------------------------------------------------------- the prop
type Shutter = { name: string; face: "front" | "left" | "right"; x: number; y: number; s: number };
type Def = { W: number; H: number; D: number; base?: number; door?: { x: number; w: number; h: number }; shutters: Shutter[];
  chimney?: boolean; flowers?: boolean; floors?: number; step?: boolean };
const COTTAGE: Shutter[] = [{ name: "shutter_front", face: "front", x: 0.5, y: 1.3, s: 0.5 }, { name: "shutter_left", face: "left", x: 0, y: 1.3, s: 0.44 }, { name: "shutter_right", face: "right", x: 0, y: 1.3, s: 0.44 }];
const DEFS: Record<Exclude<BackHouseKind, "red" | "crib">, Def> = {
  hut1: { W: 1, H: 1, D: 1, door: { x: 0, w: 0.4, h: 0.7 }, shutters: [{ name: "shutter_left", face: "left", x: 0, y: 0.52, s: 0.36 }, { name: "shutter_right", face: "right", x: 0, y: 0.52, s: 0.36 }] },
  hut2: { W: 1, H: 2, D: 1, door: { x: 0, w: 0.46, h: 0.8 }, shutters: [{ name: "shutter_front", face: "front", x: 0, y: 1.4, s: 0.44 }, { name: "shutter_left", face: "left", x: 0, y: 1.4, s: 0.4 }, { name: "shutter_right", face: "right", x: 0, y: 1.4, s: 0.4 }] },
  cottage: { W: 2, H: 2, D: 1, door: { x: -0.5, w: 0.5, h: 0.85 }, shutters: COTTAGE },
  chimney: { W: 2, H: 2, D: 1, door: { x: -0.5, w: 0.5, h: 0.85 }, shutters: COTTAGE, chimney: true },
  doorstep: { W: 2, H: 2, D: 1, base: 0.5, door: { x: -0.5, w: 0.5, h: 0.85 }, shutters: COTTAGE, step: true },
  wade: { W: 3, H: 2, D: 1, door: { x: -0.95, w: 0.52, h: 0.88 }, shutters: [{ name: "shutter_front", face: "front", x: 0.85, y: 1.3, s: 0.56 }, { name: "shutter_left", face: "left", x: 0, y: 1.3, s: 0.46 }, { name: "shutter_right", face: "right", x: 0, y: 1.3, s: 0.46 }] },
  marta: { W: 2, H: 3, D: 1, door: { x: -0.5, w: 0.5, h: 0.85 }, floors: 3, flowers: true,
    shutters: [1, 2, 3].map((n) => ({ name: `shutter_f${n}`, face: "front" as const, x: 0.5, y: n - 0.48, s: 0.46 })) },
};
const WALL: Record<string, string> = { oak: "oak_planks", spruce: "spruce_planks", birch: "birch_planks", cobble: "cobblestone", stone: "stone_bricks" };
const ROOF: Record<string, string> = { oak: "spruce_planks", spruce: "dark_oak_planks", birch: "spruce_planks", cobble: "oak_planks", stone: "spruce_planks" };
const POST: Record<string, string> = { oak: "spruce_log", spruce: "oak_log", birch: "oak_log", cobble: "spruce_log", stone: "spruce_log" };
const FALLBACK: Record<string, string> = { oak_planks: "#a8864f", spruce_planks: "#735435", birch_planks: "#c5b47b", dark_oak_planks: "#4a321b", cobblestone: "#7c7c7c",
  stone_bricks: "#7a7a7a", spruce_log: "#3b2a17", oak_log: "#6b5330", spruce_trapdoor: "#6a4c2e", oak_door_bottom: "#9a7a46", stone: "#808080" };

const texCache = new WeakMap<THREE.Texture, THREE.Texture>();
const repeatTex = (t: THREE.Texture) => {
  let c = texCache.get(t);
  if (!c) { c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.needsUpdate = true; texCache.set(t, c); }
  return c;
};
type Mats = (name: string, opts?: { cut?: boolean; plain?: boolean }) => THREE.Material;
const matsFor = (lw: LoadedWorld): Mats => {
  const cache = new Map<string, THREE.Material>();
  return (name, opts) => {
    const key = `${name}|${opts?.cut ? 1 : 0}|${opts?.plain ? 1 : 0}`;
    let m = cache.get(key);
    if (!m) {
      const t = name.startsWith("#") ? undefined : lw.textures[`block/${name}`];
      m = t ? new THREE.MeshLambertMaterial({ map: opts?.plain ? t : repeatTex(t), alphaTest: opts?.cut ? 0.5 : 0, side: opts?.cut ? THREE.DoubleSide : THREE.FrontSide })
        : new THREE.MeshLambertMaterial({ color: name.startsWith("#") ? name : FALLBACK[name] ?? "#8a8a8a" });
      cache.set(key, m);
    }
    return m;
  };
};
/** a box whose texture tiles once per block on every face */
const boxGeo = (w: number, hh: number, d: number, tile = true) => {
  const g = new THREE.BoxGeometry(w, hh, d);
  if (tile) {
    const uv = g.getAttribute("uv") as THREE.BufferAttribute, dims = [[d, hh], [d, hh], [w, d], [w, d], [w, hh], [w, hh]];
    for (let fi = 0; fi < 6; fi++) for (let i = 0; i < 4; i++) { const k = fi * 4 + i; uv.setXY(k, uv.getX(k) * dims[fi][0], uv.getY(k) * dims[fi][1]); }
  }
  return g;
};
const box = (parent: THREE.Object3D, size: V3, at: V3, mat: THREE.Material, tile = true, name?: string) => {
  const m = new THREE.Mesh(boxGeo(size[0], size[1], size[2], tile), mat);
  m.position.set(...at); m.castShadow = true; m.receiveShadow = true;
  if (name) m.name = name;
  parent.add(m);
  return m;
};

export type BuiltHouse = { root: THREE.Group; pivot: THREE.Group; parts: Map<string, THREE.Group>; straps: THREE.Group; kind: BackHouseKind };

const I = 0.02; // inset of every house face: the house sits flush in a hole cell without z-fighting its edges

/** a face frame: local +z = the face's outward normal, local x along the face, origin at the face's centre line */
const faceFrame = (body: THREE.Group, def: { W: number; D: number }, face: Shutter["face"], y0: number) => {
  const g = new THREE.Group();
  if (face === "front") g.position.set(0, y0, def.D - I);
  else { g.position.set((face === "left" ? -1 : 1) * (def.W / 2 - I), y0, def.D / 2); g.rotation.y = face === "left" ? -Math.PI / 2 : Math.PI / 2; }
  body.add(g);
  return g;
};
/** a dark window and a hinged shutter (pivot at its left edge; rotation.y = -deg opens it outward) */
const addShutter = (frame: THREE.Group, s: Shutter, mats: Mats, parts: Map<string, THREE.Group>) => {
  box(frame, [s.s * 0.86, s.s * 0.86, 0.02], [s.x, s.y, 0.012], mats("#1c2533"), false);
  // sill under it (sticks out 0.06, never coplanar with the wall)
  box(frame, [s.s + 0.08, 0.06, 0.07], [s.x, s.y - s.s / 2 - 0.03, 0.035], mats("spruce_planks"));
  const hinge = new THREE.Group(); hinge.name = s.name; hinge.position.set(s.x - s.s / 2, s.y, 0.04);
  hinge.userData = { cx: s.x, cy: s.y, s: s.s };                                       // R1b: the window a face pops into
  box(hinge, [s.s, s.s, 0.06], [s.s / 2, 0, 0.03], mats("spruce_trapdoor", { cut: true, plain: true }), false);
  frame.add(hinge); parts.set(s.name, hinge);
};

const buildCottage = (def: Def, wood: string, mats: Mats, parts: Map<string, THREE.Group>, body: THREE.Group, grow = 0) => {
  const { W, H, D } = def, y0 = def.base ?? 0, wall = mats(WALL[wood] ?? "oak_planks"), post = mats(POST[wood] ?? "spruce_log");
  if (def.base) {
    box(body, [4 - 2 * I, def.base, D - 2 * I], [0, def.base / 2, D / 2], mats("cobblestone"));
    box(body, [4 - 2 * I + 0.04, 0.08, D - 2 * I + 0.04], [0, def.base - 0.04, D / 2], mats("stone"));          // a stone lip
  }
  box(body, [W - 2 * I, H, D - 2 * I], [0, y0 + H / 2, D / 2], wall);
  // corner posts stick out 0.03 past both faces; floor beams 0.02 (never coplanar with the posts or the walls)
  for (const sx of [-1, 1]) for (const zz of [I - 0.03 + 0.08, D - I + 0.03 - 0.08]) box(body, [0.16, H, 0.16], [sx * (W / 2 - I + 0.03 - 0.08), y0 + H / 2, zz], post);
  for (let fl = 1; fl < (def.floors ?? def.H); fl++) box(body, [W - 2 * I + 0.04, 0.1, D - 2 * I + 0.04], [0, y0 + fl, D / 2], post);
  // roof cap overhanging 0.05
  const roofG = new THREE.Group(); roofG.name = "roof"; roofG.position.y = y0 + H; roofG.userData.y0 = y0 + H; body.add(roofG); parts.set("roof", roofG);
  box(roofG, [W + 0.1, 0.14, D + 0.06], [0, 0.07, D / 2], mats(ROOF[wood] ?? "spruce_planks"));
  // R1b growth storeys (popped by `grow`): wall, corner posts, a floor beam over the old roof line, a small window
  for (let k = 1; k <= grow; k++) {
    const st = new THREE.Group(); st.name = `grow${k}`; st.position.y = y0 + H + (k - 1); st.scale.y = 0.001; st.visible = false; body.add(st); parts.set(st.name, st);
    box(st, [W - 2 * I, 1, D - 2 * I], [0, 0.5, D / 2], wall);
    for (const sx of [-1, 1]) for (const zz of [I - 0.03 + 0.08, D - I + 0.03 - 0.08]) box(st, [0.16, 1, 0.16], [sx * (W / 2 - I + 0.03 - 0.08), 0.5, zz], post);
    box(st, [W - 2 * I + 0.04, 0.1, D - 2 * I + 0.04], [0, 0.02, D / 2], post);
    box(st, [0.36, 0.36, 0.02], [W > 1 ? 0.5 : 0, 0.55, D - I + 0.012], mats("#1c2533"), false);
    box(st, [0.44, 0.06, 0.07], [W > 1 ? 0.5 : 0, 0.34, D - I + 0.035], mats("spruce_planks"));
  }
  const front = faceFrame(body, def, "front", y0), frames: Record<string, THREE.Group> = { front };
  if (def.door) {
    const d = def.door, hinge = new THREE.Group(); hinge.name = "door"; hinge.position.set(d.x - d.w / 2, d.h / 2 + 0.02, 0.03);
    box(front, [d.w * 0.9, d.h * 0.95, 0.02], [d.x, d.h / 2 + 0.02, 0.011], mats("#1c2533"), false);
    box(hinge, [d.w, d.h, 0.06], [d.w / 2, 0, 0.03], mats("oak_door_bottom", { plain: true }), false);
    front.add(hinge); parts.set("door", hinge);
    if (def.step && def.base) box(body, [d.w + 0.2, 0.12, 0.3], [d.x, y0 - 0.06, D + 0.13], mats("stone"));
  }
  for (const s of def.shutters) addShutter(frames[s.face] ?? (frames[s.face] = faceFrame(body, def, s.face, y0)), s, mats, parts);
  if (def.chimney) {
    const ch = new THREE.Group(); ch.name = "chimney"; ch.position.set(W / 2 - 0.42, y0 + H, D * 0.55);
    box(ch, [0.36, 0.85, 0.36], [0, 0.32, 0], mats("stone_bricks"));
    box(ch, [0.44, 0.1, 0.44], [0, 0.78, 0], mats("cobblestone"));
    box(ch, [0.22, 0.02, 0.22], [0, 0.835, 0], mats("#141414"), false);
    ch.userData.y0 = ch.position.y; body.add(ch); parts.set("chimney", ch);
  }
  if (def.flowers) {
    // the flower-box roof: a planter trough along the roof's front edge, white flowers (crossed quads)
    const fb = new THREE.Group(); fb.name = "flowerbox"; fb.position.set(0, y0 + H + 0.14, D * 0.62); fb.userData.y0 = fb.position.y; body.add(fb); parts.set("flowerbox", fb);
    box(fb, [W - 0.3, 0.22, 0.34], [0, 0.11, 0], mats("spruce_planks"));
    box(fb, [W - 0.4, 0.02, 0.24], [0, 0.21, 0], mats("#4a3424"), false);
    const fl = mats("oxeye_daisy", { cut: true, plain: true });
    for (let i = 0; i < 4; i++) for (const r of [Math.PI / 4, -Math.PI / 4]) {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), fl);
      q.position.set(-((W - 0.6) / 2) + (i * (W - 0.6)) / 3, 0.38, 0); q.rotation.y = r; fb.add(q);
    }
  }
};

/** the storeys a spec ever grows (built hidden, popped by `grow`) */
export const growMax = (spec: BackHouseSpec) => Math.max(0, Math.ceil(Math.max(0, ...(spec.grow ?? []).map(([, n]) => n))));
/** build the house prop for a kind (skin = the wearer's skin texture, for Ruby's gem block) */
export const buildBackHouse = (spec: BackHouseSpec, lw: LoadedWorld, skin?: THREE.Texture): BuiltHouse => {
  const mats = matsFor(lw), parts = new Map<string, THREE.Group>();
  const root = new THREE.Group(); root.name = "backHouse";
  const pivot = new THREE.Group(); pivot.name = "backHouse_pivot"; root.add(pivot);
  const body = new THREE.Group(); body.name = "house"; pivot.add(body); parts.set("house", body);
  if (spec.kind === "red") {
    // Ruby's one red block: the faceted gem of his own skin (the head-top 8x8) on every face
    const g = boxGeo(1 - 2 * I, 1 - 2 * I, 1 - 2 * I, false), uv = g.getAttribute("uv") as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (8 + 8 * uv.getX(k)) / 64, 1 - (8 - 8 * uv.getY(k)) / 64);
    const m = new THREE.Mesh(g, skin ? new THREE.MeshLambertMaterial({ map: skin }) : new THREE.MeshLambertMaterial({ color: "#e10024" }));
    m.position.set(0, 0.5, 0.5); m.castShadow = true; m.receiveShadow = true; body.add(m);
  } else if (spec.kind === "crib") {
    // the baby's cradle: an oak slab base 1 x 0.19 x 1, fence posts and two rails on the three outer sides
    const pl = mats("oak_planks");
    box(body, [1 - 2 * I, 0.19, 1 - 2 * I], [0, 0.095, 0.5], pl);
    for (const sx of [-1, 1]) for (const zz of [0.1, 0.9]) box(body, [0.14, 0.52, 0.14], [sx * 0.4, 0.26, zz], pl);
    for (const y of [0.32, 0.46]) {
      box(body, [0.06, 0.06, 0.66], [-0.4, y, 0.5], pl); box(body, [0.06, 0.06, 0.66], [0.4, y, 0.5], pl);
      box(body, [0.66, 0.06, 0.06], [0, y, 0.9], pl); box(body, [0.66, 0.06, 0.06], [0, y, 0.1], pl);
    }
    box(body, [0.76, 0.04, 0.68], [0, 0.21, 0.5], mats("#e9e2cf"), false);                                   // a cream blanket
  } else buildCottage(DEFS[spec.kind], spec.wood ?? "oak", mats, parts, body, growMax(spec));
  // straps (in the wearer's body-part pixel space; added beside the mount by syncBackHouse)
  const straps = new THREE.Group(); straps.name = "backHouse_straps";
  return { root, pivot, parts, straps, kind: spec.kind };
};

/** the strap rig in body pixel space (y down, -z = chest, +z = back), from the back plate to the house face at `gap` */
const buildStraps = (g: THREE.Group, gap: number, bottom: number) => {
  const leather = new THREE.MeshLambertMaterial({ color: "#5b3a22" }), dark = new THREE.MeshLambertMaterial({ color: "#3e2716" }), iron = new THREE.MeshLambertMaterial({ color: "#a7a7a7" });
  const add = (size: V3, at: V3, m: THREE.Material) => { const b = new THREE.Mesh(new THREE.BoxGeometry(...size), m); b.position.set(...at); b.castShadow = true; g.add(b); };
  for (const sx of [-1, 1]) {
    const x = sx * 2.4;
    add([1.6, 9.0, 0.4], [x, 0.6 + 4.5, -2.6], leather);              // chest band (0.35 px off the jacket layer)
    add([1.6, 10.2, 0.35], [x, 0.6 + 5.1, 2.6], leather);             // back band
    add([1.9, 1.4, gap - 2.4], [x, 1.5, 2.4 + (gap - 2.4) / 2 + 0.2], dark);   // top strap to the house (below the head)
    add([1.9, 1.4, gap - 2.4], [x, bottom - 2.2, 2.4 + (gap - 2.4) / 2 + 0.2], dark);
    add([0.9, 0.9, 0.3], [x, 8.6, -2.95], iron);                      // buckles
  }
  add([3.2, 1.0, 0.36], [0, 4.6, -2.6], leather);                     // sternum strap
};

// ---------------------------------------------------------------------------------------------- R1b sync helpers
/** hide (or show back) the meshes of a part group (only the ones this module hid) */
const setHid = (g: THREE.Object3D | undefined, hid: boolean) => {
  if (!g) return;
  for (const c of g.children) {
    if (!(c as THREE.Mesh).isMesh) continue;
    if (hid) { if (c.visible) { c.visible = false; c.userData.bhHid = true; } } else if (c.userData.bhHid) { c.visible = true; c.userData.bhHid = false; }
  }
};
const partClass = (n: string) => (/leg|pants/.test(n) ? "leg" : /head|hat/.test(n) ? "head" : "body");
/** put the head back where Mob keeps it (after a face-at-the-window frame) */
const restoreHead = (head: THREE.Group | undefined) => {
  const r = head?.userData.bhRest as { p: THREE.Vector3; s: THREE.Vector3 } | undefined;
  if (head && r) { head.position.copy(r.p); head.scale.copy(r.s); head.userData.bhRest = undefined; }
};
const hideFigure = (parts: Map<string, THREE.Group>, body: boolean, head: boolean, legs: boolean) => {
  for (const [n, g] of parts) { const c = partClass(n); setHid(g, c === "leg" ? legs : c === "head" ? head : body); }
};
/** world matrix of a house standing with its footprint centre at `c` (bottom), worn-facing yaw `yaw` (its front looks
 *  the other way): the house root origin is the strap face's bottom centre, +z away from the (former) wearer */
const standMatrix = (c: V3, yaw: number, lift = 0.004) => {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  return new THREE.Matrix4().compose(new THREE.Vector3(c[0] + fx * 0.5, c[1] + lift, c[2] + fz * 0.5), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + Math.PI), new THREE.Vector3(1, 1, 1));
};
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _sa = new THREE.Vector3(), _sb = new THREE.Vector3();
/** blend two world matrices (k may overshoot a little) */
const blendM = (A: THREE.Matrix4, B: THREE.Matrix4, k: number) => {
  A.decompose(_a, _qa, _sa); B.decompose(_b, _qb, _sb);
  const q = k >= 0 && k <= 1 ? _qa.clone().slerp(_qb, k) : _qa.clone().slerp(_qb, c01(k));
  return new THREE.Matrix4().compose(_a.clone().lerp(_b, k), q, _sa.clone().lerp(_sb, c01(k)));
};
/** hinge angles onto the named parts: keyed / act angle + a wind rattle while (nearly) closed + a sway flap */
export const syncHinges = (house: BuiltHouse, hinges: Record<string, number>, rattle: number, f: number, sd: number, flapK: number) => {
  let i = 0;
  for (const [name, g] of house.parts) {
    if (!name.startsWith("shutter") && name !== "door") continue;
    const deg = hinges[name] ?? 0, closed = Math.max(0, 1 - deg / 25);
    const rt = rattle * closed * 3.5 * (0.5 + 0.5 * Math.sin(f * 0.31 + sd + i * 1.7)) * (0.55 + 0.45 * Math.sin(f * 1.9 + i * 2.3));
    const flap = name === "door" ? 0 : flapK * 40 * closed;
    g.rotation.y = (-(deg + rt + flap) * Math.PI) / 180;
    i++;
  }
};
/** growth storeys + the roof / chimney / flower box riding on top (g = storeys now) */
export const syncGrow = (house: BuiltHouse, g: number) => {
  for (const [name, p] of house.parts) {
    if (name.startsWith("grow")) { const k = Number(name.slice(4)), v = Math.max(0, Math.min(1.25, g - (k - 1))); p.visible = v > 0.01; p.scale.y = Math.max(0.001, v); }
    else if (name === "roof" || name === "chimney" || name === "flowerbox") { const y0 = p.userData.y0 as number | undefined; if (y0 !== undefined) p.position.y = y0 + Math.max(0, g); }
  }
};

/** attach / pose the house on the wearer's posed parts (MobActor layout effect, after Mob posed the body). R1b: with
 *  `holder` (a group in the world frame beside the Mob), a hidden-in or unstrapped house leaves the body for the world */
export const syncBackHouse = (parts: Map<string, THREE.Group>, house: BuiltHouse | null, cue: BackHouseCue | undefined, age: number, seed: number, action: string, holder?: THREE.Group) => {
  const body = parts.get("body");
  if (!body) return;
  for (const c of [...body.children]) if ((c.name === "backHouse" || c.name === "backHouse_straps") && c !== house?.root && c !== house?.straps) body.remove(c);
  if (holder) for (const c of [...holder.children]) if (c !== house?.root) holder.remove(c);
  const head = parts.get("head");
  if (!house || !cue) { hideFigure(parts, false, false, false); restoreHead(head); return; }
  const gap = cue.spec.kind === "marta" ? 11 : cue.spec.kind === "crib" ? 7.5 : cue.spec.kind === "red" ? 5 : 9.5, bottom = 8.5;
  if (house.root.parent !== body) body.add(house.root);
  if (house.straps.parent !== body) {
    if (!house.straps.children.length) buildStraps(house.straps, gap, bottom);
    body.add(house.straps);
  }
  house.root.visible = cue.on; house.straps.visible = cue.on;
  const hk = cue.spec.hide ? cue.hideK : 0, legsUp = cue.spec.hide?.legs === "up";
  // R1b hide: the figure goes into the house once it is mostly over him (body hidden; legs too when pulled up)
  const inside = hk > 0.6 && cue.on;
  const faceOn = inside && cue.faceK > 0.01 && !!cue.spec.hide?.window;
  hideFigure(parts, inside, inside && !faceOn, inside && legsUp);
  if (!faceOn) restoreHead(head);
  if (!cue.on) return;
  // the mount: body pixel space -> house space (y up, +z behind), 1 unit = 1 world block whatever the wearer's size
  body.updateWorldMatrix(true, false);
  const ws = new THREE.Vector3(); body.getWorldScale(ws);
  house.root.position.set(0, bottom, gap); house.root.rotation.set(0, 0, Math.PI); house.root.scale.setScalar(1 / Math.max(1e-4, ws.y));
  // a hunched wearer (body pitched > 15 deg, Marta's 50): the house slides up to ride upright ON the back, its bottom on
  // the shoulders, instead of tipping forward over the head; blends back as the wearer straightens (no pop)
  const wq = new THREE.Quaternion(); body.getWorldQuaternion(wq);
  const up = new THREE.Vector3(0, -1, 0).applyQuaternion(wq), lean = Math.acos(Math.max(-1, Math.min(1, up.y)));
  const hkk = Math.max(0, Math.min(1, (lean - 0.26) / 0.44)), hs = hkk * hkk * (3 - 2 * hkk);
  if (hs > 0) {
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(wq).setY(0);
    if (back.lengthSq() > 1e-6) {
      back.normalize();
      const P = body.localToWorld(new THREE.Vector3(0, 0.6, 2.4)); P.y += 0.03;
      const tq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), back);
      const target = new THREE.Matrix4().compose(P, tq, new THREE.Vector3(1, 1, 1));
      const local = body.matrixWorld.clone().invert().multiply(target), lp = new THREE.Vector3(), lq = new THREE.Quaternion(), ls = new THREE.Vector3();
      local.decompose(lp, lq, ls);
      house.root.position.lerp(lp, hs); house.root.quaternion.slerp(lq, hs);
    }
  }
  // R1b world blend: hide (the house drops over the wearer onto his thighs / the ground) or unstrap (set down at `to`)
  const mk = cue.spec.unstrap ? cue.moveK : 0, wk = mk > 0 ? mk : hk;
  // how much of the house's own sway / gait / wobble is left: none once it stands on the ground
  const free = mk > 0 ? 1 - mk : legsUp ? 1 - c01(hk) : 1;
  if (holder && wk !== 0) {
    house.root.updateWorldMatrix(true, false);
    const worn = house.root.matrixWorld.clone();
    let target: THREE.Matrix4;
    if (mk > 0) target = standMatrix([cue.unTo[0], cue.unTo[1] + cue.settle, cue.unTo[2]], cue.unYaw);
    else {
      // centred over the feet (strap face 0.5 in front of them), bottom on the thighs (legs out) or on the ground
      const y = legsUp ? 0.012 : 12 * ws.y * 0.9;
      target = standMatrix([cue.at[0], cue.at[1] + y, cue.at[2]], cue.yaw, 0);
    }
    holder.updateWorldMatrix(true, false);
    const local = holder.matrixWorld.clone().invert().multiply(blendM(worn, target, wk));
    holder.add(house.root);
    local.decompose(house.root.position, house.root.quaternion, house.root.scale);
  }
  // unstrap: the straps slide down the body and are gone (hidden once off); hide: inside with him
  house.straps.position.y = 9 * cue.strapK;
  house.straps.visible = cue.on && cue.strapK < 0.98 && !inside;
  // gait bob (two bounces a stride, a roll each step, 2 f behind the legs) + idle wobble, never frozen
  const walk = action !== "idle", run = action === "run", sd = seed * 0.37, sw = (cue.spec.sway ?? 1) * free;
  const ph = age * (run ? 0.85 : 0.55) * 0.6662 - (Math.PI / 2 + 0.5), gk = walk ? Math.min(1, cue.speed / 0.045 + 0.35) * sw : 0;
  const dy = -(run ? 0.045 : 0.026) * gk * Math.cos(2 * ph), gr = (run ? 0.05 : 0.032) * gk * Math.sin(ph), gp = 0.014 * gk * Math.cos(2 * ph);
  // (sway 0 = wedged / seated: no wobble of its own; the wearer still breathes under it)
  const ir = 0.009 * sw * Math.sin(age * 0.05 + sd), ip = 0.006 * sw * Math.sin(age * 0.083 + sd + 1), iy = 0.006 * sw * Math.sin(age * 0.037 + sd + 2);
  const [sp, sr, sy] = cue.sway.map((v) => v * free);
  const pitch = Math.max(-0.07, sp + gp + ip + cue.tip + cue.kick * 0.5);
  house.pivot.position.set(0, dy + cue.dip, 0);
  house.pivot.scale.set(1 - cue.dip * 0.4, 1 + cue.dip * 1.1, 1 - cue.dip * 0.4);
  house.pivot.rotation.set(pitch, sy + iy, sr + gr + ir + cue.roll + cue.kick, "YXZ");
  syncGrow(house, cue.grow);
  syncHinges(house, cue.hinges, cue.spec.rattle ?? 0.25, cue.f, sd, Math.abs(sy + sr));
  // arms swinging back would reach the house: soft-limit the back swing
  for (const n of ["right_arm", "left_arm"]) { const a = parts.get(n); if (a && a.rotation.x > 0.5) a.rotation.x = 0.5 + (a.rotation.x - 0.5) * 0.25; }
  // R1b face at the window: the head pokes out of the window's face (scaled to fit the frame), looking out, never
  // frozen; it slides in behind the shutter as that closes (no shutter through the face)
  if (faceOn && head) {
    const win = house.parts.get(cue.spec.hide!.window!), frame = win?.parent;
    if (!win || !frame) return;
    house.root.updateWorldMatrix(true, true);
    const { cx, cy, s } = win.userData as { cx: number; cy: number; s: number };
    const C = frame.localToWorld(new THREE.Vector3(cx, cy, 0));
    const n = new THREE.Vector3(0, 0, 1).transformDirection(frame.matrixWorld);
    const upW = new THREE.Vector3(0, 1, 0).sub(n.clone().multiplyScalar(n.y)).normalize();
    const deg = cue.hinges[cue.spec.hide!.window!] ?? 0, open = win.name.startsWith("shutter") ? c01((deg - 8) / 40) : 1;
    const depth = (cue.spec.hide!.poke ?? 0.14) * open * Math.min(1.15, cue.faceK);
    if (!head.userData.bhRest) head.userData.bhRest = { p: head.position.clone(), s: head.scale.clone() };
    const hs0 = new THREE.Vector3(); head.parent!.getWorldScale(hs0);
    const rest = head.userData.bhRest as { p: THREE.Vector3; s: THREE.Vector3 };
    const px = hs0.y * rest.s.y, fit = Math.min(1, (0.8 * s) / (8 * px)), half = 4 * px * fit;
    // head-local axes: x = its left, y = down, z = back; the face looks out along n; a small idle turn and nod
    const yawW = 0.1 * Math.sin(age * 0.06 + sd), nod = 0.05 * Math.sin(age * 0.09 + sd);
    const Zw = n.clone().negate().applyAxisAngle(upW, yawW), Yw = upW.clone().negate();
    const Xw = new THREE.Vector3().crossVectors(Yw, Zw).normalize(); Yw.crossVectors(Zw, Xw).normalize();
    const R = new THREE.Matrix4().makeBasis(Xw, Yw, Zw).multiply(new THREE.Matrix4().makeRotationX(nod));
    const P = C.clone().add(n.clone().multiplyScalar(depth - half)).sub(upW.clone().multiplyScalar(half));
    const M = new THREE.Matrix4().compose(P, new THREE.Quaternion().setFromRotationMatrix(R), new THREE.Vector3(1, 1, 1).multiplyScalar(px * fit));
    const local = head.parent!.matrixWorld.clone().invert().multiply(M), sc = new THREE.Vector3();
    local.decompose(head.position, head.quaternion, sc);
    // the head part's own scale is in its parent's pixel units: scale relative to the rest scale
    head.scale.copy(rest.s).multiplyScalar(fit);
    setHid(head, depth < 0.03);
    for (const [nm, g] of parts) if (nm !== "head" && partClass(nm) === "head" && g.parent !== head) setHid(g, depth < 0.03);
  }
};
