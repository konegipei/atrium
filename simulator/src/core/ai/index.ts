// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  AnthropicProviderAdapter,
  type AnthropicAdapterConfig,
} from './adapters/anthropicAdapter';
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_PRESETS,
  GeminiProviderAdapter,
  SYSTEM2_TOOL_DECLARATIONS,
  toGeminiFunctionDeclarations,
  type GeminiAdapterConfig,
  type GenAiClientLike,
  type GenAiGenerateContentResponseLike,
} from './adapters/geminiAdapter';
import {
  OpenAICompatibleAdapter,
  type OpenAiCompatibleConfig,
} from './adapters/openAiCompatibleAdapter';
import {
  ToolCallingOrchestrator,
  createHybridOrchestrator,
  type HybridOrchestratorParams,
} from './orchestrator';
import { ATRIUM_TOOLS, buildSystemPrompt, executeAtriumTool } from './tools';
import {
  HOST_AI_PROVIDER_PRESETS,
  HostAiAdapterError,
  classifyHostAiError,
  type AtriumJsonSchema,
  type AtriumToolDefinition,
  type FetchLike,
  type HostAiConversationTurn,
  type HostAiErrorCode,
  type HostAiProviderAdapter,
  type HostAiProviderId,
  type HostAiProviderPreset,
  type HostAiToolCall,
  type HostAiToolResult,
  type MultiProviderLiveConfig,
  type ProviderTurnRequest,
  type ProviderTurnResponse,
  type ToolOrchestratorRunOptions,
} from './types';

export {
  ATRIUM_TOOLS,
  AnthropicProviderAdapter,
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_PRESETS,
  GeminiProviderAdapter,
  HOST_AI_PROVIDER_PRESETS,
  HostAiAdapterError,
  OpenAICompatibleAdapter,
  SYSTEM2_TOOL_DECLARATIONS,
  ToolCallingOrchestrator,
  buildSystemPrompt,
  classifyHostAiError,
  createHybridOrchestrator,
  executeAtriumTool,
  toGeminiFunctionDeclarations,
};

export type {
  AnthropicAdapterConfig,
  AtriumJsonSchema,
  AtriumToolDefinition,
  FetchLike,
  GeminiAdapterConfig,
  GenAiClientLike,
  GenAiGenerateContentResponseLike,
  HostAiConversationTurn,
  HostAiErrorCode,
  HostAiProviderAdapter,
  HostAiProviderId,
  HostAiProviderPreset,
  HostAiToolCall,
  HostAiToolResult,
  HybridOrchestratorParams,
  MultiProviderLiveConfig,
  OpenAiCompatibleConfig,
  ProviderTurnRequest,
  ProviderTurnResponse,
  ToolOrchestratorRunOptions,
};

/**
 * Factory creating the appropriate `HostAiProviderAdapter` from live BYOK configuration.
 */
export function createHostAiProviderAdapter(
  getConfig: () => MultiProviderLiveConfig,
  deps?: {
    geminiClientFactory?: (apiKey: string) => GenAiClientLike;
    fetchImpl?: FetchLike;
  }
): HostAiProviderAdapter {
  const current = getConfig();
  switch (current.provider) {
    case 'gemini':
      return new GeminiProviderAdapter(
        () => {
          const cfg = getConfig();
          return {
            apiKey: cfg.apiKey,
            model: cfg.model || DEFAULT_GEMINI_MODEL,
            thinkingLevel: cfg.thinkingLevel,
          };
        },
        deps?.geminiClientFactory
      );

    case 'anthropic':
      return new AnthropicProviderAdapter(
        () => {
          const cfg = getConfig();
          return {
            apiKey: cfg.apiKey,
            model: cfg.model || HOST_AI_PROVIDER_PRESETS.anthropic.defaultModel,
            baseUrl: cfg.baseUrl || HOST_AI_PROVIDER_PRESETS.anthropic.defaultBaseUrl,
          };
        },
        deps?.fetchImpl
      );

    case 'ollama':
      return new OpenAICompatibleAdapter(
        () => {
          const cfg = getConfig();
          return {
            providerId: 'ollama',
            apiKey: cfg.apiKey,
            requiresApiKey: false,
            model: cfg.model || HOST_AI_PROVIDER_PRESETS.ollama.defaultModel,
            baseUrl: cfg.baseUrl || HOST_AI_PROVIDER_PRESETS.ollama.defaultBaseUrl,
          };
        },
        deps?.fetchImpl
      );

    case 'openai-compatible':
    default:
      return new OpenAICompatibleAdapter(
        () => {
          const cfg = getConfig();
          return {
            providerId: 'openai-compatible',
            apiKey: cfg.apiKey,
            requiresApiKey: true,
            model: cfg.model || HOST_AI_PROVIDER_PRESETS['openai-compatible'].defaultModel,
            baseUrl: cfg.baseUrl || HOST_AI_PROVIDER_PRESETS['openai-compatible'].defaultBaseUrl,
          };
        },
        deps?.fetchImpl
      );
  }
}

/**
 * Creates a dynamic multi-provider `ToolCallingOrchestrator` that resolves the active
 * provider adapter on every trigger.
 */
export function createMultiProviderOrchestrator(
  getConfig: () => MultiProviderLiveConfig,
  deps?: {
    geminiClientFactory?: (apiKey: string) => GenAiClientLike;
    fetchImpl?: FetchLike;
  }
): ToolCallingOrchestrator {
  return new ToolCallingOrchestrator(
    () => createHostAiProviderAdapter(getConfig, deps),
    () => {
      const cfg = getConfig();
      return {
        maxSteps: cfg.maxSteps ?? 6,
        signal: cfg.signal,
      };
    }
  );
}
