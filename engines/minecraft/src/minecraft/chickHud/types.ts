// mc-chickenfall HUD spec: direction.json shots[sid].chickHud. All frames are KEY frames (30 fps) local to the shot;
// positions are % of the picture (1080x1920) unless said otherwise; sizes are screen px per sprite / font pixel at
// 1080 wide. README with a JSON example per piece: projects/mc-chickenfall/FX.md "## Wave A: fx-hud".
import type { Anchor, EaseName, Keys, McColor } from "./common";

/** the real hardcore hearts row (top-left, x 6-40 %, y 9-11 %) */
export type HeartsSpec = {
  /** [frame, health in HALF hearts 0..20] keys, linear, rounded up to whole half hearts (default 20 = full).
   *  Every drop blinks the row the vanilla way (1 s, lost part in the pale blinking sprite) and drops the lost piece. */
  keys?: Keys;
  /** frames that start a shimmer: a hop wave runs along the row with a glint (16 "hearts hold") */
  pulse?: number[];
  /** top-left corner % (default 6, 9) and px per sprite pixel (default 4.5: 81 x 9 sprite px = 365 x 41 px) */
  x?: number; y?: number; px?: number;
  /** drop the lost half heart as a falling piece (default true) */
  drop?: boolean;
};
/** a small heart row over an actor (the imagined ghost YOU); hp 0 -> the row empties, holds 6 f, then poofs */
export type GhostHeartsSpec = Anchor & {
  keys?: Keys;
  /** px per sprite pixel (default 3) */
  px?: number;
  /** pops in / out (frames) */
  in?: number; out?: number;
  /** drop each lost half heart as a falling piece (default false: a draining row would trail pieces) */
  drop?: boolean;
};
/** ONE big hardcore heart pulsing at the centre (13 @hardcore: x 50 %, y 31 %) */
export type BigHeartSpec = Anchor & {
  /** pop-in frame */
  f: number;
  /** fade-out start (6 f) */
  out?: number;
  /** px per sprite pixel (default 14: 126 px, y 28-34 %; the beats scale it to ~142) */
  px?: number;
  /** heartbeat period in frames (default 22) */
  period?: number;
};
/** the fall timer (top-right, x 62-80 %, y 9-12 %): vanilla clock icon + seconds with one decimal */
export type TimerSpec = {
  /** N13 [frame, seconds] keys from the keying code (linear between keys): equal values = frozen. */
  table: Keys;
  /** pop-in frame (02 @peak) */
  in?: number;
  /** the frame 0.0 turns over to `flipText` (16 @berries + ~2 f); <= 0 = already flipped (no turn) */
  flip?: number;
  /** default "0:15" */
  flipText?: string;
  /** under this the seconds go red and tick-pulse (default 3; 0 = never) */
  warn?: number;
  /** top-left % (default 62, 9.2); icon px per pixel (default 3.75 = 60 px), font px (default 7.5) */
  x?: number; y?: number; px?: number; fontPx?: number;
  /** mc-joaquin: the stopwatch text format: "s1" (default, "9.4"), "s" ("9.4 s"; whole values drop the decimal: "20 s"),
   *  "m:ss" ("5:10") */
  format?: "s1" | "s" | "m:ss";
  /** mc-joaquin: the frame the stopwatch stops: the value holds (no warn colour) and the box scales up to `stopScale`
   *  (default 1.6) with an overshoot, about its centre, plus a glint */
  stop?: number; stopScale?: number;
  /** mc-joaquin: fade-out (shrink to 0) start frame, over 7 f */
  out?: number;
};
/** 19-20: a chicken-icon copy splits off the timer and counts m:ss up (to 7:00) */
export type SplitTimerSpec = {
  /** the split frame; <= 0 = already split (no slide) */
  f: number;
  /** [frame, seconds] keys (linear), e.g. [[f, 15], [land, 420]]; the last key's value = the landing stamp */
  table: Keys;
  /** where the copy settles, top-left % (default 62, 13.4) */
  x?: number; y?: number; px?: number; fontPx?: number;
};
/** a big rolling number (odometer digits in the vanilla font) */
export type CounterSpec = Anchor & {
  /** [frame, value] keys */
  keys: Keys;
  /** easing of every segment (default "linear") */
  ease?: EaseName;
  /** pop-in / shrink-away frames */
  in?: number; out?: number;
  /** font px (default 14 for the Y counter, 12 for damage) */
  size?: number;
  color?: McColor;
  /** text before / after the number (numbers and icons only on screen, e.g. "-" or "%") */
  prefix?: string; suffix?: string;  /** mc-villager: thousands commas ("1,000"; off by default, old shorts unchanged) */
  commas?: boolean;
};
/** a stamped label: "x64", "-80%", "5", "300", "1" */
export type LabelSpec = Anchor & {
  text: string;
  /** in frame; out frame (6 f) */
  f: number; out?: number;
  /** font px (default 8) */
  size?: number;
  color?: McColor;
  /** "pop" (default: backOut) or "stamp" (drops from 1.8x with a thump shake) */
  style?: "pop" | "stamp";
  /** an icon left of the text: "arrow" (the inventory's crafting arrow), "clock", "heart", "bucket", "chicken" */
  icon?: "arrow" | "clock" | "heart" | "bucket" | "chicken";
  /** mc-joaquin: a red strike draws through the label from this frame (5 f, left to right, a small shake) */
  cross?: number;
  /** strike colour (default vanilla red #FF5555) */
  crossColor?: string;  /** mc-villager: an item sprite left of the text instead of `icon`: an fx-store key ("item/iron_ingot",
   *  public/mc-preview/_fx, scripts/mc_fx_textures.py); `glint` = the enchant shimmer over it */
  item?: string; glint?: boolean;
};
/** an item icon (the ghost water bucket), optional red X stamp, pop away */
export type ItemIconSpec = Anchor & {
  /** sprite name in hud/ (default "water_bucket") */
  item?: string;
  f: number;
  /** px per sprite pixel (default 6 = 96 px) */
  px?: number;
  /** pale, see-through, glowing (default true) */
  ghost?: boolean;
  /** the red X stamps on */
  xAt?: number;
  /** pops away */
  out?: number;
  /** mc-villager: the enchant shimmer over the sprite. `item` with a "/" ("item/enchanted_book") loads from the fx store */
  glint?: boolean;
  /** mc-villager R9: the icon catches fire at `burn` (flames lick up over 3 f), chars dark, and from `ash` (default
   *  burn + 6) crumbles into grey ash flakes that drift down for 24 f */
  burn?: number; ash?: number;
};
/** the vanilla survival inventory over the picture */
export type InventorySpec = {
  open: number; close?: number;
  /** the doll skin: "ruby" or another name (hud/skin_<name>.png) */
  skin?: string;
  /** [from, to] frames: the slot highlight sweeps the hotbar, then the grid rows bottom-up */
  sweep?: [number, number];
  /** centre % (default 44, 40: the middle of the safe zone) and px per GUI pixel (default 4.5: 792 x 747 px) */
  x?: number; y?: number; px?: number;
  /** the darkening behind the screen (default 0.45) */
  shade?: number;
  /** doll turn in degrees (default 24, the vanilla doll faces the mouse a bit) */
  yaw?: number;
};
/** the hardcore death screen: red gradient + "Game Over!" */
export type DeathSpec = {
  /** the red overlay starts (6 f fade in) */
  f: number;
  /** "Game Over!" stamps (default f + 6) */
  stamp?: number;
  /** fade out start and length (default none / 12) */
  out?: number; outLen?: number;
  /** title centre % (default 50, 24) and font px (default 12) */
  x?: number; y?: number; size?: number;
};

export type ChickHudSpec = {
  /** [frame, 0..1] the IMAGINED dim of the REAL HUD (hearts row + timers) to 40 % at 1. Default: the shot's
   *  imagine.keys (so the HUD dims with the imagined look); [[0, 0]] = never. */
  dim?: Keys;
  hearts?: HeartsSpec;
  ghostHearts?: GhostHeartsSpec[];
  bigHeart?: BigHeartSpec;
  timer?: TimerSpec;
  splitTimer?: SplitTimerSpec;
  yCounter?: CounterSpec;
  damage?: CounterSpec[];
  labels?: LabelSpec[];
  itemIcons?: ItemIconSpec[];
  inventory?: InventorySpec;
  death?: DeathSpec;
};
