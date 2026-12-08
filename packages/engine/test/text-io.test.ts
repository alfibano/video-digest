import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { decodeUtf8Text, encodeLfUtf8, readJsonText, writeJsonText } from '../src/text.ts';

test('decodeUtf8Text_Utf8BomCrLfFixture_ExpectedNormalizedText', () => {
  const bytes = new TextEncoder().encode('\uFEFFpremi\u00e8re\r\nseconde\rfin');

  assert.equal(decodeUtf8Text(bytes), 'premi\u00e8re\nseconde\nfin');
});

test('decodeUtf8Text_InvalidUtf8_ExpectedExit2', () => {
  assert.throws(() => decodeUtf8Text(new Uint8Array([0xc3, 0x28])), (error: unknown) =>
    typeof error === 'object' && error !== null && 'exitCode' in error && error.exitCode === 2);
});

test('encodeLfUtf8_MixedNewlines_ExpectedLfWithoutBom', () => {
  const bytes = encodeLfUtf8('\uFEFFone\r\ntwo\rthree\nfour');
  const text = new TextDecoder().decode(bytes);

  assert.equal(text, 'one\ntwo\nthree\nfour');
  assert.equal(bytes[0], 0x6f);
  assert.equal(text.includes('\r'), false);
});

test('writeJsonText_UnicodeFixture_ExpectedUtf8LfRoundTrip', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'video-digest-text-'));
  const path = join(directory, 'fixture.json');
  const expected = {
    title: '\u00c9tude \u2014 \u305b\u3044\u305b\u3044',
    rows: ['caf\u00e9', '\u6771\u4eac'],
  };

  try {
    await writeJsonText(path, expected);
    const bytes = await readFile(path);
    const text = decodeUtf8Text(bytes);

    assert.deepEqual(await readJsonText(path), expected);
    assert.equal(bytes[0], 0x7b);
    assert.equal(text.endsWith('\n'), true);
    assert.equal(text.includes('\r'), false);
    assert.deepEqual(JSON.parse(text), expected);

    await writeFile(path, new TextEncoder().encode('\uFEFF{\r\n  "title": "\u00c9tude",\r\n  "rows": []\r\n}'));
    assert.deepEqual(await readJsonText(path), { title: '\u00c9tude', rows: [] });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
