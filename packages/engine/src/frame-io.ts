import type { DecodedRgbImage, ImageCodec } from './adapters.ts';
import { writeNewBinaryFile } from './images.ts';

export class InvalidRawFrameError extends RangeError {
  readonly exitCode = 2;

  constructor() {
    super('RGB byte length must equal width × height × 3');
    this.name = 'InvalidRawFrameError';
  }
}

export async function writeFrameJpeg(path: string, image: DecodedRgbImage, codec: ImageCodec): Promise<void> {
  const expectedLength = image.width * image.height * 3;
  if (!Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height) || image.width <= 0 || image.height <= 0 ||
      !Number.isSafeInteger(expectedLength) || image.rgb.length !== expectedLength) {
    throw new InvalidRawFrameError();
  }
  await writeNewBinaryFile(path, await codec.encodeRgbJpeg(image, 90));
}
