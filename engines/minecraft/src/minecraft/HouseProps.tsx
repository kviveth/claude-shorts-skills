// itw-03 Wave A R1b: detached back-houses as world props (`houseProps` in a shot's direction). Helpers carry one along
// its path (a step bob while it moves), shove it into a wall hole and seat it flush (`seat`: an anticipation hitch
// back, the slam in, a squash along the push and a tiny rebound), with its hinge acts / rattle / growth like a worn
// house. Every value is a pure function of the shot frame. Field doc + examples: projects/itw-03/FX.md "## R1b house acts".
import React, { useMemo } from "react";
import * as THREE from "three";
import { useMcFrame } from "./mcTime";
import type { LoadedWorld } from "./VoxelWorld";
import type { HousePropSpec } from "./types";
import { pathAt, type PathKey } from "./direction";
import { hashId } from "./Actors";
import { buildBackHouse, growAt, shutAngle, syncGrow, syncHinges } from "./BackHouse";

const c01 = (x: number) => Math.max(0, Math.min(1, x));
const sm = (x: number) => { const t = c01(x); return t * t * (3 - 2 * t); };

/** the seat's offset along the push (blocks, - = backed off) and the squash along it, at t = f - seat.f */
export const seatAt = (t: number, amt = 1) => {
  let off = 0, sq = 0;
  if (t >= -10 && t < -4) off = -0.05 * amt * sm((t + 10) / 6);                    // the hitch: set the shoulders, ease back
  else if (t >= -4 && t < 0) { const u = (t + 4) / 4; off = -0.05 * amt * (1 - u * u); }  // the slam: accelerating in
  else if (t >= 0 && t < 14) { off = -0.02 * amt * Math.exp(-t / 2) * Math.abs(Math.sin((t * Math.PI) / 3)); sq = 0.05 * amt * Math.exp(-t / 2.5) * Math.cos(t * 1.4); }
  return { off, sq };
};

const HouseProp: React.FC<{ id: string; spec: HousePropSpec; lw: LoadedWorld }> = ({ id, spec, lw }) => {
  const f = useMcFrame();
  const house = useMemo(() => buildBackHouse(spec.spec, lw), [spec, lw]);
  // ghost (imagined) look: own pale, see-through copies of the materials, opacity = 0.72 x fade keys
  const ghostMats = useMemo(() => {
    if (!spec.ghost) return null;
    const out: THREE.Material[] = [];
    house.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const conv = (src: THREE.Material) => {
        const c = src.clone() as THREE.MeshStandardMaterial;
        c.transparent = true; c.depthWrite = false;
        if (c.color) c.color.lerp(new THREE.Color("#dfe8ff"), 0.55);
        if (c.emissive) { c.emissive.set("#9fb4e6"); c.emissiveIntensity = 0.8; }
        out.push(c);
        return c;
      };
      m.material = Array.isArray(m.material) ? m.material.map(conv) : conv(m.material);
      m.castShadow = false;
    });
    return out;
  }, [house, spec.ghost]);
  if (ghostMats) {
    const fk = spec.fade ?? [[0, 1]];
    let a = fk[0][1];
    for (let i = 0; i < fk.length; i++) {
      if (f >= fk[i][0]) a = fk[i][1];
      if (i + 1 < fk.length && f >= fk[i][0] && f < fk[i + 1][0]) {
        const t = (f - fk[i][0]) / (fk[i + 1][0] - fk[i][0]), e = t * t * (3 - 2 * t);
        a = fk[i][1] + (fk[i + 1][1] - fk[i][1]) * e;
      }
    }
    for (const m of ghostMats) m.opacity = 0.72 * Math.max(0, Math.min(1, a));
  }
  const keys = spec.path as unknown as PathKey[];
  const p = pathAt(keys, f);
  if (!p) return null;
  const yaw = (-(p.facing ?? 0) * Math.PI) / 180, fx = Math.sin(yaw), fz = Math.cos(yaw);
  // the seat: along the path's own direction into the hole
  let off = 0, sq = 0, dx = 0, dz = 0;
  if (spec.seat) {
    const a = pathAt(keys, spec.seat.f - 8)?.at, b = pathAt(keys, spec.seat.f)?.at;
    if (a && b) { const L = Math.hypot(b[0] - a[0], b[2] - a[2]); if (L > 1e-4) { dx = (b[0] - a[0]) / L; dz = (b[2] - a[2]) / L; } }
    ({ off, sq } = seatAt(f - spec.seat.f, spec.seat.amt ?? 1));
  }
  // carried: a step bob and a small roll while it moves
  const q = pathAt(keys, f - 1)?.at ?? p.at, v = Math.hypot(p.at[0] - q[0], p.at[2] - q[2]);
  const mv = c01(v / 0.04) * (spec.bob ?? 0.5), sd = hashId(id) * 0.37;
  const bob = 0.05 * mv * Math.abs(Math.sin(f * 0.37)), roll = 0.025 * mv * Math.sin(f * 0.37 + sd);
  house.root.visible = !p.hidden;
  house.root.position.set(p.at[0] + fx * 0.5 + dx * off, p.at[1] + 0.004 + bob, p.at[2] + fz * 0.5 + dz * off);
  house.root.rotation.set(0, yaw + Math.PI, 0);
  const { g, dip } = growAt(spec.spec, f);
  house.pivot.position.set(0, dip, 0);
  house.pivot.rotation.set(0.008 * Math.sin(f * 0.07 + sd) * (1 - c01(Math.abs(sq) * 40)) * mv, 0, roll);
  house.pivot.scale.set(1 + sq * 0.4, 1 + sq * 0.4 + dip, 1 - sq);
  const hinges: Record<string, number> = {};
  for (const [name] of house.parts) if (name.startsWith("shutter") || name === "door") hinges[name] = shutAngle(spec.spec, name, f);
  syncHinges(house, hinges, spec.spec.rattle ?? 0.25, f, sd, 0);
  syncGrow(house, g);
  return <primitive object={house.root} />;
};

export const HouseProps: React.FC<{ specs: Record<string, HousePropSpec>; lw: LoadedWorld }> = ({ specs, lw }) => (
  <>{Object.entries(specs).map(([id, s]) => <HouseProp key={id} id={id} spec={s} lw={lw} />)}</>
);
