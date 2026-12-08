import { stderr } from 'node:process';
import type { Writable } from 'node:stream';
import type { ProgressEvent } from './adapters.ts';

export type ProgressWriterOptions = {
  stream?: Writable & { isTTY?: boolean };
  monotonic?: () => number;
};

export class ProgressWriter {
  private readonly stream: Writable & { isTTY?: boolean };
  private readonly monotonic: () => number;
  private readonly terminal: boolean;
  private lastUpdate: number | undefined;
  private lastBucket = 0;
  private started = false;

  constructor(options: ProgressWriterOptions = {}) {
    this.stream = options.stream ?? stderr;
    this.monotonic = options.monotonic ?? (() => performance.now() / 1000);
    this.terminal = this.stream.isTTY === true;
  }

  report(event: ProgressEvent): void {
    const message = redactSecrets(event.message);
    if (this.terminal) this.reportTerminal(message, event);
    else this.reportRedirected(message, event);
  }

  private reportTerminal(message: string, event: ProgressEvent): void {
    const now = this.monotonic();
    if (this.lastUpdate !== undefined && now - this.lastUpdate < 0.5 && !event.final) return;
    this.stream.write(`\r${renderMessage(message, event.percent, event.final)}`);
    if (event.final) this.stream.write('\n');
    this.lastUpdate = now;
    this.started = true;
  }

  private reportRedirected(message: string, event: ProgressEvent): void {
    if (event.final) {
      this.writeLine(renderMessage(message, event.percent, true));
      return;
    }
    if (event.percent === undefined || !Number.isFinite(event.percent)) {
      if (!this.started) this.writeLine(message);
      return;
    }
    if (!this.started) this.writeLine(message);
    const bucket = Math.min(9, Math.max(0, Math.floor(event.percent / 10)));
    for (let crossed = this.lastBucket + 1; crossed <= bucket; crossed += 1) {
      this.writeLine(renderMessage(message, crossed * 10, false));
    }
    this.lastBucket = Math.max(this.lastBucket, bucket);
  }

  private writeLine(message: string): void {
    this.stream.write(`${message}\n`);
    this.started = true;
  }
}

function renderMessage(message: string, percent: number | undefined, final = false): string {
  if (final && percent !== undefined) percent = 100;
  if (percent === undefined || !Number.isFinite(percent)) return message;
  const formatted = `${Number.isInteger(percent) ? percent : percent.toFixed(1)}%`;
  return /\d+(?:\.\d+)?%/.test(message) ? message.replace(/\d+(?:\.\d+)?%/, formatted) : `${message} ${formatted}`;
}

function redactSecrets(message: string): string {
  return message
    .replace(/\b((?:OPENAI|ANTHROPIC|GOOGLE|GEMINI|VIDEO_DIGEST|VIDEO_ANALYSIS)_[A-Z0-9_]*(?:KEY|TOKEN|SECRET)\s*=\s*)[^\s,;]+/gi, '$1[redacted]')
    .replace(/(https?:\/\/)[^/@\s]+:[^/@\s]+@/gi, '$1[redacted]@')
    .replace(/([?&](?:token|key|api[_-]?key|password|secret)=)[^&#\s]*/gi, '$1[redacted]')
    .replace(/\b((?:token|api[_-]?key|password|secret)\s*[:=]\s*)[^\s,;]+/gi, '$1[redacted]')
    .replace(/\s*[\r\n]+\s*/g, ' ');
}
