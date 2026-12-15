// A name tag the game's way (EntityRenderer.renderNameTag): white text in the game's font (mcFont.ts, 1 px
// advance gap, space 4 px), on a box of black at 25 % opacity from x -1 to the text width and 10 px tall, 0.025 blocks
// per font pixel, always facing the camera, drawn on top of everything (depth test off). Its depth is written so the
// depth-of-field keeps it sharp.
import React, { useMemo } from "react";
import * as THREE from "three";
import { mcFontLoaded, mcGlyph as glyph } from "./mcFont";


/** the text width in font pixels (each glyph advances its width + 1) */
export const tagWidth = (text: string) => [...text].reduce((s, ch) => s + glyph(ch).w + 1, 0);

const texCache = new Map<string, THREE.Texture>();
const tagTexture = (text: string) => {
  const hit = texCache.get(text);
  if (hit) return hit;
  const W = tagWidth(text) + 1, H = 10, S = 4;
  const cv = document.createElement("canvas"); cv.width = W * S; cv.height = H * S;
  const g = cv.getContext("2d")!;
  g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(0, 0, W * S, H * S);
  g.fillStyle = "#ffffff";
  let x = 1;
  for (const ch of text) {
    const gl = glyph(ch);
    gl.rows.forEach((row, y) => { for (let b = 0; b < 8; b++) if (row & (1 << b)) g.fillRect((x + b) * S, (y + 1) * S, S, S); });
    x += gl.w + 1;
  }
  const t = new THREE.CanvasTexture(cv);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace;
  if (mcFontLoaded()) texCache.set(text, t);
  return t;
};

/** `at` = the point the tag's bottom edge sits on (world); `size` = scale on the game's 0.025 blocks per font pixel;
 *  `px` (mc-chickenfall far read) = a constant box height on screen instead, in px of a 1920 px tall frame (the text
 *  cap height is 0.7 of it), whatever the distance or the parent's scale; `gapPx` lifts it that many px off `at` */
export const NameTag: React.FC<{ text: string; at: [number, number, number]; size?: number; opacity?: number; px?: number; gapPx?: number }> = ({ text, at, size = 1, opacity = 1, px, gapPx = 0 }) => {
  const sprite = useMemo(() => {
    // drawn over everything (depth func always) but it still writes its own depth: with the depth test off WebGL writes
    // no depth, and the lens blur / fog then treat the tag as the far background behind it (letters blurred away)
    const m = new THREE.SpriteMaterial({ map: tagTexture(text), transparent: true, depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true, fog: false, toneMapped: false });
    const s = new THREE.Sprite(m);
    s.center.set(0.5, 0);
    s.renderOrder = 1100;
    s.frustumCulled = false;
    return s;
  }, [text]);
  const W = tagWidth(text) + 1, u = 0.025 * size;
  sprite.scale.set(W * u, 10 * u, 1);
  sprite.center.set(0.5, px ? -gapPx / px : 0);
  sprite.onBeforeRender = px
    ? (_r, _s, cam) => {
      // the world height that is `px` px on screen at the tag's depth, undone by the parent's scale
      const pc = cam as THREE.PerspectiveCamera;
      if (!pc.isPerspectiveCamera) return;
      const p = new THREE.Vector3().setFromMatrixPosition(sprite.matrixWorld), cp = new THREE.Vector3().setFromMatrixPosition(pc.matrixWorld);
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(pc.getWorldQuaternion(new THREE.Quaternion()));
      const d = Math.max(0.1, p.sub(cp).dot(fwd)), h = (px * 2 * d * Math.tan((pc.fov * Math.PI) / 360)) / 1920;
      const ps = sprite.parent ? sprite.parent.getWorldScale(new THREE.Vector3()).y : 1;
      sprite.scale.set((W / 10) * h / ps, h / ps, 1);
      sprite.updateMatrixWorld();
      sprite.modelViewMatrix.multiplyMatrices(pc.matrixWorldInverse, sprite.matrixWorld);
    }
    : () => {};
  (sprite.material as THREE.SpriteMaterial).opacity = opacity;
  sprite.visible = opacity > 0.01;
  return <primitive object={sprite} position={at} />;
};
