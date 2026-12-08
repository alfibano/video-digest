import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isAbsolute, join, normalize, resolve } from 'node:path';

export type LayoutFileSystem = {
  mkdir: (path: string) => Promise<unknown>;
};

export type InstallLayout = {
  root: string;
  docsOutputDir: string;
  docsOutputExtensions: readonly ['.docx'];
  libraryDir: string;
  tempDir: string;
};

export type WorkIdentity = { title: string; id: string };

export type WorkItem = {
  id: string;
  name: string;
  workDir: string;
  libraryDir: string;
  docsOutputDir: string;
};

export type WorkItemOptions = {
  createDirectory: (path: string) => Promise<unknown>;
  id: () => string;
};

export async function ensureInstallLayout(
  root: string,
  fileSystem: LayoutFileSystem = { mkdir: async (path) => mkdir(path, { recursive: true }) },
): Promise<InstallLayout> {
  if (!isAbsolute(root)) throw new TypeError('Install root must be absolute');
  const normalizedRoot = normalize(resolve(root));
  const layout: InstallLayout = {
    root: normalizedRoot,
    docsOutputDir: join(normalizedRoot, 'docs_output'),
    docsOutputExtensions: ['.docx'],
    libraryDir: join(normalizedRoot, 'library'),
    tempDir: join(normalizedRoot, '_temp'),
  };
  await Promise.all([layout.docsOutputDir, layout.libraryDir, layout.tempDir].map(fileSystem.mkdir));
  return layout;
}

export async function allocateWorkItem(
  layout: InstallLayout,
  identity: WorkIdentity,
  options: WorkItemOptions = {
    createDirectory: async (path) => mkdir(path),
    id: randomUUID,
  },
): Promise<WorkItem> {
  const id = options.id();
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new TypeError('Work item id must be a safe path segment');
  const name = safeVideoStem(identity.title, identity.id);
  const workDir = join(layout.tempDir, id);
  await options.createDirectory(workDir);
  return { id, name, workDir, libraryDir: join(layout.libraryDir, name), docsOutputDir: layout.docsOutputDir };
}

export function safeVideoStem(title: string, videoId: string): string {
  const safeId = videoId.replace(/[^A-Za-z0-9]/g, '_');
  const folded = title.normalize('NFKD').replace(/\P{ASCII}/gu, '');
  let titlePart = folded.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!titlePart) titlePart = 'video';
  const maximum = Math.min(40, 60 - 1 - safeId.length);
  if (titlePart.length > maximum) {
    const prefix = titlePart.slice(0, maximum);
    const boundary = prefix.lastIndexOf('_');
    titlePart = boundary > 0 ? prefix.slice(0, boundary) : prefix;
  }
  if (!titlePart) titlePart = 'video';
  return `${titlePart}_${safeId}`;
}
