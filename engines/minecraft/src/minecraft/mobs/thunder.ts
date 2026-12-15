// mc-thunder Wave A (projects/mc-thunder/FX.md): R3 the zombified piglin's own life (ear flap, sword bob, the golden
// sword always in the right hand, the `swordUp` chase pose) and R4 the charged creeper's swirl shell (`charged` act).
// Everything here is new: Mob.tsx only calls in (buildThunder once per mob, piglinIdle in poseMob, syncThunder per frame).
import * as THREE from "three";
import { slotIndex, type MobModel } from "./models";
import type { Act } from "./acts";
import { geometryOf } from "./boxMesh";
import { DISPLAY, displayed, handFrame, spriteItem } from "../props/HandItems";

type Pose = { age: number; seed: number; action: string; acts?: Act[]; frame?: number };
const sm = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
/** 0 -> 1 with an overshoot (backOut) */
const over = (x: number, k = 1.8) => { const t = Math.max(0, Math.min(1, x)) - 1; return 1 + (k + 1) * t * t * t + k * t * t; };

export type ThunderBuilt = { aura: { mats: THREE.MeshBasicMaterial[]; tex: THREE.Texture; group: THREE.Object3D[] } | null; sword: THREE.Group | null;
  /** mc-thunder F1: the witch's potion arm (hidden until a `potion` / `potionThrow` act) */
  witch?: WitchArm | null };

/** once per mob: the piglin's golden sword in the right hand, the creeper's swirl shell (hidden) */
export const buildThunder = (model: MobModel, parts: Map<string, THREE.Group>, slots: THREE.Texture[]): ThunderBuilt => {
  const out: ThunderBuilt = { aura: null, sword: null };
  const tex = (key: string) => { const i = slotIndex(model, key); return i >= 0 ? slots[i] : undefined; };
  if (model.idle === "piglin") {
    const t = tex("item/golden_sword"), arm = parts.get("right_arm");
    if (t && arm) {
      const b = arm.userData.bend as { low: THREE.Bone; at: number } | undefined;
      const f = handFrame(false, b?.at ?? 0);
      const obj = spriteItem(t);
      obj.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.userData.item = true; o.castShadow = true; });
      const g = displayed(obj, DISPLAY.handheld, false);
      f.add(g); (b?.low ?? arm).add(f);
      out.sword = g;
    }
  }
  if (model.rig === "creeper") {
    const t0 = tex("entity/creeper/creeper_armor");
    if (t0) {
      // EnergySwirlLayer: the same model grown by CubeDeformation 2.0, the swirl texture scrolling, additive
      const t = t0.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
      const mats: THREE.MeshBasicMaterial[] = [], group: THREE.Object3D[] = [];
      for (const p of model.parts) {
        const grp = parts.get(p.name);
        if (!grp || !p.cubes.length) continue;
        const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide, color: "#000000" });
        const mesh = new THREE.Mesh(geometryOf(p.cubes.map((c) => ({ ...c, g: (c.g ?? 0) + 2 })), model.tex[0], model.tex[1]), mat);
        mesh.name = "chargedAura"; mesh.castShadow = false; mesh.receiveShadow = false; mesh.visible = false; mesh.renderOrder = 2;
        grp.add(mesh); mats.push(mat); group.push(mesh);
      }
      out.aura = { mats, tex: t, group };
    }
  }
  if (model.idle === "witch") out.witch = buildWitchArm(model, parts, slots);
  return out;
};

/** the charged swirl this frame: 0 before the act's f, a 4 f crackle-in (flicker, overshoot), then a pulse */
export const chargedK = (acts: Act[] | undefined, f: number, age: number): number => {
  let k = 0;
  for (const a of acts ?? []) {
    if (a.kind !== "charged") continue;
    const t = f - a.f;
    if (t < -4) continue;
    let w: number;
    if (t < 0) w = (Math.floor(t * 2) % 2 === 0 ? 0.55 : 0.1) * (1 + t / 8);   // the crackle before it holds
    else w = over(t / 6, 2.2);
    if (a.len !== undefined) w *= 1 - sm((t - a.len) / (a.eout ?? 6));
    const pulse = 0.78 + 0.22 * Math.sin(age * 0.42 + 1.3) + 0.08 * Math.sin(age * 1.7);
    k = Math.max(k, w * (t >= 0 ? pulse : 1) * (a.amt ?? 1));
  }
  return k;
};

/** per frame: aura scroll / pulse */
export const syncThunder = (tb: ThunderBuilt, acts: Act[] | undefined, f: number, age: number) => {
  if (tb.witch) syncWitchArm(tb.witch, acts, f, age);
  if (!tb.aura) return;
  const k = chargedK(acts, f, age);
  for (const m of tb.aura.group) m.visible = k > 0.005;
  if (k <= 0.005) return;
  // the game: x and y offset = ticks * 0.01; colour 0.5 grey, additive
  tb.aura.tex.offset.set((age * 0.01) % 1, (age * 0.01) % 1);
  // F2: front faces only (no doubled back wash), dimmer and bluer, so the green skin reads under the swirl
  const c = 0.4 * k;
  for (const m of tb.aura.mats) m.color.setRGB(c * 0.45, c * 0.75, c);
};


/** the piglin's idle on top of the humanoid rig: ears flap (PiglinModel.setupAnim), the sword bobs, the head sways;
 *  `swordUp` (the chase): both arms up forward like the game's aggressive zombie arms, the sword arm a little higher (the blade points up), with a shake */
export const piglinIdle = (parts: Map<string, THREE.Group>, pose: Pose) => {
  const a = pose.age, s = pose.seed, moving = pose.action === "walk" || pose.action === "run";
  const f1 = a * 0.1 + (moving ? a * 0.33 : 0), f2 = 0.08 + (moving ? (pose.action === "run" ? 0.36 : 0.22) : 0);
  const le = parts.get("left_ear"), re = parts.get("right_ear");
  if (le) le.rotation.z += -Math.cos(f1 * 1.2) * f2;
  if (re) re.rotation.z += Math.cos(f1) * f2;
  const head = parts.get("head");
  if (head && pose.action === "idle") { head.rotation.z += Math.sin(a * 0.05 + s) * 0.05; head.rotation.y += Math.sin(a * 0.031 + s * 2) * 0.08; }
  const ra = parts.get("right_arm"), la = parts.get("left_arm");
  // the sword bob: the arm lifts a little and dips (idle only; a walk swings it)
  if (ra && pose.action === "idle") { ra.rotation.x += -0.12 - 0.09 * Math.sin(a * 0.11 + s) - 0.03 * Math.sin(a * 0.31 + s); ra.rotation.z += 0.03 * Math.sin(a * 0.07 + s); }
  // swordUp
  let w = 0;
  const f = pose.frame ?? 0;
  for (const x of pose.acts ?? []) {
    if (x.kind !== "swordUp") continue;
    const t = f - x.f, ein = x.ein ?? 5, len = x.len ?? 1e6, eout = x.eout ?? 8;
    if (t < -ein) continue;
    const up = t < 0 ? over((t + ein) / ein, 1.6) : 1, down = t > len ? 1 - sm((t - len) / eout) : 1;
    w = Math.max(w, up * down * (x.amt ?? 1));
  }
  if (w > 0.001) {
    const shake = Math.sin(a * 1.3 + s) * 0.08;
    if (ra) { ra.rotation.x = ra.rotation.x * (1 - Math.min(1, w)) + (-1.95 + shake) * w; ra.rotation.z = ra.rotation.z * (1 - Math.min(1, w)) + 0.1 * w; }
    if (la) { la.rotation.x = la.rotation.x * (1 - Math.min(1, w)) + (-1.45 + 0.1 * Math.sin(a * 0.9 + s)) * w; la.rotation.z = la.rotation.z * (1 - Math.min(1, w)) - 0.08 * w; }
  }
};

// ---------------------------------------------------------------- F1 the witch's splash potion (acts potion, potionThrow)
// The crossed arms stay one mesh until an act needs the right hand: then that mesh hides and two stand in for it, the
// left arm + its half of the folded forearms (posed with "arms" as before) and a free right arm (upper arm + hand cube,
// the player's arm layout so the item rides handFrame / DISPLAY.generated like a player's bottle). At rest the free arm
// sits exactly where the crossed one was. The potion sprite = item/potion_overlay tinted under item/splash_potion.
export type WitchArm = {
  orig: THREE.Object3D[]; rest: THREE.Mesh; inner: THREE.Group; held: THREE.Group; heldObj: THREE.Group;
  root: THREE.Object3D; world: THREE.Group; fly: THREE.Group; drops: THREE.Mesh[]; tint: (c: string) => THREE.Texture | null;
};
const POTION_COLOR = "#b4479f";
const hash = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const setMap = (o: THREE.Object3D, t: THREE.Texture) => o.traverse((x) => {
  const m = (x as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
  if (m && (x as THREE.Mesh).isMesh && m.map !== t) { m.map = t; m.needsUpdate = true; }
});
const buildWitchArm = (model: MobModel, parts: Map<string, THREE.Group>, slots: THREE.Texture[]): WitchArm | null => {
  const arms = parts.get("arms"), root = arms?.parent;
  const ti = slotIndex(model, "item/splash_potion"), oi = slotIndex(model, "item/potion_overlay");
  const bottle = ti >= 0 ? slots[ti] : undefined, overlay = oi >= 0 ? slots[oi] : undefined;
  if (!arms || !root || !bottle?.image || !overlay?.image) return null;   // an old staged set without the potion sprites
  const orig = arms.children.filter((o) => (o as THREE.Mesh).isMesh);
  const mat = (orig[0] as THREE.Mesh | undefined)?.material as THREE.Material | undefined;
  if (!mat) return null;
  const [W, H] = model.tex;
  const mesh = (cubes: Parameters<typeof geometryOf>[0]) => { const m = new THREE.Mesh(geometryOf(cubes, W, H), mat); m.castShadow = true; m.receiveShadow = true; m.visible = false; return m; };
  // the left arm + the left half of the folded forearms
  const rest = mesh([{ uv: [44, 22], o: [4, -2, -2], s: [4, 8, 4], mirror: true }, { uv: [44, 38], o: [0, 2, -2], s: [4, 4, 4] }]);
  arms.add(rest);
  // the free right arm: pivot on the crossed arm's top (arms space), cubes laid out like the player's right arm
  const inner = new THREE.Group(); inner.name = "witch_potion_arm"; inner.position.set(-5, 0, 0); inner.visible = false;
  const upper = mesh([{ uv: [44, 22], o: [-3, -2, -2], s: [4, 8, 4] }, { uv: [40, 38], o: [-3, 6, -2], s: [4, 4, 4] }]);
  upper.visible = true; inner.add(upper);
  arms.add(inner);
  const cache = new Map<string, THREE.Texture>();
  const tint = (c: string) => {
    if (cache.has(c)) return cache.get(c)!;
    const cv = document.createElement("canvas"); cv.width = cv.height = 16;
    const g = cv.getContext("2d");
    if (!g) return null;
    g.imageSmoothingEnabled = false;
    g.drawImage(overlay.image as CanvasImageSource, 0, 0, 16, 16);
    g.globalCompositeOperation = "multiply"; g.fillStyle = c; g.fillRect(0, 0, 16, 16);
    g.globalCompositeOperation = "destination-in"; g.drawImage(overlay.image as CanvasImageSource, 0, 0, 16, 16);
    g.globalCompositeOperation = "source-over"; g.drawImage(bottle.image as CanvasImageSource, 0, 0, 16, 16);
    const t = new THREE.CanvasTexture(cv);
    t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace;
    cache.set(c, t);
    return t;
  };
  const t0 = tint(POTION_COLOR) ?? bottle;
  const mark = <T extends THREE.Object3D>(o: T): T => { o.traverse((x) => { const m = (x as THREE.Mesh).material as THREE.Material | undefined; if (m) m.userData.item = true; x.castShadow = true; }); return o; };
  const hf = handFrame(false, 0);
  const heldObj = mark(spriteItem(t0)), held = displayed(heldObj, DISPLAY.generated, false);
  hf.add(held); inner.add(hf); held.visible = false;
  // the flight and the splash live in world space: a group undoing the root's world matrix
  const world = new THREE.Group(); world.matrixAutoUpdate = false; world.name = "witch_potion_world"; root.add(world);
  const fly = new THREE.Group(); fly.add(mark(spriteItem(t0))); fly.visible = false; world.add(fly);
  const drops: THREE.Mesh[] = [];
  const box = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < 22; i++) {
    const d = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true }));
    d.visible = false; world.add(d); drops.push(d);
  }
  return { orig, rest, inner, held, heldObj, root, world, fly, drops, tint };
};

/** the arm angle (about x, in the crossed arms' frame; - = up / forward) of each beat */
const HOLD = -0.42, WIND = -2.15, FOLLOW = 0.25;
const mixA = (a: number, b: number, k: number) => a + (b - a) * k;

/** per frame: which hand / flight / splash beat this is (pure in f: a still renders right on its own) */
const syncWitchArm = (wa: WitchArm, acts: Act[] | undefined, f: number, age: number) => {
  // holding: the latest `potion` act with weight (overshoot on the way up)
  let hw = 0, hold: Act | null = null;
  for (const a of acts ?? []) {
    if (a.kind !== "potion") continue;
    const t = f - a.f, ein = a.ein ?? 6, len = a.len ?? 1e9, eout = a.eout ?? 8;
    if (t < -ein) continue;
    const v = (t < 0 ? over((t + ein) / ein, 1.4) : 1) * (t > len ? 1 - sm((t - len) / eout) : 1);
    if (v > hw) { hw = v; hold = a; }
  }
  // throwing: the latest `potionThrow` already under way (14 f lead-in, release on f, back to crossed by f + 18)
  let th: Act | null = null;
  for (const a of acts ?? []) if (a.kind === "potionThrow" && f - a.f >= -14 && (!th || a.f > th.f)) th = a;
  const tt = th ? f - th.f : 0;
  const tw = th ? (tt < -10 ? over((tt + 14) / 4, 1.3) : 1) * (tt > 8 ? 1 - sm((tt - 8) / 10) : 1) : 0;
  let ang: number, w: number;
  if (th && tw > 0.001) {
    // lead-in up to the hold, wind-up back over the head (anticipation), snap forward through the release, follow-through
    const a = tt < -6 ? HOLD : tt < -2 ? mixA(HOLD, WIND, sm((tt + 6) / 4)) : tt < 3 ? mixA(WIND, FOLLOW, sm((tt + 2) / 5)) : FOLLOW;
    const base = hw > 0.001 ? HOLD : 0;
    ang = mixA(base, a, Math.min(1, tw)); w = Math.max(hw, tw);
  } else {
    w = hw;
    const shake = (hold?.amt ?? 0) * (0.28 * Math.sin(age * 1.7) + 0.08 * Math.sin(age * 3.9));
    ang = HOLD * w + w * (0.04 * Math.sin(age * 0.19) + shake);
  }
  const split = w > 0.001;
  for (const o of wa.orig) o.visible = !split;
  wa.rest.visible = split; wa.inner.visible = split;
  wa.inner.rotation.set(ang, 0.12 * Math.min(1, w), 0);
  // the potion in the hand: shown while the arm is out, gone from the throw's release (until a newer `potion` act)
  const thrown = !!th && tt >= 0 && (!hold || hold.f <= th.f);
  const color = th?.color ?? hold?.color ?? POTION_COLOR;
  const tex = wa.tint(color);
  if (tex) { setMap(wa.heldObj, tex); setMap(wa.fly, tex); }
  wa.held.visible = split && w > 0.25 && !thrown;
  wa.heldObj.rotation.z = wa.held.visible && !th ? 0.12 * Math.sin(age * 0.23) + (hold?.amt ?? 0) * 0.35 * Math.sin(age * 1.7 + 0.6) : 0;
  // the flight (from the hand at the release to `to`) and the splash
  wa.fly.visible = false;
  for (const d of wa.drops) d.visible = false;
  if (!th || tt < 0 || !th.to) return;
  wa.root.updateWorldMatrix(true, false);
  wa.world.matrix.copy(wa.root.matrixWorld).invert();
  wa.world.matrixWorldNeedsUpdate = true;
  const L = th.len ?? 14, to = new THREE.Vector3(...th.to);
  let from: THREE.Vector3;
  if (th.from) from = new THREE.Vector3(...th.from);
  else {
    // where the hand is on the release: pose the arm there for a moment, read the potion's place, pose it back
    const keep = wa.inner.rotation.x;
    wa.inner.rotation.x = mixA(WIND, FOLLOW, sm(2 / 5));
    wa.inner.updateWorldMatrix(true, true);
    from = new THREE.Vector3(); wa.held.getWorldPosition(from);
    wa.inner.rotation.x = keep;
    wa.inner.updateWorldMatrix(false, true);
  }
  if (tt < L) {
    const u = tt / L, p = from.clone().lerp(to, u);
    p.y += (th.height ?? 1) * 4 * u * (1 - u);
    wa.fly.visible = true; wa.fly.position.copy(p);
    wa.fly.scale.setScalar(0.5 / 16);
    wa.world.updateMatrixWorld(true);
    wa.fly.lookAt(th.target ? new THREE.Vector3(...th.target) : to);
    wa.fly.rotateZ(-tt * 0.45);
    return;
  }
  // the splash: coloured drops and a few glass bits burst out low and fall, shrinking (16 f)
  const s = tt - L;
  if (s > 16) return;
  const col = new THREE.Color(color), lite = col.clone().lerp(new THREE.Color("#ffffff"), 0.25), glass = new THREE.Color("#e6f2ff");
  wa.drops.forEach((d, i) => {
    const a = i * 2.39996 + hash(i) * 0.6, v = 0.05 + 0.06 * hash(i + 40), vy = 0.07 + 0.08 * hash(i + 80);
    const y = Math.max(0.02, vy * s - 0.011 * s * s);
    d.position.set(to.x + Math.cos(a) * v * s, to.y + 0.08 + y, to.z + Math.sin(a) * v * s);
    d.scale.setScalar((i % 5 === 0 ? 0.05 : 0.08) * (1 - s / 17));
    const m = d.material as THREE.MeshBasicMaterial;
    m.color.copy(i % 5 === 0 ? glass : i % 2 ? col : lite);
    m.opacity = 1 - sm((s - 10) / 6);
    d.visible = true;
  });
};
