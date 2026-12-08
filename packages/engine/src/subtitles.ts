import { readFileSync } from 'node:fs';
import { basename, extname, isAbsolute, join } from 'node:path';

export type SpeechSegment = { start: number; end: number; text: string };
export type SpeechSource = {
  source: 'manual' | 'automatic' | 'whisper' | 'none';
  language: string | null;
  file: string | null;
};
export type SpeechSelectionOptions = {
  transcriptLanguage?: string | null;
  transcriptAvailable?: boolean;
  videoStem?: string;
  workDir?: string;
};

const timing = /^\s*(\d{1,2}:\d{2}:\d{2}[.,]\d+|\d{1,2}:\d{2}[.,]\d+)\s*-->\s*(\d{1,2}:\d{2}:\d{2}[.,]\d+|\d{1,2}:\d{2}[.,]\d+)/;

export function parseVtt(text: string, options: { rolling?: boolean } = {}): SpeechSegment[] {
  return parseSubtitleText(text, options.rolling ?? false);
}

export function parseSrt(text: string): SpeechSegment[] {
  return parseSubtitleText(text, false);
}

function parseSubtitleText(text: string, rolling: boolean): SpeechSegment[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const segments: SpeechSegment[] = [];
  for (let index = 0; index < lines.length;) {
    const match = timing.exec(lines[index] ?? '');
    index += 1;
    if (!match) continue;
    const start = parseTimestamp(match[1] ?? '');
    const end = parseTimestamp(match[2] ?? '');
    const body: string[] = [];
    while (index < lines.length && lines[index] !== '' && !timing.test(lines[index] ?? '')) {
      body.push(lines[index] ?? '');
      index += 1;
    }
    const joined = rolling ? body.join('\n') : body.map((line) => line.trim()).filter(Boolean).join(' ');
    const clean = rolling ? joined : joined.replace(/<[^>]*>|\{\\[^}]*\}/g, '').replace(/\s+/g, ' ').trim();
    if (end > start && clean) segments.push({ start, end, text: clean });
  }
  return segments;
}

function parseTimestamp(value: string): number {
  const parts = value.trim().replace(',', '.').split(':');
  if (parts.length === 2) parts.unshift('0');
  if (parts.length !== 3) throw new Error(`invalid subtitle timestamp: ${value}`);
  const [hours, minutes, seconds] = parts.map(Number);
  return (hours ?? 0) * 3600 + (minutes ?? 0) * 60 + (seconds ?? 0);
}

export function dedupeRollingCues(cues: readonly SpeechSegment[]): SpeechSegment[] {
  const result: SpeechSegment[] = [];
  let previous = '';
  for (const cue of cues) {
    for (const line of cue.text.split(/\r?\n/)) {
      const clean = line.replace(/<[^>]*>|\d{1,2}:\d{2}:\d{2}[.,]\d+/g, '').replace(/\s+/g, ' ').trim();
      if (!clean || clean === previous) continue;
      result.push({ start: cue.start, end: cue.end, text: clean });
      previous = clean;
    }
  }
  return result;
}

export function captionLanguageCandidates(language: unknown): string[] {
  if (typeof language !== 'string' || !language) return [];
  const base = language.split('-', 1)[0] ?? language;
  return uniqueCaseInsensitive([language, base, `${base}-orig`]);
}

function uniqueCaseInsensitive(values: readonly string[]): string[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    const folded = value.toLocaleLowerCase('en-US');
    if (seen.has(folded)) return false;
    seen.add(folded);
    return true;
  });
}

export function selectSpeechSource(
  language: string | null,
  rawInfo: Readonly<Record<string, unknown>>,
  files: readonly string[] = [],
  options: SpeechSelectionOptions = {},
): SpeechSource {
  const inferred = rawInfo.language || options.transcriptLanguage;
  const selected = language && language !== 'auto' ? language : typeof inferred === 'string' ? inferred : null;
  if (selected) {
    const candidate = selectCaption(selected, rawInfo, files, options);
    if (candidate) return candidate;
  }
  if (options.transcriptAvailable ?? true) {
    return { source: 'whisper', language: options.transcriptLanguage || selected, file: 'transcript.json' };
  }
  return { source: 'none', language: selected, file: null };
}

function selectCaption(
  language: string,
  rawInfo: Readonly<Record<string, unknown>>,
  files: readonly string[],
  options: SpeechSelectionOptions,
): SpeechSource | null {
  const { videoStem, workDir } = options;
  const orderedFiles = [...files].sort(byCaseFoldedName);
  for (const [source, field] of [['manual', 'subtitles'], ['automatic', 'automatic_captions']] as const) {
    const group = objectValue(rawInfo[field]);
    if (!group) continue;
    for (const requested of captionLanguageCandidates(language)) {
      const key = Object.keys(group).find((item) => item.toLowerCase() === requested.toLowerCase());
      if (!key) continue;
      const prefix = videoStem ? `${videoStem}.${key}.`.toLowerCase() : undefined;
      for (const file of orderedFiles) {
        const name = basename(file);
        if (!['.vtt', '.srt'].includes(extname(file).toLowerCase())) continue;
        if (prefix && !name.toLowerCase().startsWith(prefix)) continue;
        if (hasUsableCaption(resolveCaptionPath(file, workDir), source)) return { source, language: key, file };
      }
    }
  }
  return null;
}

// Python sorts by case-folded name in code-point order; localeCompare would use locale collation instead.
function byCaseFoldedName(left: string, right: string): number {
  const first = basename(left).toLowerCase();
  const second = basename(right).toLowerCase();
  return first < second ? -1 : first > second ? 1 : 0;
}

function resolveCaptionPath(file: string, workDir: string | undefined): string {
  return workDir && !isAbsolute(file) ? join(workDir, file) : file;
}

function hasUsableCaption(file: string, source: 'manual' | 'automatic'): boolean {
  try {
    const text = readFileSync(file, 'utf8');
    const parsed = extname(file).toLowerCase() === '.vtt'
      ? parseVtt(text, { rolling: source === 'automatic' })
      : parseSrt(text);
    return (source === 'automatic' ? dedupeRollingCues(parsed) : parsed).length > 0;
  } catch {
    return false;
  }
}

function objectValue(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Readonly<Record<string, unknown>>
    : null;
}
