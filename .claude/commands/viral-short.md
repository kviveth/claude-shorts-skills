---
description: Make a batch of monetizable TikTok shorts ("How YOU Invented…" series) with the cartoon-3d-short skill, free AI voice, two-part cliffhangers and a publish pack per video
argument-hint: "[topic | stories=N | minecraft]"
---

# /viral-short: TikTok shorts that qualify for Creator Rewards

Arguments: `$ARGUMENTS` (empty = next topic from `SERIES.md`, 1 story; `stories=3` = a batch of 3 two-part stories;
a word like `refrigerator` = that topic; `minecraft` = see "Minecraft later" at the bottom).

## Goal
Grow a TikTok account to Creator Rewards eligibility (US: 18+, personal account, 10,000 followers, 100,000 views in
the last 30 days) and earn on it. Payouts count **qualified views** (5 s+ watch; search views 30 s+) on **original
videos longer than one minute**. Every choice below serves three numbers: watch-through, follows, comments.

## Step 0: setup (first run on a PC only; skip what is already there)
This command runs on the user's Windows PC in a Claude desktop app **Code** session. Check, fix, then go on:
1. Tools: `git`, `node` (20+), `python`, `ffmpeg` on PATH. Missing → tell the user the one `winget install` line
   (`Git.Git`, `OpenJS.NodeJS.LTS`, `Python.Python.3.12`, `Gyan.FFmpeg`) and stop until they confirm.
2. Repo: if this folder is not `kviveth/claude-shorts-skills`, clone it into `./claude-shorts-skills`.
3. Skills: copy every folder in the repo's `skills/` to `%USERPROFILE%\.claude\skills\` when missing or older.
   Then `python ~/.claude/skills/free-voiceover/scripts/free_voice.py setup` (downloads the free voice model once).
   If any skill was newly copied, tell the user to start a new session and run `/viral-short` again.
4. Remotion project: follow the `cartoon-3d-short` skill (its README, `templates/diorama/`, `references/RENDERING.md`)
   to set up the project once. Do not upgrade package versions.

## The series (fixed decisions; do not re-ask)
- **Skill:** `cartoon-3d-short`, **Formula C "How You Invented X"** (evolution ladder, `references/STORYTELLING.md`
  + `references/formula-evolution-ladder.md`). **Look:** diorama (house style, `templates/diorama/`).
- **Series name / title:** `How YOU Invented the <Thing> (Part 1)` / `(Part 2)`. Episode number lives in the caption
  (`#3`), not the title. Keep `SERIES.md` in the project root: episode no., topic, slugs, post dates, 7-day stats.
- **Topics:** one surprising, true, physical cause-and-effect story per invention, with a dramatic failure in the
  middle. Never a topic already in `SERIES.md` or in the repo's demo videos (electricity, lighthouse, elevator brake,
  cobblestone generator, mob farm). Queue (use in order unless the user names one): refrigerator, parachute,
  lock and key, umbrella, eyeglasses, soap, the elevator's ancestor (crane), fire extinguisher, the toilet, glass.
- **Original only:** our own script, characters and shots; never copy another creator's lines, twists or characters,
  never name a reference channel.

## Every story = two videos
- **Length:** each part **65–80 s** (target 70 s; hard floor 62 s, checked with `ffprobe` on the final file).
  ~3 words/s → **200–235 spoken words per part**. Too short → add a ladder rung, never pad with pauses.
- **Part 1:** hook → 4–5 rungs → ends on the most dramatic **failure** rung (explodes, poisons, collapses, falls),
  cut on the peak, last line `"…Part 2 tomorrow."`. The failure must be a researched real fact.
- **Part 2:** 3 s recap that also works for a cold viewer (`"You built X… but it kept <failing>."`) → remaining rungs
  → **twist rung** (`"That <feature> isn't <odd> by mistake."`, the hidden reason) → cosy tag (three items, the last
  one funny and true) → payoff `"Congratulations, you have built a <thing>."` → one-line question for comments
  (`"Would you have trusted the first one?"`). Part 2 must make sense without Part 1.
- **Hook (both parts):** write **3 hook candidates**, score each 1–10 on curiosity, clarity in 1.5 s and visual
  weirdness, use the winner and show all three to the user in one line. Rules: the strangest picture of the story is
  on screen at frame 0; the spoken hook is ≤ 10 words and second person; no logo, title card, greeting or slow
  establishing shot.

## Pipeline (follow the cartoon-3d-short skill; these are the overrides)
1. **Topic + facts:** `sources.md`, every claim a link the user can open plus a one-line summary per source.
   **GATE (the only creative stop):** send the user both scripts (Part 1 + Part 2), the 3 hooks with scores and the
   sources list; wait for "ok". After that, "just do it" until the batch is delivered.
2. **Voice:** skill `free-voiceover`, voice `am_adam`, speed 1.05, gap 200 ms (from `PREFS.md`). Never ElevenLabs
   unless the user names it. Check words marked `guess` in `words.json`.
3. **Build + render:** per the skill (director plan, review rounds, 2K final 1440x2560). Characters in the Shorts
   safe zone.
4. **Captions:** skill `captions` with `--alpha` (`captions_alpha.mov`).
5. **Two exports per part** in `out/tiktok/<slug>/`:
   - `<Title>_tiktok.mp4`: final + `captions_alpha.mov` overlaid (`ffmpeg -i final.mp4 -i captions_alpha.mov
     -filter_complex "[0:v][1:v]overlay=0:0" -c:a copy …`) + the hook text (≤ 6 words, big, top-centre, inside the
     safe zone) for the first 2 s. This overrides the skill's "no text in the video" rule, for TikTok only.
   - `<Title>_clean.mp4`: no text, for YouTube Shorts and Instagram Reels (cross-post the same day).
6. **Checks before delivery:** `ffprobe` duration ≥ 62 s, frame 0 shows the hook picture, audio peaks ≤ -1 dBTP,
   captions never cover a face, nothing important in the bottom 25 % (TikTok UI).

## Publish pack: `out/tiktok/<slug>/POST.md`, one block per part
- Title (as above) and on-screen hook text.
- Caption: 1 curiosity line + `#<episode>` + `Part 1/2` + 3–5 hashtags (mix: `#howitsmade #history #inventions
  #learnontiktok #fyp`-style; pick per topic).
- Pinned comment: Part 1 → `"Part 2 is up 👉 @… / on my profile"` (user edits after posting); Part 2 → the question.
- When to post: Part 1 on day N, Part 2 on day N+1, same time. Rotate three test slots (e.g. 12:00, 18:00, 21:00
  local) across episodes and log which slot each used in `SERIES.md`.
- No AI-generated label (user decision: stylised cartoon, not realistic).
- Reply-with-video idea: one line suggesting which comment to answer with a short follow-up.

## Batch rules
- Default: 1 story (2 videos) → stop for the user's notes. `stories=N` after the first approved story: N stories,
  scripts for all N in one gate, then build without stopping. Posting rhythm: one video a day.
- Write progress to `SERIES.md` / the story folder after each step so a new session can continue.
- End of batch: list each file, its duration, and what the user does next (post order + dates). Also remind them
  to log 7-day views/followers in `SERIES.md`; the next `/viral-short` reads it and favours the formats and slots
  that did best.

## Minecraft later
When the user has Minecraft Java Edition installed: same rules (65–80 s parts, hook, two-part cliffhanger, publish
pack, free voice). Use `minecraft-story` (shorten its 2:15 default to the two-part 65–80 s structure) or the
`minecraft-shorts` "how you built X" ladder. Textures come from the user's own `.jar` (engine README).
