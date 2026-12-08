import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { resampleGray, rgbToGray, rgbToGrayThumbnail, writeNewBinaryFile } from '../src/images.ts';
import { createTempInstall } from './helpers/temp-install.ts';

test('rgbToGrayThumbnail_PrimaryColors_ExpectedPillowRounding', () => {
  // Arrange / Act
  const actual = rgbToGrayThumbnail(Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255]), 3, 1);

  // Assert
  assert.deepEqual([actual[0], actual[22], actual[43]], [76, 150, 29]);
  assert.equal(actual.length, 64 * 36);
});

test('rgbToGrayThumbnail_PillowRgbToL_RandomSampleTableMatchesFixedPoint', () => {
  // Pillow 12.2.0, sampled from 5,000 random RGB colors (all samples matched):
  // | RGB             | L   |
  // | (106, 70, 8)    | 74  |
  // | (65, 176, 228)  | 149 |
  // | (140, 101, 96)  | 112 |
  // | (247, 98, 120)  | 145 |
  // | (151, 199, 2)   | 162 |
  const samples = [[106, 70, 8], [65, 176, 228], [140, 101, 96], [247, 98, 120], [151, 199, 2]];
  for (const [red, green, blue] of samples) {
    const actual = rgbToGrayThumbnail(Uint8Array.from([red!, green!, blue!]), 1, 1);
    const expected = (red! * 19595 + green! * 38470 + blue! * 7471 + 0x8000) >> 16;
    assert.equal(actual[0], expected);
  }
});

test('rgbToGrayThumbnail_NonIntegerScale_ExpectedPythonGoldenBytes', async () => {
  // Arrange
  const raw = Uint8Array.from(Array.from({ length: 37 }, (_, y) => Array.from({ length: 65 }, (_, x) => [
    (17 * x + 13 * y) % 256, (7 * x + 29 * y) % 256, (31 * x + 3 * y) % 256,
  ])).flat(2));
  const expected = await readFile(new URL('./fixtures/thumbnail-box-python.bin', import.meta.url));

  // Act
  const actual = rgbToGrayThumbnail(raw, 65, 37);

  // Assert
  assert.deepEqual(actual, Uint8Array.from(expected));
});

test('rgbToGrayThumbnail_RealFrameScale_ExpectedPythonGoldenBytes', async () => {
  // Arrange
  const raw = Uint8Array.from(Array.from({ length: 540 }, (_, y) => Array.from({ length: 960 }, (_, x) => [
    (17 * x + 13 * y) % 256, (7 * x + 29 * y) % 256, (31 * x + 3 * y) % 256,
  ])).flat(2));
  const expected = await readFile(new URL('./fixtures/thumbnail-box-960x540-python.bin', import.meta.url));

  // Act
  const actual = rgbToGrayThumbnail(raw, 960, 540);

  // Assert
  assert.deepEqual(actual, Uint8Array.from(expected));
});

test('resampleGray_DefaultBicubic_ExpectedPythonGoldenBytes', async () => {
  // Arrange
  const raw = patternedRgb(960, 540);
  const expected = await readFile(new URL('./fixtures/thumbnail-bicubic-960x540-python.bin', import.meta.url));

  // Act
  const actual = resampleGray(rgbToGray(raw, 960, 540), { width: 960, height: 540 }, { width: 64, height: 36 }, 'bicubic');

  // Assert
  assert.deepEqual(actual, Uint8Array.from(expected));
});

test('resampleGray_DefaultBicubicNonIntegerScale_ExpectedPythonGoldenBytes', async () => {
  // Arrange
  const raw = patternedRgb(65, 37);
  const expected = await readFile(new URL('./fixtures/thumbnail-bicubic-65x37-python.bin', import.meta.url));

  // Act
  const actual = resampleGray(rgbToGray(raw, 65, 37), { width: 65, height: 37 }, { width: 64, height: 36 }, 'bicubic');

  // Assert
  assert.deepEqual(actual, Uint8Array.from(expected));
});

test('rgbToGrayThumbnail_InvalidLength_ExpectedExit2', () => {
  // Arrange / Act / Assert
  assert.throws(() => rgbToGrayThumbnail(new Uint8Array(8), 2, 2), { name: 'RangeError' });
  assert.throws(() => rgbToGrayThumbnail(new Uint8Array(0), 0, 2), { name: 'RangeError' });
});

test('writeNewBinaryFile_ExistingTarget_ExpectedExit3AndPreservedBytes', async () => {
  // Arrange
  const install = await createTempInstall('image-exclusive-write');
  const target = join(install.root, 'existing.bin');
  const original = Uint8Array.from([7, 8, 9]);
  try {
    await writeFile(target, original);

    // Act / Assert
    await assert.rejects(writeNewBinaryFile(target, Uint8Array.from([1, 2])), {
      name: 'FileExistsError', exitCode: 3,
    });
    assert.deepEqual(await readFile(target), Buffer.from(original));
  } finally {
    await install.dispose();
  }
});

function patternedRgb(width: number, height: number): Uint8Array {
  return Uint8Array.from(Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => [
    (17 * x + 13 * y) % 256, (7 * x + 29 * y) % 256, (31 * x + 3 * y) % 256,
  ])).flat(2));
}
