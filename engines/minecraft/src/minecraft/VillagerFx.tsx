// mc-villager Wave A fx (projects/mc-villager/FX.md): 3D layers, every value a pure function of the shot frame.
//   ghasts       R2 the happy ghast: ONE box model (16 px cube body, face texture, 9 static tentacles, harness + goggles
//                shell), a slow bob; `scale` 0.25 = the ghastling; optional boat (5 plank boxes) hung on four leads
//   carts        R4 the minecart (MinecartModel boxes, entity/minecart texture) on a path, pop-in on `pop`
//   railStrips   R4 rails: one real rail cell (len 1) or a strip growing along x / z (keyed length), every `every`-th
//                rail turns powered gold in a ripple from `gold`
//   portals      R6 the nether portal plane: animated texture + a UV scroll, translucent purple glow
//   throws       R7 a thrown splash potion: arcs from `from` to `to`, spins, then a splash ring of coloured motes
//   sunEdges     R11 one moving sunlit ground edge: a shade band from the keyed edge to `to` (the shadow shrinking)
//   silhouettes  R5 a dark robed villager shape with two lit eyes, lurching along a path (the 10 flash)
// Textures from the shared fx store (scripts/mc_fx_textures.py, public/mc-preview/_fx).
import React, { useMemo } from "react";
import * as THREE from "three";
import { useMcFrame } from "./mcTime";
import { pathAt, type PathKey, type ShotDirection } from "./direction";
import type { FxTex } from "./fxTextures";
import { rnd, backOut, c01, smooth } from "./fxCommon";
import { geometryOf, skinMaterial } from "./mobs/boxMesh";
import type { Cube } from "./mobs/models";

type V3 = [number, number, number];
type Key = { f: number; at: V3; facing?: number; ease?: PathKey["ease"]; hidden?: boolean };
const R = (d: number) => (d * Math.PI) / 180;
const cu = (u: number, v: number, o: V3, s: V3, g?: number): Cube => ({ uv: [u, v], o, s, ...(g ? { g } : {}) });

export type GhastSpec = {
  /** the body's BOTTOM centre over time (`facing` yaw deg, 0 = the face looks +z). NOTE: by default the ghast's
   *  facing is MIRRORED against mobs (90 = the face looks +x / east, 270 = west); set `mobFacing` for the mob convention */
  path: Key[];
  /** mc-villager pass 3: `facing` as for mobs (90 = west / -x, 270 = east / +x). Default false (keys made before keep) */
  mobFacing?: boolean;
  /** size factor: 1 = the game's happy ghast (a 4-block cube); 0.25 = the ghastling (default 1) */
  scale?: number;
  /** harness + goggles shell (default true for scale >= 0.5) */
  harness?: boolean;
  /** bob amplitude in blocks (default 0.12 * scale) */
  bob?: number;
  /** a boat hung on four leads under the body: its floor `drop` blocks below the body's bottom (default 4.2: clear of the 2-block tentacles and a seated rider). A rider
   *  sits at path.at - [0, drop - 0.06, 0] (key a `sit` act); the boat does not bob, the leads take it */
  boat?: { drop?: number };
  f0?: number; f1?: number;
};
export type CartSpec = { path: Key[]; /** pop-in frame (scale 0 -> 1.12 -> 1 over 7 f) */ pop?: number; f0?: number; f1?: number };
export type RailStripSpec = {
  /** the first rail cell [x, y, z] (block coords; y = the cell the rail lies in, on top of the block below) */
  from: V3;
  /** which way it grows (default "+x") */
  dir?: "+x" | "-x" | "+z" | "-z";
  /** [frame, rails] keys (eased inOut between keys); default a constant 1 (one rail) */
  len?: [number, number][];
  /** pop-in frame of the first rail (overshoot) */
  pop?: number;
  /** powered gold rails: every `every`-th rail (default 8) turns gold from `f`, rippling outward `rate` rails/frame */
  gold?: { f: number; every?: number; rate?: number };
  /** cap on drawn rails (default 1200) */
  max?: number;
  f0?: number; f1?: number;
};
export type PortalSpec = {
  /** bottom-left inner corner of the opening (block coords) and its size in blocks */
  at: V3; w: number; h: number;
  /** the plane runs along x (default; faces z) or z (faces x) */
  axis?: "x" | "z";
  /** extra UV scroll in texture heights per second (default 0.15); opacity (default 0.78) */
  scroll?: number; opacity?: number;
  f0?: number; f1?: number;
};
export type ThrowSpec = {
  /** release frame; flight `len` frames (default 12) from `from` (world) to `to` (the landing point) */
  f: number; from: V3; to: V3; len?: number;
  /** arc height above the straight line (default 1.2) */
  height?: number;
  /** liquid colour (weakness grey #484D48 default) */
  color?: string;
  /** sprite size in blocks (default 0.45) */
  size?: number;
};
export type SunEdgeSpec = {
  /** the axis the edge moves along (default "x") */
  axis?: "x" | "z";
  /** [frame, coordinate] keys of the edge (eased): the shade runs from the edge to `to` */
  edge: [number, number][]; to: number;
  /** the band's extent across the other axis [a, b], and its ground height y (top of the ground blocks) */
  span: [number, number]; y: number;
  /** shade darkness 0..1 (default 0.38), soft edge width in blocks (default 0.5), warm rim on the lit side (default true) */
  shade?: number; soft?: number; rim?: boolean;
  f0?: number; f1?: number;
};
export type SilhouetteSpec = {
  path: Key[];
  /** eye colour (default a sickly green-white #c8ff9a); eyes open on `open` (default f0 / 0) */
  eyes?: string; open?: number;
  /** lurch sway amount (default 1) */
  lurch?: number;
  f0?: number; f1?: number;
};
export type VillagerFxDir = {
  ghasts?: GhastSpec[]; carts?: CartSpec[]; railStrips?: RailStripSpec[]; portals?: PortalSpec[];
  throws?: ThrowSpec[]; sunEdges?: SunEdgeSpec[]; silhouettes?: SilhouetteSpec[];
};

const live = (s: { f0?: number; f1?: number }, f: number) => !((s.f0 !== undefined && f < s.f0) || (s.f1 !== undefined && f > s.f1));
const texOf = (fx: FxTex, key: string, rep?: [number, number]) => {
  const src = fx.tex[key];
  if (!src) return null;
  const t = src.clone();
  t.magFilter = t.minFilter = THREE.NearestFilter;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  t.needsUpdate = true;
  return t;
};
/** a model-space part (pixels, y down) as a group: pivot `at`, rotation ZYX */
const part = (cubes: Cube[], tex: THREE.Texture, tw: number, th: number, at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0]) => {
  const g = new THREE.Group();
  g.position.set(...at); g.rotation.set(rot[0], rot[1], rot[2], "ZYX");
  const m = new THREE.Mesh(geometryOf(cubes, tw, th), skinMaterial(tex));
  m.castShadow = true; m.receiveShadow = true;
  g.add(m);
  return g;
};
/** box-model root: y-down pixels -> world (180 deg about x), `px` blocks per pixel */
const modelRoot = (px: number) => { const g = new THREE.Group(); g.rotation.x = Math.PI; g.scale.setScalar(px); return g; };

// ---------------------------------------------------------------- R2 happy ghast (+ boat + leads)
const TENT: [number, number][] = [[-3.75, -5], [1.25, -5], [6.25, -5], [-6.25, 0], [-1.25, 0], [3.75, 0], [-3.75, 5], [1.25, 5], [6.25, 5]];
const TENT_LEN = [5, 7, 4, 6, 5, 7, 6, 4, 5];
const Ghast: React.FC<{ s: GhastSpec; fx: FxTex }> = ({ s, fx }) => {
  const f = useMcFrame();
  const k = s.scale ?? 1, px = (4 / 16) * k;
  const obj = useMemo(() => {
    const body = texOf(fx, "entity/ghast/happy_ghast"), har = texOf(fx, "entity/equipment/happy_ghast_body/brown_harness");
    const root = modelRoot(px);
    if (body) {
      root.add(part([cu(0, 0, [-8, -16, -8], [16, 16, 16])], body, 64, 64));
      TENT.forEach(([x, z], i) => root.add(part([cu(0, 0, [-1, -1, -1], [2, TENT_LEN[i] + 1, 2])], body, 64, 64, [x, 0, z])));
    }
    if (har && (s.harness ?? k >= 0.5)) {
      root.add(part([cu(0, 0, [-8, -16, -8], [16, 16, 16], 0.3)], har, 64, 64));
      root.add(part([cu(0, 32, [-8, -18, -10], [16, 5, 5], 0.15)], har, 64, 64));
    }
    const boat = new THREE.Group();
    if (s.boat) {
      const pl = (w: number, h: number, d: number, x: number, y: number, z: number) => {
        const t = texOf(fx, "block/oak_planks", [Math.max(w, d), h < 0.3 ? Math.min(w, d) : h]);
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), new THREE.MeshLambertMaterial({ map: t, color: t ? "#ffffff" : "#9c7a48" }));
        m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; boat.add(m);
      };
      pl(1.25, 0.125, 2.0, 0, -0.06, 0);
      pl(0.125, 0.45, 2.0, -0.6875, -0.06, 0); pl(0.125, 0.45, 2.0, 0.6875, -0.06, 0);
      pl(1.25, 0.45, 0.125, 0, -0.06, -1.0625); pl(1.25, 0.45, 0.125, 0, -0.06, 1.0625);
    }
    const leads = [0, 1, 2, 3].map(() => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 5).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: "#7b5536" }));
      m.castShadow = true; return m;
    });
    return { root, boat, leads };
  }, [s, fx, px, k]);
  if (!live(s, f)) return null;
  const pa = pathAt(s.path as PathKey[], f);
  if (!pa || pa.hidden) return null;
  const bob = (s.bob ?? 0.12 * k) * Math.sin(f * 0.11 + (s.path[0]?.at[0] ?? 0));
  const yaw = R((s.mobFacing ? -1 : 1) * (pa.facing ?? 0)), at = pa.at as V3;
  const drop = s.boat?.drop ?? 4.2;
  // leads: from the boat's 4 top corners to under the harness corners (they follow the bob)
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const w2 = (q: [number, number]): [number, number] => [at[0] + q[0] * cs + q[1] * sn, at[2] - q[0] * sn + q[1] * cs];
  const top = 0.5 * 4 * k;   // the body's corner edges (outside every tentacle)
  return (
    <group>
      <group position={[at[0], at[1] + bob, at[2]]} rotation={[0, yaw, 0]}><primitive object={obj.root} /></group>
      {s.boat && <group position={[at[0], at[1] - drop, at[2]]} rotation={[0, yaw, 0]}><primitive object={obj.boat} /></group>}
      {s.boat && obj.leads.map((m, i) => {
        const sx = i % 2 ? 1 : -1, sz = i < 2 ? -1 : 1;
        const [bx, bz] = w2([sx * 0.6, sz * 0.95]), [tx, tz] = w2([sx * top, sz * top]);
        const a = new THREE.Vector3(bx, at[1] - drop + 0.38, bz), b = new THREE.Vector3(tx, at[1] + bob + 0.4 * k, tz);
        const d = b.clone().sub(a), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
        return <primitive key={i} object={m} position={a.toArray()} quaternion={q} scale={[1, d.length(), 1]} />;
      })}
    </group>
  );
};

// ---------------------------------------------------------------- R4 minecart
const Cart: React.FC<{ s: CartSpec; fx: FxTex }> = ({ s, fx }) => {
  const f = useMcFrame();
  const obj = useMemo(() => {
    const t = texOf(fx, "entity/minecart/minecart");
    const root = modelRoot(0.75 / 16);
    if (t) {
      const side = [cu(0, 0, [-8, -9, -1], [16, 8, 2])];
      root.add(part([cu(0, 10, [-10, -8, -1], [20, 16, 2])], t, 64, 32, [0, 4, 0], [Math.PI / 2, 0, 0]));
      root.add(part(side, t, 64, 32, [-9, 4, 0], [0, (3 * Math.PI) / 2, 0]));
      root.add(part(side, t, 64, 32, [9, 4, 0], [0, Math.PI / 2, 0]));
      root.add(part(side, t, 64, 32, [0, 4, -7], [0, Math.PI, 0]));
      root.add(part(side, t, 64, 32, [0, 4, 7]));
    }
    root.position.y = (5 * 0.75) / 16;
    const g = new THREE.Group(); g.add(root);
    return g;
  }, [fx]);
  if (!live(s, f)) return null;
  const pa = pathAt(s.path as PathKey[], f);
  if (!pa || pa.hidden) return null;
  const sc = s.pop === undefined ? 1 : f < s.pop ? 0 : backOut((f - s.pop) / 7);
  if (sc <= 0) return null;
  const at = pa.at as V3;
  return <group position={[at[0], at[1] + 0.0625, at[2]]} rotation={[0, R(pa.facing ?? 0), 0]} scale={sc}><primitive object={obj} /></group>;
};

// ---------------------------------------------------------------- R4 rail strip
const DIRS: Record<string, V3> = { "+x": [1, 0, 0], "-x": [-1, 0, 0], "+z": [0, 0, 1], "-z": [0, 0, -1] };
const RailStrip: React.FC<{ s: RailStripSpec; fx: FxTex }> = ({ s, fx }) => {
  const f = useMcFrame();
  const max = s.max ?? 1200;
  const obj = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mk = (key: string, color: string) => {
      const t = texOf(fx, key);
      const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ map: t, color: t ? "#ffffff" : color, alphaTest: 0.1, side: THREE.DoubleSide }), max);
      m.receiveShadow = true; m.frustumCulled = false; m.count = 0;
      return m;
    };
    return { iron: mk("block/rail", "#8a8a8a"), gold: mk("block/powered_rail_on", "#e0b030") };
  }, [fx, max]);
  if (!live(s, f)) return null;
  const n = Math.min(max, Math.max(0, s.len ? keyedEase(s.len, f) : 1));
  const whole = Math.ceil(n - 1e-4);
  const d = DIRS[s.dir ?? "+x"], along = d[0] !== 0;
  const pop = s.pop === undefined ? 1 : f < s.pop ? 0 : backOut((f - s.pop) / 6);
  const every = s.gold?.every ?? 8, rate = s.gold?.rate ?? 3;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, along ? Math.PI / 2 : 0, 0));
  let ni = 0, gi = 0;
  for (let i = 0; i < whole; i++) {
    const c: V3 = [s.from[0] + d[0] * i, s.from[1], s.from[2] + d[2] * i];
    // the front rail lands (drops in over its last fraction of length)
    const frac = i === whole - 1 ? c01(n - i) : 1;
    const sc = (i === 0 ? pop : 1) * (0.6 + 0.4 * frac);
    if (sc <= 0) continue;
    m4.compose(new THREE.Vector3(c[0] + 0.5, c[1] + 1 / 16 + (1 - frac) * 0.4, c[2] + 0.5), q, new THREE.Vector3(sc, 1, sc));
    const isGold = s.gold && (i + 1) % every === 0 && f >= s.gold.f + i / rate;
    if (isGold) obj.gold.setMatrixAt(gi++, m4); else obj.iron.setMatrixAt(ni++, m4);
  }
  obj.iron.count = ni; obj.gold.count = gi;
  obj.iron.instanceMatrix.needsUpdate = true; obj.gold.instanceMatrix.needsUpdate = true;
  return <group><primitive object={obj.iron} /><primitive object={obj.gold} /></group>;
};
const keyedEase = (keys: [number, number][], f: number) => {
  if (!keys.length) return 0;
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [f1, v1] = keys[i], [f0, v0] = keys[i - 1];
    if (f <= f1) return v0 + (v1 - v0) * smooth((f - f0) / Math.max(1e-6, f1 - f0));
  }
  return keys[keys.length - 1][1];
};

// ---------------------------------------------------------------- R6 portal plane
const Portal: React.FC<{ s: PortalSpec; fx: FxTex }> = ({ s, fx }) => {
  const f = useMcFrame();
  const mat = useMemo(() => {
    const t = texOf(fx, "block/nether_portal");
    if (t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
    return new THREE.MeshBasicMaterial({ map: t, color: t ? "#ffffff" : "#7a2fd0", transparent: true, opacity: s.opacity ?? 0.78, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  }, [fx, s.opacity]);
  if (!live(s, f)) return null;
  const meta = fx.meta["block/nether_portal"], frames = meta?.frames ?? 1;
  const t = mat.map;
  if (t) {
    const fr = Math.floor((f / 30) * 20) % frames;
    t.repeat.set(s.w, s.h / frames);
    t.offset.set(0, 1 - (fr + 1) / frames + (((f / 30) * (s.scroll ?? 0.15)) % 1) / frames);
  }
  const ax = s.axis ?? "x";
  const pos: V3 = ax === "x" ? [s.at[0] + s.w / 2, s.at[1] + s.h / 2, s.at[2] + 0.5] : [s.at[0] + 0.5, s.at[1] + s.h / 2, s.at[2] + s.w / 2];
  return <mesh position={pos} rotation={[0, ax === "x" ? 0 : Math.PI / 2, 0]} material={mat} renderOrder={5}><planeGeometry args={[s.w, s.h]} /></mesh>;
};

// ---------------------------------------------------------------- R7 thrown splash potion
const Throw: React.FC<{ s: ThrowSpec; fx: FxTex }> = ({ s, fx }) => {
  const f = useMcFrame();
  const mats = useMemo(() => {
    const b = texOf(fx, "item/splash_potion"), o = texOf(fx, "item/potion_overlay");
    return { bottle: new THREE.SpriteMaterial({ map: b, transparent: true, alphaTest: 0.1 }), liquid: new THREE.SpriteMaterial({ map: o, color: s.color ?? "#484D48", transparent: true, alphaTest: 0.1 }),
      mote: new THREE.MeshBasicMaterial({ color: s.color ?? "#484D48", transparent: true, depthWrite: false }) };
  }, [fx, s.color]);
  const len = s.len ?? 12, t = (f - s.f) / len;
  if (t < 0 || t > 3) return null;
  const sz = s.size ?? 0.45;
  if (t <= 1) {
    const p = [0, 1, 2].map((i) => s.from[i] + (s.to[i] - s.from[i]) * t) as V3;
    p[1] += 4 * (s.height ?? 1.2) * t * (1 - t);
    const rot = -t * Math.PI * 2.5;
    mats.bottle.rotation = rot; mats.liquid.rotation = rot;
    return <group position={p}><sprite material={mats.liquid} scale={[sz, sz, 1]} /><sprite material={mats.bottle} scale={[sz, sz, 1]} /></group>;
  }
  // splash: a ring of motes bursting out and up, fading over 2 x len
  const u = (t - 1) / 2;
  mats.mote.opacity = 1 - u;
  return (
    <group position={s.to}>
      {Array.from({ length: 22 }, (_, i) => {
        const a = (i / 22) * Math.PI * 2 + rnd(i, 3), sp = 0.9 + 0.8 * rnd(i, 5), r = sp * Math.sqrt(u) * 1.4;
        const y = 0.15 + (1.1 * rnd(i, 7) + 0.4) * u - 1.2 * u * u;
        const e = 0.09 * (1 - 0.5 * u);
        return <mesh key={i} position={[Math.cos(a) * r, Math.max(0.03, y), Math.sin(a) * r]} material={mats.mote}><boxGeometry args={[e, e, e]} /></mesh>;
      })}
    </group>
  );
};

// ---------------------------------------------------------------- R11 moving sunlit ground edge
const SunEdge: React.FC<{ s: SunEdgeSpec }> = ({ s }) => {
  const f = useMcFrame();
  const tex = useMemo(() => {
    const c = document.createElement("canvas"); c.width = 64; c.height = 1;
    const g = c.getContext("2d")!;
    const gr = g.createLinearGradient(0, 0, 64, 0);
    gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(1, "rgba(255,255,255,1)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 1);
    const t = new THREE.CanvasTexture(c); t.needsUpdate = true; return t;
  }, []);
  if (!live(s, f)) return null;
  const e = keyedEase(s.edge, f), soft = s.soft ?? 0.5, ax = s.axis ?? "x";
  const lo = Math.min(e, s.to), hi = Math.max(e, s.to), len = hi - lo;
  if (len <= 0.01) return null;
  const sign = s.to >= e ? 1 : -1;
  const mid = (lo + hi) / 2, w = s.span[1] - s.span[0], cMid = (s.span[0] + s.span[1]) / 2;
  const pos = (a: number): V3 => (ax === "x" ? [a, s.y + 0.012, cMid] : [cMid, s.y + 0.012, a]);
  const sizeA = ax === "x" ? [len, w] : [w, len];
  const softA = ax === "x" ? [soft, w] : [w, soft];
  const flip = (ax === "x" ? sign < 0 : sign > 0);
  const op = s.shade ?? 0.38;
  return (
    <group>
      <mesh position={pos(mid + sign * soft / 2)} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
        <planeGeometry args={[ax === "x" ? Math.max(0.01, len - soft) : sizeA[0], ax === "x" ? sizeA[1] : Math.max(0.01, len - soft)]} />
        <meshBasicMaterial color="#0a1030" transparent opacity={op} depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
      </mesh>
      <mesh position={pos(e + sign * soft / 2)} rotation={[-Math.PI / 2, 0, ax === "x" ? (flip ? Math.PI : 0) : (flip ? -Math.PI / 2 : Math.PI / 2)]} renderOrder={3}>
        <planeGeometry args={ax === "x" ? [softA[0], softA[1]] : [softA[1], softA[0]]} />
        <meshBasicMaterial color="#0a1030" alphaMap={tex} transparent opacity={op} depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
      </mesh>
      {s.rim !== false && (
        <mesh position={pos(e - sign * 0.25)} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
          <planeGeometry args={ax === "x" ? [0.5, w] : [w, 0.5]} />
          <meshBasicMaterial color="#ffb35a" transparent opacity={0.16} depthWrite={false} blending={THREE.AdditiveBlending} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
        </mesh>
      )}
    </group>
  );
};

// ---------------------------------------------------------------- R5 dark robe silhouette with lit eyes
const Silhouette: React.FC<{ s: SilhouetteSpec }> = ({ s }) => {
  const f = useMcFrame();
  const obj = useMemo(() => {
    const dark = new THREE.MeshLambertMaterial({ color: "#07060a" });
    const root = modelRoot(1 / 16), add = (o: V3, sz: V3, at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0]) => {
      const g = new THREE.Group(); g.position.set(...at); g.rotation.set(rot[0], rot[1], rot[2], "ZYX");
      const m = new THREE.Mesh(new THREE.BoxGeometry(sz[0], sz[1], sz[2]).translate(o[0] + sz[0] / 2, o[1] + sz[1] / 2, o[2] + sz[2] / 2), dark);
      m.castShadow = true; g.add(m); root.add(g); return g;
    };
    const head = add([-4, -10, -4], [8, 10, 8]);
    head.add(new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2).translate(0, -1, -5), dark));
    add([-4.5, 0, -3.5], [9, 21, 7]);
    const ra = add([-3, -2, -2], [4, 12, 4], [-5.5, 2, 0], [-1.45, 0, 0]), la = add([-1, -2, -2], [4, 12, 4], [5.5, 2, 0], [-1.45, 0, 0]);
    add([-2, 0, -2], [4, 3, 4], [-2, 21, 0]); add([-2, 0, -2], [4, 3, 4], [2, 21, 0]);
    const eyeMat = new THREE.MeshBasicMaterial({ color: s.eyes ?? "#c8ff9a", toneMapped: false, transparent: true });
    const eyes = [-2, 2].map((x) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1), eyeMat); m.position.set(x, -5.5, -4.05); m.rotation.y = Math.PI; head.add(m); return m; });
    return { root, head, ra, la, eyeMat, eyes };
  }, [s.eyes]);
  if (!live(s, f)) return null;
  const pa = pathAt(s.path as PathKey[], f);
  if (!pa || pa.hidden) return null;
  const L = s.lurch ?? 1, ph = f * 0.33;
  obj.root.rotation.z = 0.07 * L * Math.sin(ph);
  obj.head.rotation.set(0.12 + 0.05 * Math.sin(ph * 2), 0, 0.12 * L * Math.sin(ph + 0.6), "ZYX");
  obj.ra.rotation.x = -1.45 + 0.12 * Math.sin(ph); obj.la.rotation.x = -1.45 - 0.12 * Math.sin(ph);
  const open = s.open ?? s.f0 ?? 0;
  obj.eyeMat.opacity = c01((f - open) / 3) * (0.85 + 0.15 * Math.sin(f * 0.9));
  const at = pa.at as V3;
  // feet at model y 24 px: the root sits 1.5 blocks above the path point
  return <group position={[at[0], at[1] + 1.5, at[2]]} rotation={[0, R(pa.facing ?? 0), 0]}><primitive object={obj.root} /></group>;
};

// ---------------------------------------------------------------- the layer
export const hasVillagerFx = (d: ShotDirection | undefined) => !!(d && (d.ghasts?.length || d.carts?.length || d.railStrips?.length || d.portals?.length || d.throws?.length || d.sunEdges?.length || d.silhouettes?.length));
export const VillagerLayers: React.FC<{ d: ShotDirection; fx: FxTex }> = ({ d, fx }) => (
  <group>
    {d.ghasts?.map((s, i) => <Ghast key={`gh${i}`} s={s} fx={fx} />)}
    {d.carts?.map((s, i) => <Cart key={`ct${i}`} s={s} fx={fx} />)}
    {d.railStrips?.map((s, i) => <RailStrip key={`rs${i}`} s={s} fx={fx} />)}
    {d.portals?.map((s, i) => <Portal key={`pt${i}`} s={s} fx={fx} />)}
    {d.throws?.map((s, i) => <Throw key={`th${i}`} s={s} fx={fx} />)}
    {d.sunEdges?.map((s, i) => <SunEdge key={`se${i}`} s={s} />)}
    {d.silhouettes?.map((s, i) => <Silhouette key={`si${i}`} s={s} />)}
  </group>
);
