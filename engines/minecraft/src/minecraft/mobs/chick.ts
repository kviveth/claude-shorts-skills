// mc-chickenfall Wave A (mobs): the fall rig, the head snaps, the chicken acting, the far read and the ghost look, as
// pure functions of the frame (keys at 30 fps; fractional frames at 60). Mob.tsx asks `chickState` what to draw:
//   rise / windmill / fall / tuck  the player's body off its path (RootPose): launched upright with a slow spin, the apex
//            windmill, the tip-over into the belly-down skydive (limbs flutter, never frozen), the steering tuck (a head-
//            down dive turned toward a target); acts.ts poses the limbs, this file the body (pitch, bank, yaw, hip)
//   lean     the whole falling body banks toward a target (no drift: the path keys own the position)
//   snap     the head snaps to a target in ~4 f with an overshoot and holds there (any mob; a chicken too)
//   flap / wings / peck / peckLunge   chickens: the vanilla air flap (wing zRot = (sin(flap) + 1) * flapSpeed, flap
//            += 1.8 per tick), wings spread up and shivering, one deliberate peck, the hit-back lunge at a target
//   far      a small far mob that still reads on a phone: a minimum height on screen (cheat scale about its centre),
//            optionally pinned to a screen point at a distance in front of the lens; its name tag at a constant pixel size
//   ghost    the imagined look on any actor: pale, see-through, only the front faces (ghost.ts's two-pass trick)
// Formats: projects/mc-chickenfall/FX.md "## Wave A: mobs".
import * as THREE from "three";
import type { Act } from "./acts";
import type { RootPose } from "./raid";
import { greyTex } from "../ghost";

const sm = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
/** 0 -> 1 with an overshoot past 1, then settle */
const over = (x: number, s = 1.6) => { const t = Math.max(0, Math.min(1, x)) - 1; return 1 + t * t * ((s + 1) * t + s); };
const bump = (x: number) => (x <= 0 || x >= 1 ? 0 : Math.sin(x * Math.PI));
const c01 = (x: number) => Math.max(0, Math.min(1, x));
/** a span that STARTS at t = 0: eased in over ein, full until len, eased out over eout (len / eout from the start) */
export const span = (t: number, ein: number, len: number, eout: number, o = 0) => {
  if (t < 0) return 0;
  const up = ein > 0 ? (o ? over(t / ein, o) : sm(t / ein)) : 1;
  if (t <= len) return up;
  return eout > 0 ? up * (1 - sm((t - len) / eout)) : 0;
};
/** the integral of a span's out-ease (smoothstep) from len: how far a rate keeps going while it eases out */
const outInt = (x: number) => { const u = c01(x); return u - u * u * u + (u * u * u * u) / 2; };
const FOREVER = 1e9;
const Y = new THREE.Vector3(0, 1, 0);

/** the fall rig weights this frame (shared with acts.ts, which poses the limbs by them) */
export type FallW = { rise: number; wind: number; fall: number; tip: number; tuck: number; on: boolean };
export const FALL_KINDS = ["rise", "windmill", "fall", "tuck"];
export const fallWeights = (A: Act[] | undefined, frame: number): FallW => {
  const w: FallW = { rise: 0, wind: 0, fall: 0, tip: 0, tuck: 0, on: false };
  for (const a of A ?? []) {
    const t = frame - a.f;
    if (t < 0) continue;
    if (a.kind === "rise") w.rise = Math.max(w.rise, span(t, a.ein ?? 0, a.len ?? FOREVER, a.eout ?? 8));
    else if (a.kind === "windmill") w.wind = Math.max(w.wind, span(t, a.ein ?? 6, a.len ?? 30, a.eout ?? 8));
    else if (a.kind === "tuck") w.tuck = Math.max(w.tuck, span(t, a.ein ?? 8, a.len ?? FOREVER, a.eout ?? 10));
    else if (a.kind === "fall") {
      const ein = a.ein ?? 14, len = a.len ?? FOREVER, eout = a.eout ?? 10;
      w.fall = Math.max(w.fall, span(t, ein, len, eout));
      w.tip = Math.max(w.tip, span(t, ein, len, eout, 1.15));
    }
  }
  w.on = w.rise > 0 || w.wind > 0 || w.fall > 0 || w.tuck > 0;
  return w;
};

export type ChickRoot = RootPose & { bank: number };
/** the falling body this frame: hip at the path's feet + 0.75 (upright), pitch 0 -> pi/2 belly-down (tip-over with a
 *  small overshoot), tuck dives the head lower and turns it to its target, lean banks it, a slow wobble never stops */
const fallRoot = (A: Act[], frame: number, at: [number, number, number], yawRad: number, s: number, seed: number, W: FallW): ChickRoot => {
  const hip = new THREE.Vector3(at[0], at[1] + 0.75 * s, at[2]);
  let pitch = (Math.PI / 2) * W.tip, bank = 0, yaw = yawRad;
  // the launch spin (turns per second), kept where it ends
  for (const a of A) {
    if (a.kind !== "rise" || !(a.spin ?? 0.5)) continue;
    const t = frame - a.f, len = a.len ?? FOREVER, eout = a.eout ?? 8;
    if (t < 0) continue;
    const u = Math.min(t, len) + (t > len ? eout * outInt((t - len) / eout) : 0);
    yaw += ((a.spin ?? 0.5) * 2 * Math.PI * u) / 30;
  }
  const local = (p: THREE.Vector3) => p.clone().sub(hip).applyAxisAngle(Y, -yaw);
  // tuck: a steeper, head-down dive, the head turned toward the target
  for (const a of A) {
    if (a.kind !== "tuck") continue;
    const w = span(frame - a.f, a.ein ?? 8, a.len ?? FOREVER, a.eout ?? 10) * (a.amt ?? 1);
    if (w <= 0) continue;
    pitch += 0.55 * w;
    if (a.target) {
      const d = local(new THREE.Vector3(...a.target)), h = Math.hypot(d.x, d.z);
      if (h > 0.5) yaw += Math.atan2(d.x, d.z) * Math.min(1, w) * c01(h / 4);
    }
  }
  // lean: the belly turns toward the target (bank about the body's long axis), a little dip if it is ahead
  for (const a of A) {
    if (a.kind !== "lean" || !a.target) continue;
    const w = span(frame - a.f, a.ein ?? 8, a.len ?? FOREVER, a.eout ?? 10, 1.3) * (a.amt ?? 0.4);
    if (w === 0) continue;
    const d = local(new THREE.Vector3(...a.target)), h = Math.hypot(d.x, d.z) || 1;
    bank += (d.x / h) * w; pitch += (d.z / h) * 0.5 * w; yaw += (d.x / h) * 0.25 * w;
  }
  // never frozen: the air buffets the body (falling), a slow tumble wobble (rising)
  const t = frame;
  pitch += (0.035 * Math.sin(t * 0.21 + seed) + 0.015 * Math.sin(t * 0.53 + seed * 2)) * W.fall + 0.05 * Math.sin(t * 0.17 + seed) * W.rise;
  bank += (0.05 * Math.sin(t * 0.17 + seed * 2) + 0.02 * Math.sin(t * 0.61 + seed)) * W.fall + 0.06 * Math.sin(t * 0.13 + seed * 3) * W.rise;
  hip.y += 0.02 * Math.sin(t * 0.29 + seed) * W.fall * s;
  return { hip: hip.toArray() as [number, number, number], pitch, yaw, legRel: 0, squash: 0, floor: at[1], lie: 0, own: true, bank };
};

/** the head snap: the look target this frame. The head reaches each snap's target ein (4) frames after its f with an
 *  overshoot and holds (a tiny drift keeps it alive) until the next snap; `len` + `eout` release it to the free look */
const snapLook = (A: Act[], frame: number, eye: THREE.Vector3, seed: number): { at: [number, number, number]; w: number } | null => {
  const S = A.filter((a) => a.kind === "snap" && a.target).sort((a, b) => a.f - b.f);
  let i = -1;
  for (let j = 0; j < S.length; j++) if (S[j].f <= frame) i = j;
  if (i < 0) return null;
  const cur = S[i], prev = i > 0 ? S[i - 1] : null, t = frame - cur.f;
  const ang = (p: [number, number, number]) => { const d = new THREE.Vector3(...p).sub(eye); return [Math.atan2(d.x, d.z), Math.atan2(d.y, Math.hypot(d.x, d.z))]; };
  const k = over(t / (cur.ein ?? 4), 2.0);
  const b = ang(cur.target!);
  let yaw = b[0], pitch = b[1], w = 1;
  if (prev) {
    const a = ang(prev.target!), dy = Math.atan2(Math.sin(b[0] - a[0]), Math.cos(b[0] - a[0]));
    yaw = a[0] + dy * k; pitch = a[1] + (b[1] - a[1]) * k;
  } else w = Math.min(1.15, k);
  if (cur.len !== undefined && t > cur.len) w *= 1 - sm((t - cur.len) / (cur.eout ?? 8));
  if (w <= 0) return null;
  yaw += 0.02 * Math.sin(frame * 0.13 + seed) * sm(t / 6); pitch += 0.015 * Math.sin(frame * 0.17 + seed * 2) * sm(t / 6);
  const d = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(30);
  return { at: eye.clone().add(d).toArray() as [number, number, number], w: Math.min(1, w) };
};

export type FarSpec = { w: number; minPx: number; tagPx: number; screen: [number, number] | null; dist: number };
export type GhostSpec = { w: number; amt: number; sat: number };
export type ChickState = {
  root: ChickRoot | null;
  look: { at: [number, number, number]; w: number } | null;
  /** chickens: added wing zRot (rad, both wings out), head pitch (+ = down), the idle peck kept 0..1 */
  wing: number; headX: number; idleK: number;
  /** whole-body offsets: forward step (blocks), yaw (rad), and a forward tilt about the front feet (rad) */
  fwd: number; yaw: number; tilt: number;
  far: FarSpec | null; ghost: GhostSpec | null;
};
const NONE: ChickState = { root: null, look: null, wing: 0, headX: 0, idleK: 1, fwd: 0, yaw: 0, tilt: 0, far: null, ghost: null };
const KINDS = new Set(["rise", "windmill", "fall", "tuck", "lean", "snap", "flap", "wings", "peck", "peckLunge", "far", "ghost"]);

/** the chickenfall state for this frame (NONE when no act needs it). `eyeH` = eye height above the feet (blocks, adult) */
export const chickState = (acts: Act[] | undefined, frame: number, at: [number, number, number], yawRad: number, s: number, seed: number,
  humanoid: boolean, eyeH: number): ChickState => {
  if (!acts?.some((a) => KINDS.has(a.kind))) return NONE;
  const st: ChickState = { ...NONE };
  const W = fallWeights(acts, frame);
  if (W.on && humanoid) st.root = fallRoot(acts, frame, at, yawRad, s, seed, W);
  // a non-humanoid launched (rise): the spin only, on its yaw
  if (W.rise > 0 && !humanoid) for (const a of acts) {
    if (a.kind !== "rise") continue;
    const t = frame - a.f, len = a.len ?? FOREVER, eout = a.eout ?? 8;
    if (t >= 0) st.yaw += ((a.spin ?? 0.5) * 2 * Math.PI * (Math.min(t, len) + (t > len ? eout * outInt((t - len) / eout) : 0))) / 30;
  }
  const eye = st.root
    ? new THREE.Vector3(...st.root.hip).add(new THREE.Vector3(0, 0.9 * s, 0))
    : new THREE.Vector3(at[0], at[1] + eyeH * s, at[2]);
  st.look = snapLook(acts, frame, eye, seed);
  let still = st.look ? st.look.w : 0;
  for (const a of acts) {
    const t = frame - a.f, k = a.amt ?? 1;
    switch (a.kind) {
      case "flap": {
        // ChickenRenderer.getBob: (sin(flap) + 1) * flapSpeed; in the air flapping = 0.9, flap += 1.8 per tick
        const w = span(t, a.ein ?? 4, a.len ?? FOREVER, a.eout ?? 6) * k;
        if (w > 0) st.wing = Math.max(st.wing, (Math.sin(t * 1.8 * (20 / 30) + seed) + 1) * w);
        break;
      }
      case "wings": {
        // startled: wings flung up and held, shivering
        const w = span(t, a.ein ?? 3, a.len ?? 20, a.eout ?? 8, 1.6) * k;
        if (w > 0) { st.wing = Math.max(st.wing, w * (1.15 + 0.08 * Math.sin(frame * 2.1 + seed))); still = Math.max(still, Math.min(1, w)); }
        break;
      }
      case "peck": {
        // one deliberate peck per n: down in 3 f, a tap, up by 8 f; the body tips in with it
        const n = a.n ?? 1, P = a.every ?? 12;
        for (let i = 0; i < n; i++) {
          const u = t - i * P;
          if (u < -3 || u > 8) continue;
          const d = u < 0 ? sm((u + 3) / 3) : 1 - sm(u / 8);
          st.headX += 1.0 * d * k; st.tilt += 0.12 * d * k; still = Math.max(still, d);
        }
        break;
      }
      case "peckLunge": {
        // the hit back: crouch back (-6..-2), lunge at the target (contact on f), the head jabs, wings out, back over 10 f
        if (t < -8 || t > 14) break;
        let L = 0.3 * k;
        if (a.target) {
          const fw = new THREE.Vector3(Math.sin(yawRad), 0, Math.cos(yawRad));
          L = Math.max(0.05, Math.min(0.45, new THREE.Vector3(...a.target).sub(new THREE.Vector3(...at)).dot(fw) - 0.35 * s));
        }
        const back = t < -2 ? bump((t + 8) / 8) : 0, go = t < -2 ? 0 : t <= 0 ? sm((t + 2) / 2) : 1 - sm(t / 12);
        st.fwd += -0.06 * back * s + L * go; st.tilt += -0.12 * back + 0.35 * go;
        st.headX += 0.9 * go * (t <= 3 ? 1 : 1 - sm((t - 3) / 6)) - 0.3 * back;
        st.wing = Math.max(st.wing, 0.9 * Math.max(back, go));
        still = Math.max(still, Math.max(back, go));
        break;
      }
      case "far": {
        const w = span(t, a.ein ?? 0, a.len ?? FOREVER, a.eout ?? 0);
        if (w > 0) st.far = { w, minPx: a.minPx ?? 0, tagPx: a.tagPx ?? 0, screen: a.screen ?? null, dist: a.dist ?? 10 };
        break;
      }
      case "ghost": {
        const w = span(t, a.ein ?? 0, a.len ?? FOREVER, a.eout ?? 8);
        if (w > 0) st.ghost = { w, amt: a.amt ?? 0.55, sat: a.sat ?? 0.3 };
        break;
      }
      default: break;
    }
  }
  st.idleK = 1 - c01(still);
  return st;
};

// ------------------------------------------------------------------ the ghost look on a posed mob
type GhostMats = { list: { src: THREE.Mesh; pre: THREE.Mesh; col: THREE.Mesh; mat: THREE.MeshLambertMaterial }[]; sat: number };
const proxyOf = (src: THREE.Mesh, mat: THREE.Material, order: number) => {
  let p: THREE.Mesh;
  if ((src as THREE.SkinnedMesh).isSkinnedMesh) { const sp = new THREE.SkinnedMesh(src.geometry, mat); sp.bind((src as THREE.SkinnedMesh).skeleton, new THREE.Matrix4()); p = sp; }
  else p = new THREE.Mesh(src.geometry, mat);
  p.position.copy(src.position); p.quaternion.copy(src.quaternion); p.scale.copy(src.scale);
  p.renderOrder = order; p.frustumCulled = false; p.castShadow = false; p.receiveShadow = false;
  p.userData.glowProxy = true; p.userData.ghostProxy = true;
  return p;
};
/** the ghost look this frame (w 0..1 blends the solid body out and the ghost in; amt = the ghost's opacity): the skin
 *  meshes get two proxies each (a depth-only pass, then a pale lit colour pass with LessEqual, so only the front faces
 *  show, never the back faces or the inner seams); the solid meshes hide once the ghost is fully in */
export const ghostLook = (root: THREE.Object3D, g: GhostSpec | null) => {
  let st = root.userData.ghost as GhostMats | undefined;
  if (!g || g.w <= 0.001) {
    if (st) for (const e of st.list) { e.pre.visible = false; e.col.visible = false; e.src.visible = true; }
    return;
  }
  if (!st || st.sat !== g.sat) {
    if (st) for (const e of st.list) { e.pre.removeFromParent(); e.col.removeFromParent(); e.src.visible = true; }
    st = { list: [], sat: g.sat };
    const fresh: THREE.Mesh[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh, mat = m.material as THREE.MeshLambertMaterial | undefined;
      if (m.isMesh && !m.userData.glowProxy && mat && !Array.isArray(mat) && mat.userData.slot !== undefined && mat.map) fresh.push(m);
    });
    for (const src of fresh) {
      const sm0 = src.material as THREE.MeshLambertMaterial, map = greyTex(sm0.map!, g.sat, 0.22);
      const d = new THREE.MeshBasicMaterial({ map, colorWrite: false, depthWrite: true, transparent: true, alphaTest: 0.5, side: THREE.FrontSide });
      const c = new THREE.MeshLambertMaterial({ map, color: new THREE.Color("#eef3ff"), emissive: new THREE.Color("#aebfe0"), emissiveMap: map, emissiveIntensity: 0.45,
        transparent: true, opacity: 1, depthWrite: false, depthFunc: THREE.LessEqualDepth, alphaTest: 0.5, side: THREE.FrontSide });
      d.userData.item = true; c.userData.item = true;
      const pre = proxyOf(src, d, 40), col = proxyOf(src, c, 41);
      src.parent!.add(pre); src.parent!.add(col);
      st.list.push({ src, pre, col, mat: c });
    }
    root.userData.ghost = st;
  }
  const full = g.w >= 0.999;
  for (const e of st.list) {
    e.pre.visible = true; e.col.visible = true; e.src.visible = !full;
    e.mat.opacity = Math.max(0, Math.min(1, g.amt * g.w));
  }
};
