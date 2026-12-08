import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import type { YtDlpInfo } from './adapters.ts';

export type SourceIdentity = LocalSourceIdentity | UrlSourceIdentity;
export type LocalSourceIdentity = {
  kind: 'local';
  filename: string;
  size: number;
  mtimeNs: string;
  sha256: string;
};
export type UrlSourceIdentity = {
  kind: 'url';
  url: string;
  extractor: string;
  videoId: string;
};

export function urlSourceIdentity(info: YtDlpInfo, url: string): UrlSourceIdentity {
  const videoId = stringValue(info.id);
  if (!videoId) throw Object.assign(new TypeError('yt-dlp did not return a video identifier'), { exitCode: 2 });
  const extractor = stringValue(info.extractor_key) ?? stringValue(info.extractor) ?? '';
  let normalizedUrl: URL;
  try { normalizedUrl = new URL(url); } catch (error: unknown) {
    throw Object.assign(new TypeError('URL source identity requires a valid absolute URL', { cause: error }), { exitCode: 2 });
  }
  normalizedUrl.hash = '';
  const identityUrl = extractor.toLowerCase().startsWith('youtube')
    ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
    : normalizedUrl.toString();
  return { kind: 'url', url: identityUrl, extractor, videoId };
}

export async function buildSourceIdentity(
  source: string,
  kind: 'local' | 'url',
  url?: string,
): Promise<SourceIdentity> {
  return kind === 'local' ? buildLocalIdentity(source) : buildUrlIdentity(url ?? source);
}

async function buildLocalIdentity(source: string): Promise<LocalSourceIdentity> {
  const details = await stat(source, { bigint: true });
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(source)) hash.update(chunk);
  return {
    kind: 'local', filename: basename(source), size: Number(details.size),
    mtimeNs: details.mtimeNs.toString(), sha256: hash.digest('hex'),
  };
}

function buildUrlIdentity(source: string): UrlSourceIdentity {
  let parsed: URL;
  try { parsed = new URL(source); } catch (error: unknown) {
    throw new TypeError('URL source identity requires a valid absolute URL', { cause: error });
  }
  parsed.hash = '';
  const host = parsed.hostname.toLowerCase();
  const videoId = parsed.searchParams.get('v') ??
    (host === 'youtu.be' ? parsed.pathname.split('/').filter(Boolean)[0] : undefined) ??
    parsed.pathname.split('/').filter(Boolean).at(-1);
  if (!videoId) throw new TypeError('URL source identity requires a video identifier');
  return { kind: 'url', url: parsed.toString(), extractor: host, videoId };
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}
