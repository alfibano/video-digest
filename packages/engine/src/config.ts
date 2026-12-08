import { isAbsolute, normalize, resolve } from 'node:path';

export const PRIMARY_ENV_PREFIX = 'VIDEO_DIGEST_';
export const LEGACY_ENV_PREFIX = 'VIDEO_ANALYSIS_';

export function envValue(
  env: Readonly<Record<string, string | undefined>>,
  suffix: string,
  defaultValue?: string,
): string | undefined {
  const primaryName = `${PRIMARY_ENV_PREFIX}${suffix}`;
  const legacyName = `${LEGACY_ENV_PREFIX}${suffix}`;
  return Object.hasOwn(env, primaryName) ? env[primaryName] : env[legacyName] ?? defaultValue;
}

export class InvalidInstallRootError extends Error {
  readonly exitCode = 2;

  constructor(name: string) {
    super(`${name} must be an absolute path`);
    this.name = 'InvalidInstallRootError';
  }
}

export function resolveInstallRoot(
  input: string | undefined,
  env: Readonly<Record<string, string | undefined>>,
  packageRoot: string,
): string {
  const selected = input || envValue(env, 'INSTALL_ROOT');
  if (!selected) return resolve(packageRoot);
  if (!isAbsolute(selected)) throw new InvalidInstallRootError(installRootName(input, env));
  return normalize(selected);
}

function installRootName(input: string | undefined, env: Readonly<Record<string, string | undefined>>): string {
  if (input) return '--install-root';
  return Object.hasOwn(env, 'VIDEO_DIGEST_INSTALL_ROOT') ? 'VIDEO_DIGEST_INSTALL_ROOT' : 'VIDEO_ANALYSIS_INSTALL_ROOT';
}
