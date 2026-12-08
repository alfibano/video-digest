import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  captionLanguageCandidates,
  dedupeRollingCues,
  parseSrt,
  parseVtt,
  selectSpeechSource,
} from '../src/subtitles.ts';
import { discoverChapters } from '../src/chapters.ts';
import { createTempInstall } from './helpers/temp-install.ts';

const fixtureRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../video-digest/scripts/fixtures');

test('parseVtt_RollingAutomaticCaptions_ExpectedDeduplicatedCueRows', async () => {
  // Arrange
  const contents = await readFile(join(fixtureRoot, 'youtube_auto.fr.vtt'), 'utf8');

  // Act
  const actual = dedupeRollingCues(parseVtt(contents, { rolling: true }));

  // Assert
  assert.deepEqual(actual, [
    { start: 0, end: 1.5, text: "Bonjour à tous, aujourd'hui nous" },
    { start: 1.51, end: 3.01, text: 'allons parler des équations.' },
    { start: 3.02, end: 4.52, text: "C'est une leçon importante." },
    { start: 4.53, end: 6.03, text: 'Prenez votre cahier et notez' },
  ]);
});

test('parseSrt_NumberedCommaTimestamps_ExpectedNormalizedRows', async () => {
  // Arrange
  const contents = await readFile(join(fixtureRoot, 'sample.en.srt'), 'utf8');

  // Act
  const actual = parseSrt(contents);

  // Assert
  assert.deepEqual(actual, [
    { start: 0, end: 2, text: 'First line' },
    { start: 2, end: 4, text: 'Second line' },
  ]);
});

test('selectSpeechSource_ManualExactThenBaseThenOrig_ExpectedPriority', async () => {
  // Arrange
  const install = await createTempInstall('subtitle-priority');
  try {
    const root = install.root;
    const manualExact = join(root, 'clip.fr-FR.vtt');
    const manualBase = join(root, 'clip.fr.vtt');
    const manualOrig = join(root, 'clip.fr-orig.vtt');
    await Promise.all([
      writeFile(manualExact, 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nExact manual\n'),
      writeFile(manualBase, 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nBase manual\n'),
      writeFile(manualOrig, 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nOrig manual\n'),
    ]);

    // Act
    const exact = selectSpeechSource('fr-FR', {
      subtitles: { 'fr-FR': [{}], fr: [{}], 'fr-orig': [{}] },
    }, [manualBase, manualOrig, manualExact], { videoStem: 'clip', transcriptAvailable: false });
    const base = selectSpeechSource('fr-FR', {
      subtitles: { fr: [{}], 'fr-orig': [{}] },
    }, [manualBase, manualOrig], { videoStem: 'clip', transcriptAvailable: false });
    const orig = selectSpeechSource('fr-FR', {
      subtitles: { 'fr-orig': [{}] },
    }, [manualOrig], { videoStem: 'clip', transcriptAvailable: false });

    // Assert
    assert.deepEqual(exact, { source: 'manual', language: 'fr-FR', file: manualExact });
    assert.deepEqual(base, { source: 'manual', language: 'fr', file: manualBase });
    assert.deepEqual(orig, { source: 'manual', language: 'fr-orig', file: manualOrig });
  } finally {
    await install.dispose();
  }
});

test('selectSpeechSource_NoUsableCaptions_ExpectedWhisperFallback', () => {
  // Arrange
  const rawInfo = { language: 'fr', subtitles: { fr: [{}] }, automatic_captions: {} };

  // Act
  const selected = selectSpeechSource('auto', rawInfo, [], { transcriptLanguage: 'en', transcriptAvailable: true });

  // Assert
  assert.deepEqual(selected, { source: 'whisper', language: 'en', file: 'transcript.json' });
});

test('selectSpeechSource_AutomaticCaptionsBeforeWhisper_ExpectedAutomatic', async () => {
  // Arrange
  const install = await createTempInstall('automatic-before-whisper');
  try {
    const path = join(install.root, 'clip.fr.vtt');
    await writeFile(path, 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nCaption speech\n');

    // Act
    const selected = selectSpeechSource('fr', { automatic_captions: { fr: [{}] } }, [path], {
      videoStem: 'clip', transcriptAvailable: true, transcriptLanguage: 'fr',
    });

    // Assert
    assert.deepEqual(selected, { source: 'automatic', language: 'fr', file: path });
  } finally {
    await install.dispose();
  }
});

test('discoverChapters_MetadataRanges_ExpectedBoundedOrderedChapters', () => {
  // Arrange
  const metadata = [
    { start_time: 12, end_time: 710, title: 'Later' },
    { start_time: 0, end_time: 12, title: 'Intro' },
    { start_time: 8, end_time: 22, title: 'Overlap' },
  ];

  // Act
  const actual = discoverChapters(metadata, 720, { maxChapter: 300 });

  // Assert
  assert.deepEqual(actual, [
    { start: 0, end: 12, title: 'Intro', source: 'metadata' },
    { start: 12, end: 22, title: 'Overlap', source: 'metadata' },
    { start: 22, end: 194, title: 'Later (1/2) (1/2)', source: 'metadata' },
    { start: 194, end: 366, title: 'Later (1/2) (2/2)', source: 'metadata' },
    { start: 366, end: 538, title: 'Later (2/2) (1/2)', source: 'metadata' },
    { start: 538, end: 710, title: 'Later (2/2) (2/2)', source: 'metadata' },
  ]);
  assert.ok(actual.every((chapter, index) => chapter.start < chapter.end && chapter.end <= 720
    && (index === 0 || actual[index - 1]!.end <= chapter.start)));
});

test('discoverChapters_LongSpeech_ExpectedPauseAwareFallback', () => {
  // Arrange
  const speech = [
    { start: 0, end: 10, text: 'start' },
    { start: 270, end: 275, text: 'before pause' },
    { start: 285, end: 290, text: 'after pause' },
    { start: 600, end: 610, text: 'end' },
  ];

  // Act
  const actual = discoverChapters([], 610, { transcriptSegments: speech });

  // Assert
  assert.deepEqual(actual, [
    { start: 0, end: 280, title: 'Chapter 1', source: 'fallback' },
    { start: 280, end: 580, title: 'Chapter 2', source: 'fallback' },
    { start: 580, end: 610, title: 'Chapter 3', source: 'fallback' },
  ]);
});

test('discoverChapters_EmptySpeechShortDuration_ExpectedSingleDurationFallback', () => {
  // Arrange / Act
  const actual = discoverChapters([], 18, { transcriptSegments: [] });

  // Assert
  assert.deepEqual(actual, [{ start: 0, end: 18, title: 'Chapter 1', source: 'fallback' }]);
});

test('captionLanguageCandidates_RegionalLanguage_ExpectedExactBaseOrigOrder', () => {
  // Arrange / Act
  const actual = captionLanguageCandidates('fr-FR');

  // Assert
  assert.deepEqual(actual, ['fr-FR', 'fr', 'fr-orig']);
});
