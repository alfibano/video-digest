# Implementation Plan: Milestone 1 — TypeScript Engine and CLI

Correlation: `va12-plan-m1`

## 1. Scope and completion gate

Deliver one npm workspace containing `packages/engine` and `packages/cli`; reserve `packages/app` for milestone 2 without creating it.

Milestone complete only when:

1. Node 22+ engine and `video-digest` CLI reproduce the Python contracts.
2. Persistent layout is:
   - `docs_output/`: DOCX files only.
   - `library/<video name>/`: corrected transcript, metadata, chapters, sheet JSON, thumbnail, up to ten selected preview images, filing manifest.
   - `_temp/<work id>/`: downloaded media, audio, frames, OCR and intermediate files.
3. Manifest paths are normalized relative paths; moving or renaming the install/work folder does not invalidate resume.
4. Exit codes remain `0/1/2/3/4`.
5. Captions precede Whisper; adaptive frames, key-frame deduplication, chapters, OCR, correction, bundle, sheet preparation and DOCX rendering match the Python behavior.
6. Offline self-test parity is green; real-tool suites remain explicit.
7. Maintainer completes the reference-video side-by-side parity gate.
8. Documentation points only to the TypeScript CLI.
9. Python removal is the final implementation task.

Out of scope: `packages/app`, Fastify, Svelte, scheduler pools, SQLite, search, library AI features, install one-liners.

## 2. Concrete technology choices

| Concern | Choice | Reason |
|---|---|---|
| Runtime | Node.js `>=22.0.0`, ESM, strict TypeScript | Required platform; shared language for later app milestones. |
| Workspace | npm workspaces | Ships with Node; no additional package manager. |
| Test runner | [`node:test`](https://nodejs.org/api/test.html) | Stable in Node 22; zero dependency; adapter injection removes the need for module-mocking extensions. |
| CLI parser | [`commander`](https://www.npmjs.com/package/commander) | Typed declarations, strict option parsing, generated help, zero runtime dependencies. |
| DOCX | [`docx`](https://docx.js.org/) | Pure JS/TypeScript generation with tables, images, hyperlinks and OOXML output; no Microsoft Office dependency. |
| DOCX/template ZIP access | `fflate` | Small pure-JS ZIP reader/writer for DOCX package inspection and template-part preservation. |
| OCR | [`@gutenye/ocr-node`](https://www.npmjs.com/package/%40gutenye/ocr-node) `1.4.9` | Spike-proven PaddleOCR ONNX route; equivalent output and approximately 0.6 seconds per key frame. |
| Binary archive extraction | `extract-zip` `2.0.1` | Streaming extraction avoids loading the 735 MB Windows CUDA package into memory. |
| Recoverable cleanup | `trash` `10.1.1` | Sends completed work folders to the platform Recycle Bin/Trash instead of permanent deletion. |
| HTTP/provider calls | Node built-in `fetch` | Avoids an HTTP or OpenAI SDK dependency; supports OpenAI-compatible remote and declared-local endpoints. |
| External processes | Node built-in `child_process.spawn` | Streaming progress, bounded output and explicit stdin without another dependency. |

Commit `package-lock.json`; enable lockfile integrity, `npm audit`, TypeScript strict mode and ESLint. No `node:sqlite`.

## 3. Exit-code and safety contract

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
- `1`: process, tool, network, provider or unexpected rendering failure.
- `2`: invalid arguments, missing input, malformed required JSON.
- `3`: playlist/live refusal, changed source/settings, unsupported schema, untracked or edited output, unsafe path.
- `4`: remote-AI consent required or render attempted without successful preparation.
- Never overwrite an untracked or user-edited DOCX.
- Never write outside the resolved install root except reading the source local video and host configuration.
- Never log API keys, credentials, complete provider environment blocks or personal paths.
- `VIDEO_DIGEST_*` wins by key presence over `VIDEO_ANALYSIS_*`, including an explicitly empty primary value.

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

Stage-specific flags retain Python names: `--dest`, `--sub-langs`, `--comments`, `--interval`, `--fixed-interval`, `--motion-threshold`, `--motion-margin`, `--dedup-threshold`, `--model`, `--transcribe`, `--device`, `--skip-frames`, `--contact-sheets`, `--skip-transcript`, `--at`, `--correct-model`, `--host`, `--provider`, `--retry-refused`, `--base-url`, `--ai-locality`, `--no-correct`, `--ocr-min-score`, `--min-chapter`, `--max-chapter`, `--target-chapter`, `--skip-ocr`, `--template`, `--keep-work`.

`render` is the commit point: validate and write DOCX, file light artifacts, verify hashes, then recycle `_temp/<work id>` unless `--keep-work` is present.

## 5. Exact file map

```text
/
├── package.json
├── package-lock.json
├── tsconfig.base.json
├── eslint.config.js
├── tools.lock.json
├── .gitignore
├── CLAUDE.md
├── README.md
├── README.fr.md
├── README.es.md
├── RELEASE_NOTES.md
├── docs/
│   ├── platform-plan.md
│   ├── selftest.md
│   └── selftest-parity.md
├── scripts/
│   ├── package-whisper.mjs
│   ├── parity-report.mjs
│   └── verify-retirement.mjs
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
│       ├── config-layout.test.ts
│       ├── manifest.test.ts
│       ├── tools.test.ts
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
│           └── correction-responses.json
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
    └── SKILL.md
```

`video-digest/scripts/*.py`, Python fixtures and `__pycache__` remain until task M27.

## 6. Adapter boundaries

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

Unit tests inject fakes for every interface. No unit test launches ffmpeg, yt-dlp, whisper.cpp, OCR models or AI CLIs.

## 7. TDD protocol

For every code task:

1. Add named `node:test` cases first.
2. Run the targeted test command; verify failure for the missing behavior.
3. Add the smallest production change.
4. Re-run the targeted command; expect zero failures.
5. Run `npm run typecheck`.
6. Keep each task at approximately 400 changed lines or fewer, including tests.

Test names use `MethodUnderTest_Scenario_Expected`.

## 8. Ordered tasks

### M01 — Workspace, build and exit contracts

- **Goal:** Establish npm workspaces, strict TypeScript, Node 22 guard and shared result types.
- **Files:** root `package.json`, `package-lock.json`, `tsconfig.base.json`, `eslint.config.js`; engine/CLI package and tsconfig files; `contracts.ts`, `index.ts`.
- **Public signatures:**
  - `ExitCode`
  - `StageResult<T>`
  - `isSupportedNode(version: string): boolean`
- **Tests first:**
  - `isSupportedNode_Node22_ExpectedTrue`
  - `isSupportedNode_Node21_ExpectedFalse`
  - `ExitCode_AllContracts_ExpectedStableNumbers`
- **Acceptance:** `npm ci && npm run build && npm test -- packages/engine/test/contracts.test.ts`; build succeeds and three tests pass.
- **Dependencies:** none.
- **Execution:** sequential foundation.

### M02 — Environment and install layout

- **Goal:** Resolve environment aliases and create the shared directory contract.
- **Files:** `config.ts`, `layout.ts`, `config-layout.test.ts`, `.gitignore`.
- **Public signatures:**
  - `envValue(env, suffix, defaultValue?): string | undefined`
  - `resolveInstallRoot(input, env): string`
  - `ensureInstallLayout(root): Promise<InstallLayout>`
  - `allocateWorkItem(layout, identity): Promise<WorkItem>`
- **Tests first:**
  - `envValue_PrimaryPresentEmpty_ExpectedEmpty`
  - `envValue_PrimaryMissingLegacyPresent_ExpectedLegacy`
  - `ensureInstallLayout_FreshRoot_ExpectedThreeFolders`
  - `ensureInstallLayout_DocsOutput_ExpectedDocxOnlyPolicy`
  - `allocateWorkItem_UnsafeTitle_ExpectedSafeBoundedName`
- **Acceptance:** `npm test -- packages/engine/test/config-layout.test.ts`; five tests pass; no path escapes the test install root.
- **Dependencies:** M01.
- **Execution:** parallel-safe with M04.

### M03 — Portable identity, manifest and resume refusal

- **Goal:** Replace absolute-path identity with portable source identity and strict stage resume.
- **Files:** `identity.ts`, `manifest.ts`, `manifest.test.ts`.
- **Public signatures:**
  - `buildSourceIdentity(source, kind, url?): Promise<SourceIdentity>`
  - `ManifestStore.open(workItem): Promise<ManifestStore>`
  - `ManifestStore.begin(stage, params): Promise<ResumeDecision>`
  - `ManifestStore.complete(stage, params, outputs): Promise<void>`
  - `assertRelativeArtifactPath(path): string`
- **Behavior:** local identity uses filename, size, mtime and streamed SHA-256; URL identity uses normalized URL, extractor and video ID. Manifests store work-relative POSIX artifact paths, never source/work absolute paths.
- **Tests first:**
  - `buildSourceIdentity_LocalFile_ExpectedNoAbsolutePath`
  - `ManifestStore_WorkFolderMoved_ExpectedResume`
  - `ManifestStore_WorkFolderRenamed_ExpectedResume`
  - `ManifestStore_SourceContentChanged_ExpectedExit3`
  - `ManifestStore_ParametersChanged_ExpectedExit3`
  - `ManifestStore_NonEmptyUntrackedFolder_ExpectedExit3`
  - `assertRelativeArtifactPath_Traversal_ExpectedExit3`
- **Acceptance:** `npm test -- packages/engine/test/manifest.test.ts`; seven tests pass, including move/rename resume.
- **Dependencies:** M02.
- **Execution:** sequential after M02.

### M04 — Process, progress and tool-resolution adapters

- **Goal:** Centralize process execution, bounded stderr progress and tool precedence.
- **Files:** `adapters.ts`, `process.ts`, `tools.ts`, `progress.ts`, `tools.test.ts`.
- **Public signatures:**
  - adapter interfaces from §6
  - `resolveTool(name, envName, layout, runner): Promise<ResolvedTool | null>`
  - `ProgressWriter.report(event): void`
- **Precedence:** `VIDEO_DIGEST_*` override, legacy fallback, install-root tool, system PATH.
- **Tests first:**
  - `resolveTool_PrimaryOverride_ExpectedFirst`
  - `resolveTool_EmptyPrimaryOverride_ExpectedNoLegacyFallback`
  - `resolveTool_InstalledAndPathPresent_ExpectedInstalled`
  - `ProgressWriter_TerminalOutput_ExpectedBoundedUpdates`
  - `ProgressWriter_RedirectedOutput_ExpectedSparseLines`
  - `ProcessRunner_SecretEnvironment_ExpectedRedactedLog`
- **Acceptance:** `npm test -- packages/engine/test/tools.test.ts`; six tests pass with no real processes.
- **Dependencies:** M01.
- **Execution:** parallel-safe with M02.

### M05 — Metadata, URL fetch and privacy projection

- **Goal:** Port yt-dlp preflight, safe naming, metadata, captions, comments and SponsorBlock.
- **Files:** `metadata.ts`, `fetch.ts`, `fetch.test.ts`, yt-dlp fixtures.
- **Public signatures:**
  - `normalizeMetadata(info): VideoMetadata`
  - `safeVideoStem(title, videoId): string`
  - `fetchVideo(request, deps): Promise<StageResult<FetchResult>>`
  - `sanitizeComments(info, limit): SanitizedComment[]`
- **Tests first:**
  - `normalizeMetadata_YtDlpFixture_ExpectedStableProjection`
  - `safeVideoStem_LongUnicodeTitle_ExpectedAsciiMax60`
  - `fetchVideo_Playlist_ExpectedExit3BeforeDownload`
  - `fetchVideo_LiveOrUpcoming_ExpectedExit3BeforeDownload`
  - `fetchVideo_SubtitleFailure_ExpectedVideoSuccessAndWarning`
  - `fetchVideo_DefaultLanguages_ExpectedExactBaseOrigEnglishOrder`
  - `sanitizeComments_IdentityFields_ExpectedRemoved`
  - `fetchVideo_SponsorBlock_ExpectedMarkedNotRemoved`
  - `fetchVideo_CompatibleResume_ExpectedMissingCaptionsRefreshed`
- **Acceptance:** `npm test -- packages/engine/test/fetch.test.ts`; nine offline fake-adapter tests pass.
- **Dependencies:** M03, M04.
- **Execution:** parallel-safe with M07, M09 and M10.

### M06 — Subtitle parsing, speech selection and chapters

- **Goal:** Port VTT/SRT normalization, rolling-cue deduplication, source priority and chapter fallback.
- **Files:** `subtitles.ts`, `chapters.ts`, `subtitles-chapters.test.ts`, subtitle fixtures.
- **Public signatures:**
  - `parseVtt(text, rolling): SpeechSegment[]`
  - `parseSrt(text): SpeechSegment[]`
  - `selectSpeechSource(input): SpeechSource`
  - `discoverChapters(input): Chapter[]`
- **Tests first:**
  - `parseVtt_RollingCaptions_ExpectedDeduplicatedSpeech`
  - `parseSrt_ValidFixture_ExpectedNormalizedSegments`
  - `selectSpeechSource_ManualExactLanguage_ExpectedFirst`
  - `selectSpeechSource_AutomaticBeforeWhisper_ExpectedAutomatic`
  - `selectSpeechSource_NoUsableCaption_ExpectedWhisper`
  - `discoverChapters_MetadataChapters_ExpectedClampedOrderedRanges`
  - `discoverChapters_NoMetadata_ExpectedPauseAwareFallback`
  - `discoverChapters_EmptySpeech_ExpectedDurationFallback`
- **Acceptance:** `npm test -- packages/engine/test/subtitles-chapters.test.ts`; eight tests pass.
- **Dependencies:** M01.
- **Execution:** parallel-safe after M01.

### M07 — Exact PTS and adaptive frame sampling

- **Goal:** Port ffmpeg probing, raw-frame streaming, PTS filenames, base grid and motion-margin sampling.
- **Files:** `frames.ts`, `frames.test.ts`, synthetic-media helper.
- **Public signatures:**
  - `probeMedia(source, ffmpeg): Promise<MediaProbe>`
  - `selectAdaptiveFrames(stream, settings): Promise<FrameRecord[]>`
  - `frameFilename(ptsSeconds): string`
  - `extractExactFrames(request, ffmpeg): Promise<ArtifactPath[]>`
- **Tests first:**
  - `frameFilename_FractionalPts_ExpectedMillisecondName`
  - `selectAdaptiveFrames_StaticVideo_ExpectedBaseGrid`
  - `selectAdaptiveFrames_SceneChange_ExpectedOneSecondMargins`
  - `selectAdaptiveFrames_FixedInterval_ExpectedNoAdaptiveFrames`
  - `selectAdaptiveFrames_OffsetContainer_ExpectedOriginalPts`
  - `extractExactFrames_OutOfBounds_ExpectedSkipped`
  - `extractExactFrames_ValidTimestamp_ExpectedRelativeArtifact`
- **Acceptance:** `npm test -- packages/engine/test/frames.test.ts`; seven fake-stream tests pass.
- **Dependencies:** M03, M04.
- **Execution:** parallel-safe with M05.

### M08 — Key frames, deduplication and contact sheets

- **Goal:** Port thumbnail-difference key selection, transient marking and 3×3 sheet indexes.
- **Files:** `keyframes.ts`, `keyframes.test.ts`.
- **Public signatures:**
  - `selectKeyFrames(frames, threshold): KeyFrame[]`
  - `markTransientKeyFrames(frames, keys, margin): Set<ArtifactPath>`
  - `buildContactSheets(request, ffmpeg): Promise<ContactSheetIndex>`
- **Tests first:**
  - `selectKeyFrames_DuplicateFrames_ExpectedDeduplicated`
  - `selectKeyFrames_ChangedFrames_ExpectedKept`
  - `markTransientKeyFrames_MotionMargin_ExpectedOcrExcluded`
  - `buildContactSheets_DefaultRun_ExpectedNoSheets`
  - `buildContactSheets_OptIn_ExpectedThreeByThreePages`
  - `buildContactSheets_IdenticalKeyPage_ExpectedContactPageReuse`
- **Acceptance:** `npm test -- packages/engine/test/keyframes.test.ts`; six tests pass.
- **Dependencies:** M07.
- **Execution:** parallel-safe with M11 and M13.

### M09 — whisper.cpp adapter

- **Goal:** Replace faster-whisper with spike-proven whisper.cpp 1.9.6 greedy transcription.
- **Files:** `whisper.ts`, `whisper.test.ts`, `tools.lock.json`.
- **Public signatures:**
  - `WhisperCppAdapter.transcribe(request, sink): Promise<Transcript>`
  - `parseWhisperJson(value): Transcript`
- **Command contract:** `whisper-cli --model MODEL --file AUDIO --output-json --output-file OUT --language LANG --threads N --beam-size 1 --best-of 1 --print-progress`; CPU adds `--no-gpu`.
- **Pinned spike checksums:**
  - `ggml-small.bin`: `1BE3A9B2063867B937E64E2EC7483364A79917E157FA98C5D94B5C1FFFEA987B`
  - Windows CPU archive: `ECCA07B277D943E9B9F4712856A144B857271A6B333104E511E1988E80DB582B`
  - Windows CUDA 12.4 archive: `34F872CE724CA1FF0A4AFCA481853E5EE74250F8CB22153E499F953562846039`
- **Tests first:**
  - `transcribe_CpuRequest_ExpectedNoGpuAndGreedyFlags`
  - `transcribe_CudaRequest_ExpectedGpuBinary`
  - `transcribe_CudaFailure_ExpectedFullCpuRestart`
  - `transcribe_CudaPartialOutput_ExpectedDiscardedBeforeRestart`
  - `parseWhisperJson_Segments_ExpectedTimestampedRows`
  - `transcribe_ProgressOutput_ExpectedComputedEvents`
- **Acceptance:** `npm test -- packages/engine/test/whisper.test.ts`; six fake-runner tests pass.
- **Dependencies:** M04, M06.
- **Execution:** parallel-safe with M05 and M10.

### M10 — AI selection, locality and consent

- **Goal:** Port model-family resolution, env/config precedence, locality evidence and consent.
- **Files:** `correction/types.ts`, `correction/selection.ts`, `ai-selection.test.ts`.
- **Public signatures:**
  - `resolveCorrectionSettings(request, deps): Promise<CorrectionSettings>`
  - `resolveHostModel(request, deps): Promise<HostModel>`
  - `consentRequired(sourceKind, locality): boolean`
- **Providers:** `claude-code`, `codex`, `openclaw`, `openai`, `local`; add `gemini-cli` and `antigravity` with `experimental: true`.
- **Tests first:**
  - `resolveCorrectionSettings_ExplicitProvider_ExpectedHighestPrecedence`
  - `resolveHostModel_ClaudeConfig_ExpectedLowCostSibling`
  - `resolveHostModel_CodexProfile_ExpectedResolvedDefault`
  - `resolveHostModel_OpenClawJson5_ExpectedPrimaryModel`
  - `resolveHostModel_GeminiCli_ExpectedExperimental`
  - `resolveHostModel_Antigravity_ExpectedExperimental`
  - `consentRequired_LocalMediaRemoteProvider_ExpectedTrue`
  - `consentRequired_PublicUrlRemoteProvider_ExpectedFalse`
  - `consentRequired_LoopbackWithoutTrust_ExpectedTrue`
  - `consentRequired_DeclaredLocalEndpoint_ExpectedFalse`
- **Acceptance:** `npm test -- packages/engine/test/ai-selection.test.ts`; ten tests pass without reading real user profiles.
- **Dependencies:** M02, M04.
- **Execution:** parallel-safe with media tasks.

### M11 — AI provider adapters

- **Goal:** Implement structured one-shot provider commands and OpenAI-compatible HTTP.
- **Files:** `correction/providers.ts`, `ai-providers.test.ts`.
- **Public signatures:**
  - `createCorrectionProvider(settings, deps): CorrectionProvider`
  - `parseClaudeResult`, `parseCodexResult`, `parseGeminiResult`, `parseOpenClawResult`, `parseAntigravityResult`
- **Commands:**
  - Claude: `claude -p --output-format json`
  - Codex: `codex exec --json`
  - Gemini: `gemini -p` with JSON output option detected by version capability
  - OpenClaw: `openclaw infer model run --prompt-stdin --json`
  - Antigravity: `agy -p --output-format json`
- **Tests first:**
  - `ClaudeCodeProvider_Request_ExpectedJsonCommandAndUsage`
  - `CodexProvider_Request_ExpectedJsonlParsingAndUsage`
  - `GeminiProvider_Request_ExpectedExperimentalEnvelope`
  - `OpenClawProvider_Request_ExpectedPromptStdin`
  - `AntigravityProvider_Request_ExpectedExperimentalEnvelope`
  - `OpenAiProvider_LocalEndpoint_ExpectedPlaceholderKey`
  - `OpenAiProvider_RemoteEndpoint_ExpectedAuthorizationWithoutLog`
  - `ProviderAdapter_Timeout_ExpectedCategorizedFailure`
- **Acceptance:** `npm test -- packages/engine/test/ai-providers.test.ts`; eight fake-runner/fake-fetch tests pass.
- **Dependencies:** M10.
- **Execution:** parallel-safe with M08 and M13.

### M12 — Correction orchestration

- **Goal:** Port exact 40-segment chunking, safe edit guards, bounded concurrency, retry and cost records.
- **Files:** `correction/correct.ts`, `correction.test.ts`, correction fixture.
- **Public signatures:**
  - `correctTranscript(request, deps): Promise<StageResult<CorrectionResult>>`
  - `parseNumberedLines(response, ids): Map<number, string> | null`
  - `guardCorrection(original, corrected): CorrectionStatus`
- **Contracts:** malformed responses retry twice; refusals/provider errors do not retry; first low-cost chunk may fall back once on reachability failure; refused chunks retry only by explicit `--retry-refused`; original rows remain on every unsafe failure.
- **Tests first:**
  - `correctTranscript_ManualCaptions_ExpectedUnchangedSkip`
  - `correctTranscript_FortyOneSegments_ExpectedTwoChunks`
  - `parseNumberedLines_MissingOrExtraIds_ExpectedMalformed`
  - `correctTranscript_MalformedResponse_ExpectedTwoRetriesThenOriginal`
  - `correctTranscript_Refusal_ExpectedSingleCallAndOriginal`
  - `correctTranscript_ProviderFailure_ExpectedSingleCallAndOriginal`
  - `guardCorrection_ParaphraseOrOmission_ExpectedRejected`
  - `correctTranscript_ReachabilityFailureFirstChunk_ExpectedSingleDefaultFallback`
  - `correctTranscript_RetryRefused_ExpectedRefusedChunksOnly`
  - `correctTranscript_ParallelCalls_ExpectedMaximumTwo`
  - `correctTranscript_UsageAndCost_ExpectedAllAttemptsCounted`
  - `correctTranscript_LocalRemoteConsentDenied_ExpectedExit4BeforeProvider`
  - `correctTranscript_ChangedIdentity_ExpectedExit3`
- **Acceptance:** `npm test -- packages/engine/test/correction.test.ts`; thirteen tests pass with zero provider calls outside fakes.
- **Dependencies:** M06, M10, M11.
- **Execution:** sequential after selection/providers.

### M13 — PaddleOCR key-frame adapter

- **Goal:** Port lazy OCR, bounded ONNX threads, confidence filtering and progress.
- **Files:** `ocr.ts`, `ocr.test.ts`.
- **Public signatures:**
  - `GutenyeOcrAdapter.create(settings): Promise<OcrAdapter>`
  - `ocrKeyFrames(request, adapter, sink): Promise<Map<ArtifactPath, string | null>>`
  - `defaultOcrThreads(cpuCount): number`
- **Tests first:**
  - `ocrKeyFrames_KeyFramesOnly_ExpectedNoOtherImages`
  - `ocrKeyFrames_TransientFrame_ExpectedSkippedMarker`
  - `ocrKeyFrames_NoText_ExpectedEmptyString`
  - `ocrKeyFrames_SkipOcr_ExpectedNull`
  - `defaultOcrThreads_HighCoreCount_ExpectedClamped`
  - `ocrKeyFrames_RuntimeThreadChange_ExpectedResumeIdentityUnchanged`
  - `ocrKeyFrames_Progress_ExpectedBoundedCounts`
- **Acceptance:** `npm test -- packages/engine/test/ocr.test.ts`; seven fake-OCR tests pass.
- **Dependencies:** M04, M08.
- **Execution:** parallel-safe with M11.

### M14 — Bundle schema 2

- **Goal:** Assemble chapters, selected speech, exact PTS, sponsor flags and key-frame OCR into relative-path `bundle.json`.
- **Files:** `bundle.ts`, `bundle.test.ts`.
- **Public signatures:**
  - `buildBundle(request, deps): Promise<StageResult<BundleV2>>`
  - `alignFrames(frames, chapters): FrameAssignment[]`
  - `readMatchingCorrection(work, source): CorrectedSpeech | null`
- **Tests first:**
  - `buildBundle_MetadataChapters_ExpectedSameRanges`
  - `buildBundle_NoMetadata_ExpectedFallbackChapters`
  - `buildBundle_CorrectedSpeechMatching_ExpectedSelected`
  - `buildBundle_StaleCorrection_ExpectedIgnored`
  - `buildBundle_SponsorOverlap_ExpectedFlaggedAndExcludedFromSpeechText`
  - `buildBundle_KeyFrames_ExpectedOcrOnlyOnStableKeys`
  - `buildBundle_ArtifactPaths_ExpectedNormalizedRelativePaths`
  - `buildBundle_Schema1ExistingOutput_ExpectedExit3`
  - `buildBundle_MatchingParameters_ExpectedResume`
  - `buildBundle_ChangedParameters_ExpectedExit3`
- **Acceptance:** `npm test -- packages/engine/test/bundle.test.ts`; ten tests pass and fixture output has `schema_version: 2`.
- **Dependencies:** M06, M08, M12, M13.
- **Execution:** sequential integration point.

### M15 — Analyze pipeline

- **Goal:** Compose `fetch → extract → correct → bundle` with exact ordering and first-failure propagation.
- **Files:** `analyze.ts`, `analyze.test.ts`.
- **Public signature:** `analyzeVideo(request, deps): Promise<StageResult<AnalyzeResult>>`
- **Tests first:**
  - `analyzeVideo_LocalSource_ExpectedExtractCorrectBundle`
  - `analyzeVideo_UrlSource_ExpectedFetchFirst`
  - `analyzeVideo_UsableCaption_ExpectedNoWhisperCall`
  - `analyzeVideo_NoCaption_ExpectedWhisperBeforeCorrection`
  - `analyzeVideo_NoCorrect_ExpectedIntentionalSkip`
  - `analyzeVideo_StageFailure_ExpectedStopAndSameExitCode`
  - `analyzeVideo_Progress_ExpectedComputedStepMessages`
  - `analyzeVideo_ContactSheets_ExpectedExtractionOnlyFlag`
- **Acceptance:** `npm test -- packages/engine/test/analyze.test.ts`; eight tests pass with adapter call order asserted.
- **Dependencies:** M05, M09, M12, M14.
- **Execution:** sequential.

### M16 — Sheet schema v2 validator

- **Goal:** Port schema v2, semantic validation and safe seek links.
- **Files:** `sheet/schema.ts`, `sheet-schema.test.ts`, `sheet-v2.json`.
- **Public signatures:**
  - `SHEET_JSON_SCHEMA_V2`
  - `validateSheet(value, context): SheetV2`
  - `buildSeekLink(url, seconds): string | null`
- **Tests first:** cover exact fields/types, schema-1 refusal, ordered non-overlapping chapters, duration-dependent summary count, frame containment/path/image checks, reference numbering, callout source rules, block/callout budget, writer identity, bundle digest, safe URLs and YouTube/Vimeo seek links.
- **Required names:**
  - `validateSheet_ValidV2Fixture_ExpectedAccepted`
  - `validateSheet_Schema1_ExpectedExit3`
  - `validateSheet_FrameTraversal_ExpectedRejected`
  - `validateSheet_CalloutBudgetExceeded_ExpectedRejected`
  - `validateSheet_WriterMismatch_ExpectedRejected`
  - `buildSeekLink_YouTubeAndVimeo_ExpectedTimestampLink`
- **Acceptance:** `npm test -- packages/engine/test/sheet-schema.test.ts`; schema suite passes.
- **Dependencies:** M01.
- **Execution:** parallel-safe with M17 after M14.

### M17 — Deterministic facts and accounting

- **Goal:** Port safe facts, description links, canonical hashing and cost lines.
- **Files:** `sheet/facts.ts`, `sheet/cost.ts`, `sheet-prepare.test.ts`.
- **Public signatures:**
  - `buildSheetFacts(input): SheetFacts`
  - `canonicalSha256(value): string`
  - `buildSheetAccounting(input): SheetAccounting`
- **Tests first:**
  - `buildSheetFacts_MetadataPrecedence_ExpectedDeterministicValues`
  - `buildSheetFacts_UnsafeDescriptionLinks_ExpectedRemoved`
  - `canonicalSha256_KeyOrderChanged_ExpectedSameDigest`
  - `buildSheetAccounting_CorrectionUsage_ExpectedMeasuredTokens`
  - `buildSheetAccounting_SelectedFrames_ExpectedEstimatedTokens`
  - `buildSheetAccounting_UnsupportedModel_ExpectedUsdNa`
  - `buildSheetAccounting_KnownAnthropicModel_ExpectedDatedPrice`
- **Acceptance:** `npm test -- packages/engine/test/sheet-prepare.test.ts --test-name-pattern Facts`; seven tests pass.
- **Dependencies:** M14.
- **Execution:** parallel-safe with M16.

### M18 — Preparation, consent and verbatim writer brief

- **Goal:** Port the Python v0.7.1 brief body and preparation manifest exactly, changing only runtime paths and selected values.
- **Files:** `sheet/brief.ts`, remaining `sheet-prepare.test.ts`.
- **Public signatures:**
  - `prepareSheet(request, deps): Promise<StageResult<PreparedSheet>>`
  - `buildSheetBrief(input): string`
- **Tests first:**
  - `buildSheetBrief_PythonGoldenBody_ExpectedVerbatimInstructions`
  - `buildSheetBrief_SchemaV2_ExpectedExactSchema`
  - `prepareSheet_LocalRemoteWithoutConsent_ExpectedExit4`
  - `prepareSheet_PublicUrlRemote_ExpectedNoConsentPrompt`
  - `prepareSheet_MatchingInputs_ExpectedResume`
  - `prepareSheet_ExistingUntrackedBrief_ExpectedExit3`
  - `prepareSheet_ChangedBundleOrWriter_ExpectedExit3`
  - `prepareSheet_SelectionNotice_ExpectedBeforeWriteWithoutSecrets`
- **Acceptance:** `npm test -- packages/engine/test/sheet-prepare.test.ts`; all facts, accounting and preparation tests pass.
- **Dependencies:** M10, M14, M16, M17.
- **Execution:** sequential.

### M19 — DOCX layout renderer

- **Goal:** Produce style-faithful editable DOCX with image/text columns, callouts, facts, references and costs.
- **Files:** `sheet/icons.ts`, `sheet/render.ts`, `sheet-render.test.ts`.
- **Public signatures:**
  - `renderSheetDocument(input): Promise<Uint8Array>`
  - `renderSheet(request, deps): Promise<StageResult<RenderedSheet>>`
- **Tests first:**
  - `renderSheetDocument_ChapterFrame_ExpectedSixtyTwoThirtyEightTable`
  - `renderSheetDocument_Callouts_ExpectedDistinctCorrectionComplementQuestionStyles`
  - `renderSheetDocument_References_ExpectedNumberedHyperlinks`
  - `renderSheetDocument_Facts_ExpectedScriptOwnedRows`
  - `renderSheetDocument_Cost_ExpectedMeasuredEstimatedAndDate`
  - `renderSheetDocument_SourceAndFrames_ExpectedSeekHyperlinks`
  - `renderSheetDocument_CoreProperties_ExpectedDeterministic`
  - `renderSheet_TemplateDocxOrDotx_ExpectedPageAndStylePreservation`
  - `renderSheet_InvalidImage_ExpectedExit3`
  - `renderSheet_PreparationMissing_ExpectedExit4`
- **Acceptance:** `npm test -- packages/engine/test/sheet-render.test.ts`; OOXML assertions pass and generated DOCX opens as a valid ZIP package.
- **Dependencies:** M16, M17, M18.
- **Execution:** sequential.

### M20 — Filing, output protection and recoverable cleanup

- **Goal:** Commit DOCX/library artifacts atomically and protect edited output.
- **Files:** `sheet/archive.ts`, `archive.test.ts`.
- **Public signatures:**
  - `fileCompletedSheet(request, deps): Promise<StageResult<FiledSheet>>`
  - `selectPreviewFrames(sheet, limit): ArtifactPath[]`
- **Behavior:** write DOCX only to `docs_output`; copy corrected transcript, metadata, chapters, sheet JSON, thumbnail and at most ten distinct selected frames to library; record hashes; trash work only after verification.
- **Tests first:**
  - `fileCompletedSheet_Success_ExpectedExactPersistentLayout`
  - `fileCompletedSheet_DocsOutput_ExpectedDocxOnly`
  - `fileCompletedSheet_SelectedFrames_ExpectedAtMostTenDistinct`
  - `fileCompletedSheet_UntrackedDocx_ExpectedExit3`
  - `fileCompletedSheet_UserEditedDocx_ExpectedExit3`
  - `fileCompletedSheet_OwnUnmodifiedDocx_ExpectedSafeReplacement`
  - `fileCompletedSheet_CopyFailure_ExpectedNoTrash`
  - `fileCompletedSheet_DefaultCleanup_ExpectedTrashAfterVerification`
  - `fileCompletedSheet_KeepWork_ExpectedNoTrash`
  - `fileCompletedSheet_LibraryNameCollisionDifferentSource_ExpectedExit3`
- **Acceptance:** `npm test -- packages/engine/test/archive.test.ts`; ten tests pass with a fake trash adapter.
- **Dependencies:** M19.
- **Execution:** sequential.

### M21 — Tool setup and whisper distribution selection

- **Goal:** Port setup/check behavior and install/check ffmpeg, yt-dlp, whisper.cpp and models without native builds.
- **Files:** `setup.ts`, `setup.test.ts`, `tools.lock.json`.
- **Public signatures:**
  - `detectPlatformVariant(platform, arch, gpu): ToolVariant`
  - `setupTools(request, deps): Promise<StageResult<SetupReport>>`
  - `verifyDownloadedFile(path, sha256): Promise<boolean>`
- **Distribution:**
  - Windows x64 CPU and CUDA 12.4: official whisper.cpp 1.9.6 archives.
  - macOS arm64 Metal: project CI asset.
  - Linux x64 CPU and Vulkan: project CI assets.
  - All downloads require SHA-256 verification before extraction.
- **Tests first:**
  - `detectPlatformVariant_WindowsNvidia_ExpectedCuda124`
  - `detectPlatformVariant_WindowsNoGpu_ExpectedCpu`
  - `detectPlatformVariant_MacArm64_ExpectedMetal`
  - `detectPlatformVariant_LinuxGpu_ExpectedVulkan`
  - `setupTools_CheckMode_ExpectedNoDownloads`
  - `setupTools_MissingArchive_ExpectedVerifiedDownload`
  - `setupTools_ChecksumMismatch_ExpectedExit1AndNoInstall`
  - `setupTools_Ready_ExpectedSelftestThenReady`
  - `setupTools_AiCliDetection_ExpectedExperimentalLabels`
- **Acceptance:** `npm test -- packages/engine/test/setup.test.ts`; nine fake-download/fake-process tests pass.
- **Dependencies:** M04, M09, M13.
- **Execution:** parallel-safe with M19 after shared prerequisites.

### M22 — CLI commands and exit propagation

- **Goal:** Expose all engine stages through Commander without duplicating engine logic.
- **Files:** `cli/src/index.ts`, `program.ts`, `commands.ts`, `cli.test.ts`, CLI package metadata.
- **Public signatures:**
  - `createProgram(deps): Command`
  - `runCli(argv, deps): Promise<ExitCode>`
- **Tests first:**
  - `runCli_NoArguments_ExpectedHelpAndExit2`
  - `runCli_UnknownOption_ExpectedExit2`
  - `runCli_Analyze_ExpectedForwardedOptions`
  - `runCli_PrepareConsentRequired_ExpectedExit4`
  - `runCli_RenderConflict_ExpectedExit3`
  - `runCli_StageFailure_ExpectedUnchangedExitCode`
  - `runCli_EnvironmentFallback_ExpectedPrimaryPrefixPrecedence`
  - `runCli_Version_ExpectedPackageVersion`
- **Acceptance:** `npm test -- packages/cli/test/cli.test.ts && npm run build && node packages/cli/dist/index.js --help`; eight tests pass and help lists nine commands.
- **Dependencies:** M15, M18, M20, M21.
- **Execution:** sequential.

### M23 — Self-test equivalence

- **Goal:** Replace `selftest.py` with offline Node suites and a CLI self-test summary.
- **Files:** `selftest.test.ts`, `real-tools.test.ts`, helpers, `docs/selftest-parity.md`; modify root scripts.
- **Public signature:** `runSelftest(request, deps): Promise<SelftestReport>`
- **Tests first:**
  - `runSelftest_DefaultMode_ExpectedNoNetworkAiOrWhisper`
  - `runSelftest_SyntheticVideo_ExpectedAdaptiveFramesAndResume`
  - `runSelftest_ManifestMove_ExpectedResume`
  - `runSelftest_AllPythonContractRows_ExpectedMappedTest`
  - `runSelftest_Failure_ExpectedNamedFailureAndExit1`
- **Coverage gate:** every check documented in current `docs/selftest.md` maps to one named Node test; ledger contains Python check, TypeScript test, default/real/network mode.
- **Acceptance:** `npm test && npm run selftest`; all unit tests pass; summary ends `SELFTEST PASS`; default run makes zero network/provider calls.
- **Dependencies:** M22.
- **Execution:** sequential audit.

### M24 — CI and whisper.cpp release workflow

- **Goal:** Test supported platforms and publish pinned macOS/Linux whisper binaries with checksums.
- **Files:** `.github/workflows/ci.yml`, `.github/workflows/whisper-binaries.yml`, `scripts/package-whisper.mjs`.
- **CI matrix:** `windows-latest`, `macos-14`, `ubuntu-24.04`; Node 22; `npm ci`, build, typecheck, mocked unit tests, CLI `--version`, tool-selection check.
- **Whisper build matrix:**
  - macOS arm64 with Metal.
  - Linux x64 CPU.
  - Linux x64 Vulkan.
  - Checkout whisper.cpp tag `v1.9.6`.
  - Produce ZIP assets and `SHA256SUMS`.
  - No Windows rebuild; use official CPU/CUDA 12.4 artifacts.
- **TDD exemption:** workflow-only task; validation is schema review plus real GitHub Actions execution, because no production function is introduced.
- **Acceptance:** `npm run ci`; local aggregate gate passes. GitHub `ci` matrix reports three green jobs. `whisper-binaries` dry release reports three ZIP assets plus `SHA256SUMS`.
- **Dependencies:** M21, M23.
- **Execution:** parallel-safe between the two workflow files.

### M25 — Reference-video parity gate

- **Goal:** Compare TypeScript results side by side with retained Python outputs before retirement.
- **Files:** `scripts/parity-report.mjs`; generated report remains under ignored `_temp/parity/`.
- **Public signature:** script reads `VIDEO_DIGEST_REFERENCE_VIDEO` and `VIDEO_DIGEST_PYTHON_BASELINE_DIR`.
- **Automated comparisons:**
  - captions transcript byte-equivalent after newline normalization;
  - frame timestamps and chapters numerically equal under identical settings;
  - OCR rows paired by key-frame timestamp;
  - schema-v2 sheet validation;
  - DOCX package contains required tables, callouts, references, facts and cost text.
- **Manual comparisons:**
  - fixed Whisper excerpt: comparable recognition quality;
  - key-frame/OCR differences: semantically equivalent;
  - DOCX: two-column frame blocks and style fidelity in Word/LibreOffice.
- **TDD exemption:** acceptance/evidence task against private ignored data; it changes no engine behavior.
- **Acceptance command:** `npm run parity`; expected report contains `PASS` for captions, Whisper review, chapters, frame timestamps, OCR, sheet schema and DOCX review. Any failed row blocks M26 and M27.
- **Dependencies:** M23, M24.
- **Execution:** sequential maintainer-run on Windows hardware.

### M26 — README, SKILL and release documentation

- **Goal:** Document the TypeScript CLI and remove Python instructions while Python remains available for one final verification.
- **Files:** `video-digest/SKILL.md`, `README.md`, `README.fr.md`, `README.es.md`, `RELEASE_NOTES.md`, `docs/platform-plan.md`, `docs/selftest.md`, `CLAUDE.md`.
- **Required content:**
  - shared install-root layout;
  - TypeScript command sequence;
  - exit codes and consent;
  - host/model selection;
  - experimental Gemini/OpenClaw/Antigravity status;
  - real-tool and network opt-in tests;
  - Windows tested on hardware;
  - macOS/Linux automated only and not yet tested on real machines;
  - milestone 1 release entry and roadmap movement.
- **TDD exemption:** prose-only task.
- **Acceptance:** `npm run verify:docs`; expected zero Python command examples, EN/FR/ES command parity, all required flags present.
- **Dependencies:** M25.
- **Execution:** sequential.

### M27 — Python retirement

- **Goal:** Remove Python only after all parity and documentation gates pass.
- **Files removed:** `video-digest/scripts/*.py`, `video-digest/scripts/fixtures/*`, tracked Python cache artifacts if present. Preserve rewritten `video-digest/SKILL.md`.
- **Files added/modified:** `scripts/verify-retirement.mjs`, root scripts, `.gitignore`.
- **TDD exemption:** deletion-only final migration task; behavior is already covered by M23 and M25.
- **Acceptance:**
  1. `npm run verify:retirement` reports no tracked `.py`, `.pyc`, `.analysis` or personal-path files and no documentation reference to Python entry points.
  2. `npm ci && npm run ci && npm run selftest` succeeds.
  3. `git status --short` shows only intended milestone changes.
- **Dependencies:** M26; M25 must be fully green.
- **Execution:** mandatory last task.

## 9. Dependency order and parallel groups

```text
M01
├── M02 ── M03 ── M05
├── M04 ──────────┤
├── M06 ── M09 ───┤
├── M07 ── M08 ── M13
└── M10 ── M11 ── M12
                  │
M05 + M08 + M09 + M12 + M13
                  ↓
                 M14
                  ↓
                 M15

M14 ── M17 ─┐
M01 ── M16 ─┼─ M18 ─ M19 ─ M20
M09 + M13 ───────────── M21
M15 + M18 + M20 + M21 ─ M22 ─ M23
M21 + M23 ─ M24
M24 ─ M25 ─ M26 ─ M27
```

Parallel batches:

1. **Batch A:** M01.
2. **Batch B:** M02 and M04 in parallel; M03 after M02.
3. **Batch C:** M05, M06, M07 and M10 in parallel when their prerequisites are green.
4. **Batch D:** M08, M09 and M11 in parallel; M12 after M11; M13 after M08.
5. **Batch E:** M14, then M15.
6. **Batch F:** M16 and M17 in parallel; M18 then M19/M21 in parallel; M20 after M19.
7. **Batch G:** M22 then M23; CI workflow files in M24 may be authored in parallel.
8. **Batch H:** M25, M26 and M27 strictly sequential.

## 10. Real-tool and opt-in test matrix

| Command | Real dependencies | Network | Expected outcome |
|---|---|---:|---|
| `npm test` | none; all adapters mocked | No | All unit/contract tests pass. |
| `npm run selftest` | installed ffmpeg for synthetic media; provider/yt-dlp/Whisper/OCR mocked | No | `SELFTEST PASS`. |
| `npm run selftest:full` | ffmpeg, whisper.cpp CPU, `ggml-small.bin`, OCR model | Model download only during prior setup | Synthetic transcript and OCR smoke pass. |
| `npm run test:real-tools` | ffmpeg, yt-dlp version check, whisper.cpp CPU/CUDA when available, OCR | No media download | Tool versions, synthetic frames, Whisper and OCR pass; unavailable CUDA is a named skip. |
| `npm run test:network` | yt-dlp, ffmpeg | Yes | One URL fetch/extract succeeds; playlist/live guards remain active. |
| `npm run parity` | all real tools and configured AI host | Yes for fetched reference/provider | Seven parity rows pass plus manual DOCX/Whisper sign-off. |

Real AI CLIs are not called by automated CI. Gemini, OpenClaw and Antigravity live-envelope checks require maintainer machines with those tools and remain experimental until recorded.

## 11. Final verification sequence

Run from the repository root:

```powershell
npm ci
npm run build
npm run typecheck
npm run lint
npm test
npm run selftest
npm run selftest:full
npm run test:real-tools
npm run parity
npm run verify:docs
npm run verify:retirement
npm audit --omit=dev
```

Expected:

- Every command exits `0`.
- Unit tests make no network or AI calls.
- Self-test ends `SELFTEST PASS`.
- Full self-test reports valid Whisper and OCR output.
- Parity report contains seven `PASS` rows.
- Documentation contains no Python invocation.
- Retirement check finds no tracked Python engine.
- Production dependency audit reports no known high/critical vulnerability; any such finding blocks release.

## 12. Risks and explicit ambiguities

| Risk or ambiguity | Plan treatment |
|---|---|
| Reference video and Python baseline are private and absent from the repository. | M25 is a mandatory maintainer-run gate using environment-provided paths; no baseline content enters Git. |
| `library/<video name>` collision behavior is unspecified. | Refuse a different-source collision with exit `3`; never merge or overwrite. Surface this policy in release notes. |
| CLI install-root selection precedes the milestone-2 wizard. | Precedence: `--install-root`, `VIDEO_DIGEST_INSTALL_ROOT`, legacy fallback, package installation root. |
| Automatic cleanup in CLI mode could remove data needed for inspection. | Cleanup occurs only after DOCX/library hash verification; default follows the approved design; `--keep-work` disables it. |
| `trash` notes weaker Linux maintenance. | Keep cleanup behind `TrashAdapter`; CI mocks it. A Linux real-machine report is required before removing the documented “not yet tested” label. |
| Gemini, OpenClaw and Antigravity envelopes are unverified locally. | Ship adapters as experimental; malformed envelopes preserve original transcript and record failure without retry escalation. |
| OCR package relies on ONNX platform binaries and downloads models. | Unit tests mock it; full self-test and CI setup smoke detect unsupported platform packages before processing. |
| DOCX template preservation is more complex than fresh generation. | Preserve page geometry, styles, theme and font table through explicit OOXML tests; refuse malformed `.docx`/`.dotx` with exit `3`. |
| macOS/Linux whisper assets do not exist until project CI publishes them. | Pin whisper.cpp `v1.9.6`; M24 publishes CPU/Metal/Vulkan ZIPs and checksums before general CI enables real download smoke. |
| CUDA 12.4 archive size is approximately 735 MB. | Setup announces size, streams the download, verifies before extraction and leaves no partial installation on checksum failure. |
| Full local-video SHA-256 identity adds an initial read of large files. | Cache the digest in the work manifest after the first successful read; correctness and portable resume take priority over a path-based shortcut. |
| Python supported custom templates and protected edited outputs. | M19/M20 retain both contracts; parity cannot pass on generation alone. |
| Cost tables are dated and can become stale. | Preserve Python’s `2026-11-03` price basis for parity; do not silently substitute newer prices during this milestone. |
