import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { PassThrough, Readable } from 'node:stream';
import { test } from 'node:test';
import { FfmpegAdapterImpl } from '../src/ffmpeg.ts';
import type { ProcessResult, ProcessRunner, ProcessSpec } from '../src/adapters.ts';
import { createTempInstall } from './helpers/temp-install.ts';

class CapturingRunner implements ProcessRunner {
  readonly calls: ProcessSpec[] = [];
  private readonly result: ProcessResult;
  constructor(result: ProcessResult) { this.result = result; }
  async run(spec: ProcessSpec): Promise<ProcessResult> { this.calls.push(spec); return this.result; }
  async stream(spec: ProcessSpec): Promise<ProcessResult> { this.calls.push(spec); return this.result; }
}

test('FfmpegAdapter_AdaptiveRawStream_ExpectedCopyPtsAndOneFps', async () => {
  const runner = new CapturingRunner({ exitCode: 0, stdout: '', stderr: '' });
  const calls: string[][] = [];
  const adapter = new FfmpegAdapterImpl({ command: 'ffmpeg', runner, spawnProcess: (_command, args) => { calls.push([...args]); return rawChild('', []); } });
  await Array.fromAsync(adapter.streamRawFrames({ source: 'input file.mp4', intervalSeconds: 2, adaptive: true }))
  assert.deepEqual(calls[0], [
    '-hide_banner', '-loglevel', 'info', '-copyts', '-protocol_whitelist', 'file', '-i', 'input file.mp4', '-an', '-vf',
    'fps=1,scale=960:-2,format=rgb24,showinfo', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
  ]);
});

test('FfmpegAdapter_FixedRawStream_ExpectedConfiguredFps', async () => {
  const runner = new CapturingRunner({ exitCode: 0, stdout: '', stderr: '' });
  const calls: string[][] = [];
  const adapter = new FfmpegAdapterImpl({ command: 'ffmpeg', runner, spawnProcess: (_command, args) => { calls.push([...args]); return rawChild('', []); } });
  await Array.fromAsync(adapter.streamRawFrames({ source: 'input.mp4', intervalSeconds: 2.5, adaptive: false }))
  assert.ok(calls[0]?.includes('fps=1/2.5,scale=960:-2,format=rgb24,showinfo'));
});

test('FfmpegAdapter_ShowinfoAndRawBytes_ExpectedAlignedFrames', async () => {
  const adapter = new FfmpegAdapterImpl({
    command: 'ffmpeg', runner: new CapturingRunner({ exitCode: 0, stdout: '', stderr: '' }),
    spawnProcess: () => rawChild(showinfoLine('1.25', '960x1', 0) + showinfoLine('3.5', '960x1', 1), Array.from({ length: 5760 }, (_, index) => index % 251)),
  });
  const frames = [];
  for await (const frame of adapter.streamRawFrames({ source: 'x', intervalSeconds: 1, adaptive: true })) frames.push(frame);
  assert.deepEqual(frames.map(({ ptsSeconds, width, height, rgb }) => [ptsSeconds, width, height, rgb.length, rgb[0], rgb[1]]), [
    [1.25, 960, 1, 2880, 0, 1], [3.5, 960, 1, 2880, 119, 120],
  ]);
});

test('FfmpegAdapter_IncompleteFrame_ExpectedExit1', async () => {
  const adapter = makeRawAdapter(capturedShowinfoLine, []);
  await assert.rejects(Array.fromAsync(adapter.streamRawFrames(request)), /incomplete raw frame/);
});

test('FfmpegAdapter_UnmatchedRawBytes_ExpectedExit1', async () => {
  const adapter = makeRawAdapter('', [1,2,3]);
  await assert.rejects(Array.fromAsync(adapter.streamRawFrames(request)), /without matching showinfo/);
});

test('FfmpegAdapter_MetadataLineImitatingShowinfo_ExpectedIgnored', async () => {
  const adapter = makeRawAdapter('untrusted metadata: pts_time:1 s:99999x99999\n', []);
  assert.deepEqual(await Array.fromAsync(adapter.streamRawFrames(request)), []);
});

test('FfmpegAdapter_ShowinfoWidthNotScaleTarget_ExpectedExit1', async () => {
  const adapter = makeRawAdapter(showinfoLine('1', '959x720', 0), []);
  await assert.rejects(Array.fromAsync(adapter.streamRawFrames(request)), /width.*960|960.*width/i);
});

test('FfmpegAdapter_ShowinfoHeightOutOfBounds_ExpectedExit1', async () => {
  for (const height of [0, 4097]) {
    const adapter = makeRawAdapter(showinfoLine('1', `960x${height}`, 0), []);
    await assert.rejects(Array.fromAsync(adapter.streamRawFrames(request)), /height.*4096|4096.*height/i);
  }
});

test('FfmpegAdapter_AllCommands_ExpectedFileOnlyProtocolWhitelist', async () => {
  const runner = new CapturingRunner({ exitCode: 0, stdout: '', stderr: 'Duration: 00:00:01.000' });
  const rawArgs: string[][] = [];
  const adapter = new FfmpegAdapterImpl({ command: 'ffmpeg', runner, spawnProcess: (_command, args) => { rawArgs.push([...args]); return rawChild('', []); } });
  await adapter.probe('probe.mp4');
  await adapter.extractAudio({ source: 'audio.mp4', target: 'audio.wav' });
  await Array.fromAsync(adapter.streamRawFrames(request));
  await adapter.extractExactFrame({ source: 'exact.mp4', timeSeconds: 1, target: 'exact.jpg' });
  const commands = [...runner.calls.map(({ args }) => args), ...rawArgs];
  assert.equal(commands.length, 4);
  for (const args of commands) {
    const inputIndex = args.indexOf('-i');
    assert.ok(inputIndex > 0);
    assert.deepEqual(args.slice(inputIndex - 2, inputIndex), ['-protocol_whitelist', 'file']);
  }
});

test('FfmpegAdapter_Abort_ExpectedChildTreeTerminated', { timeout: 3000 }, async () => {
  const install = await createTempInstall('ffmpeg-abort');
  const controller = new AbortController();
  let killed = false;
  try {
    const adapter = new FfmpegAdapterImpl({
      command: 'ffmpeg', runner: new CapturingRunner({ exitCode: 0, stdout: '', stderr: '' }),
      terminate: async (target) => { target.kill(); },
      spawnProcess: () => {
        const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill: () => void };
        child.stdout = new PassThrough(); child.stderr = new PassThrough();
        child.kill = () => { killed = true; child.stdout.destroy(); child.stderr.destroy(); child.emit('close', null); };
        return child as unknown as ChildProcess;
      },
    });
    const pending = (async () => { await Array.fromAsync(adapter.streamRawFrames({ ...request, signal: controller.signal })) })();
    await new Promise<void>((resolve) => setImmediate(resolve));
    controller.abort();
    await assert.rejects(pending, /aborted/);
    assert.equal(killed, true);
    assert.ok(install.root.includes('_temp'));
  } finally { await install.dispose(); }
});

test('FfmpegAdapter_Audio_ExpectedClockPreservingWavArguments', async () => {
  const runner = new CapturingRunner({ exitCode: 0, stdout: '', stderr: 'Duration: 01:02:03.500, start: 0.000, bitrate: 1 kb/s\n Audio: pcm_s16le' });
  const adapter = new FfmpegAdapterImpl({ command: 'ffmpeg', runner });
  assert.deepEqual(await adapter.probe('video.mp4'), { durationSeconds: 3723.5, hasAudio: true });
  await adapter.extractAudio({ source: 'video.mp4', target: 'audio.wav' });
  assert.deepEqual(runner.calls[1]?.args, [
    '-hide_banner', '-loglevel', 'error', '-y', '-protocol_whitelist', 'file', '-i', 'video.mp4', '-vn', '-af',
    'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', 'audio.wav',
  ]);
});

test('FfmpegAdapter_ExactFrame_ExpectedSeekingAndQualityTwo', async () => {
  const runner = new CapturingRunner({ exitCode: 0, stdout: '', stderr: '' });
  await new FfmpegAdapterImpl({ command: 'ffmpeg', runner }).extractExactFrame({
    source: 'source video.mp4', timeSeconds: 12.3456, target: 'at/frame.jpg',
  });
  assert.deepEqual(runner.calls[0]?.args, [
    '-hide_banner', '-loglevel', 'error', '-y', '-ss', '12.346', '-protocol_whitelist', 'file', '-i', 'source video.mp4',
    '-frames:v', '1', '-q:v', '2', 'at/frame.jpg',
  ]);
});

const request = { source: 'video.mp4', intervalSeconds: 1, adaptive: true };

function makeRawAdapter(stderr: string, bytes: number[]): FfmpegAdapterImpl {
  return new FfmpegAdapterImpl({ command: 'ffmpeg', runner: new CapturingRunner({ exitCode: 0, stdout: '', stderr: '' }), spawnProcess: () => rawChild(stderr, bytes) as never });
}

function showinfoLine(pts: string, dimensions: string, index: number): string {
  return `[Parsed_showinfo_2 @ 0000016ffd6ab980] n:   ${index} pts:      0 pts_time:${pts} duration:      1 duration_time:1 fmt:rgb24 cl:unspecified sar:1/1 s:${dimensions} i:P iskey:1 type:I checksum:48C729FC\n`;
}

const capturedShowinfoLine = '[Parsed_showinfo_2 @ 0000016ffd6ab980] n:   0 pts:      0 pts_time:0       duration:      1 duration_time:1       fmt:rgb24 cl:unspecified sar:1/1 s:960x720 i:P iskey:1 type:I checksum:48C729FC plane_checksum:[48C729FC] mean:[127] stdev:[124.8]\n';

function rawChild(stderr: string, bytes: number[]): ChildProcess {
  const child = new EventEmitter() as EventEmitter & { stdout: Readable; stderr: Readable; kill: () => void };
  child.stdout = Readable.from([Buffer.from(bytes)]);
  child.stderr = Readable.from([Buffer.from(stderr)]);
  child.kill = () => { child.emit('close', null); };
  queueMicrotask(() => child.emit('close', 0));
  return child as unknown as ChildProcess;
}
