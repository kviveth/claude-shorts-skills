// mc-joaquin R1: vanilla-style armor on a humanoid (player) model, as extra boxes on the posed parts.
// HumanoidArmorModel: the outer layer (equipment/humanoid, 64x32) inflated 1 px for helmet, chestplate (+ arms) and
// boots; the inner layer (equipment/humanoid_leggings) inflated 0.5 px for the leggings (body + legs). Leather is dyed
// (default vanilla brown #a06540) with its untinted overlay on top. Arms and legs bend at the elbow / knee: their armor is
// a SkinnedMesh bound to the same three bones as the part (Mob.tsx buildMob). Without the staged textures every piece is
// a flat-colour box. The enchant glint is an additive copy of a piece: a purple stripe texture sliding over it, masked
// by the armor's own alpha. Everything is cached on the part groups and only toggled per frame (Actors.tsx syncs it).
import * as THREE from "three";
import { geometryOf, depthMaterial } from "./boxMesh";
import type { Cube } from "./models";
import type { Bend } from "./Mob";

export type ArmorTier = "leather" | "iron" | "diamond" | "netherite";
export type ArmorPiece = "helmet" | "chest" | "legs" | "boots";
export const ARMOR_PIECES: ArmorPiece[] = ["helmet", "chest", "legs", "boots"];
/** the armor on one mob this frame (McShort -> MobCue.armor) */
export type ArmorCue = {
  tier: ArmorTier; pieces: ArmorPiece[]; dye?: string;
  /** glint strength 0..1 per piece and the sweep phase (stripe offset), colour */
  glint?: Partial<Record<ArmorPiece, number>>; phase?: number; glintColor?: string;
  /** the shared fx textures (fxTextures.ts) */
  tex: Record<string, THREE.Texture>;
  /** itw-04 R6: boots drawn this much bigger about the foot (default 1), heel flop 0..1 (default 0), one boot hidden */
  bootScale?: number; flop?: number; bootHide?: "r" | "l";
  /** itw-04 R6: leather dye multiplied in sRGB and levelled to the dye (true tan, not the linear-space maroon); the flop also on scale 1 */
  exactDye?: boolean;
};

const FLAT: Record<ArmorTier, string> = { leather: "#a06540", iron: "#d8d8d8", diamond: "#4fe0d8", netherite: "#4a4446" };
const c = (u: number, v: number, o: [number, number, number], s: [number, number, number], g: number, mirror = false): Cube => ({ uv: [u, v], o, s, g, mirror });

/** the boxes per piece: [part name, cubes, outer layer?] (part space, px, y down as models.ts) */
const PIECE_BOXES: Record<ArmorPiece, [string, Cube[], boolean][]> = {
  helmet: [["head", [c(0, 0, [-4, -8, -4], [8, 8, 8], 1)], true]],
  chest: [["body", [c(16, 16, [-4, 0, -2], [8, 12, 4], 1)], true], ["right_arm", [c(40, 16, [-3, -2, -2], [4, 12, 4], 1)], true], ["left_arm", [c(40, 16, [-1, -2, -2], [4, 12, 4], 1, true)], true]],
  legs: [["body", [c(16, 16, [-4, 0, -2], [8, 12, 4], 0.5)], false], ["right_leg", [c(0, 16, [-2, 0, -2], [4, 12, 4], 0.5)], false], ["left_leg", [c(0, 16, [-2, 0, -2], [4, 12, 4], 0.5, true)], false]],
  boots: [["right_leg", [c(0, 16, [-2, 0, -2], [4, 12, 4], 1)], true], ["left_leg", [c(0, 16, [-2, 0, -2], [4, 12, 4], 1, true)], true]],
};

const texCache = new Map<string, THREE.Texture | null>();
/** the armor texture for a tier / layer (leather dyed + overlay), or null without staged textures */
const armorTex = (tier: ArmorTier, outer: boolean, dye: string, tex: Record<string, THREE.Texture>, exact = false): THREE.Texture | null => {
  const key = `${tier}|${outer}|${tier === "leather" ? dye : ""}|${Object.keys(tex).length}${exact ? "|x" : ""}`;
  if (texCache.has(key)) return texCache.get(key)!;
  const dir = outer ? "humanoid" : "humanoid_leggings";
  const base = tex[`entity/equipment/${dir}/${tier}`];
  let out: THREE.Texture | null = base ?? null;
  if (base && tier === "leather") {
    const img = base.image as HTMLImageElement, ov = tex[`entity/equipment/${dir}/leather_overlay`]?.image as HTMLImageElement | undefined;
    const cv = document.createElement("canvas"); cv.width = img.width; cv.height = img.height;
    const g = cv.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height), col = new THREE.Color(dye);
    if (exact) {
      // itw-04: the dye in sRGB (THREE.Color is linear), the base's mean grey levelled to 1 so the boots read as the dye
      const h = parseInt(dye.replace("#", ""), 16), sr = ((h >> 16) & 255) / 255, sg = ((h >> 8) & 255) / 255, sb = (h & 255) / 255;
      let sum = 0, n = 0;
      for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] > 25) { sum += (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 765; n++; }
      const lift = Math.min(1.8, n ? 1 / Math.max(0.3, sum / n) : 1);
      for (let i = 0; i < d.data.length; i += 4) { d.data[i] *= sr * lift; d.data[i + 1] *= sg * lift; d.data[i + 2] *= sb * lift; }
    } else for (let i = 0; i < d.data.length; i += 4) { d.data[i] *= col.r; d.data[i + 1] *= col.g; d.data[i + 2] *= col.b; }
    g.putImageData(d, 0, 0);
    if (ov) g.drawImage(ov, 0, 0);
    const t = new THREE.CanvasTexture(cv);
    t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace;
    out = t;
  }
  texCache.set(key, out);
  return out;
};

/** the armor's alpha as a green-channel alpha map (the glint shows only where the armor has pixels) */
const maskCache = new Map<THREE.Texture, THREE.Texture>();
const alphaMask = (t: THREE.Texture) => {
  let m = maskCache.get(t);
  if (m) return m;
  const img = t.image as HTMLImageElement | HTMLCanvasElement;
  const cv = document.createElement("canvas"); cv.width = img.width; cv.height = img.height;
  const g = cv.getContext("2d")!; g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, cv.width, cv.height);
  for (let i = 0; i < d.data.length; i += 4) { const a = d.data[i + 3] > 25 ? 255 : 0; d.data[i] = d.data[i + 1] = d.data[i + 2] = a; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0);
  m = new THREE.CanvasTexture(cv);
  m.magFilter = THREE.NearestFilter; m.minFilter = THREE.NearestFilter; m.generateMipmaps = false;
  maskCache.set(t, m);
  return m;
};
/** diagonal purple glint stripes (the vanilla enchant glint look), tiled */
let stripeImg: HTMLCanvasElement | null = null;
const stripeCanvas = () => {
  if (stripeImg) return stripeImg;
  const cv = document.createElement("canvas"); cv.width = cv.height = 64;
  const g = cv.getContext("2d")!;
  const d = g.createImageData(64, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const s = ((x + y) % 64) / 64, band = Math.max(0, 1 - Math.abs(s - 0.5) / 0.18), soft = Math.max(0, 1 - Math.abs(((x * 2 + y) % 64) / 64 - 0.3) / 0.12) * 0.45;
    const v = Math.min(1, band + soft), i = (y * 64 + x) * 4;
    d.data[i] = 255 * v; d.data[i + 1] = 255 * v; d.data[i + 2] = 255 * v; d.data[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  stripeImg = cv;
  return cv;
};

type Built = { piece: ArmorPiece; key: string; mesh: THREE.Mesh; glint: THREE.Mesh; stripes: THREE.Texture; pn?: string; flop?: { value: number } };

const bindBend = (grp: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
  const b = grp.userData.bend as Bend | undefined;
  if (!b) return new THREE.Mesh(geo, mat);
  const root = b.mid.parent as THREE.Bone, inv = new THREE.Matrix4().makeTranslation(0, -b.at, 0);
  const sm = new THREE.SkinnedMesh(geo, mat);
  sm.bind(new THREE.Skeleton([root, b.mid, b.low], [new THREE.Matrix4(), inv, inv.clone()]), new THREE.Matrix4());
  sm.frustumCulled = false;
  return sm;
};

/** itw-04 R6: the boot geometry scaled k about the foot (part space y down: the sole at y 12, centred on x z) */
const scaleBoot = (geo: THREE.BufferGeometry, k: number) => { if (k !== 1) { geo.translate(0, -12, 0); geo.scale(k, k, k); geo.translate(0, 12, 0); } return geo; };
/** the heel flop: a uniform offset (px, + = down the leg, off the heel) on the boot's vertices before skinning */
const addFlop = (mat: THREE.Material, u: { value: number }) => {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFlop = u;
    sh.vertexShader = "uniform float uFlop;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  transformed.y += uFlop; transformed.z += uFlop * 0.35;");
  };
  mat.customProgramCacheKey = () => "bootFlop";
};
/** itw-04 R6: the worn boots as a plain 3D prop (same boxes and dyed texture as worn; sole at y 0, px -> blocks) */
export const bootPropMeshes = (dye: string, tex: Record<string, THREE.Texture>, pair = true, k = 1): THREE.Group => {
  const g = new THREE.Group();
  for (const [pn, cubes, outer] of PIECE_BOXES.boots) {
    if (!pair && pn === "left_leg") continue;
    const t = armorTex("leather", outer, dye, tex, true);
    const geo = scaleBoot(geometryOf(cubes, 64, 32), k);
    // keep the boot's lower half (the texture's empty top is cut by alphaTest); flip y down -> up, sole on y 0
    const mat = t ? new THREE.MeshLambertMaterial({ map: t, alphaTest: 0.1, side: THREE.DoubleSide }) : new THREE.MeshLambertMaterial({ color: dye });
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    const w = new THREE.Group();
    w.add(m); m.position.set(0, -12, 0);
    w.rotation.x = Math.PI; w.scale.setScalar(1 / 16);
    w.position.x = pair ? ((pn === "right_leg" ? -1.9 : 1.9) * k) / 16 : 0;
    g.add(w);
  }
  return g;
};
const buildPiece = (parts: Map<string, THREE.Group>, tier: ArmorTier, piece: ArmorPiece, dye: string, tex: Record<string, THREE.Texture>, bootK = 1, exact = false): Built[] => {
  const out: Built[] = [];
  for (const [pn, cubes, outer] of PIECE_BOXES[piece]) {
    const grp = parts.get(pn);
    if (!grp) continue;
    const t = armorTex(tier, outer, dye, tex, exact);
    const bend = (grp.userData.bend as Bend | undefined)?.at;
    const geo = piece === "boots" ? scaleBoot(geometryOf(cubes, 64, 32, bend), bootK) : geometryOf(cubes, 64, 32, bend);
    const mat = t ? new THREE.MeshLambertMaterial({ map: t, alphaTest: 0.1, side: THREE.DoubleSide })
      : new THREE.MeshLambertMaterial({ color: tier === "leather" ? dye : FLAT[tier] });
    // armor is drawn a hair in front of the skin's outer layer (vanilla inflates more than the jacket's 0.25 px)
    mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -1;
    const flop = piece === "boots" && (bootK !== 1 || exact) ? { value: 0 } : undefined;
    if (flop) addFlop(mat, flop);
    const mesh = bindBend(grp, geo, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    if (t) mesh.customDepthMaterial = depthMaterial(t);
    const stripes = new THREE.CanvasTexture(stripeCanvas());
    stripes.wrapS = stripes.wrapT = THREE.RepeatWrapping; stripes.repeat.set(2, 2);
    const gm = new THREE.MeshBasicMaterial({ map: stripes, alphaMap: t ? alphaMask(t) : null, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, depthFunc: THREE.LessEqualDepth, color: "#9a5cff", opacity: 0, side: THREE.DoubleSide });
    gm.polygonOffset = true; gm.polygonOffsetFactor = -2; gm.polygonOffsetUnits = -2;
    gm.userData.item = true;
    const glint = bindBend(grp, geo, gm);
    glint.visible = false; glint.renderOrder = 2;
    grp.add(mesh); grp.add(glint);
    out.push({ piece, key: `${tier}|${dye}`, mesh, glint, stripes, pn, flop });
  }
  return out;
};

/** show this frame's armor on a posed humanoid (parts from Mob onParts); null = none. Cached per tier on the parts map. */
export const syncArmor = (parts: Map<string, THREE.Group> | null, cue: ArmorCue | null | undefined) => {
  if (!parts) return;
  const store = ((parts as unknown as { _armor?: Map<string, Built[]> })._armor ??= new Map<string, Built[]>());
  const dye = cue?.dye ?? "#a06540";
  const bk = cue?.bootScale ?? 1, ex = !!cue?.exactDye, pk = (p: ArmorPiece) => `${cue!.tier}|${dye}|${p}${p === "boots" && bk !== 1 ? `|${bk}` : ""}${ex ? "|x" : ""}`;
  const want = new Set(cue ? cue.pieces.map(pk) : []);
  if (cue) for (const p of cue.pieces) {
    const k = pk(p);
    if (!store.has(k)) store.set(k, buildPiece(parts, cue.tier, p, dye, cue.tex, p === "boots" ? bk : 1, ex));
  }
  for (const [k, list] of store) {
    const on = want.has(k);
    for (const b of list) {
      b.mesh.visible = on && !(b.piece === "boots" && cue?.bootHide && b.pn === (cue.bootHide === "r" ? "right_leg" : "left_leg"));
      // itw-04 heel flop: the boot lags off the heel while that leg swings back (vanilla + rx = the foot back)
      if (b.flop) { const rx = parts.get(b.pn ?? "")?.rotation.x ?? 0; b.flop.value = 1.28 * (cue?.flop ?? 0) * Math.max(0, Math.min(1, (rx - 0.05) / 0.35)); }
      const g = on ? cue?.glint?.[b.piece] ?? 0 : 0;
      b.glint.visible = g > 0.01;
      if (g > 0.01) {
        const m = b.glint.material as THREE.MeshBasicMaterial;
        m.opacity = Math.min(1, g) * 0.9;
        m.color.set(cue?.glintColor ?? "#9a5cff");
        b.stripes.offset.set(-(cue?.phase ?? 0), (cue?.phase ?? 0) * 0.5);
      }
    }
  }
};

/** the enchant glint on any object (a held pick or sword): an additive stripe copy of every textured mesh, masked by its
 *  texture's alpha, cached on the mesh; k 0 hides it */
export const syncObjectGlint = (obj: THREE.Object3D | null | undefined, k: number, phase: number, color = "#9a5cff") => {
  if (!obj) return;
  const meshes: THREE.Mesh[] = [];
  obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.userData.isGlint) meshes.push(m); });
  for (const m of meshes) {
    let g = m.userData.glint as THREE.Mesh | undefined;
    if (!g) {
      if (k <= 0.01) continue;
      const src = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshBasicMaterial;
      const stripes = new THREE.CanvasTexture(stripeCanvas());
      stripes.wrapS = stripes.wrapT = THREE.RepeatWrapping; stripes.repeat.set(1.5, 1.5);
      const gm = new THREE.MeshBasicMaterial({ map: stripes, alphaMap: src?.map ? alphaMask(src.map) : null, transparent: true, blending: THREE.AdditiveBlending,
        depthWrite: false, depthFunc: THREE.LessEqualDepth, color, opacity: 0, side: THREE.DoubleSide });
      gm.userData.item = true;
      g = m instanceof THREE.SkinnedMesh ? bindLike(m, gm) : new THREE.Mesh(m.geometry, gm);
      g.userData.isGlint = true; g.renderOrder = 2;
      m.add(g);
      m.userData.glint = g;
    }
    const gm = g.material as THREE.MeshBasicMaterial;
    g.visible = k > 0.01;
    gm.opacity = Math.min(1, k) * 0.9; gm.color.set(color);
    gm.map!.offset.set(-phase, phase * 0.5);
  }
};
const bindLike = (m: THREE.SkinnedMesh, mat: THREE.Material) => {
  const s = new THREE.SkinnedMesh(m.geometry, mat);
  s.bind(m.skeleton, m.bindMatrix);
  s.frustumCulled = false;
  return s;
};
