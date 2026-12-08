export const ExitCode = {
  Success: 0,
  ProcessingFailure: 1,
  InvalidInput: 2,
  RefusalOrConflict: 3,
  ConsentRequired: 4,
} as const;

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];

export function isSupportedNode(version: string): boolean {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version);
  if (!match) return false;

  const [, major, minor] = match;
  return Number(major) > 22 || (Number(major) === 22 && Number(minor) >= 12);
}
