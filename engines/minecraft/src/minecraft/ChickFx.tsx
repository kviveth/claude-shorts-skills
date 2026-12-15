// mc-chickenfall Wave A fx-world (spec types: types.ts "mc-chickenfall Wave A: fx-world"; README with JSON examples:
// projects/mc-chickenfall/FX.md "## Wave A: fx-world").
//   Scene (3D, in VoxelWorld's actors slot): N6 the vanilla cloud layer (clouds.png boxes, drift, punch-through puffs),
//   the vanilla sun riding the game time, glint stars on cells, N10 cells that shake / sway, impact motes.
//   Picture (DOM over the canvas, world points projected through this frame's camera pose): N4 knockback ring stack,
//   N7 map marks (reach circle, dotted line + ghost marker head, map player marker, pulsing arrows, red X), the
//   punch-through flash and the white haze inside a cloud.
//   Pure helpers for McShort: game time (N11), camera clip at altitude, altitude fog, hurt-flash acts, hidden cells,
//   actors swapped for a marker.
// Everything is a pure function of the key frame (30 fps keys, fractional at 60 fps).
import React, { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { AbsoluteFill, Img, continueRender, delayRender, staticFile } from "remotion";
import { useMcFrame } from "./mcTime";
import { keysAt, type Direction, type ShotDirection } from "./direction";
import { blockAt } from "./Build";
import { blockObject } from "./Actors";
import type { GameTime, LightOverride, LoadedWorld } from "./VoxelWorld";
import { sunDirAt } from "./VoxelWorld";
import { backdropSpec } from "./Backdrop";
import type { Act } from "./mobs/acts";
import { backOut, c01, rnd, smooth, softDot, yawFwd, type V3 } from "./fxCommon";
import { glintAt, starTex } from "./Glint";
import { project, type Pose } from "./RaidFx";
import type { ChickAnchor, ChickFxDir, ChickFxTop, CloudSpec } from "./types";

const W = 1080, H = 1920;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

// ------------------------------------------------------------------ textures (staged by anim/build_fxtest.py)
export const CHICK_TEX_ROOT = "mc-preview/mc-chickenfall/fxtest-tex";
export type CloudMask = { w: number; h: number; on: Uint8Array };
export type ChickTex = { clouds: CloudMask | null; sun: THREE.Texture | null; vine: THREE.Texture | null; url: Record<string, string> };
export const NO_CHICK: ChickTex = { clouds: null, sun: null, vine: null, url: {} };

/** loads the staged textures once per composition (outside the canvases); no fetch when `on` is false */
export const useChickTextures = (on: boolean, root = CHICK_TEX_ROOT): ChickTex => {
  const [handle] = useState(() => (on ? delayRender(`mc chick textures ${root}`, { timeoutInMilliseconds: 60000 }) : null));
  const [ct, setCt] = useState<ChickTex | null>(on ? null : NO_CHICK);
  useEffect(() => {
    if (handle === null) return;
    let live = true;
    (async () => {
      let out = NO_CHICK;
      try {
        const r = await fetch(staticFile(`${root}/index.json`));
        if (r.ok) {
          const index = (await r.json()) as { textures: Record<string, { file: string }> };
          const url: Record<string, string> = {};
          for (const [k, t] of Object.entries(index.textures)) url[k] = staticFile(`${root}/${t.file}`);
          const load = async (k: string) => { if (!url[k]) return null; const im = new Image(); im.src = url[k]; await im.decode(); return im; };
          const [ci, si, vi] = await Promise.all([load("clouds"), load("sun"), load("block/vine")]);
          let clouds: CloudMask | null = null, sun: THREE.Texture | null = null, vine: THREE.Texture | null = null;
          if (ci) {
            const c = document.createElement("canvas"); c.width = ci.width; c.height = ci.height;
            const g = c.getContext("2d")!; g.drawImage(ci, 0, 0);
            const px = g.getImageData(0, 0, c.width, c.height).data, on = new Uint8Array(c.width * c.height);
            for (let i = 0; i < on.length; i++) on[i] = px[i * 4 + 3] > 8 && px[i * 4] > 128 ? 1 : 0;
            clouds = { w: c.width, h: c.height, on };
          }
          if (si) { sun = new THREE.Texture(si); sun.magFilter = THREE.NearestFilter; sun.minFilter = THREE.NearestFilter; sun.generateMipmaps = false; sun.colorSpace = THREE.SRGBColorSpace; sun.needsUpdate = true; }
          if (vi) { vine = new THREE.Texture(vi); vine.magFilter = THREE.NearestFilter; vine.minFilter = THREE.NearestFilter; vine.generateMipmaps = false; vine.colorSpace = THREE.SRGBColorSpace; vine.needsUpdate = true; }
          out = { clouds, sun, vine, url };
        }
      } catch (e) { console.error("MCCHICK|", e); }
      if (!live) return;
      setCt(out);
      continueRender(handle);
    })();
    return () => { live = false; };
  }, [root, handle]);
  return ct ?? NO_CHICK;
};
/** does any shot (or the top of the direction) use the textured chick fx */
export const usesChickFx = (d: Direction | null | undefined) =>
  !!d && (!!d.clouds || Object.values(d.shots ?? {}).some((s) => s.clouds || s.sun || s.shakes?.some((x) => x.vine) || s.markers?.length || s.crosses?.length || s.dots?.some((x) => x.head !== 0)));

// ------------------------------------------------------------------ pure helpers for McShort
type Top = ChickFxTop | null | undefined;
/** game ticks at a shot frame: the shot's gameTime keys, else the short's clock (top gameTime, 20 ticks/s) */
export const ticksAt = (d: ChickFxDir | undefined, top: Top, shotStart: number, f: number) =>
  d?.gameTime?.length ? keysAt(d.gameTime, f) : (top?.gameTime ?? 2000) + ((shotStart + f) * 2) / 3;
/** N11 the game time for VoxelWorld (undefined = the set's own sky preset): on when the shot keys it or the top sets one */
export const chickTime = (d: ChickFxDir | undefined, top: Top, shotStart: number, f: number): GameTime | undefined =>
  d?.gameTime?.length || top?.gameTime !== undefined ? { ticks: ticksAt(d, top, shotStart, f), tilt: top?.sunTilt ?? 0.3 } : undefined;
/** this shot's cloud layer: the top layer under the shot's own fields; `clouds: false` = none */
export const cloudSpecOf = (d: ChickFxDir | undefined, top: Top): CloudSpec | null =>
  d?.clouds === false ? null : d?.clouds || top?.clouds ? { ...(top?.clouds ?? {}), ...(d?.clouds || {}) } : null;
/** the altitude rig is on for the N12 far-land sets (backdrop mode "map") and any short that uses these fx: camera
 *  clip and fog follow the camera height, so the ground reads from 1000 blocks up without per-shot keys */
export const altRig = (lw: LoadedWorld, top: Direction | null | undefined) => backdropSpec(lw)?.mode === "map" || top?.gameTime !== undefined || usesChickFx(top);
/** the altitude fog target and its blend (0 under h 30, 1 over h 60): fogNear h * 1.4, fogFar h * 6 + 2500 (the sets
 *  stills' altitudeLook); `altFog` {near, far} replaces the two factors */
const altFogAt = (d: ChickFxDir | undefined, h: number) => {
  const o = typeof d?.altFog === "object" ? d.altFog : {};
  return { k: smooth((h - 30) / 30), fogNear: h * (o.near ?? 1.4), fogFar: h * (o.far ?? 6) + 2500 };
};
/** camera [near, far] for a camera at `pos` (scene y 0 = the set's ground top). With the altitude rig the far plane
 *  follows the altitude fog (10 % past fogFar; past it the land is the fog colour = the sky dome's horizon, so the
 *  cut never shows) and near = h / 400 (0.05..1): the depth buffer resolves the map plane (y -0.02) against the voxels
 *  to about 0.06 blocks at 1000 away from 1000 up, and an actor 1+ block from the lens never clips */
export const clipFor = (d: ChickFxDir | undefined, pos: V3, cloudR: number, alt = true): [number, number] => {
  if (d?.clip) return d.clip;
  const h = Math.max(0, pos[1]);
  let near = 0.05, far = 400;
  if (alt && d?.altFog !== false) {
    const a = altFogAt(d, h);
    far = Math.max(400, 400 + a.k * (a.fogFar * 1.1 - 400));
    near = Math.min(1, Math.max(0.05, h / 400));
  }
  if (cloudR > 0) far = Math.max(far, cloudR * 1.05 + Math.abs(pos[1] - 130));
  // mc-thunder D2: a very high camera without the altitude rig (altFog false) still reaches the ground / map plane
  // (far 400 clipped it to the bare sky); only cameras above y 300 that would clip change, every older shot keeps its planes
  if (h > 300 && far < h * 3) { far = h * 3; near = Math.max(near, Math.min(1, h / 400)); }
  return [near, far];
};
/** fog that opens with the camera height (the ground stays clear from 1000 up; the horizon still hazes), blending in
 *  from the set's own fog over h 30..60 */
export const altFogLight = (d: ChickFxDir | undefined, camY: number, alt = true): LightOverride | undefined => {
  if (d?.altFog === false || (!alt && !d?.altFog)) return undefined;
  const a = altFogAt(d, Math.max(0, camY));
  if (a.k <= 0) return undefined;
  return { to: { fogNear: a.fogNear, fogFar: a.fogFar }, k: a.k };
};
/** N10 the hurt red flash as `hurt` acts per actor (no shove unless dist) */
export const chickHurtActs = (d: ChickFxDir | undefined): Record<string, Act[]> => {
  const out: Record<string, Act[]> = {};
  for (const h of d?.hurtFlash ?? []) (out[h.actor] ??= []).push({ f: h.f, kind: "hurt", dist: h.dist ?? 0 } as Act);
  return out;
};
/** cells the fx draw themselves (hidden from the merged mesh): shaking / swaying cells */
export const chickKeys = (d: ChickFxDir | undefined) => (d?.shakes ?? []).map((s) => s.at.join(","));
/** is this actor swapped for its map marker at frame f */
export const markerHides = (d: ChickFxDir | undefined, id: string, f: number) =>
  !!d?.markers?.some((m) => m.actor === id && !m.keepActor && f >= m.f + 2 && (m.out === undefined || f < m.out));

export type ActorAt = (id: string, f: number) => V3 | null;
const anchorAt = (a: ChickAnchor, actorAt: ActorAt, f: number): V3 | null => {
  const b = a.actor ? actorAt(a.actor, f) : a.at ?? null;
  if (!b) return null;
  const o = a.off ?? (a.actor ? [0, 1, 0] : [0, 0, 0]);
  return [b[0] + o[0], b[1] + o[1], b[2] + o[2]];
};

// ------------------------------------------------------------------ N6 clouds
const CELL = 12, THICK = 4;
/** cloud drift (blocks toward -x) at a frame */
const driftAt = (s: CloudSpec, ticks: (f: number) => number, f: number) => 0.03 * (s.speed ?? 1) * ticks(s.freeze !== undefined ? Math.min(f, s.freeze) : f);
const mod = (a: number, n: number) => ((a % n) + n) % n;
/** forced-solid texels (punch-through spots), in texel coords */
const forcedCells = (s: CloudSpec, ticks: (f: number) => number, actorAt: ActorAt) => {
  const out = new Set<string>(), [ou, ov] = s.offset ?? [0, 0];
  for (const p of s.puffs ?? []) {
    const a = anchorAt(p, actorAt, p.f);
    if (!a) continue;
    const u = Math.floor((a[0] + driftAt(s, ticks, p.f)) / CELL) + ou, v = Math.floor(a[2] / CELL) + ov;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (Math.abs(i) + Math.abs(j) < 2 || (i === 1 && j === 0)) out.add(`${u + i},${v + j}`);
    out.add(`${u + 2},${v}`); out.add(`${u - 1},${v + 1}`);
  }
  return out;
};
const solidFn = (mask: CloudMask, forced: Set<string>) => (u: number, v: number) => forced.has(`${u},${v}`) || mask.on[mod(v, mask.h) * mask.w + mod(u, mask.w)] === 1;
/** is a world point inside a cloud box at frame f */
export const inCloud = (s: CloudSpec | null, mask: CloudMask | null, ticks: (f: number) => number, actorAt: ActorAt, f: number, p: V3) => {
  if (!s || !mask) return false;
  const y0 = s.y ?? 128.33;
  if (p[1] < y0 || p[1] > y0 + THICK) return false;
  const [ou, ov] = s.offset ?? [0, 0];
  const u = Math.floor((p[0] + driftAt(s, ticks, f)) / CELL) + ou, v = Math.floor(p[2] / CELL) + ov;
  return solidFn(mask, forcedCells(s, ticks, actorAt))(u, v);
};

const cloudVert = /* glsl */ `
attribute vec3 color; varying vec3 vC; varying float vD; uniform vec2 uC;
void main() { vC = color; vec4 w = modelMatrix * vec4(position, 1.0); vD = length(w.xz - uC); gl_Position = projectionMatrix * viewMatrix * w; }`;
const cloudFrag = /* glsl */ `
varying vec3 vC; varying float vD; uniform float uOp; uniform float uN; uniform float uF; uniform vec3 uTint;
void main() { gl_FragColor = vec4(vC * uTint, uOp * (1.0 - smoothstep(uN, uF, vD)));
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;
/** cloud boxes for the texel window, with the cells shifted by `shift` texels (the whole-cell part of the drift) */
const cloudGeometry = (s: CloudSpec, mask: CloudMask, forced: Set<string>, shift: number) => {
  const R = s.radius ?? 1200, [cx, cz] = s.centre ?? [0, 0], [ou, ov] = s.offset ?? [0, 0], y0 = s.y ?? 128.33, y1 = y0 + THICK;
  const solid = solidFn(mask, forced);
  const k0 = Math.floor((cx - R) / CELL) - 1, k1 = Math.ceil((cx + R) / CELL) + 1, l0 = Math.floor((cz - R) / CELL), l1 = Math.ceil((cz + R) / CELL);
  const pos: number[] = [], col: number[] = [];
  const lin = (v: number) => new THREE.Color(v, v, v).convertSRGBToLinear().r;
  const S = { top: lin(1), bot: lin(0.7), x: lin(0.9), z: lin(0.8) };
  const quad = (a: number[], b: number[], c: number[], d: number[], sh: number) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); for (let i = 0; i < 6; i++) col.push(sh, sh, sh); };
  for (let k = k0; k <= k1; k++) for (let l = l0; l <= l1; l++) {
    const u = k + shift + ou, v = l + ov;
    if (!solid(u, v)) continue;
    const x0 = k * CELL, x1 = x0 + CELL, z0 = l * CELL, z1 = z0 + CELL;
    quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], S.top);
    quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], S.bot);
    if (!solid(u - 1, v)) quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], S.x);
    if (!solid(u + 1, v)) quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], S.x);
    if (!solid(u, v - 1)) quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], S.z);
    if (!solid(u, v + 1)) quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], S.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
};

const Clouds: React.FC<{ s: CloudSpec; mask: CloudMask; ticks: (f: number) => number; actorAt: ActorAt; tint: string }> = ({ s, mask, ticks, actorAt, tint }) => {
  const frame = useMcFrame();
  const D = driftAt(s, ticks, frame), shift = Math.floor(D / CELL), frac = D - shift * CELL;
  const sig = JSON.stringify([s.y, s.offset, s.radius, s.centre, s.puffs?.map((p) => [p.f, p.at, p.actor])]);
  const forced = useMemo(() => forcedCells(s, ticks, actorAt), [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const geo = useMemo(() => cloudGeometry(s, mask, forced, shift), [sig, mask, forced, shift]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geo.dispose(), [geo]);
  const R = s.radius ?? 1200, [cx, cz] = s.centre ?? [0, 0];
  const mats = useMemo(() => {
    const uniforms = () => ({ uOp: { value: 0.8 }, uN: { value: R * 0.6 }, uF: { value: R }, uC: { value: new THREE.Vector2(cx, cz) }, uTint: { value: new THREE.Color("#ffffff") } });
    const pre = new THREE.ShaderMaterial({ vertexShader: cloudVert, fragmentShader: cloudFrag, uniforms: uniforms(), transparent: true, colorWrite: false, depthWrite: true, fog: false });
    const col = new THREE.ShaderMaterial({ vertexShader: cloudVert, fragmentShader: cloudFrag, uniforms: uniforms(), transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth, fog: false });
    return { pre, col };
  }, [R, cx, cz]);
  mats.col.uniforms.uOp.value = s.opacity ?? 0.8;
  (mats.col.uniforms.uTint.value as THREE.Color).set(tint);
  return (
    <group position={[-frac, 0, 0]} userData={{ cloud: true }}>
      <mesh geometry={geo} material={mats.pre} renderOrder={60} frustumCulled={false} />
      <mesh geometry={geo} material={mats.col} renderOrder={61} frustumCulled={false} />
    </group>
  );
};

/** white puffs spreading at the layer where an actor punches through */
const CloudPuffs: React.FC<{ s: CloudSpec; actorAt: ActorAt }> = ({ s, actorAt }) => {
  const frame = useMcFrame();
  const n = s.puffs?.length ?? 0;
  const mats = useMemo(() => Array.from({ length: n * 12 }, () => new THREE.SpriteMaterial({ map: softDot(), color: "#ffffff", transparent: true, depthWrite: false, fog: false })), [n]);
  const out: React.ReactNode[] = [];
  (s.puffs ?? []).forEach((p, pi) => {
    const u = frame - p.f;
    if (u < 0 || u > 20) return;
    const a = anchorAt(p, actorAt, p.f);
    if (!a) return;
    const y = (s.y ?? 128.33) + THICK / 2, t = u / 20;
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + rnd(pi + 3, i) * 0.5, sp = 3 + rnd(pi + 7, i) * 4, r = sp * (1 - (1 - t) ** 2.2);
      const m = mats[pi * 12 + i]; m.opacity = 0.85 * (1 - t) ** 1.3;
      const sz = 2.4 + 4 * t + rnd(pi, i) * 1.5;
      out.push(<sprite key={`${pi}-${i}`} material={m} position={[a[0] + Math.cos(ang) * r, y + (rnd(pi + 11, i) - 0.5) * 3 * t, a[2] + Math.sin(ang) * r]} scale={[sz, sz, 1]} renderOrder={62} />);
    }
  });
  return <>{out}</>;
};

// ------------------------------------------------------------------ the vanilla sun
const Sun: React.FC<{ tex: THREE.Texture; dir: V3; pose: Pose; size: number; dist: number }> = ({ tex, dir, pose, size, dist }) => {
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ map: tex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false }), [tex]);
  const d = new THREE.Vector3(...dir).normalize();
  if (d.y < -0.1) return null;
  const p = new THREE.Vector3(...pose.pos).addScaledVector(d, dist);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(p, new THREE.Vector3(...pose.pos), new THREE.Vector3(0, 1, 0)));
  return <mesh position={p} quaternion={q} material={mat} renderOrder={-1} frustumCulled={false}><planeGeometry args={[size, size]} /></mesh>;
};

// ------------------------------------------------------------------ glints on cells
const CellGlints: React.FC<{ d: ChickFxDir; pose: Pose }> = ({ d, pose }) => {
  const frame = useMcFrame();
  const mats = useMemo(() => (d.cellGlints ?? []).map(() => ({
    star: new THREE.SpriteMaterial({ map: starTex(), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }),
    halo: new THREE.SpriteMaterial({ map: starTex(), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }),
  })), [d.cellGlints]);
  const cam = new THREE.Vector3(...pose.pos), tanH = Math.tan((pose.fov * Math.PI) / 360);
  return (
    <>
      {(d.cellGlints ?? []).map((s, i) => {
        const len = s.len ?? 14;
        let u = frame - s.f;
        if (s.every && u > len) { const lim = (s.until ?? Infinity) - s.f; if (u <= lim) u = u % s.every; }
        const g = glintAt({ actor: "", f: 0, len, mode: "joy" }, u);
        if (!g || g.k <= 0.002) return null;
        const o = s.off ?? [0.5, 0.85, 0.5];
        const c = new THREE.Vector3(s.at[0] + o[0], s.at[1] + o[1], s.at[2] + o[2]);
        const toCam = cam.clone().sub(c), dist = toCam.length(); toCam.normalize();
        const p = c.clone().addScaledVector(toCam, Math.min(0.6, dist * 0.1));
        const depth = Math.max(0.1, dist - 0.6);
        const base = s.px ? ((s.px / H) * 2 * depth * tanH) : (s.size ?? 0.9);
        const size = base * g.size;
        const col = new THREE.Color(s.color ?? "#ffffff").multiplyScalar(1.6 * g.k);
        const m = mats[i];
        m.star.color.copy(col); m.star.rotation = 0.35 * (g.t - 0.5);
        m.halo.color.copy(col).multiplyScalar(0.35);
        return (
          <group key={i} position={p}>
            <sprite material={m.halo} scale={[size * 1.8, size * 1.8, 1]} renderOrder={40} />
            <sprite material={m.star} scale={[size, size, 1]} renderOrder={41} />
          </group>
        );
      })}
    </>
  );
};

// ------------------------------------------------------------------ N10 shaking / swaying cells
const shakeProto = new WeakMap<LoadedWorld, Map<string, THREE.Group>>();
const cellObject = (lw: LoadedWorld, key: string, i: number) => {
  let m = shakeProto.get(lw);
  if (!m) { m = new Map(); shakeProto.set(lw, m); }
  const k = `${key}#${i}`;
  let g = m.get(k);
  if (!g) {
    const b = blockAt(lw).get(key);
    if (!b) return null;
    g = blockObject(b, lw.textures);
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    m.set(k, g);
  }
  return g;
};
/** wobble angles (rad) about x and z of a shake / sway at frame f */
const shakeAngles = (s: NonNullable<ChickFxDir["shakes"]>[number], f: number, seed: number): [number, number, number] => {
  const deg = Math.PI / 180;
  if (s.mode === "sway") {
    const a = (s.amt ?? 4) * deg;
    return [a * Math.sin(f / 17 + seed), 0.6 * a * Math.sin(f / 23 + seed * 1.7), 0];
  }
  const a = (s.amt ?? 9) * deg, len = s.len ?? 16;
  let ax = 0, az = 0, sq = 0;
  for (const h of [s.f ?? 0, ...(s.again ?? [])]) {
    const u = f - h;
    if (u < 0 || u > len) continue;
    const env = Math.exp(-u / (len * 0.32)) * (u < 1 ? u : 1);
    ax += a * env * Math.sin(u * 1.9 + seed); az += 0.7 * a * env * Math.sin(u * 2.3 + seed * 2.1);
    sq += 0.12 * env * Math.cos(u * 1.6);
  }
  return [ax, az, sq];
};
/** a one-face vanilla vine as an object with its origin at the cell's bottom centre. The vine model is a plane 0.8 px
 *  off the side it hangs on, drawn both ways; for a readable silhouette (green on green leaves vanishes) the plane
 *  hangs `hang` px below the cell (the texture's top rows repeat, as the next vine down would) and a 2nd plane
 *  `layer` px further out, mirrored and hanging a little longer, gives the fringe some depth. 0 / 0 = flat vanilla. */
const vineObject = (tex0: THREE.Texture, side: "north" | "south" | "east" | "west", tint: string, hang: number, layer: number) => {
  const tex = tex0.clone();
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.needsUpdate = true;
  const m = new THREE.MeshLambertMaterial({ map: tex, color: tint, alphaTest: 0.5, side: THREE.DoubleSide });
  const rot: Record<string, number> = { north: 0, south: Math.PI, east: -Math.PI / 2, west: Math.PI / 2 };
  const g = new THREE.Group();
  const plane = (out: number, h: number, flip: boolean, top: number) => {
    // a plane from y top (px from the cell top down, 0 = the cell top) to h px below the cell bottom; uv v repeats the
    // texture downwards (1 at the cell top), u mirrored for the outer layer
    const y1 = 1 - top / 16, y0 = -h / 16;
    const geo = new THREE.PlaneGeometry(1, y1 - y0);
    const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      uv.setXY(i, flip ? 1 - u : u, v > 0.5 ? y1 : y0);
    }
    const mesh = new THREE.Mesh(geo, m);
    const d = 0.5 - out / 16; // distance of the plane from the cell centre (the hanging side is at 0.5)
    const lr = rot[side];
    mesh.position.y = (y0 + y1) / 2;
    // place on the hanging side: north = -z, south = +z, east = +x, west = -x
    const off: Record<string, [number, number]> = { north: [0, -d], south: [0, d], east: [d, 0], west: [-d, 0] };
    mesh.position.x = off[side][0]; mesh.position.z = off[side][1];
    mesh.rotation.y = lr; mesh.castShadow = true; mesh.receiveShadow = true;
    g.add(mesh);
  };
  plane(0.8, hang, false, 0);
  if (layer > 0) plane(0.8 + layer, Math.round(hang * 1.5 + 2), true, 3);
  return g;
};
/** the flat top read of a cross plant: its own texture laid flat `px` above the cell bottom (origin = bottom centre),
 *  plus a 2nd layer 3 px lower, 0.8 the size and turned 90 deg, so the blob has some depth from above */
const capObject = (cell: THREE.Group, px: number) => {
  let map: THREE.Texture | null = null;
  cell.traverse((o) => {
    const mats = (o as THREE.Mesh).isMesh ? ([] as THREE.Material[]).concat((o as THREE.Mesh).material) : [];
    for (const m of mats) if (!map && (m as THREE.MeshLambertMaterial).map) map = (m as THREE.MeshLambertMaterial).map;
  });
  if (!map) return null;
  const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  const g = new THREE.Group();
  const layer = (y: number, s: number, rz: number) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s, s), m);
    mesh.rotation.set(-Math.PI / 2, 0, rz);
    mesh.position.y = y / 16;
    mesh.castShadow = true; mesh.receiveShadow = true;
    g.add(mesh);
  };
  layer(px, 1, 0);
  layer(Math.max(1, px - 3), 0.8, Math.PI / 2);
  return g;
};
/** static vine faces 0.8 px outside a face of a cell (world coordinates) */
const drapeObject = (tex0: THREE.Texture, tint: string, faces: NonNullable<CellShake["drape"]>) => {
  const m = new THREE.MeshLambertMaterial({ map: tex0, color: tint, alphaTest: 0.5, side: THREE.DoubleSide });
  const g = new THREE.Group(), o = 0.5 + 0.8 / 16;
  for (const { at, face } of faces) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    const c = [at[0] + 0.5, at[1] + 0.5, at[2] + 0.5];
    if (face === "up") { mesh.rotation.x = -Math.PI / 2; c[1] += o; }
    else if (face === "north") c[2] -= o;
    else if (face === "south") { mesh.rotation.y = Math.PI; c[2] += o; }
    else if (face === "east") { mesh.rotation.y = -Math.PI / 2; c[0] += o; }
    else { mesh.rotation.y = Math.PI / 2; c[0] -= o; }
    mesh.position.set(c[0], c[1], c[2]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    g.add(mesh);
  }
  return g;
};
type CellShake = NonNullable<ChickFxDir["shakes"]>[number];
const Shakes: React.FC<{ d: ChickFxDir; lw: LoadedWorld; ct: ChickTex }> = ({ d, lw, ct }) => {
  const frame = useMcFrame();
  const vines = useMemo(() => (d.shakes ?? []).map((s) => (s.vine && ct.vine ? vineObject(ct.vine, s.vine, s.tint ?? "#30bb0b", s.hang ?? 5, s.layer ?? 1.5) : null)), [d.shakes, ct.vine]);
  const caps = useMemo(() => (d.shakes ?? []).map((s, i) => {
    if (!s.cap || s.vine) return null;
    const cell = cellObject(lw, s.at.join(","), i);
    return cell ? capObject(cell, s.cap === true ? 11 : s.cap) : null;
  }), [d.shakes, lw]);
  const drapes = useMemo(() => (d.shakes ?? []).map((s) => (s.drape?.length && ct.vine ? drapeObject(ct.vine, s.tint ?? "#30bb0b", s.drape) : null)), [d.shakes, ct.vine]);
  return (
    <>
      {(d.shakes ?? []).map((s, i) => {
        const key = s.at.join(","), obj = vines[i] ?? cellObject(lw, key, i);
        if (!obj) return null;
        const [ax, az, sq] = shakeAngles(s, frame, i * 1.37 + 0.4);
        const top = s.pivot === "top", keep = s.keep ? { raidKeep: 1 } : {};
        return (
          <React.Fragment key={i}>
            <group position={[s.at[0] + 0.5, s.at[1] + (top ? 1 : 0), s.at[2] + 0.5]} rotation={[ax, 0, az]} scale={[1 + sq * 0.5, 1 - sq, 1 + sq * 0.5]} userData={keep}>
              <primitive object={obj} position={[0, top ? -1 : 0, 0]} />
              {caps[i] ? <primitive object={caps[i]!} position={[0, top ? -1 : 0, 0]} /> : null}
            </group>
            {drapes[i] ? <group userData={keep}><primitive object={drapes[i]!} /></group> : null}
          </React.Fragment>
        );
      })}
    </>
  );
};

// ------------------------------------------------------------------ N10 impact motes (flat camera-facing squares, like the game's particles)
const MOTE: Record<string, { cols: string[]; big?: string[]; g: number; up: number }> = {
  berry: { cols: ["#2e5a24", "#3f7230", "#24461c"], big: ["#a3192b", "#c8303b", "#7e1020"], g: 18, up: 1.0 },
  leaf: { cols: ["#3a6b2a", "#2e5a24", "#4f8a36"], g: 10, up: 0.8 },
  hay: { cols: ["#c9a227", "#e0c25a", "#a8801a", "#8f6c16"], g: 9, up: 0.9 },
  splash: { cols: ["#3f76e4", "#9cc3ff", "#ffffff", "#5a8cf0"], g: 16, up: 1.5 },
  dust: { cols: ["#8a7a5c", "#6f6250", "#a39374"], g: 6, up: 0.6 },
};
const moteMats = new Map<string, THREE.MeshBasicMaterial>();
const moteMat = (c: string) => { let m = moteMats.get(c); if (!m) { m = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }); moteMats.set(c, m); } return m; };
const unitPlane = new THREE.PlaneGeometry(1, 1);
const Impacts: React.FC<{ d: ChickFxDir; pose: Pose; actorAt: ActorAt }> = ({ d, pose, actorAt }) => {
  const frame = useMcFrame();
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(...pose.pos), new THREE.Vector3(...pose.look), new THREE.Vector3(0, 1, 0)));
  return (
    <>
      {(d.impacts ?? []).map((s, si) => {
        const t = (frame - s.f) / 30;
        if (t < 0 || t > 1.4) return null;
        const a = anchorAt(s, actorAt, s.f);
        if (!a) return null;
        const M = MOTE[s.kind] ?? MOTE.dust, n = s.n ?? 16, sp0 = s.speed ?? 3, size = s.size ?? 0.12, ground = s.ground ?? a[1];
        const parts: React.ReactNode[] = [];
        for (let i = 0; i < n; i++) {
          const r = (k: number) => rnd(si * 31 + i + 1, k);
          const big = !!M.big && i % 2 === 0;
          const life = 0.75 + r(1) * 0.55;
          if (t > life) continue;
          const ang = r(2) * Math.PI * 2, sp = sp0 * (0.45 + r(3) * 0.75), vy = sp * M.up * (0.6 + r(4) * 0.7) * (big ? 0.8 : 1);
          const vx = Math.cos(ang) * sp * 0.55, vz = Math.sin(ang) * sp * 0.55;
          const g = big ? M.g * 1.2 : M.g;
          // leaves and straw flutter down slower (air drag) than berries / drops
          const drag = big || s.kind === "splash" ? 1 : 0.55;
          const tt = drag < 1 ? (1 - Math.exp(-t * 3)) / 3 * 1.6 : t;
          let y = a[1] + vy * tt - 0.5 * g * t * t * drag;
          if (y < ground + 0.02) y = ground + 0.02;
          const flutter = drag < 1 ? Math.sin(t * 9 + i) * 0.08 : 0;
          const sz = size * (big ? 1.9 : 0.7 + r(5) * 0.6) * (1 - c01((t - life * 0.7) / (life * 0.3)));
          if (sz <= 0.005) continue;
          const cols = big ? M.big! : M.cols;
          parts.push(<mesh key={i} geometry={unitPlane} material={moteMat(cols[i % cols.length])} position={[a[0] + vx * tt + flutter, y, a[2] + vz * tt]} quaternion={q} scale={[sz, sz, sz]} renderOrder={30} />);
        }
        return <group key={si} userData={s.keep ? { raidKeep: 1 } : {}}>{parts}</group>;
      })}
    </>
  );
};

// ------------------------------------------------------------------ the 3D layer
export const ChickScene: React.FC<{ d?: ShotDirection; top: Top; lw: LoadedWorld; ct: ChickTex; pose: Pose; actorAt: ActorAt; shotStart: number }> = ({ d, top, lw, ct, pose, actorAt, shotStart }) => {
  const frame = useMcFrame();
  const cs = cloudSpecOf(d, top);
  const ticks = (f: number) => ticksAt(d, top, shotStart, f);
  const time = chickTime(d, top, shotStart, frame);
  const sunSpec = d?.sun ? (typeof d.sun === "object" ? d.sun : {}) : null;
  // clouds take the daylight: white by day, greyer and warmer when the sun is low
  const tint = time ? (() => { const e = sunDirAt(time.ticks, time.tilt)[1]; const k = smooth((0.35 - e) / 0.45); return "#" + new THREE.Color("#ffffff").lerp(new THREE.Color("#e8b8a0"), 0.5 * k).multiplyScalar(1 - 0.75 * smooth((0.05 - e) / 0.25)).getHexString(); })() : "#ffffff";
  return (
    <>
      {cs && ct.clouds && <Clouds s={cs} mask={ct.clouds} ticks={ticks} actorAt={actorAt} tint={tint} />}
      {cs?.puffs?.length ? <CloudPuffs s={cs} actorAt={actorAt} /> : null}
      {sunSpec && ct.sun && time && <Sun tex={ct.sun} dir={sunDirAt(time.ticks, time.tilt)} pose={pose} size={sunSpec.size ?? 60} dist={sunSpec.dist ?? 300} />}
      {d?.cellGlints?.length ? <CellGlints d={d} pose={pose} /> : null}
      {d?.shakes?.length ? <Shakes d={d} lw={lw} ct={ct} /> : null}
      {d?.impacts?.length ? <Impacts d={d} pose={pose} actorAt={actorAt} /> : null}
    </>
  );
};

// ------------------------------------------------------------------ the picture layer (DOM)
const PX = { imageRendering: "pixelated" as const };
const pt = (pose: Pose, p: V3) => { const q = project(pose, p); return q.depth > 0.05 ? q : null; };
const fade = (f: number, a: number, inLen: number, out: number | undefined, outLen: number) => Math.min(c01((f - a) / Math.max(0.001, inLen)), out === undefined ? 1 : 1 - c01((f - out) / outLen));
/** a blocky arrow pointing +x, base at 0 (px units), as an SVG polygon */
const arrowPts = (len: number, w: number) => {
  const hw = w / 2, hl = Math.min(len * 0.5, w * 1.25), hh = w * 1.15;
  return [[0, -hw], [len - hl, -hw], [len - hl, -hh], [len, 0], [len - hl, hh], [len - hl, hw], [0, hw]].map((p) => p.join(",")).join(" ");
};

export const ChickMarks: React.FC<{ d?: ShotDirection; top: Top; f: number; pose: Pose; actorAt: ActorAt; facingAt: (id: string, f: number) => number; ct: ChickTex; shotStart: number }> = ({ d, top, f, pose, actorAt, facingAt, ct, shotStart }) => {
  if (!d) return null;
  const svg: React.ReactNode[] = [], imgs: React.ReactNode[] = [];
  let flash = 0;
  // ---- N4 knockback rings
  (d.knockRings ?? []).forEach((s, si) => {
    const n = s.n ?? 6, every = s.every ?? 2, len = s.len ?? 12;
    if (f < s.f || f > s.f + (n - 1) * every + len) return;
    let cx: number, cy: number;
    if (s.centre) { cx = s.centre[0] * W; cy = s.centre[1] * H; } else {
      const a = anchorAt(s, actorAt, f); const q = a ? pt(pose, a) : null;
      if (!q) return; cx = q.x; cy = q.y;
    }
    const r0 = s.r0 ?? 30, r1 = s.r1 ?? 1400, w0 = s.width ?? 10, sq = s.squash ?? 1;
    for (let i = 0; i < n; i++) {
      const u = (f - s.f - i * every) / len;
      if (u < 0 || u > 1) continue;
      const r = r0 * Math.pow(r1 / r0, u ** 1.25);
      const o = c01(u / 0.08) * (1 - u) ** 0.9;
      const w = Math.min(90, w0 * Math.sqrt(r / r0));
      svg.push(<ellipse key={`kr${si}-${i}`} cx={cx} cy={cy} rx={r} ry={r * sq} fill="none" stroke="rgba(0,0,0,0.28)" strokeWidth={w + 6} opacity={o} />);
      svg.push(<ellipse key={`kw${si}-${i}`} cx={cx} cy={cy} rx={r} ry={r * sq} fill="none" stroke={s.color ?? "#ffffff"} strokeWidth={w} opacity={o} />);
    }
  });
  // ---- N7 reach circles on the ground
  (d.reach ?? []).forEach((s, si) => {
    if (f < s.f) return;
    const grow = s.grow ?? 14, k = backOut(c01((f - s.f) / grow), 1.4), o = fade(f, s.f, 3, s.out, 6);
    if (o <= 0.002 || k <= 0.001) return;
    const per = s.pulse ?? 24, ph = per ? ((f - s.f - grow) / per) : 0, pk = per && f > s.f + grow ? Math.sin(ph * Math.PI * 2) : 0;
    const ring = (rr: number) => {
      const pts: string[] = [];
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2, q = pt(pose, [s.centre[0] + Math.cos(a) * rr, s.centre[1] + 0.05, s.centre[2] + Math.sin(a) * rr]);
        if (q) pts.push(`${q.x.toFixed(1)},${q.y.toFixed(1)}`);
      }
      return pts.join(" ");
    };
    const main = ring(s.r * k), w = (s.width ?? 8) * (1 + 0.18 * pk);
    svg.push(<polygon key={`rf${si}`} points={main} fill={s.color ?? "#ffffff"} fillOpacity={(s.fill ?? 0.1) * (1 + 0.4 * pk) * o} stroke="none" />);
    svg.push(<polygon key={`rd${si}`} points={main} fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth={w + 8} opacity={o} strokeLinejoin="round" />);
    svg.push(<polygon key={`rw${si}`} points={main} fill="none" stroke={s.color ?? "#ffffff"} strokeWidth={w} opacity={o * (0.88 + 0.12 * pk)} strokeLinejoin="round" />);
    // an echo ring leaves the rim on each pulse
    if (per && f > s.f + grow) {
      const e = ph - Math.floor(ph);
      svg.push(<polygon key={`re${si}`} points={ring(s.r * (1 + 0.07 * e))} fill="none" stroke={s.color ?? "#ffffff"} strokeWidth={w * 0.5} opacity={o * 0.55 * (1 - e)} />);
    }
  });
  // ---- N7 dotted lines with a ghost marker head
  (d.dots ?? []).forEach((s, si) => {
    if (f < s.f0) return;
    const o = fade(f, s.f0, 2, s.out, 6);
    if (o <= 0.002) return;
    const lift = s.lift ?? 0.2, up = (p: V3): V3 => [p[0], p[1] + lift, p[2]];
    const fromW = s.fromActor ? actorAt(s.fromActor, f) : s.from;
    const S = s.fromPx ? { x: s.fromPx[0] * W, y: s.fromPx[1] * H } : fromW ? pt(pose, up(fromW)) : null;
    const P = pt(pose, up(s.stop ?? s.to)), T = pt(pose, up(s.to));
    if (!S || !P) return;
    const prog = smooth((f - s.f0) / Math.max(1, s.f1 - s.f0));
    const hx = lerp(S.x, P.x, prog), hy = lerp(S.y, P.y, prog), L = Math.hypot(hx - S.x, hy - S.y);
    const gap = s.gap ?? 34, dot = s.dot ?? 12, col = s.color ?? "#ffffff";
    const ux = (P.x - S.x) / (Math.hypot(P.x - S.x, P.y - S.y) || 1), uy = (P.y - S.y) / (Math.hypot(P.x - S.x, P.y - S.y) || 1);
    const headPx = s.head ?? 84;
    for (let t = gap * 0.5; t < L - headPx * 0.35; t += gap) {
      const x = S.x + ux * t, y = S.y + uy * t;
      svg.push(<rect key={`d${si}-${t}`} x={x - dot / 2 - 3} y={y - dot / 2 - 3} width={dot + 6} height={dot + 6} fill="rgba(0,0,0,0.3)" opacity={o} />);
      svg.push(<rect key={`D${si}-${t}`} x={x - dot / 2} y={y - dot / 2} width={dot} height={dot} fill={col} opacity={o} />);
    }
    // the unreachable rest, faint
    if (s.rest && T && f >= s.f1) {
      const L2 = Math.hypot(T.x - P.x, T.y - P.y), vx = (T.x - P.x) / (L2 || 1), vy = (T.y - P.y) / (L2 || 1), ro = o * s.rest * c01((f - s.f1) / 6);
      for (let t = gap; t < L2; t += gap) svg.push(<rect key={`r${si}-${t}`} x={P.x + vx * t - dot / 2} y={P.y + vy * t - dot / 2} width={dot} height={dot} fill={col} opacity={ro} />);
    }
    if (headPx > 0 && ct.url["map/player"]) {
      const pu = s.puff !== undefined ? (f - s.puff) / 7 : -1;
      if (pu < 1) {
        const ang = (Math.atan2(ux, -uy) * 180) / Math.PI, bob = f >= s.f1 ? Math.sin((f - s.f1) / 3) * 3 : 0;
        const sc = pu >= 0 ? 1 + 0.7 * pu : 1, ho = o * (pu >= 0 ? 1 - pu : 1) * 0.62;
        imgs.push(<Img key={`h${si}`} src={ct.url["map/player"]} style={{ ...PX, position: "absolute", left: hx - (headPx * sc) / 2 + ux * bob, top: hy - (headPx * sc) / 2 + uy * bob, width: headPx * sc, height: headPx * sc, opacity: ho, transform: `rotate(${ang}deg)` }} />);
      }
      if (pu >= 0 && pu < 1.6) puffAt(svg, `hp${si}`, P.x, P.y, pu / 1.6, headPx * 0.6, si);
    }
  });
  // ---- N7 map player marker swapped in for an actor
  (d.markers ?? []).forEach((s, si) => {
    if (f < s.f) return;
    const feet = actorAt(s.actor, f);
    const q = feet ? pt(pose, [feet[0], feet[1] + 0.9, feet[2]]) : null;
    if (!feet || !q) return;
    const inK = backOut(c01((f - s.f) / 5), 2.2), outK = s.out === undefined ? 1 : 1 - c01((f - s.out) / 4);
    const sc = inK * outK;
    if (sc <= 0.002) return;
    const yaw = s.yaw ?? facingAt(s.actor, f), fw = yawFwd(yaw);
    const q2 = pt(pose, [feet[0] + fw[0] * 2, feet[1] + 0.9, feet[2] + fw[2] * 2]);
    const ang = q2 ? (Math.atan2(q2.x - q.x, -(q2.y - q.y)) * 180) / Math.PI : 0;
    const px = s.px ?? 96;
    if (f - s.f < 8) puffAt(svg, `mp${si}`, q.x, q.y, (f - s.f) / 8, px * 0.7, si + 5);
    if (ct.url["map/player"]) imgs.push(<Img key={`m${si}`} src={ct.url["map/player"]} style={{ ...PX, position: "absolute", left: q.x - px / 2, top: q.y - px / 2, width: px, height: px, transform: `rotate(${ang}deg) scale(${sc})`, filter: "drop-shadow(0 0 3px rgba(0,0,0,0.5))" }} />);
  });
  // ---- N7 pulsing arrows
  (d.pointers ?? []).forEach((s, si) => {
    if (f < s.f) return;
    const o = fade(f, s.f, 3, s.out, 5);
    if (o <= 0.002) return;
    const a = anchorAt(s, actorAt, f), q = a ? pt(pose, a) : null;
    if (!a || !q) return;
    const per = s.pulse ?? 14, gap = s.gap ?? 70, len = s.len ?? 90, pop = backOut(c01((f - s.f) / 5), 2);
    s.dirs.forEach((dr, di) => {
      let ux = 0, uy = 0;
      if (typeof dr === "number") {
        const fw = yawFwd(dr), q2 = pt(pose, [a[0] + fw[0] * 3, a[1], a[2] + fw[2] * 3]);
        if (!q2) return; const l = Math.hypot(q2.x - q.x, q2.y - q.y) || 1; ux = (q2.x - q.x) / l; uy = (q2.y - q.y) / l;
      } else { ux = dr === "left" ? -1 : dr === "right" ? 1 : 0; uy = dr === "up" ? -1 : dr === "down" ? 1 : 0; }
      const ang = (Math.atan2(uy, ux) * 180) / Math.PI;
      for (let c = 0; c < 2; c++) {
        const p = (((f - s.f) / per + c * 0.5) % 1 + 1) % 1;
        const off = (gap + 34 * p) * pop, ao = o * Math.sin(Math.PI * p);
        const x = q.x + ux * off, y = q.y + uy * off;
        svg.push(<polygon key={`p${si}-${di}-${c}`} points={arrowPts(len * pop, 26)} transform={`translate(${x},${y}) rotate(${ang})`} fill={s.color ?? "#ffffff"} stroke="rgba(0,0,0,0.45)" strokeWidth={6} paintOrder="stroke" strokeLinejoin="miter" opacity={ao} />);
      }
    });
  });
  // ---- N7 red X
  (d.crosses ?? []).forEach((s, si) => {
    if (f < s.f) return;
    const a = anchorAt(s, actorAt, f), q = a ? pt(pose, a) : null;
    if (!q || !ct.url["map/red_x"]) return;
    const sc = backOut(c01((f - s.f) / 6), 2.4) * (s.out === undefined ? 1 : 1 - c01((f - s.out) / 4));
    if (sc <= 0.002) return;
    const px = s.px ?? 80, rot = 12 * (1 - c01((f - s.f) / 6));
    imgs.push(<Img key={`x${si}`} src={ct.url["map/red_x"]} style={{ ...PX, position: "absolute", left: q.x - px / 2, top: q.y - px / 2, width: px, height: px, transform: `rotate(${rot}deg) scale(${sc})`, filter: "drop-shadow(0 0 4px rgba(0,0,0,0.45))" }} />);
  });
  // ---- N6 punch-through flash + the haze inside a cloud
  const cs = cloudSpecOf(d, top);
  for (const p of cs?.puffs ?? []) { const u = f - p.f; if (u >= 0 && u < 3) flash = Math.max(flash, (p.flash ?? 0.9) * (1 - u / 3)); }
  const inside = cs && ct.clouds ? inCloud(cs, ct.clouds, (x) => ticksAt(d, top, shotStart, x), actorAt, f, pose.pos) : false;
  if (!svg.length && !imgs.length && flash <= 0 && !inside) return null;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {inside && <AbsoluteFill style={{ background: "rgba(240,244,255,0.82)" }} />}
      {svg.length ? <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}>{svg}</svg> : null}
      {imgs}
      {flash > 0 && <AbsoluteFill style={{ background: "#ffffff", opacity: flash }} />}
    </AbsoluteFill>
  );
};

/** a small white pop: an expanding ring and six square bits flying out (u 0..1) */
const puffAt = (svg: React.ReactNode[], key: string, x: number, y: number, u: number, r: number, seed: number) => {
  if (u < 0 || u > 1) return;
  const o = (1 - u) ** 1.2;
  svg.push(<circle key={`${key}c`} cx={x} cy={y} r={r * (0.4 + 0.9 * u)} fill="none" stroke="#ffffff" strokeWidth={8 * (1 - u) + 2} opacity={o} />);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rnd(seed, i) * 0.6, d = r * (0.5 + 1.1 * u), s = 12 * (1 - u) + 3;
    svg.push(<rect key={`${key}b${i}`} x={x + Math.cos(a) * d - s / 2} y={y + Math.sin(a) * d - s / 2} width={s} height={s} fill="#ffffff" opacity={o} />);
  }
};
