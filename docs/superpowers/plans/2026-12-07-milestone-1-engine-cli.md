# Implementation Plan: Milestone 1 — TypeScript Engine and CLI

Correlation: `va13-planfix`

## 1. Scope, authority decisions, and completion gate

Deliver one npm workspace containing `packages/engine` and `packages/cli`. Do not create `packages/app`; it belongs to milestone 2.

Authority decisions:

1. Approved design controls the new persistent layout:
   - `docs_output/`: DOCX files only.
   - `library/<video name>/`: corrected transcript, metadata, chapters, sheet JSON, thumbnail, at most ten preview images, filing manifest.
   - `_temp/<work id>/`: downloaded media, audio, frames, OCR, intermediate JSON.
   - This deliberately replaces Python’s adjacent `<video>.analysis/` layout.
2. The design installs bundled media tools inside the install root but does not redefine runtime lookup precedence. Preserve Python parity:
   - non-empty `VIDEO_DIGEST_*` override;
   - deprecated `VIDEO_ANALYSIS_*` fallback only when the primary key is absent;
   - system `PATH`;
   - install-root bundled tool.
   - An explicitly empty primary override suppresses its legacy alias and continues to `PATH`, then bundled lookup.
3. Preserve Python correction behavior:
   - malformed numbered output: two retries, three calls maximum;
   - structured provider refusal: no automatic retry;
   - prose refusal: classified as refusal, no automatic retry, eligible for explicit `--retry-refused`;
   - provider error: no malformed retry;
   - first-chunk transport/model-unavailable failure: one fallback to the host default;
   - explicit refusal retry sends only recorded refused chunks.
4. Python remains executable until parity, documentation, compliance, and the final Python self-test pass. Removal is the final mutation.
5. All changed text files use UTF-8 without BOM and LF endings.

Milestone 1 is complete only when:

1. Node 22+ engine and `video-digest` CLI reproduce the retained Python contracts.
2. Manifest artifact paths are normalized work-relative POSIX paths. Moving or renaming an install/work folder does not invalidate resume.
3. Exit codes remain `0/1/2/3/4`.
4. Captions precede Whisper; adaptive frames, key-frame deduplication, chapters, OCR, correction, bundle, sheet preparation, DOCX rendering, comments, privacy projection, and resume/refusal behavior match Python unless the approved design changes them.
5. The Python full-mode inventory has 151 uniquely mapped checks, each linked to an existing TypeScript test and an execution mode.
6. Supported tool artifacts pass checksum, extraction, launch, and GPU-detection/CPU-fallback smoke checks.
7. The private reference-video parity report passes four automated comparisons and seven recorded manual comparisons.
8. M26 and M27 complete after the M25 parity gate; they are required milestone-1 completion tasks.
9. Documentation points only to the TypeScript CLI.
10. The final Python `--full` self-test result is recorded immediately before Python removal.
11. Public-repository, license, line-ending, retirement, build, lint, test, self-test, and audit gates pass.

Out of scope: browser UI, Fastify, Svelte, scheduler pools, SQLite, search, library AI features, install one-liners.

## 2. Concrete technology and pinned dependencies

Runtime/build baseline:

- Node.js `>=22.0.0`.
- CI/bootstrap reference: Node `22.12.0`, npm `10.9.2`.
- npm workspaces; `packageManager: "npm@10.9.2"`.
- ESM and strict TypeScript.
- `node:test` for tests.
- No `node:sqlite` in milestone 1.

Exact declared versions; use plain versions without `^`, `~`, tags, or ranges:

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
| `@video-digest/engine` | `0.8.0` | CLI workspace dependency |

Workspace package versions: `@video-digest/engine@0.8.0`, `video-digest@0.8.0`.

Lockfile bootstrap, performed once after package manifests exist:

```powershell
node --version
npm --version
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
npm ci
```

Expected:

- Node reports `v22.12.0` in the bootstrap environment.
- npm reports `10.9.2`.
- `package-lock.json` lockfile version is `3`.
- Direct versions equal the table.
- `npm ci` exits `0` from the generated lockfile.
- Subsequent clean installs use `npm ci`; they do not regenerate dependency resolution.

Tool versions and artifacts:

- whisper.cpp tag `v1.9.6`.
- Whisper model `ggml-small.bin`.
- Windows CPU and CUDA 12.4 archives use the retained verified checksums.
- macOS arm64 Metal, Linux x64 CPU, and Linux x64 Vulkan assets are produced from tag `v1.9.6`.
- `tools.lock.json` records every artifact’s version, platform, architecture, variant, URL, SHA-256, executable path, size, SPDX license, license URL, and source URL.
- Setup refuses any missing checksum or license field.

## 3. Exit, safety, encoding, and process contracts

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
- `1`: process, tool, network, provider, checksum, timeout, or rendering failure.
- `2`: invalid arguments, missing input, malformed required JSON.
- `3`: playlist/live refusal, changed source/settings, unsupported schema, untracked or edited output, unsafe path.
- `4`: remote-AI consent required or render attempted without successful preparation.
- Never overwrite an untracked or user-edited DOCX.
- Never write outside the resolved install root except reading a local source video and host configuration.
- Never log credentials, complete provider environment blocks, transcript prompts, or user-profile paths.
- All external commands use argument arrays with `shell: false`.
- A timeout or abort terminates the child process tree, waits a bounded grace period, then force-terminates survivors.
- Inputs accept UTF-8, UTF-8 BOM, LF, and CRLF.
- Generated text/JSON uses UTF-8 without BOM and LF.
- Runtime outputs remain inside the selected video work folder.
- Recoverable cleanup occurs only after persistent artifact hashes are verified.

Install-root precedence:

1. non-empty `--install-root`;
2. primary `VIDEO_DIGEST_INSTALL_ROOT` when the key is present;
3. legacy `VIDEO_ANALYSIS_INSTALL_ROOT` only when the primary key is absent;
4. package installation root.

An empty primary install-root value suppresses the legacy alias and selects the package installation root. Relative explicit/environment roots are invalid input.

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

`render` is the commit point: validate and write DOCX, file light artifacts, verify hashes, then send `_temp/<work id>` to Recycle Bin/Trash unless `--keep-work` is present.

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
│       ├── plans/
│       │   └── 2026-12-07-milestone-1-engine-cli.md
│       └── specs/
│           └── 2026-12-07-video-digest-app-design.md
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
│   │   ├── subtitles.ts
│   │   ├── chapters.ts
│   │   ├── frames.ts
│   │   ├── keyframes.ts
│   │   ├── whisper.ts
│   │   ├── ocr.ts
│   │   ├── bundle.ts
│   │   ├── analyze.ts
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
│       ├── subtitles-chapters.test.ts
│       ├── frames.test.ts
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
│           └── child-process.mjs
├── packages/cli/
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── index.ts
│   │   ├── program.ts
│   │   └── commands.ts
│   └── test/
│       └── cli.test.ts
└── video-digest/
    ├── SKILL.md
    └── scripts/
        ├── *.py
        └── fixtures/*
```

Generated, ignored evidence:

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
export interface ProcessRunner {
  run(spec: ProcessSpec): Promise<ProcessResult>;
  stream(spec: ProcessSpec, sink: ProgressSink): Promise<ProcessResult>;
}

export interface YtDlpAdapter {
  inspect(url: string): Promise<YtDlpInfo>;
  download(request: FetchRequest, sink: ProgressSink): Promise<FetchArtifacts>;
  fetchSubtitles(request: SubtitleFetchRequest): Promise<SubtitleFetchResult>;
  fetchComments(request: CommentFetchRequest): Promise<SanitizedComment[]>;
}

export interface FfmpegAdapter {
  probe(source: string): Promise<MediaProbe>;
  extractAudio(request: AudioRequest): Promise<void>;
  streamRawFrames(request: FrameStreamRequest): AsyncIterable<RawFrame>;
  extractExactFrame(request: ExactFrameRequest): Promise<void>;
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

Unit tests inject adapters. Process tests may launch the repository’s Node child fixture; unit tests do not launch media tools, OCR models, AI CLIs, or network requests.

TDD for every production-code task:

1. Add named `node:test` cases.
2. Run the task’s targeted command and observe at least one named failure caused by missing behavior.
3. Implement the smallest production change.
4. Re-run the same command; expect exit `0` and zero failures.
5. Run `npm run typecheck`.
6. Keep the task at or below approximately 400 changed lines, including tests.
7. Split further with the task’s suffix if the measured diff exceeds 400 lines.

Test names use `MethodUnderTest_Scenario_Expected`.

Workflow, evidence, prose, and deletion exemptions are stated on their tasks.

## 7. Ordered atomic tasks

### M01 — Workspace, lockfile, build, and exit contracts

- **Estimate:** 300 changed lines.
- **Files:** root/workspace package manifests, `.node-version`, TypeScript/ESLint configuration, `contracts.ts`, `index.ts`, `contracts.test.ts`.
- **Goal:** Establish pinned npm workspaces, strict TypeScript, Node guard, lockfile, and shared results.
- **Tests first:**
  - `isSupportedNode_Node22_ExpectedTrue`
  - `isSupportedNode_Node21_ExpectedFalse`
  - `ExitCode_AllContracts_ExpectedStableNumbers`
  - `packageVersions_DeclaredDependencies_ExpectedExactPins`
- **Acceptance commands:**

```powershell
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
npm ci
npm run build
npm test -- packages/engine/test/contracts.test.ts
```

- **Expected:** lockfile version `3`; exact direct pins; M01 contract phase reports four passing tests; build exits `0`.
- **Dependencies:** none.
- **Execution:** sequential foundation.

### M02 — Environment and install layout

- **Estimate:** 300 changed lines.
- **Files:** `config.ts`, `layout.ts`, `config-layout.test.ts`, `.gitignore`.
- **Public signatures:**
  - `envValue(env, suffix, defaultValue?): string | undefined`
  - `resolveInstallRoot(input, env, packageRoot): string`
  - `ensureInstallLayout(root): Promise<InstallLayout>`
  - `allocateWorkItem(layout, identity): Promise<WorkItem>`
- **Install-root matrix tests:**
  - CLI root overrides both environment names.
  - Non-empty primary environment root overrides legacy.
  - Empty primary suppresses legacy and selects package root.
  - Missing primary uses legacy.
  - Both missing select package root.
  - Each row asserts the normalized absolute root.
  - Each selected root is passed to `ensureInstallLayout`; the test asserts creation of `docs_output`, `library`, and `_temp` under that root only.
- **Additional tests:**
  - `ensureInstallLayout_DocsOutput_ExpectedDocxOnlyPolicy`
  - `allocateWorkItem_UnsafeTitle_ExpectedSafeBoundedName`
  - `resolveInstallRoot_RelativeExplicitRoot_ExpectedExit2`
- **Acceptance:**

```powershell
npm test -- packages/engine/test/config-layout.test.ts
```

- **Expected:** the fake filesystem records three created directories per matrix row, all below the asserted selected root; no legacy lookup occurs in the empty-primary row.
- **Dependencies:** M01.
- **Execution:** parallel-safe with M04.

### M02b — UTF-8, BOM, CRLF, and LF output

- **Estimate:** 180 changed lines.
- **Files:** `.gitattributes`, `text.ts`, `text-io.test.ts`.
- **Public signatures:**
  - `decodeUtf8Text(bytes): string`
  - `encodeLfUtf8(text): Uint8Array`
  - `readJsonText(path): Promise<unknown>`
  - `writeJsonText(path, value): Promise<void>`
- **Tests first:**
  - `decodeUtf8Text_Utf8BomCrLfFixture_ExpectedNormalizedText`
  - `decodeUtf8Text_InvalidUtf8_ExpectedExit2`
  - `encodeLfUtf8_MixedNewlines_ExpectedLfWithoutBom`
  - `writeJsonText_UnicodeFixture_ExpectedUtf8LfRoundTrip`
- **Acceptance:**

```powershell
npm test -- packages/engine/test/text-io.test.ts
```

- **Expected:** byte assertions prove input BOM removal, CRLF acceptance, Unicode preservation, LF-only output, and absence of an output BOM.
- **Dependencies:** M02.
- **Execution:** sequential after M02.

### M03 — Portable identity, manifest, and resume refusal

- **Estimate:** 360 changed lines.
- **Files:** `identity.ts`, `manifest.ts`, `manifest.test.ts`.
- **Public signatures:**
  - `buildSourceIdentity(source, kind, url?): Promise<SourceIdentity>`
  - `ManifestStore.open(workItem): Promise<ManifestStore>`
  - `ManifestStore.begin(stage, params): Promise<ResumeDecision>`
  - `ManifestStore.complete(stage, params, outputs): Promise<void>`
  - `assertRelativeArtifactPath(path): string`
- **Behavior:** local identity uses filename, size, mtime, and streamed SHA-256; URL identity uses normalized URL, extractor, and video ID. Manifests never store source/work absolute paths.
- **Tests first:** move resume, rename resume, changed source exit `3`, changed parameters exit `3`, non-empty untracked folder exit `3`, traversal exit `3`, no absolute serialized path.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/manifest.test.ts
```

- **Expected:** move and rename fixtures resume; serialized fixture search finds no original absolute root; conflict fixtures return exit `3`.
- **Dependencies:** M02b.
- **Execution:** sequential.

### M04 — Tool resolution and progress adapters

- **Estimate:** 280 changed lines.
- **Files:** `adapters.ts`, `tools.ts`, `progress.ts`, `tools.test.ts`.
- **Public signatures:**
  - adapter interfaces from §6;
  - `resolveTool(name, envSuffix, layout, runner): Promise<ResolvedTool | null>`;
  - `ProgressWriter.report(event): void`.
- **Tool precedence:** primary override → legacy fallback → system `PATH` → install-root bundled tool.
- **Tests first:**
  - `resolveTool_PrimaryOverride_ExpectedFirst`
  - `resolveTool_EmptyPrimaryOverride_ExpectedPathWithoutLegacy`
  - `resolveTool_LegacyOnly_ExpectedLegacy`
  - `resolveTool_PathAndBundledPresent_ExpectedPath`
  - `resolveTool_BundledOnly_ExpectedInstallRootTool`
  - bounded terminal and redirected progress cases;
  - secret redaction.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/tools.test.ts
```

- **Expected:** injected lookup call order proves the precedence; the empty-primary fixture never reads the legacy value.
- **Dependencies:** M01.
- **Execution:** parallel-safe with M02.

### M04b — Process timeout, cancellation, quoting, and tree termination

- **Estimate:** 300 changed lines.
- **Files:** `process.ts`, `process.test.ts`, `child-process.mjs`.
- **Public signatures:**
  - `NodeProcessRunner.run(spec): Promise<ProcessResult>`
  - `NodeProcessRunner.stream(spec, sink): Promise<ProcessResult>`
- **Tests first:**
  - `ProcessRunner_PathWithSpacesAndUnicode_ExpectedArgumentPreserved`
  - `ProcessRunner_Timeout_ExpectedCategorizedExit1`
  - `ProcessRunner_AbortSignal_ExpectedChildTreeTerminated`
  - `ProcessRunner_StderrLimit_ExpectedBoundedCapture`
  - `ProcessRunner_ShellMetacharacters_ExpectedLiteralArgument`
- **Behavior:** Windows terminates the spawned process tree; POSIX uses a detached process group, `SIGTERM`, a two-second grace period, then `SIGKILL`.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/process.test.ts
```

- **Expected:** the child fixture records exact argv, timeout/abort returns a categorized failure, and a post-test liveness probe fails to find the spawned grandchild.
- **Dependencies:** M04.
- **Execution:** sequential after M04.

### M05 — Metadata, URL fetch, subtitles, and SponsorBlock

- **Estimate:** 380 changed lines.
- **Files:** `metadata.ts`, `fetch.ts`, `fetch.test.ts`, yt-dlp fixtures.
- **Public signatures:**
  - `normalizeMetadata(info): VideoMetadata`
  - `safeVideoStem(title, videoId): string`
  - `fetchVideo(request, deps): Promise<StageResult<FetchResult>>`
- **Tests first:** metadata projection, bounded ASCII filename, playlist/live pre-download refusal, subtitle best effort, default language ordering, SponsorBlock marking without removal, compatible subtitle refresh without video redownload.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/fetch.test.ts --test-name-pattern "metadata|video|subtitle|SponsorBlock"
```

- **Expected:** fake-adapter call logs prove refusal occurs before download and subtitle refresh does not invoke the media-download operation.
- **Dependencies:** M03, M04b.
- **Execution:** parallel-safe with M07, M09, and M10.

### M05b — Comment privacy, limits, states, and independent resume

- **Estimate:** 230 changed lines.
- **Files:** `fetch.ts`, `fetch.test.ts`.
- **Public signatures:** `sanitizeComments(info, limit): SanitizedComment[]`.
- **Tests first:**
  - `sanitizeComments_TopLevelLimit_ExpectedBoundedRows`
  - `sanitizeComments_IdentityFields_ExpectedRemoved`
  - `fetchComments_ZeroLimit_ExpectedDisabledWithoutAdapterCall`
  - `fetchComments_Unavailable_ExpectedManifestUnavailableAndNoFailure`
  - `fetchComments_CompletedResume_ExpectedNoSecondCommentCall`
  - `fetchComments_LegacyFetchResume_ExpectedCommentOnlyWithoutMediaDownload`
  - `fetchComments_ChangedLimitWithArtifact_ExpectedExit3AndPreservedFile`
- **Assertions:** `comments.json` contains text, counts, timestamp, pin, and reply count only; raw metadata contains neither comments nor commenter identity; manifest records `done`, `disabled`, or `unavailable`.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/fetch.test.ts --test-name-pattern "Comments|sanitizeComments"
```

- **Expected:** fake-adapter counters prove comment and subtitle/media resume are independent; privacy sentinel fields are absent from stored JSON.
- **Dependencies:** M05.
- **Execution:** sequential after M05.

### M06 — Subtitle parsing, speech selection, and chapters

- **Estimate:** 340 changed lines.
- **Files:** `subtitles.ts`, `chapters.ts`, `subtitles-chapters.test.ts`, subtitle fixtures.
- **Tests first:** rolling VTT dedupe, SRT normalization, manual exact/base/base-orig priority, automatic captions before Whisper, Whisper fallback, metadata chapters, pause-aware fallback, empty-speech duration fallback.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/subtitles-chapters.test.ts
```

- **Expected:** fixture comparisons assert exact segment rows and bounded ordered chapter ranges.
- **Dependencies:** M01.
- **Execution:** parallel-safe after M01.

### M07 — Exact PTS and adaptive frame sampling

- **Estimate:** 360 changed lines.
- **Files:** `frames.ts`, `frames.test.ts`, synthetic-media helper.
- **Tests first:** millisecond filename, base grid, scene margins, fixed interval, offset container PTS, out-of-bounds exact frame, relative artifact path.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/frames.test.ts
```

- **Expected:** fake raw-frame PTS and selected-frame arrays match exact expected timestamps.
- **Dependencies:** M03, M04b.
- **Execution:** parallel-safe with M05.

### M08 — Key frames, deduplication, and contact sheets

- **Estimate:** 300 changed lines.
- **Files:** `keyframes.ts`, `keyframes.test.ts`.
- **Tests first:** duplicate removal, changed-frame retention, transient OCR exclusion, default omission, opt-in 3×3 pages, identical key-page reuse.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/keyframes.test.ts
```

- **Expected:** generated index contains only normalized relative paths and records contact-page reuse.
- **Dependencies:** M07.
- **Execution:** parallel-safe with M11.

### M09 — whisper.cpp adapter

- **Estimate:** 350 changed lines.
- **Files:** `whisper.ts`, `whisper.test.ts`, `tools.lock.json`.
- **Command contract:** `whisper-cli --model MODEL --file AUDIO --output-json --output-file OUT --language LANG --threads N --beam-size 1 --best-of 1 --print-progress`; CPU adds `--no-gpu`.
- **Retained checksums:**
  - `ggml-small.bin`: `1BE3A9B2063867B937E64E2EC7483364A79917E157FA98C5D94B5C1FFFEA987B`
  - Windows CPU archive: `ECCA07B277D943E9B9F4712856A144B857271A6B333104E511E1988E80DB582B`
  - Windows CUDA 12.4 archive: `34F872CE724CA1FF0A4AFCA481853E5EE74250F8CB22153E499F953562846039`
- **Tests first:** CPU flags, GPU executable, CUDA full restart, partial-output discard, JSON segments, progress.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/whisper.test.ts
```

- **Expected:** fake process invocations and artifact reads prove full CPU restart and no reuse of partial CUDA rows.
- **Dependencies:** M04b, M06.
- **Execution:** parallel-safe with M05 and M10.

### M10 — AI selection, locality, and consent

- **Estimate:** 360 changed lines.
- **Files:** correction types/selection and `ai-selection.test.ts`.
- **Providers:** Claude Code, Codex, OpenClaw, OpenAI-compatible, local; Gemini CLI and Antigravity marked experimental.
- **Tests first:** explicit selection precedence, Claude/Codex/OpenClaw model resolution, experimental labels, local-media consent, public URL exemption, loopback still remote, explicit local trust.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/ai-selection.test.ts
```

- **Expected:** injected configuration readers prove no real profile access; consent matrix returns the expected boolean for every source/locality row.
- **Dependencies:** M02, M04.
- **Execution:** parallel-safe with media tasks.

### M11 — AI provider adapters

- **Estimate:** 360 changed lines.
- **Files:** `correction/providers.ts`, `ai-providers.test.ts`.
- **Commands:** approved headless commands from the design.
- **Tests first:** Claude JSON, Codex JSONL, Gemini experimental envelope, OpenClaw stdin, Antigravity envelope, local placeholder key, remote authorization redaction, timeout categorization.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/ai-providers.test.ts
```

- **Expected:** fake runner/fetch logs contain structured commands and usage but no secret or transcript in argv/log output.
- **Dependencies:** M10, M04b.
- **Execution:** parallel-safe with M08 and M13.

### M12 — Correction orchestration and exact retry categories

- **Estimate:** 400 changed lines.
- **Files:** `correction/correct.ts`, `correction.test.ts`, correction fixture.
- **Contracts and required call-count tests:**
  - Malformed numbered response: three calls in the one-chunk exhaustion phase; originals retained with `fallback_malformed`.
  - Malformed then valid: two calls in the one-chunk recovery phase; valid rows retained; usage/cost sums both attempts.
  - Structured refusal: one initial call; originals retained with `fallback_refusal`; no automatic retry.
  - Prose refusal: one initial call; classified as `fallback_refusal`; recorded as an explicitly retryable refused chunk.
  - Provider error: one call for a generic provider failure; originals retained with `fallback_provider_error`.
  - Reachability/model-unavailable on the first low-cost chunk: two calls for that chunk, low-cost then default; remaining chunks use default. In a two-chunk fixture the initial correction phase has three provider calls total.
  - Explicit `--retry-refused`: one additional call for each recorded refused chunk only; successful/non-refused chunks are not resent.
  - Refusal and malformed/provider categories do not trigger reachability fallback.
- **Additional tests:** 40-segment chunking, safe edit guard, maximum concurrency two, all-attempt accounting, consent before provider call, changed identity exit `3`.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/correction.test.ts
```

- **Expected:** scripted-provider counters assert every call count above; row statuses and retained original text are asserted per category.
- **Dependencies:** M06, M10, M11.
- **Execution:** sequential.

### M13 — PaddleOCR key-frame adapter

- **Estimate:** 280 changed lines.
- **Files:** `ocr.ts`, `ocr.test.ts`.
- **Tests first:** key frames only, transient skip, empty text, skip marker, bounded threads, runtime-thread resume stability, bounded progress.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/ocr.test.ts
```

- **Expected:** fake OCR call list equals stable key-frame paths only; output distinguishes `null` from empty string.
- **Dependencies:** M04, M08.
- **Execution:** parallel-safe with M11.

### M14 — Bundle schema 2

- **Estimate:** 380 changed lines.
- **Files:** `bundle.ts`, `bundle.test.ts`.
- **Tests first:** metadata/fallback chapters, matching/stale correction, sponsor retention and speech exclusion, stable-key OCR, relative paths, schema-1 refusal, resume, changed-parameter refusal.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/bundle.test.ts
```

- **Expected:** parsed fixture has `schema_version: 2`; recursive path inspection finds only normalized work-relative paths.
- **Dependencies:** M05b, M06, M08, M12, M13.
- **Execution:** sequential integration point.

### M15 — Analyze pipeline

- **Estimate:** 260 changed lines.
- **Files:** `analyze.ts`, `analyze.test.ts`.
- **Tests first:** local and URL order, caption bypass, Whisper fallback, intentional correction skip, first-failure propagation, computed progress, contact-sheet forwarding, comment limit forwarding.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/analyze.test.ts
```

- **Expected:** injected adapter ledger asserts exact stage order and unchanged exit propagation.
- **Dependencies:** M09, M14.
- **Execution:** sequential.

### M16 — Sheet schema v2 validator

- **Estimate:** 390 changed lines.
- **Files:** `sheet/schema.ts`, `sheet-schema.test.ts`, sheet fixture.
- **Tests first:** exact fields/types, schema-1 refusal, chapter ordering, duration summary, frame containment/path/image, reference numbering, callout sources/budget, writer identity, bundle digest, safe URLs, YouTube/Vimeo links.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/sheet-schema.test.ts
```

- **Expected:** valid fixture passes; every malformed fixture fails with its named field/reason.
- **Dependencies:** M01.
- **Execution:** parallel-safe with M17.

### M17 — Deterministic facts and accounting

- **Estimate:** 280 changed lines.
- **Files:** `sheet/facts.ts`, `sheet/cost.ts`, `sheet-prepare.test.ts`.
- **Tests first:** metadata precedence, unsafe links, canonical hash, measured correction tokens, estimated frame tokens, unsupported USD, dated known-model price.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/sheet-prepare.test.ts --test-name-pattern "Facts|Accounting"
```

- **Expected:** exact object and numeric assertions see deterministic facts, token totals, `n/a`, and price-basis date.
- **Dependencies:** M14.
- **Execution:** parallel-safe with M16.

### M18 — Preparation, consent, and verbatim writer brief

- **Estimate:** 360 changed lines.
- **Files:** `sheet/brief.ts`, remaining `sheet-prepare.test.ts`.
- **Goal:** Port the Python brief and schema instructions verbatim except runtime paths and injected selected values.
- **Tests first:** golden brief, exact schema, local/remote consent exit `4`, public URL, resume, untracked brief refusal, changed bundle/writer refusal, secret-free selection notice.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/sheet-prepare.test.ts
```

- **Expected:** golden byte comparison passes after LF normalization; manifest and exit assertions pass.
- **Dependencies:** M10, M14, M16, M17.
- **Execution:** sequential.

### M19 — DOCX layout renderer

- **Estimate:** 400 changed lines.
- **Files:** `sheet/icons.ts`, `sheet/render.ts`, `sheet-render.test.ts`.
- **Tests first:** 62/38 two-column table, three callout styles, numbered hyperlinks, facts, costs, seek links, deterministic properties, DOCX/DOTX template preservation, invalid image, missing preparation.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/sheet-render.test.ts
```

- **Expected:** ZIP/OOXML inspection fails on missing table widths, borders, shading, relationships, facts, costs, references, or preserved template parts.
- **Limit:** automated structure is not style-fidelity acceptance; M25 supplies the required human comparison.
- **Dependencies:** M16, M17, M18.
- **Execution:** sequential.

### M20 — Filing, output protection, and recoverable cleanup

- **Estimate:** 360 changed lines.
- **Files:** `sheet/archive.ts`, `archive.test.ts`.
- **Tests first:** persistent layout, DOCX-only output, ten previews maximum, untracked/edited refusal, owned replacement, copy failure without trash, verified cleanup, keep-work, name collision.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/archive.test.ts
```

- **Expected:** fake filesystem/trash ledger proves cleanup occurs only after every persistent hash verifies.
- **Dependencies:** M19.
- **Execution:** sequential.

### M21 — Tool setup, locking, and platform selection

- **Estimate:** 380 changed lines.
- **Files:** `setup.ts`, `setup.test.ts`, `tools.lock.json`.
- **Public signatures:**
  - `detectGpu(deps): Promise<GpuDetection>`
  - `detectPlatformVariant(platform, arch, gpu): ToolVariant`
  - `setupTools(request, deps): Promise<StageResult<SetupReport>>`
  - `verifyDownloadedFile(path, sha256): Promise<boolean>`
- **Tests first:** Windows CUDA/CPU, macOS Metal, Linux Vulkan/CPU, check mode no download, verified download, checksum refusal/no partial install, readiness ordering, experimental AI labels.
- **Acceptance:**

```powershell
npm test -- packages/engine/test/setup.test.ts
```

- **Expected:** fake downloader/process/filesystem see exact lock entries; checksum mismatch returns exit `1` before extraction.
- **Dependencies:** M04b, M09, M13.
- **Execution:** parallel-safe with M19 after prerequisites.

### M21b — Real downloaded-tool smoke and GPU evidence

- **Estimate:** 300 changed lines.
- **Files:** `smoke-tool-download.mjs`, `real-tools.test.ts`, root scripts.
- **Behavior:** select the current supported variant using actual platform/architecture and GPU probes; download the locked archive; verify SHA-256; extract to an isolated install root; launch the contained executable with its version/help command; record detection evidence.
- **GPU probes:**
  - NVIDIA: `nvidia-smi`;
  - macOS Metal: architecture plus `system_profiler SPDisplaysDataType`;
  - Linux Vulkan: `vulkaninfo --summary`;
  - otherwise record `cpu` with reason `no-supported-gpu-detected`.
- **Tests first:** local HTTP fake archive for checksum/extraction/launch; corrupt archive refusal; unavailable probe named CPU fallback; one positive probe fixture per supported GPU route (NVIDIA/CUDA, Metal, Vulkan) asserting the GPU variant is selected and its evidence recorded — a supported-GPU probe result that selects CPU fails.
- **Acceptance commands:**

```powershell
npm test -- packages/engine/test/real-tools.test.ts --test-name-pattern "DownloadedTool"
npm run smoke:tool-download -- --record _temp/tool-smoke/current.json
```

- **Expected:** first command passes offline fixtures; opt-in command reports `TOOL SMOKE PASS`, the artifact checksum, launched executable/version, detected variant, and either GPU evidence or the named CPU fallback.
- **Dependencies:** M21.
- **Execution:** sequential opt-in gate.

### M22 — CLI commands and exit propagation

- **Estimate:** 360 changed lines.
- **Files:** CLI sources/tests and package metadata.
- **Tests first:** help on no arguments, unknown option, analyze forwarding, consent exit `4`, render conflict exit `3`, stage failure propagation, environment precedence, version, path with spaces/Unicode.
- **Acceptance:**

```powershell
npm test -- packages/cli/test/cli.test.ts
npm run build
node packages/cli/dist/index.js --help
```

- **Expected:** tests pass; help lists the nine public commands; injected engine results preserve exit codes.
- **Dependencies:** M15, M18, M20, M21b.
- **Execution:** sequential.

### M23 — Offline TypeScript self-test runner

- **Estimate:** 260 changed lines.
- **Files:** `selftest.test.ts`, helpers, root scripts.
- **Public signature:** `runSelftest(request, deps): Promise<SelftestReport>`.
- **Tests first:** default no network/AI/Whisper, synthetic adaptive frames/resume, manifest move, named failure exit `1`.
- **Acceptance:**

```powershell
npm test
npm run selftest
```

- **Expected:** all tests pass; default self-test ends `SELFTEST PASS`; network/provider/Whisper fake counters remain zero in the default phase.
- **Dependencies:** M22.
- **Execution:** sequential audit.

### M23b — Complete Python-to-TypeScript self-test ledger

- **Estimate:** 390 changed lines.
- **Files:** `verify-selftest-parity.mjs`, `docs/selftest-parity.json`, repository-gate tests.
- **Ledger fields:** `python_check`, `typescript_file`, `typescript_test`, `mode`.
- **Modes:** `default`, `full-real-tool`, `network`, `manual-parity`.
- **Validator behavior:**
  - extracts every runtime check name from `selftest.py`;
  - verifies the source full-mode inventory equals `FULL_CHECKS=151`;
  - rejects missing, extra, duplicate, or unmapped ledger rows;
  - verifies each referenced TypeScript file exists;
  - verifies each referenced literal test name exists;
  - verifies every mode is one of the four declared modes;
  - stores and validates the Python source SHA-256.
- **Tests first:** seeded missing, duplicate, unmapped, nonexistent-test, and valid ledger fixtures.
- **Acceptance:**

```powershell
node scripts/verify-selftest-parity.mjs --source video-digest/scripts/selftest.py --ledger docs/selftest-parity.json
```

- **Expected:** `SELFTEST PARITY PASS: 151 source checks, 151 unique ledger rows, 0 missing, 0 duplicate, 0 unmapped`.
- **Dependencies:** M23.
- **Execution:** sequential.

### M24 — CI and whisper.cpp release workflow

- **Estimate:** 360 changed lines.
- **Files:** both workflows and `package-whisper.mjs`.
- **CI matrix:** Windows x64, macOS arm64, Linux x64; Node `22.12.0`; lockfile install, build, typecheck, lint, mocked tests, CLI version, real available-variant download smoke.
- **Whisper build matrix:**
  - macOS arm64 Metal;
  - Linux x64 CPU;
  - Linux x64 Vulkan;
  - tag `v1.9.6`;
  - ZIP assets and `SHA256SUMS`.
- **Workflow smoke:** each build job launches its packaged binary before upload. The release workflow’s aggregate job verifies all three archives and checksum entries. Windows CI downloads and launches the official CPU archive. macOS/Linux CI download and launch their released current-platform asset.
- **TDD exemption:** workflow-only wiring; production functions are covered by M21/M21b. Validation uses workflow schema parsing and actual GitHub Actions jobs.
- **Acceptance:**

```powershell
npm run ci
```

- **Expected:** local aggregate exits `0`; GitHub CI matrix is green; whisper workflow build phase reports three ZIP assets, three successful executable launches, and a matching `SHA256SUMS`.
- **Dependencies:** M21b, M23b.
- **Execution:** workflow files may be authored in parallel; acceptance is sequential.

### M24b — Dependency and bundled-tool license gate

- **Estimate:** 260 changed lines.
- **Files:** `verify-licenses.mjs`, `THIRD_PARTY_NOTICES.md`, repository-gate tests, `tools.lock.json`.
- **Behavior:** inventory every production npm package from `package-lock.json` and every bundled/downloaded tool/model from `tools.lock.json`; require SPDX identifier, source, license reference, and notice text when redistribution requires it.
- **Allowed licenses:** MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, Unlicense, LGPL-2.1-or-later, GPL-3.0-or-later. Copyleft artifacts remain separate downloads and retain notices/source references.
- **Tests first:** missing package, missing tool license, disallowed identifier, missing notice, complete inventory.
- **Acceptance:**

```powershell
npm run verify:licenses
```

- **Expected:** `LICENSE PASS` with zero missing dependencies, tools, license identifiers, sources, or notices.
- **Dependencies:** M24.
- **Execution:** sequential.

### M25 — Reference-video parity and enforced manual review

- **Estimate:** 360 changed lines.
- **Files:** `parity-report.mjs`, `verify-parity-review.mjs`; ignored evidence under `_temp/parity/`.
- **Inputs:** `VIDEO_DIGEST_REFERENCE_VIDEO`, `VIDEO_DIGEST_PYTHON_BASELINE_DIR`.
- **Automated rows:**
  1. `captions-transcript`: byte-equivalent after newline normalization;
  2. `chapters`: equal ranges/titles under identical settings;
  3. `frame-timestamps`: numerically equal under identical sampling settings;
  4. `sheet-schema-v2`: TypeScript sheet validates against schema v2.
- **Required manual review rows:**
  1. `whisper-fixed-excerpt-quality`;
  2. `ocr-key-frame-equivalence`;
  3. `docx-two-column-layout`;
  4. `docx-callout-styles`;
  5. `docx-references`;
  6. `docx-facts`;
  7. `docx-cost-lines`.
- **Review record:** `_temp/parity/review.json`. Each row contains exactly:
  - `comparison`;
  - `python_evidence`;
  - `typescript_evidence`;
  - `reviewer`;
  - `result`, restricted to `PASS` or `FAIL`;
  - `notes`.
- **Enforcement:** reject a missing/duplicate row, blank evidence reference, an evidence reference that does not resolve to an existing file under `--evidence`, blank reviewer, unknown comparison, or any result other than `PASS`. DOCX evidence identifies the reference and TypeScript documents opened in Word or LibreOffice.
- **TDD exemption:** private acceptance/evidence task; scripts are tested with synthetic pass/fail records.
- **Acceptance:**

```powershell
npm run parity -- --review _temp/parity/review.json --evidence _temp/parity/evidence
```

- **Expected:** `PARITY PASS: 4 automated comparisons, 7 reviewed comparisons`; any failed or missing row exits nonzero and blocks M26/M27.
- **Dependencies:** M24b.
- **Execution:** sequential maintainer run on Windows hardware.

### M26 — README, SKILL, and release documentation

- **Estimate:** 350 changed lines.
- **Files:** `SKILL.md`, multilingual READMEs, release notes, platform/self-test docs, `CLAUDE.md`, `verify-docs.mjs`.
- **Required content:** shared layout, TypeScript commands, exit codes, consent, host/model selection, experimental tools, opt-in tests, Windows hardware status, macOS/Linux automated-only status, milestone release entry, roadmap movement.
- **Completion checklist explicitly includes:** M01–M25 implementation/parity, M26 documentation, M27 Python retirement.
- **TDD exemption:** prose changes; `verify-docs.mjs` supplies executable validation.
- **Acceptance:**

```powershell
npm run verify:docs
```

- **Expected:** zero Python command examples; EN/FR/ES command parity; all public commands/flags and M26/M27 completion requirements present.
- **Dependencies:** M25.
- **Execution:** sequential.

### M27a — Public-repository, text, and final-Python evidence harness

- **Estimate:** 390 changed lines.
- **Files:** public/text scanners, fixtures/tests, `record-python-baseline.mjs`, root scripts.
- **Public scanner patterns:**
  - Windows and POSIX user-profile paths;
  - email-address syntax;
  - international phone-number syntax;
  - private-key headers;
  - credential/token prefixes and bearer secrets;
  - explicit personal-name/address/phone data fields.
- **Scope:** tracked text files and milestone commit metadata. Synthetic scanner fixtures are excluded only from the repository scan and are passed explicitly to fixture tests.
- **Positive fixture:** contains one synthetic match for each category.
- **Negative fixture:** contains repository-relative paths, public URLs, timestamps, hashes, and ordinary prose that must not match.
- **Text scanner:** obtains changed text paths from Git, rejects CRLF and UTF-8 BOM, and honors `.gitattributes`.
- **Evidence runner:** launches `python video-digest/scripts/selftest.py --full`, captures output, verifies exit `0` and the full-check summary, records command, UTC time, Python source digest, exit code, and summary under `_temp/migration/`.
- **Tests first:** positive fixture fails, negative passes, BOM fails, CRLF fails, LF passes, failed Python child does not write passing evidence.
- **Acceptance:**

```powershell
npm test -- scripts/test/repository-gates.test.mjs
npm run verify:public
npm run verify:text
```

- **Expected:** fixture phase proves the detector fails on every seeded category; repository scan reports zero findings; changed-text scan reports zero BOM/CRLF files.
- **Dependencies:** M26.
- **Execution:** sequential.

### M27 — Python retirement

- **Estimate:** fewer than 250 changed/deleted lines excluding deletion count.
- **Files removed:** `video-digest/scripts/*.py`, Python fixtures, tracked Python cache artifacts.
- **Files preserved:** rewritten `video-digest/SKILL.md`.
- **Files modified:** `verify-retirement.mjs`, root scripts, `.gitignore`.
- **Required execution order:**

```powershell
npm run evidence:python-final
```

Expected before deletion: Python full phase reports 151 passing checks and writes `_temp/migration/python-final.json` with status `PASS`.

Only after that exit `0`, remove Python scripts/fixtures. No other task may intervene between evidence recording and removal.

- **TDD exemption:** final deletion task; behavior is already covered by M23/M23b/M25. Retirement validation is executable.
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

- **Expected:** retirement verifier confirms passing final-Python evidence, matching pre-removal source digest, no tracked `.py`, `.pyc`, Python fixture, `.analysis`, Python invocation, personal-data finding, BOM, or CRLF; all Node gates pass; Git status lists only milestone changes.
- **Dependencies:** M27a; M25 must remain green.
- **Execution:** mandatory last task.

## 8. Task-size control

At each task boundary:

```powershell
git diff --stat
git diff --numstat
```

- Count production, test, script, workflow, and documentation additions for the active task.
- Keep the active task near or below 400 changed lines.
- Generated lockfile and deleted Python source do not hide oversized handwritten changes.
- If a task exceeds 400 handwritten changed lines, split within its suffix before continuing.
- Do not combine independent task commits.

## 9. Dependency order and parallel groups

```text
M01
├── M02 ─ M02b ─ M03 ─ M05 ─ M05b ─┐
├── M04 ─ M04b ──────────────────────┤
├── M06 ─ M09 ───────────────────────┤
├── M07 ─ M08 ─ M13 ─────────────────┤
└── M10 ─ M11 ─ M12 ─────────────────┘
                                      ↓
                                     M14
                                      ↓
                                     M15

M14 ─ M17 ─┐
M01 ─ M16 ─┼─ M18 ─ M19 ─ M20
M04b + M09 + M13 ─ M21 ─ M21b
M15 + M18 + M20 + M21b ─ M22 ─ M23 ─ M23b
M21b + M23b ─ M24 ─ M24b
M24b ─ M25 ─ M26 ─ M27a ─ M27
```

Parallel batches:

1. **A:** M01.
2. **B:** M02 and M04; then M02b and M04b.
3. **C:** M03, M06, M07, and M10 when prerequisites are green.
4. **D:** M05, M08, M09, and M11; M12 after M11; M13 after M08.
5. **E:** M05b, then M14, then M15.
6. **F:** M16 and M17; M18; M19 and M21; M20 after M19; M21b after M21.
7. **G:** M22, M23, M23b.
8. **H:** M24 workflow files may be authored in parallel; workflow acceptance, M24b, and M25 are sequential.
9. **I:** M26, M27a, and M27 strictly sequential.

## 10. Verification matrix

| Phase | Command | Real dependencies | Network | Failing instrument and expected outcome |
|---|---|---|---:|---|
| Unit | `npm test` | Node only; adapters mocked except Node child fixture | No | `node:test`; zero failures |
| Offline self-test | `npm run selftest` | installed ffmpeg for synthetic media; provider/yt-dlp/Whisper/OCR mocked | No | summary ends `SELFTEST PASS` |
| Full local tools | `npm run selftest:full` | ffmpeg, whisper.cpp CPU, model, OCR | Setup may previously download models | transcript/OCR assertions pass |
| Download smoke | `npm run smoke:tool-download -- --record _temp/tool-smoke/current.json` | current locked artifact | Yes | checksum, extraction, launch, GPU evidence or named CPU fallback |
| Real-tool suite | `npm run test:real-tools` | ffmpeg, yt-dlp, whisper.cpp, OCR | No media download | versions and synthetic processing pass |
| Network media | `npm run test:network` | yt-dlp, ffmpeg | Yes | one URL succeeds; playlist/live guards pass |
| Self-test parity | `node scripts/verify-selftest-parity.mjs --source video-digest/scripts/selftest.py --ledger docs/selftest-parity.json` | Python source present | No | 151 source checks mapped uniquely |
| License | `npm run verify:licenses` | lockfiles | No | zero missing/denied entries |
| Reference parity | `npm run parity -- --review _temp/parity/review.json --evidence _temp/parity/evidence` | all real tools and configured host | Reference/provider dependent | M25 phase: four automated and seven manual rows pass |
| Public scan | `npm run verify:public` | Git | No | zero personal-path/email/personal-data findings |
| Text scan | `npm run verify:text` | Git | No | zero BOM/CRLF changed text files |
| Final Python | `npm run evidence:python-final` | retained Python stack | No unless cached models are absent | Python full phase: 151 passing checks, recorded evidence |
| Retirement | `npm run verify:retirement` | Git and recorded evidence | No | no Python engine/fixture/invocation remains |

Real AI CLIs are not called in automated CI. Gemini, OpenClaw, and Antigravity live-envelope checks remain experimental until separately recorded.

## 11. Final verification sequence

Pre-retirement, from repository root:

```powershell
npm ci
npm run build
npm run typecheck
npm run lint
npm test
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
- Offline unit/self-test phases make zero network or AI calls.
- Self-test ends `SELFTEST PASS`.
- Self-test parity reports 151 unique source/ledger mappings.
- Download smoke records verified checksum, executable launch, and actual GPU evidence or named CPU fallback.
- M25 reports four automated and seven reviewed comparisons.
- License inventory has zero missing/denied entries.
- Production audit has no high/critical finding.
- Final Python evidence records 151 passing full-mode checks.

After the final Python command, execute M27 immediately. Then run:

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
- No Python engine or Python fixture remains tracked.
- Documentation contains no Python invocation.
- Changed text is LF and BOM-free.
- Git status contains only intended milestone changes.

## 12. Risks and explicit mitigations

| Risk or ambiguity | Mitigation and failing check |
|---|---|
| Private reference media is absent from Git. | M25 reads environment-provided paths and keeps report/evidence under ignored `_temp/parity`; missing inputs fail before comparison. |
| Design layout differs from Python. | M02/M20 follow approved install-root layout; tests reject writes outside it. |
| Tool precedence could silently prefer bundled binaries. | M04 call-order tests enforce environment → `PATH` → install-root bundled. |
| Empty primary environment values could revive deprecated aliases. | M02/M04 matrix asserts empty primary suppresses legacy fallback. |
| Windows paths with spaces, Unicode, and shell metacharacters could split or execute. | M04b and M22 pass literal argv through `shell: false`; Windows CI runs the same tests. |
| Long-running AI/media processes could survive cancellation. | M04b timeout/abort tests launch a child and grandchild, then assert both terminate. |
| UTF-8 BOM or CRLF could break parsing or violate repository rules. | M02b accepts BOM/CRLF inputs; output byte tests and `verify:text` reject BOM/CRLF outputs. |
| Comments could expose commenter identity. | M05b stored-object assertions and sentinel scans prove identities never enter `comments.json` or `raw_info.json`. |
| Comment resume could redownload media. | M05b independent adapter counters require comment-only resume. |
| Malformed responses, prose refusals, structured refusals, provider errors, and reachability failures could share the wrong retry route. | M12 scripted-provider tests assert category, retained rows, fallback route, and exact per-phase call counts. |
| DOCX OOXML validity does not prove visual parity. | M19 checks structure; M25 requires seven named human review rows with evidence and PASS. |
| Tool archives may change upstream. | `tools.lock.json` pins URLs/checksums; checksum mismatch fails before extraction. |
| CI may select a GPU build without detecting usable hardware. | M21b records real probe evidence or exact CPU fallback reason; CI archives the record. |
| macOS/Linux artifacts may compile but fail to launch. | M24 launches each built package before upload and downloads current-platform assets in CI. |
| Upstream npm/tool/model licenses may block redistribution. | M24b inventories SPDX/source/notices; missing or denied entries fail release. |
| Large CUDA archive may leave partial installation. | Setup streams to a temporary file, verifies SHA-256, extracts to a staging directory, then atomically renames; failure tests assert no installed target. |
| Library video-name collision is unspecified. | M20 refuses a different-source collision with exit `3`; never merge or overwrite. |
| Default cleanup could remove debugging evidence. | M20 cleans only after persistent hash verification; `--keep-work` disables cleanup. |
| Trash implementation may differ across platforms. | `TrashAdapter` isolates behavior; platform CI tests invocation and real-machine limitations remain documented. |
| Template preservation is more complex than new DOCX generation. | M19 OOXML tests preserve page geometry, styles, headers, footers, theme, and font table; malformed templates fail. |
| Full local-file SHA-256 adds an initial read. | M03 caches the digest after the first successful read; correctness takes precedence. |
| Price tables become stale. | Preserve Python’s `2026-11-03` basis for milestone parity; release notes identify the date. |
| Public files or commit metadata may expose personal data. | M27a scanner tests seeded positive/negative fixtures, then scans the tracked milestone surface before retirement. |
| Python could be removed without a final known-green run. | M27 begins with `evidence:python-final`; deletion is forbidden on failure and follows immediately on success. |
| M26/M27 could be mistaken as post-milestone cleanup. | Scope gate, M25 checklist, dependency graph, and final sequence mark both as required milestone-1 tasks. |

## 13. Review disposition

1. **ACCEPTED** — M04 and §1 restore environment override → system `PATH` → install-root bundled precedence; design does not arbitrate otherwise.
2. **ACCEPTED** — M25 defines seven named manual rows, evidence, reviewer, PASS/FAIL, and a failing verifier.
3. **ACCEPTED** — M23b validates all 151 Python full-mode checks and rejects missing, duplicate, extra, or unmapped rows.
4. **ACCEPTED** — M21b/M24 add real checksum, extraction, launch, GPU evidence/CPU fallback, and platform workflow smoke.
5. **ACCEPTED** — M01 pins TypeScript/all declared dependencies and bootstraps `package-lock.json` before `npm ci`.
6. **ADAPTED** — M12 distinguishes malformed, structured refusal, prose refusal, provider error, and reachability with exact call counts; prose refusal is retryable only through explicit `--retry-refused`, matching the Python check bodies.
7. **ACCEPTED** — M02 adds the complete CLI/primary/empty-primary/legacy/package-root matrix and asserts created directories.
8. **ACCEPTED** — M05b restores comment limits, privacy, disabled/unavailable states, conflicts, and independent resume.
9. **ACCEPTED** — M19 remains structural; M25 adds explicit DOCX two-column, callout, reference, facts, and cost review rows.
10. **ACCEPTED** — M27 records the full Python self-test immediately before removal; M02b/M27a enforce LF.
11. **ACCEPTED** — M27a defines scanner patterns plus positive/negative fixtures and makes privacy verification fail closed.
12. **ACCEPTED** — §12 and M02b/M04b/M24b add Windows path, license, cancellation/timeout, and UTF-8/BOM/CRLF checks.
13. **ACCEPTED** — M25, M26, M27a, and M27 explicitly identify documentation and retirement as required milestone-1 completion work.