import { readFile, writeFile } from 'node:fs/promises';

export class InvalidTextError extends Error {
  readonly exitCode = 2;

  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'InvalidTextError';
  }
}

export function decodeUtf8Text(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error: unknown) {
    throw new InvalidTextError('Input is not valid UTF-8', error);
  }
  return normalizeLf(stripBom(text));
}

export function encodeLfUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(normalizeLf(stripBom(text)));
}

export async function readJsonText(path: string): Promise<unknown> {
  const text = decodeUtf8Text(await readFile(path));
  try {
    return JSON.parse(text) as unknown;
  } catch (error: unknown) {
    throw new InvalidTextError('Input is not valid JSON', error);
  }
}

export async function writeJsonText(path: string, value: unknown): Promise<void> {
  const serialized = JSON.stringify(value, null, 2);
  if (serialized === undefined) throw new InvalidTextError('Value cannot be represented as JSON');
  await writeFile(path, encodeLfUtf8(`${serialized}\n`));
}

function stripBom(text: string): string {
  return text.startsWith('\uFEFF') ? text.slice(1) : text;
}

function normalizeLf(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}
