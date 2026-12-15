// itw-04 Wave A fx-actors (projects/itw-04/FX.md): R2 snowfall + powder sparkle, R3 egg props (item sprites, thrown
// with spin; plop / hatch / sink) and the instanced egg volley, R4 the pour-back slump, R5 the giant sniffer egg, R6 the
// boots as a 3D prop. Every value is a pure function of the shot frame. Mounted by McShort when a shot has the fields.
import React, { useMemo } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { useMcFrame } from "./mcTime";
import { pathAt, type PathKey, type ShotDirection } from "./direction";
import type { FxTex } from "./fxTextures";
import { rnd } from "./fxCommon";
import { Motes, type Mote } from "./Build";
import { bootPropMeshes } from "./mobs/armor";
import type { EggColor, EggSpec, VolleySpec, SnowfallSpec, SlumpSpec, SnifferEggSpec, BootPropSpec, BlockPropSpec } from "./types";

type V3 = [number, number, number];
const c01 = (x: number) => Math.max(0, Math.min(1, x));
const sm = (x: number) => { const t = c01(x); return t * t * (3 - 2 * t); };
const keyAt = (keys: [number, number][] | undefined, f: number, def: number) => {
  if (!keys?.length) return def;
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (f <= keys[i][0]) { const [f0, v0] = keys[i - 1], [f1, v1] = keys[i]; return v0 + (v1 - v0) * sm((f - f0) / Math.max(1, f1 - f0)); }
  return keys[keys.length - 1][1];
};
const stepAt = (keys: [number, number][] | undefined, f: number, def: number) => { let v = def; for (const [kf, kv] of keys ?? []) if (f >= kf) v = kv; return v; };

export const EGG_TEX: Record<EggColor, string> = { white: "item/egg", brown: "item/brown_egg", blue: "item/blue_egg" };
/** shell / mote tints per colour (never red) */
const SHELL: Record<EggColor, string> = { white: "#f4efe4", brown: "#c49a6c", blue: "#9cc9df" };
const SNOW = ["#ffffff", "#eef4fb", "#dfe9f5"];

/** family recolour of the vanilla egg sprites: the brown egg reads red-orange and the blue one teal in vanilla; the
 *  family rule needs brown and blue (no red), so their hue is set (lightness kept, saturation scaled) */
const RECOLOUR: Partial<Record<EggColor, [number, number]>> = { brown: [28, 0.62], blue: [205, 1.0] };
const eggTexCache = new Map<string, THREE.Texture>();
const eggTex = (c: EggColor, fx: FxTex): THREE.Texture | null => {
  const src = fx.tex[EGG_TEX[c]], rc = RECOLOUR[c];
  if (!src || !rc) return src ?? null;
  const key = `${c}|${src.uuid}`;
  let t = eggTexCache.get(key);
  if (t) return t;
  const img = src.image as HTMLImageElement | HTMLCanvasElement;
  const cv = document.createElement("canvas"); cv.width = img.width; cv.height = img.height;
  const g = cv.getContext("2d")!; g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, cv.width, cv.height), col = new THREE.Color(), hsl = { h: 0, s: 0, l: 0 };
  for (let i = 0; i < d.data.length; i += 4) {
    if (d.data[i + 3] < 10) continue;
    col.setRGB(d.data[i] / 255, d.data[i + 1] / 255, d.data[i + 2] / 255).getHSL(hsl);
    col.setHSL(rc[0] / 360, Math.min(1, hsl.s * rc[1]), hsl.l);
    d.data[i] = col.r * 255; d.data[i + 1] = col.g * 255; d.data[i + 2] = col.b * 255;
  }
  g.putImageData(d, 0, 0);
  t = new THREE.CanvasTexture(cv);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace;
  eggTexCache.set(key, t);
  return t;
};

// ------------------------------------------------------------------ egg sprites (instanced, yaw billboards)
type EggDraw = { color: EggColor; p: V3; size: number; roll: number };
const EGG_CAP = 600;
const EggSprites: React.FC<{ eggs: EggDraw[]; fx: FxTex }> = ({ eggs, fx }) => {
  const { camera } = useThree();
  const meshes = useMemo(() => (["white", "brown", "blue"] as EggColor[]).map((c) => {
    const map = eggTex(c, fx);
    const mat = new THREE.MeshLambertMaterial({ map, color: map ? "#ffffff" : SHELL[c], alphaTest: 0.5, side: THREE.DoubleSide });
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, EGG_CAP);
    m.frustumCulled = false; m.castShadow = true;
    return { c, m };
  }), [fx]);
  const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), qr = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0);
  for (const { c, m } of meshes) {
    let n = 0;
    for (const e of eggs) {
      if (e.color !== c || n >= EGG_CAP) continue;
      // the sprite's egg spans ~12 of 16 px: the quad is size / 0.75; its centre sits half an egg above the bottom
      const s = e.size / 0.75, yaw = Math.atan2(camera.position.x - e.p[0], camera.position.z - e.p[2]);
      q.setFromAxisAngle(Y, yaw).multiply(qr.setFromAxisAngle(Z, e.roll));
      const ctr = new THREE.Vector3(0, e.size / 2 + 0.02 * s, 0);
      mx.compose(new THREE.Vector3(e.p[0], e.p[1], e.p[2]).add(ctr), q, new THREE.Vector3(s, s, s));
      m.setMatrixAt(n++, mx);
    }
    m.count = n; m.instanceMatrix.needsUpdate = true;
  }
  return <>{meshes.map(({ c, m }) => <primitive key={c} object={m} />)}</>;
};

/** puffs: white snow motes rising and spreading from p over ~14 f (t = frames since the puff) */
const puff = (out: Mote[], p: V3, t: number, seed: number, n = 8, r = 0.25, cols = SNOW) => {
  if (t < 0 || t > 16) return;
  for (let j = 0; j < n; j++) {
    const u = c01(t / (12 + 4 * rnd(seed, j))), a = rnd(seed, j + 10) * Math.PI * 2, sp = r * (0.6 + 0.6 * rnd(seed, j + 20));
    const e = 1 - Math.pow(1 - u, 2);
    if (u >= 1) continue;
    out.push({ p: [p[0] + Math.cos(a) * sp * e, p[1] + 0.03 + 0.22 * e * (0.5 + rnd(seed, j + 30)), p[2] + Math.sin(a) * sp * e], s: (0.07 + 0.05 * rnd(seed, j + 40)) * (1 - 0.6 * u), c: cols[j % cols.length] });
  }
};
/** two shell halves thrown apart (cubes), landing on y floor */
const shells = (out: Mote[], p: V3, t: number, seed: number, col: string, size: number, floor: number) => {
  if (t < 0 || t > 40) return;
  for (let j = 0; j < 2; j++) {
    const a = rnd(seed, j + 50) * Math.PI * 2 + j * Math.PI, v = 0.035 + 0.02 * rnd(seed, j + 60), tt = Math.min(t, 10);
    const y = Math.max(floor + size * 0.18, p[1] + size * 0.5 + 0.06 * tt - 0.0075 * tt * tt);
    out.push({ p: [p[0] + Math.cos(a) * v * tt, y, p[2] + Math.sin(a) * v * tt], s: size * 0.42, c: col, r: t < 10 ? t * 0.5 + j : 5 + j });
  }
};

/** one egg's draw + its motes this frame */
const eggFrame = (e: EggSpec, f: number, i: number, draws: EggDraw[], motes: Mote[], dents: { p: V3; r: number }[]) => {
  if ((e.f0 !== undefined && f < e.f0) || (e.f1 !== undefined && f > e.f1)) return;
  const size = e.size ?? 0.3, keys = e.path as PathKey[] | undefined;
  const pa = keys?.length ? pathAt(keys, f) : null;
  const p: V3 = pa ? [pa.at[0], pa.at[1], pa.at[2]] : e.at ? [...e.at] as V3 : [0, -100, 0];
  const floor = e.floor ?? (keys?.length ? keys[keys.length - 1].at[1] : p[1]) - 0.01;
  let roll = 0;
  if (keys && keys.length > 1) {
    const k0 = keys[0].f, k1 = keys[keys.length - 1].f, dur = Math.max(1, k1 - k0), turns = Math.max(0, Math.round(((e.spin ?? 2) * dur) / 30));
    roll = 2 * Math.PI * turns * c01((f - k0) / dur);
  }
  const E = e.end, seed = 11 + i * 17 + (E?.f ?? 0);
  if (E) {
    const t = f - E.f;
    if (E.kind === "plop") {
      if (t >= 0) { puff(motes, [p[0], floor, p[2]], t, seed, 9, 0.28); shells(motes, p, t, seed, SHELL[e.color], size, floor); return; }
    } else if (E.kind === "hatch") {
      if (t >= -10 && t < 0) roll += 0.28 * Math.sin((t + 10) * 1.9) * sm((t + 10) / 4);
      if (t >= 0) { puff(motes, [p[0], floor + size * 0.5, p[2]], t, seed, 12, 0.35, ["#ffffff", "#f1f1f1", "#dcdcdc"]); shells(motes, p, t, seed, SHELL[e.color], size, floor); return; }
    } else if (E.kind === "sink") {
      if (t >= 0) {
        const d = sm(t / 8) * (size + 0.08);
        p[1] -= d; roll += 0.15 * sm(t / 8);
        puff(motes, [p[0], floor, p[2]], t - 2, seed, 10, 0.3);
        if (t < 16) dents.push({ p: [p[0], floor + 0.012, p[2]], r: size * 0.45 * (1 - sm((t - 4) / 12)) });
        if (t > 9) return;
      }
    }
  }
  draws.push({ color: e.color, p, size, roll });
};

/** the volley: egg i's launch, flight and landing (deterministic per seed) */
const volleyFrame = (v: VolleySpec, f: number, draws: EggDraw[], motes: Mote[]) => {
  const n = v.n ?? 200, seed = v.seed ?? 1, [t0, t1] = v.flight ?? [16, 26], size = v.size ?? 0.3, mix = v.mix ?? [1, 1, 1], tot = mix[0] + mix[1] + mix[2];
  for (let i = 0; i < n; i++) {
    const fl = v.f0 + ((v.f1 - v.f0) * i) / Math.max(1, n - 1) + rnd(seed, i) * 2, T = t0 + (t1 - t0) * rnd(seed, i + 1000), t = f - fl;
    if (t < 0 || t > T + 14) continue;
    const s0 = v.from[i % v.from.length], from: V3 = [s0[0] + (rnd(seed, i + 2000) - 0.5) * 0.3, s0[1], s0[2] + (rnd(seed, i + 3000) - 0.5) * 0.3];
    let to: V3 = [v.to.min[0] + (v.to.max[0] - v.to.min[0]) * rnd(seed, i + 4000), v.to.max[1], v.to.min[2] + (v.to.max[2] - v.to.min[2]) * rnd(seed, i + 5000)];
    let h = v.arc ?? 3;
    if (v.lens && rnd(seed, i + 6000) < (v.lensShare ?? 0.15)) {
      // over the lens: the arc's top passes 0.5-1.2 above the lens point, landing 3-6 blocks beyond it
      const L = v.lens, dx = L[0] - from[0], dz = L[2] - from[2], d = Math.hypot(dx, dz) || 1, beyond = 3 + 3 * rnd(seed, i + 7000);
      to = [L[0] + (dx / d) * beyond, v.to.max[1], L[2] + (dz / d) * beyond];
      const k = d / (d + beyond), base = from[1] + (to[1] - from[1]) * k;
      h = (L[1] + 0.5 + 0.7 * rnd(seed, i + 8000) - base) / (4 * k * (1 - k));
    }
    const r = rnd(seed, i + 9000) * tot, color: EggColor = r < mix[0] ? "white" : r < mix[0] + mix[1] ? "brown" : "blue";
    const u = c01(t / T), top = Math.max(from[1], to[1]) - Math.min(from[1], to[1]);
    const p: V3 = [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u + 4 * (h + top * 0.3) * u * (1 - u), from[2] + (to[2] - from[2]) * u];
    if (t <= T) { draws.push({ color, p, size, roll: (t / 30) * Math.PI * 2 * (1.5 + rnd(seed, i + 9500) * 2) }); continue; }
    const ts = t - T;
    puff(motes, [to[0], to[1], to[2]], ts, seed + i, 6, 0.22);
    if (ts < 7) draws.push({ color, p: [to[0], to[1] + 0.01 - sm(ts / 6) * (size + 0.08), to[2]], size, roll: 0 });
  }
};

// ------------------------------------------------------------------ R2 snowfall
const FLAKE_CAP = 14000;
export const Snowfall: React.FC<{ spec: SnowfallSpec; k?: number; cam?: { pos: V3; look: V3 } | null }> = ({ spec, k = 1 }) => {
  const f = useMcFrame();
  const { camera } = useThree();
  const mesh = useMemo(() => {
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), FLAKE_CAP);
    m.frustumCulled = false; m.renderOrder = 18;
    return m;
  }, []);
  const dens = (spec.density ?? 0.3) * keyAt(spec.keys, f, 1) * k, R = spec.radius ?? 14, H = 14, sz = spec.size ?? 0.085;
  const [wx, wz] = spec.drive ?? [0.3, 0], t = f / 30, cp = camera.position;
  // 2026-11-29: denser (light 0.3 = ~2900 flakes in the lens volume), far flakes kept above a pixel, wind streaks
  const n = Math.min(FLAKE_CAP, Math.round(dens * 9600));
  const mx = new THREE.Matrix4(), q = camera.quaternion, wrap = (x: number, m: number) => ((x % m) + m) % m;
  const wind = Math.hypot(wx, wz), fall = 0.9 + 2.2 * Math.min(1, wind / 4);
  // the flake quad turned (about the view axis) along the fall + wind on screen and stretched by the wind speed
  const vc = new THREE.Vector3(wx, -fall, wz).applyQuaternion(q.clone().invert());
  const qs = q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(-vc.x, vc.y)));
  const streak0 = 1 + Math.max(0, wind - 1.5) * 0.9 * Math.min(1, Math.hypot(vc.x, vc.y) / (vc.length() || 1)), STREAK_MAX = 3.2;
  const streak = Math.min(STREAK_MAX, streak0);
  let c = 0;
  for (let i = 0; i < n; i++) {
    const v = fall * (0.75 + 0.5 * rnd(i, 3)), wob = 0.25 * Math.sin(t * (1.3 + rnd(i, 4)) + i);
    const x = cp.x - R + wrap(rnd(i, 1) * 2 * R + wx * t + wob - (cp.x - R), 2 * R);
    const z = cp.z - R + wrap(rnd(i, 2) * 2 * R + wz * t - (cp.z - R), 2 * R);
    const y = cp.y - 6 + wrap(rnd(i, 5) * H - v * t, H);
    const d = Math.hypot(x - cp.x, y - cp.y, z - cp.z);
    if (d < (streak > 1.05 ? 1.8 : 0.7) || d > R) continue;
    const s = sz * (0.7 + 0.6 * rnd(i, 6)) * (d < 2 ? 0.6 + 0.2 * d : 1 + 0.05 * (d - 2));
    mx.compose(new THREE.Vector3(x, y, z), streak > 1.05 ? qs : q, new THREE.Vector3(streak > 1.05 ? s * 0.55 : s, s * streak, s));
    mesh.setMatrixAt(c++, mx);
  }
  mesh.count = c; mesh.instanceMatrix.needsUpdate = true;
  // powder sparkle: glints twinkling on the snow top
  const sp = spec.sparkle, motes: Mote[] = [];
  if (sp) for (let i = 0; i < (sp.n ?? 60); i++) {
    const tw = Math.pow(Math.max(0, Math.sin(f * (0.11 + 0.09 * rnd(i, 21)) + rnd(i, 22) * 6.28)), 12);
    if (tw < 0.08) continue;
    const [x0, z0, x1, z1] = sp.box;
    motes.push({ p: [x0 + (x1 - x0) * rnd(i, 23), sp.y + 0.035, z0 + (z1 - z0) * rnd(i, 24)], s: 0.035 * tw, c: "#ffffff", r: 0.785 });
  }
  return <><primitive object={mesh} />{motes.length ? <Motes motes={motes} lit={false} /> : null}</>;
};

// ------------------------------------------------------------------ R4 the pour-back slump
const Slumps: React.FC<{ specs: SlumpSpec[]; fx: FxTex }> = ({ specs, fx }) => {
  const f = useMcFrame();
  const mat = useMemo(() => new THREE.MeshLambertMaterial({ map: fx.tex["block/powder_snow"] ?? null, color: fx.tex["block/powder_snow"] ? "#ffffff" : "#f4f8fc" }), [fx]);
  const geo = useMemo(() => new THREE.BoxGeometry(0.996, 1, 0.996).translate(0, 0.5, 0), []);
  const boxes: { p: V3; h: number; key: string }[] = [], motes: Mote[] = [];
  specs.forEach((s, si) => s.cells.forEach((c, ci) => {
    const fc = s.f + ci * (s.every ?? 0), len = s.len ?? 20, t = f - fc;
    if (t < 0) return;
    // fast first slide from the sides, then a slow settle (with a small overshoot dip-back)
    const u = c01(t / len), h = (s.amt ?? 1) * (u < 0.6 ? 0.85 * sm(u / 0.6) : 0.85 + 0.15 * sm((u - 0.6) / 0.4)) * (1 - 0.002);
    if (h > 0.004) boxes.push({ p: [c[0] + 0.5, c[1], c[2] + 0.5], h, key: `${si}-${ci}` });
    // powder pouring over the four lips into the hole while it fills
    // (2026-11-29: 28 bigger motes; each slides 0.35 in over the top from outside the lip, then drops as a curtain)
    if (u < 1) for (let j = 0; j < 28; j++) {
      const side = j % 4, along = rnd(si * 31 + ci, j) * 0.9 + 0.05, ph = c01(((t + j * 0.9) % 10) / 10), top = 1 + Math.max(0, 0.02 * (1 - u));
      const slide = Math.min(1, ph / 0.35), drop = Math.max(0, (ph - 0.35) / 0.65);
      const ex = side === 0 ? 0.04 : side === 1 ? 0.96 : along, ez = side === 2 ? 0.04 : side === 3 ? 0.96 : along;
      const inward = -0.35 + 0.35 * slide + 0.16 * drop, ix = side === 0 ? inward : side === 1 ? -inward : 0, iz = side === 2 ? inward : side === 3 ? -inward : 0;
      motes.push({ p: [c[0] + ex + ix, c[1] + top + 0.03 - drop * drop * (top - h), c[2] + ez + iz], s: (0.09 + 0.06 * rnd(ci, j + 5)) * (1 - 0.3 * drop), c: SNOW[j % 3] });
    }
  }));
  return <>{boxes.map((b) => <mesh key={b.key} geometry={geo} material={mat} position={b.p} scale={[1, b.h, 1]} castShadow receiveShadow />)}{motes.length ? <Motes motes={motes} /> : null}</>;
};

// ------------------------------------------------------------------ R5 the giant sniffer egg
const STAGES = ["not_cracked", "slightly_cracked", "very_cracked"];
const FACES = ["east", "west", "top", "bottom", "south", "north"];
const SnifferEgg: React.FC<{ s: SnifferEggSpec; fx: FxTex }> = ({ s, fx }) => {
  const f = useMcFrame();
  const mats = useMemo(() => STAGES.map((st) => FACES.map((fc) => new THREE.MeshLambertMaterial({ map: fx.tex[`block/sniffer_egg_${st}_${fc}`] ?? null, color: fx.tex[`block/sniffer_egg_${st}_${fc}`] ? "#ffffff" : "#7a2a26" }))), [fx]);
  const k = s.size ?? 1, W = 0.875 * k, Hh = 1.0 * k, D = 0.75 * k;
  const geo = useMemo(() => new THREE.BoxGeometry(W, Hh, D).translate(0, Hh / 2, 0), [W, Hh, D]);
  const half = useMemo(() => new THREE.BoxGeometry(W, Hh / 2, D).translate(0, Hh / 4, 0), [W, Hh, D]);
  const pa = pathAt(s.path as PathKey[], f);
  if (!pa) return null;
  const st = Math.max(0, Math.min(2, Math.round(stepAt(s.stage, f, 0))));
  // squash / stretch round each bounce contact: stretch 3 f before, squash 0.72 on contact, a damped wobble after
  let sy = 1;
  for (const b of s.bounces ?? []) {
    const t = f - b;
    if (t >= -3 && t < 0) sy *= 1 + 0.12 * sm((t + 3) / 3);
    else if (t >= 0 && t < 14) sy *= 1 - 0.28 * Math.exp(-t / 2.6) * Math.cos(t * 0.95);
  }
  const sxz = 1 / Math.sqrt(sy), rk = keyAt(s.rock, f, 0) * 0.14 * Math.sin(f * 0.7);
  const keys = s.path, spin = s.spin ?? 0;
  const fly = keys.length > 1 && f > keys[0].f && f < keys[keys.length - 1].f ? spin * 2 * Math.PI * ((f - keys[0].f) / 30) : 0;
  const rot = pa.rot ?? [0, 0, 0];
  const R = (d: number) => (d * Math.PI) / 180;
  const ht = s.hatch !== undefined ? f - s.hatch : -1;
  const motes: Mote[] = [];
  if (ht >= 0) puff(motes, [pa.at[0], pa.at[1] + Hh * 0.6, pa.at[2]], ht, 77, 16, 0.6, ["#ffffff", "#e8f0e8", "#cfe3d8"]);
  return (
    <group position={pa.at} rotation={[R(rot[0]) + fly, R(rot[1]), R(rot[2]) + rk]}>
      {ht < 0 ? <mesh geometry={geo} material={mats[st]} scale={[sxz, sy, sxz]} castShadow receiveShadow />
        : <>
          <mesh geometry={half} material={mats[2]} castShadow receiveShadow />
          <mesh geometry={half} material={mats[2]} position={[0.18 * sm(ht / 8) * k, Hh / 2 + 0.25 * sm(ht / 6) * k - 0.25 * sm((ht - 8) / 10) * k, 0]} rotation={[0, 0, -0.9 * sm(ht / 10)]} castShadow />
        </>}
      {motes.length ? <group position={[-pa.at[0], -pa.at[1], -pa.at[2]]}><Motes motes={motes} /></group> : null}
    </group>
  );
};

// ------------------------------------------------------------------ R6 boots as a 3D prop
const BootProp: React.FC<{ s: BootPropSpec; fx: FxTex }> = ({ s, fx }) => {
  const f = useMcFrame();
  const obj = useMemo(() => bootPropMeshes(s.dye ?? "#a0683a", fx.tex, s.pair !== false, s.scale ?? 1), [s.dye, s.pair, s.scale, fx]);
  if ((s.f0 !== undefined && f < s.f0) || (s.f1 !== undefined && f > s.f1)) return null;
  const pa = pathAt(s.path as PathKey[], f);
  if (!pa) return null;
  const rot = pa.rot ?? [0, 0, 0], R = (d: number) => (d * Math.PI) / 180;
  return <group position={pa.at} rotation={[R(rot[0]), R(pa.facing ?? 0), R(rot[2])]}><primitive object={obj} /></group>;
};

// ------------------------------------------------------------------ R8 box props (snowman, blanket, gate leaves)
const BlockProp: React.FC<{ s: BlockPropSpec; fx: FxTex }> = ({ s, fx }) => {
  const f = useMcFrame();
  const obj = useMemo(() => {
    const g = new THREE.Group(), cache = new Map<string, THREE.Material>();
    const mat = (key: string | undefined, color: string | undefined, uv: [number, number]) => {
      const k = `${key}|${color}|${uv}`;
      if (!cache.has(k)) {
        const src = key ? fx.tex[key] : undefined;
        let map: THREE.Texture | null = null;
        if (src) { map = src.clone(); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(uv[0], uv[1]); map.magFilter = map.minFilter = THREE.NearestFilter; map.needsUpdate = true; }
        cache.set(k, new THREE.MeshLambertMaterial({ map, color: color ?? (map ? "#ffffff" : "#cccccc"), alphaTest: 0.1 }));
      }
      return cache.get(k)!;
    };
    for (const b of s.boxes) {
      const [w, h, dd] = b.size, o = b.off ?? [0, 0, 0], uv = b.uv ?? [1, 1], fc = b.faces;
      const side = fc?.side ?? b.tex, top = fc?.top ?? b.tex, bot = fc?.bottom ?? top, front = fc?.front ?? side;
      // BoxGeometry groups: +x, -x, +y, -y, +z (front), -z
      const mats = [side, side, top, bot, front, side].map((k) => mat(k, b.color, uv));
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, dd).translate(0, h / 2, 0), mats);
      m.position.set(o[0], o[1], o[2]); m.castShadow = s.shadow !== false; m.receiveShadow = true;
      g.add(m);
    }
    return g;
  }, [s, fx]);
  if ((s.f0 !== undefined && f < s.f0) || (s.f1 !== undefined && f > s.f1)) return null;
  const pa = pathAt(s.path as PathKey[], f);
  if (!pa || pa.hidden) return null;
  const rot = pa.rot ?? [0, 0, 0], R = (d: number) => (d * Math.PI) / 180;
  return <group position={pa.at} rotation={[R(rot[0]), R(pa.facing ?? 0), R(rot[2])]}><primitive object={obj} /></group>;
};

// ------------------------------------------------------------------ the layer
export const hasItw04Fx = (d: ShotDirection | undefined) => !!(d && (d.eggs?.length || d.volley?.length || d.snowfall || d.slumps?.length || d.snifferEggs?.length || d.bootProps?.length || d.blockProps?.length));
export const Itw04Layers: React.FC<{ d: ShotDirection; fx: FxTex }> = ({ d, fx }) => {
  const f = useMcFrame();
  const draws: EggDraw[] = [], motes: Mote[] = [], dents: { p: V3; r: number }[] = [];
  d.eggs?.forEach((e, i) => eggFrame(e, f, i, draws, motes, dents));
  d.volley?.forEach((v) => volleyFrame(v, f, draws, motes));
  return (
    <>
      {draws.length ? <EggSprites eggs={draws} fx={fx} /> : null}
      {motes.length ? <Motes motes={motes} /> : null}
      {dents.map((h, i) => h.r > 0.005 ? <mesh key={`dent${i}`} position={h.p} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[h.r, 12]} /><meshLambertMaterial color="#c9d8e6" polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} /></mesh> : null)}
      {d.snowfall && <Snowfall spec={d.snowfall} />}
      {d.slumps?.length ? <Slumps specs={d.slumps} fx={fx} /> : null}
      {d.snifferEggs?.map((s, i) => <SnifferEgg key={`se${i}`} s={s} fx={fx} />)}
      {d.bootProps?.map((s, i) => <BootProp key={`bp${i}`} s={s} fx={fx} />)}
      {d.blockProps?.map((s, i) => <BlockProp key={`kp${i}`} s={s} fx={fx} />)}
    </>
  );
};
