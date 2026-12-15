// mcshort: the 2K 60 fps final of a path R Minecraft short, in chunks that START on shot boundaries.
//   node scripts/mcshort/render_final.mjs <slug> "<Upload Title>" [--base short] [--max 1200] [--conc 2] [--audio <wav>]
//   [--scale 1.3333] [--only 3]
// Why chunks: a 2K render loses the WebGL context when one chunk crosses several set switches (mc-joaquin shots 10, 21;
// 1540-frame chunks died, <= 1250 lived). So: chunks of whole shots, at most --max frames (60 fps frames), concurrency 2.
// A chunk that fails is split at its middle shot boundary and retried; a one-shot chunk is retried once at concurrency 1.
// Chunks already rendered with the right frame count are kept (re-run = resume). Then concat -c copy + mux --audio
// (default out/<slug>/final/stems/mix.wav, else the project voice) -> out/<slug>/final/<Upload Title>.mp4.
// Run it with Bash run_in_background. One render command at a time on the shared GPU.
import path from "node:path";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
// REMOTION_TMP: optional temp folder for the bundle copies (~300 MB each), e.g. on a drive with more room
const TMP = process.env.REMOTION_TMP;
if (TMP) { fs.mkdirSync(TMP, { recursive: true }); process.env.TEMP = process.env.TMP = process.env.TMPDIR = TMP; }
const { bundle } = await import("../lib/bundle.mjs");
const { renderMedia, selectComposition } = await import("@remotion/renderer");

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const [slug, title] = args;
if (!slug || !title || title.startsWith("--")) throw new Error('usage: render_final.mjs <slug> "<Upload Title>" [--base short] [--max 1200] [--conc 2] [--audio wav]');
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "projects", slug, "anim/project.json"), "utf8"));
const base = opt("--base", "short");
const MAX = Number(opt("--max", "1200"));
const CONC = Number(opt("--conc", "2"));
const scale = Number(opt("--scale", String(4 / 3)));
const only = opt("--only", null);
const stage = (cfg.stage || `public/mc-preview/${slug}`).replace(/^public\//, "");
const plan = JSON.parse(fs.readFileSync(path.join(REPO, "public", stage, base, "plan.json"), "utf8"));
const FINAL = opt("--dir", path.join(REPO, "out", slug, "final"));
const PARTS = path.join(FINAL, "parts");
if (!args.includes("--dry")) fs.mkdirSync(PARTS, { recursive: true });
const safe = title.replace(/[<>:"/\\|?*]/g, "").replace(/\s+/g, " ").trim();
const DRY = args.includes("--dry");
const log = (s) => { console.log(s); if (!DRY) fs.appendFileSync(path.join(FINAL, "parts.log"), s + "\n"); };

// Chrome: CHROME_PATH / REMOTION_CHROME if set, else the usual Windows/macOS/Linux install, else Remotion's own browser
const CHROME_CANDIDATES = ["C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"];
const BROWSER = process.env.CHROME_PATH || process.env.REMOTION_CHROME || CHROME_CANDIDATES.find((p) => fs.existsSync(p)) || undefined;
const chromiumOptions = { gl: process.env.REMOTION_GL || "angle" };
const inputProps = { base: `${stage}/${base}` };
const serveUrl = await bundle({ entryPoint: path.join(REPO, "src/index.ts"), publicDir: path.join(REPO, "public") });
const composition = await selectComposition({ serveUrl, id: cfg.comp60, inputProps, browserExecutable: BROWSER, chromiumOptions });
const k = composition.fps / (plan.fps || 30);
// shot starts in composition frames; the last shot ends at the composition's end
const starts = plan.shots.map((s) => Math.round(s.startFrame * k)).sort((a, b) => a - b);
const END = composition.durationInFrames;

// greedy chunks of whole shots, each <= MAX frames (a single longer shot is its own chunk)
let chunks = [];
for (let i = 0; i < starts.length;) {
  let j = i + 1;
  while (j < starts.length && starts[j] - starts[i] <= MAX && (starts[j + 1] ?? END) - starts[i] <= MAX) j++;
  chunks.push([starts[i], (starts[j] ?? END) - 1]);
  i = j;
}
log(`${new Date().toISOString()} ${slug} ${cfg.comp60} ${composition.width * scale}x${composition.height * scale} ${END} f, ${chunks.length} chunks: ${chunks.map((c) => c.join("-")).join(" ")}`);
if (DRY) process.exit(0);
if (only) chunks = [chunks[Number(only) - 1]];

const partFile = ([a, b]) => path.join(PARTS, `${String(a).padStart(5, "0")}-${String(b).padStart(5, "0")}.mp4`);
const frameCount = (f) => {
  try {
    return parseInt(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_packets", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", f]).toString(), 10);
  } catch { return -1; }
};
const render = async ([a, b], conc) => {
  const out = partFile([a, b]);
  if (fs.existsSync(out) && frameCount(out) === b - a + 1) { log(`${a}-${b} kept`); return true; }
  const t0 = Date.now();
  try {
    await renderMedia({
      composition, serveUrl, codec: "h264", outputLocation: out, inputProps, frameRange: [a, b], scale, muted: true,
      concurrency: conc, crf: 16, browserExecutable: BROWSER, chromiumOptions, timeoutInMilliseconds: 240000,
      onBrowserLog: (l) => { if (l.type === "error") console.error(`  browser: ${l.text.slice(0, 200)}`); },
    });
  } catch (e) { log(`${a}-${b} FAILED conc ${conc}: ${String(e.message || e).slice(0, 160)}`); return false; }
  const n = frameCount(out);
  log(`${a}-${b} ok=${n === b - a + 1 ? 1 : 0} ${n} f ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  return n === b - a + 1;
};

const done = [];
const queue = [...chunks];
while (queue.length) {
  const c = queue.shift();
  if (await render(c, CONC)) { done.push(c); continue; }
  const inner = starts.filter((s) => s > c[0] && s <= c[1]);
  if (inner.length) {                                   // split at the middle shot boundary and retry both halves
    const m = inner[Math.floor((inner.length - 1) / 2)];
    queue.unshift([c[0], m - 1], [m, c[1]]);
    log(`${c.join("-")} split at ${m}`);
  } else if (await render(c, 1)) done.push(c);
  else { log(`${c.join("-")} failed twice as one shot: stop`); process.exit(1); }
}
if (only) process.exit(0);

done.sort((x, y) => x[0] - y[0]);
const list = path.join(PARTS, "list.txt");
fs.writeFileSync(list, done.map((c) => `file '${partFile(c).replace(/\\/g, "/")}'`).join("\n") + "\n");
const video = path.join(PARTS, "video.mp4");
execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", video]);
const mix = path.join(FINAL, "stems", "mix.wav");
const audio = opt("--audio", fs.existsSync(mix) ? mix : path.join(REPO, "projects", slug, cfg.voice || "audio/vo.wav"));
if (!fs.existsSync(mix) && !args.includes("--audio")) log(`WARN no stems/mix.wav: muxing ${audio} (voice only)`);
const final = path.join(FINAL, `${safe}.mp4`);
execFileSync("ffmpeg", ["-y", "-v", "error", "-i", video, "-i", audio, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-af", "apad", "-c:a", "aac", "-b:a", "320k", "-shortest", final]);
const n = frameCount(final);
log(`final ${final} ${n} f (${n === END ? "matches" : "MISMATCH vs " + END} the composition)`);
