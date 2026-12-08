import { join } from 'node:path';
import type {
  CommentFetchRequest, FetchArtifacts, FetchRequest, ProcessResult, ProcessRunner, ProcessSpec,
  ProgressSink, SubtitleFetchRequest, SubtitleFetchResult, YtDlpAdapter, YtDlpInfo,
} from './adapters.ts';

const MAX_COMMENTS = 100;

export type YtDlpAdapterOptions = {
  ffmpegPath?: string;
  jsRuntimePath?: string;
};

export class ProcessYtDlpAdapter implements YtDlpAdapter {
  private readonly executable: string;
  private readonly runner: ProcessRunner;
  private readonly options: YtDlpAdapterOptions;

  constructor(executable: string, runner: ProcessRunner, options: YtDlpAdapterOptions = {}) {
    this.executable = executable;
    this.runner = runner;
    this.options = options;
  }

  async inspect(url: string): Promise<YtDlpInfo> {
    const args = ['--dump-single-json', '--skip-download', '--no-warnings', '--no-playlist', ...this.commonArgs(false)];
    const result = await this.runner.run(this.spec(args, url));
    return parseJson(result);
  }

  async download(request: FetchRequest, sink: ProgressSink): Promise<FetchArtifacts> {
    const url = stringField(request.url);
    const destination = stringField(request.destination);
    const filenameStem = stringField(request.filenameStem);
    if (!url || !destination || !filenameStem) throw new YtDlpError('Invalid download request');
    const args = ['--newline', '--no-warnings', '--no-playlist', ...this.commonArgs(true), '--merge-output-format', 'mp4',
      '-J', '--no-simulate', '-P', destination, '-o', join(destination, `${filenameStem}.%(ext)s`),
      '--use-postprocessor', 'SponsorBlock:when=after_filter'];
    const result = await this.runner.stream(this.spec(args, url), (event) => sink(progressEvent(event)));
    return { info: parseJson(result) };
  }

  async fetchSubtitles(request: SubtitleFetchRequest): Promise<SubtitleFetchResult> {
    const url = stringField(request.url);
    const destination = stringField(request.destination);
    const languages = stringArray(request.languages);
    if (!url || !destination) throw new YtDlpError('Invalid subtitle request');
    // -J implies --simulate, which would skip writing subtitle files; --no-simulate keeps Python's writesubtitles behaviour.
    const args = ['--dump-single-json', '--no-warnings', '--no-playlist', '--skip-download', '--no-simulate', '--write-subs',
      '--write-auto-subs', '--ignore-errors', '--sub-langs', languages.join(','), '-P', destination, ...this.commonArgs(false)];
    const info = await this.runJson(args, url);
    const subtitles = isRecord(info.requested_subtitles) ? info.requested_subtitles : {};
    return { savedLanguages: Object.keys(subtitles) };
  }

  async fetchComments(request: CommentFetchRequest): Promise<unknown[]> {
    const url = stringField(request.url);
    const limit = request.limit;
    if (!url || typeof limit !== 'number' || !Number.isInteger(limit) || limit < 0 || limit > MAX_COMMENTS) {
      throw new YtDlpError(`Comment limit must be between 0 and ${MAX_COMMENTS}`);
    }
    const args = ['--dump-single-json', '--no-warnings', '--no-playlist', '--skip-download', '--get-comments',
      '--extractor-args', `youtube:comment_sort=top;max_comments=${limit},${limit},0,0,1`, ...this.commonArgs(false)];
    const info = await this.runJson(args, url);
    return Array.isArray(info.comments) ? info.comments : [];
  }

  private async runJson(args: string[], url: string): Promise<Record<string, unknown>> {
    return parseJson(await this.runner.run(this.spec(args, url)));
  }

  // The URL always follows `--` so a value starting with `-` can never be parsed as a yt-dlp option.
  private spec(args: string[], url: string): ProcessSpec {
    if (!isHttpUrl(url)) throw new YtDlpError('yt-dlp accepts only absolute http(s) URLs');
    return { command: this.executable, args: [...args, '--', url] };
  }

  private commonArgs(download: boolean): string[] {
    const args = ['--quiet', ...(download ? ['--progress'] : ['--no-progress']), '--restrict-filenames'];
    if (this.options.ffmpegPath) args.push('--ffmpeg-location', this.options.ffmpegPath);
    if (this.options.jsRuntimePath) args.push('--js-runtimes', `${runtimeName(this.options.jsRuntimePath)}:${this.options.jsRuntimePath}`);
    return args;
  }
}

export class YtDlpError extends Error {
  readonly exitCode = 1;
}

function parseJson(result: ProcessResult): Record<string, unknown> {
  if (result.exitCode !== 0 || result.failure) throw new YtDlpError(boundedError(result));
  try {
    const parsed: unknown = JSON.parse(result.stdout);
    if (isRecord(parsed)) return parsed;
  } catch { /* malformed tool output is a processing failure */ }
  throw new YtDlpError(`yt-dlp returned malformed JSON${bounded(result.stderr) ? `: ${bounded(result.stderr)}` : ''}`);
}

function boundedError(result: ProcessResult): string {
  return `yt-dlp failed${bounded(result.stderr) ? `: ${bounded(result.stderr)}` : ''}`;
}

function bounded(value: string): string {
  return value.replace(/https?:\/\/[^\s]+/gi, '[redacted URL]').replace(/\s+/g, ' ').slice(0, 1000);
}

function progressEvent(event: { message: string; percent?: number; final?: boolean }): { message: string; percent?: number; final?: boolean } {
  if (typeof event.percent === 'number' && Number.isFinite(event.percent)) {
    return { message: 'FETCH', percent: Math.min(100, Math.max(0, event.percent)) };
  }
  const match = event.message.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
  return match ? { message: 'FETCH', percent: Number(match[1]) } : { message: 'FETCH' };
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function stringField(value: unknown): string | undefined { return typeof value === 'string' && value ? value : undefined; }
function stringArray(value: unknown): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []; }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }

function runtimeName(path: string): string {
  const file = path.split(/[\\/]/).at(-1) ?? path;
  return (file.match(/^[^.]+/)?.[0] ?? file).toLowerCase();
}
