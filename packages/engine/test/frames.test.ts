import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { exactFrameFilename, extractExactFrames, frameFilename, materializeFrames, selectFrames, selectExactFrameTimes } from '../src/frames.ts';
import type { DecodedRgbImage, FfmpegAdapter, ImageCodec, RawFrame } from '../src/adapters.ts';
import { createTempInstall } from './helpers/temp-install.ts';
import { syntheticFrames, syntheticRawFrame, syntheticRawFrames } from './helpers/synthetic-media.ts';

const fakeCodec: ImageCodec = {
  decodeRgb: async () => ({ width: 1, height: 1, rgb: new Uint8Array(3) }),
  encodeRgbJpeg: async (image: DecodedRgbImage, quality: number) => Uint8Array.from([quality, image.rgb[0] ?? 0]),
  inspect: async () => ({ width: 1, height: 1, format: 'jpeg' }),
  resizeJpeg: async () => new Uint8Array(),
  composeJpeg: async () => new Uint8Array(),
  rasterizeSvgPng: async () => new Uint8Array(),
};

test('frameFilename_MillisecondPts_ExpectedSortableName', () => {
  // Arrange / Act
  const actual = frameFilename(12.3456);

  // Assert
  assert.equal(actual, 't000012.346.jpg');
});

test('selectFrames_BaseGrid_ExpectedFirstFrameAndIntervals', () => {
  // Arrange
  const frames = syntheticFrames([10, 11, 12, 13, 14]);

  // Act
  const actual = selectFrames(frames, { intervalSeconds: 2, mode: 'adaptive', motionThreshold: 6, motionMarginSeconds: 0 });

  // Assert
  assert.deepEqual(actual.map((frame) => frame.ptsSeconds), [10, 12, 14]);
});

test('selectFrames_SceneMargins_ExpectedContextAroundChange', () => {
  // Arrange
  const frames = syntheticFrames([0, 1, 2, 3, 4, 5, 6], [0, 0, 0, 10, 10, 10, 10]);

  // Act
  const actual = selectFrames(frames, { intervalSeconds: 5, mode: 'adaptive', motionThreshold: 6, motionMarginSeconds: 1 });

  // Assert
  assert.deepEqual(actual.map((frame) => frame.ptsSeconds), [0, 2, 3, 4, 5]);
});

test('selectFrames_FixedInterval_ExpectedRegularFrames', () => {
  // Arrange
  const frames = syntheticFrames([0, 1, 2, 3, 4, 5]);

  // Act
  const actual = selectFrames(frames, { intervalSeconds: 2, mode: 'fixed', motionThreshold: 6, motionMarginSeconds: 0 });

  // Assert
  assert.deepEqual(actual.map((frame) => frame.ptsSeconds), [0, 2, 4]);
});

test('selectFrames_OffsetContainerPts_ExpectedGridRelativeToFirstPts', () => {
  // Arrange
  const frames = syntheticFrames([90, 91, 92, 93, 94]);

  // Act
  const actual = selectFrames(frames, { intervalSeconds: 2, mode: 'adaptive', motionThreshold: 6, motionMarginSeconds: 0 });

  // Assert
  assert.deepEqual(actual.map((frame) => frame.ptsSeconds), [90, 92, 94]);
});

test('selectExactFrameTimes_OutOfBounds_ExpectedSkipped', () => {
  // Arrange / Act
  const actual = selectExactFrameTimes([-1, 0, 2.5, 10], 10);

  // Assert
  assert.deepEqual(actual, [0, 2.5]);
});

test('exactFrameFilename_MillisecondTime_ExpectedAtName', () => {
  assert.equal(exactFrameFilename(12.345), 'at_00h00m12s345.jpg');
});

test('exactFrameFilename_RoundingCarry_ExpectedNormalizedName', () => {
  assert.equal(exactFrameFilename(1.9996), 'at_00h00m02s000.jpg');
});

test('extractExactFrames_OutOfBounds_ExpectedSkipped', async () => {
  const install = await createTempInstall('exact-out-of-bounds');
  const calls: number[] = [];
  const ffmpeg = exactFrameAdapter(calls);
  try {
    const result = await extractExactFrames({ source: 'source.mp4', workDir: join(install.root, 'work'), times: [10], durationSeconds: 10 }, { ffmpeg });
    assert.deepEqual(result, { paths: [], skippedTimes: [10] });
    assert.deepEqual(calls, []);
  } finally { await install.dispose(); }
});

test('extractExactFrames_DuplicateRoundedTime_ExpectedSingleArtifact', async () => {
  const install = await createTempInstall('exact-deduplicate');
  const calls: number[] = [];
  try {
    const result = await extractExactFrames({ source: 'source.mp4', workDir: join(install.root, 'work'), times: [1.0001, 1.0004], durationSeconds: 2 }, { ffmpeg: exactFrameAdapter(calls) });
    assert.deepEqual(result.paths, ['at/at_00h00m01s000.jpg']);
    assert.deepEqual(calls, [1.0001]);
  } finally { await install.dispose(); }
});

test('extractExactFrames_ExistingTarget_ExpectedExit3AndPreservedBytes', async () => {
  const install = await createTempInstall('exact-existing-target');
  const workDir = join(install.root, 'work');
  const target = join(workDir, 'at', 'at_00h00m01s000.jpg');
  await mkdir(join(workDir, 'at'), { recursive: true });
  await writeFile(target, Uint8Array.from([7, 8, 9]));
  try {
    await assert.rejects(extractExactFrames({ source: 'source.mp4', workDir, times: [1], durationSeconds: 2 }, { ffmpeg: exactFrameAdapter([]) }), { exitCode: 3 });
    assert.deepEqual(await readFile(target), Buffer.from([7, 8, 9]));
  } finally { await install.dispose(); }
});

function exactFrameAdapter(calls: number[]): FfmpegAdapter {
  return {
    probe: async () => ({ durationSeconds: 0, hasAudio: false }), extractAudio: async () => {},
    streamRawFrames: async function* () {},
    extractExactFrame: async ({ timeSeconds, target }) => { calls.push(timeSeconds); await writeFile(target, Uint8Array.from([1, 2, 3])); },
  };
}

test('selectFrames_SelectedArtifacts_ExpectedWorkRelativePaths', async () => {
  // Arrange
  const install = await createTempInstall('frame-relative-paths');
  try {
    const workDir = join(install.root, '_temp', 'work-id');
    const frames = syntheticFrames([1.25]);

    // Act
    const actual = selectFrames(frames, { intervalSeconds: 5, mode: 'adaptive', motionThreshold: 6, motionMarginSeconds: 0 }, workDir);

    // Assert
    assert.equal(actual[0]?.artifactPath, 'frames/t000001.250.jpg');
    assert.ok(!actual[0]?.artifactPath.includes(workDir));
  } finally {
    await install.dispose();
  }
});

test('materializeFrames_RawRgbStream_ExpectedQuality90JpegFiles', async () => {
  const install = await createTempInstall('frame-materialize-quality');
  try {
    const workDir = join(install.root, 'work');
    const actual = await materializeFrames({
      frames: syntheticRawFrames([syntheticRawFrame(0, 31)]), workDir,
      selection: { intervalSeconds: 1, mode: 'fixed', motionThreshold: 6, motionMarginSeconds: 0 },
    }, { imageCodec: fakeCodec });
    const bytes = await readFile(join(workDir, 'frames', 't000000.000.jpg'));
    assert.equal(bytes[0], 90);
    assert.deepEqual(actual.frames.map((frame) => frame.artifactPath), ['frames/t000000.000.jpg']);
  } finally { await install.dispose(); }
});

test('materializeFrames_AdaptiveMotion_ExpectedGeneratedThumbnailDecisions', async () => {
  const install = await createTempInstall('frame-materialize-adaptive');
  try {
    const actual = await materializeFrames({
      frames: syntheticRawFrames([0, 1, 2, 3, 4, 5].map((pts, index) => syntheticRawFrame(pts, index < 3 ? 0 : 100))),
      workDir: join(install.root, 'work'),
      selection: { intervalSeconds: 5, mode: 'adaptive', motionThreshold: 6, motionMarginSeconds: 1 },
    }, { imageCodec: fakeCodec });
    assert.deepEqual(actual.frames.map((frame) => frame.ptsSeconds), [0, 2, 3, 4, 5]);
  } finally { await install.dispose(); }
});

test('materializeFrames_FixedMode_ExpectedNoThumbnailDependency', async () => {
  const install = await createTempInstall('frame-materialize-fixed');
  try {
    const actual = await materializeFrames({
      frames: syntheticRawFrames([0, 1, 2, 3, 4].map((pts) => syntheticRawFrame(pts, pts))),
      workDir: join(install.root, 'work'),
      selection: { intervalSeconds: 2, mode: 'fixed', motionThreshold: 6, motionMarginSeconds: 0 },
    }, { imageCodec: fakeCodec });
    assert.deepEqual(actual.frames.map((frame) => frame.ptsSeconds), [0, 2, 4]);
  } finally { await install.dispose(); }
});

test('materializeFrames_IncompleteRgb_ExpectedExit2', async () => {
  const install = await createTempInstall('frame-materialize-incomplete');
  try {
    const broken: RawFrame = { ptsSeconds: 0, width: 2, height: 2, rgb: new Uint8Array(11) };
    await assert.rejects(materializeFrames({ frames: syntheticRawFrames([broken]), workDir: join(install.root, 'work'),
      selection: { intervalSeconds: 1, mode: 'fixed', motionThreshold: 6, motionMarginSeconds: 0 } },
    { imageCodec: fakeCodec }), { exitCode: 2 });
  } finally { await install.dispose(); }
});

test('materializeFrames_ExistingJpeg_ExpectedExit3WithoutOverwrite', async () => {
  const install = await createTempInstall('frame-materialize-existing');
  const workDir = join(install.root, 'work');
  const frameDir = join(workDir, 'frames');
  await mkdir(frameDir, { recursive: true });
  const target = join(frameDir, 't000000.000.jpg');
  await writeFile(target, Uint8Array.from([7, 8, 9]));
  try {
    await assert.rejects(materializeFrames({ frames: syntheticRawFrames([syntheticRawFrame(0, 1)]), workDir,
      selection: { intervalSeconds: 1, mode: 'fixed', motionThreshold: 6, motionMarginSeconds: 0 } },
    { imageCodec: fakeCodec }), { exitCode: 3 });
    assert.deepEqual(await readFile(target), Buffer.from([7, 8, 9]));
  } finally { await install.dispose(); }
});

test('materializeFrames_NameCollision_ExpectedExit3', async () => {
  const install = await createTempInstall('frame-materialize-collision');
  try {
    const workDir = join(install.root, 'work');
    await assert.rejects(materializeFrames({ frames: syntheticRawFrames([syntheticRawFrame(1.0001, 1), syntheticRawFrame(1.0002, 2)]),
      workDir,
      selection: { intervalSeconds: 0.00001, mode: 'fixed', motionThreshold: 6, motionMarginSeconds: 0 } },
    { imageCodec: fakeCodec }), { exitCode: 3 });
    assert.deepEqual(await readFile(join(workDir, 'frames', 't000001.000.jpg')), Buffer.from([90, 1]));
  } finally { await install.dispose(); }
});

test('materializeFrames_Completed_ExpectedOrderedFramesJson', async () => {
  const install = await createTempInstall('frame-materialize-json');
  try {
    const workDir = join(install.root, 'work');
    await materializeFrames({ frames: syntheticRawFrames([0, 1, 2].map((pts) => syntheticRawFrame(pts, pts))), workDir,
      selection: { intervalSeconds: 1, mode: 'fixed', motionThreshold: 6, motionMarginSeconds: 0 } },
    { imageCodec: fakeCodec });
    assert.deepEqual(JSON.parse(await readFile(join(workDir, 'frames.json'), 'utf8')),
      { 't000000.000.jpg': 0, 't000001.000.jpg': 1, 't000002.000.jpg': 2 });
  } finally { await install.dispose(); }
});
