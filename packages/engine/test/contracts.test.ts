import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ExitCode, isSupportedNode } from '../src/contracts.ts';

test('isSupportedNode_Node22_ExpectedTrue', () => {
  assert.equal(isSupportedNode('v22.12.0'), true);
});

test('isSupportedNode_Node21_ExpectedFalse', () => {
  assert.equal(isSupportedNode('v21.99.0'), false);
});

test('ExitCode_AllContracts_ExpectedStableNumbers', () => {
  assert.deepEqual(ExitCode, {
    Success: 0,
    ProcessingFailure: 1,
    InvalidInput: 2,
    RefusalOrConflict: 3,
    ConsentRequired: 4,
  });
});

test('packageVersions_DeclaredDependencies_ExpectedExactPins', async () => {
  const root = JSON.parse(await readFile(new URL('../../../package.json', import.meta.url), 'utf8'));
  const engine = JSON.parse(await readFile(new URL('../../engine/package.json', import.meta.url), 'utf8'));
  const cli = JSON.parse(await readFile(new URL('../../cli/package.json', import.meta.url), 'utf8'));

  assert.equal(root.packageManager, 'npm@10.9.2');
  assert.equal(engine.name, '@video-digest/engine');
  assert.equal(engine.version, '0.8.0');
  assert.equal(cli.name, 'video-digest');
  assert.equal(cli.version, '0.8.0');
  assert.deepEqual(root.devDependencies, {
    '@types/node': '22.10.5',
    '@eslint/js': '9.17.0',
    eslint: '9.17.0',
    globals: '15.14.0',
    'typescript-eslint': '8.19.1',
    typescript: '5.7.3',
  });
  assert.deepEqual(engine.dependencies, {
    '@gutenye/ocr-node': '1.4.9',
    docx: '9.1.1',
    'extract-zip': '2.0.1',
    fflate: '0.8.2',
    sharp: '0.34.5',
    trash: '10.1.1',
  });
  assert.deepEqual(cli.dependencies, {
    '@video-digest/engine': '0.8.0',
    commander: '13.0.0',
  });
});
