import { access } from 'node:fs/promises';
import { join } from 'node:path';
import type { FetchArtifacts, FetchRequest, SanitizedComment, YtDlpAdapter, YtDlpInfo } from './adapters.ts';
import { safeVideoStem } from './layout.ts';
import type { ManifestStore } from './manifest.ts';
import { normalizeMetadata } from './metadata.ts';
import { writeJsonText } from './text.ts';

export type StageResult<T> =
  | { exitCode: 0; value: T }
  | { exitCode: 1 | 2 | 3 | 4; error: string };

export type FetchResult = {
  videoId: string;
  filenameStem: string;
  metadataPath: string;
  sponsorBlockPath: string;
  subtitles: { requested: string[]; saved: string[]; missing: string[] };
};

export type FetchVideoRequest = { url: string; subtitleLanguages?: readonly string[] };
export type FetchVideoDependencies = {
  ytdlp: YtDlpAdapter;
  workDir: string;
  manifest: ManifestStore;
};
export type FetchCommentsRequest = { url: string; limit: number };
export type FetchCommentsDependencies = {
  ytdlp: YtDlpAdapter;
  workDir: string;
  manifest: ManifestStore;
};

const MAX_COMMENTS = 100;

export function sanitizeComments(info: YtDlpInfo, limit: number): SanitizedComment[] {
  if (!Number.isInteger(limit) || limit < 0 || limit > MAX_COMMENTS) return [];
  if (limit === 0 || !Array.isArray(info.comments)) return [];
  const clean: SanitizedComment[] = [];
  for (const candidate of info.comments) {
    if (!isRecord(candidate) || candidate.parent !== 'root' || typeof candidate.text !== 'string' || !candidate.text.trim()) continue;
    clean.push({ text: candidate.text.trim(), like_count: cleanCount(candidate.like_count),
      timestamp: cleanTimestamp(candidate.timestamp), is_pinned: Boolean(candidate.is_pinned),
      reply_count: cleanCount(candidate.reply_count) });
    if (clean.length >= limit) break;
  }
  return clean;
}

export async function fetchComments(
  request: FetchCommentsRequest,
  deps: FetchCommentsDependencies,
): Promise<StageResult<{ count: number; status: 'done' | 'disabled' | 'unavailable' }>> {
  if (!Number.isInteger(request.limit) || request.limit < 0 || request.limit > MAX_COMMENTS) {
    return { exitCode: 2, error: 'Comment limit must be between 0 and 100' };
  }
  const params = { limit: request.limit, sort: 'top' };
  const artifact = join(deps.workDir, 'comments.json');
  const prior = deps.manifest.getStage('comments');
  if (prior && !sameParams(prior.params, params) && await fileExists(artifact)) {
    return { exitCode: 3, error: 'Comment limit conflicts with existing comments.json' };
  }
  if (prior && sameParams(prior.params, params) &&
      (prior.status === 'done' || prior.status === 'disabled')) {
    const count = typeof prior.details?.count === 'number' ? prior.details.count : 0;
    return { exitCode: 0, value: { count, status: prior.status } };
  }
  if (request.limit === 0) {
    await deps.manifest.recordOutcome('comments', 'disabled', params, [], { count: 0 });
    return { exitCode: 0, value: { count: 0, status: 'disabled' } };
  }
  return fetchCommentsFromAdapter(request, deps, params, artifact);
}

async function fetchCommentsFromAdapter(
  request: FetchCommentsRequest,
  deps: FetchCommentsDependencies,
  params: Record<string, unknown>,
  artifact: string,
): Promise<StageResult<{ count: number; status: 'done' | 'unavailable' }>> {
  try {
    const rawComments = await deps.ytdlp.fetchComments({ url: request.url, limit: request.limit, sort: 'top' });
    const comments = sanitizeComments({ comments: rawComments }, request.limit);
    await writeJsonText(artifact, comments);
    await deps.manifest.recordOutcome('comments', 'done', params, ['comments.json'], { count: comments.length });
    return { exitCode: 0, value: { count: comments.length, status: 'done' } };
  } catch (error: unknown) {
    const reason = (error instanceof Error ? error.message : 'Comment fetch failed').replace(/\s+/g, ' ').slice(0, 160);
    try { await deps.manifest.recordOutcome('comments', 'unavailable', params, [], { count: 0, reason }); }
    catch (manifestError: unknown) { return failure(manifestError); }
    return { exitCode: 0, value: { count: 0, status: 'unavailable' } };
  }
}

function cleanCount(value: unknown): number {
  if (typeof value === 'boolean') return 0;
  const count = typeof value === 'number' || typeof value === 'string' ? Number(value) : 0;
  return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
}

function cleanTimestamp(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  const timestamp = typeof value === 'boolean' ? Number(value) : Number(value);
  return Number.isInteger(timestamp) ? timestamp : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameParams(first: Record<string, unknown>, second: Record<string, unknown>): boolean {
  return first.limit === second.limit && first.sort === second.sort;
}

async function fileExists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

const SPONSOR_BLOCK_CATEGORIES = [
  'sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'music_offtopic', 'filler',
];
const SPONSOR_BLOCK_CATEGORY_SET = new Set(SPONSOR_BLOCK_CATEGORIES);

export async function fetchVideo(
  request: FetchVideoRequest,
  deps: FetchVideoDependencies,
): Promise<StageResult<FetchResult>> {
  if (!isHttpUrl(request.url)) return { exitCode: 2, error: 'Fetch requires an absolute HTTP URL' };
  let info: YtDlpInfo;
  try { info = await deps.ytdlp.inspect(request.url); } catch (error: unknown) {
    return failure(error);
  }
  const refusal = unsupportedReason(info);
  if (refusal) return { exitCode: 3, error: refusal };
  return fetchInspectedVideo(request, deps, info);
}

export function defaultSubtitleLanguages(info: YtDlpInfo): string[] {
  const language = info.language || info.language_code;
  if (typeof language !== 'string' || !language) return ['en'];
  const base = language.split('-', 1)[0] ?? language;
  return orderedUnique([language, base, `${base}-orig`, 'en']);
}

async function fetchInspectedVideo(
  request: FetchVideoRequest,
  deps: FetchVideoDependencies,
  info: YtDlpInfo,
): Promise<StageResult<FetchResult>> {
  const videoId = stringValue(info.id);
  if (!videoId) return { exitCode: 2, error: 'yt-dlp did not return a video identifier' };
  const title = stringValue(info.title) ?? '';
  const filenameStem = safeVideoStem(title, videoId);
  const languages = request.subtitleLanguages ? orderedUnique([...request.subtitleLanguages]) : defaultSubtitleLanguages(info);
  let decision: { resume: boolean };
  const params = { subtitleLanguages: languages };
  try { decision = await deps.manifest.begin('fetch', params); }
  catch (error: unknown) { return failure(error); }
  let fetchedInfo = info;
  if (!decision.resume) {
    const downloaded = await downloadVideo({
      adapter: deps.ytdlp, url: request.url, destination: deps.workDir, filenameStem, info,
    });
    if (downloaded.exitCode !== 0) return downloaded;
    fetchedInfo = downloadedInfo(downloaded.value, info);
  }
  const subtitles = await fetchSubtitleBestEffort(deps.ytdlp, request.url, deps.workDir, languages);
  return saveFetchArtifacts({
    deps, info: fetchedInfo, videoId, filenameStem, subtitles, params,
  });
}

type DownloadInput = {
  adapter: YtDlpAdapter;
  url: string;
  destination: string;
  filenameStem: string;
  info: YtDlpInfo;
};

async function downloadVideo(input: DownloadInput): Promise<StageResult<FetchArtifacts>> {
  try {
    const request: FetchRequest = {
      url: input.url, destination: input.destination, filenameStem: input.filenameStem, info: input.info,
      sponsorBlockCategories: SPONSOR_BLOCK_CATEGORIES,
      removeSponsorSegments: false,
    };
    const artifacts = await input.adapter.download(request, () => {});
    return { exitCode: 0, value: artifacts };
  } catch (error: unknown) { return failure(error); }
}

function downloadedInfo(artifacts: FetchArtifacts, fallback: YtDlpInfo): YtDlpInfo {
  return isInfo(artifacts.info) ? artifacts.info : fallback;
}

function isInfo(value: unknown): value is YtDlpInfo {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function fetchSubtitleBestEffort(
  adapter: YtDlpAdapter,
  url: string,
  destination: string,
  languages: string[],
): Promise<{ requested: string[]; saved: string[]; missing: string[] }> {
  try {
    const result = await adapter.fetchSubtitles({ url, destination, languages, skipDownload: true });
    const saved = stringList(result.savedLanguages).filter((language) => languages.some((item) => item.toLowerCase() === language.toLowerCase()));
    return subtitleStatus(languages, orderedUnique(saved));
  } catch { return subtitleStatus(languages, []); }
}

type SaveFetchInput = {
  deps: FetchVideoDependencies;
  info: YtDlpInfo;
  videoId: string;
  filenameStem: string;
  subtitles: FetchResult['subtitles'];
  params: { subtitleLanguages: string[] };
};

async function saveFetchArtifacts(input: SaveFetchInput): Promise<StageResult<FetchResult>> {
  const { deps, info, videoId, filenameStem, subtitles, params } = input;
  const metadataPath = join(deps.workDir, 'metadata.json');
  const sponsorBlockPath = join(deps.workDir, 'sponsorblock.json');
  const sponsorChapters = sponsorBlockChapters(info.sponsorblock_chapters);
  try {
    await writeJsonText(metadataPath, normalizeMetadata(info));
    await writeJsonText(sponsorBlockPath, sponsorChapters);
    await deps.manifest.complete('fetch', params, ['metadata.json', 'sponsorblock.json']);
  } catch (error: unknown) { return failure(error); }
  return {
    exitCode: 0,
    value: { videoId, filenameStem, metadataPath, sponsorBlockPath, subtitles },
  };
}

function sponsorBlockChapters(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  return value.filter((chapter: unknown) => isRecord(chapter) &&
    typeof chapter.category === 'string' && SPONSOR_BLOCK_CATEGORY_SET.has(chapter.category));
}

function unsupportedReason(info: YtDlpInfo): string | undefined {
  if (info._type === 'playlist' || info._type === 'multi_video' || Object.hasOwn(info, 'entries')) {
    return 'Playlists and multi-video URLs are not supported';
  }
  if (info.is_live || info.live_status === 'is_live' || info.live_status === 'is_upcoming') {
    return 'Live and upcoming broadcasts are not supported';
  }
  return undefined;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch { return false; }
}

function orderedUnique(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = value.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function subtitleStatus(requested: string[], saved: string[]): FetchResult['subtitles'] {
  return { requested, saved, missing: requested.filter((language) => !saved.some((item) => item.toLowerCase() === language.toLowerCase())) };
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function failure(error: unknown, fallback: 1 | 2 | 3 | 4 = 1): StageResult<never> {
  const exitCode = errorCode(error) ?? fallback;
  return { exitCode, error: error instanceof Error ? error.message : 'Fetch failed' };
}

function errorCode(error: unknown): 1 | 2 | 3 | 4 | undefined {
  if (typeof error !== 'object' || error === null || !('exitCode' in error)) return undefined;
  const code = error.exitCode;
  return code === 1 || code === 2 || code === 3 || code === 4 ? code : undefined;
}
