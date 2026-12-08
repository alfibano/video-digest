import { join } from 'node:path';
import { LEGACY_ENV_PREFIX, PRIMARY_ENV_PREFIX } from './config.ts';
import type { InstallLayout } from './layout.ts';

export type ResolvedTool = { path: string; origin: 'env' | 'path' | 'bundled' };

export interface ToolLookupRunner {
  env: Readonly<Record<string, string | undefined>>;
  which(name: string): Promise<string | null>;
  bundled(name: string, installRoot: string, candidatePath: string): Promise<string | null>;
}

export async function resolveTool(
  name: string,
  envSuffix: string,
  layout: InstallLayout,
  runner: ToolLookupRunner,
): Promise<ResolvedTool | null> {
  const override = getOverride(runner.env, envSuffix);
  if (override) return { path: override, origin: 'env' };
  const systemPath = await runner.which(name);
  if (systemPath) return { path: systemPath, origin: 'path' };
  const candidatePath = join(layout.root, 'tools', name);
  const bundledPath = await runner.bundled(name, layout.root, candidatePath);
  return bundledPath ? { path: bundledPath, origin: 'bundled' } : null;
}

function getOverride(env: Readonly<Record<string, string | undefined>>, suffix: string): string | undefined {
  const primary = `${PRIMARY_ENV_PREFIX}${suffix}`;
  const legacy = `${LEGACY_ENV_PREFIX}${suffix}`;
  const selected = Object.hasOwn(env, primary) ? env[primary] : env[legacy];
  const trimmed = selected?.trim();
  return trimmed || undefined;
}
