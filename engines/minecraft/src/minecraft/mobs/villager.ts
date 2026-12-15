// mc-villager Wave A (projects/mc-villager/FX.md): R5 the `headShake` act (any mob) and R1 the zombie villager's lurch
// (a head roll + sway on top of the zombie walk). Pure, three-free math; Mob.tsx poseMob adds the angles.
import type { Act } from "./acts";

const c01 = (x: number) => Math.max(0, Math.min(1, x));

/** R5 headShake: head yaw offset (rad) at frame f. `n` swings (default 3) over `len` frames (default 18), `amt` deg
 *  (default 32): an eased in-out sine, each swing a little smaller, eased in over the first fifth. */
export const headShakeYaw = (acts: Act[] | undefined, f: number): number => {
  let y = 0;
  for (const a of acts ?? []) {
    if (a.kind !== "headShake") continue;
    const len = a.len ?? 18, n = a.n ?? 3, amt = ((a.amt ?? 32) * Math.PI) / 180;
    const t = (f - a.f) / len;
    if (t < 0 || t > 1) continue;
    const env = c01(t * 5) * (1 - 0.45 * t);
    const fade = t > 0.8 ? 1 - (t - 0.8) / 0.2 : 1;
    y += Math.sin(t * n * Math.PI * 2) * amt * env * fade;
  }
  return y;
};

/** R1 zombie villager lurch while walking: [head roll, head pitch] (rad), from the walk phase `age` */
export const zombieLurch = (age: number, walking: boolean): [number, number] =>
  walking ? [0.1 * Math.sin(age * 0.33), 0.06 + 0.04 * Math.sin(age * 0.66)] : [0.03 * Math.sin(age * 0.05), 0];
