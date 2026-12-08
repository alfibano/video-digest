export type AiProvider = 'none' | 'claude-code' | 'codex' | 'openclaw' | 'openai' | 'local' | 'gemini-cli' | 'antigravity';
export type AiHost = 'claude-code' | 'codex' | 'openclaw';
export type AiLocality = 'local' | 'remote';
export type MediaSourceKind = 'local' | 'url';

export type HostModelConfig = { model?: string; lowCostModel?: string };
export type ConfigReader = { home: string; cwd: string; read(path: string): string | undefined };
export type ExplicitHostInput = { host?: string | undefined; locality?: string | undefined };
export type HostModel = {
  host: string; defaultModel: string | undefined; lowCostModel: string | undefined; provider: string;
  endpointIdentity: string; locality: AiLocality; reasons: Record<string, string>;
};

export type AiSelectionRequest = {
  provider?: string; host?: string; model?: string; baseUrl?: string; locality?: string;
  env: Readonly<Record<string, string | undefined>>; configReader: ConfigReader;
};

export type AiSelection = {
  provider: AiProvider; host: string; model: string | undefined; defaultModel: string | undefined;
  lowCostModel: string | undefined; locality: AiLocality; experimental: boolean; modelRole: 'default' | 'low-cost';
  reason: string; endpointIdentity: string;
};

export type CorrectionSelectionInput = {
  provider?: string; host?: string; model?: string; baseUrl?: string; locality?: string;
  apiKey?: string; allowRemoteAi?: boolean; noCorrect?: boolean;
};
export type CorrectionSelection = AiSelection & {
  apiKey: string | undefined; baseUrl: string | undefined; executable: string | undefined; hostConflict: boolean; error?: number; explicitProvider: boolean;
};
