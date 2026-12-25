// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { nextCoreId } from '../../protocol';
import {
  type FetchLike,
  HOST_AI_PROVIDER_PRESETS,
  HostAiAdapterError,
  type HostAiProviderAdapter,
  type HostAiToolCall,
  type ProviderTurnRequest,
  type ProviderTurnResponse,
  classifyHostAiError,
} from '../types';

export interface OpenAiCompatibleConfig {
  providerId?: 'openai-compatible' | 'ollama';
  baseUrl: string;
  model: string;
  /** Session-only in-memory API key. Optional for local servers such as Ollama / LM Studio. */
  apiKey?: string;
  requiresApiKey?: boolean;
}

interface OpenAiToolCallPayload {
  id?: string;
  type?: string;
  function?: {
    name?: string;
    arguments?: string | Record<string, unknown>;
  };
}

interface OpenAiAssistantMessage {
  role: 'assistant';
  content: string | Array<{ type?: string; text?: string }> | null;
  reasoning_content?: string;
  reasoning?: string;
  tool_calls?: OpenAiToolCallPayload[];
}

interface OpenAiChatCompletionResponse {
  choices?: Array<{
    message?: OpenAiAssistantMessage;
  }>;
  error?: {
    message?: string;
    code?: string;
  };
}

function buildChatCompletionsUrl(baseUrl: string, fallbackBase: string): string {
  const cleaned = (baseUrl.trim() || fallbackBase).replace(/\/+$/, '');
  if (cleaned.endsWith('/chat/completions')) return cleaned;
  return `${cleaned}/chat/completions`;
}

function parseToolArgs(raw: string | Record<string, unknown> | undefined): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function extractTextContent(content: OpenAiAssistantMessage['content']): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .filter(Boolean)
      .join(' ');
  }
  return '';
}

function mapHttpError(
  status: number,
  bodyText: string,
  providerId: 'openai-compatible' | 'ollama'
): HostAiAdapterError {
  const detail = bodyText.trim().slice(0, 240) || `HTTP ${status}`;
  if (status === 401 || status === 403) {
    return new HostAiAdapterError('AUTH_ERROR', `HTTP ${status}: ${detail}`, providerId);
  }
  if (status === 429) {
    return new HostAiAdapterError('RATE_LIMIT', `HTTP ${status}: ${detail}`, providerId);
  }
  if (status === 404) {
    return new HostAiAdapterError('MODEL_NOT_FOUND', `HTTP ${status}: ${detail}`, providerId);
  }
  return new HostAiAdapterError('NETWORK_ERROR', `HTTP ${status}: ${detail}`, providerId);
}

/**
 * Fetch-based OpenAI-Compatible Chat Completions adapter (zero external SDK deps).
 * Works with OpenAI API, OpenRouter, Groq, vLLM, LM Studio, and local Ollama (`/v1`).
 */
export class OpenAICompatibleAdapter implements HostAiProviderAdapter {
  public readonly providerId: 'openai-compatible' | 'ollama';
  public readonly label: string;
  private readonly getConfig: () => OpenAiCompatibleConfig;
  private readonly fetchImpl: FetchLike;

  constructor(getConfig: () => OpenAiCompatibleConfig, fetchImpl?: FetchLike) {
    this.getConfig = getConfig;
    const initial = getConfig();
    this.providerId = initial.providerId ?? 'openai-compatible';
    this.label = HOST_AI_PROVIDER_PRESETS[this.providerId].label;
    this.fetchImpl = fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  public async generateTurn(request: ProviderTurnRequest): Promise<ProviderTurnResponse> {
    const config = this.getConfig();
    const providerId = config.providerId ?? this.providerId;
    const preset = HOST_AI_PROVIDER_PRESETS[providerId];
    const requiresApiKey = config.requiresApiKey ?? preset.requiresApiKey;
    const apiKey = (config.apiKey ?? '').trim();

    if (requiresApiKey && !apiKey) {
      throw new HostAiAdapterError(
        'API_KEY_MISSING',
        `${preset.label} API key is required for LIVE mode.`,
        providerId
      );
    }

    const model = config.model.trim() || preset.defaultModel;
    const url = buildChatCompletionsUrl(config.baseUrl, preset.defaultBaseUrl);

    const apiMessages: Array<Record<string, unknown>> = [
      { role: 'system', content: request.systemPrompt },
    ];

    for (const msg of request.messages) {
      if (msg.role === 'user') {
        apiMessages.push({ role: 'user', content: msg.text });
      } else if (msg.role === 'assistant') {
        if (msg.opaqueProviderMessage) {
          apiMessages.push(msg.opaqueProviderMessage as Record<string, unknown>);
        } else {
          apiMessages.push({
            role: 'assistant',
            content: msg.text || null,
            ...(msg.toolCalls.length > 0
              ? {
                  tool_calls: msg.toolCalls.map((tc) => ({
                    id: tc.id,
                    type: 'function',
                    function: {
                      name: tc.name,
                      arguments: JSON.stringify(tc.args),
                    },
                  })),
                }
              : {}),
          });
        }
      } else if (msg.role === 'tool_results') {
        for (const r of msg.results) {
          apiMessages.push({
            role: 'tool',
            tool_call_id: r.toolCallId,
            name: r.name,
            content: JSON.stringify(r.result),
          });
        }
      }
    }

    const headers: Record<string, string> = {
      'content-type': 'application/json',
    };
    if (apiKey) {
      headers.authorization = `Bearer ${apiKey}`;
    }

    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        headers,
        signal: request.signal,
        body: JSON.stringify({
          model,
          messages: apiMessages,
          tools: request.tools.map((tool) => ({
            type: 'function',
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.parameters,
            },
          })),
          tool_choice: 'auto',
        }),
      });
    } catch (err) {
      throw classifyHostAiError(err, providerId);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw mapHttpError(res.status, errText, providerId);
    }

    let payload: OpenAiChatCompletionResponse;
    try {
      payload = (await res.json()) as OpenAiChatCompletionResponse;
    } catch (err) {
      throw classifyHostAiError(err, providerId);
    }

    const message = payload.choices?.[0]?.message;
    if (!message) {
      throw new HostAiAdapterError(
        'EMPTY_RESPONSE',
        `${preset.label} returned no assistant message.`,
        providerId
      );
    }

    const text = extractTextContent(message.content).trim();
    const thoughtText = (message.reasoning_content ?? message.reasoning ?? '').trim();
    const toolCalls: HostAiToolCall[] = [];

    for (const tc of message.tool_calls ?? []) {
      const name = tc.function?.name;
      if (!name) continue;
      toolCalls.push({
        id: tc.id || nextCoreId('ocall'),
        name,
        args: parseToolArgs(tc.function?.arguments),
      });
    }

    if (!text && toolCalls.length === 0 && !thoughtText) {
      throw new HostAiAdapterError(
        'EMPTY_RESPONSE',
        `${preset.label} returned an empty assistant turn.`,
        providerId
      );
    }

    // Preserve raw assistant payload with exact tool_call IDs for subsequent turns
    const opaqueProviderMessage: Record<string, unknown> = {
      role: 'assistant',
      content: message.content ?? null,
      ...(message.tool_calls && message.tool_calls.length > 0
        ? {
            tool_calls: message.tool_calls.map((tc, idx) => ({
              id: toolCalls[idx]?.id ?? tc.id ?? nextCoreId('ocall'),
              type: 'function',
              function: {
                name: tc.function?.name ?? '',
                arguments:
                  typeof tc.function?.arguments === 'string'
                    ? tc.function.arguments
                    : JSON.stringify(tc.function?.arguments ?? {}),
              },
            })),
          }
        : {}),
    };

    return {
      text,
      thoughtText,
      toolCalls,
      opaqueProviderMessage,
      modelLabel: `${model} (${providerId})`,
    };
  }
}
