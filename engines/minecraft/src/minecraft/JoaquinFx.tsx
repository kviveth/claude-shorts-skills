// mc-joaquin Wave A (fx-actors): item frames (R3), beacon + beam + haste swirl (R9), rising flood water, the under-water
// look (grade, shafts, motes, fog), face bubbles (R10), and the per-mob armor / glint cues (R1, mobs/armor.ts).
// Formats + JSON examples: projects/mc-joaquin/FX.md. Types: types.ts "mc-joaquin Wave A". Pure functions of the frame.
import React, { useMemo, useLayoutEffect, useRef } from "react";
import * as THREE from "three";
import { AbsoluteFill } from "remotion";
import { useThree } from "@react-three/fiber";
import { useMcFrame } from "./mcTime";
import { keyed } from "./direction";
import { FACE, facePlane, facePoint, faceRot, rnd, smooth, backOut, c01, softDot, type V3 } from "./fxCommon";
import { popScale } from "./Build";
import type { FxTex } from "./fxTextures";
import type { AtmoSpec, BeaconSpec, BubbleSpec, FloodSpec, HasteSpec, ItemFrameSpec, JoaquinFxDir, RimBoxSpec, SlabGrowSpec, UnderwaterSpec } from "./types";
import { ARMOR_PIECES, type ArmorCue, type ArmorPiece } from "./mobs/armor";

type ActorAt = (id: string, f: number) => V3 | null;
type FacingAt = (id: string, f: number) => number;
const bump = (x: number) => (x <= 0 || x >= 1 ? 0 : Math.sin(x * Math.PI));

export const hasJoaquinFx = (d?: JoaquinFxDir | null) => !!d && !!(d.itemFrames?.length || d.beacons?.length || d.haste?.length || d.flood?.length || d.underwater || d.bubbles?.length || d.slabGrow?.length || d.rimBoxes?.length);

// ------------------------------------------------------------------ R1 armor + glint cues (McShort mobCues0)
export const joaquinMobCue = (d: JoaquinFxDir | undefined, id: string, f: number, shotStart: number, fx: FxTex):
  { armor?: ArmorCue; heldGlint?: { k: number; phase: number; color?: string } } | null => {
  const a = d?.armor?.[id], gl = d?.armorGlint?.filter((g) => g.actor === id);
  if (!a && !gl?.length) return null;
  const out: { armor?: ArmorCue; heldGlint?: { k: number; phase: number; color?: string } } = {};
  if (a) {
    let tier: string = typeof a === "string" ? a : "none", pieces: ArmorPiece[] = ARMOR_PIECES, dye: string | undefined;
    if (Array.isArray(a)) [...a].sort((x, y) => x.f - y.f).forEach((k, i) => { if (k.f <= f || i === 0) { tier = k.tier; pieces = k.pieces ?? ARMOR_PIECES; dye = k.dye; } });
    if (tier !== "none") out.armor = { tier: tier as ArmorCue["tier"], pieces, dye, tex: fx.tex };
  }
  for (const g of gl ?? []) {
    const k = (g.k ?? 1) * Math.min(smooth((f - g.f0 + 1) / 5), 1 - smooth((f - g.f1) / 5));
    if (k <= 0.01) continue;
    const phase = (shotStart + f) / (g.period ?? 40), color = g.color ?? "#9a5cff";
    const ps = g.pieces === "all" ? [...ARMOR_PIECES, "held" as const] : g.pieces ?? ["helmet"];
    for (const p of ps) {
      if (p === "held") { out.heldGlint = { k, phase, color }; continue; }
      if (out.armor) { (out.armor.glint ??= {})[p] = k; out.armor.phase = phase; out.armor.glintColor = color; }
    }
  }
  return out.armor || out.heldGlint ? out : null;
};

// ------------------------------------------------------------------ R3 item frames
const FRAME_WOOD = "#9c7a4c";
const ItemFrame: React.FC<{ s: ItemFrameSpec; f: number; fx: FxTex }> = ({ s, f, fx }) => {
  const back = fx.tex["block/item_frame"], item = s.item === null ? null : fx.tex[s.item ?? "item/iron_sword"];
  const F = FACE[s.face], plane = facePlane(s.at, s.face);
  const u = (F.axis === 2 ? s.at[0] : s.at[2]) + 0.5;
  const pos = facePoint(s.face, plane, u, s.at[1] + 0.5, 0);
  // notch: each key clicks from the previous notch in 4 f with an overshoot
  const keys = [...(s.rot ?? [])].sort((a, b) => a[0] - b[0]);
  let ang = keys.length ? keys[0][1] : 0;
  for (let i = 0; i < keys.length; i++) {
    if (f < keys[i][0]) break;
    const prev = i ? keys[i - 1][1] : keys[0][1];
    ang = prev + (keys[i][1] - prev) * backOut((f - keys[i][0]) / 4, 2.6);
  }
  const sc = s.pop !== undefined ? popScale(f - s.pop) : 1;
  const pulse = Math.max(0, ...(s.pulse ?? []).map((p) => bump((f - p) / 12)));
  if (sc <= 0.001) return null;
  const P = 1 / 16, W = 12 * P;
  const bar = (x: number, y: number, w: number, h: number, key: string, mat: React.ReactNode) => <mesh key={key} position={[x, y, P / 2]}><boxGeometry args={[w, h, P]} />{mat}</mesh>;
  const wood = <meshLambertMaterial color={FRAME_WOOD} />;
  return (
    <group position={pos} rotation={faceRot(s.face)} scale={sc}>
      {/* back plate (the vanilla frame's leather back) + 4 birch sticks */}
      <mesh position={[0, 0, P * 0.5]}><planeGeometry args={[10 * P, 10 * P]} /><meshLambertMaterial map={back ?? null} color={back ? "#ffffff" : "#8a5a3a"} /></mesh>
      {bar(0, (W - P) / 2, W, P, "t", wood)}{bar(0, -(W - P) / 2, W, P, "b", wood)}
      {bar((W - P) / 2, 0, P, W - 2 * P, "r", wood)}{bar(-(W - P) / 2, 0, P, W - 2 * P, "l", wood)}
      {item && (
        <mesh position={[0, 0, P * 1.6]} rotation={[0, 0, (-ang * Math.PI) / 4]}>
          <planeGeometry args={[0.62, 0.62]} />
          <meshLambertMaterial map={item} transparent alphaTest={0.1} side={THREE.DoubleSide} />
        </mesh>
      )}
      {pulse > 0.01 && ["t", "b", "l", "r"].map((k) => {
        const o = W / 2 + P * 1.5, L = W + P * 4;
        const [x, y, w, h] = k === "t" ? [0, o, L, P * 1.2] : k === "b" ? [0, -o, L, P * 1.2] : k === "l" ? [-o, 0, P * 1.2, L] : [o, 0, P * 1.2, L];
        return <mesh key={`p${k}`} position={[x, y, P]}><planeGeometry args={[w, h]} /><meshBasicMaterial color="#ffffff" transparent opacity={0.95 * pulse} depthWrite={false} /></mesh>;
      })}
    </group>
  );
};

// ------------------------------------------------------------------ R9 beacon, beam, haste
const Beacon: React.FC<{ s: BeaconSpec; f: number; fx: FxTex }> = ({ s, f, fx }) => {
  const beamTex = useMemo(() => {
    const t = fx.tex["entity/beacon/beacon_beam"];
    if (!t) return null;
    const c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.needsUpdate = true;
    return c;
  }, [fx]);
  const [x, y, z] = s.at, P = 1 / 16;
  const k = s.beam?.length ? c01(keyed(s.beam, f, 0)) : 1;
  const H = (s.height ?? 80) * smooth(k), col = s.color ?? "#ffffff";
  if (beamTex) { beamTex.repeat.set(1, Math.max(1, H)); beamTex.offset.set(0, -f * 0.06); }
  const iron = fx.tex["block/iron_block"];
  return (
    <group>
      {(s.pyramid ?? true) && [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => (
        <mesh key={`i${dx}${dz}`} position={[x + dx + 0.5, y - 0.5, z + dz + 0.5]} castShadow receiveShadow>
          <boxGeometry args={[1, 1, 1]} /><meshLambertMaterial map={iron ?? null} color={iron ? "#ffffff" : "#dcdcdc"} />
        </mesh>
      )))}
      <group position={[x + 0.5, y, z + 0.5]}>
        {(s.block ?? true) && <mesh position={[0, 1.5 * P, 0]}><boxGeometry args={[12 * P, 3 * P, 12 * P]} /><meshLambertMaterial map={fx.tex["block/obsidian"] ?? null} color={fx.tex["block/obsidian"] ? "#ffffff" : "#1a1325"} /></mesh>}
        {(s.block ?? true) && <mesh position={[0, 8.5 * P, 0]}><boxGeometry args={[10 * P, 11 * P, 10 * P]} /><meshBasicMaterial map={fx.tex["block/beacon"] ?? null} color={fx.tex["block/beacon"] ? "#ffffff" : "#9ff4ff"} toneMapped={false} /></mesh>}
        {(s.block ?? true) && <mesh position={[0, 0.5, 0]} renderOrder={1}><boxGeometry args={[1.002, 1.002, 1.002]} /><meshLambertMaterial map={fx.tex["block/glass"] ?? null} transparent opacity={fx.tex["block/glass"] ? 1 : 0.25} depthWrite={false} alphaTest={0.05} /></mesh>}
        <pointLight position={[0, 1.2, 0]} color="#bff8ff" intensity={2.5 * (0.4 + 0.6 * k)} distance={6} decay={1.5} />
        {H > 0.05 && (
          <>
            <mesh position={[0, 0.6 + H / 2, 0]} rotation={[0, f * 0.05, 0]} renderOrder={3}>
              <boxGeometry args={[0.4, H, 0.4]} />
              <meshBasicMaterial map={beamTex} color={col} transparent opacity={0.95} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
            </mesh>
            <mesh position={[0, 0.6 + H / 2, 0]} rotation={[0, -f * 0.02, 0]} renderOrder={3}>
              <boxGeometry args={[0.55, H, 0.55]} />
              <meshBasicMaterial map={beamTex} color={col} transparent opacity={0.25} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
            </mesh>
          </>
        )}
      </group>
    </group>
  );
};

const Haste: React.FC<{ s: HasteSpec; f: number; fx: FxTex; actorAt: ActorAt; facingAt: FacingAt }> = ({ s, f, fx, actorAt, facingAt }) => {
  const k = Math.min(smooth((f - s.f0 + 1) / 6), 1 - smooth((f - s.f1) / 6));
  const at = actorAt(s.actor, f);
  if (k <= 0.01 || !at) return null;
  const yaw = (-facingAt(s.actor, f) * Math.PI) / 180, side = s.arm === "l" ? 1 : -1;
  const lx = side * 0.37, cx = at[0] + Math.cos(yaw) * lx, cz = at[2] - Math.sin(yaw) * lx;
  const n = s.n ?? 14, col = s.color ?? "#d9c043", t = f - s.f0;
  return (
    <group>
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + t * 0.22, h = ((t * 0.018 + i / n + rnd(i, 3) * 0.3) % 1);
        const r = 0.34 + 0.08 * Math.sin(t * 0.13 + i);
        const tex = fx.tex[`particle/effect_${[0, 3, 6][i % 3]}`];
        const op = k * Math.sin(h * Math.PI);
        return (
          <sprite key={i} position={[cx + Math.cos(a) * r, at[1] + 0.85 + h * 0.95, cz + Math.sin(a) * r]} scale={[0.17, 0.17, 1]}>
            <spriteMaterial map={tex ?? softDot()} color={col} transparent opacity={op} depthWrite={false} toneMapped={false} />
          </sprite>
        );
      })}
    </group>
  );
};

// ------------------------------------------------------------------ R10a flood
const waterCanvas = () => { const c = document.createElement("canvas"); c.width = c.height = 16; return c; };
const Flood: React.FC<{ s: FloodSpec; f: number; fx: FxTex }> = ({ s, f, fx }) => {
  const { camera } = useThree();
  const tex = useMemo(() => { const c = waterCanvas(), t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; return { c, t }; }, []);
  const atlas = fx.tex["block/water_still"], frames = fx.meta["block/water_still"]?.frames ?? 1;
  useLayoutEffect(() => {
    const img = atlas?.image as HTMLImageElement | undefined;
    const g = tex.c.getContext("2d")!;
    if (!img) { g.fillStyle = "#9a9a9a"; g.fillRect(0, 0, 16, 16); tex.t.needsUpdate = true; return; }
    const fi = Math.floor((f / 30) * 20 / Math.max(1, fx.meta["block/water_still"]?.frametime ?? 2)) % frames;
    g.clearRect(0, 0, 16, 16); g.drawImage(img, 0, fi * 16, 16, 16, 0, 0, 16, 16);
    tex.t.needsUpdate = true;
  });
  const lv = s.y0 + (s.y1 - s.y0) * smooth((f - s.f0) / Math.max(1, s.f1 - s.f0)), floor = s.floor ?? s.y0;
  const h = lv - floor;
  if (h <= 0.002) return null;
  const R = s.r * 2, col = s.color ?? fx.water, below = camera.position.y < lv;
  tex.t.repeat.set(R, R);
  const side = (k: string, pos: V3, rot: V3, w: number) => (
    <mesh key={k} position={pos} rotation={rot} renderOrder={1}>
      <planeGeometry args={[w, h]} />
      <meshLambertMaterial map={tex.t} color={col} transparent opacity={0.72} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
  const [cx, cz] = s.at, my = floor + h / 2;
  return (
    <group>
      <mesh position={[cx, lv, cz]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
        <planeGeometry args={[R, R]} />
        {below
          ? <meshBasicMaterial map={tex.t} color={new THREE.Color(col).lerp(new THREE.Color("#cdf6ff"), 0.45)} transparent opacity={0.8} depthWrite={false} side={THREE.DoubleSide} />
          : <meshLambertMaterial map={tex.t} color={col} transparent opacity={s.opacity ?? 0.92} depthWrite={false} side={THREE.DoubleSide} />}
      </mesh>
      {side("n", [cx, my, cz - s.r], [0, 0, 0], R)}{side("s", [cx, my, cz + s.r], [0, 0, 0], R)}
      {side("w", [cx - s.r, my, cz], [0, Math.PI / 2, 0], R)}{side("e", [cx + s.r, my, cz], [0, Math.PI / 2, 0], R)}
    </group>
  );
};

// ------------------------------------------------------------------ R10b under water
/** the look strength 0..1 this frame */
export const underK = (u: UnderwaterSpec | undefined, f: number, camY: number) => {
  if (!u) return 0;
  if (u.keys?.length) return c01(keyed(u.keys, f, 0));
  if (u.variant === "diagram") return 1;                          // wides / top views: on at any camera height
  if (u.surface !== undefined) return smooth((u.surface - camY + 0.2) / 0.4);
  return 1;
};
/** McPost fog for the deep look (teal, even with height), else undefined */
export const underAtmo = (d: JoaquinFxDir | undefined, f: number, camY: number): AtmoSpec | undefined => {
  const u = d?.underwater;
  if (!u || u.variant === "diagram") return undefined;
  const k = underK(u, f, camY);
  if (k <= 0.01) return undefined;
  return { groundY: u.surface ?? 14, density: (u.fog ?? 0.05) * k, falloff: 0, under: 1, color: "#1f7383", glow: 0, cave: false };
};
let shaftTex: THREE.Texture | null = null;
const shaftTexture = () => {
  if (shaftTex) return shaftTex;
  const c = document.createElement("canvas"); c.width = 32; c.height = 128;
  const g = c.getContext("2d")!;
  for (let y = 0; y < 128; y++) {
    const v = Math.pow(1 - y / 128, 1.6);
    const gr = g.createLinearGradient(0, 0, 32, 0);
    gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(0.5, `rgba(255,255,255,${v})`); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, y, 32, 1);
  }
  shaftTex = new THREE.CanvasTexture(c);
  return shaftTex;
};
const Underwater3D: React.FC<{ u: UnderwaterSpec; f: number }> = ({ u, f }) => {
  const { camera } = useThree();
  const k = underK(u, f, camera.position.y);
  const pts = useRef<THREE.Points>(null);
  const S = u.surface ?? 14, C = u.at ?? [0, 0, 0], R = u.r ?? 14, nm = u.motes ?? 70;
  const geo = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(nm * 3), 3)); return g; }, [nm]);
  useLayoutEffect(() => {
    const a = geo.getAttribute("position") as THREE.BufferAttribute, H = Math.max(1, S - C[1]);
    for (let i = 0; i < nm; i++) {
      const y = C[1] + ((rnd(i, 2) * H + f * 0.006 * (0.5 + rnd(i, 4))) % H);
      a.setXYZ(i, C[0] + (rnd(i, 1) * 2 - 1) * R + 0.3 * Math.sin(f * 0.02 + i), y, C[2] + (rnd(i, 3) * 2 - 1) * R + 0.3 * Math.cos(f * 0.017 + i * 1.3));
    }
    a.needsUpdate = true;
  });
  if (k <= 0.01 || u.variant === "diagram") return null;
  const ns = u.shafts ?? 7, L = S - C[1] + 3;
  const toCam = Math.atan2(camera.position.x - C[0], camera.position.z - C[2]);
  return (
    <group>
      {Array.from({ length: ns }, (_, i) => {
        const a = rnd(i, 7) * Math.PI * 2, r = R * (0.15 + 0.75 * rnd(i, 8)), w = 0.8 + 1.6 * rnd(i, 9);
        const op = k * (0.1 + 0.07 * Math.sin(f * 0.04 + i * 2.1));
        return (
          <group key={i} position={[C[0] + Math.cos(a) * r, S, C[2] + Math.sin(a) * r]} rotation={[0, toCam, 0]}>
            <mesh position={[0, -L / 2, 0]} rotation={[0, 0, 0.22 + 0.04 * Math.sin(f * 0.02 + i)]} renderOrder={4}>
              <planeGeometry args={[w, L]} />
              <meshBasicMaterial map={shaftTexture()} color="#c8fff4" transparent opacity={op} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
            </mesh>
          </group>
        );
      })}
      <points ref={pts} geometry={geo} renderOrder={4}>
        <pointsMaterial map={softDot()} color="#e6fff8" size={0.12} sizeAttenuation transparent opacity={0.55 * k} depthWrite={false} />
      </points>
    </group>
  );
};
/** the DOM grade over the canvas (under the HUD) */
export const JoaquinScreen: React.FC<{ d: JoaquinFxDir; f: number; camY: number }> = ({ d, f, camY }) => {
  const u = d.underwater, k = underK(u, f, camY);
  if (!u || k <= 0.01) return null;
  if (u.variant === "diagram") return (
    <>
      <AbsoluteFill style={{ background: "linear-gradient(180deg, #e6f4ff 0%, #c4e2fb 100%)", mixBlendMode: "multiply", opacity: 0.75 * k }} />
      <AbsoluteFill style={{ background: "rgba(190,225,255,1)", mixBlendMode: "screen", opacity: 0.12 * k }} />
    </>
  );
  return (
    <>
      <AbsoluteFill style={{ background: "linear-gradient(180deg, #a6efe6 0%, #57b8c0 45%, #2c7d9c 100%)", mixBlendMode: "multiply", opacity: 0.85 * k }} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(190,255,245,0.35) 0%, rgba(190,255,245,0) 40%)", mixBlendMode: "screen", opacity: k }} />
    </>
  );
};

// ------------------------------------------------------------------ R10c bubbles
const Bubbles: React.FC<{ s: BubbleSpec; f: number; fx: FxTex; actorAt: ActorAt; facingAt: FacingAt }> = ({ s, f, fx, actorAt, facingAt }) => {
  const every = s.every ?? 8, life = s.life ?? 45, sp = s.speed ?? 0.05, size = s.size ?? 0.13;
  const out: React.ReactNode[] = [];
  const last = Math.min(f, s.f1 ?? f);
  for (let j = 0, t0 = s.f0; t0 <= last; j++, t0 = s.f0 + j * every) {
    // a little jitter on the spawn so the stream is not a metronome
    const born = t0 + Math.floor(rnd(j, 5) * every * 0.5), a = f - born;
    if (a < 0 || a > life) continue;
    const at = actorAt(s.actor, born);
    if (!at) continue;
    const yaw = (-facingAt(s.actor, born) * Math.PI) / 180, fz = 0.32;
    const mx = at[0] + Math.sin(yaw) * fz, mz = at[2] + Math.cos(yaw) * fz;
    const wob = 0.06 * Math.sin(a * 0.35 + j), popping = a > life - 4;
    const tex = popping ? fx.tex[`particle/bubble_pop_${Math.min(2, Math.floor((a - (life - 4)) / 1.4))}`] : fx.tex["particle/bubble"];
    const sz = size * (0.7 + 0.5 * rnd(j, 6)) * (popping ? 1.3 : Math.min(1, 0.4 + a / 6));
    out.push(
      <sprite key={j} position={[mx + wob + (rnd(j, 7) - 0.5) * 0.12, at[1] + 1.55 + a * sp, mz + wob * 0.6 + (rnd(j, 8) - 0.5) * 0.12]} scale={[sz, sz, 1]}>
        <spriteMaterial map={tex ?? softDot()} color="#ffffff" transparent alphaTest={tex ? 0.1 : 0} opacity={tex ? 1 : 0.7} depthWrite={false} />
      </sprite>,
    );
  }
  return <group>{out}</group>;
};

// ------------------------------------------------------------------ R10d see-through sea (diagram), slab growth, rim boxes
/** the set's water materials (VoxelWorld makeMaterial: translucent Lambert with vertex colours, + the backdrop sea) get a
 *  clipping plane at surface - 0.3 while mounted; a pale plane stands in for the surface. Restored on unmount. */
const SeeThroughSea: React.FC<{ u: UnderwaterSpec }> = ({ u }) => {
  const { scene, gl } = useThree();
  const S = u.surface ?? 14, op = u.sea ?? 0.15, C = u.at ?? [0, 0, 0];
  useLayoutEffect(() => {
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), S - 0.3), done: THREE.Material[] = [];
    const prev = gl.localClippingEnabled;
    gl.localClippingEnabled = true;
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      for (const x of Array.isArray(m) ? m : m ? [m] : []) {
        if (x instanceof THREE.MeshLambertMaterial && x.transparent && x.vertexColors && !x.clippingPlanes?.length) {
          x.clippingPlanes = [plane]; x.needsUpdate = true; done.push(x);
        }
      }
    });
    return () => { for (const x of done) { x.clippingPlanes = null; x.needsUpdate = true; } gl.localClippingEnabled = prev; };
  }, [scene, gl, S]);
  if (op <= 0) return null;
  return (
    <mesh position={[C[0], S - 0.1, C[2]]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={5}>
      <planeGeometry args={[1200, 1200]} />
      <meshBasicMaterial color="#cfeaf7" transparent opacity={op} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
};
const SlabGrow: React.FC<{ s: SlabGrowSpec; f: number; fx: FxTex }> = ({ s, f, fx }) => {
  const u = smooth(c01((f - s.f0) / Math.max(1, s.f1 - s.f0)));
  const r = s.r0 + (s.r1 - s.r0) * u, H = s.y1 + 1 - s.y0 - 0.02;
  const src = fx.tex[s.tex ?? "block/obsidian"];
  const tex = useMemo(() => {
    if (!src) return null;
    const c = src.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.needsUpdate = true;
    return c;
  }, [src]);
  if (tex) tex.repeat.set(2 * r, 2 * r);
  const edge = s.edge === null ? null : s.edge ?? "#9a6bff";
  const eo = f >= s.f0 && f <= s.f1 + 8 ? 0.9 * (f > s.f1 ? 1 - (f - s.f1) / 8 : 1) : 0, w = 0.6 + r * 0.01;
  return (
    <group position={[s.at[0], s.y0, s.at[1]]}>
      <mesh position={[0, H / 2, 0]} receiveShadow>
        <boxGeometry args={[2 * r, H, 2 * r]} />
        <meshLambertMaterial map={tex} color={tex ? "#ffffff" : "#15101f"} />
      </mesh>
      {edge && eo > 0.01 && [0, 1, 2, 3].map((i) => (
        <mesh key={i} position={[i === 0 ? r : i === 1 ? -r : 0, H + 0.03, i === 2 ? r : i === 3 ? -r : 0]} renderOrder={3}>
          <boxGeometry args={[i < 2 ? w : 2 * r + w, 0.05, i < 2 ? 2 * r + w : w]} />
          <meshBasicMaterial color={edge} transparent opacity={eo} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
};
const RimBox: React.FC<{ s: RimBoxSpec; f: number }> = ({ s, f }) => {
  const k = s.f0 === undefined ? 1 : smooth(c01((f - s.f0) / 6)), wd = s.width ?? 0.06, o = 0.03;
  if (k <= 0.01) return null;
  const a = [s.min[0] - o, s.min[1] - o, s.min[2] - o], b = [s.max[0] + 1 + o, s.max[1] + 1 + o, s.max[2] + 1 + o];
  const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], L = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const bars: { p: V3; sz: V3 }[] = [];
  for (const y of [a[1], b[1]]) for (const z of [a[2], b[2]]) bars.push({ p: [c[0], y, z], sz: [L[0] + wd, wd, wd] });
  for (const x of [a[0], b[0]]) for (const z of [a[2], b[2]]) bars.push({ p: [x, c[1], z], sz: [wd, L[1] + wd, wd] });
  for (const x of [a[0], b[0]]) for (const y of [a[1], b[1]]) bars.push({ p: [x, y, c[2]], sz: [wd, wd, L[2] + wd] });
  const col = s.color ?? "#b48cff";
  return (
    <group>
      {bars.map((r, i) => (
        <mesh key={i} position={r.p} renderOrder={3}>
          <boxGeometry args={r.sz} />
          <meshBasicMaterial color={col} transparent opacity={k} toneMapped={false} depthWrite={false} />
        </mesh>
      ))}
      {(s.light ?? 0) > 0 && <pointLight position={[c[0], b[1] + 1.5, c[2]]} color={col} intensity={(s.light ?? 0) * k} distance={L[0] + L[2]} decay={1.2} />}
    </group>
  );
};

// ------------------------------------------------------------------ the scene layer (VoxelWorld actors)
export const JoaquinScene: React.FC<{ d: JoaquinFxDir; fx: FxTex; actorAt: ActorAt; facingAt: FacingAt }> = ({ d, fx, actorAt, facingAt }) => {
  const f = useMcFrame();
  return (
    <>
      {d.itemFrames?.map((s, i) => <ItemFrame key={`if${i}`} s={s} f={f} fx={fx} />)}
      {d.beacons?.map((s, i) => <Beacon key={`bc${i}`} s={s} f={f} fx={fx} />)}
      {d.haste?.map((s, i) => <Haste key={`hs${i}`} s={s} f={f} fx={fx} actorAt={actorAt} facingAt={facingAt} />)}
      {d.flood?.map((s, i) => <Flood key={`fl${i}`} s={s} f={f} fx={fx} />)}
      {d.underwater && <Underwater3D u={d.underwater} f={f} />}
      {d.underwater?.variant === "diagram" && <SeeThroughSea u={d.underwater} />}
      {d.slabGrow?.map((s, i) => <SlabGrow key={`sg${i}`} s={s} f={f} fx={fx} />)}
      {d.rimBoxes?.map((s, i) => <RimBox key={`rb${i}`} s={s} f={f} />)}
      {d.bubbles?.map((s, i) => <Bubbles key={`bb${i}`} s={s} f={f} fx={fx} actorAt={actorAt} facingAt={facingAt} />)}
    </>
  );
};
