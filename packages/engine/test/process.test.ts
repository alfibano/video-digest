import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { NodeProcessRunner } from '../src/process.ts';

const fixture = fileURLToPath(new URL('./fixtures/child-process.mjs', import.meta.url));

async function temporaryDirectory(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'video-digest process ü '));
}

test('ProcessRunner_PathWithSpacesAndUnicode_ExpectedArgumentPreserved', async () => {
  const directory = await temporaryDirectory();
  try {
    const target = join(directory, 'référence vidéo.txt');
    const result = await new NodeProcessRunner().run({
      command: process.execPath, args: [fixture, 'echo-args', target],
    });
    assert.equal(result.exitCode, 0);
    assert.deepEqual(JSON.parse(result.stdout), [target]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('ProcessRunner_Timeout_ExpectedCategorizedExit1', async () => {
  const result = await new NodeProcessRunner().run({
    command: process.execPath, args: [fixture, 'sleep'], timeoutMs: 100,
  });
  assert.equal(result.exitCode, 1);
  assert.equal(result.failure, 'timeout');
});

test('ProcessRunner_AbortSignal_ExpectedChildTreeTerminated', async () => {
  const directory = await temporaryDirectory();
  const pidFile = join(directory, 'grandchild.pid');
  const controller = new AbortController();
  try {
    const running = new NodeProcessRunner().run({
      command: process.execPath, args: [fixture, 'tree', pidFile], signal: controller.signal,
    });
    await waitForFile(pidFile);
    controller.abort();
    const result = await running;
    assert.equal(result.exitCode, 1);
    assert.equal(result.failure, 'aborted');
    const grandchildPid = Number(await readFile(pidFile, 'utf8'));
    await delay(50);
    assert.equal(isProcessAlive(grandchildPid), false);
  } finally {
    controller.abort();
    await rm(directory, { recursive: true, force: true });
  }
});

test('ProcessRunner_StderrLimit_ExpectedBoundedCapture', async () => {
  const result = await new NodeProcessRunner().run({
    command: process.execPath, args: [fixture, 'stderr', 'sentinel'],
  });
  assert.equal(result.exitCode, 0);
  assert.ok(Buffer.byteLength(result.stderr, 'utf8') <= 64 * 1024);
  assert.ok(result.stderr.includes('truncated'));
});

test('ProcessRunner_ShellMetacharacters_ExpectedLiteralArgument', async () => {
  const argument = '$(touch should-not-exist); & `echo nope` | 雪';
  const result = await new NodeProcessRunner().run({
    command: process.execPath, args: [fixture, 'echo-args', argument],
  });
  assert.equal(result.exitCode, 0);
  assert.deepEqual(JSON.parse(result.stdout), [argument]);
});

async function waitForFile(path: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try { await readFile(path); return; } catch { await delay(20); }
  }
  assert.fail('child fixture did not create its PID file');
}

function isProcessAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}
