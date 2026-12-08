import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import type { InstallLayout } from '../src/layout.ts';
import { ProgressWriter } from '../src/progress.ts';
import { resolveTool } from '../src/tools.ts';

const layout: InstallLayout = {
  root: '/install', docsOutputDir: '/install/docs_output', docsOutputExtensions: ['.docx'],
  libraryDir: '/install/library', tempDir: '/install/_temp',
};

function runner(env: Readonly<Record<string, string | undefined>>, paths: Readonly<Record<string, string | undefined>> = {}) {
  const calls: string[] = [];
  return {
    calls,
    env,
    which: async (name: string) => { calls.push(`path:${name}`); return paths[name] ?? null; },
    bundled: async (name: string, root: string) => { calls.push(`bundled:${root}:${name}`); return paths[`bundled:${name}`] ?? null; },
  };
}

test('resolveTool_PrimaryOverride_ExpectedFirst', async () => {
  const lookup = runner({ VIDEO_DIGEST_FFMPEG: '/custom/ffmpeg', VIDEO_ANALYSIS_FFMPEG: '/legacy' });
  const result = await resolveTool('ffmpeg', 'FFMPEG', layout, lookup);
  assert.deepEqual(result, { path: '/custom/ffmpeg', origin: 'env' });
  assert.deepEqual(lookup.calls, []);
});

test('resolveTool_EmptyPrimaryOverride_ExpectedPathWithoutLegacy', async () => {
  let legacyRead = false;
  const env = { VIDEO_DIGEST_FFMPEG: '' } as Record<string, string | undefined>;
  Object.defineProperty(env, 'VIDEO_ANALYSIS_FFMPEG', { get: () => { legacyRead = true; return '/legacy'; } });
  const lookup = runner(env, { ffmpeg: '/path/ffmpeg' });
  const result = await resolveTool('ffmpeg', 'FFMPEG', layout, lookup);
  assert.deepEqual(result, { path: '/path/ffmpeg', origin: 'path' });
  assert.deepEqual(lookup.calls, ['path:ffmpeg']);
  assert.equal(legacyRead, false);
});

test('resolveTool_LegacyOnly_ExpectedLegacy', async () => {
  const lookup = runner({ VIDEO_ANALYSIS_FFMPEG: '/legacy/ffmpeg' });
  const result = await resolveTool('ffmpeg', 'FFMPEG', layout, lookup);
  assert.deepEqual(result, { path: '/legacy/ffmpeg', origin: 'env' });
  assert.deepEqual(lookup.calls, []);
});

test('resolveTool_PathAndBundledPresent_ExpectedPath', async () => {
  const lookup = runner({}, { ffmpeg: '/path/ffmpeg', 'bundled:ffmpeg': '/install/tools/ffmpeg' });
  const result = await resolveTool('ffmpeg', 'FFMPEG', layout, lookup);
  assert.deepEqual(result, { path: '/path/ffmpeg', origin: 'path' });
  assert.deepEqual(lookup.calls, ['path:ffmpeg']);
});

test('resolveTool_BundledOnly_ExpectedInstallRootTool', async () => {
  const lookup = runner({}, { 'bundled:ffmpeg': '/install/tools/ffmpeg' });
  const result = await resolveTool('ffmpeg', 'FFMPEG', layout, lookup);
  assert.deepEqual(result, { path: '/install/tools/ffmpeg', origin: 'bundled' });
  assert.deepEqual(lookup.calls, ['path:ffmpeg', 'bundled:/install:ffmpeg']);
});

test('ProgressWriter_TerminalUpdates_ExpectedThrottledAndFinalLine', () => {
  let now = 0;
  const output = new PassThrough();
  output.isTTY = true;
  let captured = '';
  output.on('data', (chunk: Buffer) => { captured += chunk.toString(); });
  const writer = new ProgressWriter({ stream: output, monotonic: () => now });
  writer.report({ message: 'FETCH 1%', percent: 1 });
  now = 0.1;
  writer.report({ message: 'FETCH 2%', percent: 2 });
  now = 0.6;
  writer.report({ message: 'FETCH 100%', percent: 100, final: true });
  assert.equal((captured.match(/\r/g) ?? []).length, 2);
  assert.ok(captured.endsWith('\n'));
});

test('ProgressWriter_RedirectedUpdates_ExpectedTenPercentBuckets', () => {
  const output = new PassThrough();
  let captured = '';
  output.on('data', (chunk: Buffer) => { captured += chunk.toString(); });
  const writer = new ProgressWriter({ stream: output, monotonic: () => 0 });
  for (const percent of [1, 4, 10, 11, 57, 99, 100]) writer.report({ message: `FETCH ${percent}%`, percent });
  writer.report({ message: 'FETCH 100%', percent: 100, final: true });
  assert.deepEqual(captured.trim().split('\n'), ['FETCH 1%', 'FETCH 10%', 'FETCH 20%', 'FETCH 30%', 'FETCH 40%', 'FETCH 50%', 'FETCH 60%', 'FETCH 70%', 'FETCH 80%', 'FETCH 90%', 'FETCH 100%']);
});

test('ProgressWriter_SecretInMessage_ExpectedRedacted', () => {
  const output = new PassThrough();
  let captured = '';
  output.on('data', (chunk: Buffer) => { captured += chunk.toString(); });
  new ProgressWriter({ stream: output, monotonic: () => 0 }).report({
    message: 'https://user:sentinel-secret@example.invalid/video?token=sentinel-secret OPENAI_API_KEY=sentinel-secret',
  });
  assert.equal(captured.includes('sentinel-secret'), false);
});
