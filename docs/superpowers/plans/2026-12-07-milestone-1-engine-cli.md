# Implementation Plan: Milestone 1 — TypeScript Engine and CLI

Correlation: `va13-planamend`

## 1. Scope, evidence, authority decisions, and completion gate

Deliver one npm workspace containing `packages/engine` and `packages/cli`. Do not create `packages/app`; it belongs to milestone 2.

Execution baseline:

- Original tasks M01, M02, M02b, M03, M04, M04b, M05, M05b, M06, and M07 are DONE and committed.
- Preserve those commits. Implement only new suffix tasks and unstarted tasks.
- `packages/engine/src/frames.ts:3-6` accepts precomputed thumbnails.
- `packages/engine/src/frames.ts:31-45` performs pure timestamp selection.
- `packages/engine/src/frames.ts:47-49` only filters requested exact times.
- `packages/engine/src/adapters.ts:53-58` declares ffmpeg operations but provides no concrete adapter.
- `packages/engine/src/process.ts:28-36` supports text-oriented child processes, not aligned binary raw-frame streaming.
- `extract_video.py:144-155` writes raw RGB as quality-90 JPEG and refuses overwrite.
- `extract_video.py:195-197` creates 64×36 grayscale BOX thumbnails.
- `extract_video.py:255-298` creates labeled 3×3 contact and key-frame pages.
- `extract_video.py:301-311` deduplicates key frames against the previous kept thumbnail.
- `extract_video.py:437-450` writes repeatable exact-time frames under `at/`.
- `render_sheet.py:302-304` preserves frame aspect ratio in DOCX.
- The Python import audit also found missing concrete ownership for yt-dlp execution and scoped TOML/JSON5 host configuration parsing.

Authority decisions:

1. Approved design controls the persistent layout:
   - `docs_output/`: DOCX files only.
   - `library/<video name>/`: corrected transcript, metadata, chapters, sheet JSON, one thumbnail, at most ten preview images, filing manifest.
   - `_temp/<work id>/`: downloaded media, audio, frames, exact frames, contact sheets, OCR, intermediate JSON.
2. Runtime tool lookup preserves Python precedence:
   - non-empty `VIDEO_DIGEST_*`;
   - deprecated `VIDEO_ANALYSIS_*` only when the primary key is absent;
   - system `PATH`;
   - install-root bundled tool.
   - An explicitly empty primary value suppresses its legacy alias.
3. Image route: pin `sharp@0.34.5` directly for image decode/encode, metadata, resize, composition, and SVG rasterization; implement Pillow-compatible grayscale conversion and BOX downsampling in pure TypeScript so motion and dedup decisions remain byte-stable.
4. Sharp adds no second resolved image stack: `@gutenye/ocr-node@1.4.9` already resolves `sharp@0.34.5`.
5. Sharp 0.34.5’s install script only checks whether a custom/global libvips source build is requested; runtime uses the prebuilt platform `@img/sharp-*` optional package. The npm 11 blocked-script state therefore does not block the prebuilt route. M07b proves this by loading Sharp and round-tripping a JPEG.
6. Regular sampled frames are encoded by Sharp from the ffmpeg raw RGB stream at JPEG quality 90. Exact `--at` frames retain the ffmpeg `-q:v 2` route.
7. Contact sheets use Sharp composition. Timestamp labels use a bundled pure-TypeScript bitmap glyph set, avoiding platform font differences.
8. Preserve Python correction behavior:
   - malformed numbered output: two retries, three calls maximum;
   - structured refusal: no automatic retry;
   - prose refusal: no automatic retry, eligible for explicit `--retry-refused`;
   - provider error: no malformed retry;
   - first-chunk reachability/model-unavailable failure: one fallback to the host default;
   - explicit refusal retry resends only recorded refused chunks.
9. Python remains executable until parity, documentation, compliance, and the final Python self-test pass.
10. All changed text files use UTF-8 without BOM and LF endings.

Milestone 1 is complete only when:

1. Node 22+ engine and CLI reproduce retained Python contracts.
2. Raw RGB frames become decodable quality-90 JPEG files without overwrite.
3. 64×36 grayscale BOX thumbnails match Python golden bytes for integer and non-integer scale ratios.
4. Adaptive motion and key-frame dedup use those generated thumbnails.
5. Exact frames use normalized `at_HHhMMmSSsmmm.jpg` names and skip times outside `[0, duration)`.
6. Optional contact sheets are 3×3, 1920×1080 JPEG pages with timestamp labels; identical key pages reuse contact pages.
7. Library filing creates one thumbnail and no more than ten previews from AI-selected sheet frames.
8. DOCX image sizing preserves source aspect ratio using decoded image dimensions.
9. Manifest artifact paths remain normalized work-relative POSIX paths.
10. Exit codes remain `0/1/2/3/4`.
11. Captions precede Whisper; chapters, OCR, correction, bundle, sheet preparation, DOCX, comments, privacy, resume, and refusal behavior match Python unless the design changes them.
12. The Python full-mode inventory has 151 uniquely mapped checks.
13. Supported tool artifacts pass checksum, extraction, launch, and GPU/CPU-fallback smoke.
14. Private reference parity passes four automated comparisons and seven recorded manual comparisons.
15. M26 and M27 complete after M25.
16. Documentation points only to the TypeScript CLI.
17. Final Python `--full` evidence is recorded immediately before removal.
18. Public-repository, license, line-ending, retirement, build, lint, test, self-test, and audit gates pass.

Out of scope: browser UI, Fastify, Svelte, scheduler pools, SQLite, search, library AI querying, install one-liners.

## 2. Concrete technology and pinned dependencies

Runtime/build baseline:

- Node.js `>=22.12.0` (type stripping for tests on sources; settled in M01).
- CI/bootstrap reference: Node `22.12.0`, npm `10.9.2`.
- npm workspaces; `packageManager: "npm@10.9.2"`.
- ESM and strict TypeScript.
- `node:test`.
- No `node:sqlite` in milestone 1.

Exact declared versions; plain versions only:

| Package | Version | Placement |
|---|---:|---|
| `typescript` | `5.7.3` | root dev dependency |
| `@types/node` | `22.10.5` | root dev dependency |
| `eslint` | `9.17.0` | root dev dependency |
| `@eslint/js` | `9.17.0` | root dev dependency |
| `typescript-eslint` | `8.19.1` | root dev dependency |
| `globals` | `15.14.0` | root dev dependency |
| `commander` | `13.0.0` | CLI runtime dependency |
| `docx` | `9.1.1` | engine runtime dependency |
| `fflate` | `0.8.2` | engine runtime dependency |
| `extract-zip` | `2.0.1` | engine runtime dependency |
| `trash` | `10.1.1` | engine runtime dependency |
| `@gutenye/ocr-node` | `1.4.9` | engine runtime dependency |
| `sharp` | `0.34.5` | direct engine runtime dependency |
| `@video-digest/engine` | `0.8.0` | CLI workspace dependency |

No additional image, XML, TOML, JSON5, concurrency, or HTTP dependency is permitted.

Workspace package versions: `@video-digest/engine@0.8.0`, `video-digest@0.8.0`.

M07b lockfile amendment:

```powershell
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
npm ci
npm ls sharp --all
node --input-type=module -e "const s=(await import('sharp')).default; console.log('SHARP PASS',s.versions.sharp,'libvips',s.versions.vips)"
```

Expected:

- Lockfile version remains `3`.
- `packages/engine/package.json` declares `"sharp": "0.34.5"`.
- `npm ls` shows one deduplicated `sharp@0.34.5`.
- The runtime probe begins `SHARP PASS 0.34.5 libvips`.
- The active platform has the matching `@img/sharp-*` package.
- No Sharp source build is attempted.
- `npm ci` exits `0`.

Tool versions:

- whisper.cpp tag `v1.9.6`.
- Whisper model `ggml-small.bin`.
- Windows CPU and CUDA 12.4 archives use retained verified checksums.
- macOS arm64 Metal, Linux x64 CPU, and Linux x64 Vulkan assets come from tag `v1.9.6`.
- `tools.lock.json` records version, platform, architecture, variant, URL, SHA-256, executable path, size, SPDX license, license URL, and source URL.
- Setup refuses any missing checksum or license field.

## 3. Exit, safety, encoding, process, and image contracts

```ts
export enum ExitCode {
  Success = 0,
  ProcessingFailure = 1,
  InvalidInput = 2,
  RefusalOrConflict = 3,
  ConsentRequired = 4,
}
```

- `0`: completed, safely resumed, or explicitly recorded offline skip.
- `1`: process, tool, network, provider, checksum, timeout, decode, encode, or rendering failure.
- `2`: invalid arguments, missing input, malformed required JSON, invalid dimensions, or incomplete raw frame.
- `3`: playlist/live refusal, changed source/settings, unsupported schema, untracked or edited output, unsafe path, or attempted frame overwrite.
- `4`: remote-AI consent required or render attempted without successful preparation.
- Never overwrite an existing sampled JPEG, exact JPEG, preview, thumbnail, or untracked DOCX.
- Encode sampled frames fully in memory, then create the destination with exclusive-create semantics.
- A rounded-millisecond filename collision with a different PTS exits `3`.
- Validate raw RGB length as `width × height × 3`.
- Reject zero, negative, non-integer, or overflow-prone dimensions.
- Never write outside the resolved install root except reading a local source and host configuration.
- Never log credentials, complete provider environment blocks, transcript prompts, or user-profile paths.
- External commands use argument arrays with `shell: false`.
- Timeout or abort terminates the child tree, waits a bounded grace period, then force-terminates survivors.
- The ffmpeg raw-frame adapter drains stdout and stderr concurrently to prevent pipe deadlock.
- Inputs accept UTF-8, UTF-8 BOM, LF, and CRLF.
- Generated text/JSON uses UTF-8 without BOM and LF.
- Runtime outputs remain inside the selected work folder.
- Recoverable cleanup occurs only after persistent artifact hashes verify.

Install-root precedence:

1. non-empty `--install-root`;
2. primary `VIDEO_DIGEST_INSTALL_ROOT` when present;
3. legacy `VIDEO_ANALYSIS_INSTALL_ROOT` only when the primary key is absent;
4. package installation root.

An empty primary install-root suppresses the legacy alias and selects the package installation root. Relative explicit/environment roots are invalid.

## 4. Public CLI

```text
video-digest analyze SOURCE
video-digest fetch URL
video-digest extract SOURCE
video-digest correct SOURCE
video-digest bundle SOURCE
video-digest prepare SOURCE
video-digest render SOURCE
video-digest setup
video-digest selftest
```

Shared options:

```text
--install-root DIR
--language LANG
--allow-remote-ai
```

Retained stage flags:

```text
--dest
--sub-langs
--comments
--interval
--fixed-interval
--motion-threshold
--motion-margin
--dedup-threshold
--model
--transcribe
--device
--skip-frames
--contact-sheets
--skip-transcript
--at
--correct-model
--host
--provider
--retry-refused
--base-url
--ai-locality
--no-correct
--ocr-min-score
--min-chapter
--max-chapter
--target-chapter
--skip-ocr
--template
--keep-work
```

`--at` is repeatable. Valid entries write work-relative `at/at_HHhMMmSSsmmm.jpg` paths. Invalid times remain usage errors; finite times outside the video are reported and skipped.

`render` is the commit point: validate and write DOCX, derive library images, file persistent artifacts, verify hashes, then move `_temp/<work id>` to Recycle Bin/Trash unless `--keep-work` is present.

## 5. Exact file map

```text
/
├── .gitattributes
├── .gitignore
├── .node-version
├── package.json
├── package-lock.json
├── tsconfig.base.json
├── eslint.config.js
├── tools.lock.json
├── THIRD_PARTY_NOTICES.md
├── CLAUDE.md
├── README.md
├── README.fr.md
├── README.es.md
├── RELEASE_NOTES.md
├── docs/
│   ├── platform-plan.md
│   ├── selftest.md
│   ├── selftest-parity.json
│   └── superpowers/
│       ├── plans/2026-12-07-milestone-1-engine-cli.md
│       └── specs/2026-12-07-video-digest-app-design.md
├── scripts/
│   ├── package-whisper.mjs
│   ├── parity-report.mjs
│   ├── verify-parity-review.mjs
│   ├── verify-selftest-parity.mjs
│   ├── smoke-tool-download.mjs
│   ├── verify-docs.mjs
│   ├── verify-licenses.mjs
│   ├── verify-public-repo.mjs
│   ├── verify-text-files.mjs
│   ├── record-python-baseline.mjs
│   ├── verify-retirement.mjs
│   └── test/
│       ├── repository-gates.test.mjs
│       └── fixtures/
│           ├── public-scan-positive.txt
│           └── public-scan-negative.txt
├── .github/workflows/
│   ├── ci.yml
│   └── whisper-binaries.yml
├── packages/engine/
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── index.ts
│   │   ├── contracts.ts
│   │   ├── config.ts
│   │   ├── layout.ts
│   │   ├── text.ts
│   │   ├── identity.ts
│   │   ├── manifest.ts
│   │   ├── adapters.ts
│   │   ├── process.ts
│   │   ├── tools.ts
│   │   ├── progress.ts
│   │   ├── metadata.ts
│   │   ├── fetch.ts
│   │   ├── ytdlp.ts
│   │   ├── subtitles.ts
│   │   ├── chapters.ts
│   │   ├── frames.ts
│   │   ├── images.ts
│   │   ├── frame-io.ts
│   │   ├── ffmpeg.ts
│   │   ├── keyframes.ts
│   │   ├── whisper.ts
│   │   ├── ocr.ts
│   │   ├── bundle.ts
│   │   ├── analyze.ts
│   │   ├── library-images.ts
│   │   ├── setup.ts
│   │   ├── correction/
│   │   │   ├── types.ts
│   │   │   ├── selection.ts
│   │   │   ├── providers.ts
│   │   │   └── correct.ts
│   │   └── sheet/
│   │       ├── schema.ts
│   │       ├── brief.ts
│   │       ├── facts.ts
│   │       ├── cost.ts
│   │       ├── icons.ts
│   │       ├── render.ts
│   │       └── archive.ts
│   └── test/
│       ├── contracts.test.ts
│       ├── config-layout.test.ts
│       ├── text-io.test.ts
│       ├── manifest.test.ts
│       ├── tools.test.ts
│       ├── process.test.ts
│       ├── fetch.test.ts
│       ├── ytdlp.test.ts
│       ├── subtitles-chapters.test.ts
│       ├── frames.test.ts
│       ├── images.test.ts
│       ├── frame-io.test.ts
│       ├── ffmpeg.test.ts
│       ├── keyframes.test.ts
│       ├── whisper.test.ts
│       ├── ai-selection.test.ts
│       ├── ai-providers.test.ts
│       ├── correction.test.ts
│       ├── ocr.test.ts
│       ├── bundle.test.ts
│       ├── analyze.test.ts
│       ├── sheet-schema.test.ts
│       ├── sheet-prepare.test.ts
│       ├── sheet-render.test.ts
│       ├── library-images.test.ts
│       ├── archive.test.ts
│       ├── setup.test.ts
│       ├── selftest.test.ts
│       ├── real-tools.test.ts
│       ├── helpers/
│       │   ├── fake-adapters.ts
│       │   ├── synthetic-media.ts
│       │   └── temp-install.ts
│       └── fixtures/
│           ├── automatic.fr.vtt
│           ├── manual.fr.vtt
│           ├── raw_info_subtitles.json
│           ├── sample.en.srt
│           ├── youtube_auto.fr.vtt
│           ├── yt_dlp_info.json
│           ├── sheet-v2.json
│           ├── correction-responses.json
│           ├── thumbnail-box-python.bin
│           └── child-process.mjs
├── packages/cli/
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── index.ts
│   │   ├── program.ts
│   │   └── commands.ts
│   └── test/cli.test.ts
└── video-digest/
    ├── SKILL.md
    └── scripts/
        ├── *.py
        └── fixtures/*
```

Generated ignored evidence:

```text
_temp/parity/report.json
_temp/parity/review.json
_temp/parity/evidence/*
_temp/tool-smoke/*.json
_temp/migration/python-final.json
_temp/migration/python-final.log
```

Python scripts and fixtures remain through M27. M27 removes them while preserving the rewritten `video-digest/SKILL.md`.

## 6. Adapter boundaries and TDD protocol

```ts
export type RawFrame = {
  ptsSeconds: number;
  width: number;
  height: number;
  rgb: Uint8Array;
};

export interface ProcessRunner {
  run(spec: ProcessSpec): Promise<ProcessResult>;
  stream(spec: ProcessSpec, sink: ProgressSink): Promise<ProcessResult>;
}

export interface YtDlpAdapter {
  inspect(url: string): Promise<YtDlpInfo>;
  download(request: FetchRequest, sink: ProgressSink): Promise<FetchArtifacts>;
  fetchSubtitles(request: SubtitleFetchRequest): Promise<SubtitleFetchResult>;
  fetchComments(request: CommentFetchRequest): Promise<unknown[]>;
}

export interface FfmpegAdapter {
  probe(source: string): Promise<MediaProbe>;
  extractAudio(request: AudioRequest): Promise<void>;
  streamRawFrames(request: FrameStreamRequest): AsyncIterable<RawFrame>;
  extractExactFrame(request: ExactFrameRequest): Promise<void>;
}

export interface ImageCodec {
  decodeRgb(path: string): Promise<DecodedRgbImage>;
  encodeRgbJpeg(image: DecodedRgbImage, quality: number): Promise<Uint8Array>;
  inspect(path: string): Promise<ImageInfo>;
  resizeJpeg(request: ResizeJpegRequest): Promise<Uint8Array>;
  composeJpeg(request: CompositeJpegRequest): Promise<Uint8Array>;
  rasterizeSvgPng(svg: string, width: number, height: number): Promise<Uint8Array>;
}

export interface WhisperAdapter {
  transcribe(request: WhisperRequest, sink: ProgressSink): Promise<Transcript>;
}

export interface OcrAdapter {
  recognize(imagePath: string): Promise<OcrLine[]>;
}

export interface CorrectionProvider {
  complete(request: CorrectionPrompt): Promise<ProviderResult>;
}

export interface TrashAdapter {
  move(paths: readonly string[]): Promise<void>;
}
```

Unit tests inject adapters. Process tests may launch the Node child fixture. Unit tests do not launch network services, OCR models, AI CLIs, or media downloads.

TDD for every production-code task:

1. Add named `node:test` cases.
2. Run the targeted command and observe at least one named failure caused by the absent behavior.
3. Implement the smallest production change.
4. Re-run the targeted command; expect exit `0` and zero failures.
5. Run `npm run typecheck`.
6. Run `git diff --stat` and `git diff --numstat`.
7. Keep each task at or below approximately 400 handwritten changed lines, including tests.
8. Split only with a stable task suffix if the measured diff exceeds 400 lines.

Test names use `MethodUnderTest_Scenario_Expected`.

Workflow, prose, evidence, and deletion exemptions are stated on their tasks.

## 7. Ordered atomic tasks

### M01 — Workspace, lockfile, build, and exit contracts — DONE

- **Commit:** `98795d3`.
- **Evidence:** pinned workspace, strict TypeScript, Node guard, lockfile, exit codes.
- **Acceptance evidence:** `npm run build`; `npm test -- packages/engine/test/contracts.test.ts`.
- **Do not reopen** except M07b’s direct Sharp dependency and lockfile amendment.

### M02 — Environment and install layout — DONE

- **Commit:** `2fe9aa1`.
- **Evidence:** install-root matrix, `docs_output`, `library`, `_temp`, safe work names.
- **Acceptance evidence:** `npm test -- packages/engine/test/config-layout.test.ts`.

### M02b — UTF-8, BOM, CRLF, and LF output — DONE

- **Commit:** `2100860`.
- **Evidence:** BOM/CRLF input normalization and LF/BOM-free output.
- **Acceptance evidence:** `npm test -- packages/engine/test/text-io.test.ts`.

### M03 — Portable identity, manifest, and resume refusal — DONE

- **Commit:** `1e6b83f`.
- **Evidence:** SHA-256 local identity, URL identity, relative artifact paths, move/rename resume.
- **Acceptance evidence:** `npm test -- packages/engine/test/manifest.test.ts`.

### M04 — Tool resolution and progress adapters — DONE

- **Commit:** `607effd`.
- **Evidence:** environment → PATH → bundled precedence and bounded progress.
- **Acceptance evidence:** `npm test -- packages/engine/test/tools.test.ts`.

### M04b — Process timeout, cancellation, quoting, and tree termination — DONE

- **Commits:** `b4b080b`, `b73f63c`.
- **Evidence:** literal argv, timeout/abort classification, bounded stderr, child-tree termination.
- **Acceptance evidence:** `npm test -- packages/engine/test/process.test.ts`.

### M05 — Metadata, URL fetch, subtitles, and SponsorBlock — DONE

- **Commit:** `7c36727`.
- **Evidence:** orchestration against injected `YtDlpAdapter`.
- **Limitation recorded:** no concrete yt-dlp process adapter.

### M05b — Comment privacy, limits, states, and independent resume — DONE

- **Commit:** `0b5832a`.
- **Evidence:** sanitized top-level comments, states, conflicts, independent resume.
- **Acceptance evidence:** `npm test -- packages/engine/test/fetch.test.ts`.

### M05c — Concrete yt-dlp process adapter

- **Estimate:** 360 changed lines.
- **Files:** `src/ytdlp.ts`, `src/index.ts`, `test/ytdlp.test.ts`, fake adapter helper.
- **Public class:** `ProcessYtDlpAdapter`.
- **Behavior:**
  - use resolved yt-dlp executable and `ProcessRunner`;
  - inspect with single-video JSON output;
  - download media with bounded progress parsing;
  - fetch requested subtitle languages without media redownload;
  - fetch top-level comments with the configured limit;
  - request SponsorBlock markings without segment removal;
  - pass literal argv and redact URLs containing credentials;
  - reject malformed JSON and nonzero process results as exit `1`.
- **Tests first:**
  - `ProcessYtDlpAdapter_Inspect_ExpectedSingleVideoJsonArguments`
  - `ProcessYtDlpAdapter_Download_ExpectedSponsorMarksWithoutRemoval`
  - `ProcessYtDlpAdapter_Subtitles_ExpectedSkipDownload`
  - `ProcessYtDlpAdapter_Comments_ExpectedTopLevelLimit`
  - `ProcessYtDlpAdapter_MalformedJson_ExpectedExit1`
  - `ProcessYtDlpAdapter_UrlWithShellCharacters_ExpectedLiteralArgument`
- **Acceptance:**

```powershell
npm test -- packages/engine/test/ytdlp.test.ts
npm run typecheck
```

- **Expected:** six named cases pass; captured argv contains no shell string; all JSON comes from stdout; failures expose bounded stderr only.
- **Dependencies:** M04b, M05b.
- **Execution:** parallel-safe with M07b.

### M06 — Subtitle parsing, speech selection, and chapters — DONE

- **Commit:** `247736f`.
- **Evidence:** VTT/SRT normalization, language priority, captions before Whisper, chapter discovery.
- **Acceptance evidence:** `npm test -- packages/engine/test/subtitles-chapters.test.ts`.

### M07 — Exact PTS and adaptive frame selection — DONE

- **Commit:** `75b87d1`.
- **Evidence:** pure selection over `{ptsSeconds, thumbnail}` samples, rounded sampled filenames, fixed/adaptive grids, exact-time filtering.
- **Limitation recorded:** no raw frame stream, JPEG files, generated thumbnails, contact sheets, or exact frame extraction.
- **Acceptance evidence:** `npm test -- packages/engine/test/frames.test.ts`.

### M07b — Image primitives, Sharp pin, and Pillow thumbnail parity

- **Estimate:** 390 changed lines.
- **Files:** engine `package.json`, `package-lock.json`, `src/images.ts`, `src/adapters.ts`, `src/index.ts`, `test/images.test.ts`, `test/fixtures/thumbnail-box-python.bin`.
- **Public functions/classes:**
  - `rgbToGrayThumbnail(rgb, width, height, 64, 36): Uint8Array`
  - `SharpImageCodec implements ImageCodec`
  - `writeNewBinaryFile(path, bytes): Promise<void>`
- **Pure thumbnail algorithm:**
  - validate RGB length and dimensions;
  - convert each pixel with `floor((299R + 587G + 114B + 500) / 1000)`;
  - BOX-resize by source/destination pixel-area overlap;
  - round each weighted destination result to the nearest byte;
  - return exactly 2,304 bytes for 64×36.
- **Sharp operations:** RGB JPEG encoding, RGB decode, metadata inspection, bounded JPEG resize, raw-layer composition, SVG-to-PNG rasterization.
- **Golden fixture:** Python/Pillow output for a deterministic 65×37 RGB pattern:
  - `R=(17x+13y)%256`
  - `G=(7x+29y)%256`
  - `B=(31x+3y)%256`
- **Tests first:**
  - `rgbToGrayThumbnail_PrimaryColors_ExpectedPillowRounding`
  - `rgbToGrayThumbnail_NonIntegerScale_ExpectedPythonGoldenBytes`
  - `rgbToGrayThumbnail_InvalidLength_ExpectedExit2`
  - `SharpImageCodec_RawRgbQuality90_ExpectedDecodableJpegDimensions`
  - `SharpImageCodec_PrebuildWithBlockedInstallCheck_ExpectedRuntimeLoad`
  - `writeNewBinaryFile_ExistingTarget_ExpectedExit3AndPreservedBytes`
- **Acceptance:**

```powershell
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
npm ci
npm test -- packages/engine/test/images.test.ts
npm ls sharp --all
node --input-type=module -e "const s=(await import('sharp')).default; console.log('SHARP PASS',s.versions.sharp,'libvips',s.versions.vips)"
npm run typecheck
```

- **Expected:** six named tests pass; golden thumbnail is byte-identical; JPEG reports expected dimensions and format; existing bytes remain unchanged; one deduplicated `sharp@0.34.5`; runtime probe starts `SHARP PASS 0.34.5`.
- **Dependencies:** M01.
- **Execution:** parallel-safe with M05c.

### M07c — Raw-stream frame materialization

- **Estimate:** 380 changed lines.
- **Files:** `src/frames.ts`, `src/frame-io.ts`, `src/index.ts`, `test/frames.test.ts`, `test/frame-io.test.ts`, synthetic-media helper.
- **Public function:** `materializeFrames(request, deps): Promise<FrameMaterializationResult>`.
- **Behavior:**
  - consume ordered `RawFrame` values;
  - generate the 64×36 pure-TypeScript thumbnail;
  - apply the existing fixed/adaptive selector incrementally;
  - retain only the motion-margin ring and selected raw frames;
  - encode selected frames through `ImageCodec` at JPEG quality 90;
  - exclusive-create `frames/tNNNNNN.mmm.jpg`;
  - write ordered `frames.json` only after all JPEG writes succeed;
  - record work-relative POSIX paths;
  - preserve the different-PTS rounded-name collision refusal.
- **Tests first:**
  - `materializeFrames_RawRgbStream_ExpectedQuality90JpegFiles`
  - `materializeFrames_AdaptiveMotion_ExpectedGeneratedThumbnailDecisions`
  - `materializeFrames_FixedMode_ExpectedNoThumbnailDependency`
  - `materializeFrames_IncompleteRgb_ExpectedExit2`
  - `materializeFrames_ExistingJpeg_ExpectedExit3WithoutOverwrite`
  - `materializeFrames_NameCollision_ExpectedExit3`
  - `materializeFrames_Completed_ExpectedOrderedFramesJson`
- **Acceptance:**

```powershell
npm test -- packages/engine/test/frames.test.ts packages/engine/test/frame-io.test.ts
npm run typecheck
```

- **Expected:** all prior M07 tests remain green; seven materialization cases pass; selected JPEGs decode at the source dimensions; overwrite and collision fixtures preserve original files.
- **Dependencies:** M07, M07b.
- **Execution:** sequential after M07b.

### M07d — Concrete ffmpeg adapter and raw RGB stream

- **Estimate:** 390 changed lines.
- **Files:** `src/ffmpeg.ts`, `src/adapters.ts`, `src/process.ts`, `src/index.ts`, `test/ffmpeg.test.ts`, child fixture.
- **Behavior:**
  - implement probe, audio extraction, raw frames, and exact-frame command execution;
  - raw command uses `-copyts`, adaptive `fps=1` or fixed `fps=1/interval`, `scale=960:-2`, `format=rgb24`, `showinfo`, rawvideo stdout;
  - parse `pts_time` and dimensions from stderr;
  - read exactly `width × height × 3` bytes per showinfo record;
  - reject unmatched records, trailing raw bytes, incomplete frames, and nonzero exit;
  - drain stdout/stderr concurrently;
  - abort and timeout through the existing child-tree termination route.
- **Tests first:**
  - `FfmpegAdapter_AdaptiveRawStream_ExpectedCopyPtsAndOneFps`
  - `FfmpegAdapter_FixedRawStream_ExpectedConfiguredFps`
  - `FfmpegAdapter_ShowinfoAndRawBytes_ExpectedAlignedFrames`
  - `FfmpegAdapter_IncompleteFrame_ExpectedExit1`
  - `FfmpegAdapter_UnmatchedRawBytes_ExpectedExit1`
  - `FfmpegAdapter_Abort_ExpectedChildTreeTerminated`
  - `FfmpegAdapter_Audio_ExpectedClockPreservingWavArguments`
- **Acceptance:**

```powershell
npm test -- packages/engine/test/ffmpeg.test.ts
npm run typecheck
```

- **Expected:** seven cases pass; captured command matches the declared filters; emitted frames contain exact PTS, dimensions, and RGB bytes; abort liveness probe finds no surviving child.
- **Dependencies:** M04b, M07c.
- **Execution:** sequential after M07c.

### M07e — Exact `--at` frame extraction and naming

- **Estimate:** 220 changed lines.
- **Files:** `src/frames.ts`, `src/ffmpeg.ts`, `test/frames.test.ts`, `test/ffmpeg.test.ts`.
- **Public functions:**
  - `exactFrameFilename(seconds): string`
  - `extractExactFrames(request, deps): Promise<ExactFrameResult>`
- **Naming:** round total milliseconds first, then split into hours, minutes, seconds, and three-digit milliseconds; `1.9996` becomes `at_00h00m02s000.jpg`. Deliberate compatibility exception: Python (extract_video.py:445-447) rounds only the fraction and can emit `...s1000.jpg`; the TS name normalizes the carry. Test `exactFrameName_RoundingCarry_ExpectedNormalizedSecond` records the exception.
- **Behavior:**
  - accept repeatable finite non-negative times;
  - skip `time >= duration`;
  - deduplicate equal rounded-millisecond targets;
  - use `at/at_HHhMMmSSsmmm.jpg`;
  - invoke ffmpeg with `-ss`, `-frames:v 1`, `-q:v 2`;
  - write to a new temporary target and exclusive-rename to avoid overwriting;
  - return sorted work-relative paths.
- **Tests first:**
  - `exactFrameFilename_MillisecondTime_ExpectedAtName`
  - `exactFrameFilename_RoundingCarry_ExpectedNormalizedName`
  - `extractExactFrames_OutOfBounds_ExpectedSkipped`
  - `extractExactFrames_DuplicateRoundedTime_ExpectedSingleArtifact`
  - `extractExactFrames_ExistingTarget_ExpectedExit3AndPreservedBytes`
  - `extractExactFrames_Command_ExpectedQ2AndLiteralPath`
- **Acceptance:**

```powershell
npm test -- packages/engine/test/frames.test.ts packages/engine/test/ffmpeg.test.ts --test-name-pattern "exactFrame|ExactFrame"
npm run typecheck
```

- **Expected:** six exact-frame cases pass; names match `^at_\d{2}h\d{2}m\d{2}s\d{3}\.jpg$`; outside-duration requests create no process call; existing files remain unchanged.
- **Dependencies:** M07d.
- **Execution:** parallel-safe with M08 after M07d.

### M08 — Key frames, deduplication, and labeled contact sheets — AMENDED

- **Estimate:** 390 changed lines.
- **Files:** `src/keyframes.ts`, `src/index.ts`, `test/keyframes.test.ts`.
- **Public functions:**
  - `selectKeyFrames(framePaths, threshold, codec): Promise<string[]>`
  - `buildContactSheets(request, codec): Promise<ContactSheetIndex>`
- **Dedup behavior:**
  - decode each stored JPEG to RGB;
  - grayscale 64×36 resize with Pillow's DEFAULT resize filter for key-frame dedup (extract_video.py:301-310), distinct from the BOX thumbnail used for adaptive motion; golden test for the dedup resize path;
  - compare against the previous kept frame, not the previous candidate;
  - retain the first frame and later frames whose mean absolute difference is greater than the threshold.
- **Contact sheets:**
  - opt-in only;
  - 3 columns × 3 rows;
  - 640×360 cells; 1920×1080 page;
  - white unused cells;
  - source image resized with `fit: fill`;
  - yellow 75×19 timestamp panel (Pillow inclusive rectangle endpoints `[x, y, x+74, y+18]`, extract_video.py:272-273);
  - black `HH:MM:SS.mmm` bitmap label;
  - quality-80 JPEG;
  - `sheet00.jpg`, `sheet01.jpg`;
  - key page reuses a contact page only when the ordered nine-or-fewer filenames match exactly.
- **Tests first:**
  - `selectKeyFrames_DuplicateJpegs_ExpectedPreviousKeptComparison`
  - `selectKeyFrames_BoxThumbnail_ExpectedPythonParity`
  - `selectKeyFrames_ChangedFrame_ExpectedRetained`
  - `buildContactSheets_DefaultOff_ExpectedNoFiles`
  - `buildContactSheets_TenFrames_ExpectedTwo1920x1080Pages`
  - `buildContactSheets_Label_ExpectedTimestampGlyphPixels`
  - `buildKeySheets_IdenticalPage_ExpectedContactReuse`
  - `buildKeySheets_DifferentOrder_ExpectedUniqueKeyPage`
  - `buildContactSheets_ExistingPage_ExpectedExit3`
- **Acceptance:**

```powershell
npm test -- packages/engine/test/keyframes.test.ts
npm run typecheck
```

- **Expected:** nine cases pass; page metadata reports JPEG 1920×1080; label sentinel pixels match the bitmap glyph fixture; index paths are normalized and contact reuse is exact.
- **Dependencies:** M07c, M07b.
- **Execution:** parallel-safe with M07e and M11.

### M09 — whisper.cpp adapter

- **Estimate:** 350 changed lines.
- **Files:** `whisper.ts`, `whisper.test.ts`, `tools.lock.json`.
- **Command:** `whisper-cli --model MODEL --file AUDIO --output-json --output-file OUT --language LANG --threads N --beam-size 1 --best-of 1 --print-progress`; CPU adds `--no-gpu`.
- **Retained checksums:**
  - model: `1BE3A9B2063867B937E64E2EC7483364A79917E157FA98C5D94B5C1FFFEA987B`
  - Windows CPU: `ECCA07B277D943E9B9F4712856A144B857271A6B333104E511E1988E80DB582B`
  - Windows CUDA: `34F872CE724CA1FF0A4AFCA481853E5EE74250F8CB22153E499F953562846039`
- **Tests first:** CPU flags, GPU executable, CUDA full restart, partial-output discard, JSON segments, progress.
- **Acceptance:** `npm test -- packages/engine/test/whisper.test.ts`.
- **Expected:** full CPU restart; no partial CUDA rows reused.
- **Dependencies:** M04b, M06, M07d.
- **Execution:** parallel-safe with M10.

### M10 — AI selection, locality, consent, and host configuration — AMENDED

- **Estimate:** 390 changed lines.
- **Files:** correction types/selection, `ai-selection.test.ts`.
- **Providers:** Claude Code, Codex, OpenClaw, OpenAI-compatible, local; Gemini CLI and Antigravity experimental.
- **No new parser dependency.**
- **Codex TOML route:** scoped pure-TypeScript parser for strings, booleans, numbers, comments, top-level keys, `[model_providers.NAME]`, `profile`, model, model provider, and base URL. Malformed input returns an empty config.
- **OpenClaw JSON5 route:** pure-TypeScript comment removal, quoted/bare keys, single-quoted strings, and trailing-comma removal before `JSON.parse`.
- **Tests first:** explicit selection precedence; Claude settings; Codex profile overlay; Codex provider endpoint; malformed TOML; OpenClaw JSON5; experimental labels; consent matrix.
- **Acceptance:** `npm test -- packages/engine/test/ai-selection.test.ts`.
- **Expected:** injected readers perform no real profile access; parsed model/provider/locality facts match fixtures without secrets.
- **Dependencies:** M02, M04.
- **Execution:** parallel-safe with media tasks.

### M11 — AI provider adapters

- **Estimate:** 360 changed lines.
- **Files:** `correction/providers.ts`, `ai-providers.test.ts`.
- **Routes:** child-process adapters for agentic CLIs; native Node `fetch` for OpenAI-compatible endpoints.
- **Tests first:** Claude JSON, Codex JSONL, Gemini envelope, OpenClaw stdin, Antigravity envelope, local placeholder key, authorization redaction, timeout.
- **Acceptance:** `npm test -- packages/engine/test/ai-providers.test.ts`.
- **Expected:** structured commands and usage; no secret or transcript in argv/log output.
- **Dependencies:** M10, M04b.
- **Execution:** parallel-safe with M08.

### M12 — Correction orchestration and exact retry categories

- **Estimate:** 400 changed lines.
- **Files:** `correction/correct.ts`, `correction.test.ts`, correction fixture.
- **Required calls:** malformed exhaustion three; malformed recovery two; structured refusal one; prose refusal one; generic provider error one; first-chunk reachability fallback two for that chunk; explicit refusal retry only refused chunks.
- **Additional tests:** 40-segment chunking, safe edit guard, concurrency two, all-attempt accounting, consent before call, changed identity exit `3`.
- **Acceptance:** `npm test -- packages/engine/test/correction.test.ts`.
- **Expected:** scripted-provider counters and row statuses match every category.
- **Dependencies:** M06, M10, M11.
- **Execution:** sequential.

### M13 — PaddleOCR key-frame adapter — AMENDED

- **Estimate:** 320 changed lines.
- **Files:** `ocr.ts`, `ocr.test.ts`.
- **Route:** `@gutenye/ocr-node@1.4.9`.
- **Image integration:** call `ImageCodec.inspect` before OCR; accept decodable JPEG/PNG only; preserve the original frame path; do not transcode.
- **Tests first:** key frames only, transient skip, invalid image refusal, empty text, skip marker, bounded threads, runtime-thread resume stability, bounded progress.
- **Acceptance:** `npm test -- packages/engine/test/ocr.test.ts`.
- **Expected:** fake OCR call list equals stable decodable key-frame paths; invalid image is categorized; `null` differs from empty string.
- **Dependencies:** M04, M08, M07b.
- **Execution:** parallel-safe with M11.

### M14 — Bundle schema 2

- **Estimate:** 380 changed lines.
- **Files:** `bundle.ts`, `bundle.test.ts`.
- **Tests first:** chapters, matching/stale correction, sponsor retention and speech exclusion, stable-key OCR, exact/sample relative paths, schema-1 refusal, resume, changed-parameter refusal.
- **Acceptance:** `npm test -- packages/engine/test/bundle.test.ts`.
- **Expected:** `schema_version: 2`; recursive path inspection finds only normalized work-relative paths.
- **Dependencies:** M05b, M06, M08, M12, M13.
- **Execution:** sequential integration point.

### M15 — Analyze pipeline — AMENDED

- **Estimate:** 300 changed lines.
- **Files:** `analyze.ts`, `analyze.test.ts`.
- **Tests first:** concrete adapter construction, local/URL order, caption bypass, Whisper fallback, frame JPEG materialization, exact `--at` forwarding, correction skip, failure propagation, contact sheets, comments.
- **Acceptance:** `npm test -- packages/engine/test/analyze.test.ts`.
- **Expected:** injected ledger asserts exact stage order and exit propagation; URL route uses `ProcessYtDlpAdapter`; extract route uses `ProcessFfmpegAdapter` and `SharpImageCodec`.
- **Dependencies:** M05c, M07e, M08, M09, M14.
- **Execution:** sequential.

### M16 — Sheet schema v2 validator — AMENDED

- **Estimate:** 400 changed lines.
- **Files:** `sheet/schema.ts`, `sheet-schema.test.ts`, sheet fixture.
- **Image route:** validate path containment, extension, existence, Sharp decode, width, and height through `ImageCodec.inspect`.
- **Tests first:** fields/types, schema-1 refusal, ordering, summary, frame containment/path/decode, zero dimensions, references, callouts, writer identity, bundle digest, safe URLs.
- **Acceptance:** `npm test -- packages/engine/test/sheet-schema.test.ts`.
- **Expected:** valid fixture passes; malformed fixtures fail with named field/reason.
- **Dependencies:** M07b.
- **Execution:** parallel-safe with M17.

### M17 — Deterministic facts and accounting — AMENDED

- **Estimate:** 340 changed lines.
- **Files:** `sheet/facts.ts`, `sheet/cost.ts`, `sheet-prepare.test.ts`.
- **Image route:** inspect every referenced frame before charging the unchanged Python estimate of 1,600 input tokens per occurrence; do not derive token cost from pixels.
- **Tests first:** metadata precedence, unsafe links, canonical hash, measured correction tokens, decodable referenced frame, invalid referenced image, fixed 1,600 frame tokens, unsupported USD, dated known-model price.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/sheet-prepare.test.ts --test-name-pattern "Facts|Accounting"
```

- **Expected:** deterministic facts and exact token totals; invalid referenced image fails before accounting; price basis remains `2026-11-03`.
- **Dependencies:** M07b, M14.
- **Execution:** parallel-safe with M16.

### M18 — Preparation, consent, and verbatim writer brief

- **Estimate:** 360 changed lines.
- **Files:** `sheet/brief.ts`, remaining `sheet-prepare.test.ts`.
- **Goal:** port Python brief/schema instructions verbatim except runtime paths and selected values.
- **Tests first:** golden brief, exact schema, consent exit `4`, public URL, resume, untracked brief refusal, changed bundle/writer refusal, secret-free notice.
- **Acceptance:** `npm test -- packages/engine/test/sheet-prepare.test.ts`.
- **Expected:** golden byte comparison passes after LF normalization.
- **Dependencies:** M10, M14, M16, M17.
- **Execution:** sequential.

### M19 — DOCX layout renderer — AMENDED

- **Estimate:** 400 changed lines.
- **Files:** `sheet/icons.ts`, `sheet/render.ts`, `sheet-render.test.ts`.
- **Image route:**
  - inspect each frame for pixel dimensions;
  - compute DOCX height from target width × source height/source width;
  - never stretch the image;
  - rasterize deterministic callout SVGs to PNG through `ImageCodec`;
  - reject undecodable or zero-dimension images before writing the DOCX.
- **Tests first:** 62/38 table, aspect-ratio sizing, three callout icons, hyperlinks, facts, costs, seek links, deterministic properties, DOCX/DOTX preservation, invalid image, missing preparation.
- **Acceptance:** `npm test -- packages/engine/test/sheet-render.test.ts`.
- **Expected:** ZIP/OOXML inspection finds correct table widths, image extents, relationships, callouts, facts, costs, references, and preserved template parts.
- **Limit:** M25 supplies visual style acceptance.
- **Dependencies:** M07b, M16, M17, M18.
- **Execution:** sequential.

### M20 — Library thumbnail and preview derivation

- **Estimate:** 300 changed lines.
- **Files:** `library-images.ts`, `library-images.test.ts`.
- **Selection:**
  - collect ordered unique frame paths referenced by sheet chapter/block order;
  - previews use only these AI-selected frames;
  - keep the first ten;
  - if no sheet frame exists, previews are empty;
  - thumbnail source is first preview, otherwise first key frame, otherwise first sampled frame;
  - missing thumbnail source is a processing failure.
- **Encoding:**
  - `thumbnail.jpg`: 320×180, cover crop, quality 80;
  - `preview01.jpg` through `preview10.jpg`: fit inside 480×270 without enlargement, quality 80;
  - exclusive-create all outputs;
  - return hashes, dimensions, and work-relative source paths.
- **Tests first:**
  - `deriveLibraryImages_SelectedFrames_ExpectedOrderedUniquePreviews`
  - `deriveLibraryImages_ElevenFrames_ExpectedTenPreviews`
  - `deriveLibraryImages_NoSelectedFrames_ExpectedKeyFrameThumbnailOnly`
  - `deriveLibraryImages_Thumbnail_Expected320x180Cover`
  - `deriveLibraryImages_Preview_ExpectedAspectPreservedWithoutEnlargement`
  - `deriveLibraryImages_ExistingTarget_ExpectedExit3`
- **Acceptance:** `npm test -- packages/engine/test/library-images.test.ts`.
- **Expected:** six cases pass; one thumbnail and at most ten previews; all outputs decode as JPEG; aspect ratios and dimensions match the rules.
- **Dependencies:** M07b, M08, M19.
- **Execution:** sequential.

### M20b — Filing, output protection, and recoverable cleanup

- **Estimate:** 360 changed lines.
- **Files:** `sheet/archive.ts`, `archive.test.ts`.
- **Behavior:** file DOCX, corrected transcript, metadata, chapters, sheet JSON, thumbnail, previews, and filing manifest; use `trash@10.1.1` through a concrete `TrashAdapter`.
- **Tests first:** persistent layout, DOCX-only output, image limits, untracked/edited refusal, owned replacement, copy failure without trash, verified cleanup, keep-work, name collision.
- **Acceptance:** `npm test -- packages/engine/test/archive.test.ts`.
- **Expected:** cleanup occurs only after every persistent hash verifies; collision exits `3`; `--keep-work` produces no trash call.
- **Dependencies:** M20.
- **Execution:** sequential.

### M21 — Tool setup, locking, and platform selection

- **Estimate:** 380 changed lines.
- **Files:** `setup.ts`, `setup.test.ts`, `tools.lock.json`.
- **Tests first:** Windows CUDA/CPU, macOS Metal, Linux Vulkan/CPU, check mode, verified download, checksum refusal, readiness ordering, Sharp prebuilt readiness, OCR readiness.
- **Acceptance:** `npm test -- packages/engine/test/setup.test.ts`.
- **Expected:** exact lock entries; checksum mismatch exits `1`; Sharp reports runtime version and platform prebuilt.
- **Dependencies:** M04b, M05c, M09, M13.
- **Execution:** parallel-safe with M19 after prerequisites.

### M21b — Real downloaded-tool smoke and GPU evidence

- **Estimate:** 300 changed lines.
- **Files:** `smoke-tool-download.mjs`, `real-tools.test.ts`, root scripts.
- **Behavior:** select, download, verify, extract, launch, and record actual platform/GPU evidence.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/real-tools.test.ts --test-name-pattern "DownloadedTool"
npm run smoke:tool-download -- --record _temp/tool-smoke/current.json
```

- **Expected:** offline fixture pass and `TOOL SMOKE PASS`.
- **Dependencies:** M21.
- **Execution:** sequential opt-in gate.

### M22 — CLI commands and exit propagation

- **Estimate:** 380 changed lines.
- **Files:** CLI sources/tests and metadata.
- **Tests first:** help, unknown option, analyze forwarding, repeatable `--at`, consent exit `4`, conflict exit `3`, failure propagation, environment precedence, version, Unicode paths.
- **Acceptance:**

```powershell
npm test -- packages/cli/test/cli.test.ts
npm run build
node packages/cli/dist/index.js --help
```

- **Expected:** nine commands and all retained flags appear; engine exit codes propagate.
- **Dependencies:** M15, M18, M20b, M21b.
- **Execution:** sequential.

### M23 — Offline TypeScript self-test runner

- **Estimate:** 300 changed lines.
- **Files:** `selftest.test.ts`, helpers, root scripts.
- **Tests first:** no network/AI/Whisper by default, sampled JPEG decode, thumbnail golden parity, exact naming, contact page metadata, resume, manifest move, named failure.
- **Acceptance:** `npm test`; `npm run selftest`.
- **Expected:** `SELFTEST PASS`; external counters remain zero in default mode.
- **Dependencies:** M22.
- **Execution:** sequential audit.

### M23b — Complete Python-to-TypeScript self-test ledger

- **Estimate:** 390 changed lines.
- **Files:** parity verifier, ledger, repository-gate tests.
- **Ledger:** `python_check`, `typescript_file`, `typescript_test`, `mode`.
- **Modes:** `default`, `full-real-tool`, `network`, `manual-parity`.
- **Acceptance:**

```powershell
node scripts/verify-selftest-parity.mjs --source video-digest/scripts/selftest.py --ledger docs/selftest-parity.json
```

- **Expected:** `SELFTEST PARITY PASS: 151 source checks, 151 unique ledger rows, 0 missing, 0 duplicate, 0 unmapped`.
- **Dependencies:** M23.
- **Execution:** sequential.

### M24 — CI and whisper.cpp release workflow — AMENDED

- **Estimate:** 380 changed lines.
- **Files:** workflows and `package-whisper.mjs`.
- **CI matrix:** Windows x64, macOS arm64, Linux x64; Node `22.12.0`; install, Sharp runtime/JPEG probe, build, typecheck, lint, tests, CLI version, real available-variant smoke.
- **Whisper matrix:** macOS Metal, Linux CPU, Linux Vulkan, tag `v1.9.6`.
- **TDD exemption:** workflow wiring; functions are covered by M21/M21b.
- **Acceptance:** `npm run ci`.
- **Expected:** local aggregate exits `0`; CI proves each platform’s Sharp prebuilt and whisper binary launch.
- **Dependencies:** M21b, M23b.
- **Execution:** workflow authoring parallel-safe; acceptance sequential.

### M24b — Dependency and bundled-tool license gate — AMENDED

- **Estimate:** 280 changed lines.
- **Files:** license verifier, notices, tests, `tools.lock.json`.
- **Behavior:** inventory every production npm package, including `sharp` and resolved `@img/sharp-*`/libvips packages, plus downloaded tools/models.
- **Allowed licenses:** MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, Unlicense, LGPL-2.1-or-later, GPL-3.0-or-later.
- **Acceptance:** `npm run verify:licenses`.
- **Expected:** `LICENSE PASS` with zero missing dependencies, tools, identifiers, sources, or notices.
- **Dependencies:** M24.
- **Execution:** sequential.

### M25 — Reference-video parity and enforced manual review

- **Estimate:** 380 changed lines.
- **Files:** parity scripts; ignored `_temp/parity/` evidence.
- **Automated rows:**
  1. `captions-transcript`;
  2. `chapters`;
  3. `frame-timestamps`;
  4. `sheet-schema-v2`.
- `frame-timestamps` additionally requires every recorded sampled path to exist, decode as JPEG, and map to its rounded PTS filename. Unit tests remain authoritative for pixel-level thumbnail parity and exact-frame naming.
- **Manual rows:**
  1. `whisper-fixed-excerpt-quality`;
  2. `ocr-key-frame-equivalence`;
  3. `docx-two-column-layout`;
  4. `docx-callout-styles`;
  5. `docx-references`;
  6. `docx-facts`;
  7. `docx-cost-lines`.
- **TDD exemption:** private acceptance/evidence task; scripts use synthetic pass/fail records.
- **Acceptance:**

```powershell
npm run parity -- --review _temp/parity/review.json --evidence _temp/parity/evidence
```

- **Expected:** `PARITY PASS: 4 automated comparisons, 7 reviewed comparisons`.
- **Dependencies:** M24b.
- **Execution:** sequential Windows maintainer run.

### M26 — README, SKILL, and release documentation

- **Estimate:** 350 changed lines.
- **Files:** SKILL, multilingual READMEs, release notes, platform/self-test docs, `CLAUDE.md`, docs verifier.
- **Required content:** layout, commands, exact-frame names, contact-sheet opt-in, library image policy, exit codes, consent, host/model selection, experimental tools, opt-in tests, platform status, completion checklist.
- **TDD exemption:** prose; executable docs verifier.
- **Acceptance:** `npm run verify:docs`.
- **Expected:** zero Python command examples; EN/FR/ES parity; all commands and flags present.
- **Dependencies:** M25.
- **Execution:** sequential.

### M27a — Public-repository, text, and final-Python evidence harness

- **Estimate:** 390 changed lines.
- **Files:** scanners, fixtures/tests, baseline recorder, root scripts.
- **Scanner categories:** profile paths, email, phone, private-key headers, credential/token prefixes, personal-data fields.
- **Acceptance:**

```powershell
npm test -- scripts/test/repository-gates.test.mjs
npm run verify:public
npm run verify:text
```

- **Expected:** seeded categories fail; negative fixture passes; repository has zero findings and zero BOM/CRLF changed text.
- **Dependencies:** M26.
- **Execution:** sequential.

### M27 — Python retirement

- **Estimate:** fewer than 250 changed/deleted lines excluding deletion count.
- **Files removed:** Python scripts, Python fixtures, tracked Python cache artifacts.
- **Files preserved:** rewritten `video-digest/SKILL.md`.
- **Pre-deletion command:**

```powershell
npm run evidence:python-final
```

- **Expected:** 151 passing Python checks and PASS evidence.
- No task may intervene between passing evidence and removal.
- **TDD exemption:** final deletion task.
- **Post-removal acceptance:**

```powershell
npm run verify:retirement
npm ci
npm run ci
npm run selftest
npm run verify:public
npm run verify:text
git status --short
```

- **Expected:** no tracked Python engine, fixture, invocation, personal-data finding, BOM, or CRLF; all Node gates pass.
- **Dependencies:** M27a; M25 remains green.
- **Execution:** mandatory last task.

## 8. Task-size control

At every task boundary:

```powershell
git diff --stat
git diff --numstat
```

- Count production, test, script, workflow, and documentation additions.
- Keep each active task at or below approximately 400 handwritten changed lines.
- Lockfile changes and deleted Python source do not hide oversized handwritten changes.
- If a task exceeds 400 handwritten lines, stop and split using the next stable suffix.
- Do not combine independent task commits.
- M01–M07 completion commits remain unchanged.

## 9. Dependency order and parallel groups

```text
COMPLETED:
M01
├── M02 ─ M02b ─ M03 ─ M05 ─ M05b
├── M04 ─ M04b
├── M06
└── M07

AMENDMENT:
M04b + M05b ─ M05c
M01 ─ M07b ─ M07c ─ M07d ─┬─ M07e
                            └─ M08 ─ M13
M04b + M06 + M07d ─ M09
M02 + M04 ─ M10 ─ M11 ─ M12
M05b + M06 + M08 + M12 + M13 ─ M14
M05c + M07e + M08 + M09 + M14 ─ M15

M07b ─ M16 ─┐
M07b + M14 ─ M17 ─┼─ M18 ─ M19 ─ M20 ─ M20b
M10 + M14 ─────────┘

M04b + M05c + M09 + M13 ─ M21 ─ M21b
M15 + M18 + M20b + M21b ─ M22 ─ M23 ─ M23b
M21b + M23b ─ M24 ─ M24b ─ M25 ─ M26 ─ M27a ─ M27
```

Parallel batches:

1. **Completed:** original M01–M07 chain.
2. **A:** M05c and M07b.
3. **B:** M07c; M10 may run in parallel.
4. **C:** M07d; M11 after M10.
5. **D:** M07e and M08; M09 after M07d; M12 after M11.
6. **E:** M13 after M08; then M14.
7. **F:** M05c/M07e/M08/M09/M14 converge at M15.
8. **G:** M16 and M17 in parallel; then M18; then M19.
9. **H:** M20 then M20b; M21 may run in parallel after its prerequisites; then M21b.
10. **I:** M22, M23, M23b sequential.
11. **J:** M24 workflow authoring may parallelize internally; M24 acceptance, M24b, and M25 are sequential.
12. **K:** M26, M27a, and M27 strictly sequential.

## 10. Verification matrix

| Phase | Command | Real dependencies | Network | Expected outcome |
|---|---|---|---:|---|
| Image unit | `npm test -- packages/engine/test/images.test.ts packages/engine/test/frame-io.test.ts packages/engine/test/keyframes.test.ts` | Sharp prebuilt | No | golden BOX bytes; JPEG/contact tests pass |
| Adapter unit | `npm test -- packages/engine/test/ytdlp.test.ts packages/engine/test/ffmpeg.test.ts` | mocked processes | No | exact argv, raw alignment, naming, failures pass |
| Unit aggregate | `npm test` | Node; Sharp prebuilt; adapters mocked | No | zero failures |
| Sharp runtime | `node --input-type=module -e "const s=(await import('sharp')).default; console.log('SHARP PASS',s.versions.sharp,'libvips',s.versions.vips)"` | platform `@img` package | No | starts `SHARP PASS 0.34.5` |
| Offline self-test | `npm run selftest` | installed ffmpeg for synthetic media | No | ends `SELFTEST PASS` |
| Full local tools | `npm run selftest:full` | ffmpeg, whisper.cpp, model, OCR, Sharp | No after setup | transcript, OCR, JPEG, contact assertions pass |
| Download smoke | `npm run smoke:tool-download -- --record _temp/tool-smoke/current.json` | locked artifact | Yes | checksum, extraction, launch, GPU/CPU evidence |
| Real-tool suite | `npm run test:real-tools` | ffmpeg, yt-dlp, whisper.cpp, OCR, Sharp | No media download | versions and synthetic processing pass |
| Network media | `npm run test:network` | yt-dlp, ffmpeg | Yes | one URL succeeds; playlist/live guards pass |
| Self-test parity | `node scripts/verify-selftest-parity.mjs --source video-digest/scripts/selftest.py --ledger docs/selftest-parity.json` | Python source retained | No | 151 unique mappings |
| License | `npm run verify:licenses` | lockfiles | No | Sharp/libvips and all production packages covered |
| Reference parity | `npm run parity -- --review _temp/parity/review.json --evidence _temp/parity/evidence` | all real tools and host | Provider dependent | four automated and seven manual rows pass |
| Public scan | `npm run verify:public` | Git | No | zero findings |
| Text scan | `npm run verify:text` | Git | No | zero BOM/CRLF changed text |
| Final Python | `npm run evidence:python-final` | retained Python stack | No after caches | 151 passing checks recorded |
| Retirement | `npm run verify:retirement` | Git and recorded evidence | No | no Python engine/fixture/invocation |

Real AI CLIs are not called in automated CI. Gemini, OpenClaw, and Antigravity live-envelope checks remain experimental.

## 11. Final verification sequence

Pre-retirement, repository root:

```powershell
npm ci
node --input-type=module -e "const s=(await import('sharp')).default; console.log('SHARP PASS',s.versions.sharp,'libvips',s.versions.vips)"
npm run build
npm run typecheck
npm run lint
npm test
npm test -- packages/engine/test/images.test.ts packages/engine/test/frame-io.test.ts packages/engine/test/ffmpeg.test.ts packages/engine/test/keyframes.test.ts
npm run selftest
npm run selftest:full
npm run test:real-tools
npm run smoke:tool-download -- --record _temp/tool-smoke/current.json
node scripts/verify-selftest-parity.mjs --source video-digest/scripts/selftest.py --ledger docs/selftest-parity.json
npm run verify:licenses
npm run parity -- --review _temp/parity/review.json --evidence _temp/parity/evidence
npm run verify:docs
npm run verify:public
npm run verify:text
npm audit --omit=dev
npm run evidence:python-final
```

Expected:

- Every command exits `0`.
- Sharp reports version `0.34.5` and a libvips version.
- Golden 64×36 thumbnails are byte-identical to Pillow fixtures.
- Sampled JPEGs, exact JPEGs, contact pages, thumbnail, and previews decode successfully.
- No overwrite test changes its seeded target.
- Offline phases make zero network or AI calls.
- Self-test ends `SELFTEST PASS`.
- Self-test parity reports 151 mappings.
- Tool smoke records checksum, launch, and GPU evidence or named CPU fallback.
- M25 reports four automated and seven reviewed comparisons.
- License inventory covers Sharp, platform prebuilt packages, libvips, npm packages, tools, and models.
- Audit has no high/critical production finding.
- Final Python evidence records 151 passing checks.

After `evidence:python-final`, execute M27 immediately. Then:

```powershell
npm run verify:retirement
npm ci
npm run ci
npm run selftest
npm run verify:licenses
npm run verify:public
npm run verify:text
npm audit --omit=dev
git diff --check
git status --short
```

Expected:

- Every executable gate exits `0`.
- Retirement evidence validates.
- No Python engine or fixture remains.
- Documentation contains no Python invocation.
- Changed text is LF and BOM-free.
- Git status contains only intended milestone changes.

## 12. Risks and explicit mitigations

| Risk or ambiguity | Mitigation and failing check |
|---|---|
| npm 11 blocks Sharp’s install check. | M07b requires the platform `@img/sharp-*` package and runtime JPEG probe; source build is neither requested nor required. |
| A platform optional Sharp package is absent. | `npm ci`, runtime probe, and three-platform M24 CI fail before image work. |
| Sharp becomes duplicated under OCR. | Exact direct pin plus `npm ls sharp --all` requires one `0.34.5` instance. |
| Grayscale rounding differs from Pillow. | Integer formula and byte golden fixtures cover primary colors and non-integer scaling. |
| BOX scaling differs at fractional boundaries. | Area-overlap implementation is compared byte-for-byte against the 65×37 Python fixture. |
| Raw stdout and showinfo stderr can deadlock. | M07d drains both concurrently and tests bounded pipes. |
| Raw bytes can lose PTS alignment. | Exact-size reads, unmatched-record rejection, trailing-byte rejection, and ordered fixtures fail closed. |
| Rounded PTS names can collide. | Existing same-PTS entries resume; different PTS or existing untracked files exit `3`. |
| JPEG output varies slightly across platforms. | Tests assert format, dimensions, decode, and selection thumbnails; they do not hash compressed JPEG bytes. |
| Contact label fonts vary by OS. | Labels use bundled bitmap glyphs, not host fonts. |
| Exact-time rounding can create `s1000`. | Round total milliseconds before clock decomposition; carry test requires normalized fields. |
| Exact extraction could overwrite a prior frame. | Temporary output plus exclusive rename; preservation test exits `3`. |
| Invalid images reach OCR, costing, or DOCX. | M13/M16/M17/M19 call the shared image inspector before downstream work. |
| DOCX images can stretch. | M19 calculates both extents from source dimensions and asserts OOXML ratios. |
| Library previews exceed the design limit. | M20 takes ordered unique AI-selected frames and truncates to ten. |
| Library images could replace user files. | Exclusive creation and M20b ownership manifest; conflicts exit `3`. |
| Concrete yt-dlp behavior remains hidden behind mocks. | M05c owns argv/JSON parsing; M21b/M24 real-tool smoke launches the resolved executable. |
| TOML/JSON5 parsing requires another dependency. | M10 supports only the observed host configuration grammar and tests malformed input; no package added. |
| Design layout differs from Python. | M02/M20b follow approved install layout; containment tests reject outside writes. |
| Tool precedence silently prefers bundled binaries. | M04 call-order tests enforce environment → PATH → bundled. |
| Empty primary values revive legacy aliases. | M02/M04 matrices assert suppression. |
| Windows spaces, Unicode, or shell characters split argv. | M04b, M05c, M07d, and M22 use literal arrays and `shell:false`. |
| Media or AI processes survive cancellation. | M04b and M07d liveness probes assert full tree termination. |
| BOM or CRLF violates repository policy. | M02b accepts input; M27a rejects generated BOM/CRLF. |
| Comments expose identity. | M05b sentinel scans stored JSON. |
| Retry categories share a wrong route. | M12 exact provider-call counters cover each category. |
| DOCX structure passes but visual style fails. | M19 checks structure; M25 requires seven human review rows. |
| Tool archives change upstream. | Checksummed `tools.lock.json`; mismatch fails before extraction. |
| CI selects an unusable GPU build. | M21b records probe evidence or exact CPU fallback reason. |
| npm/tool/model licenses block release. | M24b inventories all production packages and downloaded artifacts. |
| Cleanup removes debugging evidence. | M20b cleans only after persistent hash verification; `--keep-work` disables cleanup. |
| Video-name collision is ambiguous. | M20b refuses different-source collision with exit `3`. |
| Python is removed without a known-green run. | M27 starts with final evidence and follows it immediately. |

## 13. Review disposition

1. **ACCEPTED** — M04 and §1 restore environment override → system `PATH` → install-root bundled precedence.
2. **ACCEPTED** — M25 defines seven named manual rows, evidence, reviewer, PASS/FAIL, and a failing verifier.
3. **ACCEPTED** — M23b validates all 151 Python full-mode checks and rejects missing, duplicate, extra, or unmapped rows.
4. **ACCEPTED** — M21b/M24 add real checksum, extraction, launch, GPU evidence/CPU fallback, and platform workflow smoke.
5. **ACCEPTED** — M01 pins TypeScript/all declared dependencies and bootstraps `package-lock.json` before `npm ci`.
6. **ADAPTED** — M12 distinguishes malformed, structured refusal, prose refusal, provider error, and reachability with exact call counts; prose refusal is retryable only through explicit `--retry-refused`.
7. **ACCEPTED** — M02 adds the complete CLI/primary/empty-primary/legacy/package-root matrix and asserts created directories.
8. **ACCEPTED** — M05b restores comment limits, privacy, disabled/unavailable states, conflicts, and independent resume.
9. **ACCEPTED** — M19 remains structural; M25 adds explicit DOCX two-column, callout, reference, facts, and cost review rows.
10. **ACCEPTED** — M27 records the full Python self-test immediately before removal; M02b/M27a enforce LF.
11. **ACCEPTED** — M27a defines scanner patterns plus positive/negative fixtures and makes privacy verification fail closed.
12. **ACCEPTED** — §12 and M02b/M04b/M24b add Windows path, license, cancellation/timeout, and UTF-8/BOM/CRLF checks.
13. **ACCEPTED** — M25, M26, M27a, and M27 explicitly identify documentation and retirement as required milestone-1 work.

## 14. Python dependency coverage

| Python library/import group | TypeScript task owner(s) | Route |
|---|---|---|
| `argparse` | M22 | `commander@13.0.0` |
| `dataclasses`, `typing`, `enum`, `types`, `collections` | M01, M06, M12, M14 | TypeScript types, discriminated unions, native collections |
| `pathlib`, `os`, `shutil`, `tempfile` | M02, M03, M20b | `node:path`, `node:fs`, `node:os`, install-root temporary folders |
| `subprocess`, `queue`, `threading`, `concurrent.futures`, `time` | M04b, M07d, M12 | `node:child_process`, async iterables, promises, bounded worker pool |
| `json`, `hashlib`, `math`, `re`, `unicodedata`, `datetime` | M02b, M03, M05, M12, M16, M17 | native JS plus `node:crypto`; explicit UTC formatting and Unicode normalization |
| `urllib.parse` | M03, M05, M10, M16 | WHATWG `URL` and `URLSearchParams` |
| `wave` | M07d, M09 | ffmpeg writes mono 16 kHz PCM WAV; whisper.cpp reads the file |
| `io`, `zipfile`, `copy`, `lxml` | M19, M23b | `docx`, `fflate`, immutable byte buffers, scoped OOXML token assertions |
| `importlib`, `importlib.metadata` | M13, M21, M24b | ESM imports, package manifests, lockfile inventory |
| `ast`, `contextlib`, `unittest.mock` | M23, M23b | `node:test`, injected adapters, deterministic source/ledger extractor |
| `tomllib` | M10 | scoped pure-TypeScript TOML reader for Codex model configuration |
| Python JSON5 normalization | M10 | scoped comment/key/quote/trailing-comma normalizer plus `JSON.parse` |
| `numpy` | M07b, M07c, M08, M09 | `Uint8Array`, integer grayscale/BOX math; whisper.cpp consumes WAV directly |
| `PIL`, `Image`, `ImageDraw`, `ImageFont` | M07b–M08, M13, M16, M17, M19, M20 | Sharp for codec/metadata/resize/composition; pure TS thumbnails and bitmap labels |
| `faster_whisper`, `ctranslate2`, NVIDIA wheels | M09, M21, M21b, M24 | downloaded whisper.cpp binaries and model |
| `rapidocr` | M13, M21 | `@gutenye/ocr-node@1.4.9` |
| `yt_dlp` | M05c, M21, M21b | downloaded yt-dlp executable through `ProcessYtDlpAdapter` |
| `imageio_ffmpeg` | M04, M07d, M21 | required resolved/downloaded ffmpeg executable |
| `openai` | M11, M12 | native Node `fetch` for OpenAI-compatible APIs |
| `python-docx` | M19 | `docx@9.1.1` plus `fflate@0.8.2` for OOXML inspection/template handling |
| Internal `metadata`, `bundle`, `extract_video`, `correct_transcript`, `prepare_sheet`, `render_sheet`, `sheet_*`, `tools`, `progress`, `host_models`, `ocr` imports | M03–M22 | engine modules listed in §5; no Python subprocess bridge |
| Python `selftest.py` runtime | M23, M23b, M25, M27 | TypeScript self-test, 151-row ledger, private parity, final retirement evidence |

No Python third-party runtime dependency lacks a TypeScript task owner.

## 15. Amendment 2026-12-08

1. Recorded original M01–M07 tasks as DONE and protected their committed scope.
2. Chose direct `sharp@0.34.5`; no second new dependency.
3. Documented why Sharp’s blocked npm 11 install check is unnecessary for prebuilt `@img/sharp-*` runtime packages.
4. Added M05c for the missing concrete yt-dlp adapter.
5. Added M07b for Sharp image primitives and byte-exact Pillow grayscale/BOX parity.
6. Added M07c for raw RGB → quality-90 JPEG materialization with exclusive creation.
7. Added M07d for the concrete ffmpeg raw-frame/audio adapter.
8. Added M07e for exact `--at` extraction and normalized `at_HHhMMmSSsmmm.jpg` naming.
9. Amended M08 with JPEG decode, previous-kept dedup, 3×3 contact pages, deterministic labels, and page reuse.
10. Amended M10 with explicit pure-TypeScript TOML and JSON5 routes.
11. Amended M13, M16, M17, and M19 to use shared image inspection and sizing helpers.
12. Split library image derivation into M20 and filing/cleanup into M20b.
13. Added thumbnail and preview dimensions, selection rules, output names, and overwrite protection.
14. Updated the exact file map, dependencies, parallel groups, verification matrix, final commands, and risk table.
15. Added §14 mapping every Python import family and third-party dependency to a TypeScript task and route.
