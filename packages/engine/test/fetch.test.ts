import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { normalizeMetadata } from '../src/metadata.ts';
import { fetchVideo, defaultSubtitleLanguages, fetchComments, sanitizeComments } from '../src/fetch.ts';
import { safeVideoStem } from '../src/layout.ts';
import { urlSourceIdentity } from '../src/identity.ts';
import { ManifestStore } from '../src/manifest.ts';
import type { YtDlpAdapter, YtDlpInfo } from '../src/adapters.ts';
import { createTempInstall } from './helpers/temp-install.ts';

const videoInfo: YtDlpInfo = {
  id: 'abc123', title: 'Une vidéo avec accents', extractor_key: 'Youtube', language: 'fr-FR',
  creator: 'Author', width: 1920, height: 1080, upload_date: '20251204',
  sponsorblock_chapters: [
    { start_time: 12, end_time: 30, category: 'sponsor' },
    { start_time: 31, end_time: 32, category: 'poi_highlight' },
  ],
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
  const install = await createTempInstall('fetch-subtitle');
  const temp = install.root;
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
    assert.deepEqual(JSON.parse(await readFile(join(temp, 'sponsorblock.json'), 'utf8')),
      [{ start_time: 12, end_time: 30, category: 'sponsor' }]);
  } finally { await install.dispose(); }
});

test('fetchVideo_CompletedFetchWithNewSubtitleRequest_ExpectedRefreshWithoutRedownload', async () => {
  const calls: string[] = [];
  const adapter = fakeAdapter(calls, videoInfo);
  const install = await createTempInstall('fetch-resume');
  const temp = install.root;
  try {
    const result = await fetchVideo({ url: 'https://youtu.be/abc123', subtitleLanguages: ['en'] }, deps(adapter, temp, true));
    assert.equal(result.exitCode, 0);
    assert.deepEqual(calls, ['inspect', 'subtitles']);
  } finally { await install.dispose(); }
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
  const install = await createTempInstall('fetch-url-identity');
  const temp = install.root;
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
  } finally { await install.dispose(); }
});

test('urlSourceIdentity_MissingVideoId_ExpectedExit2', () => {
  assert.throws(() => urlSourceIdentity({ title: 'No ID' }, 'https://youtube.com/watch'), (error: unknown) =>
    typeof error === 'object' && error !== null && 'exitCode' in error && error.exitCode === 2);
});

test('sanitizeComments_TopLevelLimit_ExpectedBoundedRows', () => {
  assert.deepEqual(sanitizeComments({ comments: [
    { parent: 'root', text: ' first ', like_count: '3', timestamp: '12', is_pinned: true, reply_count: 2 },
    { parent: 'abc', text: 'reply' }, { parent: 'root', text: 'second' },
  ] }, 1), [{ text: 'first', like_count: 3, timestamp: 12, is_pinned: true, reply_count: 2 }]);
});

test('sanitizeComments_IdentityFields_ExpectedRemoved', () => {
  const rows = sanitizeComments({ comments: [{ parent: 'root', text: 'hello', author: 'SENTINEL',
    author_id: 'SENTINEL_ID', channel: 'SENTINEL_CHANNEL', like_count: true, timestamp: 'bad' }] }, 10);
  assert.deepEqual(rows, [{ text: 'hello', like_count: 0, timestamp: null, is_pinned: false, reply_count: 0 }]);
});

test('fetchComments_ZeroLimit_ExpectedDisabledWithoutAdapterCall', async () => {
  const calls: string[] = [];
  const install = await createTempInstall('comments-disabled');
  const temp = install.root;
  try {
    const result = await fetchComments({ url: 'https://youtu.be/abc123', limit: 0 }, await commentDeps(calls, temp));
    assert.equal(result.exitCode, 0);
    assert.deepEqual(calls, []);
    assert.equal(JSON.parse(await readFile(join(temp, 'manifest.json'), 'utf8')).stages.comments.status, 'disabled');
  } finally { await install.dispose(); }
});

test('fetchComments_Unavailable_ExpectedManifestUnavailableAndNoFailure', async () => {
  const calls: string[] = [];
  const install = await createTempInstall('comments-unavailable');
  const temp = install.root;
  try {
    const result = await fetchComments({ url: 'https://youtu.be/abc123', limit: 5 }, await commentDeps(calls, temp, true));
    assert.equal(result.exitCode, 0);
    assert.equal(JSON.parse(await readFile(join(temp, 'manifest.json'), 'utf8')).stages.comments.status, 'unavailable');
  } finally { await install.dispose(); }
});

test('fetchComments_CompletedResume_ExpectedNoSecondCommentCall', async () => {
  const calls: string[] = [];
  const install = await createTempInstall('comments-completed-resume');
  const temp = install.root;
  try {
    const deps = await commentDeps(calls, temp);
    assert.equal((await fetchComments({ url: 'https://youtu.be/abc123', limit: 5 }, deps)).exitCode, 0);
    assert.equal((await fetchComments({ url: 'https://youtu.be/abc123', limit: 5 }, deps)).exitCode, 0);
    assert.deepEqual(calls, ['comments']);
  } finally { await install.dispose(); }
});

test('fetchComments_LegacyFetchResume_ExpectedCommentOnlyWithoutMediaDownload', async () => {
  const calls: string[] = [];
  const install = await createTempInstall('comments-legacy-resume');
  const temp = install.root;
  try {
    const result = await fetchComments({ url: 'https://youtu.be/abc123', limit: 5 }, await commentDeps(calls, temp));
    assert.equal(result.exitCode, 0);
    assert.deepEqual(calls, ['comments']);
    const stored = JSON.parse(await readFile(join(temp, 'comments.json'), 'utf8')) as Array<Record<string, unknown>>;
    assert.deepEqual(Object.keys(stored[0] ?? {}).sort(), ['is_pinned', 'like_count', 'reply_count', 'text', 'timestamp']);
    assert.equal(JSON.stringify(stored).includes('SENTINEL'), false);
  } finally { await install.dispose(); }
});

test('fetchComments_ChangedLimitWithArtifact_ExpectedExit3AndPreservedFile', async () => {
  const calls: string[] = [];
  const install = await createTempInstall('comments-limit-conflict');
  const temp = install.root;
  try {
    const deps = await commentDeps(calls, temp);
    await fetchComments({ url: 'https://youtu.be/abc123', limit: 5 }, deps);
    const before = await readFile(join(temp, 'comments.json'), 'utf8');
    const result = await fetchComments({ url: 'https://youtu.be/abc123', limit: 6 }, deps);
    assert.equal(result.exitCode, 3);
    assert.equal(await readFile(join(temp, 'comments.json'), 'utf8'), before);
    assert.deepEqual(calls, ['comments']);
  } finally { await install.dispose(); }
});

test('fetchComments_RawYtDlpComments_ExpectedSanitizedRowsStored', async () => {
  const calls: string[] = [];
  const install = await createTempInstall('comments-raw-yt-dlp');
  try {
    const deps = await commentDeps(calls, install.root);
    deps.ytdlp.fetchComments = async () => {
      calls.push('comments');
      return [
        { parent: 'root', text: ' top comment ', like_count: '4', timestamp: '123', is_pinned: true, reply_count: '2', author: 'PRIVATE_AUTHOR', author_id: 'PRIVATE_ID', author_thumbnail: 'PRIVATE_THUMB', author_url: 'PRIVATE_URL' },
        { parent: 'reply-id', text: 'reply should be skipped', author: 'PRIVATE_REPLY' },
      ];
    };
    const result = await fetchComments({ url: 'https://youtu.be/abc123', limit: 5 }, deps);
    assert.equal(result.exitCode, 0);
    assert.deepEqual(JSON.parse(await readFile(join(install.root, 'comments.json'), 'utf8')), [
      { text: 'top comment', like_count: 4, timestamp: 123, is_pinned: true, reply_count: 2 },
    ]);
    assert.deepEqual(calls, ['comments']);
  } finally { await install.dispose(); }
});

test('fetchComments_ChangedLimitWithoutArtifact_ExpectedStageParametersReplaced', async () => {
  const calls: string[] = [];
  const install = await createTempInstall('comments-limit-replacement');
  try {
    const deps = await commentDeps(calls, install.root);
    await deps.manifest.recordOutcome('comments', 'unavailable', { limit: 5, sort: 'top' }, [], { count: 0 });
    const result = await fetchComments({ url: 'https://youtu.be/abc123', limit: 6 }, deps);
    assert.equal(result.exitCode, 0);
    assert.deepEqual(calls, ['comments']);
    const manifest = JSON.parse(await readFile(join(install.root, 'manifest.json'), 'utf8')) as {
      stages: { comments: { params: Record<string, unknown> } };
    };
    assert.deepEqual(manifest.stages.comments.params, { limit: 6, sort: 'top' });
  } finally { await install.dispose(); }
});

test('recordOutcome_ChangedStageParameters_ExpectedExplicitOutcomeReplacesStage', async () => {
  const calls: string[] = [];
  const install = await createTempInstall('manifest-explicit-outcome');
  try {
    const deps = await commentDeps(calls, install.root);
    await deps.manifest.recordOutcome('custom', 'unavailable', { limit: 5, sort: 'top' }, [], { count: 0 });
    await deps.manifest.recordOutcome('custom', 'disabled', { limit: 0, sort: 'top' }, [], { count: 0 });
    assert.equal(deps.manifest.getStage('custom')?.status, 'disabled');
    assert.deepEqual(deps.manifest.getStage('custom')?.params, { limit: 0, sort: 'top' });
  } finally { await install.dispose(); }
});

async function commentDeps(calls: string[], workDir: string, unavailable = false) {
  const item = { id: 'comments', name: 'video_abc123', workDir, libraryDir: workDir, docsOutputDir: workDir };
  const adapter = fakeAdapter(calls, videoInfo);
  adapter.fetchComments = async () => {
    calls.push('comments');
    if (unavailable) throw new Error('offline SENTINEL');
    return [{ parent: 'root', text: 'hello', author: 'SENTINEL' }];
  };
  return {
    ytdlp: adapter, workDir,
    manifest: await ManifestStore.open(item, urlSourceIdentity(videoInfo, 'https://youtu.be/abc123')),
  };
}

function deps(adapter: YtDlpAdapter, workDir?: string, resumed = false) {
  const root = workDir ?? join(process.cwd(), '_temp', 'unused-fetch-test');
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
