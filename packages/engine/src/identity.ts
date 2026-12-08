import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';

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
