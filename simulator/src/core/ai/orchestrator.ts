// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import type { OrchestratorRuntime, System2Orchestrator } from '../localPlanner';
import {
  type OutputLocale,
  type System2ToolCallLog,
  type System2Trace,
  type System2TriggerContext,
  type System2TurnLog,
  nextCoreId,
} from '../protocol';
import { ATRIUM_TOOLS, buildSystemPrompt, executeAtriumTool } from './tools';
import {
  HostAiAdapterError,
  type HostAiConversationTurn,
  type HostAiProviderAdapter,
  type HostAiToolResult,
  type ToolOrchestratorRunOptions,
  classifyHostAiError,
} from './types';

/**
 * Provider-agnostic System 2 tool-calling orchestration loop.
 * Works identically across Gemini, OpenAI-compatible (OpenAI/OpenRouter/vLLM/LM Studio/Ollama),
 * and Anthropic Messages API adapters while preserving opaque provider turn payloads.
 */
export class ToolCallingOrchestrator implements System2Orchestrator {
  private readonly getAdapter: () => HostAiProviderAdapter;
  private readonly getOptions?: () => ToolOrchestratorRunOptions;

  constructor(
    adapterOrFactory: HostAiProviderAdapter | (() => HostAiProviderAdapter),
    getOptions?: () => ToolOrchestratorRunOptions
  ) {
    this.getAdapter =
      typeof adapterOrFactory === 'function' ? adapterOrFactory : () => adapterOrFactory;
    this.getOptions = getOptions;
  }

  public async handleTrigger(
    runtime: OrchestratorRuntime,
    ctx: System2TriggerContext
  ): Promise<System2Trace> {
    const adapter = this.getAdapter();
    const options = this.getOptions?.() ?? {};
    const maxSteps = Math.max(1, Math.min(8, options.maxSteps ?? 6));
    const startMs = performance.now();

    const locale: OutputLocale = ctx.locale ?? runtime.locale ?? 'en';
    const systemPrompt = buildSystemPrompt(locale);

    const messages: HostAiConversationTurn[] = [
      {
        role: 'user',
        text: JSON.stringify({
          ui_locale: locale,
          sim_time: ctx.simTime,
          trigger_type: ctx.triggerType,
          description: ctx.description,
          owner_utterance: ctx.ownerUtterance ?? null,
          source_event: ctx.sourceEvent
            ? {
                packet_type: ctx.sourceEvent.packet_type,
                sender: ctx.sourceEvent.sender,
                summary: ctx.sourceEvent.summary,
                payload: ctx.sourceEvent.payload,
              }
            : null,
          power_budget: runtime.bus.getPowerBudget(),
          total_power_w: runtime.bus.getTotalPowerW(),
        }),
      },
    ];

    const turns: System2TurnLog[] = [];
    const allToolCalls: System2ToolCallLog[] = [];
    const thoughtChunks: string[] = [];
    let totalThoughtsTokens = 0;
    let ownerReply: string | null = null;
    let finalSummary = '';
    let lastModelLabel: string | undefined;

    for (let turn = 1; turn <= maxSteps; turn++) {
      if (options.signal?.aborted) {
        throw new HostAiAdapterError(
          'ABORTED',
          'Host AI orchestration aborted by user.',
          adapter.providerId
        );
      }

      const turnStartMs = performance.now();
      const response = await adapter.generateTurn({
        systemPrompt,
        messages,
        tools: ATRIUM_TOOLS,
        signal: options.signal,
      });

      if (response.modelLabel) {
        lastModelLabel = response.modelLabel;
      }
      if (response.thoughtText) {
        thoughtChunks.push(response.thoughtText);
      }
      if (response.thoughtsTokenCount !== undefined) {
        totalThoughtsTokens += response.thoughtsTokenCount;
      }

      messages.push({
        role: 'assistant',
        text: response.text,
        thoughtText: response.thoughtText,
        toolCalls: response.toolCalls,
        opaqueProviderMessage: response.opaqueProviderMessage,
      });

      const turnToolLogs: System2ToolCallLog[] = [];
      const toolResults: HostAiToolResult[] = [];

      for (const call of response.toolCalls) {
        const toolStart = performance.now();
        const result = executeAtriumTool(call.name, call.args, runtime, (reply) => {
          ownerReply = reply;
        });
        const toolLatency = Math.max(1, Math.round(performance.now() - toolStart));

        const logEntry: System2ToolCallLog = {
          turn,
          toolName: call.name,
          args: call.args,
          result,
          latencyMs: toolLatency,
        };
        turnToolLogs.push(logEntry);
        allToolCalls.push(logEntry);
        toolResults.push({
          toolCallId: call.id,
          name: call.name,
          result,
        });
      }

      const turnLatencyMs = Math.max(1, Math.round(performance.now() - turnStartMs));
      turns.push({
        turn,
        thoughtText: response.thoughtText,
        toolCalls: turnToolLogs,
        latencyMs: turnLatencyMs,
        thoughtsTokenCount: response.thoughtsTokenCount,
      });

      options.onProgress?.({
        turn,
        thoughtText: thoughtChunks.join('\n\n'),
        toolCalls: [...allToolCalls],
      });

      if (response.toolCalls.length === 0) {
        finalSummary = response.text.trim();
        break;
      }

      messages.push({
        role: 'tool_results',
        results: toolResults,
      });
    }

    const totalLatencyMs = Math.max(1, Math.round(performance.now() - startMs));
    return {
      id: nextCoreId('trace'),
      trigger: ctx.description,
      simTimeSec: ctx.simTimeSec,
      simTime: ctx.simTime,
      engine: adapter.providerId,
      providerId: adapter.providerId,
      modelLabel: lastModelLabel ?? adapter.label,
      summary:
        finalSummary ||
        `Completed ${turns.length} turn(s) with ${allToolCalls.length} tool call(s).`,
      thoughtText: thoughtChunks.join('\n\n'),
      toolCalls: allToolCalls,
      turns,
      latencyMs: totalLatencyMs,
      thoughtsTokenCount: totalThoughtsTokens > 0 ? totalThoughtsTokens : undefined,
      ownerReply,
    };
  }
}

export interface HybridOrchestratorParams {
  localPlanner: System2Orchestrator;
  /** Generic live orchestrator (any Host AI provider). */
  liveOrchestrator?: System2Orchestrator;
  /** Backward-compatible alias for `liveOrchestrator`. */
  geminiAgent?: System2Orchestrator;
  isLiveEnabled: () => boolean;
  onFallback?: (err: HostAiAdapterError) => void;
}

/**
 * Multi-provider Hybrid Orchestrator:
 * - Routes triggers to the configured LIVE Host AI provider when enabled.
 * - Automatically falls back to `LocalConstraintPlanner` on recoverable errors
 *   (invalid key, rate limit, CORS/network outage, missing model) without crashing.
 */
export function createHybridOrchestrator(params: HybridOrchestratorParams): System2Orchestrator {
  const live = params.liveOrchestrator ?? params.geminiAgent;

  return {
    async handleTrigger(
      runtime: OrchestratorRuntime,
      ctx: System2TriggerContext
    ): Promise<System2Trace> {
      if (!live || !params.isLiveEnabled()) {
        return params.localPlanner.handleTrigger(runtime, ctx);
      }

      // Prevent unintentional BYOK API spam on rapid inventory edits / expiry stepping.
      // Explicit meal-plan requests (`MEAL_PLAN_REQUESTED`) and owner utterances still use LIVE.
      if (
        ctx.triggerType === 'bus_event' &&
        ctx.sourceEvent?.payload?.event === 'INVENTORY_CHANGED'
      ) {
        return params.localPlanner.handleTrigger(runtime, ctx);
      }

      try {
        return await live.handleTrigger(runtime, ctx);
      } catch (err) {
        const classified = classifyHostAiError(err);
        if (classified.code === 'ABORTED') {
          throw classified;
        }
        params.onFallback?.(classified);
        const fallbackTrace = await params.localPlanner.handleTrigger(runtime, ctx);
        return {
          ...fallbackTrace,
          fallbackFromLive: true,
          fallbackFromGemini: true,
          errorCode: classified.code,
          errorMessage: classified.message,
        };
      }
    },
  };
}
