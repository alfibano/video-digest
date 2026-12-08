import { mkdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { CompositeJpegLayer, DecodedRgbImage, ImageCodec } from './adapters.ts';
import { resampleGray, rgbToGray, writeNewBinaryFile } from './images.ts';

const thumbWidth = 64;
const thumbHeight = 36;
const cellWidth = 640;
const cellHeight = 360;
const pageWidth = cellWidth * 3;
const pageHeight = cellHeight * 3;

export type KeySheetEntry = { page: number; path: string; frames: string[]; reusedContactSheet: boolean };
export type ContactSheetIndex = { contactSheets: string[]; keySheets: KeySheetEntry[] };
export type ContactSheetRequest = {
  enabled: boolean;
  framePaths: readonly string[];
  keyFramePaths?: readonly string[];
  workDir: string;
  intervalSeconds: number;
  stamps: Readonly<Record<string, number>>;
};

export async function selectKeyFrames(framePaths: readonly string[], threshold: number, codec: ImageCodec): Promise<string[]> {
  const kept: string[] = [];
  let reference: Uint8Array | undefined;
  for (const path of framePaths) {
    const image = await codec.decodeRgb(path);
    const thumbnail = resizeGrayThumbnail(image);
    if (!reference || meanAbsoluteDifference(thumbnail, reference) > threshold) {
      kept.push(path);
      reference = thumbnail;
    }
  }
  return kept;
}

export async function buildContactSheets(request: ContactSheetRequest, codec: ImageCodec): Promise<ContactSheetIndex> {
  if (!request.enabled) return { contactSheets: [], keySheets: [] };
  validateContactRequest(request);
  const sheetsDir = join(request.workDir, 'sheets');
  const contactPages = chunks(request.framePaths, 9);
  const contactSheets: string[] = [];
  for (let page = 0; page < contactPages.length; page += 1) {
    const filename = `sheet${String(page).padStart(2, '0')}.jpg`;
    await writeSheetPage(contactPages[page]!, join(sheetsDir, filename), request, codec);
    contactSheets.push(`sheets/${filename}`);
  }
  const keySheets = request.keyFramePaths ? await buildKeySheets(request, contactPages, codec) : [];
  return { contactSheets, keySheets };
}

async function buildKeySheets(request: ContactSheetRequest, contacts: readonly (readonly string[])[], codec: ImageCodec): Promise<KeySheetEntry[]> {
  const keys = chunks(request.keyFramePaths ?? [], 9);
  const entries: KeySheetEntry[] = [];
  for (let page = 0; page < keys.length; page += 1) {
    const frames = keys[page]!;
    const reused = contacts.findIndex((contact) => sameOrderedNames(frames, contact));
    if (reused >= 0) {
      entries.push({ page, path: `sheets/sheet${String(reused).padStart(2, '0')}.jpg`, frames: frames.map((path) => basename(path)), reusedContactSheet: true });
      continue;
    }
    const filename = `sheet${String(page).padStart(2, '0')}.jpg`;
    await writeSheetPage(frames, join(request.workDir, 'keysheets', filename), request, codec);
    entries.push({ page, path: `keysheets/${filename}`, frames: frames.map((path) => basename(path)), reusedContactSheet: false });
  }
  return entries;
}

async function writeSheetPage(paths: readonly string[], target: string, request: ContactSheetRequest, codec: ImageCodec): Promise<void> {
  const layers: CompositeJpegLayer[] = [];
  for (let cell = 0; cell < paths.length; cell += 1) {
    const path = paths[cell]!;
    const x = cell % 3 * cellWidth;
    const y = Math.floor(cell / 3) * cellHeight;
    const image = await codec.decodeRgb(path);
    const resized = stretchRgb(image, cellWidth, cellHeight);
    layers.push({ input: await codec.encodeRgbJpeg(resized, 100), left: x, top: y });
    const label = timestampFor(path, request);
    const svg = timestampPanelSvg(label);
    layers.push({ input: await codec.rasterizeSvgPng(svg, 75, 19), left: x, top: y });
  }
  const jpeg = await codec.composeJpeg({ width: pageWidth, height: pageHeight, layers, quality: 80 });
  await mkdir(dirname(target), { recursive: true });
  await writeNewBinaryFile(target, jpeg);
}

function resizeGrayThumbnail(image: DecodedRgbImage): Uint8Array {
  const gray = rgbToGray(image.rgb, image.width, image.height);
  return resampleGray(gray, image, { width: thumbWidth, height: thumbHeight }, 'bicubic');
}

type AxisKernel = { start: number; weights: Int32Array };

function bicubicKernel(index: number, inputSize: number, scale: number): AxisKernel {
  const filterScale = Math.max(scale, 1);
  const center = (index + 0.5) * scale;
  const start = Math.max(Math.trunc(center - 2 * filterScale + 0.5), 0);
  const end = Math.min(Math.trunc(center + 2 * filterScale + 0.5), inputSize);
  const values = Array.from({ length: end - start }, (_, offset) => cubic((start + offset - center + 0.5) / filterScale));
  const sum = values.reduce((total, value) => total + value, 0);
  const weights = Int32Array.from(values, (value) => Math.trunc(value / sum * (1 << 22) + 0.5));
  return { start, weights };
}

function cubic(value: number): number {
  const x = Math.abs(value);
  if (x < 1) return ((1.5 * x - 2.5) * x * x) + 1;
  if (x < 2) return (((-0.5 * x + 2.5) * x - 4) * x) + 2;
  return 0;
}

function meanAbsoluteDifference(first: Uint8Array, second: Uint8Array): number {
  let total = 0;
  for (let index = 0; index < first.length; index += 1) total += Math.abs(first[index]! - second[index]!);
  return total / first.length;
}

function stretchRgb(image: DecodedRgbImage, width: number, height: number): DecodedRgbImage {
  const horizontal = resampleRgb(image.rgb, image.width, image.height, width, true);
  return { width, height, rgb: resampleRgb(horizontal, width, image.height, height, false) };
}

function resampleRgb(source: Uint8Array, width: number, height: number, outputSize: number, horizontal: boolean): Uint8Array {
  const inputSize = horizontal ? width : height;
  const scale = inputSize / outputSize;
  const kernels = Array.from({ length: outputSize }, (_, index) => bicubicKernel(index, inputSize, scale));
  const outputWidth = horizontal ? outputSize : width;
  const outputHeight = horizontal ? height : outputSize;
  const output = new Uint8Array(outputWidth * outputHeight * 3);
  for (let y = 0; y < outputHeight; y += 1) for (let x = 0; x < outputWidth; x += 1) {
    const kernel = kernels[horizontal ? x : y]!;
    const lineStart = (horizontal ? y * width : x) * 3;
    const stride = horizontal ? 3 : width * 3;
    for (let channel = 0; channel < 3; channel += 1) {
      let value = 1 << 21;
      for (let tap = 0; tap < kernel.weights.length; tap += 1) value += source[lineStart + (kernel.start + tap) * stride + channel]! * kernel.weights[tap]!;
      output[(y * outputWidth + x) * 3 + channel] = Math.max(0, Math.min(255, value >> 22));
    }
  }
  return output;
}

function timestampFor(path: string, request: ContactSheetRequest): string {
  const name = basename(path);
  const match = /^t(\d{6})\.(\d{3})$/.exec(name.replace(/\.jpg$/i, ''));
  const stamp = request.stamps[name] ?? (match ? Number(match[1]) + Number(match[2]) / 1000 : (Number(name.slice(1)) - 1) * request.intervalSeconds);
  if (!Number.isFinite(stamp) || stamp < 0) throw new RangeError(`Frame timestamp is invalid: ${name}`);
  const ms = roundHalfEven(stamp * 1000);
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor(ms % 3_600_000 / 60_000);
  const seconds = Math.floor(ms % 60_000 / 1000);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}

function roundHalfEven(value: number): number {
  const lower = Math.floor(value);
  const fraction = value - lower;
  if (fraction < 0.5) return lower;
  if (fraction > 0.5) return lower + 1;
  return lower % 2 === 0 ? lower : lower + 1;
}

function timestampPanelSvg(label: string): string {
  const glyphs: Readonly<Record<string, readonly string[]>> = {
    '0': ['111', '101', '101', '101', '111'], '1': ['010', '110', '010', '010', '111'], '2': ['111', '001', '111', '100', '111'],
    '3': ['111', '001', '111', '001', '111'], '4': ['101', '101', '111', '001', '001'], '5': ['111', '100', '111', '001', '111'],
    '6': ['111', '100', '111', '101', '111'], '7': ['111', '001', '010', '010', '010'], '8': ['111', '101', '111', '101', '111'],
    '9': ['111', '101', '111', '001', '111'], ':': ['0', '1', '0', '1', '0'], '.': ['0', '0', '0', '0', '1'],
  };
  const pixels: string[] = [];
  for (let index = 0; index < label.length; index += 1) {
    const glyph = glyphs[label[index]!]!;
    for (let row = 0; row < glyph.length; row += 1) for (let column = 0; column < glyph[row]!.length; column += 1) {
      if (glyph[row]![column] === '1') pixels.push(`<rect x="${3 + index * 5 + column}" y="${3 + row}" width="1" height="1" fill="black"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="75" height="19"><rect width="75" height="19" fill="yellow"/>${pixels.join('')}</svg>`;
}

function chunks<T>(values: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < values.length; start += size) result.push(values.slice(start, start + size));
  return result;
}

function sameOrderedNames(first: readonly string[], second: readonly string[]): boolean {
  return first.length === second.length && first.every((path, index) => basename(path) === basename(second[index]!));
}

function validateContactRequest(request: ContactSheetRequest): void {
  if (!Number.isFinite(request.intervalSeconds) || request.intervalSeconds <= 0) throw new RangeError('Contact-sheet interval must be positive');
}
