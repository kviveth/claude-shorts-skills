// First person (shot direction `pov`): we are the actor. Its body is hidden (Mob.tsx, cue.pov) while the lens sits at
// its eyes (camera keys), and its right arm (its own skin, slim or wide per its model) with the held item is drawn in
// camera space by FirstPersonEffect: its own scene and camera (fixed 70 deg vertical FOV, own cleared depth), so it
// never clips into the world, composited after the lens blur and AO (sharp) and before bloom / grade (graded like the
// picture). Lit by copies of the scene's lights (moved into camera space) plus the drink's purple face light.
// Poses follow ItemInHandRenderer, refitted to a 9:16 frame: the item held low right; `drink` brings it in toward
// the centre / mouth, tilts it up and bobs |cos(t/4*pi)| (game ticks) like applyEatTransform; a head-back pose act
// (the gulp) tips it higher; the arm lags camera turns a little; `out` lowers it out of the bottom over 6 f.
// itw-02 (actors): `mine` acts swing a pickaxe (wind-up to the top over 8 f, a 2 f strike, contact at f + i*every,
// a recoil and a settle); `windup` holds the top of the swing (a shot that ends wound up loops into one that strikes).
// mc-chickenfall (mobs): `fist` raises the empty hand into a cocked fist cheated up into the frame (x 55-80 %, y 50-72 %;
// ein > 0 slides it up from below with an overshoot), `attack` is the game's empty-hand swing (renderPlayerArm: 6 ticks,
// contact = f), `fpDown` shows BOTH arms (the left one too) spread low in the frame, fluttering (looking down mid-fall).
// mc-tinted B1b: `present` shows the held item: a small dip, then it rises (overshoot) to the centre of the frame on
// the fist top (the wrist turned upright, the arm stretched so it still leaves the frame at the bottom right), bobs
// slowly while held and turns `turn` deg about the vertical, eased; lowered back to the hold pose after len.
import * as THREE from "three";
import { BlendFunction, Effect } from "postprocessing";
import type { LoadedWorld } from "./VoxelWorld";
import type { ShotDirection } from "./direction";
import { camAt } from "./direction";
import { modelFor, type Cube, type MobModel } from "./mobs/models";
import { boxMesh } from "./mobs/boxMesh";
import { stackSkins } from "./mobs/Mob";
import { raidState } from "./mobs/raid";
import { spriteItem } from "./props/HandItems";
import { blockItem, isBlockItem } from "./props/BlockItem";
import { POTION_KEY, POTION_OVERLAY, potionTex } from "./props/PotionItem";
import type { Act } from "./mobs/acts";
import type { PovSpec } from "./types";

const sm = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const env = (t: number, ein: number, len: number, eout: number) =>
  (t < -ein ? 0 : t < 0 ? (ein > 0 ? sm((t + ein) / ein) : 1) : t <= len ? 1 : eout > 0 ? 1 - sm((t - len) / eout) : 0);
/** game ticks per key frame (keys at 30 fps) */
const TPF = 20 / 30;
const D = Math.PI / 180;
const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };

/** one frame of first person (McShort -> McPost -> FirstPersonEffect) */
export type FpFrame = {
  on: boolean; f: number;
  model: MobModel | null; skin: THREE.Texture | null;
  /** the right-hand item's texture and its pop-in scale */
  item: THREE.Texture | null; itemK: number;
  /** mc-thunder R11: the item's key (a block item draws its block model) */
  itemKey?: string;
  /** drink 0..1 and its time in game ticks; gulp 0..1.5 (head-back pose acts); out 0..1 (arm lowered away) */
  drink: number; ticks: number; gulp: number; out: number;
  /** camera turn per frame [yaw, pitch] rad (the arm lags it) */
  sway: [number, number];
  /** the drink / totem face light */
  light: { color: string; k: number } | null;
  /** itw-02 pickaxe swing: up 0..1 (the wound-up top), hit 0..1 (the strike), shake (the contact jolt) */
  swing?: { up: number; hit: number; shake: number };
  /** mc-chickenfall: the cocked fist 0..1, how far it has slid up into place (0 = below the frame, 1 = there, past 1 =
   *  overshoot), the empty-hand attack swing progress (-1 = none, 0..1), both arms down 0..1 */
  fist?: number; slide?: number; attack?: number; both?: number;
  /** mc-tinted B1b present: raise weight (past 1 = overshoot), the anticipation dip 0..1, the item's turn (rad) */
  present?: { k: number; dip: number; yaw: number };
};
export const FP_OFF: FpFrame = { on: false, f: 0, model: null, skin: null, item: null, itemK: 0, drink: 0, ticks: 0, gulp: 0, out: 0, sway: [0, 0], light: null };

/** itw-02: the pickaxe swing at f from `mine` (contacts at f + i*every, n swings, default every 16) and `windup` acts */
export const mineSwing = (acts: Act[], f: number): { up: number; hit: number; shake: number } => {
  let up = 0, hit = 0, shake = 0;
  const over = (x: number, o = 1.6) => { const t = Math.max(0, Math.min(1, x)) - 1; return 1 + t * t * ((o + 1) * t + o); };
  for (const a of acts) {
    const k = a.amt ?? 1;
    if (a.kind === "windup") {
      const t = f - a.f, ein = a.ein ?? 8, len = a.len ?? 1e9, eout = a.eout ?? 8;
      if (t >= -ein) up = Math.max(up, (t < 0 ? over((t + ein) / ein) : t <= len ? 1 : 1 - sm((t - len) / eout)) * k);
      continue;
    }
    if (a.kind !== "mine") continue;
    const n = a.n ?? 1, P = a.every ?? 16;
    for (let i = 0; i < n; i++) {
      const t = f - a.f - i * P;
      if (t < -10 || t > 16) continue;
      if (t < -2) up = Math.max(up, over((t + 10) / 8) * k);
      else if (t <= 0) { const u = (t + 2) / 2; up = Math.max(up, (1 - u * u) * k); hit = Math.max(hit, u * u * k); }
      else if (t <= 4) { hit = Math.max(hit, (1 - 0.3 * Math.sin((t / 4) * Math.PI * 0.5)) * k); shake = Math.max(shake, Math.exp(-t / 1.5) * k); }
      else hit = Math.max(hit, 0.7 * (1 - sm((t - 4) / 12)) * k);
    }
  }
  return { up: Math.min(1.2, up), hit: Math.min(1, hit) * (1 - Math.min(1, up)), shake };
};

/** mc-chickenfall: the fist (weight, slide-in), the empty-hand attack swing progress, both arms down, at f */
export const chickFp = (acts: Act[], f: number): { fist: number; slide: number; attack: number; both: number } => {
  const over = (x: number, o = 1.6) => { const t = Math.max(0, Math.min(1, x)) - 1; return 1 + t * t * ((o + 1) * t + o); };
  let fist = 0, slide = 1, attack = -1, both = 0;
  for (const a of acts) {
    const t = f - a.f, k = a.amt ?? 1;
    if (a.kind === "fist") {
      const ein = a.ein ?? 0, len = a.len ?? 1e9, eout = a.eout ?? 8;
      if (t < -ein) continue;
      // in place at f (slid up from below over ein, with an overshoot), lowered out of the frame after len
      const w = t > len ? (eout > 0 ? 1 - sm((t - len) / eout) : 0) : 1;
      if (w <= 0) continue;
      fist = Math.max(fist, k);
      slide = ein > 0 && t < 0 ? over((t + ein) / ein, 1.3) : t > len ? w : 1;
    } else if (a.kind === "attack") {
      // the swing starts 3 f before the contact (the arm at full stretch on f) and runs 6 ticks = 9 f
      const n = a.n ?? 1, P = a.every ?? 10;
      for (let i = 0; i < n; i++) { const u = (t - i * P + 3) / 9; if (u >= 0 && u <= 1) attack = u; }
    } else if (a.kind === "fpDown") {
      both = Math.max(both, env(t, a.ein ?? 6, a.len ?? 1e9, a.eout ?? 8) * k);
    }
  }
  return { fist, slide, attack, both };
};

/** mc-tinted B1b: the `present` act at f (the raise with its dip and overshoot, the eased turn) */
export const presentFp = (acts: Act[], f: number): { k: number; dip: number; yaw: number } | undefined => {
  const over = (x: number, o = 1.6) => { const t = Math.max(0, Math.min(1, x)) - 1; return 1 + t * t * ((o + 1) * t + o); };
  let best: { k: number; dip: number; yaw: number } | undefined;
  for (const a of acts) {
    if (a.kind !== "present") continue;
    const t = f - a.f, ein = a.ein ?? 10, len = a.len ?? 1e9, eout = a.eout ?? 10, amt = a.amt ?? 1;
    if (t < -ein || t > len + eout) continue;
    let k = 1, dip = 0;
    if (t < 0) {
      // the first 30 % dips the hand, the rest rises out of the dip with an overshoot
      const u = (t + ein) / Math.max(1, ein);
      if (u < 0.3) { k = 0; dip = sm(u / 0.3); } else { k = over((u - 0.3) / 0.7, 1.2); dip = 1 - sm((u - 0.3) / 0.35); }
    } else if (t > len) k = 1 - sm((t - len) / eout);
    const t0 = a.turnAt ?? a.f + 4, tl = Math.max(1, a.turnLen ?? 24);
    const yaw = (a.turn ?? 90) * D * (f <= t0 ? 0 : over((f - t0) / tl, 0.7));
    const r = { k: k * amt, dip: dip * amt, yaw };
    if (!best || r.k + r.dip > best.k + best.dip) best = r;
  }
  return best;
};

/** the pov spec active at f (the body hidden), or undefined */
export const povSpecAt = (dir: ShotDirection | undefined, f: number): PovSpec | undefined =>
  dir?.pov?.find((p) => f >= p.f0 && (p.f1 === undefined || f < p.f1));
/** is this actor's body hidden for first person at f */
export const povHides = (dir: ShotDirection | undefined, id: string, f: number) => povSpecAt(dir, f)?.actor === id;

const skins = new WeakMap<LoadedWorld, Map<string, THREE.Texture>>();
const skinOf = (lw: LoadedWorld, id: string, texs: string[]) => {
  let m = skins.get(lw);
  if (!m) { m = new Map(); skins.set(lw, m); }
  let t = m.get(id);
  if (!t) { const ts = texs.map((k) => lw.textures[k]).filter(Boolean); if (!ts.length) return null; t = stackSkins(ts); m.set(id, t); }
  return t;
};

const camAngles = (c: { pos: [number, number, number]; look: [number, number, number] }) => {
  const dx = c.look[0] - c.pos[0], dy = c.look[1] - c.pos[1], dz = c.look[2] - c.pos[2];
  return [Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))];
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** first person this frame for a shot with `pov` (FP_OFF while none is active or the arm is gone) */
export const povFrame = (dir: ShotDirection, lw: LoadedWorld, f: number, seed: number): FpFrame => {
  const spec = povSpecAt(dir, f);
  if (!spec) return FP_OFF;
  const out = spec.out !== undefined ? sm((f - spec.out) / 6) : 0;
  if (out >= 1) return FP_OFF;
  const m = lw.world.mobs.find((x) => x.id === spec.actor);
  const model = m ? modelFor(m.mob, m.textures[0]) : null;
  const skin = m ? skinOf(lw, m.id, m.textures) : null;
  if (!m || !model || !skin || !model.parts.some((p) => p.name === "right_arm")) return FP_OFF;
  const acts = (dir.acts?.[spec.actor] ?? []) as Act[];
  const rs = raidState(model, acts, f, f, hash(spec.actor), [0, 0, 0], 0, 1);
  const hr = rs.hands.r;
  // itw-02: a mine / windup act's `item` is the pickaxe when no hold act put one in the hand
  const swingItem = !hr ? acts.find((a) => (a.kind === "mine" || a.kind === "windup") && a.item)?.item : undefined;
  const item = hr && hr.kind !== "shield" ? (hr.key === POTION_KEY ? potionTex(lw.textures[hr.key], lw.textures[POTION_OVERLAY]) : lw.textures[hr.key] ?? null)
    : swingItem ? lw.textures[swingItem] ?? null : null;
  let drink = 0, ticks = 0;
  for (const a of acts) {
    if (a.kind !== "drink") continue;
    const t = f - a.f, w = env(t, 10, a.len ?? 24, 3);
    if (w > drink) { drink = w; ticks = t * TPF; }
  }
  // the gulp: head-back pose acts (negative head pitch), weighted like acts.ts poses; -0.16 = 1
  let gulp = 0;
  for (const a of acts) {
    const h = a.kind === "pose" ? a.joints?.head?.[1] ?? 0 : 0;
    if (h >= 0) continue;
    const t = f - a.f, ein = a.ein ?? 6, eout = a.eout ?? 8, len = a.len ?? 0;
    gulp += (t < 0 ? sm((t + ein) / ein) : 1) * (t > len ? 1 - sm((t - len) / eout) : 1) * (a.amt ?? 1) * (-h / 0.16);
  }
  const c0 = camAt(dir, f, seed), c1 = camAt(dir, f - 2, seed);
  let sway: [number, number] = [0, 0];
  if (c0 && c1) { const a0 = camAngles(c0), a1 = camAngles(c1); sway = [wrap(a0[0] - a1[0]) / 2, (a0[1] - a1[1]) / 2]; }
  const lk = Math.max(rs.faceLight, rs.totem);
  const ck = chickFp(acts, f);
  return {
    on: true, f, model, skin, item, itemKey: hr && hr.kind !== "shield" ? hr.key : swingItem, itemK: item ? hr?.k ?? 1 : 0, drink, ticks, gulp: Math.min(1.5, gulp), out, sway, swing: mineSwing(acts, f), ...ck, present: presentFp(acts, f),
    light: lk > 0.001 ? { color: rs.totem > rs.faceLight ? "#ffd75a" : "#a54cff", k: lk } : null,
  };
};

// ------------------------------------------------------------------------------------------------ the rig
/** metres per pixel in the camera-space rig: the arm (1/16 m in the game, drawn ~0.56x to fit 9:16) and the item
 *  (the game's first-person item scale 0.68 against the arm) */
const UA = 0.03, UI = 0.018;
type Pose = { p: [number, number, number]; r: [number, number, number]; w: [number, number, number] };
/** hand position (camera space, m), hand rotation and wrist rotation (deg, XYZ) */
const HOLD: Pose = { p: [0.12, -0.3, -0.6], r: [-28, -8, 12], w: [18, -25, 0] };
const DRINK: Pose = { p: [0.06, -0.2, -0.52], r: [-14, -6, 22], w: [30, -15, 4] };
// itw-02 pickaxe swing: the wound-up top (hand up and back by the right ear, the head of the pick up behind) and the
// strike (hand down in front, the pick's head biting down at the centre of the frame)
const TOP: Pose = { p: [0.2, -0.06, -0.5], r: [14, -12, 20], w: [34, -25, 0] };
const STRIKE: Pose = { p: [0.05, -0.26, -0.62], r: [-80, -8, 32], w: [-5, -25, 0] };
// mc-chickenfall: the cocked fist cheated up (the fist end at about x 67 %, y 60 % of the frame), the two arms down
// (looking down mid-fall: the hands low left and low right, spread, the tops leaning out)
const FIST: Pose = { p: [0.075, -0.15, -0.55], r: [-14, -14, 16], w: [0, 0, 0] };
const DOWN_R: Pose = { p: [0.16, -0.2, -0.55], r: [-38, 12, -30], w: [0, 0, 0] };
const DOWN_L: Pose = { p: [-0.18, -0.2, -0.55], r: [-38, -12, 30], w: [0, 0, 0] };
// mc-tinted B1b present: the grip low of centre, far out (the block on the fist top at about x 52 %, y 47 %), the arm
// leaning in from the bottom right; `w` = the item's camera-space tilt (deg) the wrist is turned to (top a little shown)
const PRESENT: Pose = { p: [0.02, -0.17, -0.85], r: [-30, 0, 20], w: [10, 0, 0] };
/** present: the item moved off the grip (wrist space, m): up and toward the lens, so the fist holds it from behind */
const PRESENT_ITEM: [number, number, number] = [0, 0.07, 0.1];

type Rig = { root: THREE.Group; hand: THREE.Group; wrist: THREE.Group; arm?: THREE.Group; items: Map<THREE.Texture, THREE.Group>; model: MobModel; skin: THREE.Texture;
  /** the left arm (mc-chickenfall fpDown), when the model has one */
  lhand: THREE.Group | null };
const armMesh = (model: MobModel, skin: THREE.Texture, name: string) => {
  const part = model.parts.find((p) => p.name === name);
  if (!part) return null;
  const cubes: Cube[] = part.cubes;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y1 = -Infinity;
  for (const c of cubes) if (!c.g) { x0 = Math.min(x0, c.o[0]); x1 = Math.max(x1, c.o[0] + c.s[0]); z0 = Math.min(z0, c.o[2]); z1 = Math.max(z1, c.o[2] + c.s[2]); y1 = Math.max(y1, c.o[1] + c.s[1]); }
  const mesh = boxMesh(cubes, skin, model.tex[0], model.tex[1]);
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.position.set(-(x0 + x1) / 2, -(y1 - 2), -(z0 + z1) / 2);
  const arm = new THREE.Group(); arm.rotation.y = Math.PI; arm.scale.setScalar(UA); arm.add(mesh);
  const hand = new THREE.Group(); hand.add(arm);
  return hand;
};
const buildRig = (model: MobModel, skin: THREE.Texture): Rig => {
  const part = model.parts.find((p) => p.name === "right_arm")!;
  const cubes: Cube[] = part.cubes;
  // the arm's centre in x / z, its hand end (max y, y runs shoulder -> hand); the grip 2 px up from the end
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y1 = -Infinity;
  for (const c of cubes) if (!c.g) { x0 = Math.min(x0, c.o[0]); x1 = Math.max(x1, c.o[0] + c.s[0]); z0 = Math.min(z0, c.o[2]); z1 = Math.max(z1, c.o[2] + c.s[2]); y1 = Math.max(y1, c.o[1] + c.s[1]); }
  const mesh = boxMesh(cubes, skin, model.tex[0], model.tex[1]);
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.position.set(-(x0 + x1) / 2, -(y1 - 2), -(z0 + z1) / 2);
  // arm space -> hand space: the hand end up (+y), the outside of the right arm to the right
  const arm = new THREE.Group(); arm.rotation.y = Math.PI; arm.scale.setScalar(UA); arm.add(mesh);
  const hand = new THREE.Group(), wrist = new THREE.Group(), root = new THREE.Group();
  hand.add(arm); hand.add(wrist); root.add(hand);
  const lhand = armMesh(model, skin, "left_arm");
  if (lhand) { lhand.visible = false; root.add(lhand); }
  return { root, hand, wrist, arm, items: new Map(), model, skin, lhand };
};
const itemOf = (rig: Rig, tex: THREE.Texture, key?: string) => {
  let g = rig.items.get(tex);
  if (!g && key && isBlockItem(key)) g = blockOf(rig, tex, key);
  if (!g) {
    const it = spriteItem(tex);
    it.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
    it.scale.setScalar(UI); it.position.y = 9 * UI;
    g = new THREE.Group(); g.add(it); rig.wrist.add(g); rig.items.set(tex, g);
  }
  return g;
};
// mc-thunder R11: a block item in first person (block.json firstperson_righthand: turned 45 deg, scale 0.40 against
// the generated item's 0.68), undoing the wrist's item turn so the block shows two sides and its top as in the game
const BLOCK_FP: Record<string, { y: number; r: [number, number, number]; s: number }> = {
  "block/cobblestone": { y: 7, r: [12, 70, -4], s: 0.4 / 0.68 },
  "block/lightning_rod": { y: 8, r: [8, 70, -10], s: 0.75 },
  "block/tinted_glass": { y: 7, r: [12, 70, -4], s: 0.4 / 0.68 }, // mc-tinted B1
};
const blockOf = (rig: Rig, tex: THREE.Texture, key: string) => {
  const it = blockItem(key, tex)!, d = BLOCK_FP[key];
  it.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
  it.scale.setScalar(UI * d.s); it.position.y = d.y * UI; it.rotation.set(d.r[0] * D, d.r[1] * D, d.r[2] * D);
  const g = new THREE.Group(); g.add(it); rig.wrist.add(g); rig.items.set(tex, g);
  return g;
};
const mix3 = (a: number[], b: number[], k: number): [number, number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

const posRig = (rig: Rig, s: FpFrame) => {
  const k = s.drink, p = mix3(HOLD.p, DRINK.p, k), r = mix3(HOLD.r, DRINK.r, k), w = mix3(HOLD.w, DRINK.w, k);
  // applyEatTransform's bob, in game ticks, from a fifth of the way in; the gulp lifts and tips the bottle
  p[1] += Math.abs(Math.cos((s.ticks / 4) * Math.PI)) * 0.045 * k * sm(s.ticks / 6);
  p[1] += 0.04 * s.gulp * k; p[2] += 0.02 * s.gulp * k; w[0] += 18 * s.gulp * k; r[2] += 5 * s.gulp * k;
  // itw-02: the pickaxe swing (hold -> top by up, -> strike by hit), a jolt on contact
  const sw = s.swing;
  if (sw && (sw.up > 0 || sw.hit > 0)) {
    const mix = (a: number[], b: number[], k: number) => { for (let i = 0; i < 3; i++) a[i] += (b[i] - a[i]) * k; };
    mix(p, TOP.p, sw.up); mix(r, TOP.r, sw.up); mix(w, TOP.w, sw.up);
    mix(p, STRIKE.p, sw.hit); mix(r, STRIKE.r, sw.hit); mix(w, STRIKE.w, sw.hit);
    p[1] += 0.012 * sw.shake * Math.sin(s.f * 2.7); r[0] += 6 * sw.shake;
  }
  // mc-chickenfall: the cocked fist (slid up from below), both arms down (fluttering), the empty-hand attack swing
  const mixP = (a: number[], b: number[], k: number) => { for (let i = 0; i < 3; i++) a[i] += (b[i] - a[i]) * k; };
  const fk = s.fist ?? 0, bk = s.both ?? 0;
  if (fk > 0) {
    mixP(p, FIST.p, fk); mixP(r, FIST.r, fk); mixP(w, FIST.w, fk);
    // a tense little tremble while cocked
    p[0] += 0.0025 * Math.sin(s.f * 0.9) * fk; r[2] += 1.2 * Math.sin(s.f * 0.7) * fk;
  }
  if (bk > 0) {
    mixP(p, DOWN_R.p, bk); mixP(r, DOWN_R.r, bk);
    p[1] += 0.008 * Math.sin(s.f * 1.1) * bk; r[0] += 4 * Math.sin(s.f * 0.9) * bk; r[2] += 3 * Math.sin(s.f * 1.3) * bk;
  }
  const sl = s.slide ?? 1;
  p[1] -= 0.5 * (1 - sl); r[0] += 20 * (1 - sl);
  const sp = s.attack ?? -1;
  if (sp >= 0) {
    // ItemInHandRenderer.renderPlayerArm's swing, scaled to this rig (the game's arm units * ~0.45)
    const f1 = Math.sqrt(sp), f5 = Math.sin(sp * sp * Math.PI), f6 = Math.sin(f1 * Math.PI);
    p[0] += -0.3 * Math.sin(f1 * Math.PI) * 0.45; p[1] += 0.4 * Math.sin(f1 * 2 * Math.PI) * 0.45; p[2] += -0.4 * Math.sin(sp * Math.PI) * 0.45;
    r[1] += 70 * f6 * 0.5; r[2] += -20 * f5;
  }
  if (rig.lhand) {
    rig.lhand.visible = bk > 0.001;
    if (bk > 0.001) {
      const lp = DOWN_L.p.slice(), lr = DOWN_L.r.slice();
      lp[1] += 0.008 * Math.sin(s.f * 1.05 + 2) - 0.5 * (1 - bk); lr[0] += 4 * Math.sin(s.f * 0.95 + 1) + 25 * (1 - bk); lr[2] += 3 * Math.sin(s.f * 1.2 + 2);
      rig.lhand.position.set(lp[0], lp[1] + 0.006 * Math.sin(s.f * 0.11) - 0.6 * s.out, lp[2]);
      rig.lhand.rotation.set(lr[0] * D, lr[1] * D, lr[2] * D);
    }
  }
  // mc-tinted B1b present: dip, raise (overshoot), a slow idle bob and sway while held
  const pr = s.present, pk = pr ? Math.max(0, pr.k) : 0, pc = Math.min(1, pk);
  if (pr && (pk > 0 || pr.dip > 0)) {
    mixP(p, PRESENT.p, pk); mixP(r, PRESENT.r, pc);
    p[1] -= 0.035 * pr.dip; r[0] -= 8 * pr.dip;
    p[1] += 0.007 * Math.sin(s.f * 0.17) * pc; p[0] += 0.003 * Math.sin(s.f * 0.11 + 1) * pc;
    r[2] += 1.5 * Math.sin(s.f * 0.13) * pc; r[0] += 1.2 * Math.sin(s.f * 0.15 + 2) * pc;
  }
  // breathing, and the lowering out of frame
  p[1] += 0.006 * Math.sin(s.f * 0.11) - 0.6 * s.out; r[0] -= 30 * s.out;
  rig.hand.position.set(p[0], p[1], p[2]);
  rig.hand.rotation.set(r[0] * D, r[1] * D, r[2] * D);
  rig.wrist.rotation.set(w[0] * D, w[1] * D, w[2] * D);
  if (pc > 0.001) {
    // the wrist turned so the item stands upright in camera space (PRESENT.w tilt), the arm stretched to leave the frame
    const want = new THREE.Quaternion().setFromEuler(new THREE.Euler(PRESENT.w[0] * D, PRESENT.w[1] * D, PRESENT.w[2] * D));
    want.premultiply(rig.hand.quaternion.clone().invert());
    rig.wrist.quaternion.slerp(want, pc);
  }
  // (stretched from the hand end, 2 px above the grip, so the fist does not grow into the item)
  if (rig.arm) { const ks = 1 + 0.8 * pc; rig.arm.scale.set(UA, UA * ks, UA); rig.arm.position.y = 2 * UA * (1 - ks); }
  // the arm lags camera turns (ItemInHandRenderer's xBob / yBob), clamped
  const c = (v: number) => Math.max(-0.12, Math.min(0.12, v));
  rig.root.rotation.set(-c(s.sway[1] * 2.5), -c(s.sway[0] * 2.5), 0);
  for (const [t, g] of rig.items) { g.visible = t === s.item && s.itemK > 0.001; g.scale.setScalar(Math.max(0.001, s.itemK)); g.rotation.y = pr ? pr.yaw : 0; g.position.set(PRESENT_ITEM[0] * pc, PRESENT_ITEM[1] * pc, PRESENT_ITEM[2] * pc); }
};

// ------------------------------------------------------------------------------------------------ the pass
const frag = /* glsl */ `
uniform sampler2D fpTex; uniform float fpOn;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec4 o = fpOn > 0.5 ? texture2D(fpTex, uv) : vec4(0.0);
  outputColor = vec4(inputColor.rgb * (1.0 - o.a) + o.rgb, inputColor.a);
}`;
const NPOINT = 6;

export class FirstPersonEffect extends Effect {
  state: FpFrame = FP_OFF;
  main: THREE.Scene | null = null;
  mainCam: THREE.Camera | null = null;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(70, 9 / 16, 0.01, 5);
  private rt = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
  private rig: Rig | null = null;
  private amb = new THREE.AmbientLight(0xffffff, 0);
  private hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 0);
  private suns = [new THREE.DirectionalLight(0xffffff, 0), new THREE.DirectionalLight(0xffffff, 0)];
  private points = Array.from({ length: NPOINT }, () => new THREE.PointLight(0xffffff, 0));
  private face = new THREE.PointLight(0xa54cff, 0, 3, 1.6);
  constructor() {
    super("FirstPersonEffect", frag, { blendFunction: BlendFunction.SRC, uniforms: new Map<string, THREE.Uniform>([["fpTex", new THREE.Uniform(null)], ["fpOn", new THREE.Uniform(0)]]) });
    this.scene.add(this.amb, this.hemi, ...this.suns, ...this.points, this.face);
    for (const s of this.suns) this.scene.add(s.target);
    this.face.position.set(0, 0.1, 0);
  }
  setSize(w: number, h: number) { this.rt.setSize(w, h); this.cam.aspect = w / Math.max(h, 1); this.cam.updateProjectionMatrix(); }
  private syncLights(s: FpFrame) {
    const cam = this.mainCam!, inv = cam.matrixWorldInverse, q = new THREE.Quaternion();
    cam.getWorldQuaternion(q); q.invert();
    const camPos = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    const amb = new THREE.Color(0, 0, 0);
    let hemi: THREE.HemisphereLight | null = null;
    const suns: THREE.DirectionalLight[] = [], pts: { l: THREE.PointLight; w: number; p: THREE.Vector3 }[] = [];
    const v = new THREE.Vector3(), u = new THREE.Vector3();
    this.main!.traverseVisible((o) => {
      const l = o as THREE.Light;
      if (!l.isLight || l.intensity <= 0) return;
      if ((l as THREE.AmbientLight).isAmbientLight) amb.add(l.color.clone().multiplyScalar(l.intensity));
      else if ((l as THREE.HemisphereLight).isHemisphereLight) { if (!hemi || l.intensity > hemi.intensity) hemi = l as THREE.HemisphereLight; }
      else if ((l as THREE.DirectionalLight).isDirectionalLight) suns.push(l as THREE.DirectionalLight);
      else if ((l as THREE.PointLight).isPointLight) {
        const pl = l as THREE.PointLight; pl.getWorldPosition(v);
        const d = v.distanceTo(camPos);
        // the pov actor's own lights sit at its face: replaced by `face` below
        if (d < 0.9 || (pl.distance > 0 && d > pl.distance + 0.6)) return;
        pts.push({ l: pl, w: pl.intensity / Math.max(0.25, d * d), p: v.clone().applyMatrix4(inv) });
      }
    });
    this.amb.color.copy(amb); this.amb.intensity = 1;
    const h = hemi as THREE.HemisphereLight | null;
    if (h) {
      this.hemi.color.copy(h.color); this.hemi.groundColor.copy(h.groundColor); this.hemi.intensity = h.intensity;
      h.getWorldPosition(v); this.hemi.position.copy(v.lengthSq() > 0 ? v.normalize() : v.set(0, 1, 0)).applyQuaternion(q);
    } else this.hemi.intensity = 0;
    suns.sort((a, b) => b.intensity - a.intensity);
    this.suns.forEach((d, i) => {
      const src = suns[i];
      if (!src) { d.intensity = 0; return; }
      src.getWorldPosition(v); src.target.getWorldPosition(u);
      d.color.copy(src.color); d.intensity = src.intensity;
      d.position.copy(v.sub(u).normalize().applyQuaternion(q)); d.target.position.set(0, 0, 0);
    });
    pts.sort((a, b) => b.w - a.w);
    this.points.forEach((p, i) => {
      const src = pts[i];
      if (!src) { p.intensity = 0; return; }
      p.color.copy(src.l.color); p.intensity = src.l.intensity; p.distance = src.l.distance; p.decay = src.l.decay; p.position.copy(src.p);
    });
    this.face.color.set(s.light?.color ?? "#a54cff"); this.face.intensity = 1.0 * (s.light?.k ?? 0);
  }
  update(renderer: THREE.WebGLRenderer) {
    const s = this.state, on = this.uniforms.get("fpOn")!;
    on.value = 0;
    if (!s.on || !s.model || !s.skin || !this.main || !this.mainCam) return;
    if (!this.rig || this.rig.model !== s.model || this.rig.skin !== s.skin) {
      if (this.rig) this.scene.remove(this.rig.root);
      this.rig = buildRig(s.model, s.skin); this.scene.add(this.rig.root);
    }
    if (s.item) itemOf(this.rig, s.item, s.itemKey);
    posRig(this.rig, s);
    this.syncLights(s);
    const prev = renderer.getRenderTarget(), auto = renderer.autoClear, cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
    const sh = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rt); renderer.setClearColor(0x000000, 0); renderer.clear(true, true, false);
    renderer.autoClear = false;
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(prev); renderer.setClearColor(cc, ca); renderer.autoClear = auto; renderer.shadowMap.autoUpdate = sh;
    this.uniforms.get("fpTex")!.value = this.rt.texture;
    on.value = 1;
  }
  dispose() { this.rt.dispose(); super.dispose(); }
}
