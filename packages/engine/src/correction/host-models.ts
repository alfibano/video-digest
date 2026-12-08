import { posix } from 'node:path';
import { envValue } from '../config.ts';
import type { ConfigReader, ExplicitHostInput, HostModel } from './types.ts';

type ModelFamily = { aliases: readonly string[]; pattern: RegExp; low?: string; bigger?: string };
export const MODEL_FAMILIES: readonly ModelFamily[] = [
  { aliases: ['anthropic', 'claude'], pattern: /^(?:claude[-_/].*|haiku|sonnet|opus|opusplan)$/, low: 'haiku', bigger: 'sonnet' },
  { aliases: ['openai', 'gpt', 'codex'], pattern: /^gpt[-_/].*$/, low: 'gpt-6-luna', bigger: 'gpt-5.6-sol' },
  { aliases: ['glm', 'zai', 'zhipu'], pattern: /^glm[-_/].*$/, low: 'GLM-5.3-Flash' },
  { aliases: ['deepseek'], pattern: /^deepseek[-_/].*$/, low: 'deepseek-flash', bigger: 'deepseek-v4-pro' },
  { aliases: ['qwen', 'alibaba'], pattern: /^qwen.*$/, low: 'qwen-flash' },
  { aliases: ['mistral'], pattern: /^mistral[-_/].*$/, low: 'mistral-small-latest' },
  { aliases: ['gemini', 'google'], pattern: /^gemini[-_/].*$/, low: 'gemini-3.5-flash-lite' },
  { aliases: ['kimi', 'moonshot'], pattern: /^kimi[-_/].*$/ },
] as const;
export const LOCAL_PROVIDERS = new Set(['ollama', 'lmstudio', 'local']);

export async function resolveHostModel(env: Readonly<Record<string, string | undefined>>, reader: ConfigReader,
  explicit: ExplicitHostInput): Promise<HostModel> {
  const [host, hostReason] = detectHost(env, explicit);
  const facts = await hostModel(env, reader, host);
  const identity = host === 'claude-code' && !facts.endpoint
    ? 'anthropic-native'
    : endpointIdentity(facts.endpoint, facts.provider);
  const [locality, localityReason] = resolveLocality(env, explicit, facts.provider);
  return {
    host, defaultModel: facts.model, lowCostModel: facts.low, provider: facts.provider,
    endpointIdentity: identity, locality,
    reasons: {
      host: hostReason,
      default_model: facts.reason,
      low_cost_model: facts.lowReason,
      provider: facts.provider !== 'unknown' ? 'provider resolved from host config' : 'no provider resolved',
      endpoint_identity: 'sanitized endpoint identity',
      locality: localityReason,
    },
  };
}

export function modelSibling(provider: string, model: string | undefined, sibling: 'low' | 'bigger'): string | undefined {
  const family = familyFor(provider, model);
  const value = sibling === 'low' ? family?.low : family?.bigger;
  if (!value) return undefined;
  if ((model ?? '').toLowerCase().includes(value.toLowerCase())) return model;
  return `${model?.includes('/') ? `${model.split('/', 1)[0]}/` : ''}${value}`;
}

function detectHost(env: Readonly<Record<string, string | undefined>>, explicit: ExplicitHostInput): [string, string] {
  if (explicit.host) return [explicit.host.trim().toLowerCase(), 'selected by explicit host input'];
  const configured = envValue(env, 'HOST');
  if (configured) return [configured.trim().toLowerCase(), 'selected by product HOST setting'];
  if (env.CLAUDECODE) return ['claude-code', 'detected from Claude Code marker'];
  if (env.CODEX_SESSION_ID || env.CODEX_THREAD_ID) return ['codex', 'detected from Codex session marker'];
  return ['unknown', 'no explicit host or Claude/Codex marker was present'];
}

function read(reader: ConfigReader, path: string): string | undefined {
  try { return reader.read(path); } catch { return undefined; }
}

type HostFacts = { model: string | undefined; provider: string; endpoint: string | undefined; low: string | undefined; reason: string; lowReason: string };
function noModel(reason: string): HostFacts { return { model: undefined, provider: 'unknown', endpoint: undefined, low: undefined, reason, lowReason: 'no known same-family sibling' }; }
function siblingReason(low: string | undefined, model: string | undefined): string {
  if (!low) return 'no known same-family sibling';
  return low === model ? 'configured model already has the low-cost role' : 'selected from model family';
}

async function hostModel(env: Readonly<Record<string, string | undefined>>, reader: ConfigReader, host: string): Promise<HostFacts> {
  if (host === 'claude-code') return claudeHostModel(env, reader);
  return configuredHostModel(env, reader, host);
}

function claudeDefault(env: Readonly<Record<string, string | undefined>>, reader: ConfigReader): { model: string | undefined; reason: string } {
  if (env.ANTHROPIC_MODEL) return { model: env.ANTHROPIC_MODEL, reason: 'from ANTHROPIC_MODEL' };
  const paths = [
    [posix.join(reader.cwd, '.claude/settings.local.json'), 'local settings'],
    [posix.join(reader.cwd, '.claude/settings.json'), 'project settings'],
    [posix.join(reader.home, '.claude/settings.json'), 'user settings'],
  ] as const;
  for (const [path, label] of paths) {
    const model = stringValue(objectValue(parseJson(read(reader, path)))?.model);
    if (model) return { model, reason: `from Claude ${label}` };
  }
  return { model: undefined, reason: 'no configured Claude model was found' };
}

function claudeLow(env: Readonly<Record<string, string | undefined>>, model: string | undefined,
  baseUrl: string | undefined): { model: string | undefined; reason: string } {
  for (const name of ['ANTHROPIC_DEFAULT_HAIKU_MODEL', 'ANTHROPIC_SMALL_FAST_MODEL'] as const) {
    const configured = env[name];
    if (configured) return { model: configured, reason: `from ${name}` };
  }
  if (baseUrl) {
    const low = modelSibling('anthropic', model, 'low');
    return { model: low, reason: siblingReason(low, model) };
  }
  if (model?.toLowerCase().includes('haiku')) {
    return { model, reason: 'configured model already has the low-cost role' };
  }
  return { model: 'haiku', reason: 'native Claude haiku alias; no custom base URL' };
}

function claudeHostModel(env: Readonly<Record<string, string | undefined>>, reader: ConfigReader): HostFacts {
  const configured = claudeDefault(env, reader);
  const endpoint = env.ANTHROPIC_BASE_URL;
  const low = claudeLow(env, configured.model, endpoint);
  return {
    model: configured.model,
    provider: 'anthropic',
    endpoint,
    low: low.model,
    reason: configured.reason,
    lowReason: low.reason,
  };
}

function configuredHostModel(env: Readonly<Record<string, string | undefined>>, reader: ConfigReader, host: string): HostFacts {
  if (host === 'codex') return codexHostModel(env, reader);
  if (host === 'openclaw') return openclawHostModel(env, reader);
  return noModel('host has no model configuration');
}

function codexHostModel(env: Readonly<Record<string, string | undefined>>, reader: ConfigReader): HostFacts {
  const [config, reason] = tomlConfig(env, reader);
  const [model, provider, endpoint] = codexValues(config);
  const low = modelSibling(provider, model, 'low');
  return { model, provider, endpoint, low, reason, lowReason: siblingReason(low, model) };
}

function tomlConfig(env: Readonly<Record<string, string | undefined>>, reader: ConfigReader): [Record<string, unknown>, string] {
  const home = env.CODEX_HOME || posix.join(reader.home, '.codex');
  const config = parseToml(read(reader, posix.join(home, 'config.toml')));
  const profile = stringValue(config.profile);
  if (!profile) return [config, 'Codex configured default; live --oss, -m, and --profile flags are not observable'];
  const overlay = parseToml(read(reader, posix.join(home, `${profile}.config.toml`)));
  return [{ ...config, ...overlay }, 'Codex configured default; live --oss, -m, and --profile flags are not observable'];
}

function codexValues(config: Record<string, unknown>): [string | undefined, string, string | undefined] {
  const model = stringValue(config.model);
  const provider = stringValue(config.model_provider) || 'openai';
  const providers = objectValue(config.model_providers);
  const entry = objectValue(providers?.[provider]);
  return [model, provider, stringValue(entry?.base_url)];
}

function openclawPath(env: Readonly<Record<string, string | undefined>>, reader: ConfigReader): string {
  if (env.OPENCLAW_CONFIG_PATH) return env.OPENCLAW_CONFIG_PATH;
  if (env.OPENCLAW_STATE_DIR) return posix.join(env.OPENCLAW_STATE_DIR, 'openclaw.json');
  return posix.join(reader.home, '.openclaw/openclaw.json');
}

function openclawHostModel(env: Readonly<Record<string, string | undefined>>, reader: ConfigReader): HostFacts {
  const source = read(reader, openclawPath(env, reader));
  return openclawValues(source);
}

function openclawValues(source: string | undefined): HostFacts {
  if (!source?.trim()) return noModel('no OpenClaw config found');
  const config = parseJson5(source);
  if (config === undefined) return noModel('OpenClaw config was malformed');
  const model = nestedString(config, ['agents', 'defaults', 'model', 'primary']);
  if (!model) return noModel('OpenClaw config has no primary model');
  const provider = model.includes('/') ? model.split('/', 1)[0] ?? 'unknown' : 'unknown';
  const providers = objectValue(nested(config, ['models', 'providers']))
    ?? objectValue(nested(config, ['providers']));
  const entry = objectValue(providers?.[provider]);
  const endpoint = stringValue(entry?.baseUrl || entry?.base_url);
  const low = modelSibling(provider, model, 'low');
  return { model, provider, endpoint, low, reason: 'from agents.defaults.model.primary', lowReason: siblingReason(low, model) };
}

function resolveLocality(env: Readonly<Record<string, string | undefined>>, explicit: ExplicitHostInput,
  provider: string): ['local' | 'remote', string] {
  const declared = explicit.locality || envValue(env, 'AI_LOCALITY');
  if (declared?.toLowerCase() === 'local') return ['local', 'explicit locality declaration'];
  if (declared?.toLowerCase() === 'remote') return ['remote', 'explicit locality declaration'];
  if (declared) return ['remote', 'invalid locality defaults to remote'];
  if (LOCAL_PROVIDERS.has(provider.toLowerCase())) return ['local', 'provider ID identifies local inference'];
  return ['remote', 'no local provider evidence or explicit declaration'];
}

function familyFor(provider: string, model?: string): (typeof MODEL_FAMILIES)[number] | undefined {
  const p = provider.toLowerCase();
  if (LOCAL_PROVIDERS.has(p)) {
    return MODEL_FAMILIES.find((family) => (family.aliases as readonly string[]).includes(p));
  }
  const normalizedModel = (model ?? '').toLowerCase();
  const firstSlash = normalizedModel.indexOf('/');
  const name = firstSlash < 0 ? normalizedModel : normalizedModel.slice(firstSlash + 1);
  return MODEL_FAMILIES.find((family) => family.pattern.test(name));
}

function endpointIdentity(endpoint: string | undefined, provider: string): string {
  if (!endpoint) return provider === 'unknown' ? 'unknown' : `provider:${provider}`;
  try {
    const url = new URL(endpoint);
    if (!url.protocol || !url.hostname) return `provider:${provider}`;
    const port = url.port ? `:${url.port}` : '';
    const path = url.pathname.replace(/\/+$/, '');
    return `${url.protocol.toLowerCase()}//${url.hostname.toLowerCase()}${port}${path}`;
  } catch { return `provider:${provider}`; }
}

function parseJson(source?: string): unknown {
  try {
    return source ? JSON.parse(source) as unknown : undefined;
  } catch {
    return undefined;
  }
}

function objectValue(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function nested(value: unknown, keys: readonly string[]): unknown {
  let current: unknown = value;
  for (const key of keys) current = objectValue(current)?.[key];
  return current;
}

function nestedString(value: unknown, keys: readonly string[]): string | undefined {
  return stringValue(nested(value, keys));
}

function parseToml(source?: string): Record<string, unknown> {
  if (!source) return {};
  const root: Record<string, unknown> = {};
  let table = root;
  for (const raw of source.split(/\r?\n/)) {
    const line = stripTomlComment(raw).trim();
    if (!line) continue;
    const section = /^\[([^\]]+)\]$/.exec(line);
    if (section) {
      const parts = (section[1] ?? '').split('.');
      if (parts.some((part) => !/^[\w-]+$/.test(part))) return {};
      table = root;
      for (const part of parts) {
        const next = objectValue(table[part]) ?? {};
        table[part] = next;
        table = next;
      }
      continue;
    }
    const entry = /^([\w-]+)\s*=\s*("(?:\\.|[^"\\])*"|'[^']*')\s*$/.exec(line);
    if (!entry) return {};
    const value = entry[2] ?? '';
    const parsed = value.startsWith('"') ? parseJson(value) : value.slice(1, -1);
    if (typeof parsed !== 'string') return {};
    table[entry[1] ?? ''] = parsed;
  }
  return root;
}
function stripTomlComment(line: string): string {
  let quote = '';
  for (let index = 0; index < line.length; index++) {
    const char = line[index] ?? '';
    if (quote && char === quote && line[index - 1] !== '\\') quote = '';
    else if (!quote && (char === '"' || char === "'")) quote = char;
    else if (!quote && char === '#') return line.slice(0, index);
  }
  return line;
}

function parseJson5(source?: string): unknown {
  if (!source?.trim()) return undefined;
  const noComments = stripJsonComments(source);
  const doubleQuoted = convertSingleQuotes(noComments);
  const quotedKeys = quoteJson5Keys(doubleQuoted);
  const withoutTrailingCommas = removeJson5TrailingCommas(quotedKeys);
  try { return JSON.parse(withoutTrailingCommas) as unknown; } catch { return undefined; }
}

function quoteJson5Keys(source: string): string {
  let output = '';
  let quote = '';
  let escaped = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index] ?? '';
    if (quote) {
      output += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      output += char;
      continue;
    }
    if (char === '{' || char === ',') {
      const end = bareKeyEnd(source, index + 1);
      if (end !== undefined) {
        output += `${char}"${source.slice(index + 1, end).trim()}"`;
        index = end - 1;
        continue;
      }
    }
    output += char;
  }
  return output;
}

function bareKeyEnd(source: string, start: number): number | undefined {
  let index = start;
  while (index < source.length && /\s/.test(source[index] ?? '')) index++;
  const key = /^[A-Za-z_$][\w$-]*/.exec(source.slice(index));
  if (!key) return undefined;
  const end = index + key[0].length;
  return source.slice(end).trimStart().startsWith(':') ? end : undefined;
}

function removeJson5TrailingCommas(source: string): string {
  let output = '';
  let quote = '';
  let escaped = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index] ?? '';
    if (quote) {
      output += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
      output += char;
    } else if (char === ',' && /^[\s]*[}\]]/.test(source.slice(index + 1))) {
      continue;
    } else {
      output += char;
    }
  }
  return output;
}

function stripJsonComments(source: string): string {
  let output = '';
  let quote = '';
  let escaped = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index] ?? '';
    const next = source[index + 1] ?? '';
    if (quote) {
      output += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
    } else if (char === '"' || char === "'") { quote = char; output += char; }
    else if (char === '/' && next === '/') { while (index < source.length && source[index] !== '\n') index++; output += '\n'; }
    else if (char === '/' && next === '*') { index += 2; while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) index++; index++; output += ' '; }
    else output += char;
  }
  return output;
}

function convertSingleQuotes(source: string): string {
  let output = '';
  let single = false;
  let escaped = false;
  for (const char of source) {
    if (single) {
      if (char === "'" && escaped) { output = output.slice(0, -1) + "'"; escaped = false; }
      else if (char === "'" && !escaped) { output += '"'; single = false; }
      else if (char === '"' && !escaped) output += '\\"';
      else output += char;
      if (char !== "'" || !escaped) escaped = char === '\\' && !escaped;
    } else if (char === "'") { output += '"'; single = true; escaped = false; }
    else output += char;
  }
  return output;
}
