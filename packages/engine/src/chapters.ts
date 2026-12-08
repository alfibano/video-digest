export type Chapter = { start: number; end: number; title: string; source: 'metadata' | 'fallback' };
export type ChapterOptions = {
  transcriptSegments?: readonly Readonly<Record<string, unknown>>[];
  maxChapter?: number;
  target?: number;
  minChapter?: number;
};

export function discoverChapters(
  metadataChapters: readonly Readonly<Record<string, unknown>>[],
  duration: number,
  options: ChapterOptions = {},
): Chapter[] {
  const safeDuration = finite(duration) ?? 0;
  if (safeDuration <= 0) return [];
  const maxChapter = options.maxChapter ?? 600;
  const target = options.target ?? 300;
  const minChapter = options.minChapter ?? 30;
  const chapters = metadataChaptersFor(metadataChapters, safeDuration);
  if (chapters.length) return chapters.flatMap((chapter) => splitChapter(chapter, maxChapter));
  if (safeDuration < minChapter) return [{ start: 0, end: safeDuration, title: 'Chapter 1', source: 'fallback' }];
  return fallbackChapters(safeDuration, options.transcriptSegments ?? [], target, minChapter);
}

function metadataChaptersFor(values: readonly Readonly<Record<string, unknown>>[], duration: number): Chapter[] {
  const valid = values.flatMap((value) => {
    const start = finite(value.start_time ?? value.start);
    const end = finite(value.end_time ?? value.end);
    return start !== null && end !== null && start >= 0 && start < end
      ? [{ start, end, title: String(value.title || 'Chapter'), source: 'metadata' as const }]
      : [];
  }).sort((left, right) => left.start - right.start || left.end - right.end);
  const result: Chapter[] = [];
  let previousEnd = 0;
  for (const chapter of valid) {
    const start = Math.max(chapter.start, previousEnd);
    const end = Math.min(chapter.end, duration);
    if (end <= start) continue;
    result.push(...splitChapter({ ...chapter, start, end }, 600));
    previousEnd = end;
  }
  return result;
}

function splitChapter(chapter: Chapter, maximum: number): Chapter[] {
  const count = Math.max(1, Math.ceil((chapter.end - chapter.start) / maximum));
  const width = (chapter.end - chapter.start) / count;
  return Array.from({ length: count }, (_, index) => ({
    start: chapter.start + index * width,
    end: index === count - 1 ? chapter.end : chapter.start + (index + 1) * width,
    title: count > 1 ? `${chapter.title} (${index + 1}/${count})` : chapter.title,
    source: chapter.source,
  }));
}

function fallbackChapters(
  duration: number,
  segments: readonly Readonly<Record<string, unknown>>[],
  target: number,
  minimum: number,
): Chapter[] {
  const cuts = [0];
  while (duration - (cuts.at(-1) ?? 0) > target) {
    const last = cuts.at(-1) ?? 0;
    const ideal = Math.min(last + target, duration - minimum);
    const pause = pauseCut(segments, ideal);
    let cut = pause ?? ideal;
    if (cut <= last || cut >= duration) cut = ideal;
    cuts.push(cut);
  }
  cuts.push(duration);
  if (cuts.length > 2 && duration - (cuts.at(-2) ?? duration) < minimum) cuts.splice(-2, 1);
  return cuts.slice(1).flatMap((end, index) => {
    const start = cuts[index] ?? 0;
    return end > start ? [{ start, end, title: `Chapter ${index + 1}`, source: 'fallback' as const }] : [];
  });
}

function pauseCut(segments: readonly Readonly<Record<string, unknown>>[], target: number): number | null {
  const ordered = segments.flatMap((item) => {
    const start = finite(item.start);
    const end = finite(item.end);
    return start !== null && end !== null ? [{ start, end }] : [];
  }).sort((left, right) => left.start - right.start);
  const candidates: { gap: number; midpoint: number }[] = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];
    if (!previous || !current) continue;
    const gap = current.start - previous.end;
    const midpoint = (current.start + previous.end) / 2;
    if (gap >= 1.5 && Math.abs(midpoint - target) <= 60) candidates.push({ gap, midpoint });
  }
  candidates.sort((left, right) => right.gap - left.gap || Math.abs(left.midpoint - target) - Math.abs(right.midpoint - target));
  return candidates[0]?.midpoint ?? null;
}

function finite(value: unknown): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(number) ? number : null;
}
