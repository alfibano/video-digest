import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import type {
  AudioRequest, ExactFrameRequest, FfmpegAdapter, FrameStreamRequest, MediaProbe, ProcessRunner, ProcessSpec, RawFrame,
} from './adapters.ts';
import { ExitCode } from './contracts.ts';
import { terminateChildTree } from './process.ts';

export class FfmpegError extends Error {
  readonly exitCode = ExitCode.ProcessingFailure;
}

export type FfmpegAdapterOptions = {
  command: string;
  runner: ProcessRunner;
  spawnProcess?: (command: string, args: readonly string[], spec: ProcessSpec) => ChildProcess;
  terminate?: (child: ChildProcess) => Promise<void>;
};

export class FfmpegAdapterImpl implements FfmpegAdapter {
  private readonly command: string;
  private readonly runner: ProcessRunner;
  private readonly spawnProcess: (command: string, args: readonly string[], spec: ProcessSpec) => ChildProcess;
  private readonly terminate: (child: ChildProcess) => Promise<void>;

  constructor(options: FfmpegAdapterOptions) {
    this.command = options.command;
    this.runner = options.runner;
    this.terminate = options.terminate ?? terminateChildTree;
    this.spawnProcess = options.spawnProcess ?? ((command, args, spec) => spawn(command, [...args], {
      shell: false, windowsHide: true, detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'], ...(spec.cwd ? { cwd: spec.cwd } : {}),
      env: spec.env ? { ...spec.env } : process.env,
    }));
  }

  async probe(source: string): Promise<MediaProbe> {
    const result = await this.runner.run(this.spec(['-hide_banner', '-protocol_whitelist', 'file', '-i', source]));
    const match = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(result.stderr);
    if (!match) throw new FfmpegError(`not a readable video: ${source}`);
    return { durationSeconds: Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]), hasAudio: /Audio:/.test(result.stderr) };
  }

  async extractAudio(request: AudioRequest): Promise<void> {
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-protocol_whitelist', 'file', '-i', request.source, '-vn', '-af',
      'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', request.target];
    await this.runChecked(args, request);
  }

  async *streamRawFrames(request: FrameStreamRequest): AsyncIterable<RawFrame> {
    validateFrameRequest(request);
    const rate = request.adaptive ? '1' : `1/${request.intervalSeconds}`;
    const args = ['-hide_banner', '-loglevel', 'info', '-copyts', '-protocol_whitelist', 'file', '-i', request.source, '-an', '-vf',
      `fps=${rate},scale=960:-2,format=rgb24,showinfo`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'];
    const spec = this.spec(args, request);
    const child = this.spawnProcess(this.command, args, spec);
    const close = waitForClose(child).catch(() => 1);
    const raw = new RawByteReader(child.stdout!);
    let interrupted: 'aborted' | 'timeout' | undefined;
    let termination: Promise<void> | undefined;
    let rejectInterrupted: (error: Error) => void = () => undefined;
    const interruptedPromise = new Promise<never>((_resolve, reject) => { rejectInterrupted = reject; });
    void interruptedPromise.catch(() => undefined);
    const stop = (reason: 'aborted' | 'timeout') => {
      if (interrupted) return;
      interrupted = reason;
      rejectInterrupted(new FfmpegError(`ffmpeg frame pass ${reason}`));
      termination = this.terminate(child);
      child.stdout?.destroy();
      child.stderr?.destroy();
    };
    const onAbort = () => stop('aborted');
    const timer = request.timeoutMs === undefined ? undefined : setTimeout(() => stop('timeout'), request.timeoutMs);
    request.signal?.addEventListener('abort', onAbort, { once: true });
    if (request.signal?.aborted) onAbort();
    const stderrLines = createInterface({ input: child.stderr!, crlfDelay: Infinity });
    try {
      const lines = stderrLines[Symbol.asyncIterator]();
      while (true) {
        const nextLine = await Promise.race([lines.next(), interruptedPromise]);
        if (nextLine.done) break;
        const line = nextLine.value;
        const record = parseShowinfo(line);
        if (!record) continue;
        validateShowinfoDimensions(record.width, record.height);
        const rgb = await Promise.race([raw.readExact(record.width * record.height * 3), interruptedPromise]);
        if (rgb.length !== record.width * record.height * 3) throw new FfmpegError(`ffmpeg returned an incomplete raw frame (${rgb.length} of ${record.width * record.height * 3} bytes)`);
        yield { ptsSeconds: record.ptsSeconds, width: record.width, height: record.height, rgb };
      }
      if (await raw.hasTrailingBytes()) throw new FfmpegError('ffmpeg returned raw frames without matching showinfo PTS records');
      const code = await Promise.race([close, interruptedPromise]);
      if (interrupted) throw new FfmpegError(`ffmpeg frame pass ${interrupted}`);
      if (code !== 0) throw new FfmpegError('ffmpeg frame pass failed');
    } finally {
      if (timer) clearTimeout(timer);
      request.signal?.removeEventListener('abort', onAbort);
      stderrLines.close();
      if (child.exitCode === null) await (termination ?? this.terminate(child));
    }
  }

  async extractExactFrame(request: ExactFrameRequest): Promise<void> {
    await this.runChecked(['-hide_banner', '-loglevel', 'error', '-y', '-ss', request.timeSeconds.toFixed(3),
      '-protocol_whitelist', 'file', '-i', request.source, '-frames:v', '1', '-q:v', '2', request.target], request);
  }

  private async runChecked(args: string[], request: { signal?: AbortSignal; timeoutMs?: number }): Promise<void> {
    const result = await this.runner.run(this.spec(args, request));
    if (result.exitCode !== 0 || result.failure) throw new FfmpegError(`ffmpeg failed: ${result.stderr.trim().slice(-500)}`);
  }

  private spec(args: string[], request: { signal?: AbortSignal; timeoutMs?: number } = {}): ProcessSpec {
    return { command: this.command, args, ...(request.signal ? { signal: request.signal } : {}),
      ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }) };
  }
}

function parseShowinfo(line: string): { ptsSeconds: number; width: number; height: number } | undefined {
  const match = /^\[Parsed_showinfo_\d+ @ [^\]]+\] n:\s*\d+ .*?\bpts_time:([-+]?\d+(?:\.\d+)?).*?\bs:(\d+)x(\d+)/.exec(line);
  if (!match) return undefined;
  return { ptsSeconds: Number(match[1]), width: Number(match[2]), height: Number(match[3]) };
}

function validateShowinfoDimensions(width: number, height: number): void {
  if (width !== 960) throw new FfmpegError(`ffmpeg showinfo width must match the 960 pixel scale target (received ${width})`);
  if (height < 1 || height > 4096) throw new FfmpegError(`ffmpeg showinfo height must be between 1 and 4096 pixels (received ${height})`);
}

class RawByteReader {
  private readonly chunks: AsyncIterator<unknown>;
  private pending = Buffer.alloc(0);
  private ended = false;
  constructor(stream: NodeJS.ReadableStream) { this.chunks = stream[Symbol.asyncIterator](); }
  async readExact(size: number): Promise<Buffer> {
    const parts: Buffer[] = [];
    let length = 0;
    while (length < size && !this.ended) {
      if (!this.pending.length) await this.next();
      const count = Math.min(size - length, this.pending.length);
      parts.push(this.pending.subarray(0, count));
      length += count;
      this.pending = this.pending.subarray(count);
    }
    return Buffer.concat(parts, length);
  }
  async hasTrailingBytes(): Promise<boolean> {
    while (!this.pending.length && !this.ended) await this.next();
    return this.pending.length > 0;
  }
  private async next(): Promise<void> {
    const item = await this.chunks.next();
    this.ended = item.done === true;
    if (!this.ended) this.pending = Buffer.from(item.value as Uint8Array);
  }
}

function waitForClose(child: ChildProcess): Promise<number | null> {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve(code));
  });
}

function validateFrameRequest(request: FrameStreamRequest): void {
  if (!Number.isFinite(request.intervalSeconds) || request.intervalSeconds <= 0) throw new FfmpegError('frame interval must be positive');
}
