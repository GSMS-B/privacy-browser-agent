import type {
  ProviderConfig,
  ProviderPreset,
  ProviderPresetId,
  PublicProviderConfig,
} from '../contracts/providers';
import type { PolicyDecision } from '../contracts/privacy';
import { evaluatePolicyGate } from '../policy/gate';

/**
 * Verified OpenAI-compatible provider registry (endpoints checked against official docs).
 * Providers are pure configuration data processed by a single OpenAICompatibleAdapter.
 */
export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'lmstudio',
    displayName: 'LM Studio (Local)',
    isLocal: true,
    defaultBaseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    requiresKey: false,
    capabilities: { jsonMode: false, toolCalls: true, vision: false, maxContext: 8192 },
    limits: {},
    docsUrl: 'https://lmstudio.ai/docs/app/api/endpoints/openai',
    corsHint: 'In LM Studio: Developer -> Server Settings -> Enable CORS = ON.',
  },
  {
    id: 'ollama',
    displayName: 'Ollama (Local)',
    isLocal: true,
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:7b',
    requiresKey: false,
    capabilities: { jsonMode: true, toolCalls: true, vision: false, maxContext: 8192 },
    limits: {},
    docsUrl: 'https://docs.ollama.com/openai',
    corsHint:
      'Start Ollama with OLLAMA_ORIGINS=chrome-extension://<EXTENSION_ID> (lock to your extension ID, not *).',
  },
  {
    id: 'llamacpp',
    displayName: 'llama.cpp server (Local)',
    isLocal: true,
    defaultBaseUrl: 'http://localhost:8080/v1',
    defaultModel: 'default',
    requiresKey: false,
    capabilities: { jsonMode: true, toolCalls: false, vision: false, maxContext: 8192 },
    limits: {},
    docsUrl: 'https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md',
    corsHint: 'Run llama-server (port 8080); localhost requests need Chrome localhost permission.',
  },
  {
    id: 'vllm',
    displayName: 'vLLM OpenAI Server (Local)',
    isLocal: true,
    defaultBaseUrl: 'http://localhost:8000/v1',
    defaultModel: 'default',
    requiresKey: false,
    capabilities: { jsonMode: true, toolCalls: true, vision: false, maxContext: 16384 },
    limits: {},
    docsUrl: 'https://docs.vllm.ai/en/latest/serving/openai_compatible_server/',
    corsHint:
      'Pass --allowed-origins \'["chrome-extension://<EXTENSION_ID>"]\' if CORS blocks requests.',
  },
  {
    id: 'groq',
    displayName: 'Groq Cloud',
    isLocal: false,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    requiresKey: true,
    capabilities: { jsonMode: true, toolCalls: true, vision: false, maxContext: 32768 },
    limits: { rpm: 30, rpd: 1000, tpm: 8000, tpd: 200000 },
    docsUrl: 'https://console.groq.com/docs/openai',
  },
  {
    id: 'openrouter',
    displayName: 'OpenRouter',
    isLocal: false,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    requiresKey: true,
    capabilities: { jsonMode: true, toolCalls: true, vision: false, maxContext: 32768 },
    limits: { rpm: 20, rpd: 50 },
    docsUrl: 'https://openrouter.ai/docs/quickstart',
  },
  {
    id: 'cerebras',
    displayName: 'Cerebras Inference',
    isLocal: false,
    defaultBaseUrl: 'https://api.cerebras.ai/v1',
    defaultModel: 'llama-3.3-70b',
    requiresKey: true,
    capabilities: { jsonMode: true, toolCalls: true, vision: false, maxContext: 8192 },
    limits: { rpm: 30, tpm: 60000 },
    docsUrl: 'https://inference-docs.cerebras.ai/api-reference/chat-completions',
  },
  {
    id: 'gemini',
    displayName: 'Google Gemini (OpenAI-compatible)',
    isLocal: false,
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    requiresKey: true,
    capabilities: { jsonMode: true, toolCalls: true, vision: true, maxContext: 1000000 },
    limits: { rpm: 15, tpm: 250000 },
    docsUrl: 'https://ai.google.dev/gemini-api/docs/openai',
  },
  {
    id: 'nvidia_nim',
    displayName: 'NVIDIA NIM',
    isLocal: false,
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'meta/llama-3.3-70b-instruct',
    requiresKey: true,
    capabilities: { jsonMode: true, toolCalls: true, vision: false, maxContext: 32768 },
    limits: { rpm: 40 },
    docsUrl: 'https://docs.api.nvidia.com/nim/reference/llm-apis',
  },
  {
    id: 'custom',
    displayName: 'Custom OpenAI-Compatible Endpoint',
    isLocal: false,
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: true,
    capabilities: { jsonMode: true, toolCalls: true, vision: false, maxContext: 32768 },
    limits: {},
  },
];

export function getProviderPreset(id: ProviderPresetId): ProviderPreset {
  return (
    PROVIDER_PRESETS.find((preset) => preset.id === id) ??
    PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1]!
  );
}

function extractUrlHost(url: string): string {
  const match = /^https?:\/\/([^/?#]+)/i.exec(url.trim());
  if (!match?.[1]) return '';
  const authority = match[1];
  const atIdx = authority.lastIndexOf('@');
  const hostPort = atIdx >= 0 ? authority.slice(atIdx + 1) : authority;
  if (hostPort.startsWith('[')) {
    const closeIdx = hostPort.indexOf(']');
    return closeIdx > 0 ? hostPort.slice(1, closeIdx).toLowerCase() : '';
  }
  const colonIdx = hostPort.indexOf(':');
  return (colonIdx >= 0 ? hostPort.slice(0, colonIdx) : hostPort).toLowerCase();
}

/**
 * Derives trust zone and privacy level strictly from endpoint hostname (never provider brand).
 * LAN addresses stay untrusted (Strict) unless `provider.trustedLan` is explicitly enabled.
 */
export function resolveProviderTrustZone(provider: ProviderConfig): PolicyDecision {
  const host = extractUrlHost(provider.baseUrl);
  return evaluatePolicyGate({
    endpointUrl: provider.baseUrl,
    ...(provider.isPaidTier !== undefined ? { isPaidTier: provider.isPaidTier } : {}),
    ...(provider.trustedLan && host ? { trustedLanHosts: [host] } : {}),
  });
}

/** Strips `apiKey` cleanly before sending provider config across UI boundaries. */
export function toPublicProviderConfig(
  provider: ProviderConfig,
  hasStoredKey?: boolean,
): PublicProviderConfig {
  const policy = resolveProviderTrustZone(provider);
  const { apiKey, ...rest } = provider;
  return {
    ...rest,
    hasKey: hasStoredKey ?? Boolean(apiKey && apiKey.length > 0),
    trustZone: policy.trustZone,
    privacyLevel: policy.privacyLevel,
  };
}
