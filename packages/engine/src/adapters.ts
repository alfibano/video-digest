export type ProgressEvent = {
  message: string;
  percent?: number;
  final?: boolean;
};

export type ProgressSink = (event: ProgressEvent) => void;
export type ProcessSpec = {
  command: string;
  args: readonly string[];
  cwd?: string;
  env?: Readonly<Record<string, string>>;
  timeoutMs?: number;
  signal?: AbortSignal;
};
export type ProcessFailure = 'timeout' | 'aborted' | 'spawn';
export type ProcessResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  failure?: ProcessFailure;
};
export type YtDlpInfo = Readonly<Record<string, unknown>>;
export type FetchRequest = Readonly<Record<string, unknown>>;
export type FetchArtifacts = Readonly<Record<string, unknown>>;
export type SubtitleFetchRequest = Readonly<Record<string, unknown>>;
export type SubtitleFetchResult = Readonly<Record<string, unknown>>;
export type CommentFetchRequest = Readonly<Record<string, unknown>>;
export type SanitizedComment = Readonly<Record<string, unknown>>;
export type MediaProbe = Readonly<Record<string, unknown>>;
export type AudioRequest = Readonly<Record<string, unknown>>;
export type FrameStreamRequest = Readonly<Record<string, unknown>>;
export type RawFrame = Readonly<Record<string, unknown>>;
export type ExactFrameRequest = Readonly<Record<string, unknown>>;
export type WhisperRequest = Readonly<Record<string, unknown>>;
export type Transcript = Readonly<Record<string, unknown>>;
export type OcrLine = Readonly<Record<string, unknown>>;
export type CorrectionPrompt = Readonly<Record<string, unknown>>;
export type ProviderResult = Readonly<Record<string, unknown>>;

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
