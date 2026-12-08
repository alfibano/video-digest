import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type TempInstall = { root: string; dispose: () => Promise<void> };

export async function createTempInstall(label: string): Promise<TempInstall> {
  const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
  const runsRoot = join(repositoryRoot, '_temp', 'test-runs');
  await mkdir(runsRoot, { recursive: true });
  const root = await mkdtemp(join(runsRoot, `${safeLabel(label)}-`));
  return { root, dispose: async () => rm(root, { recursive: true, force: true }) };
}

function safeLabel(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'test';
}
