// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import type {
  HostAiProviderId,
  System2ToolCallLog,
  ThinkingLevel,
} from '../protocol';

export type { HostAiProviderId };

export type HostAiErrorCode =
  | 'API_KEY_MISSING'
  | 'AUTH_ERROR'
  | 'RATE_LIMIT'
  | 'MODEL_NOT_FOUND'
  | 'NETWORK_ERROR'
  | 'CORS_ERROR'
  | 'ABORTED'
  | 'EMPTY_RESPONSE'
  | 'UNKNOWN_ERROR';

export class HostAiAdapterError extends Error {
  public readonly code: HostAiErrorCode;
  public readonly providerId?: HostAiProviderId;

  constructor(code: HostAiErrorCode, message: string, providerId?: HostAiProviderId) {
    super(message);
    this.code = code;
    this.providerId = providerId;
    this.name = 'HostAiAdapterError';
  }
}

export interface AtriumJsonSchema {
  type: 'object' | 'string' | 'number' | 'boolean' | 'array';
  description?: string;
  properties?: Record<string, AtriumJsonSchema>;
  items?: AtriumJsonSchema;
  required?: string[];
  enum?: string[];
}

export interface AtriumToolDefinition {
  name: string;
  description: string;
  parameters: AtriumJsonSchema & { type: 'object' };
}

export interface HostAiToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface HostAiToolResult {
  toolCallId: string;
  name: string;
  result: unknown;
}

export type HostAiConversationTurn =
  | {
      role: 'user';
      text: string;
    }
  | {
      role: 'assistant';
      text: string;
      thoughtText: string;
      toolCalls: HostAiToolCall[];
      /** Provider-specific raw assistant message preserved verbatim across turns (e.g., Gemini thoughtSignature). */
      opaqueProviderMessage?: unknown;
    }
  | {
      role: 'tool_results';
      results: HostAiToolResult[];
    };

export interface ProviderTurnRequest {
  systemPrompt: string;
  messages: HostAiConversationTurn[];
  tools: readonly AtriumToolDefinition[];
  signal?: AbortSignal;
}

export interface ProviderTurnResponse {
  text: string;
  thoughtText: string;
  toolCalls: HostAiToolCall[];
  thoughtsTokenCount?: number;
  opaqueProviderMessage?: unknown;
  modelLabel?: string;
}

export interface HostAiProviderAdapter {
  readonly providerId: HostAiProviderId;
  readonly label: string;
  generateTurn(request: ProviderTurnRequest): Promise<ProviderTurnResponse>;
}

export interface ToolOrchestratorRunOptions {
  maxSteps?: number;
  signal?: AbortSignal;
  onProgress?: (update: {
    turn: number;
    thoughtText: string;
    toolCalls: System2ToolCallLog[];
  }) => void;
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface HostAiProviderPreset {
  id: HostAiProviderId;
  label: string;
  requiresApiKey: boolean;
  editableBaseUrl: boolean;
  supportsThinkingLevel: boolean;
  defaultBaseUrl: string;
  defaultModel: string;
  keyPlaceholder: string;
}

export const HOST_AI_PROVIDER_PRESETS: Record<HostAiProviderId, HostAiProviderPreset> = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    requiresApiKey: true,
    editableBaseUrl: false,
    supportsThinkingLevel: true,
    defaultBaseUrl: '',
    defaultModel: 'gemini-4-hydrogen',
    keyPlaceholder: 'AIza…',
  },
  'openai-compatible': {
    id: 'openai-compatible',
    label: 'OpenAI-Compatible',
    requiresApiKey: true,
    editableBaseUrl: true,
    supportsThinkingLevel: false,
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    keyPlaceholder: 'sk-…',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    requiresApiKey: true,
    editableBaseUrl: true,
    supportsThinkingLevel: false,
    defaultBaseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-20250514',
    keyPlaceholder: 'sk-ant-…',
  },
  ollama: {
    id: 'ollama',
    label: 'Local LLM (Ollama)',
    requiresApiKey: false,
    editableBaseUrl: true,
    supportsThinkingLevel: false,
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:7b',
    keyPlaceholder: 'Optional for local server',
  },
};

export interface MultiProviderLiveConfig {
  provider: HostAiProviderId;
  apiKey: string;
  model: string;
  baseUrl: string;
  thinkingLevel: ThinkingLevel;
  maxSteps?: number;
  signal?: AbortSignal;
}

export function classifyHostAiError(
  err: unknown,
  providerId?: HostAiProviderId
): HostAiAdapterError {
  if (err instanceof HostAiAdapterError) return err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    return new HostAiAdapterError('ABORTED', 'Host AI request was aborted.', providerId);
  }
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();

  if (lower.includes('abort')) {
    return new HostAiAdapterError('ABORTED', message, providerId);
  }
  if (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('api key') ||
    lower.includes('invalid x-api-key') ||
    lower.includes('unauthorized') ||
    lower.includes('authentication') ||
    lower.includes('permission')
  ) {
    return new HostAiAdapterError('AUTH_ERROR', message, providerId);
  }
  if (
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('rate_limit') ||
    lower.includes('resource_exhausted')
  ) {
    return new HostAiAdapterError('RATE_LIMIT', message, providerId);
  }
  if (lower.includes('404') || lower.includes('not found') || lower.includes('not_found')) {
    return new HostAiAdapterError('MODEL_NOT_FOUND', message, providerId);
  }
  if (lower.includes('cors')) {
    return new HostAiAdapterError('CORS_ERROR', message, providerId);
  }
  if (
    err instanceof TypeError ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('econnrefused') ||
    lower.includes('fetch') ||
    lower.includes('network')
  ) {
    const isOllama = providerId === 'ollama';
    const detail = isOllama
      ? `${message} (Ensure Ollama is running and CORS is enabled via OLLAMA_ORIGINS)`
      : message;
    return new HostAiAdapterError(isOllama ? 'CORS_ERROR' : 'NETWORK_ERROR', detail, providerId);
  }
  return new HostAiAdapterError('UNKNOWN_ERROR', message, providerId);
}
