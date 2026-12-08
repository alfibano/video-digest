import { constants, copyFile, mkdir, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { relative, resolve, sep, join } from 'node:path';
import type { FfmpegAdapter, ImageCodec, RawFrame } from './adapters.ts';
import { rgbToGrayThumbnail } from './images.ts';
import { writeFrameJpeg } from './frame-io.ts';
import { writeJsonText } from './text.ts';

export type FrameSample = {
  ptsSeconds: number;
  thumbnail: readonly number[];
};

export type FrameSelectionOptions = {
  intervalSeconds: number;
  mode: 'adaptive' | 'fixed';
  motionThreshold: number;
  motionMarginSeconds: number;
};

export type SelectedFrame = {
  ptsSeconds: number;
  filename: string;
  artifactPath: string;
};

export type MaterializeFramesRequest = {
  frames: AsyncIterable<RawFrame>;
  workDir: string;
  selection: FrameSelectionOptions;
};

export type MaterializeFramesDependencies = { imageCodec: ImageCodec };
export type FrameMaterializationResult = { frames: SelectedFrame[]; count: number };

export type ExtractExactFramesRequest = { source: string; workDir: string; times: readonly number[]; durationSeconds: number };
export type ExactFrameResult = { paths: string[]; skippedTimes: number[] };
export type ExactFrameDependencies = { ffmpeg: Pick<FfmpegAdapter, 'extractExactFrame'> };

export class FrameMaterializationError extends Error {
  readonly exitCode: 2 | 3;

  constructor(message: string, exitCode: 2 | 3) {
    super(message);
    this.exitCode = exitCode;
    this.name = 'FrameMaterializationError';
  }
}

export function frameFilename(ptsSeconds: number): string {
  if (!Number.isFinite(ptsSeconds) || ptsSeconds < 0 || ptsSeconds > 999_999.999) {
    throw new RangeError(`Frame PTS is outside the supported range: ${ptsSeconds}`);
  }
  const milliseconds = Math.round(ptsSeconds * 1000);
  const wholeSeconds = Math.floor(milliseconds / 1000);
  const millis = milliseconds % 1000;
  return `t${String(wholeSeconds).padStart(6, '0')}.${String(millis).padStart(3, '0')}.jpg`;
}

export function selectFrames(
  frames: readonly FrameSample[],
  options: FrameSelectionOptions,
  workDir = '.',
): SelectedFrame[] {
  validateOptions(options);
  if (frames.length === 0) return [];
  const selector = new IncrementalFrameSelector(options);
  for (const frame of frames) selector.add(frame);
  return Array.from(selector.selected.values())
    .sort((first, second) => first.ptsSeconds - second.ptsSeconds)
    .map((frame) => toSelectedFrame(frame, workDir));
}

export function selectExactFrameTimes(times: readonly number[], durationSeconds: number): number[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds < 0) throw new RangeError('Video duration must be non-negative');
  return times.filter((seconds) => Number.isFinite(seconds) && seconds >= 0 && seconds < durationSeconds);
}

export function exactFrameFilename(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Exact frame time must be finite and non-negative');
  const milliseconds = Math.round(seconds * 1000);
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor(milliseconds % 3_600_000 / 60_000);
  const wholeSeconds = Math.floor(milliseconds % 60_000 / 1000);
  const fraction = milliseconds % 1000;
  return `at_${String(hours).padStart(2, '0')}h${String(minutes).padStart(2, '0')}m${String(wholeSeconds).padStart(2, '0')}s${String(fraction).padStart(3, '0')}.jpg`;
}

export async function extractExactFrames(request: ExtractExactFramesRequest, deps: ExactFrameDependencies): Promise<ExactFrameResult> {
  validateExactRequest(request);
  const workDir = resolve(request.workDir);
  const atDir = join(workDir, 'at');
  await mkdir(atDir, { recursive: true });
  const unique = uniqueExactTargets(request.times, request.durationSeconds);
  const paths: string[] = [];
  for (const { seconds, filename } of unique.targets) {
    await materializeExactFrame({ request, deps, atDir, seconds, filename });
    paths.push(`at/${filename}`);
  }
  return { paths: paths.sort(), skippedTimes: unique.skipped };
}

function validateExactRequest(request: ExtractExactFramesRequest): void {
  if (!Number.isFinite(request.durationSeconds) || request.durationSeconds < 0) throw new RangeError('Video duration must be finite and non-negative');
  for (const seconds of request.times) if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Exact frame times must be finite and non-negative');
}

function uniqueExactTargets(times: readonly number[], durationSeconds: number): { targets: { seconds: number; filename: string }[]; skipped: number[] } {
  const targets = new Map<number, { seconds: number; filename: string }>();
  const skipped: number[] = [];
  for (const seconds of times) {
    if (seconds >= durationSeconds) { skipped.push(seconds); continue; }
    const milliseconds = Math.round(seconds * 1000);
    if (!targets.has(milliseconds)) targets.set(milliseconds, { seconds, filename: exactFrameFilename(seconds) });
  }
  return { targets: [...targets.values()].sort((first, second) => first.filename.localeCompare(second.filename)), skipped };
}

async function materializeExactFrame(options: { request: ExtractExactFramesRequest; deps: ExactFrameDependencies; atDir: string; seconds: number; filename: string }): Promise<void> {
  const destination = join(options.atDir, options.filename);
  const temporary = join(options.atDir, `.${randomUUID()}.tmp.jpg`);
  try {
    await options.deps.ffmpeg.extractExactFrame({ source: options.request.source, timeSeconds: options.seconds, target: temporary });
    // Exclusive copy (not a hard link) also works on FAT/exFAT drives, which have no hard links.
    await copyFile(temporary, destination, constants.COPYFILE_EXCL);
  } catch (error) {
    if (isAlreadyExists(error)) throw new FrameMaterializationError(`Refusing to overwrite an existing exact frame: ${options.filename}`, 3);
    throw error;
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

function isAlreadyExists(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST';
}

class IncrementalFrameSelector {
  readonly selected = new Map<string, FrameSample>();
  private readonly ring: FrameSample[] = [];
  private previous: FrameSample | undefined;
  private startPts: number | undefined;
  private nextGrid = 0;
  private activeUntil = Number.NEGATIVE_INFINITY;

  private readonly options: FrameSelectionOptions;

  constructor(options: FrameSelectionOptions) { this.options = options; validateOptions(options); }

  add(frame: FrameSample): FrameSample[] {
    validateSample(frame, this.previous);
    this.startPts ??= frame.ptsSeconds;
    const newSelections: FrameSample[] = [];
    const relativePts = frame.ptsSeconds - this.startPts;
    const onGrid = relativePts + 1e-6 >= this.nextGrid;
    if (onGrid) this.nextGrid += Math.max(1, Math.floor((relativePts - this.nextGrid) / this.options.intervalSeconds) + 1) * this.options.intervalSeconds;
    if (this.options.mode === 'fixed') {
      if (onGrid) this.remember(frame, newSelections);
    } else this.addAdaptive(frame, onGrid, newSelections);
    this.previous = frame;
    return newSelections;
  }

  private addAdaptive(frame: FrameSample, onGrid: boolean, newSelections: FrameSample[]): void {
    const changed = this.previous !== undefined && meanDifference(frame.thumbnail, this.previous.thumbnail) > this.options.motionThreshold;
    if (changed) {
      this.activeUntil = Math.max(this.activeUntil, frame.ptsSeconds + this.options.motionMarginSeconds);
      for (const pending of this.ring) {
        if (pending.ptsSeconds >= frame.ptsSeconds - this.options.motionMarginSeconds) this.remember(pending, newSelections);
      }
    }
    if (onGrid || frame.ptsSeconds <= this.activeUntil) this.remember(frame, newSelections);
    this.ring.push(frame);
    while (this.ring[0] && this.ring[0].ptsSeconds < frame.ptsSeconds - this.options.motionMarginSeconds) this.ring.shift();
  }

  private remember(frame: FrameSample, added: FrameSample[]): void {
    const name = frameFilename(frame.ptsSeconds);
    const existing = this.selected.get(name);
    if (existing && existing.ptsSeconds !== frame.ptsSeconds) throw new FrameMaterializationError(`Frame PTS collision at rounded millisecond: ${name}`, 3);
    if (!existing) {
      this.selected.set(name, { ptsSeconds: frame.ptsSeconds, thumbnail: [] });
      added.push(frame);
    }
  }
}

function meanDifference(first: readonly number[], second: readonly number[]): number {
  if (first.length !== second.length || first.length === 0) throw new TypeError('Frame thumbnails must have equal non-zero lengths');
  let total = 0;
  for (let index = 0; index < first.length; index += 1) total += Math.abs(first[index]! - second[index]!);
  return total / first.length;
}

function validateSample(frame: FrameSample, previous: FrameSample | undefined): void {
  if (!Number.isFinite(frame.ptsSeconds) || frame.ptsSeconds < 0) throw new RangeError('Frame PTS must be non-negative');
  if (previous && frame.ptsSeconds < previous.ptsSeconds) throw new RangeError('Frame PTS values must be ordered');
}

function validateOptions(options: FrameSelectionOptions): void {
  if (!Number.isFinite(options.intervalSeconds) || options.intervalSeconds <= 0) throw new RangeError('Frame interval must be positive');
  if (!Number.isFinite(options.motionThreshold) || options.motionThreshold < 0 || options.motionThreshold > 255) throw new RangeError('Motion threshold must be between 0 and 255');
  if (!Number.isFinite(options.motionMarginSeconds) || options.motionMarginSeconds < 0 || options.motionMarginSeconds > 30) throw new RangeError('Motion margin must be between 0 and 30');
}

function toSelectedFrame(frame: FrameSample, workDir: string): SelectedFrame {
  const filename = frameFilename(frame.ptsSeconds);
  const absoluteWorkDir = resolve(workDir);
  const absoluteArtifact = resolve(absoluteWorkDir, 'frames', filename);
  const artifactPath = relative(absoluteWorkDir, absoluteArtifact).split(sep).join('/');
  if (artifactPath.startsWith('../') || artifactPath === '..') throw new Error('Frame artifact escaped the work directory');
  return { ptsSeconds: frame.ptsSeconds, filename, artifactPath };
}

export async function materializeFrames(
  request: MaterializeFramesRequest,
  deps: MaterializeFramesDependencies,
): Promise<FrameMaterializationResult> {
  validateOptions(request.selection);
  const frameDir = join(request.workDir, 'frames');
  await mkdir(frameDir, { recursive: true });
  const selector = new IncrementalFrameSelector(request.selection);
  await consumeRawFrames(request, deps.imageCodec, frameDir, selector);
  const frames = Array.from(selector.selected.values()).sort((first, second) => first.ptsSeconds - second.ptsSeconds)
    .map((frame) => toSelectedFrame(frame, request.workDir));
  const stamps = Object.fromEntries(frames.map((frame) => [frame.filename, frame.ptsSeconds]));
  await writeJsonText(join(request.workDir, 'frames.json'), stamps);
  return { frames, count: frames.length };
}

async function consumeRawFrames(
  request: MaterializeFramesRequest,
  codec: ImageCodec,
  frameDir: string,
  selector: IncrementalFrameSelector,
): Promise<void> {
  const selectedRaw = new Map<string, RawFrame>();
  let previousPts: number | undefined;
  for await (const raw of request.frames) {
    const frame = normalizeRawFrame(raw, previousPts);
    previousPts = frame.ptsSeconds;
    const sample = request.selection.mode === 'adaptive'
      ? { ptsSeconds: frame.ptsSeconds, thumbnail: Array.from(rgbToGrayThumbnail(frame.rgb, frame.width, frame.height)) }
      : { ptsSeconds: frame.ptsSeconds, thumbnail: [] };
    for (const selected of selector.add(sample)) {
      const filename = frameFilename(selected.ptsSeconds);
      const selectedFrame = selected.ptsSeconds === frame.ptsSeconds ? frame : selectedRaw.get(filename);
      if (!selectedFrame) throw new Error(`Selected frame data is unavailable: ${filename}`);
      await writeSelectedFrame({ folder: frameDir, filename, frame: selectedFrame, codec });
      selectedRaw.set(filename, selectedFrame);
    }
    selectedRaw.set(frameFilename(frame.ptsSeconds), frame);
    pruneRawOutsideMargin({ raws: selectedRaw, latestPts: frame.ptsSeconds, options: request.selection });
  }
}

type WriteSelectedFrameOptions = { folder: string; filename: string; frame: NormalizedRawFrame; codec: ImageCodec };

async function writeSelectedFrame(options: WriteSelectedFrameOptions): Promise<void> {
  const { folder, filename, frame, codec } = options;
  const image = { width: frame.width, height: frame.height, rgb: frame.rgb };
  await writeFrameJpeg(join(folder, filename), image, codec);
}

type NormalizedRawFrame = { ptsSeconds: number; width: number; height: number; rgb: Uint8Array };

function normalizeRawFrame(raw: RawFrame, previousPts: number | undefined): NormalizedRawFrame {
  const ptsSeconds = raw.ptsSeconds;
  const width = raw.width;
  const height = raw.height;
  const rgb = raw.rgb;
  if (typeof ptsSeconds !== 'number' || !Number.isFinite(ptsSeconds) || ptsSeconds < 0 || (previousPts !== undefined && ptsSeconds < previousPts)) {
    throw new FrameMaterializationError('Raw frame PTS values must be finite, non-negative, and ordered', 2);
  }
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || width * height > Number.MAX_SAFE_INTEGER / 3 || !(rgb instanceof Uint8Array) || rgb.length !== width * height * 3) {
    throw new FrameMaterializationError('ffmpeg returned an incomplete raw frame', 2);
  }
  return { ptsSeconds, width, height, rgb };
}

type PruneRawFramesOptions = { raws: Map<string, RawFrame>; latestPts: number; options: FrameSelectionOptions };

// Like Python's look-back ring: only frames inside the motion margin are kept. Selected frames are
// already written to disk, so keeping their raw RGB (about 1.5 MB each at 960x540) would grow without bound.
function pruneRawOutsideMargin({ raws, latestPts, options }: PruneRawFramesOptions): void {
  const cutoff = latestPts - (options.mode === 'adaptive' ? options.motionMarginSeconds : 0);
  for (const [filename, frame] of raws) {
    const rawPts = frame.ptsSeconds;
    if (typeof rawPts === 'number' && rawPts < cutoff) raws.delete(filename);
  }
}
