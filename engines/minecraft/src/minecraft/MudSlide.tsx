// itw-03 Wave A R3 (fx-mud): the mudslide. ONE mud-sheet mesh lying over the baked gully shell (MudSpec.ground), with
// a churned lumpy tongue-shaped front, boulders / bushes tumbling in the front roll, tilted trees riding the sheet, a
// pile-up against the wall's north face (zStop) with a splash + spatter, then a slump and settle. Pure function of
// the shot-local key frame (seeded per index), so 60 fps steps the same as 30. Gated: only shots with `mud` mount it.
// Field doc + JSON per shot type: projects/itw-03/FX.md "## R3 mudslide". Types: types.ts "Wave A (itw-03) mud".
import React, { useMemo } from "react";
import * as THREE from "three";
import { useMcFrame } from "./mcTime";
import { c01, pixelTex, rnd, smooth } from "./fxCommon";
import type { MudKey, MudSpec, MudTreeSpec } from "./types";

export const hasMud = (d: { mud?: MudSpec } | undefined) => !!d?.mud;

// ------------------------------------------------------------------ keys, noise
const EASE: Record<string, (t: number) => number> = {
  linear: (t) => t,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  in: (t) => t * t * t,
  out: (t) => 1 - Math.pow(1 - t, 3),
};
/** [frame, value, ease?] keys; the segment eases by its END key's ease (default inOut); holds outside */
export const mudKey = (keys: MudKey[] | undefined, f: number, fb: number) => {
  if (!keys?.length) return fb;
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (f < keys[i][0]) {
    const [f0, v0] = keys[i - 1], [f1, v1] = keys[i];
    const e = EASE[keys[i][2] ?? "inOut"] ?? EASE.inOut;
    return v0 + (v1 - v0) * e(c01((f - f0) / (f1 - f0)));
  }
  return keys[keys.length - 1][1];
};
/** smooth 2D value noise 0..1 */
const vn = (x: number, z: number, seed: number) => {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const h = (a: number, b: number) => rnd(a * 7.13 + b * 13.7, seed);
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = h(ix, iz), b = h(ix + 1, iz), c = h(ix, iz + 1), d = h(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
};
/** pile height share after the hit: rise with overshoot (6 f), slump (to 30 f), small settle back (to 46 f) */
const pileK = (t: number) => (t <= 0 ? 0 : t < 6 ? 1.15 * smooth(t / 6) : t < 30 ? 1.15 - 0.29 * smooth((t - 6) / 24) : 0.86 + 0.03 * smooth((t - 30) / 16));

// ------------------------------------------------------------------ textures / materials (16 px per block, nearest)
const canvasTex = (pal: string[], seed: number, pick: (x: number, y: number, r: number) => number) => {
  const c = document.createElement("canvas");
  c.width = c.height = 16;
  const g = c.getContext("2d")!;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const r = rnd(x * 17 + y * 131, seed);
    g.fillStyle = pal[Math.max(0, Math.min(pal.length - 1, Math.floor(pick(x, y, r) * pal.length)))];
    g.fillRect(x, y, 1, 1);
  }
  const t = pixelTex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
};
const MUD_PAL = ["#3b2a1c", "#4a3523", "#57402a", "#644a31", "#715438", "#806043", "#93704e"];
const makeMats = () => ({
  mud: new THREE.MeshStandardMaterial({
    map: canvasTex(MUD_PAL, 3, (x, y, r) => Math.pow(r, 1.25) * 0.85 + 0.15 * rnd(Math.floor(y / 3), 9)),
    vertexColors: true, roughness: 0.26, metalness: 0, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }),
  stone: new THREE.MeshStandardMaterial({ map: canvasTex(["#4a4a47", "#5a5a56", "#6a6a65", "#7a7a74"], 5, (x, y, r) => r), roughness: 0.6 }),
  bush: new THREE.MeshStandardMaterial({ map: canvasTex(["#16300f", "#1f3d16", "#2a4f1d", "#356126"], 7, (x, y, r) => r), roughness: 0.8 }),
  oak: new THREE.MeshStandardMaterial({ map: canvasTex(["#3d2b1a", "#4a3520", "#5b4228", "#6b4f30"], 11, (x, y, r) => 0.55 * rnd(x, 12) + 0.45 * r), roughness: 0.8 }),
  birch: new THREE.MeshStandardMaterial({ map: canvasTex(["#2a2622", "#bdb6a6", "#d2ccbd", "#e2ddd0"], 13, (x, y, r) => (rnd(Math.floor(y / 2) * 3 + (x > 8 ? 1 : 0), 14) < 0.18 ? 0 : 0.25 + 0.75 * r)), roughness: 0.8 }),
  leaves: new THREE.MeshStandardMaterial({ map: canvasTex(["#18301a", "#1f3d16", "#2a4f1d", "#356126"], 17, (x, y, r) => r), roughness: 0.85 }),
  splash: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.3, metalness: 0.05 }),
  spat: new THREE.MeshStandardMaterial({ color: "#3a291c", roughness: 0.3, metalness: 0.05 }),
});

// ------------------------------------------------------------------ static grid (one per spec)
const STEP = 0.5;
type Static = {
  X0: number; zStop: number; zTop: number; nxV: number; nzV: number; n: number;
  vx: Float32Array; vz: Float32Array; gs: Float32Array; gmin: Float32Array; dEdge: Float32Array; cx: Float32Array; hw: Float32Array;
  index: number[]; H: Float32Array;
};
const buildStatic = (sp: MudSpec): Static => {
  const { x0, z0, tops, gully } = sp.ground;
  const nzC = tops.length, nxC = tops[0].length;
  const zStop = sp.zStop ?? 9, zTop = sp.zTop ?? 40;
  const X0 = x0, nxV = nxC * 2 + 1, nzV = Math.round((zTop - zStop) / STEP) + 1, n = nxV * nzV;
  const top = (cx: number, cz: number) => tops[Math.max(0, Math.min(nzC - 1, cz - z0))][Math.max(0, Math.min(nxC - 1, cx - x0))];
  const row = (cz: number) => gully[Math.max(0, Math.min(nzC - 1, cz - z0))];
  const touch = (v: number) => (Math.abs(v - Math.round(v)) < 1e-6 ? [Math.round(v) - 1, Math.round(v)] : [Math.floor(v)]);
  const S: Static = {
    X0, zStop, zTop, nxV, nzV, n, vx: new Float32Array(n), vz: new Float32Array(n), gs: new Float32Array(n), gmin: new Float32Array(n),
    dEdge: new Float32Array(n), cx: new Float32Array(n), hw: new Float32Array(n), index: [], H: new Float32Array(n),
  };
  const gmax = new Float32Array(n);
  for (let j = 0; j < nzV; j++) for (let i = 0; i < nxV; i++) {
    const k = j * nxV + i, x = X0 + i * STEP, z = zStop + j * STEP;
    S.vx[k] = x; S.vz[k] = z;
    const czs = touch(z).filter((c) => c >= z0 && c < z0 + nzC), cxs = touch(x);
    let mx = -1e9, mn = 1e9, de = 1e9, cxx = 0, hww = 1e9;
    let mxIn = -1e9;
    for (const cz of czs.length ? czs : [z0]) {
      const [lo, hi] = row(cz), L = lo, R = hi + 1, d = Math.min(x - L, R - x);
      for (const c of cxs) { const t = top(c, cz); mx = Math.max(mx, t); mn = Math.min(mn, t); if (c >= lo && c <= hi) mxIn = Math.max(mxIn, t); }
      if (d < de) { de = d; cxx = (L + R) / 2; hww = (R - L) / 2; }
    }
    // the sheet lies on the gully cells only: a boundary vertex never takes the shoulder's top
    gmax[k] = mxIn > -1e8 ? mxIn : mx; S.gmin[k] = mn; S.dEdge[k] = de; S.cx[k] = cxx; S.hw[k] = hww;
  }
  // smooth the shell over its steps (never below the real tops: max of blur and the raw max)
  for (let j = 0; j < nzV; j++) for (let i = 0; i < nxV; i++) {
    let s = 0, c = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const jj = j + dj, ii = i + di;
      if (jj < 0 || ii < 0 || jj >= nzV || ii >= nxV || S.dEdge[jj * nxV + ii] < 0) continue;
      s += gmax[jj * nxV + ii]; c++;
    }
    const k = j * nxV + i;
    S.gs[k] = c ? Math.max(gmax[k], s / c) : gmax[k];
  }
  for (let j = 0; j < nzV - 1; j++) for (let i = 0; i < nxV - 1; i++) {
    const a = j * nxV + i, b = a + 1, c = a + nxV, d = c + 1;
    S.index.push(a, c, b, b, c, d);
  }
  return S;
};

// ------------------------------------------------------------------ the frame state + surface
type St = { F: number; F0: number; D: number; s: number; hitT: number; churn: number; pk: number; slump: number; tongue: number; seed: number; P: number; zStop: number; zTop: number };
const stateAt = (sp: MudSpec, f: number): St => {
  const F0 = sp.front[0]?.[1] ?? (sp.zTop ?? 40);
  const F = mudKey(sp.front, f, F0), D = mudKey(sp.depth, f, 0);
  const hitT = sp.hit === undefined ? -1 : f - sp.hit;
  return {
    F, F0, D, s: Math.max(0, F0 - F), hitT, churn: hitT < 0 ? 1 : 0.3 + 0.7 * Math.exp(-hitT / 12), pk: sp.hit === undefined ? 0 : pileK(hitT),
    slump: hitT < 0 ? 1 : 1 - 0.1 * smooth(hitT / 30), tongue: sp.tongue ?? 2.2, seed: sp.seed ?? 1, P: sp.pile ?? 4,
    zStop: sp.zStop ?? 9, zTop: sp.zTop ?? 40,
  };
};
/** world z of the front at x (tongue: the edges lag up-slope; ragged), and how hard it presses on zStop (0..1) */
const frontAt = (st: St, x: number, cx: number, hw: number) => {
  const lx = (x - cx) / hw;
  const raw = st.F + st.tongue * lx * lx + 1.2 * (vn(x * 0.45, st.s * 0.25 + 3.1, st.seed) - 0.5);
  return { zf: Math.max(raw, st.zStop), press: c01((st.zStop + 0.8 - raw) / 1.6) };
};
const surface = (S: Static, st: St, col: Float32Array | null) => {
  const { D, s, churn, seed } = st, Ds = D * st.slump;
  for (let k = 0; k < S.n; k++) {
    const x = S.vx[k], z = S.vz[k];
    let h = S.gmin[k] - 0.4, cr = 0;
    if (S.dEdge[k] >= 0 && z < st.zTop - 1e-4) {
      const { zf, press } = frontAt(st, x, S.cx[k], S.hw[k]);
      const u = z - zf + press * 1.1;
      if (u >= 0) {
        const lat = 0.3 + 0.7 * smooth(S.dEdge[k] / 2.0), L = st.zTop - zf;
        const along = smooth(u / 0.8) * (1 - 0.5 * smooth((u - (L - 4)) / 4));
        const bump = Math.exp(-(((u - 1.0) / 0.75) ** 2));
        const roll = churn * 0.6 * D * bump * (0.55 + 0.9 * vn(x * 0.8, s * 0.6, seed + 1));
        const lumps = 0.24 * D * churn * (vn(x * 1.4, (z + s) * 1.4, seed + 2) - 0.5) * along;
        const pile = st.P * st.pk * Math.exp(-(z - st.zStop) / 2.2) * (0.8 + 0.2 * vn(x * 0.6, 7, seed + 3)) * (0.5 + 0.5 * lat);
        h = S.gs[k] + Math.max(0.05, Ds * lat * along + roll + lumps) + pile;
        cr = bump * churn + 0.4 * c01(pile / 3);
      }
    }
    S.H[k] = h;
    if (col) {
      const v = (0.74 + 0.34 * vn(x * 1.7, (z + s) * 1.7, seed + 5)) * (1 + 0.28 * cr);
      col[k * 3] = v * 1.02; col[k * 3 + 1] = v; col[k * 3 + 2] = v * 0.96;
    }
  }
};
const heightAt = (S: Static, x: number, z: number) => {
  const fi = Math.max(0, Math.min(S.nxV - 1.001, (x - S.X0) / STEP)), fj = Math.max(0, Math.min(S.nzV - 1.001, (z - S.zStop) / STEP));
  const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, k = j * S.nxV + i;
  const a = S.H[k], b = S.H[k + 1], c = S.H[k + S.nxV], d = S.H[k + S.nxV + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const gullyAt = (sp: MudSpec, z: number) => {
  const g = sp.ground.gully[Math.max(0, Math.min(sp.ground.gully.length - 1, Math.floor(z) - sp.ground.z0))];
  return { cx: (g[0] + g[1] + 1) / 2, hw: (g[1] + 1 - g[0]) / 2 };
};

// ------------------------------------------------------------------ trees riding the sheet
const treeGroup = (t: MudTreeSpec, M: ReturnType<typeof makeMats>) => {
  const h = t.h ?? 4, outer = new THREE.Group(), inner = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.5, h, 0.5).translate(0, h / 2, 0), t.kind === "birch" ? M.birch : M.oak);
  const l1 = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, 2.4).translate(0, h + 0.4, 0), M.leaves);
  const l2 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 1.4).translate(0, h + 1.7, 0), M.leaves);
  inner.add(trunk, l1, l2);
  outer.add(inner);
  return { outer, inner };
};

// ------------------------------------------------------------------ the layer
const BOX = new THREE.BoxGeometry(1, 1, 1);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

export const MudSlide: React.FC<{ spec: MudSpec }> = ({ spec }) => {
  const f = useMcFrame();
  const S = useMemo(() => buildStatic(spec), [spec]);
  const M = useMemo(makeMats, []);
  const nR = spec.rocks ?? 16, nSp = spec.hit === undefined ? 0 : spec.splash ?? 130, nSt = spec.hit === undefined ? 0 : spec.spatter ?? 40;
  const parts = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(S.n * 3), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(S.n * 2), 2));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(S.n * 3), 3));
    g.setIndex(S.index);
    const sheet = new THREE.Mesh(g, M.mud);
    sheet.frustumCulled = false; sheet.receiveShadow = true;
    const inst = (mat: THREE.Material, n: number) => { const m = new THREE.InstancedMesh(BOX, mat, Math.max(1, n)); m.frustumCulled = false; m.castShadow = true; return m; };
    return {
      sheet, rocks: inst(M.stone, nR), bushes: inst(M.bush, nR), splash: inst(M.splash, nSp), spat: inst(M.spat, nSt),
      trees: (spec.trees ?? []).map((t) => treeGroup(t, M)),
    };
  }, [S, M, spec.trees, nR, nSp, nSt]);

  const st = stateAt(spec, f);
  const sheetOn = st.D >= 0.02 || st.pk > 0;
  if (!sheetOn && !spec.trees?.length) return null;
  parts.sheet.visible = sheetOn;

  // ---- the sheet
  const g = parts.sheet.geometry as THREE.BufferGeometry;
  const pos = g.getAttribute("position") as THREE.BufferAttribute, uv = g.getAttribute("uv") as THREE.BufferAttribute, col = g.getAttribute("color") as THREE.BufferAttribute;
  surface(S, st, col.array as Float32Array);
  for (let k = 0; k < S.n; k++) {
    pos.setXYZ(k, S.vx[k], S.H[k], S.vz[k]);
    uv.setXY(k, S.vx[k], S.vz[k] + st.s * 0.8);
  }
  pos.needsUpdate = uv.needsUpdate = col.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const tint = new THREE.Color(spec.color ?? "#ffffff");
  M.mud.color.copy(tint);
  // glow: the texture lights itself so the sheet reads in the storm night (0 = off, ~0.4-0.8 reads without looking lit)
  const glow = Math.max(0, spec.glow ?? 0);
  if (M.mud.emissiveMap !== M.mud.map) { M.mud.emissiveMap = M.mud.map; M.mud.needsUpdate = true; }
  M.mud.emissive.set(glow > 0 ? "#ffffff" : "#000000");
  M.mud.emissiveIntensity = glow;

  // ---- boulders (stone) + uprooted bushes tumbling in the front roll; they roll with the travel, so they stop with it
  const show = st.D > 0.3 && st.s > 0.3 ? 1 : 0;
  for (let i = 0; i < nR; i++) {
    const bush = i % 5 >= 3, target = bush ? parts.bushes : parts.rocks, other = bush ? parts.rocks : parts.bushes;
    const zf0 = Math.max(st.F, st.zStop);
    const { cx, hw } = gullyAt(spec, zf0 + 1);
    const x = cx + (rnd(i, 1) - 0.5) * 2 * hw * 0.8;
    const fr = frontAt(st, x, cx, hw);
    const a = st.s * 1.1 + rnd(i, 2) * 6.283;
    const z = Math.max(st.zStop + 0.55, fr.zf + 1.0 + 0.5 * Math.cos(a) + rnd(i, 4) * 1.6 - fr.press * 0.6);
    const sz = (bush ? 0.6 : 0.45) + rnd(i, 3) * 0.35;
    const y = heightAt(S, x, z) - sz * 0.35 + 0.25 * Math.sin(a) * st.churn;
    _e.set(-st.s * 1.3 - rnd(i, 5) * 6, rnd(i, 6) * 6.283, rnd(i, 7) * 0.6);
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e), _s.setScalar(sz * show * (bush ? 1 : 0.9 + 0.2 * rnd(i, 8))));
    target.setMatrixAt(i, _m);
    other.setMatrixAt(i, _m.makeScale(0, 0, 0));
  }
  parts.rocks.instanceMatrix.needsUpdate = parts.bushes.instanceMatrix.needsUpdate = true;

  // ---- trees: a point of the stretching sheet (tail at zTop, front moving), tilting as they ride
  (spec.trees ?? []).forEach((t, i) => {
    const { outer, inner } = parts.trees[i];
    const Fc = Math.max(st.F, st.zStop), r = Math.min(0.97, c01((st.zTop - t.z) / Math.max(0.5, st.zTop - st.F0)));
    const z = Math.max(st.zStop + 2.5, st.zTop - r * (st.zTop - Fc));
    const y = heightAt(S, t.x, z) - 0.05 - 0.5 * c01(st.D / 1.2);
    const ride = smooth(st.s / 5), sd = t.seed ?? i * 3.7;
    const wob = 5 * Math.sin(f * 0.21 + sd) * ride * st.churn + 2.5 * Math.sin(f * 0.53 + sd * 2) * ride * st.churn
      + mudKey(spec.shiver, f, 0) * (Math.sin(f * 1.9 + sd) + 0.5 * Math.sin(f * 3.1 + sd * 3)) * (1 - ride);
    const tilt = (t.tilt ?? 25) * ride + wob + (st.hitT > 0 ? 8 * smooth(st.hitT / 12) : 0);
    outer.position.set(t.x, y, z);
    outer.rotation.set(0, ((t.yaw ?? rnd(i, 21) * 360) * Math.PI) / 180, 0);
    inner.rotation.set(0, 0, (tilt * Math.PI) / 180);
  });

  // ---- splash at the hit: mud clots + a few pale drops thrown up and back (north), never over the wall top
  const hitT = st.hitT, Dh = mudKey(spec.depth, spec.hit ?? 0, st.D);
  for (let i = 0; i < nSp; i++) {
    const t = hitT - rnd(i, 31) * 6, life = 18 + rnd(i, 32) * 14;
    let sc = 0;
    if (t >= 0 && t <= life) {
      const x = -8.8 + rnd(i, 33) * 18.6, z0 = st.zStop + 0.15 + rnd(i, 34) * 0.7;
      const y0 = 0.6 + Dh + rnd(i, 35) * st.P * 0.6, vy = 0.2 + rnd(i, 36) * 0.26, vz = 0.02 + rnd(i, 37) * 0.17, vx = (rnd(i, 38) - 0.5) * 0.12, gr = 0.03;
      const px = x + vx * t, pz = z0 + vz * t, py = Math.min(9.4, y0 + vy * t - 0.5 * gr * t * t);
      const landed = t > vy / gr && py < heightAt(S, px, pz) - 0.05;
      if (!landed) {
        sc = (0.1 + rnd(i, 39) * 0.18) * (1 - smooth((t - life + 6) / 6));
        _e.set(t * 0.3 + i, i, t * 0.2);
        _m.compose(_p.set(px, py, pz), _q.setFromEuler(_e), _s.setScalar(sc));
      }
    }
    if (sc <= 0) _m.makeScale(0, 0, 0);
    parts.splash.setMatrixAt(i, _m);
    const pale = rnd(i, 40) < 0.18;
    parts.splash.setColorAt(i, _c.set(pale ? "#7d6f5f" : MUD_PAL[2 + Math.floor(rnd(i, 41) * 3)]));
  }
  // spatter stuck on the north face (boxes 9.01..9.06, in front of the face: no z-fight), above the pile top
  for (let i = 0; i < nSt; i++) {
    const t = hitT - 1 - rnd(i, 51) * 4;
    const x = -8.6 + rnd(i, 52) * 18.2, y = 2.2 + Dh + rnd(i, 53) * 4.2, w = 0.14 + rnd(i, 54) * 0.3;
    const k = t < 0 ? 0 : smooth(t / 2), slide = 0.12 * smooth(t / 30);
    _m.compose(_p.set(x, Math.min(9.6, y) - slide, st.zStop + 0.035), _q.identity(), _s.set(w * k, w * 0.8 * k * (1 + slide), 0.05 * (k > 0 ? 1 : 0)));
    parts.spat.setMatrixAt(i, _m);
  }
  if (nSp) { parts.splash.instanceMatrix.needsUpdate = true; if (parts.splash.instanceColor) parts.splash.instanceColor.needsUpdate = true; }
  if (nSt) parts.spat.instanceMatrix.needsUpdate = true;

  return (
    <group>
      <primitive object={parts.sheet} />
      <primitive object={parts.rocks} />
      <primitive object={parts.bushes} />
      {nSp ? <primitive object={parts.splash} /> : null}
      {nSt ? <primitive object={parts.spat} /> : null}
      {parts.trees.map((t, i) => <primitive key={`mt${i}`} object={t.outer} />)}
    </group>
  );
};
