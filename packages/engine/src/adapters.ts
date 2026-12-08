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
export type MediaProbe = { durationSeconds: number; hasAudio: boolean };
export type AudioRequest = { source: string; target: string; signal?: AbortSignal; timeoutMs?: number };
export type FrameStreamRequest = {
  source: string; intervalSeconds: number; adaptive: boolean; signal?: AbortSignal; timeoutMs?: number;
};
export type RawFrame = { ptsSeconds: number; width: number; height: number; rgb: Uint8Array };
export type DecodedRgbImage = { width: number; height: number; rgb: Uint8Array };
export type ImageInfo = { width: number; height: number; format: string };
export type ResizeJpegRequest = {
  input: Uint8Array;
  width: number;
  height: number;
  quality?: number;
};
export type CompositeJpegLayer = { input: Uint8Array; left: number; top: number };
export type CompositeJpegRequest = {
  width: number;
  height: number;
  layers: readonly CompositeJpegLayer[];
  quality?: number;
};
export type ExactFrameRequest = { source: string; timeSeconds: number; target: string; signal?: AbortSignal; timeoutMs?: number };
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
