import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { frameFilename, selectFrames, selectExactFrameTimes } from '../src/frames.ts';
import { createTempInstall } from './helpers/temp-install.ts';
import { syntheticFrames } from './helpers/synthetic-media.ts';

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
