// mc-tinted Wave A fx (projects/mc-tinted/FX.md):
//   B2 `unlit`     a box of the world that no sky light reaches (a sealed tinted-glass house at noon). Every lit surface
//                  whose face looks INTO the box (mobs, Ruby, held items, the floor, the bed, the inner wall faces) loses
//                  the sun (and every shadow-casting light: no sun patch, no shadow of its own) and keeps `level` of the
//                  sky / ambient light, so it reads as a dark figure against the bright plains seen through the glass.
//                  Point lights (`blockLight` torches, `rims`) and non-shadow directional lights (`rim`, the moon cheat)
//                  are NOT scaled, so a lit torch raises the box and the rim still outlines heads. `beams` shafts and
//                  pools are clipped at the box (no light lands inside). Faces are tested at the point 0.05 out along
//                  their normal: an outer glass face (normal out) stays sunlit, its inner face (normal in) goes dark;
//                  a floor top under a wall cell is dark when the box includes the wall cells.
//                  Implementation: shader patch (onBeforeCompile) on every lit material in the scene, installed from
//                  scene.onBeforeRender while a shot with `unlit` is mounted; shared uniforms switched off again in
//                  scene.onAfterRender so other canvases render as before. Shots without `unlit` never patch anything.
//   B8 `actionBar` the game's action-bar line as DOM: centred lines in the vanilla font (chickHud McText: white with the
//                  game's 1 px drop shadow, no box), appear on f0, hold, optional fade out from f1.
import React, { useLayoutEffect, useRef } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { useVideoConfig } from "remotion";
import { McText, textWidth } from "./chickHud/common";

type V3 = [number, number, number];

export type UnlitSpec = {
  /** [x0, y0, z0, x1, y1, z1] world box (block corners, any order). For the W0 house use the WHOLE house incl. walls
   *  and roof cells: [-3, -1, -3, 4, 3, 4] (outer faces look out of it and stay lit; floor tops under walls go dark) */
  box: [number, number, number, number, number, number];
  /** sky / ambient light kept inside, 0..1 (default 0.14) */
  level?: number;
  /** sun (shadow-casting directional + spot lights) kept inside, 0..1 (default 0) */
  sun?: number;
  /** [frame, level] keys (eased) that override `level` (e.g. raise it a little as the torch takes) */
  keys?: [number, number][];
  /** figures inside cast no shadow (default true = no shadows) */
  noShadow?: boolean;
  /** clip `beams` shafts and pools inside the box (default true) */
  clipBeams?: boolean;
  /** face test offset along the normal in blocks (default 0.05) */
  eps?: number;
};

export type ActionBarSpec = {
  /** one line, or several lines centred under each other (top first) */
  text: string | string[];
  /** frame the line appears (instantly, like the game) */
  f0: number;
  /** frame it starts to fade out (none = holds to the cut) and the fade length (default 6 f) */
  f1?: number; fade?: number;
  /** centre of the block in % of the picture (default x 44, y 49) */
  x?: number; y?: number;
  /** screen px per font pixel at 1080 wide (default 6; scales with the width) */
  px?: number;
  /** line pitch in font pixels (default 10 = 8 rows + shadow + 1) */
  pitch?: number;
  /** chat colour name or hex (default white) */
  color?: string;
};

export type TintedFxDir = import("./types").TintedFxDir;

// ------------------------------------------------------------------------------------------------ B2 unlit box
// one set of uniforms shared by every patched material (each program uploads them on first use per render)
const U = {
  uUnlitOn: { value: 0 }, uUnlitMin: { value: new THREE.Vector3() }, uUnlitMax: { value: new THREE.Vector3() },
  uUnlitAmb: { value: 1 }, uUnlitSun: { value: 1 }, uUnlitEps: { value: 0.05 }, uUnlitClip: { value: 0 },
};
const DECL = "uniform float uUnlitOn; uniform vec3 uUnlitMin; uniform vec3 uUnlitMax; uniform float uUnlitAmb; uniform float uUnlitSun; uniform float uUnlitEps; uniform float uUnlitClip;\nvarying vec3 vUnlitW;\n";
const INSIDE = "float unlitInside( vec3 p ) { vec3 a = step( uUnlitMin, p ) * step( p, uUnlitMax ); return uUnlitOn * a.x * a.y * a.z; }\n";
const VERT_W = `
	{ vec4 unlitW = vec4( transformed, 1.0 );
	#ifdef USE_BATCHING
	unlitW = batchingMatrix * unlitW;
	#endif
	#ifdef USE_INSTANCING
	unlitW = instanceMatrix * unlitW;
	#endif
	vUnlitW = ( modelMatrix * unlitW ).xyz; }
`;
const LIGHTS_BEGIN = (() => {
  let s = THREE.ShaderChunk.lights_fragment_begin;
  const pre = `
	vec3 unlitN = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
	float unlitIn = unlitInside( vUnlitW + unlitN * uUnlitEps );
	float unlitSunK = mix( 1.0, uUnlitSun, unlitIn );
	float unlitAmbK = mix( 1.0, uUnlitAmb, unlitIn );
`;
  s = s.replace("getSpotLightInfo( spotLight, geometryPosition, directLight );", "getSpotLightInfo( spotLight, geometryPosition, directLight );\n\t\tdirectLight.color *= unlitSunK;");
  // shadow-casting directional lights come first (WebGLLights sorts them): the sun / moon. A rim (no shadow) is kept.
  s = s.replace("getDirectionalLightInfo( directionalLight, directLight );", "getDirectionalLightInfo( directionalLight, directLight );\n\t\t#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )\n\t\tdirectLight.color *= unlitSunK;\n\t\t#endif");
  return pre + s;
})();
const LIGHTS_SCALE = `
#if defined( RE_IndirectDiffuse )
	irradiance *= unlitAmbK; iblIrradiance *= unlitAmbK;
#endif
#if defined( RE_IndirectSpecular )
	radiance *= unlitAmbK;
#endif
#include <lights_fragment_end>`;
const CLIP = "#include <clipping_planes_fragment>\n\tif ( uUnlitClip > 0.5 && unlitInside( vUnlitW ) > 0.5 ) discard;\n";

type Patchable = THREE.Material & { isMeshLambertMaterial?: boolean; isMeshStandardMaterial?: boolean; isMeshPhongMaterial?: boolean; isMeshToonMaterial?: boolean; isSpriteMaterial?: boolean; isMeshBasicMaterial?: boolean };
const patched = new WeakSet<THREE.Material>();
const isLit = (m: Patchable) => !!(m.isMeshLambertMaterial || m.isMeshStandardMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial);
/** a `beams` shaft or pool (TapperFx tags them userData.beam) */
const isBeam = (m: Patchable) => !!m.userData?.beam && !!(m.isMeshBasicMaterial || m.isSpriteMaterial);

const patch = (m: Patchable) => {
  if (patched.has(m)) return;
  const lit = isLit(m), beam = isBeam(m);
  if (!lit && !beam) return;
  patched.add(m);
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    Object.assign(sh.uniforms, U);
    sh.vertexShader = DECL + sh.vertexShader;
    sh.vertexShader = m.isSpriteMaterial
      ? sh.vertexShader.replace("gl_Position = projectionMatrix * mvPosition;", "gl_Position = projectionMatrix * mvPosition;\n\tvUnlitW = ( inverse( viewMatrix ) * mvPosition ).xyz;")
      : sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n" + VERT_W);
    sh.fragmentShader = DECL + INSIDE + sh.fragmentShader;
    if (lit) sh.fragmentShader = sh.fragmentShader.replace("#include <lights_fragment_begin>", LIGHTS_BEGIN).replace("#include <lights_fragment_end>", LIGHTS_SCALE);
    else sh.fragmentShader = sh.fragmentShader.replace("#include <clipping_planes_fragment>", CLIP);
  };
  m.customProgramCacheKey = () => prevKey() + (lit ? "|unlitL" : "|unlitB");
  m.needsUpdate = true;
};

const keyed = (keys: [number, number][], f: number, dflt: number) => {
  if (!keys.length) return dflt;
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [f1, v1] = keys[i], [f0, v0] = keys[i - 1];
    if (f <= f1) { const t = (f - f0) / Math.max(1e-6, f1 - f0), s = t * t * (3 - 2 * t); return v0 + (v1 - v0) * s; }
  }
  return keys[keys.length - 1][1];
};

/** mount inside the shot's scene (McShort actors slot) */
export const UnlitBox: React.FC<{ spec: UnlitSpec; frame: number }> = ({ spec, frame }) => {
  const scene = useThree((s) => s.scene);
  const live = useRef({ spec, frame });
  live.current = { spec, frame };
  useLayoutEffect(() => {
    const shadow0 = new Map<THREE.Object3D, boolean>();
    const prevB = scene.onBeforeRender, prevA = scene.onAfterRender;
    const wp = new THREE.Vector3(), lo = new THREE.Vector3(), hi = new THREE.Vector3();
    scene.onBeforeRender = function (...args) {
      prevB.apply(this, args);
      const { spec: s, frame: f } = live.current, b = s.box;
      lo.set(Math.min(b[0], b[3]), Math.min(b[1], b[4]), Math.min(b[2], b[5]));
      hi.set(Math.max(b[0], b[3]), Math.max(b[1], b[4]), Math.max(b[2], b[5]));
      U.uUnlitOn.value = 1; U.uUnlitMin.value.copy(lo); U.uUnlitMax.value.copy(hi);
      U.uUnlitAmb.value = s.keys?.length ? keyed(s.keys, f, s.level ?? 0.14) : s.level ?? 0.14;
      U.uUnlitSun.value = s.sun ?? 0; U.uUnlitEps.value = s.eps ?? 0.05; U.uUnlitClip.value = s.clipBeams === false ? 0 : 1;
      const noShadow = s.noShadow !== false;
      scene.traverse((o) => {
        const me = o as THREE.Mesh | THREE.Sprite;
        if (!(me as THREE.Mesh).isMesh && !(me as THREE.Sprite).isSprite) return;
        for (const mt of Array.isArray(me.material) ? me.material : [me.material]) if (mt) patch(mt as Patchable);
        if (!noShadow || !(me as THREE.Mesh).isMesh || (me as THREE.InstancedMesh).isInstancedMesh) return;
        if (!shadow0.has(me)) shadow0.set(me, me.castShadow);
        me.getWorldPosition(wp);
        const inside = wp.x > lo.x && wp.x < hi.x && wp.y > lo.y && wp.y < hi.y && wp.z > lo.z && wp.z < hi.z;
        me.castShadow = inside ? false : shadow0.get(me)!;
      });
    };
    scene.onAfterRender = function (...args) { U.uUnlitOn.value = 0; prevA.apply(this, args); };
    return () => {
      scene.onBeforeRender = prevB; scene.onAfterRender = prevA; U.uUnlitOn.value = 0;
      for (const [o, c] of shadow0) o.castShadow = c;
    };
  }, [scene]);
  return null;
};

// ------------------------------------------------------------------------------------------------ B8 action bar
export const ActionBar: React.FC<{ spec: ActionBarSpec; f: number }> = ({ spec, f }) => {
  const { width } = useVideoConfig();
  if (f < spec.f0) return null;
  const fade = spec.fade ?? 6;
  const op = spec.f1 === undefined || f < spec.f1 ? 1 : Math.max(0, 1 - (f - spec.f1) / Math.max(1, fade));
  if (op <= 0) return null;
  const lines = Array.isArray(spec.text) ? spec.text : [spec.text];
  const px = (spec.px ?? 6) * (width / 1080), pitch = (spec.pitch ?? 10) * px;
  const h = (lines.length - 1) * pitch + 9 * px;
  return (
    <div style={{ position: "absolute", left: `${spec.x ?? 44}%`, top: `${spec.y ?? 49}%`, width: 0, height: 0, opacity: op, pointerEvents: "none" }}>
      {lines.map((t, i) => (
        <McText key={i} text={t} px={px} color={spec.color ?? "white"}
          style={{ position: "absolute", left: -(Math.max(1, textWidth(t)) * px) / 2, top: -h / 2 + i * pitch }} />
      ))}
    </div>
  );
};
