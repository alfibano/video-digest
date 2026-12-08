import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveAiSelection, requiresRemoteAiConsent, resolveCorrectionSettings, resolveProvider, readySettings, providerDefaultModel, sdkLocality, hostProviderConflicts, correctionSkipReason } from '../src/correction/selection.ts';
import { resolveHostModel, modelSibling, type ConfigReader } from '../src/correction/host-models.ts';
import type { AiHost } from '../src/correction/types.ts';

function reader(files: Readonly<Record<string, string>> = {}, home = '/home', cwd = '/project'): ConfigReader {
  return { home, cwd, read: (path) => files[path] };
}

test('check_provider_selection_matrix_ExplicitEnvironmentAndHostExpectedPythonParity', async () => {
  const which = (name: string): string | undefined => ({ claude: 'claude-bin', 'codex.cmd': 'codex-shim' })[name];
  assert.deepEqual(resolveProvider({ CLAUDECODE: '1', CODEX_THREAD_ID: 'x' }, undefined, which), ['claude-code', 'claude-bin']);
  assert.deepEqual(resolveProvider({ CODEX_SESSION_ID: 'x' }, undefined, which), ['codex', 'codex-shim']);
  assert.deepEqual(resolveProvider({ OPENAI_API_KEY: 'secret' }, undefined, which), ['openai', undefined]);
  assert.deepEqual(resolveProvider({}, undefined, which), [undefined, undefined]);
  assert.deepEqual(resolveProvider({ OPENAI_API_KEY: 'x' }, 'local', which), ['local', undefined]);
  assert.equal(providerDefaultModel('codex'), 'gpt-6-luna');
  const config = reader({ '/home/.codex/config.toml': 'model = "gpt-5.6-sol"\nmodel_provider = "ollama"' });
  const codex = await resolveCorrectionSettings({ provider: 'openai' }, { CODEX_SESSION_ID: 'x', VIDEO_ANALYSIS_HOST: 'local' }, config, which);
  assert.equal(codex.locality, 'remote');
  assert.equal(codex.model, 'gpt-6-luna');
  const claw = reader({ '/fixture/openclaw.json': '{agents:{defaults:{model:{primary:"ollama/llama"}}}}' });
  const openai = await resolveCorrectionSettings({ host: 'openclaw' }, { OPENAI_API_KEY: 'secret' }, claw, which);
  assert.equal(openai.provider, 'openai');
  assert.equal(openai.locality, 'remote');
});

test('check_provider_selection_matrix_ConflictingExplicitHostExpectedExit2', async () => {
  const settings = await resolveCorrectionSettings({ provider: 'openai', host: 'openclaw' }, {}, reader());
  assert.equal(settings.hostConflict, true);
  assert.equal(settings.error, 2);
});

test('resolveCorrectionSettings_HostProviderOverridesRequestedHost_ExpectedProviderHost', async () => {
  const settings = await resolveCorrectionSettings({ provider: 'codex' }, {}, reader(), (name) => name === 'codex' ? 'codex-bin' : undefined);
  assert.equal(settings.host, 'codex');
  assert.equal(settings.provider, 'codex');
  assert.equal(settings.hostConflict, false);
  const conflict = await resolveCorrectionSettings({ provider: 'codex', host: 'openclaw' }, {}, reader(), (name) => name === 'codex' ? 'codex-bin' : undefined);
  assert.equal(conflict.error, 2);
});

test('hostProviderConflicts_AutoSelectionAndExplicitMismatch_ExpectedPythonParity', () => {
  assert.equal(hostProviderConflicts({ host: 'codex', provider: 'auto' }, {}), false);
  assert.equal(hostProviderConflicts({ host: 'codex' }, { VIDEO_DIGEST_CORRECT_PROVIDER: 'openai' }), true);
  assert.equal(sdkLocality({}, { VIDEO_ANALYSIS_AI_LOCALITY: 'local' }), 'local');
});

test('check_host_detection_and_provenance_HostSourcesExpectedPythonParity', async () => {
  const cases: Array<[Record<string, string>, AiHost | 'unknown']> = [
    [{ VIDEO_ANALYSIS_HOST: 'codex' }, 'codex'], [{ CLAUDECODE: '1' }, 'claude-code'],
    [{ CODEX_SESSION_ID: 'x' }, 'codex'], [{}, 'unknown'],
  ];
  const actual = await Promise.all(cases.map(([env]) => resolveHostModel(env, reader(), {})));
  assert.deepEqual(actual.map((item) => item.host), cases.map(([, host]) => host));
  const explicit = await resolveHostModel({ CLAUDECODE: '1' }, reader(), { host: 'openclaw' });
  assert.match(explicit.reasons.host, /explicit/i);
});

test('check_claude_model_resolution_precedence_ConfigSourcesAndRolesExpectedPythonParity', async () => {
  const files = {
    '/project/.claude/settings.local.json': '{"model":"local"}',
    '/project/.claude/settings.json': '{"model":"project"}',
    '/home/.claude/settings.json': '{"model":"user"}',
  };
  assert.equal((await resolveHostModel({ CLAUDECODE: '1' }, reader(files), {})).defaultModel, 'local');
  assert.equal((await resolveHostModel({ CLAUDECODE: '1', ANTHROPIC_MODEL: 'env' }, reader(files), {})).defaultModel, 'env');
  const low = await resolveHostModel({ CLAUDECODE: '1', ANTHROPIC_MODEL: 'x', ANTHROPIC_DEFAULT_HAIKU_MODEL: 'cheap' }, reader(files), {});
  assert.equal(low.lowCostModel, 'cheap');
  assert.equal((await resolveHostModel({ CLAUDECODE: '1', ANTHROPIC_MODEL: 'claude-sonnet-4' }, reader(), {})).lowCostModel, 'haiku');
  assert.equal((await resolveHostModel({ CLAUDECODE: '1', ANTHROPIC_MODEL: 'vendor-special-model', ANTHROPIC_BASE_URL: 'https://custom.invalid' }, reader(), {})).lowCostModel, undefined);
});

test('check_codex_model_resolution_precedence_ProfileTomlAndEndpointIdentityExpectedPythonParity', async () => {
  const home = '/codex-home';
  const result = await resolveHostModel({ CODEX_SESSION_ID: 'x', CODEX_HOME: home }, reader({
    [`${home}/config.toml`]: 'profile="work"\n[model_providers.test]\nbase_url="https://example.invalid/v1?key=x"\n[profiles.work]\nmodel="gpt-6-luna"\nmodel_provider="test"',
    [`${home}/work.config.toml`]: 'model="deepseek-v4-pro"\noss_provider="ollama"',
  }), {});
  assert.equal(result.defaultModel, 'deepseek-v4-pro');
  assert.equal(result.endpointIdentity, 'provider:openai');
  const urlResult = await resolveHostModel({ CODEX_SESSION_ID: 'x', CODEX_HOME: home }, reader({
    [`${home}/config.toml`]: 'model="gpt-6-luna"\nmodel_provider="test"\n[model_providers.test]\nbase_url="https://example.invalid/v1?key=x"',
  }), {});
  assert.equal(urlResult.endpointIdentity, 'https://example.invalid/v1');
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});

test('check_openclaw_json5_resolution_CommentsAndPathsExpectedPythonParity', async () => {
  const path = '/project/openclaw.json';
  const source = "{ // line\n /* block */ agents:{defaults:{model:{primary:'anthropic/claude-sonnet-4',},},}, providers:{anthropic:{baseUrl:'https://example.invalid/v1?token=x#frag',},}, note:'literal // marker,}',}";
  const config = reader({ [path]: source, '/state/openclaw.json': '{agents:{defaults:{model:{primary:"qwen/qwen3-max"}}}}', '/home/.openclaw/openclaw.json': '{agents:{defaults:{model:{primary:"qwen/qwen3-max"}}}}' });
  const result = await resolveHostModel({ OPENCLAW_CONFIG_PATH: path }, config, { host: 'openclaw' });
  assert.equal(result.defaultModel, 'anthropic/claude-sonnet-4');
  assert.equal(result.endpointIdentity, 'https://example.invalid/v1');
  assert.equal((await resolveHostModel({ OPENCLAW_STATE_DIR: '/state' }, config, { host: 'openclaw' })).defaultModel, 'qwen/qwen3-max');
  assert.doesNotMatch(JSON.stringify(result), /secret|token/);
});

test('check_model_family_siblings_AllFamiliesExpectedPythonParity', async () => {
  const examples = [['anthropic', 'claude-sonnet-4', 'haiku'], ['openai', 'gpt-6-luna', 'gpt-6-luna'], ['glm', 'glm-5.3-air', 'GLM-5.3-Flash'], ['deepseek', 'deepseek-v4-pro', 'deepseek-flash'], ['qwen', 'qwen3-max', 'qwen-flash'], ['mistral', 'mistral-large-latest', 'mistral-small-latest'], ['gemini', 'gemini-3.5-pro', 'gemini-3.5-flash-lite'], ['kimi', 'kimi-k2', undefined], ['ollama', 'custom', undefined]] as const;
  const actual = await Promise.all(examples.map(([provider, model]) => resolveHostModel({ OPENCLAW_CONFIG_PATH: '/fixture/openclaw.json' }, reader({ '/fixture/openclaw.json': JSON.stringify({ agents: { defaults: { model: { primary: `${provider}/${model}` } } } }) }), { host: 'openclaw' })));
  assert.deepEqual(actual.map((item) => item.lowCostModel), examples.map(([provider, , cheap]) => cheap ? `${provider}/${cheap}` : undefined));
});

test('modelSibling_BiggerFamilyChoices_ExpectedPythonParity', () => {
  assert.deepEqual([
    modelSibling('anthropic', 'claude-sonnet-4', 'bigger'), modelSibling('openai', 'gpt-6-luna', 'bigger'),
    modelSibling('glm', 'glm-5.3-air', 'bigger'), modelSibling('deepseek', 'deepseek-flash', 'bigger'),
    modelSibling('qwen', 'qwen3-max', 'bigger'), modelSibling('mistral', 'mistral-large', 'bigger'),
    modelSibling('gemini', 'gemini-pro', 'bigger'), modelSibling('kimi', 'kimi-k2', 'bigger'),
  ], ['claude-sonnet-4', 'gpt-5.6-sol', undefined, 'deepseek-v4-pro', undefined, undefined, undefined, undefined]);
});

test('modelSibling_UndefinedModel_ExpectedFamilyValue', () => {
  assert.equal(modelSibling('openai', undefined, 'low'), undefined);
});

test('modelSibling_ModelContainsSibling_ExpectedConfiguredModel', () => {
  assert.equal(modelSibling('openai', 'openai/gpt-6-luna-2026', 'low'), 'openai/gpt-6-luna-2026');
});

test('familyFor_ProviderAliasWithForeignModel_ExpectedModelPatternFamily', () => {
  assert.equal(modelSibling('openai', 'claude-x', 'low'), 'haiku');
});

test('familyFor_PrefixedModelWithTwoSlashes_ExpectedFirstSlashSplit', () => {
  assert.equal(modelSibling('openai', 'prefix/middle/claude-x', 'low'), undefined);
});

test('familyFor_LocalProvider_ExpectedNoSibling', () => {
  assert.equal(modelSibling('ollama', 'ollama/claude-x', 'low'), undefined);
});

test('check_locality_evidence_LoopbackAndDeclarationsExpectedPythonParity', async () => {
  const cases = [['custom', 'http://127.0.0.1:11434/v1', {}, 'remote'], ['ollama', undefined, {}, 'local'], ['custom', undefined, { VIDEO_ANALYSIS_AI_LOCALITY: 'local' }, 'local'], ['custom', undefined, { VIDEO_ANALYSIS_HOST: 'local' }, 'remote'], ['custom', undefined, { VIDEO_ANALYSIS_AI_LOCALITY: 'nearby' }, 'remote'], ['custom', undefined, { VIDEO_ANALYSIS_AI_LOCALITY: 'remote' }, 'remote']] as const;
  for (const [provider, endpoint, env, expected] of cases) {
    const body = JSON.stringify({ agents: { defaults: { model: { primary: `${provider}/model` } } }, ...(endpoint ? { providers: { [provider]: { baseUrl: endpoint } } } : {}) });
    const item = await resolveHostModel({ ...env, OPENCLAW_CONFIG_PATH: '/fixture/config.json' }, reader({ '/fixture/config.json': body }), { host: 'openclaw' });
    assert.equal(item.locality, expected);
  }
});

test('requiresRemoteAiConsent_SourceAndLocalityMatrixExpectedPythonParity', () => {
  for (const source of ['local', 'url'] as const) for (const locality of ['local', 'remote'] as const) {
    assert.equal(requiresRemoteAiConsent(source, locality), source === 'local' && locality !== 'local');
  }
});

test('correctionSkipReason_DisabledManualMissingSpeechAndMissingKey_ExpectedPythonParity', () => {
  assert.equal(correctionSkipReason({ noCorrect: true, source: 'whisper' }), 'disabled');
  assert.equal(correctionSkipReason({ noCorrect: false, source: 'manual' }), 'manual subtitles');
  assert.equal(correctionSkipReason({ noCorrect: false, source: 'none', apiKey: 'secret' }), 'no speech source');
  assert.equal(correctionSkipReason({ noCorrect: false, source: 'whisper' }), 'no API key');
});

test('resolveAiSelection_ExperimentalProviders_ExpectedLabels', async () => {
  const actual = await Promise.all(['gemini-cli', 'antigravity'].map((provider) => resolveAiSelection({ provider, env: {}, configReader: reader() })));
  assert.deepEqual(actual.map((item) => item.experimental), [true, true]);
});

test('readySettings_LocalProviderWithoutExplicitTrust_ExpectedExit2', async () => {
  const settings = await resolveCorrectionSettings({ provider: 'local', baseUrl: 'http://127.0.0.1:11434/v1' }, {}, reader());
  assert.equal(readySettings(settings).error, 2);
});

test('resolveCorrectionSettings_CorrectModelOpenAiBaseUrlAndLocalNoKey_ExpectedPythonParity', async () => {
  const settings = await resolveCorrectionSettings({ provider: 'openai', locality: 'local' }, {
    OPENAI_BASE_URL: 'http://localhost:1234/v1', VIDEO_DIGEST_CORRECT_MODEL: 'custom-model',
  }, reader());
  assert.equal(settings.baseUrl, 'http://localhost:1234/v1');
  assert.equal(settings.model, 'custom-model');
  assert.equal(settings.apiKey, 'local-no-key');
  assert.equal(settings.endpointIdentity, 'unknown');
});

test('readySettings_ImplicitMissingHost_ExpectedNoneProviderDowngrade', async () => {
  const settings = await resolveCorrectionSettings({ provider: 'auto' }, { CLAUDECODE: '1' }, reader());
  const ready = readySettings(settings);
  assert.equal(ready.missingImplicitHost, 'claude-code');
  assert.equal(ready.settings.provider, 'none');
  const explicit = await resolveCorrectionSettings({ provider: 'claude-code' }, {}, reader());
  assert.equal(readySettings(explicit).error, 2);
});

test('resolveCorrectionSettings_UnknownProvider_ExpectedExit2', async () => {
  const settings = await resolveCorrectionSettings({ provider: 'custom-provider' }, {}, reader());
  assert.equal(readySettings(settings).error, 2);
});
