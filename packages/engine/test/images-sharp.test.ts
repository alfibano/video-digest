import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { SharpImageCodec } from '../src/images.ts';
import { createTempInstall } from './helpers/temp-install.ts';

test('SharpImageCodec_RawRgbQuality90_ExpectedDecodableJpegDimensions', async () => {
  // Arrange
  const install = await createTempInstall('sharp-jpeg-roundtrip');
  const raw = Uint8Array.from(Array.from({ length: 10 }, (_, y) => Array.from({ length: 16 }, (_, x) => [x * 15, y * 25, 100])).flat(2));
  const codec = new SharpImageCodec();
  try {
    // Act
    const jpeg = await codec.encodeRgbJpeg({ width: 16, height: 10, rgb: raw }, 90);
    const path = join(install.root, 'encoded.jpg');
    const { writeFile } = await import('node:fs/promises');
    await writeFile(path, jpeg);
    const actual = await codec.inspect(path);

    // Assert
    assert.deepEqual(actual, { width: 16, height: 10, format: 'jpeg' });
  } finally {
    await install.dispose();
  }
});

test('SharpImageCodec_PrebuildWithBlockedInstallCheck_ExpectedRuntimeLoad', async () => {
  // Arrange / Act
  const sharp = (await import('sharp')).default;
  const actual = sharp.versions.sharp;

  // Assert
  assert.equal(actual, '0.34.5');
});

test('SharpImageCodec_DecodeResizeComposeAndRasterize_ExpectedJpegAndPng', async () => {
  // Arrange
  const install = await createTempInstall('sharp-image-operations');
  const codec = new SharpImageCodec();
  const rgb = Uint8Array.from(Array.from({ length: 4 }, (_, y) => Array.from({ length: 4 }, (_, x) => [x * 40, y * 40, 120])).flat(2));
  try {
    const jpeg = await codec.encodeRgbJpeg({ width: 4, height: 4, rgb }, 90);
    const source = join(install.root, 'source.jpg');
    const { writeFile } = await import('node:fs/promises');
    await writeFile(source, jpeg);

    // Act
    const decoded = await codec.decodeRgb(source);
    const resized = await codec.resizeJpeg({ input: jpeg, width: 2, height: 2 });
    const composed = await codec.composeJpeg({ width: 4, height: 4, layers: [{ input: jpeg, left: 0, top: 0 }] });
    const png = await codec.rasterizeSvgPng('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="red"/></svg>', 4, 4);
    await writeFile(join(install.root, 'resized.jpg'), resized);
    await writeFile(join(install.root, 'composed.jpg'), composed);
    await writeFile(join(install.root, 'raster.png'), png);
    const [resizedInfo, composedInfo, rasterInfo] = await Promise.all([
      codec.inspect(join(install.root, 'resized.jpg')),
      codec.inspect(join(install.root, 'composed.jpg')),
      codec.inspect(join(install.root, 'raster.png')),
    ]);

    // Assert
    assert.equal(decoded.rgb.length, 4 * 4 * 3);
    assert.deepEqual(resizedInfo, { width: 2, height: 2, format: 'jpeg' });
    assert.deepEqual(composedInfo, { width: 4, height: 4, format: 'jpeg' });
    assert.deepEqual(rasterInfo, { width: 4, height: 4, format: 'png' });
    assert.ok((await readFile(join(install.root, 'raster.png'))).length > 0);
  } finally {
    await install.dispose();
  }
});
