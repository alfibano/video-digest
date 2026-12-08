import { spawn, type ChildProcess } from 'node:child_process';
import type { ProcessResult, ProcessSpec, ProcessRunner, ProgressSink } from './adapters.ts';

const STDERR_LIMIT = 64 * 1024;
const TERMINATION_GRACE_MS = 2_000;

export class NodeProcessRunner implements ProcessRunner {
  run(spec: ProcessSpec): Promise<ProcessResult> {
    return this.execute(spec);
  }

  stream(spec: ProcessSpec, sink: ProgressSink): Promise<ProcessResult> {
    return this.execute(spec, sink);
  }

  private execute(spec: ProcessSpec, sink?: ProgressSink): Promise<ProcessResult> {
    return new Promise((resolve) => {
      if (spec.signal?.aborted) {
        resolve({ exitCode: 1, stdout: '', stderr: 'Process aborted', failure: 'aborted' });
        return;
      }
      const child = startProcess(spec);
      collectProcessResult(child, spec, sink, resolve);
    });
  }
}

function startProcess(spec: ProcessSpec): ChildProcess {
  return spawn(spec.command, [...spec.args], {
    ...(spec.cwd ? { cwd: spec.cwd } : {}),
    env: spec.env ? { ...spec.env } : process.env,
    shell: false,
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function collectProcessResult(
  child: ChildProcess,
  spec: ProcessSpec,
  sink: ProgressSink | undefined,
  finish: (result: ProcessResult) => void,
): void {
  let stdout = '';
  let stderr = '';
  let stderrBytes = 0;
  let truncated = false;
  let failure: ProcessResult['failure'];
  let settled = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let termination: Promise<void> | undefined;
  const stop = (reason: NonNullable<ProcessResult['failure']>) => {
    if (failure) return;
    failure = reason;
    termination = terminateChildTree(child);
  };
  const abort = () => stop('aborted');
  const removeAbort = () => spec.signal?.removeEventListener('abort', abort);
  const complete = (result: ProcessResult) => {
    if (settled) return;
    settled = true;
    if (timeout) clearTimeout(timeout);
    removeAbort();
    finish(result);
  };
  // Decoding per stream (not per chunk) keeps multi-byte UTF-8 characters split across chunks intact.
  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => { stdout += chunk; });
  child.stderr?.on('data', (chunk: string) => {
    const chunkBytes = Buffer.byteLength(chunk, 'utf8');
    const remaining = Math.max(STDERR_LIMIT - stderrBytes, 0);
    const accepted = chunkBytes <= remaining ? chunk : Buffer.from(chunk, 'utf8').subarray(0, remaining).toString('utf8');
    stderr += accepted;
    stderrBytes += Math.min(chunkBytes, remaining);
    if (chunkBytes > remaining) truncated = true;
    if (sink) reportLines(chunk, sink);
  });
  child.once('error', (error: Error) => {
    failure = 'spawn';
    complete({ exitCode: 1, stdout, stderr: `${stderr}${error.message}`, failure });
  });
  child.once('close', async (code: number | null) => {
    await termination;
    const output = truncated ? boundedTruncationNotice(stderr) : stderr;
    const exitCode = failure ? 1 : code;
    complete({ exitCode, stdout, stderr: output, ...(failure ? { failure } : {}) });
  });
  if (spec.timeoutMs !== undefined) {
    timeout = setTimeout(() => stop('timeout'), spec.timeoutMs);
  }
  spec.signal?.addEventListener('abort', abort, { once: true });
}

function boundedTruncationNotice(stderr: string): string {
  const notice = '\n[stderr truncated]';
  const allowedBytes = STDERR_LIMIT - Buffer.byteLength(notice, 'utf8');
  return `${Buffer.from(stderr, 'utf8').subarray(0, allowedBytes).toString('utf8')}${notice}`;
}

function reportLines(text: string, sink: ProgressSink): void {
  for (const line of text.split(/\r?\n/).filter(Boolean)) sink({ message: line });
}

export async function terminateChildTree(child: ChildProcess): Promise<void> {
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    const treeTerminated = await terminateWindowsTree(child.pid);
    if (!treeTerminated) child.kill();
    return;
  }
  try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
  await new Promise<void>((resolve) => setTimeout(resolve, TERMINATION_GRACE_MS));
  try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
}

async function terminateWindowsTree(pid: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
      shell: false, windowsHide: true, stdio: 'ignore',
    });
    const fallback = setTimeout(() => { killer.kill(); resolve(false); }, TERMINATION_GRACE_MS);
    killer.once('close', (code) => { clearTimeout(fallback); resolve(code === 0); });
    killer.once('error', () => { clearTimeout(fallback); resolve(false); });
  });
}
