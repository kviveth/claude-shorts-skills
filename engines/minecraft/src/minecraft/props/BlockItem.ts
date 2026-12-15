// mc-thunder R11: block items held the game's way (the block model, not a flat sprite): cobblestone (a full cube) and
// the lightning rod (block/lightning_rod.json: a 4x4x4 head on a 2x12x2 rod, per-face UVs). Pixel units, y up, centred
// on the 16 px model cube (the frame HandItems' `displayed` and FirstPerson's wrist expect).
import * as THREE from "three";
import type { Display } from "./HandItems";

type Uv = [number, number, number, number];
type El = { from: [number, number, number]; to: [number, number, number]; faces: Partial<Record<"east" | "west" | "up" | "down" | "south" | "north", Uv>> };

const FULL: Uv = [0, 0, 16, 16];
const MODELS: Record<string, El[]> = {
  "block/cobblestone": [{ from: [0, 0, 0], to: [16, 16, 16], faces: { east: FULL, west: FULL, up: FULL, down: FULL, south: FULL, north: FULL } }],
  // mc-tinted B1: a translucent full cube (see TRANSLUCENT below)
  "block/tinted_glass": [{ from: [0, 0, 0], to: [16, 16, 16], faces: { east: FULL, west: FULL, up: FULL, down: FULL, south: FULL, north: FULL } }],
  "block/lightning_rod": [
    { from: [6, 12, 6], to: [10, 16, 10], faces: { north: [0, 0, 4, 4], south: [0, 0, 4, 4], west: [0, 0, 4, 4], east: [0, 0, 4, 4], down: [0, 0, 4, 4], up: [4, 4, 0, 0] } },
    { from: [7, 0, 7], to: [9, 12, 9], faces: { north: [0, 4, 2, 16], south: [0, 4, 2, 16], west: [0, 4, 2, 16], east: [0, 4, 2, 16], down: [0, 4, 2, 6] } },
  ],
};
/** the vanilla third-person (right hand) displays of these block items */
export const BLOCK_DISPLAY: Record<string, Display> = {
  "block/cobblestone": { r: [75, 45, 0], t: [0, 2.5, 0], s: 0.375 },
  "block/lightning_rod": { r: [0, 0, 0], t: [0, 2, 0.5], s: 0.4 },
  "block/tinted_glass": { r: [75, 45, 0], t: [0, 2.5, 0], s: 0.375 },
};
const TRANSLUCENT = new Set(["block/tinted_glass"]);
export const isBlockItem = (key: string | undefined | null) => !!key && key in MODELS;

// BoxGeometry face order: +x east, -x west, +y up, -y down, +z south, -z north
const ORDER = ["east", "west", "up", "down", "south", "north"] as const;

/** the block item's mesh (null for a key that is not a known block item) */
export const blockItem = (key: string, tex: THREE.Texture): THREE.Group | null => {
  const els = MODELS[key];
  if (!els) return null;
  const g = new THREE.Group();
  // mc-tinted B1: translucent block items blend over what is behind them (the texture's own alpha, no depth write)
  // B1c: the game blends in display (sRGB) space, we blend in linear light, so the texture alpha (fill 0.43, frame
  // 0.78) barely dimmed the scene. Alpha is lifted (1 - (1 - a)^1.4) and the cube draws its back faces, then its
  // front faces (renderOrder, a convex cube needs no other sort): through both layers the scene keeps ~20 % linear
  // light (~45-50 % displayed), the dark frame edges show on all sides.
  const tl = TRANSLUCENT.has(key);
  const lift = (m: THREE.MeshLambertMaterial) => {
    m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", "#include <map_fragment>\n  diffuseColor.a = 1.0 - pow(1.0 - clamp(diffuseColor.a, 0.0, 1.0), 1.4);"); };
    m.customProgramCacheKey = () => "blockitem-tinted-b1c";
    return m;
  };
  const mat = tl ? lift(new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.FrontSide }))
    : new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.1 });
  const back = tl ? lift(new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.BackSide })) : null;
  for (const e of els) {
    const s = [e.to[0] - e.from[0], e.to[1] - e.from[1], e.to[2] - e.from[2]];
    const geo = new THREE.BoxGeometry(s[0], s[1], s[2]);
    const uv = geo.getAttribute("uv") as THREE.BufferAttribute, idx = geo.getIndex()!;
    const keep: number[] = [];
    ORDER.forEach((name, fi) => {
      const r = e.faces[name];
      for (let v = 0; v < 4; v++) {
        const i = fi * 4 + v, U = uv.getX(i), V = uv.getY(i);
        if (r) uv.setXY(i, (r[0] + U * (r[2] - r[0])) / 16, 1 - (r[1] + (1 - V) * (r[3] - r[1])) / 16);
      }
      if (r) for (let k = 0; k < 6; k++) keep.push(idx.getX(fi * 6 + k));
    });
    geo.setIndex(keep); geo.clearGroups();
    const at = new THREE.Vector3((e.from[0] + e.to[0]) / 2 - 8, (e.from[1] + e.to[1]) / 2 - 8, (e.from[2] + e.to[2]) / 2 - 8);
    if (back) { const b = new THREE.Mesh(geo, back); b.position.copy(at); b.renderOrder = 1; g.add(b); }
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(at); if (back) m.renderOrder = 2;
    g.add(m);
  }
  return g;
};
