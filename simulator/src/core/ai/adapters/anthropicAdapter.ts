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

export interface AnthropicAdapterConfig {
  /** Session-only in-memory API key. Never persisted to localStorage or bundled via env. */
  apiKey: string;
  model: string;
  baseUrl?: string;
  maxTokens?: number;
}

interface AnthropicContentBlock {
  type: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  [key: string]: unknown;
}

interface AnthropicMessagesResponse {
  content?: AnthropicContentBlock[];
  error?: {
    type?: string;
    message?: string;
  };
}

function buildMessagesUrl(baseUrl?: string): string {
  const cleaned = (baseUrl?.trim() || HOST_AI_PROVIDER_PRESETS.anthropic.defaultBaseUrl).replace(
    /\/+$/,
    ''
  );
  if (cleaned.endsWith('/v1/messages')) return cleaned;
  if (cleaned.endsWith('/v1')) return `${cleaned}/messages`;
  return `${cleaned}/v1/messages`;
}

function mapHttpError(status: number, bodyText: string): HostAiAdapterError {
  const detail = bodyText.trim().slice(0, 240) || `HTTP ${status}`;
  if (status === 401 || status === 403) {
    return new HostAiAdapterError('AUTH_ERROR', `HTTP ${status}: ${detail}`, 'anthropic');
  }
  if (status === 429 || status === 529) {
    return new HostAiAdapterError('RATE_LIMIT', `HTTP ${status}: ${detail}`, 'anthropic');
  }
  if (status === 404) {
    return new HostAiAdapterError('MODEL_NOT_FOUND', `HTTP ${status}: ${detail}`, 'anthropic');
  }
  return new HostAiAdapterError('NETWORK_ERROR', `HTTP ${status}: ${detail}`, 'anthropic');
}

/**
 * Fetch-based Anthropic Messages API adapter (zero external SDK deps).
 * Includes `anthropic-dangerous-direct-browser-access: true` for browser-direct BYOK sessions
 * and preserves raw `content` blocks (including `thinking` and `tool_use`) across turns.
 */
export class AnthropicProviderAdapter implements HostAiProviderAdapter {
  public readonly providerId = 'anthropic' as const;
  public readonly label = HOST_AI_PROVIDER_PRESETS.anthropic.label;
  private readonly getConfig: () => AnthropicAdapterConfig;
  private readonly fetchImpl: FetchLike;

  constructor(getConfig: () => AnthropicAdapterConfig, fetchImpl?: FetchLike) {
    this.getConfig = getConfig;
    this.fetchImpl = fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  public async generateTurn(request: ProviderTurnRequest): Promise<ProviderTurnResponse> {
    const config = this.getConfig();
    const apiKey = config.apiKey.trim();
    if (!apiKey) {
      throw new HostAiAdapterError(
        'API_KEY_MISSING',
        'Anthropic API key is required for LIVE mode.',
        'anthropic'
      );
    }

    const model = config.model.trim() || HOST_AI_PROVIDER_PRESETS.anthropic.defaultModel;
    const url = buildMessagesUrl(config.baseUrl);
    const maxTokens = config.maxTokens ?? 2048;

    const apiMessages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [];
    for (const msg of request.messages) {
      if (msg.role === 'user') {
        apiMessages.push({ role: 'user', content: msg.text });
      } else if (msg.role === 'assistant') {
        if (msg.opaqueProviderMessage) {
          apiMessages.push({ role: 'assistant', content: msg.opaqueProviderMessage });
        } else {
          const blocks: AnthropicContentBlock[] = [];
          if (msg.text) blocks.push({ type: 'text', text: msg.text });
          for (const tc of msg.toolCalls) {
            blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args });
          }
          apiMessages.push({ role: 'assistant', content: blocks });
        }
      } else if (msg.role === 'tool_results') {
        apiMessages.push({
          role: 'user',
          content: msg.results.map((r) => ({
            type: 'tool_result',
            tool_use_id: r.toolCallId,
            content: JSON.stringify(r.result),
          })),
        });
      }
    }

    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        signal: request.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          system: request.systemPrompt,
          tools: request.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            input_schema: tool.parameters,
          })),
          messages: apiMessages,
        }),
      });
    } catch (err) {
      throw classifyHostAiError(err, 'anthropic');
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw mapHttpError(res.status, errText);
    }

    let payload: AnthropicMessagesResponse;
    try {
      payload = (await res.json()) as AnthropicMessagesResponse;
    } catch (err) {
      throw classifyHostAiError(err, 'anthropic');
    }

    const blocks = payload.content;
    if (!Array.isArray(blocks) || blocks.length === 0) {
      throw new HostAiAdapterError(
        'EMPTY_RESPONSE',
        'Anthropic returned no content blocks.',
        'anthropic'
      );
    }

    const thoughts: string[] = [];
    const texts: string[] = [];
    const toolCalls: HostAiToolCall[] = [];

    for (const block of blocks) {
      if (block.type === 'thinking' && typeof block.thinking === 'string') {
        thoughts.push(block.thinking);
      } else if (block.type === 'text' && typeof block.text === 'string') {
        texts.push(block.text);
      } else if (block.type === 'tool_use' && typeof block.name === 'string') {
        toolCalls.push({
          id: typeof block.id === 'string' && block.id ? block.id : nextCoreId('acall'),
          name: block.name,
          args:
            block.input && typeof block.input === 'object' && !Array.isArray(block.input)
              ? block.input
              : {},
        });
      }
    }

    return {
      text: texts.join(' ').trim(),
      thoughtText: thoughts.join('\n'),
      toolCalls,
      opaqueProviderMessage: blocks.map((b) => ({ ...b })),
      modelLabel: `${model} (anthropic)`,
    };
  }
}
