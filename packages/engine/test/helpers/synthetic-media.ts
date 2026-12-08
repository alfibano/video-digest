import type { FrameSample } from '../../src/frames.ts';

export function syntheticFrames(
  ptsSeconds: readonly number[],
  grayLevels: readonly number[] = [],
): FrameSample[] {
  return ptsSeconds.map((pts, index) => ({
    ptsSeconds: pts,
    thumbnail: Array<number>(64 * 36).fill(grayLevels[index] ?? 0),
  }));
}
