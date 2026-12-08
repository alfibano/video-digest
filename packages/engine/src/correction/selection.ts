import { envValue } from '../config.ts';
import { resolveHostModel } from './host-models.ts';
import type { AiHost, AiLocality, AiProvider, AiSelection, AiSelectionRequest, ConfigReader, CorrectionSelection, CorrectionSelectionInput } from './types.ts';

const HOSTS = ['claude-code', 'codex', 'openclaw'] as const;
const VALID_PROVIDERS = ['none', ...HOSTS, 'openai', 'local', 'gemini-cli', 'antigravity'] as const;
const EXPERIMENTAL = ['gemini-cli', 'antigravity'];
type Which = (name: string) => string | undefined;

export function resolveProvider(env: Readonly<Record<string, string | undefined>>, explicit?: string, which: Which = () => undefined): [string | undefined, string | undefined] {
  let provider = explicit !== undefined && explicit !== 'auto' ? explicit : envValue(env, 'CORRECT_PROVIDER');
  if (provider === undefined || provider === 'auto') {
    if (Object.hasOwn(env, 'CLAUDECODE')) provider = 'claude-code';
    else if (Object.hasOwn(env, 'CODEX_THREAD_ID') || Object.hasOwn(env, 'CODEX_SESSION_ID')) provider = 'codex';
    else if (env.OPENAI_API_KEY) provider = 'openai';
    else return [undefined, undefined];
  }
  const executable = provider === 'claude-code' ? which('claude')
    : provider === 'codex' ? which('codex') ?? which('codex.cmd')
      : provider === 'openclaw' ? which('openclaw') ?? which('openclaw.cmd') : undefined;
  return [provider, executable];
}

export function providerDefaultModel(provider: string): string {
  const models: Readonly<Record<string, string>> = { 'claude-code': 'claude-haiku-5-5', codex: 'gpt-6-luna', openai: 'gpt-6-luna', local: 'gpt-6-luna' };
  const model = models[provider];
  if (!model) throw new RangeError(`unknown correction provider: ${provider}`);
  return model;
}

export function consentRequired(source: string, locality: string): boolean { return source === 'local' && locality !== 'local'; }
export const requiresRemoteAiConsent = consentRequired;

export function sdkLocality(input: CorrectionSelectionInput, env: Readonly<Record<string, string | undefined>>): string {
  return input.locality || envValue(env, 'AI_LOCALITY') || 'remote';
}

export function hostProviderConflicts(input: CorrectionSelectionInput, env: Readonly<Record<string, string | undefined>>): boolean {
  const selected = input.provider && input.provider !== 'auto' ? input.provider : envValue(env, 'CORRECT_PROVIDER');
  return Boolean(input.host && selected && selected !== 'auto' && selected !== input.host);
}

export function correctionSkipReason(options: { noCorrect: boolean; source: string; apiKey?: string }): string | undefined {
  if (options.noCorrect) return 'disabled';
  if (options.source === 'manual') return 'manual subtitles';
  if (options.source === 'none') return 'no speech source';
  return options.apiKey ? undefined : 'no API key';
}

export async function resolveCorrectionSettings(input: CorrectionSelectionInput, env: Readonly<Record<string, string | undefined>>,
  configReader: ConfigReader, which: Which = () => undefined): Promise<CorrectionSelection> {
  const envProvider = envValue(env, 'CORRECT_PROVIDER');
  const explicitProvider = Boolean(input.provider && input.provider !== 'auto') || envProvider !== undefined && envProvider !== 'auto';
  const selectedProvider = input.provider && input.provider !== 'auto' ? input.provider : envProvider;
  const hostInput = input.host || envValue(env, 'HOST');
  const explicitHost = isAiHost(selectedProvider) ? selectedProvider : hostInput;
  const hostFacts = await resolveHostModel(env, configReader, { host: explicitHost, locality: input.locality });
  let [provider, executable] = resolveProvider(env, input.provider, which);
  if (!provider && input.host && !Object.hasOwn(env, 'OPENAI_API_KEY')) {
    provider = input.host;
    executable = which(input.host === 'claude-code' ? 'claude' : input.host);
  }
  const baseUrl = input.baseUrl || env.OPENAI_BASE_URL || undefined;
  const locality = provider === hostFacts.host ? hostFacts.locality : sdkLocality(input, env);
  const validLocality: AiLocality = locality === 'local' ? 'local' : 'remote';
  let apiKey = input.apiKey ?? env.OPENAI_API_KEY;
  if ((provider === 'local' || provider === 'openai') && !apiKey && validLocality === 'local' && baseUrl) apiKey = 'local-no-key';
  const explicitModel = input.model || envValue(env, 'CORRECT_MODEL');
  const isHostProvider = isAiHost(provider) && provider === hostFacts.host;
  const defaultModel = isHostProvider ? hostFacts.defaultModel : (provider === 'openai' || provider === 'local') ? providerDefaultModel(provider) : undefined;
  const lowCostModel = isHostProvider ? hostFacts.lowCostModel : (provider === 'openai' || provider === 'local') ? providerDefaultModel(provider) : undefined;
  const model = explicitModel ?? lowCostModel ?? defaultModel;
  const modelRole = explicitModel !== undefined || model === undefined || model === defaultModel ? 'default' : 'low-cost';
  const hostConflict = hostProviderConflicts(input, env);
  const known = isAiProvider(provider);
  const providerType: AiProvider = isAiProvider(provider) ? provider : 'none';
  return {
    provider: providerType, host: hostFacts.host, model, defaultModel, lowCostModel, locality: validLocality,
    experimental: EXPERIMENTAL.includes(provider ?? ''), modelRole,
    reason: explicitModel !== undefined ? 'explicit model selection' : isHostProvider ? hostFacts.reasons.low_cost_model ?? 'host default' : 'SDK provider default',
    endpointIdentity: hostFacts.endpointIdentity, apiKey, baseUrl, executable, hostConflict,
    explicitProvider, ...(hostConflict || !known ? { error: 2 } : {}),
  };
}

export function readySettings(settings: CorrectionSelection, input: CorrectionSelectionInput = {}, env: Readonly<Record<string, string | undefined>> = {}): { error?: number; missingImplicitHost?: string; settings: CorrectionSelection } {
  if (settings.error !== undefined) return { error: settings.error, settings };
  const explicitLocal = input.locality === 'local' || envValue(env, 'AI_LOCALITY') === 'local';
  if (settings.provider === 'local' && (!input.baseUrl && !env.OPENAI_BASE_URL || settings.locality !== 'local' || !explicitLocal)) return { error: 2, settings };
  if (isAiHost(settings.provider) && !settings.executable) {
    if (settings.explicitProvider) return { error: 2, settings };
    return { missingImplicitHost: settings.provider, settings: { ...settings, provider: 'none', executable: undefined } };
  }
  return { settings };
}

export async function resolveAiSelection(request: AiSelectionRequest): Promise<AiSelection> {
  const settings = await resolveCorrectionSettings(request, request.env, request.configReader);
  return {
    provider: settings.provider, host: settings.host, model: settings.model, defaultModel: settings.defaultModel,
    lowCostModel: settings.lowCostModel, locality: settings.locality, experimental: settings.experimental,
    modelRole: settings.modelRole, reason: settings.reason, endpointIdentity: settings.endpointIdentity,
  };
}

export function isAiHost(value: string | undefined): value is AiHost { return HOSTS.some((host) => host === value); }
export function asLocality(value: string | undefined): AiLocality { return value === 'local' ? 'local' : 'remote'; }
function isAiProvider(value: string | undefined): value is AiProvider { return VALID_PROVIDERS.some((provider) => provider === value); }
