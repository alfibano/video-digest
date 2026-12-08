import assert from 'node:assert/strict';
import { resolve, sep } from 'node:path';
import { test } from 'node:test';
import { envValue, resolveInstallRoot } from '../src/config.ts';
import { allocateWorkItem, ensureInstallLayout, safeVideoStem } from '../src/layout.ts';

const matrix = [
  { name: 'CLI root overrides both environment names', input: `${process.cwd()}${sep}roots${sep}..${sep}roots${sep}cli`, env: { VIDEO_DIGEST_INSTALL_ROOT: resolve('roots/primary'), VIDEO_ANALYSIS_INSTALL_ROOT: resolve('roots/legacy') }, expected: resolve('roots/cli') },
  { name: 'non-empty primary overrides legacy', env: { VIDEO_DIGEST_INSTALL_ROOT: resolve('roots/primary'), VIDEO_ANALYSIS_INSTALL_ROOT: resolve('roots/legacy') }, expected: resolve('roots/primary') },
  { name: 'empty primary suppresses legacy', env: { VIDEO_DIGEST_INSTALL_ROOT: '', VIDEO_ANALYSIS_INSTALL_ROOT: resolve('roots/legacy') }, expected: resolve('roots/package-root') },
  { name: 'missing primary uses legacy', env: { VIDEO_ANALYSIS_INSTALL_ROOT: resolve('roots/legacy') }, expected: resolve('roots/legacy') },
  { name: 'both missing use package root', env: {}, expected: resolve('roots/package-root') },
];

for (const row of matrix) {
  test(`resolveInstallRoot_${row.name.replaceAll(' ', '')}_ExpectedNormalizedRootAndLayout`, async () => {
    const calls: string[] = [];
    const root = resolveInstallRoot(row.input, row.env, resolve('roots/package-root'));
    assert.equal(root, row.expected);
    const layout = await ensureInstallLayout(root, { mkdir: async (path) => { calls.push(path); } });
    assert.deepEqual(calls, [layout.docsOutputDir, layout.libraryDir, layout.tempDir]);
    assert.deepEqual(calls.map((path) => path.startsWith(root)), [true, true, true]);
    assert.deepEqual(calls.map((path) => path.slice(root.length + sep.length)), ['docs_output', 'library', '_temp']);
  });
}

test('envValue_PrimaryEmpty_ExpectedLegacySuppressed', () => {
  assert.equal(envValue({ VIDEO_DIGEST_HOST: '', VIDEO_ANALYSIS_HOST: 'legacy' }, 'HOST', 'default'), '');
});

test('ensureInstallLayout_DocsOutput_ExpectedDocxOnlyPolicy', async () => {
  const layout = await ensureInstallLayout(resolve('install-root'), { mkdir: async () => {} });
  assert.deepEqual(layout.docsOutputExtensions, ['.docx']);
});

test('allocateWorkItem_UnsafeTitle_ExpectedSafeBoundedName', async () => {
  const layout = await ensureInstallLayout(resolve('install-root'), { mkdir: async () => {} });
  const item = await allocateWorkItem(layout, { title: '../ Étude : <vidéo>?'.repeat(10), id: 'id/with spaces' }, {
    createDirectory: async () => {}, id: () => 'work-id',
  });
  assert.equal(item.id, 'work-id');
    assert.ok(item.name.length <= 60);
  assert.match(item.name, /^[a-z0-9_]+$/);
  assert.ok(item.workDir.startsWith(`${layout.tempDir}${sep}`));
});

test('resolveInstallRoot_RelativeExplicitRoot_ExpectedExit2', () => {
  assert.throws(() => resolveInstallRoot('relative/path', {}, resolve('roots/package-root')), (error: unknown) =>
    typeof error === 'object' && error !== null && 'exitCode' in error && error.exitCode === 2);
});

test('safeVideoStem_LongTitle_ExpectedWordBoundaryCut', () => {
  assert.equal(
    safeVideoStem('one two three four five six seven eight nine ten eleven twelve thirteen fourteen', 'abc123'),
    'one_two_three_four_five_six_seven_eight_abc123',
  );
});

test('safeVideoStem_NonAsciiTitle_ExpectedFoldedAscii', () => {
  assert.equal(safeVideoStem('Café déjà vu 東京', 'vid'), 'cafe_deja_vu_vid');
});

test('safeVideoStem_EmptyTitle_ExpectedVideoPrefix', () => {
  assert.equal(safeVideoStem('', 'id'), 'video_id');
});

test('safeVideoStem_UnsafeId_ExpectedUnderscored', () => {
  assert.equal(safeVideoStem('Title', 'abc-12 /x'), 'title_abc_12__x');
});

test('safeVideoStem_PythonCases_ExpectedExactBoundedAsciiNames', () => {
  const examples = [
    ['Avez-vous des électrons qui se trouvent dans les noyaux de vos atomes au moment où on se parle ?', 'Nim6yyD4QzI', 'avez_vous_des_electrons_qui_se_trouvent_Nim6yyD4QzI'],
    ['éèê', 'AbC-123', 'eee_AbC_123'],
    ['', 'Nim6yyD4QzI', 'video_Nim6yyD4QzI'],
    ['Title', 'abc-def', 'title_abc_def'],
    ['word '.repeat(40), 'Nim6yyD4QzI', 'word_word_word_word_word_word_word_word_Nim6yyD4QzI'],
  ] as const;
  for (const [title, videoId, expected] of examples) {
    const stem = safeVideoStem(title, videoId);
    assert.equal(stem, expected);
    assert.ok(stem.length <= 60);
    assert.match(stem, /^[A-Za-z0-9_]+$/);
  }
});

test('safeVideoStem_LongId_ExpectedIdPreserved', () => {
  const id = 'a'.repeat(25);
  assert.equal(safeVideoStem('Title', id), `title_${id}`);
});
