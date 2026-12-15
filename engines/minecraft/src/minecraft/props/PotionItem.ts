// mc-villager B1: a held splash potion = the game's item render: item/potion_overlay tinted with the effect colour,
// item/splash_potion (the bottle) drawn on top, as one 16x16 sprite texture (cached per source + colour so the hand
// item caches in Mob.tsx / FirstPerson.ts keep one mesh). Used for the player's `hold` act with "item/splash_potion".
import * as THREE from "three";

export const POTION_KEY = "item/splash_potion";
export const POTION_OVERLAY = "item/potion_overlay";
/** Weakness (the game's effect colour 0x484D48); matches VillagerFx throws' default */
export const WEAKNESS = "#484D48";

const cache = new Map<string, THREE.Texture>();
/** the tinted bottle; null while either image is missing (an old staged set) */
export const potionTex = (bottle: THREE.Texture | undefined | null, overlay: THREE.Texture | undefined | null, color = WEAKNESS): THREE.Texture | null => {
  const bi = bottle?.image as CanvasImageSource | undefined, oi = overlay?.image as CanvasImageSource | undefined;
  if (!bottle || !overlay || !bi || !oi) return null;
  const id = `${bottle.uuid}|${overlay.uuid}|${color}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const cv = document.createElement("canvas"); cv.width = cv.height = 16;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.imageSmoothingEnabled = false;
  g.drawImage(oi, 0, 0, 16, 16);
  g.globalCompositeOperation = "multiply"; g.fillStyle = color; g.fillRect(0, 0, 16, 16);
  g.globalCompositeOperation = "destination-in"; g.drawImage(oi, 0, 0, 16, 16);
  g.globalCompositeOperation = "source-over"; g.drawImage(bi, 0, 0, 16, 16);
  const t = new THREE.CanvasTexture(cv);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace;
  cache.set(id, t);
  return t;
};
