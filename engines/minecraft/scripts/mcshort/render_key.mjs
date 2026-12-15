// mcshort: key stills of any Minecraft-mode project from one bundle (GPU, scale 0.4).
//   node scripts/mcshort/render_key.mjs <slug> <base> [sid,sid,...] [label,label,...]
//   frames from out/<slug>/<base>/frames.json (python scripts/mcshort/keys.py frames ...), stills next to it.
//   Composition = projects/<slug>/anim/project.json "comp", with inputProps.base = mc-preview/<slug>/<base>.
//   KEY_SCALE (default 0.4), KEY_PROPS='{"post":{"atmo":false}}' extra input props.
// One render command at a time on the shared GPU; render only the shots you changed.
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
// REMOTION_TMP: optional temp folder for the bundle copies (~300 MB each), e.g. on a drive with more room
const TMP = process.env.REMOTION_TMP;
if (TMP) { fs.mkdirSync(TMP, { recursive: true }); process.env.TEMP = process.env.TMP = process.env.TMPDIR = TMP; }
const { bundle } = await import("../lib/bundle.mjs");
const { renderStill, selectComposition } = await import("@remotion/renderer");

const [slug, base, onlyArg, labArg] = process.argv.slice(2);
if (!slug || !base) throw new Error("usage: render_key.mjs <slug> <base> [sids] [labels]");
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "projects", slug, "anim/project.json"), "utf8"));
const OUT = path.join(REPO, "out", slug, base);
const secM = /^key-(\d+)/.exec(base);  // base key-<n>: default to section n's shots, never all of them
const secRange = secM && cfg.sections?.[secM[1]];
const only = onlyArg ? onlyArg.split(",") : null;
const inSection = (sid) => !secRange || (secRange[0] <= sid && sid <= secRange[1]);
const labels = labArg ? labArg.split(",") : null;
const frames = JSON.parse(fs.readFileSync(path.join(OUT, "frames.json"), "utf8"));
// Chrome: CHROME_PATH / REMOTION_CHROME if set, else the usual Windows/macOS/Linux install, else Remotion's own browser
const CHROME_CANDIDATES = ["C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"];
const BROWSER = process.env.CHROME_PATH || process.env.REMOTION_CHROME || CHROME_CANDIDATES.find((p) => fs.existsSync(p)) || undefined;
const chromiumOptions = { gl: process.env.REMOTION_GL || "angle" };
const stage = (cfg.stage || `public/mc-preview/${slug}`).replace(/^public\//, "");
const inputProps = { base: `${stage}/${base}`, ...JSON.parse(process.env.KEY_PROPS ?? "{}") };
const scale = Number(process.env.KEY_SCALE || 0.4);
const serveUrl = await bundle({ entryPoint: path.join(REPO, "src/index.ts"), publicDir: path.join(REPO, "public") });
const composition = await selectComposition({ serveUrl, id: process.env.KEY_COMP || cfg.comp, inputProps, browserExecutable: BROWSER, chromiumOptions });
for (const [sid, labs] of Object.entries(frames)) {
  if ((only && !only.includes(sid)) || (!only && !inSection(sid))) continue;
  for (const [label, frame] of Object.entries(labs)) {
    if (labels && !labels.includes(label)) continue;
    const t0 = Date.now();
    await renderStill({
      composition, serveUrl, frame, output: path.join(OUT, `${sid}_${label}.png`), imageFormat: "png", scale, inputProps,
      browserExecutable: BROWSER, chromiumOptions, timeoutInMilliseconds: 180000,
      onBrowserLog: (l) => { if (l.type === "error") console.error(`  browser: ${l.text.slice(0, 200)}`); },
    });
    console.log(`${sid}_${label} f${frame} ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
}
