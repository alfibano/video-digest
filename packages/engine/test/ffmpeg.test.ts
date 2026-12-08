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
    '-hide_banner', '-loglevel', 'info', '-copyts', '-i', 'input file.mp4', '-an', '-vf',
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
    spawnProcess: () => rawChild('frame: pts:0 pts_time:1.25 s:2x1\nframe: pts:1 pts_time:3.5 s:1x1\n', [1,2,3,4,5,6,7,8,9]),
  });
  const frames = [];
  for await (const frame of adapter.streamRawFrames({ source: 'x', intervalSeconds: 1, adaptive: true })) frames.push(frame);
  assert.deepEqual(frames.map(({ ptsSeconds, width, height, rgb }) => [ptsSeconds, width, height, [...rgb]]), [
    [1.25, 2, 1, [1,2,3,4,5,6]], [3.5, 1, 1, [7,8,9]],
  ]);
});

test('FfmpegAdapter_IncompleteFrame_ExpectedExit1', async () => {
  const adapter = makeRawAdapter('frame pts_time:0.5 s:2x1\n', [1,2,3]);
  await assert.rejects(Array.fromAsync(adapter.streamRawFrames(request)), /incomplete raw frame/);
});

test('FfmpegAdapter_UnmatchedRawBytes_ExpectedExit1', async () => {
  const adapter = makeRawAdapter('', [1,2,3]);
  await assert.rejects(Array.fromAsync(adapter.streamRawFrames(request)), /without matching showinfo/);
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
    '-hide_banner', '-loglevel', 'error', '-y', '-i', 'video.mp4', '-vn', '-af',
    'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', 'audio.wav',
  ]);
});

test('FfmpegAdapter_ExactFrame_ExpectedSeekingAndQualityTwo', async () => {
  const runner = new CapturingRunner({ exitCode: 0, stdout: '', stderr: '' });
  await new FfmpegAdapterImpl({ command: 'ffmpeg', runner }).extractExactFrame({
    source: 'source video.mp4', timeSeconds: 12.3456, target: 'at/frame.jpg',
  });
  assert.deepEqual(runner.calls[0]?.args, [
    '-hide_banner', '-loglevel', 'error', '-y', '-ss', '12.346', '-i', 'source video.mp4',
    '-frames:v', '1', '-q:v', '2', 'at/frame.jpg',
  ]);
});

const request = { source: 'video.mp4', intervalSeconds: 1, adaptive: true };

function makeRawAdapter(stderr: string, bytes: number[]): FfmpegAdapterImpl {
  return new FfmpegAdapterImpl({ command: 'ffmpeg', runner: new CapturingRunner({ exitCode: 0, stdout: '', stderr: '' }), spawnProcess: () => rawChild(stderr, bytes) as never });
}

function rawChild(stderr: string, bytes: number[]): ChildProcess {
  const child = new EventEmitter() as EventEmitter & { stdout: Readable; stderr: Readable; kill: () => void };
  child.stdout = Readable.from([Buffer.from(bytes)]);
  child.stderr = Readable.from([Buffer.from(stderr)]);
  child.kill = () => { child.emit('close', null); };
  queueMicrotask(() => child.emit('close', 0));
  return child as unknown as ChildProcess;
}
