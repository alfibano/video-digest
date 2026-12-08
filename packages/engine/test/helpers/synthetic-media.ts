import type { FrameSample } from '../../src/frames.ts';
import type { RawFrame } from '../../src/adapters.ts';

export function syntheticFrames(
  ptsSeconds: readonly number[],
  grayLevels: readonly number[] = [],
): FrameSample[] {
  return ptsSeconds.map((pts, index) => ({
    ptsSeconds: pts,
    thumbnail: Array<number>(64 * 36).fill(grayLevels[index] ?? 0),
  }));
}

export function syntheticRawFrame(ptsSeconds: number, value: number, width = 64, height = 36): RawFrame {
  return { ptsSeconds, width, height, rgb: new Uint8Array(width * height * 3).fill(value) };
}

export async function* syntheticRawFrames(frames: readonly RawFrame[]): AsyncGenerator<RawFrame> {
  yield* frames;
}
