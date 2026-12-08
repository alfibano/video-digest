import type { YtDlpInfo } from './adapters.ts';

export type VideoMetadata = {
  title: unknown;
  author: unknown;
  channel: unknown;
  upload_date: string | null;
  duration: unknown;
  resolution: unknown;
  format: unknown;
  description: unknown;
  chapters: unknown[];
  tags: unknown[];
  url: unknown;
  extractor: unknown;
  id: unknown;
};

export function normalizeMetadata(info: YtDlpInfo): VideoMetadata {
  return {
    title: info.title ?? null,
    author: info.creator || info.uploader || null,
    channel: info.channel ?? null,
    upload_date: normalizeUploadDate(info.upload_date),
    duration: info.duration ?? null,
    resolution: info.resolution ?? resolutionFromDimensions(info),
    format: info.format || info.format_id || null,
    description: info.description ?? null,
    chapters: asList(info.chapters),
    tags: asList(info.tags),
    url: info.webpage_url || info.original_url || null,
    extractor: info.extractor_key || info.extractor || null,
    id: info.id ?? null,
  };
}

function normalizeUploadDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (/^\d{8}$/.test(value)) return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function resolutionFromDimensions(info: YtDlpInfo): string | null {
  return info.width && info.height ? `${String(info.width)}x${String(info.height)}` : null;
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
