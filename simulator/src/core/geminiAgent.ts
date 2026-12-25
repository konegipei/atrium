// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_PRESETS,
  GeminiProviderAdapter,
  HostAiAdapterError,
  SYSTEM2_TOOL_DECLARATIONS,
  ToolCallingOrchestrator,
  classifyHostAiError,
  createHybridOrchestrator,
  type GenAiClientLike,
  type GenAiGenerateContentResponseLike,
  type HostAiErrorCode,
} from './ai';
import type { OrchestratorRuntime, System2Orchestrator } from './localPlanner';
import type {
  System2ToolCallLog,
  System2Trace,
  System2TriggerContext,
  ThinkingLevel,
} from './protocol';

export {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_PRESETS,
  SYSTEM2_TOOL_DECLARATIONS,
  createHybridOrchestrator,
};

export type { GenAiClientLike, GenAiGenerateContentResponseLike };

export interface GeminiAgentConfig {
  /** Session-only in-memory API key. Never persisted to localStorage or bundled via env. */
  apiKey: string;
  model: string;
  thinkingLevel: ThinkingLevel;
  maxSteps?: number;
  signal?: AbortSignal;
  onProgress?: (update: {
    turn: number;
    thoughtText: string;
    toolCalls: System2ToolCallLog[];
  }) => void;
}

export type GeminiAgentErrorCode = HostAiErrorCode;

export class GeminiAgentError extends HostAiAdapterError {
  constructor(code: GeminiAgentErrorCode, message: string) {
    super(code, message, 'gemini');
    this.name = 'GeminiAgentError';
  }
}

export function classifyGeminiError(err: unknown): GeminiAgentError {
  if (err instanceof GeminiAgentError) return err;
  const classified = classifyHostAiError(err, 'gemini');
  return new GeminiAgentError(classified.code, classified.message);
}

/**
 * Backward-compatible LIVE System 2 Orchestrator wrapping `GeminiProviderAdapter`
 * + `ToolCallingOrchestrator`. Preserves `thoughtSignature` and BYOK memory-only keys.
 */
export class GeminiToolAgent implements System2Orchestrator {
  private readonly runner: ToolCallingOrchestrator;

  constructor(
    getConfig: () => GeminiAgentConfig,
    clientFactory?: (apiKey: string) => GenAiClientLike
  ) {
    const adapter = new GeminiProviderAdapter(() => {
      const cfg = getConfig();
      return {
        apiKey: cfg.apiKey,
        model: cfg.model,
        thinkingLevel: cfg.thinkingLevel,
      };
    }, clientFactory);

    this.runner = new ToolCallingOrchestrator(adapter, () => {
      const cfg = getConfig();
      return {
        maxSteps: cfg.maxSteps,
        signal: cfg.signal,
        onProgress: cfg.onProgress,
      };
    });
  }

  public async handleTrigger(
    runtime: OrchestratorRuntime,
    ctx: System2TriggerContext
  ): Promise<System2Trace> {
    try {
      return await this.runner.handleTrigger(runtime, ctx);
    } catch (err) {
      throw classifyGeminiError(err);
    }
  }
}
