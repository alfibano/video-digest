import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { writeFrameJpeg } from '../src/frame-io.ts';
import type { DecodedRgbImage, ImageCodec } from '../src/adapters.ts';
import { createTempInstall } from './helpers/temp-install.ts';

const codec: ImageCodec = {
  decodeRgb: async () => ({ width: 1, height: 1, rgb: new Uint8Array(3) }),
  encodeRgbJpeg: async (_image: DecodedRgbImage, quality: number) => Uint8Array.from([quality, 1, 2]),
  inspect: async () => ({ width: 1, height: 1, format: 'jpeg' }),
  resizeJpeg: async () => new Uint8Array(),
  composeJpeg: async () => new Uint8Array(),
  rasterizeSvgPng: async () => new Uint8Array(),
};

test('writeFrameJpeg_RawRgb_ExpectedQuality90ExclusiveFile', async () => {
  const install = await createTempInstall('frame-io-write');
  try {
    const path = join(install.root, 'frame.jpg');
    await writeFrameJpeg(path, { width: 1, height: 1, rgb: new Uint8Array(3) }, codec);
    assert.deepEqual(await readFile(path), Buffer.from([90, 1, 2]));
  } finally { await install.dispose(); }
});
