import { open } from 'node:fs/promises';
import type { CompositeJpegRequest, DecodedRgbImage, ImageCodec, ImageInfo, ResizeJpegRequest } from './adapters.ts';

export type GrayImageSize = { width: number; height: number };

const thumbnailSize: GrayImageSize = { width: 64, height: 36 };
const coefficientScale = 1 << 22;

export function rgbToGrayThumbnail(rgb: Uint8Array, width: number, height: number): Uint8Array {
  return resampleGray(rgbToGray(rgb, width, height), { width, height }, thumbnailSize, 'box');
}

export function rgbToGray(rgb: Uint8Array, width: number, height: number): Uint8Array {
  validateRaster(width, height);
  if (rgb.length !== width * height * 3) throw new RangeError('RGB byte length must equal width × height × 3');
  const gray = new Uint8Array(width * height);
  for (let pixel = 0; pixel < gray.length; pixel += 1) {
    const offset = pixel * 3;
    gray[pixel] = (rgb[offset]! * 19595 + rgb[offset + 1]! * 38470 + rgb[offset + 2]! * 7471 + 0x8000) >> 16;
  }
  return gray;
}

type ResampleCoefficients = { first: number; weights: Int32Array };

export function resampleGray(gray: Uint8Array, size: GrayImageSize, target: GrayImageSize, filter: 'box' | 'bicubic'): Uint8Array {
  validateGrayImage(gray, size);
  validateGraySize(target);
  const horizontal = resampleAxis(gray, size.width, size.height, target.width, true, filter);
  return resampleAxis(horizontal, target.width, size.height, target.height, false, filter);
}

function resampleAxis(source: Uint8Array, width: number, height: number, outputSize: number, horizontal: boolean, filter: 'box' | 'bicubic'): Uint8Array {
  const inputSize = horizontal ? width : height;
  const scale = inputSize / outputSize;
  const coefficients = Array.from({ length: outputSize }, (_, index) => precomputeCoefficients(index, inputSize, scale, filter));
  const outputWidth = horizontal ? outputSize : width;
  const outputHeight = horizontal ? height : outputSize;
  const output = new Uint8Array(outputWidth * outputHeight);
  for (let y = 0; y < outputHeight; y += 1) for (let x = 0; x < outputWidth; x += 1) {
    const position = horizontal ? x : y;
    const lineOffset = horizontal ? y * width : x;
    output[y * outputWidth + x] = applyCoefficients(source, lineOffset, horizontal ? 1 : width, coefficients[position]!);
  }
  return output;
}

function precomputeCoefficients(index: number, inputSize: number, scale: number, filter: 'box' | 'bicubic'): ResampleCoefficients {
  const filterScale = Math.max(scale, 1);
  const support = (filter === 'box' ? 0.5 : 2) * filterScale;
  const center = (index + 0.5) * scale;
  const first = Math.max(Math.trunc(center - support + 0.5), 0);
  const last = Math.min(Math.trunc(center + support + 0.5), inputSize);
  const values = Array.from({ length: last - first }, (_, offset) => {
    const distance = (first + offset + 0.5 - center) / filterScale;
    return filter === 'box' ? box(distance) : bicubic(distance);
  });
  const total = values.reduce((sum, value) => sum + value, 0);
  const weights = Int32Array.from(values, (value) => Math.floor(value / total * coefficientScale + 0.5));
  return { first, weights };
}

function box(distance: number): number {
  return distance > -0.5 && distance <= 0.5 ? 1 : 0;
}

function bicubic(distance: number): number {
  const x = Math.abs(distance);
  if (x < 1) return ((1.5 * x - 2.5) * x * x) + 1;
  if (x < 2) return (((-0.5 * x + 2.5) * x - 4) * x) + 2;
  return 0;
}

function applyCoefficients(source: Uint8Array, lineOffset: number, stride: number, coefficients: ResampleCoefficients): number {
  let accumulator = 1 << 21;
  for (let offset = 0; offset < coefficients.weights.length; offset += 1) {
    accumulator += source[lineOffset + (coefficients.first + offset) * stride]! * coefficients.weights[offset]!;
  }
  return Math.max(0, Math.min(255, accumulator >> 22));
}

function validateGrayImage(gray: Uint8Array, size: GrayImageSize): void {
  validateGraySize(size);
  if (gray.length !== size.width * size.height) throw new RangeError('Gray byte length must equal width × height');
}

function validateGraySize(size: GrayImageSize): void {
  validateRaster(size.width, size.height);
  if (size.width * size.height > Number.MAX_SAFE_INTEGER) throw new RangeError('Image dimensions are too large');
}

function validateRaster(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || width * height > Number.MAX_SAFE_INTEGER / 3) {
    throw new RangeError('Image dimensions must be positive safe integers');
  }
}

export class FileExistsError extends Error {
  readonly exitCode = 3;
  constructor(path: string) {
    super(`Refusing to overwrite an existing file: ${path}`);
    this.name = 'FileExistsError';
  }
}

export async function writeNewBinaryFile(path: string, bytes: Uint8Array): Promise<void> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(path, 'wx');
  } catch (error) {
    if (isAlreadyExists(error)) throw new FileExistsError(path);
    throw error;
  }
  try {
    await handle.writeFile(bytes);
  } catch (error) {
    await handle.close();
    throw error;
  }
  await handle.close();
}

function isAlreadyExists(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST';
}

export class SharpImageCodec implements ImageCodec {
  async decodeRgb(path: string): Promise<DecodedRgbImage> {
    const sharp = await loadSharp();
    const { data, info } = await sharp(path).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
    return { width: info.width, height: info.height, rgb: Uint8Array.from(data) };
  }

  async encodeRgbJpeg(image: DecodedRgbImage, quality: number): Promise<Uint8Array> {
    validateRgbImage(image);
    validateQuality(quality);
    const sharp = await loadSharp();
    const output = await sharp(image.rgb, { raw: { width: image.width, height: image.height, channels: 3 } }).jpeg({ quality }).toBuffer();
    return Uint8Array.from(output);
  }

  async inspect(path: string): Promise<ImageInfo> {
    const sharp = await loadSharp();
    const metadata = await sharp(path).metadata();
    if (!metadata.width || !metadata.height || !metadata.format) throw new RangeError('Image metadata is incomplete');
    return { width: metadata.width, height: metadata.height, format: metadata.format };
  }

  async resizeJpeg(request: ResizeJpegRequest): Promise<Uint8Array> {
    validateRaster(request.width, request.height);
    validateQuality(request.quality ?? 90);
    const sharp = await loadSharp();
    const output = await sharp(request.input).resize(request.width, request.height, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: request.quality ?? 90 }).toBuffer();
    return Uint8Array.from(output);
  }

  async composeJpeg(request: CompositeJpegRequest): Promise<Uint8Array> {
    validateRaster(request.width, request.height);
    validateQuality(request.quality ?? 90);
    const sharp = await loadSharp();
    const output = await sharp({ create: { width: request.width, height: request.height, channels: 3, background: '#ffffff' } })
      .composite(request.layers.map((layer) => ({ input: Buffer.from(layer.input), left: layer.left, top: layer.top })))
      .jpeg({ quality: request.quality ?? 90 }).toBuffer();
    return Uint8Array.from(output);
  }

  async rasterizeSvgPng(svg: string, width: number, height: number): Promise<Uint8Array> {
    validateRaster(width, height);
    const sharp = await loadSharp();
    const output = await sharp(Buffer.from(svg)).resize(width, height, { fit: 'fill' }).png().toBuffer();
    return Uint8Array.from(output);
  }
}

type SharpFactory = typeof import('sharp');

// sharp is CommonJS (`export =`): at runtime the ESM namespace exposes it as `default`, which the
// NodeNext typings of an `export =` module do not model. Loaded lazily so pure helpers run without it.
async function loadSharp(): Promise<SharpFactory> {
  const namespace: unknown = await import('sharp');
  return (namespace as { default: SharpFactory }).default;
}

function validateQuality(quality: number): void {
  if (!Number.isInteger(quality) || quality < 1 || quality > 100) throw new RangeError('JPEG quality must be an integer from 1 to 100');
}

function validateRgbImage(image: DecodedRgbImage): void {
  validateRaster(image.width, image.height);
  if (image.rgb.length !== image.width * image.height * 3) throw new RangeError('RGB byte length must equal width × height × 3');
}
