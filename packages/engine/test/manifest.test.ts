import assert from 'node:assert/strict';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildSourceIdentity } from '../src/identity.ts';
import { ManifestStore, assertRelativeArtifactPath } from '../src/manifest.ts';
import type { WorkItem } from '../src/layout.ts';
import { createTempInstall } from './helpers/temp-install.ts';

async function createWorkItem(label: string): Promise<{ root: string; source: string; workItem: WorkItem }> {
  const { root } = await createTempInstall(label);
  const workDir = join(root, '_temp', 'work-id');
  await mkdir(workDir, { recursive: true });
  const source = join(root, 'source.mp4');
  await writeFile(source, 'sample video bytes');
  return { root, source, workItem: { id: 'work-id', name: 'video_id', workDir, libraryDir: join(root, 'library', 'video_id'), docsOutputDir: join(root, 'docs_output') } };
}

test('ManifestStore_BeginMoveAndRenameWorkRoot_ExpectedResume', async () => {
  const { root, source, workItem } = await createWorkItem('move');
  const movedRoot = `${root}-renamed`;
  try {
    const identity = await buildSourceIdentity(source, 'local');
    const store = await ManifestStore.open(workItem, identity);
    await store.complete('extract', { interval: 3 }, ['frames/frame-1.jpg']);
    // Copying the whole install to a new root reproduces a move without Windows rename locks (antivirus, indexer).
    await cp(root, movedRoot, { recursive: true });
    await rm(root, { recursive: true, force: true });
    const moved = { ...workItem, workDir: join(movedRoot, '_temp', 'work-id') };
    const movedIdentity = { ...identity, filename: 'renamed.mp4' };
    const resumed = await ManifestStore.open(moved, movedIdentity);
    assert.deepEqual(await resumed.begin('extract', { interval: 3 }), { resume: true });
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(movedRoot, { recursive: true, force: true });
  }
});

test('buildSourceIdentity_LocalFile_ExpectedFilenameStatAndDigest', async () => {
  const { root } = await createWorkItem('identity');
  const source = join(root, 'source.mp4');
  try {
    await writeFile(source, 'sample video bytes');
    const identity = await buildSourceIdentity(source, 'local');
    assert.equal(identity.kind, 'local');
    assert.equal(identity.filename, 'source.mp4');
    assert.equal(identity.size, 18);
    assert.match(identity.sha256, /^[a-f0-9]{64}$/);
    assert.equal(JSON.stringify(identity).includes(root), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('buildSourceIdentity_Url_ExpectedNormalizedExtractorAndVideoId', async () => {
  const identity = await buildSourceIdentity('https://youtu.be/abc123?feature=share#chapter', 'url');
  assert.deepEqual(identity, {
    kind: 'url', url: 'https://youtu.be/abc123?feature=share', extractor: 'youtu.be', videoId: 'abc123',
  });
});

test('ManifestStore_OpenChangedSource_ExpectedExit3', async () => {
  const { root, source, workItem } = await createWorkItem('source-conflict');
  try {
    const identity = await buildSourceIdentity(source, 'local');
    const store = await ManifestStore.open(workItem, identity);
    await store.begin('extract', { interval: 3 });
    await writeFile(source, 'different video bytes');
    const changedIdentity = await buildSourceIdentity(source, 'local');
    await assert.rejects(ManifestStore.open(workItem, changedIdentity), hasExitCode(3));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('ManifestStore_OpenRenamedIdenticalSource_ExpectedResume', async () => {
  const { root, source, workItem } = await createWorkItem('renamed-identical');
  try {
    const identity = await buildSourceIdentity(source, 'local');
    const store = await ManifestStore.open(workItem, identity);
    await store.complete('extract', { interval: 3 }, ['frames/frame-1.jpg']);
    const renamedIdentity = { ...identity, filename: 'renamed.mp4', mtimeNs: '0' };
    const resumed = await ManifestStore.open(workItem, renamedIdentity);
    assert.deepEqual(await resumed.begin('extract', { interval: 3 }), { resume: true });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('ManifestStore_BeginChangedParameters_ExpectedExit3', async () => {
  const { root, workItem } = await createWorkItem('params-conflict');
  try {
    const identity = await buildSourceIdentity(join(root, 'source.mp4'), 'local');
    const store = await ManifestStore.open(workItem, identity);
    await store.begin('extract', { interval: 3 });
    await assert.rejects(store.begin('extract', { interval: 4 }), hasExitCode(3));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('ManifestStore_OpenNonEmptyUntrackedDirectory_ExpectedExit3', async () => {
  const { root, workItem } = await createWorkItem('untracked');
  try {
    await writeFile(join(workItem.workDir, 'keep.txt'), 'user data');
    const identity = await buildSourceIdentity(join(root, 'source.mp4'), 'local');
    await assert.rejects(ManifestStore.open(workItem, identity), hasExitCode(3));
    assert.equal(await readFile(join(workItem.workDir, 'keep.txt'), 'utf8'), 'user data');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('assertRelativeArtifactPath_Traversal_ExpectedExit3', () => {
  assert.throws(() => assertRelativeArtifactPath('../outside.txt'), hasExitCode(3));
  assert.throws(() => assertRelativeArtifactPath('/absolute/path'), hasExitCode(3));
});

test('ManifestStore_Complete_ExpectedRelativePathsAndNoAbsoluteSerializedPath', async () => {
  const { root, source, workItem } = await createWorkItem('portable');
  try {
    const identity = await buildSourceIdentity(source, 'local');
    const store = await ManifestStore.open(workItem, identity);
    await store.complete('extract', { interval: 3 }, ['frames/frame-1.jpg']);
    const manifest = await readFile(join(workItem.workDir, 'manifest.json'), 'utf8');
    assert.equal(manifest.includes(root), false);
    assert.deepEqual(await readdir(workItem.workDir), ['manifest.json']);
    assert.match(manifest, /frames\/frame-1\.jpg/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

function hasExitCode(code: number): (error: unknown) => boolean {
  return (error: unknown): boolean => typeof error === 'object' && error !== null && 'exitCode' in error && error.exitCode === code;
}
