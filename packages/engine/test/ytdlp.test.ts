import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { ProcessYtDlpAdapter, YtDlpError } from '../src/ytdlp.ts';
import { CapturingProcessRunner } from './helpers/fake-adapters.ts';

test('ProcessYtDlpAdapter_Inspect_ExpectedSingleVideoJsonArguments', async () => {
  const runner = new CapturingProcessRunner({ stdout: '{"id":"abc","title":"A"}' });
  const adapter = new ProcessYtDlpAdapter('C:/tools/yt-dlp.exe', runner);
  const result = await adapter.inspect('https://example.test/watch?v=abc');
  assert.equal(result.id, 'abc');
  assert.deepEqual(runner.calls[0]?.args, [
    '--dump-single-json', '--skip-download', '--no-warnings', '--no-playlist', '--quiet',
    '--no-progress', '--restrict-filenames', '--', 'https://example.test/watch?v=abc',
  ]);
});

test('ProcessYtDlpAdapter_Download_ExpectedSponsorBlockPostprocessorWithoutModification', async () => {
  const runner = new CapturingProcessRunner({ stdout: '{"requested_downloads":[{"filepath":"C:/work/a.mp4"}]}', stderr: '[download] 35.5% of 1MiB\nother output' });
  const adapter = new ProcessYtDlpAdapter('yt-dlp', runner, { ffmpegPath: 'C:/tools/ffmpeg.exe', jsRuntimePath: 'C:/tools/deno.exe' });
  const progress: number[] = [];
  await adapter.download({ url: 'https://example.test/v', destination: 'C:/my work', filenameStem: 'a',
    sponsorBlockCategories: ['sponsor', 'intro'], removeSponsorSegments: false }, (event) => {
    if (event.percent !== undefined) progress.push(event.percent);
  });
  assert.deepEqual(runner.calls[0]?.args, [
    '--newline', '--no-warnings', '--no-playlist', '--quiet', '--progress', '--restrict-filenames',
    '--ffmpeg-location', 'C:/tools/ffmpeg.exe', '--js-runtimes', 'deno:C:/tools/deno.exe',
    '--merge-output-format', 'mp4', '-J', '--no-simulate', '-P', 'C:/my work',
    '-o', join('C:/my work', 'a.%(ext)s'), '--use-postprocessor', 'SponsorBlock:when=after_filter',
    '--', 'https://example.test/v',
  ]);
  assert.ok(!runner.calls[0]?.args.includes('--no-progress'));
  assert.ok(!runner.calls[0]?.args.includes('--sponsorblock-remove'));
  assert.ok(!runner.calls[0]?.args.includes('--sponsorblock-mark'));
  assert.deepEqual(progress, [35.5]);
});

test('ProcessYtDlpAdapter_Subtitles_ExpectedSkipDownload', async () => {
  const runner = new CapturingProcessRunner({ stdout: '{"requested_subtitles":{}}' });
  const adapter = new ProcessYtDlpAdapter('yt-dlp', runner, { ffmpegPath: 'C:/tools/ffmpeg.exe', jsRuntimePath: 'C:/tools/node.exe' });
  await adapter.fetchSubtitles({ url: 'https://example.test/v', destination: 'C:/work', languages: ['fr', 'en'], skipDownload: true });
  assert.deepEqual(runner.calls[0]?.args, [
    '--dump-single-json', '--no-warnings', '--no-playlist', '--skip-download', '--no-simulate', '--write-subs',
    '--write-auto-subs', '--ignore-errors', '--sub-langs', 'fr,en', '-P', 'C:/work', '--quiet',
    '--no-progress', '--restrict-filenames', '--ffmpeg-location', 'C:/tools/ffmpeg.exe',
    '--js-runtimes', 'node:C:/tools/node.exe', '--', 'https://example.test/v',
  ]);
});

test('ProcessYtDlpAdapter_Comments_ExpectedTopLevelLimit', async () => {
  const runner = new CapturingProcessRunner({ stdout: '{"comments":[{"text":"a","parent":"root"}]}' });
  const adapter = new ProcessYtDlpAdapter('yt-dlp', runner);
  assert.deepEqual(await adapter.fetchComments({ url: 'https://example.test/v', limit: 3 }), [{ text: 'a', parent: 'root' }]);
  assert.deepEqual(runner.calls[0]?.args, [
    '--dump-single-json', '--no-warnings', '--no-playlist', '--skip-download', '--get-comments',
    '--extractor-args', 'youtube:comment_sort=top;max_comments=3,3,0,0,1', '--quiet',
    '--no-progress', '--restrict-filenames', '--', 'https://example.test/v',
  ]);
});

test('ProcessYtDlpAdapter_OptionalToolsAbsent_ExpectedNoToolFlags', async () => {
  const runner = new CapturingProcessRunner({ stdout: '{"id":"x"}' });
  await new ProcessYtDlpAdapter('yt-dlp', runner).inspect('https://example.test/v');
  assert.ok(!runner.calls[0]?.args.includes('--ffmpeg-location'));
  assert.ok(!runner.calls[0]?.args.includes('--js-runtimes'));
});

test('ProcessYtDlpAdapter_Download_ExpectedFinalPostprocessedInfoJson', async () => {
  const runner = new CapturingProcessRunner({ stdout: '{"requested_downloads":[{"filepath":"a.mp4"}],"sponsorblock_chapters":[]}' });
  const result = await new ProcessYtDlpAdapter('yt-dlp', runner).download({
    url: 'https://example.test/v', destination: 'work', filenameStem: 'a',
  }, () => {});
  assert.deepEqual(result.info, { requested_downloads: [{ filepath: 'a.mp4' }], sponsorblock_chapters: [] });
  assert.ok(runner.calls[0]?.args.includes('-J'));
  assert.ok(runner.calls[0]?.args.includes('--no-simulate'));
  assert.ok(!runner.calls[0]?.args.includes('--print-json'));
});

test('ProcessYtDlpAdapter_MalformedJson_ExpectedExit1', async () => {
  const adapter = new ProcessYtDlpAdapter('yt-dlp', new CapturingProcessRunner({ stdout: '{bad', stderr: 'bounded' }));
  await assert.rejects(adapter.inspect('https://example.test/v'), (error: unknown) =>
    typeof error === 'object' && error !== null && 'exitCode' in error && error.exitCode === 1);
});

test('ProcessYtDlpAdapter_UrlWithShellCharacters_ExpectedLiteralArgument', async () => {
  const url = 'https://example.test/v?x=$(whoami)&q=hello;world';
  const runner = new CapturingProcessRunner({ stdout: '{"id":"x"}' });
  await new ProcessYtDlpAdapter('yt-dlp', runner).inspect(url);
  assert.equal(runner.calls[0]?.args.at(-1), url);
  assert.equal(runner.calls[0]?.shell, false);
});

test('ProcessYtDlpAdapter_CredentialUrlFailure_ExpectedUrlRedactedFromError', async () => {
  const secretUrl = 'https://name:secret@example.test/video';
  const runner = new CapturingProcessRunner({ exitCode: 1, stderr: `failed ${secretUrl}` });
  await assert.rejects(new ProcessYtDlpAdapter('yt-dlp', runner).inspect(secretUrl), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.ok(!error.message.includes('name:secret'));
    assert.ok(error.message.includes('[redacted URL]'));
    return true;
  });
});

test('ProcessYtDlpAdapter_AllCalls_ExpectedOptionTerminatorBeforeUrl', async () => {
  // Arrange
  const url = 'https://example.test/v';
  const runner = new CapturingProcessRunner({ stdout: '{"id":"x"}' });
  const adapter = new ProcessYtDlpAdapter('yt-dlp', runner);

  // Act
  await adapter.inspect(url);
  await adapter.download({ url, destination: 'work', filenameStem: 'a', info: {} }, () => {});
  await adapter.fetchSubtitles({ url, destination: 'work', languages: ['fr'], skipDownload: true });
  await adapter.fetchComments({ url, limit: 1 });

  // Assert
  assert.deepEqual(runner.calls.map((call) => call.args.slice(-2)), Array(4).fill(['--', url]));
});

test('ProcessYtDlpAdapter_NonHttpUrl_ExpectedRefusedBeforeProcess', async () => {
  // Arrange
  const runner = new CapturingProcessRunner({ stdout: '{"id":"x"}' });
  const adapter = new ProcessYtDlpAdapter('yt-dlp', runner);

  // Act
  const refusal = adapter.inspect('--exec=calc');

  // Assert
  await assert.rejects(refusal, YtDlpError);
  assert.equal(runner.calls.length, 0);
});
