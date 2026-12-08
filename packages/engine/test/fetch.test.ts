import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { normalizeMetadata } from '../src/metadata.ts';
import { fetchVideo, defaultSubtitleLanguages } from '../src/fetch.ts';
import { safeVideoStem } from '../src/layout.ts';
import { urlSourceIdentity } from '../src/identity.ts';
import { ManifestStore } from '../src/manifest.ts';
import type { YtDlpAdapter, YtDlpInfo } from '../src/adapters.ts';

const videoInfo: YtDlpInfo = {
  id: 'abc123', title: 'Une vidéo avec accents', extractor_key: 'Youtube', language: 'fr-FR',
  creator: 'Author', width: 1920, height: 1080, upload_date: '20251204',
  sponsorblock_chapters: [{ start_time: 12, end_time: 30, category: 'sponsor' }],
};

test('normalizeMetadata_Projection_ExpectedStableFields', () => {
  assert.deepEqual(normalizeMetadata(videoInfo), {
    title: 'Une vidéo avec accents', author: 'Author', channel: null, upload_date: '2025-12-04',
    duration: null, resolution: '1920x1080', format: null, description: null, chapters: [], tags: [],
    url: null, extractor: 'Youtube', id: 'abc123',
  });
});

test('safeVideoStem_UnicodeLongTitle_ExpectedPythonOutput', () => {
  const stem = safeVideoStem('Été à Tokyo ' + 'très long titre '.repeat(8), 'abc-123');
  assert.ok(stem.length <= 60);
  assert.match(stem, /^[a-z0-9_]+$/);
  assert.ok(stem.startsWith('ete_a_tokyo_'));
  assert.equal(safeVideoStem('Title', 'x'.repeat(100)), `video_${'x'.repeat(100)}`);
});

test('defaultSubtitleLanguages_VideoLanguage_ExpectedLanguageBaseOrigThenEnglish', () => {
  assert.deepEqual(defaultSubtitleLanguages({ language: 'fr-FR' }), ['fr-FR', 'fr', 'fr-orig', 'en']);
  assert.deepEqual(defaultSubtitleLanguages({ language_code: 'en' }), ['en', 'en-orig']);
});

test('fetchVideo_PlaylistPreflight_ExpectedRefusalBeforeDownload', async () => {
  const calls: string[] = [];
  const adapter = fakeAdapter(calls, { ...videoInfo, _type: 'playlist' });
  const result = await fetchVideo({ url: 'https://example.test/list' }, deps(adapter));
  assert.equal(result.exitCode, 3);
  assert.deepEqual(calls, ['inspect']);
});

test('fetchVideo_LivePreflight_ExpectedRefusalBeforeDownload', async () => {
  const calls: string[] = [];
  const adapter = fakeAdapter(calls, { ...videoInfo, is_live: true });
  const result = await fetchVideo({ url: 'https://example.test/live' }, deps(adapter));
  assert.equal(result.exitCode, 3);
  assert.deepEqual(calls, ['inspect']);
});

test('fetchVideo_SubtitleFailure_ExpectedBestEffortFetchAndSponsorMarksWithoutRemoval', async () => {
  const calls: string[] = [];
  const adapter = fakeAdapter(calls, videoInfo, true);
  const temp = await mkdtemp(join(tmpdir(), 'video-digest-fetch-'));
  try {
    const result = await fetchVideo({ url: 'https://youtu.be/abc123' }, deps(adapter, temp));
    assert.equal(result.exitCode, 0);
    assert.deepEqual(calls, ['inspect', 'download', 'subtitles']);
    assert.equal(adapter.downloadRequest?.removeSponsorSegments, false);
    assert.deepEqual(adapter.downloadRequest?.sponsorBlockCategories, [
      'sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'music_offtopic', 'filler',
    ]);
    if (!('value' in result)) assert.fail(result.error);
    assert.deepEqual(result.value.subtitles.missing, ['fr-FR', 'fr', 'fr-orig', 'en']);
    assert.deepEqual(JSON.parse(await readFile(join(temp, 'sponsorblock.json'), 'utf8')), videoInfo.sponsorblock_chapters);
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('fetchVideo_CompletedFetchWithNewSubtitleRequest_ExpectedRefreshWithoutRedownload', async () => {
  const calls: string[] = [];
  const adapter = fakeAdapter(calls, videoInfo);
  const temp = await mkdtemp(join(tmpdir(), 'video-digest-fetch-resume-'));
  try {
    const result = await fetchVideo({ url: 'https://youtu.be/abc123', subtitleLanguages: ['en'] }, deps(adapter, temp, true));
    assert.equal(result.exitCode, 0);
    assert.deepEqual(calls, ['inspect', 'subtitles']);
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('urlSourceIdentity_EquivalentYouTubeUrls_ExpectedEqualIdentities', () => {
  const short = urlSourceIdentity(videoInfo, 'https://youtu.be/abc123');
  const full = urlSourceIdentity(videoInfo, 'https://www.youtube.com/watch?v=abc123');
  assert.deepEqual(short, full);
  assert.equal(short.extractor, 'Youtube');
  assert.equal(short.videoId, 'abc123');
});

test('fetchVideo_EquivalentUrlResume_ExpectedNoSecondDownload', async () => {
  const calls: string[] = [];
  const adapter = fakeAdapter(calls, videoInfo);
  const temp = await mkdtemp(join(tmpdir(), 'video-digest-fetch-url-identity-'));
  const workItem = {
    id: 'work', name: 'video_abc123', workDir: temp, libraryDir: join(temp, 'library'), docsOutputDir: join(temp, 'docs_output'),
  };
  try {
    const makeDeps = async (url: string) => ({
      ytdlp: adapter, workDir: temp,
      manifest: await ManifestStore.open(workItem, urlSourceIdentity(videoInfo, url)),
    });
    const firstUrl = 'https://youtu.be/abc123';
    const secondUrl = 'https://www.youtube.com/watch?v=abc123';
    const first = await fetchVideo({ url: firstUrl }, await makeDeps(firstUrl));
    assert.equal(first.exitCode, 0);
    const savedManifest = JSON.parse(await readFile(join(temp, 'manifest.json'), 'utf8')) as {
      stages: { fetch: { params: Record<string, unknown> } };
    };
    assert.deepEqual(savedManifest.stages.fetch.params, {
      subtitleLanguages: ['fr-FR', 'fr', 'fr-orig', 'en'],
    });
    const second = await fetchVideo({ url: secondUrl }, await makeDeps(secondUrl));
    assert.equal(second.exitCode, 0);
    assert.deepEqual(calls, ['inspect', 'download', 'subtitles', 'inspect', 'subtitles']);
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('urlSourceIdentity_MissingVideoId_ExpectedExit2', () => {
  assert.throws(() => urlSourceIdentity({ title: 'No ID' }, 'https://youtube.com/watch'), (error: unknown) =>
    typeof error === 'object' && error !== null && 'exitCode' in error && error.exitCode === 2);
});

function deps(adapter: YtDlpAdapter, workDir?: string, resumed = false) {
  const root = workDir ?? join(tmpdir(), 'unused-fetch-test');
  return {
    ytdlp: adapter,
    workDir: root,
    manifest: {
      begin: async () => ({ resume: resumed }),
      complete: async () => {},
    } as unknown as ManifestStore,
  };
}

function fakeAdapter(calls: string[], info: YtDlpInfo, subtitleFailure = false): YtDlpAdapter & { downloadRequest?: Readonly<Record<string, unknown>> } {
  const adapter = {
    inspect: async () => { calls.push('inspect'); return info; },
    download: async (request: Readonly<Record<string, unknown>>) => {
      calls.push('download'); adapter.downloadRequest = request; return {};
    },
    fetchSubtitles: async () => {
      calls.push('subtitles');
      if (subtitleFailure) throw new Error('offline');
      return { savedLanguages: [] };
    },
    fetchComments: async () => [],
  };
  return adapter;
}
