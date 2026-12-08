import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join, posix, win32 } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { WorkItem } from './layout.ts';
import type { SourceIdentity } from './identity.ts';
import { encodeLfUtf8 } from './text.ts';

export type StageStatus = 'running' | 'done' | 'disabled' | 'unavailable';
export type StageRecord = {
  status: StageStatus;
  params: Record<string, unknown>;
  outputs: string[];
  details?: Record<string, unknown>;
};
type ManifestDocument = { schema_version: 1; source: SourceIdentity; stages: Record<string, StageRecord> };
export type ResumeDecision = { resume: boolean };

export class ManifestConflictError extends Error {
  readonly exitCode = 3;
  constructor(message: string) { super(message); this.name = 'ManifestConflictError'; }
}

export function assertRelativeArtifactPath(path: string): string {
  if (!path || isAbsolute(path) || win32.isAbsolute(path) || /^[a-zA-Z]:/.test(path) || path.includes('\0')) {
    throw new ManifestConflictError('Artifact path must be work-relative');
  }
  const normalized = posix.normalize(path.replaceAll('\\', '/'));
  if (normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
    throw new ManifestConflictError('Artifact path escapes the work directory');
  }
  return normalized;
}

export class ManifestStore {
  private readonly filePath: string;
  private manifest: ManifestDocument;

  private constructor(filePath: string, manifest: ManifestDocument) {
    this.filePath = filePath;
    this.manifest = manifest;
  }

  static async open(workItem: WorkItem, identity: SourceIdentity): Promise<ManifestStore> {
    await mkdir(workItem.workDir, { recursive: true });
    const filePath = join(workItem.workDir, 'manifest.json');
    const entries = await readdir(workItem.workDir);
    if (!entries.includes('manifest.json') && entries.length > 0) {
      throw new ManifestConflictError('Non-empty work directory has no manifest');
    }
    const manifest = entries.includes('manifest.json') ? await loadManifest(filePath) : emptyManifest(identity);
    if (!sameSource(manifest.source, identity)) {
      throw new ManifestConflictError('Source identity changed');
    }
    return new ManifestStore(filePath, manifest);
  }

  async begin(stage: string, params: Record<string, unknown>): Promise<ResumeDecision> {
    const existing = this.manifest.stages[stage];
    if (existing && !isDeepStrictEqual(existing.params, params)) {
      throw new ManifestConflictError(`Stage ${stage} parameters changed`);
    }
    if (existing?.status === 'done') return { resume: true };
    this.manifest.stages[stage] = { status: 'running', params: structuredClone(params), outputs: [] };
    await this.save();
    return { resume: false };
  }

  async complete(stage: string, params: Record<string, unknown>, outputs: readonly string[]): Promise<void> {
    const existing = this.manifest.stages[stage];
    if (existing && !isDeepStrictEqual(existing.params, params)) {
      throw new ManifestConflictError(`Stage ${stage} parameters changed`);
    }
    this.manifest.stages[stage] = {
      status: 'done', params: structuredClone(params), outputs: outputs.map(assertRelativeArtifactPath),
    };
    await this.save();
  }

  getStage(stage: string): Readonly<StageRecord> | undefined {
    return this.manifest.stages[stage];
  }

  async recordOutcome(
    stage: string,
    status: Exclude<StageStatus, 'running'>,
    params: Record<string, unknown>,
    outputs: readonly string[],
    details: Record<string, unknown>,
  ): Promise<void> {
    this.manifest.stages[stage] = {
      status, params: structuredClone(params), outputs: outputs.map(assertRelativeArtifactPath),
      ...(Object.keys(details).length > 0 ? { details: structuredClone(details) } : {}),
    };
    await this.save();
  }

  private async save(): Promise<void> {
    await writeFile(this.filePath, encodeLfUtf8(`${JSON.stringify(this.manifest, null, 2)}\n`));
  }
}

function emptyManifest(source: SourceIdentity): ManifestDocument {
  return { schema_version: 1, source: structuredClone(source), stages: {} };
}

function sameSource(first: SourceIdentity, second: SourceIdentity): boolean {
  if (first.kind !== second.kind) return false;
  return first.kind === 'local' && second.kind === 'local'
    ? first.sha256 === second.sha256 && first.size === second.size
    : first.kind === 'url' && second.kind === 'url' &&
      first.extractor === second.extractor && first.videoId === second.videoId;
}

async function loadManifest(path: string): Promise<ManifestDocument> {
  let parsed: unknown;
  try { parsed = JSON.parse(await readFile(path, 'utf8')) as unknown; } catch (error: unknown) {
    throw new ManifestConflictError(`Existing manifest is invalid: ${error instanceof Error ? error.message : 'parse failure'}`);
  }
  if (!isManifest(parsed)) throw new ManifestConflictError('Existing manifest has an unsupported schema');
  return parsed;
}

function isManifest(value: unknown): value is ManifestDocument {
  if (typeof value !== 'object' || value === null || !('schema_version' in value) ||
    !('source' in value) || !isSourceIdentity(value.source) || !('stages' in value) ||
    value.schema_version !== 1 || typeof value.stages !== 'object' || value.stages === null) return false;
  return Object.values(value.stages).every(isStageRecord);
}

function isSourceIdentity(value: unknown): value is SourceIdentity {
  if (typeof value !== 'object' || value === null || !('kind' in value)) return false;
  if (value.kind === 'local') return 'filename' in value && typeof value.filename === 'string' &&
    'size' in value && typeof value.size === 'number' && 'mtimeNs' in value &&
    typeof value.mtimeNs === 'string' && 'sha256' in value && typeof value.sha256 === 'string';
  return value.kind === 'url' && 'url' in value && typeof value.url === 'string' &&
    'extractor' in value && typeof value.extractor === 'string' &&
    'videoId' in value && typeof value.videoId === 'string';
}

function isStageRecord(value: unknown): value is StageRecord {
  if (typeof value !== 'object' || value === null || !('status' in value) ||
    !['running', 'done', 'disabled', 'unavailable'].includes(String(value.status)) || !('params' in value) ||
    typeof value.params !== 'object' || value.params === null || !('outputs' in value) ||
    !Array.isArray(value.outputs) || !value.outputs.every((path) => typeof path === 'string')) return false;
  if ('details' in value && (typeof value.details !== 'object' || value.details === null || Array.isArray(value.details))) return false;
  try {
    value.outputs.forEach((path) => assertRelativeArtifactPath(path));
  } catch {
    return false;
  }
  return true;
}

