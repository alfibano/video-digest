# Video Digest App — design

Status: design approved for planning once the owner signs off · 2026-12-07

## 1. Intent

Video Digest turns a video (YouTube link or local file) into a detailed Word study sheet. Today it
is a skill run inside an AI coding agent (Claude Code, Codex…): the Python scripts extract, and the
host agent itself writes the sheet. That limits it to people who live in a terminal.

The app changes the scale: anyone who downloads the project from GitHub gets a local application,
used in a web browser, that installs its own tools, drives an AI tool on its own, processes batches
of up to 10 videos, and keeps a searchable **library** of the resulting sheets. The project is a
learning platform: the library, not a one-shot converter, is the destination.

## 2. Users and platforms

- Anyone who downloads it from GitHub; not only developers.
- Desktop/laptop only: Windows, macOS, Linux, with or without a graphics card. No smartphone in this
  version (the layout must still adapt to window sizes).
- Interface in French first; every visible string goes through an i18n layer from day one so other
  languages are added later without code changes.

## 3. Goals, non-goals, anti-goals

Goals
- One-line install, first-launch wizard, AI tool detection, batch of ≤ 10 videos with live
  per-video progress, library with search, AI questions, folders/themes.
- Two ways to use the same engine: (1) command line inside an AI tool, as today, improved;
  (2) the browser app.
- Replace Python with TypeScript, keeping speed and quality (spike, §11).

Non-goals (this version)
- Smartphone or remote/multi-user hosting; accounts and logins.
- Signed native installers or `.exe` packaging.
- Blind comparison of writer models (dropped).
- An interactive terminal inside the UI.

Anti-goals (failure even if it "works")
- Spending AI tokens on anything predictable (progress, ETA, status text are computed, never
  generated).
- Sending a user's personal video content to an online AI without consent (unless they switched
  consent off).
- Losing a finished sheet: cleanup never touches `docs_output/`; deletion always goes to the
  Recycle Bin/Trash, never a permanent delete.
- Fragile native build steps on the user's machine for the common path.

## 4. Modes of use

| Mode | Who | Entry |
|---|---|---|
| CLI / agent skill | terminal-comfortable users inside Claude Code, Codex, Gemini-CLI, OpenClaw, Antigravity | `video-digest <url-or-path> …` commands, as today's `analyze_video.py` / `prepare_sheet.py` / `render_sheet.py` |
| Browser app | everyone | `install` one-liner, then `npm start` (or `npx video-digest` when Node is already present); the browser opens automatically |

Both modes call the **same engine** library. The app adds a UI, a scheduler and automatic AI
driving (including step-4 sheet writing, which today is done by the host agent session).

Both modes share **one installation**: same `docs_output/`, `library/`, `_temp/` and library
index, so a sheet made from the CLI appears in the app's library. The `<video>.analysis/`
next-to-the-video layout is retired. In CLI mode the host agent still writes the sheet itself (no
extra AI cost), as today; SKILL.md is rewritten for the TypeScript CLI.

## 5. Folders (inside the install folder chosen at first launch)

| Folder | Content | Lifetime |
|---|---|---|
| `docs_output/` | the Word sheets, and nothing else | permanent; never cleaned automatically |
| `library/<video name>/` | "light material": full corrected transcript, metadata, chapters, the sheet's structured content, one thumbnail (~50 KB), ~10 preview images (~300 KB total) | permanent until the user deletes the sheet |
| `_temp/` | working folders: downloaded video, audio, all frames, OCR, intermediate JSON | purgeable at will; per-video cleanup after processing (default on) |
| app data | settings, library index database | permanent |

API keys are stored only on the user's machine, outside the project/install tree's shareable parts,
never shown in clear after entry, never logged.

## 6. Screens

Top bar: logo · **Nouveau lot** · **Bibliothèque** · **Paramètres** · current AI (e.g. "Claude Code ·
Opus") with a status dot. Dark, sober, modern; motion used for state changes, not decoration.
Mock-ups from the brainstorming session: `ecrans-v1.html`, `bibliotheque-v2.html` (local only).

### 6.1 First launch (wizard, once)
1. Choose install folder (shows what will live there).
2. Tool check and install, each with its own state and progress: ffmpeg, yt-dlp, whisper.cpp
   (GPU build when a supported GPU is found, else CPU), Whisper model download (size announced:
   the Windows CUDA build is ~735 MB), OCR models, GPU detection.
3. Choose the AI → opens Settings.

### 6.2 Settings
- **Detected AI tools**, one card each: Claude Code, Codex, Gemini-CLI, OpenClaw, Antigravity (`agy`).
  Detection uses three signals: config folder in the user profile (`~/.claude`, `~/.codex`,
  `~/.gemini`, …) → used before; an auth/credentials file in it → signed in; executable found
  (PATH, npm global prefix, usual install locations) → launchable. States: ready · installed but not
  signed in (show the one command to run in a normal terminal) · config found but executable missing
  (let the user point to it) · absent. A **Test** button sends a tiny prompt (~1 cent) and confirms.
- **Universal connector**: provider (Anthropic, OpenAI, Gemini, GLM, Kimi, DeepSeek, any
  OpenAI-compatible or local endpoint by URL), API key (masked), model from a dropdown, Test button.
- One main choice: "which AI to use". Two models are derived automatically, as today: a low-cost
  sibling for transcript correction, the default model for sheet writing; overridable under
  **Avancé**.
- **Consent switch**: ask before sending a local video's content to an online AI — on by default.
- Avancé: models, sheet language (defaults to UI language), concurrency limits.

### 6.3 New batch
- Input for up to 10 entries: YouTube links or local file paths (paste, or a **Parcourir** dialog
  served by the local server since a browser cannot reveal real paths).
- Checkbox **Nettoyer les fichiers de travail après traitement** — checked by default.
- Sheet language selector.
- One card per video: title, six step segments (Téléchargement · Transcription · Correction ·
  Analyse · Rédaction · Document) coloured done / running / waiting, a percent or ETA, a one-line
  **status bar** of scrolling messages (expandable to the full log), and **Ouvrir la fiche** when
  done. Waiting states are explicit ("en attente de transcription · 1ᵉʳ dans la file").

### 6.4 Library
- Left column: folders and themes; drag a tile onto a folder/theme to file it.
- Search: instant full-text search (no AI) over titles and content; and an **ask the AI** box for
  vague queries ("videos about the end of work") — the AI gets a compact catalogue (title, summary,
  themes per sheet) and returns matching sheets with a reason.
- Tiles: thumbnail; on hover the ~10 preview images play like the video unrolling; title, channel,
  duration, date, themes; background colour chosen by the user.
- Tile icons (name on hover): **Ouvrir** · **Poser une question à cette vidéo** (chat grounded on the
  full kept transcript, going beyond the sheet) · **Supprimer** (Recycle Bin, red, set apart).
- Tile **⋯** menu (top right): Relancer l'analyse · Couleur · Modifier les thèmes.
- **Relaunch = full new analysis** (re-download from YouTube; a local video must still exist).
- Themes may be proposed by the AI when a sheet is created; the user accepts or edits them.

## 7. Processing and scheduling

Per video: fetch → extract (frames, key frames, captions or Whisper) → correct → bundle (chapters,
OCR) → write sheet (AI) → render DOCX → file into library → optional cleanup of its `_temp` folder.

All videos start at once and show progress; heavy work goes through resource pools so the PC is not
choked: ~3 concurrent downloads; 1 GPU transcription at a time (2 when CPU-only); other CPU work
(frames, OCR, render) for 1–2 other videos meanwhile; a few concurrent AI calls. Progress text is
computed from tool output (percent, speed, ETA, current step) — never from an AI.

Existing engine rules stay: resumable stages, refusal on changed parameters, outputs only in the
video's work folder, captions before Whisper, correction retries, consent exit, cost accounting.
A known defect to fix in the port: manifests store absolute paths, so moving/renaming a folder
breaks resume.

## 8. AI integration

The app launches the chosen tool as a child process, headless, and reads structured output:
`claude -p --output-format json`, `codex exec --json`, `gemini -p` (JSON output), `openclaw infer
model run --json`, `agy -p --output-format json`; or calls the provider API directly for the
universal connector. Tasks: transcript correction, sheet writing (with selected frame images),
library question answering, per-video Q&A, theme suggestions. Every call records model, tokens and
cost when available.

Consent (§6.2), unchanged from today's engine: a fetched public URL is never asked; a **local**
video is asked whenever the selected provider is remote. Every CLI tool counts as remote (they call
cloud models); the universal connector counts as local only when the user declares a local
endpoint, which is a trust statement (a localhost proxy may still forward online).

Images for sheet writing: the sheet prompt and schema are ported verbatim from `prepare_sheet.py` /
`sheet_schema.py`. Agentic CLI tools receive the frame image paths and read them; the universal
connector sends images inline and requires a vision model (non-vision models are refused at Test
time with a clear message). A tool whose headless run is unverified ships labelled "expérimental".
If a tool cannot read images, the sheet is written from text and OCR only, and the sheet says so.

## 9. Cleanup and deletion

- Default: after a video's sheet is filed, its `_temp` working folder goes to the Recycle Bin/Trash.
- Unchecked: the working folder stays in `_temp/`, which the user can purge any time.
- Deleting a sheet from the library sends its DOCX and its `library/<video name>/` folder to the
  Recycle Bin/Trash. Nothing is ever permanently deleted by the app.

## 10. Installation

- `install.ps1` (Windows) and `install.sh` (macOS/Linux), run by one line copied from the README.
  They check Node (≥ 22); if missing or too old they download an official **portable** Node into the
  app folder (no admin rights, system untouched); then fetch the app and run `npm start`.
- `npx video-digest` for users who already have Node.
- The first-launch wizard then installs the media/AI-side tools (§6.1).

## 11. Technology (approach A, chosen)

- **TypeScript** everywhere; one repository with three parts: `engine` (library), `cli`, `app`.
- **Server**: Node.js + Fastify on localhost; spawns tools; owns the scheduler; pushes progress to the
  browser (server-sent events or WebSocket — builder's call).
- **UI**: Svelte 5 + Vite, built to static files served by the local server.
- **Library store**: SQLite through Node's built-in `node:sqlite` (no native addon); FTS5 full-text
  search verified working with accent-insensitive matching (Node 24, SQLite 3.50; prints an
  experimental-API warning).
- **Engine dependencies**: ffmpeg and yt-dlp as downloaded binaries; whisper.cpp official binaries
  for transcription; PaddleOCR ONNX models in Node for OCR; a Node DOCX library for rendering.

Spike, 10-minute excerpt of the reference test video, RTX 3050 Ti laptop:

| Check | Python today | JS-side replacement | Result |
|---|---|---|---|
| Transcription, GPU | faster-whisper 26.0 s (beam 5) | whisper.cpp CUDA 12.4 build 26.7 s (greedy; 136 s with beam 5) | parity |
| Transcription, CPU | 307.8 s (int8, beam 5) | whisper.cpp CPU 138.8 s (greedy) | faster |
| OCR on key frames | rapidocr | `@gutenye/ocr-node` (PaddleOCR ONNX) ≈ same text, ~0.6 s/frame | parity |
| OCR alternative | — | tesseract.js | unusable on video frames |
| Headless Claude Code / Codex | — | JSON result with cost / tokens | works |
| Gemini-CLI, OpenClaw, Antigravity | — | not installed on the test PC; documented headless modes | to verify |

Consequences: no Python for end users; whisper.cpp is a downloaded binary like ffmpeg; macOS gains
GPU (Metal) transcription; Linux has no official CUDA prebuilt.

whisper.cpp distribution: Windows uses the official release binaries (CPU, CUDA 12.4). For macOS
(arm64, Metal) and Linux (x64 CPU, plus Vulkan for GPUs) the project's own CI builds whisper.cpp
from a pinned upstream tag and publishes the binaries as release assets with checksums; the wizard
downloads them. No compiler is needed on the user's machine.

Local server security: bound to 127.0.0.1 only; a random token per launch carried by the opened URL
(then a cookie); every request checks the token and the Host/Origin headers. Without it, any web
page in the browser could make the server spawn processes or browse files.

## 12. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | Svelte 5 UI + separate Fastify server + shared engine | simplest, lightest, built-in motion; fewer Svelte contributors than React | **chosen** |
| B | Same split, React UI | biggest ecosystem; more code and libraries for motion and drag-and-drop | not chosen |
| C | Full-stack framework (SvelteKit / Next.js) | built for websites, fights long-running child-process jobs | rejected |

## 13. Decided by the owner

Two modes (CLI + browser app); browser app over `.exe`; desktop only; FR first, i18n-ready;
install folder chosen at first launch; `docs_output/` holds only Word sheets; `_temp/` purgeable,
including downloaded videos; library keeps texts only (transcript, metadata, chapters) in a folder
named after the video, plus thumbnail and ~10 preview images; cleanup checkbox checked by default;
consent asked by default, switchable off; AI tool detection for the five tools + universal API-key
connector with model dropdown; status bar of computed messages, no AI; limited concurrency with a
progress bar per video; library with folders/themes, drag-and-drop filing, colours, full-text and
AI search, per-video questions; tile icons + ⋯ menu holding Relaunch; relaunch is a full new
analysis; approach A; install scripts provide Node when missing.

## 13b. Delivery order (owner-approved)

Each milestone is usable on its own.
1. **Engine in TypeScript + CLI mode**, at parity with Python on the reference video (definition
   below); the Python engine is then retired.
2. **App: first launch, Settings, New batch** with per-video progress and opening sheets.
3. **Library basics**: tiles, folders/themes, drag-and-drop, colours, full-text search, delete,
   relaunch.
4. **Library AI features**: ask-the-AI search, per-video questions, theme suggestions.
5. **Install scripts** and macOS/Linux finishing.

Parity (milestone 1), measured on the reference video used during development (its Python outputs
are kept locally by the maintainer, not in the public repo): same transcript text when captions
exist; Whisper text of comparable quality on a fixed excerpt (reviewed side by side, no fixed WER
threshold); same chapters and frame timestamps under the same sampling settings; OCR text
equivalent on key frames; sheet JSON valid against the same schema; DOCX style-faithful — two
columns, callouts, references, facts and cost lines — not pixel-identical. A self-test suite
equivalent to today's `selftest.py` stays green.

Platforms and testing: Windows is tested on real hardware. macOS and Linux are covered by automated
CI runs (install, tool download, start-up, unit tests with mocked tools) and announced in the README
as "not yet tested on real machines" until someone reports a real run.

## 14. Calls made by the designer (open to correction)

Single AI choice with automatic low-cost/default model split; Recycle Bin for every deletion;
portable Node in the app folder; local-server file browser for local paths; AI theme suggestions;
preview images taken from those the AI chose for the sheet; Python engine kept as reference until
the TypeScript engine matches it on the reference video, then retired; the absolute-path resume
defect fixed in the port; CI-built whisper.cpp binaries for macOS/Linux; per-launch token for the
local server; agentic tools read frame files, connector requires a vision model, unverified tools
labelled experimental; parity definition in §13b.

## 15. Left to the builder

Server→browser push mechanism; component structure; exact pool sizes per hardware; DOCX library
choice; i18n library; database schema; how whisper.cpp binaries are selected per OS/GPU; test
strategy (keep a self-test suite equivalent to today's `selftest.py`).

## 16. Later

Other UI languages; smartphone access; signed installers; verifying Gemini-CLI, OpenClaw and
Antigravity headless runs on machines that have them.
