import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import type { CompositeJpegRequest, DecodedRgbImage, ImageCodec, ImageInfo, ResizeJpegRequest } from '../src/adapters.ts';
import { buildContactSheets, selectKeyFrames } from '../src/keyframes.ts';
import { createTempInstall } from './helpers/temp-install.ts';

test('selectKeyFrames_DuplicateJpegs_ExpectedPreviousKeptComparison', async () => {
  const install = await createTempInstall('keyframe-previous-kept');
  const codec = new MemoryCodec({ a: gray(20), b: gray(24), c: gray(28) });
  try {
    const actual = await selectKeyFrames(['a.jpg', 'b.jpg', 'c.jpg'], 6, codec);
    assert.deepEqual(actual, ['a.jpg', 'c.jpg']);
  } finally { await install.dispose(); }
});

test('selectKeyFrames_DefaultBicubicThumbnail_ExpectedPythonParity', async () => {
  const install = await createTempInstall('keyframe-thumbnail-python');
  const impulse = new Uint8Array(65 * 37 * 3);
  impulse[(18 * 65 + 32) * 3] = 255;
  impulse[(18 * 65 + 32) * 3 + 1] = 255;
  impulse[(18 * 65 + 32) * 3 + 2] = 255;
  const codec = new MemoryCodec({ base: gray(0), impulse: { width: 65, height: 37, rgb: impulse } });
  try {
    // Pillow's default bicubic resize yields mean 0.13368 here; BOX yields only 0.02778.
    assert.deepEqual(await selectKeyFrames(['base.jpg', 'impulse.jpg'], 0.1, codec), ['base.jpg', 'impulse.jpg']);
  } finally { await install.dispose(); }
});

test('selectKeyFrames_ChangedFrame_ExpectedRetained', async () => {
  const install = await createTempInstall('keyframe-changed');
  try {
    assert.deepEqual(await selectKeyFrames(['a.jpg', 'b.jpg'], 6, new MemoryCodec({ a: gray(0), b: gray(80) })), ['a.jpg', 'b.jpg']);
  } finally { await install.dispose(); }
});

test('buildContactSheets_DefaultOff_ExpectedNoFiles', async () => {
  const install = await createTempInstall('contact-default-off');
  const workDir = join(install.root, 'work');
  try {
    const result = await buildContactSheets({ enabled: false, framePaths: ['t000000.000.jpg'], workDir, intervalSeconds: 1, stamps: {} }, new MemoryCodec({}));
    assert.deepEqual(result, { contactSheets: [], keySheets: [] });
    await assert.rejects(readFile(join(workDir, 'sheets', 'sheet00.jpg')));
  } finally { await install.dispose(); }
});

test('buildContactSheets_TenFrames_ExpectedTwo1920x1080Pages', async () => {
  const install = await createTempInstall('contact-ten-frames');
  const workDir = join(install.root, 'work');
  const paths = Array.from({ length: 10 }, (_, index) => framePath(index));
  const codec = new MemoryCodec(Object.fromEntries(Array.from({ length: 10 }, (_, index) => [frameKey(index), gray(index)])));
  try {
    const result = await buildContactSheets({ enabled: true, framePaths: paths, workDir, intervalSeconds: 1, stamps: {} }, codec);
    assert.deepEqual(result.contactSheets, ['sheets/sheet00.jpg', 'sheets/sheet01.jpg']);
    assert.equal(codec.compositions[0]?.width, 1920);
    assert.equal(codec.compositions[0]?.height, 1080);
    assert.equal(codec.compositions.length, 2);
    assert.deepEqual(await codec.inspect(join(workDir, 'sheets', 'sheet00.jpg')), { width: 1920, height: 1080, format: 'jpeg' });
  } finally { await install.dispose(); }
});

test('buildContactSheets_Label_ExpectedTimestampGlyphPixels', async () => {
  const install = await createTempInstall('contact-label-glyphs');
  const workDir = join(install.root, 'work');
  const codec = new MemoryCodec({ 't000001.250': gray(120) });
  try {
    await buildContactSheets({ enabled: true, framePaths: ['t000001.250.jpg'], workDir, intervalSeconds: 1, stamps: { 't000001.250.jpg': 1.25 } }, codec);
    const label = codec.svgInputs[0] ?? '';
    assert.match(label, /x="3" y="3" width="1" height="1" fill="black"/);
    assert.match(label, /width="75" height="19"/);
  } finally { await install.dispose(); }
});

test('buildKeySheets_IdenticalPage_ExpectedContactReuse', async () => {
  const install = await createTempInstall('key-sheet-reuse');
  const workDir = join(install.root, 'work');
  try {
    const names = Array.from({ length: 9 }, (_, index) => framePath(index));
    const result = await buildContactSheets({ enabled: true, framePaths: names, keyFramePaths: names, workDir, intervalSeconds: 1, stamps: {} }, new MemoryCodec(Object.fromEntries(names.map((name, index) => [frameKey(index), gray(index)]))));
    assert.deepEqual(result.keySheets, [{ page: 0, path: 'sheets/sheet00.jpg', frames: names, reusedContactSheet: true }]);
  } finally { await install.dispose(); }
});

test('buildKeySheets_TenMatchingFrames_ExpectedContactPageReuse', async () => {
  const install = await createTempInstall('key-sheet-two-page-reuse');
  const workDir = join(install.root, 'work');
  try {
    const names = Array.from({ length: 10 }, (_, index) => framePath(index));
    const images = Object.fromEntries(names.map((_, index) => [frameKey(index), gray(index)]));
    const result = await buildContactSheets({ enabled: true, framePaths: names, keyFramePaths: names, workDir, intervalSeconds: 1, stamps: {} }, new MemoryCodec(images));
    assert.deepEqual(result.keySheets, [
      { page: 0, path: 'sheets/sheet00.jpg', frames: names.slice(0, 9), reusedContactSheet: true },
      { page: 1, path: 'sheets/sheet01.jpg', frames: names.slice(9), reusedContactSheet: true },
    ]);
  } finally { await install.dispose(); }
});

test('buildKeySheets_DifferentOrder_ExpectedUniqueKeyPage', async () => {
  const install = await createTempInstall('key-sheet-order');
  const workDir = join(install.root, 'work');
  try {
    const names = Array.from({ length: 9 }, (_, index) => framePath(index));
    const reversed = [...names].reverse();
    const result = await buildContactSheets({ enabled: true, framePaths: names, keyFramePaths: reversed, workDir, intervalSeconds: 1, stamps: {} }, new MemoryCodec(Object.fromEntries(names.map((_, index) => [frameKey(index), gray(index)]))));
    assert.deepEqual(result.keySheets, [{ page: 0, path: 'keysheets/sheet00.jpg', frames: reversed, reusedContactSheet: false }]);
  } finally { await install.dispose(); }
});

test('buildContactSheets_ExistingPage_ExpectedExit3', async () => {
  const install = await createTempInstall('contact-existing-page');
  const workDir = join(install.root, 'work');
  await mkdir(join(workDir, 'sheets'), { recursive: true });
  await writeFile(join(workDir, 'sheets', 'sheet00.jpg'), Buffer.from([8, 9]));
  try {
    await assert.rejects(buildContactSheets({ enabled: true, framePaths: [framePath(0)], workDir, intervalSeconds: 1, stamps: {} }, new MemoryCodec({ [frameKey(0)]: gray(1) })), { exitCode: 3 });
  } finally { await install.dispose(); }
});

type Raster = { width: number; height: number; rgb: Uint8Array };
function gray(value: number): Raster { return { width: 64, height: 36, rgb: new Uint8Array(64 * 36 * 3).fill(value) }; }
function framePath(index: number): string { return `t${String(index).padStart(6, '0')}.000.jpg`; }
function frameKey(index: number): string { return framePath(index).replace(/\.jpg$/, ''); }

class MemoryCodec implements ImageCodec {
  readonly compositions: CompositeJpegRequest[] = [];
  readonly svgInputs: string[] = [];
  resizedGray: number[] | undefined;
  private readonly images: Readonly<Record<string, Raster>>;
  constructor(images: Readonly<Record<string, Raster>>) { this.images = images; }
  async decodeRgb(path: string): Promise<DecodedRgbImage> { const key = path.split(/[\\/]/).at(-1) ?? ''; const image = this.images[key] ?? this.images[key.replace(/\.jpg$/, '')]; if (!image) throw new Error(`Unknown image ${path}`); return image; }
  async encodeRgbJpeg(image: DecodedRgbImage): Promise<Uint8Array> { return Uint8Array.from([image.width % 256, image.height % 256]); }
  async inspect(path: string): Promise<ImageInfo> { return path.endsWith('.jpg') ? { width: 1920, height: 1080, format: 'jpeg' } : { width: 75, height: 19, format: 'png' }; }
  async resizeJpeg(_request: ResizeJpegRequest): Promise<Uint8Array> { return new Uint8Array(); }
  async composeJpeg(request: CompositeJpegRequest): Promise<Uint8Array> { this.compositions.push(request); return Uint8Array.from([request.width % 256, request.height % 256]); }
  async rasterizeSvgPng(svg: string): Promise<Uint8Array> { this.svgInputs.push(svg); return Uint8Array.from([1]); }
}
