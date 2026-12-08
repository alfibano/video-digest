import type { ProcessResult, ProcessRunner, ProcessSpec, ProgressSink } from '../../src/adapters.ts';

export type CapturedCall = ProcessSpec & { shell: false };

export class CapturingProcessRunner implements ProcessRunner {
  readonly calls: CapturedCall[] = [];
  private readonly result: ProcessResult;

  constructor(result: Partial<ProcessResult>) {
    this.result = { exitCode: 0, stdout: '', stderr: '', ...result };
  }

  async run(spec: ProcessSpec): Promise<ProcessResult> {
    this.calls.push({ ...spec, shell: false });
    return this.result;
  }

  async stream(spec: ProcessSpec, sink: ProgressSink): Promise<ProcessResult> {
    this.calls.push({ ...spec, shell: false });
    for (const line of this.result.stderr.split(/\r?\n/)) {
      const match = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
      if (match) sink({ message: 'FETCH', percent: Number(match[1]) });
    }
    return this.result;
  }
}
