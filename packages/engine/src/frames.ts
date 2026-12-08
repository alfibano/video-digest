import { relative, resolve, sep } from 'node:path';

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
  const startPts = frames[0]!.ptsSeconds;
  const selected = options.mode === 'fixed'
    ? selectFixed(frames, options.intervalSeconds)
    : selectAdaptive(frames, options, startPts);
  return Array.from(selected.values())
    .sort((first, second) => first.ptsSeconds - second.ptsSeconds)
    .map((frame) => toSelectedFrame(frame, workDir));
}

export function selectExactFrameTimes(times: readonly number[], durationSeconds: number): number[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds < 0) throw new RangeError('Video duration must be non-negative');
  return times.filter((seconds) => Number.isFinite(seconds) && seconds >= 0 && seconds < durationSeconds);
}

function selectFixed(frames: readonly FrameSample[], intervalSeconds: number): Map<string, FrameSample> {
  const selected = new Map<string, FrameSample>();
  let nextGrid = 0;
  const startPts = frames[0]!.ptsSeconds;
  for (const frame of frames) {
    const relativePts = frame.ptsSeconds - startPts;
    if (relativePts + 1e-6 < nextGrid) continue;
    nextGrid += Math.max(1, Math.floor((relativePts - nextGrid) / intervalSeconds) + 1) * intervalSeconds;
    rememberFrame(selected, frame);
  }
  return selected;
}

function selectAdaptive(
  frames: readonly FrameSample[],
  options: FrameSelectionOptions,
  startPts: number,
): Map<string, FrameSample> {
  const selected = new Map<string, FrameSample>();
  const ring: FrameSample[] = [];
  let previous: FrameSample | undefined;
  let nextGrid = 0;
  let activeUntil = Number.NEGATIVE_INFINITY;
  for (const frame of frames) {
    validateSample(frame, previous);
    const relativePts = frame.ptsSeconds - startPts;
    const onGrid = relativePts + 1e-6 >= nextGrid;
    if (onGrid) nextGrid += Math.max(1, Math.floor((relativePts - nextGrid) / options.intervalSeconds) + 1) * options.intervalSeconds;
    const changed = previous !== undefined && meanDifference(frame.thumbnail, previous.thumbnail) > options.motionThreshold;
    if (changed) {
      activeUntil = Math.max(activeUntil, frame.ptsSeconds + options.motionMarginSeconds);
      for (const pending of ring) if (pending.ptsSeconds >= frame.ptsSeconds - options.motionMarginSeconds) rememberFrame(selected, pending);
    }
    if (onGrid || frame.ptsSeconds <= activeUntil) rememberFrame(selected, frame);
    ring.push(frame);
    while (ring[0] && ring[0].ptsSeconds < frame.ptsSeconds - options.motionMarginSeconds) ring.shift();
    previous = frame;
  }
  return selected;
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

function rememberFrame(selected: Map<string, FrameSample>, frame: FrameSample): void {
  const filename = frameFilename(frame.ptsSeconds);
  const existing = selected.get(filename);
  if (existing && existing.ptsSeconds !== frame.ptsSeconds) throw new Error(`Frame PTS collision at rounded millisecond: ${filename}`);
  selected.set(filename, frame);
}

function toSelectedFrame(frame: FrameSample, workDir: string): SelectedFrame {
  const filename = frameFilename(frame.ptsSeconds);
  const absoluteWorkDir = resolve(workDir);
  const absoluteArtifact = resolve(absoluteWorkDir, 'frames', filename);
  const artifactPath = relative(absoluteWorkDir, absoluteArtifact).split(sep).join('/');
  if (artifactPath.startsWith('../') || artifactPath === '..') throw new Error('Frame artifact escaped the work directory');
  return { ptsSeconds: frame.ptsSeconds, filename, artifactPath };
}
