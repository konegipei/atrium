// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  Content,
  FunctionDeclaration,
  GoogleGenAI,
  Part,
  ThinkingLevel as GenAiThinkingLevel,
  Type,
} from '@google/genai';
import {
  OrchestratorRuntime,
  System2Orchestrator,
  sanitizeSilentButlerReply,
} from './localPlanner';
import {
  ApplianceId,
  InventoryItem,
  MealPlanItem,
  OutputLocale,
  RoomId,
  System2ToolCallLog,
  System2Trace,
  System2TriggerContext,
  System2TurnLog,
  ThinkingLevel,
  nextCoreId,
  normalizeSensingSource,
} from './protocol';
import { getStandPosForAppliance } from './floorplan';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen' as const;
export const GEMINI_MODEL_PRESETS: readonly string[] = [DEFAULT_GEMINI_MODEL];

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

export interface GenAiGenerateContentResponseLike {
  candidates?: Array<{
    content?: Content;
  }>;
  usageMetadata?: {
    thoughtsTokenCount?: number;
  };
}

export interface GenAiClientLike {
  models: {
    generateContent: (params: {
      model: string;
      contents: Content[];
      config?: {
        systemInstruction?: string;
        tools?: Array<{ functionDeclarations: FunctionDeclaration[] }>;
        thinkingConfig?: {
          includeThoughts?: boolean;
          thinkingLevel?: GenAiThinkingLevel;
        };
      };
    }) => Promise<GenAiGenerateContentResponseLike>;
  };
}

export type GeminiAgentErrorCode =
  | 'API_KEY_MISSING'
  | 'AUTH_ERROR'
  | 'RATE_LIMIT'
  | 'MODEL_NOT_FOUND'
  | 'NETWORK_ERROR'
  | 'ABORTED'
  | 'EMPTY_RESPONSE'
  | 'UNKNOWN_ERROR';

export class GeminiAgentError extends Error {
  public readonly code: GeminiAgentErrorCode;
  constructor(code: GeminiAgentErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'GeminiAgentError';
  }
}

export const SYSTEM2_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'inspect_home_state',
    description:
      'Returns the live snapshot of all System 1 appliances, dynamic power budget, robot body state (position, handsState, batterySocPct, queue), and household MCP context.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'get_appliance_manifest',
    description:
      'Returns the full SDK_MANIFEST JSON for a specific appliance including operating modes, phase power profiles, physical IO prep requirements, curtailment priority, and physical locks.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appliance_id: {
          type: Type.STRING,
          description: 'Appliance ID (all 11 built-ins or registered custom plugins), e.g. butler-dock-01, tv-01, ac-01, robo-vac-01, fridge-01, oven-01, washer-01, water-heater-01, kettle-01, lighting-all, rice-cooker-01.',
        },
      },
      required: ['appliance_id'],
    },
  },
  {
    name: 'send_m2m_command',
    description:
      'Dispatches a single-gate ORCHESTRATION_COMMAND onto the System 1 M2M bus. Returns raw ACK, NACK (PHYSICAL_LOCK / PREP_REQUIRED / INVALID_MODE), or FAST_GATE_REFLEX (HOLD_FOR_BUDGET).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appliance_id: {
          type: Type.STRING,
          description: 'Target appliance ID.',
        },
        mode_id: {
          type: Type.STRING,
          description: 'Target operating mode_id declared in the appliance manifest.',
        },
        duration_min: {
          type: Type.NUMBER,
          description: 'Optional override duration in minutes (used for temporary power yield).',
        },
        revert_to_previous_mode: {
          type: Type.BOOLEAN,
          description: 'If true with duration_min, requests restoring previous mode when duration elapses.',
        },
        reason: {
          type: Type.STRING,
          description: 'Brief engineering rationale for this command.',
        },
      },
      required: ['appliance_id', 'mode_id'],
    },
  },
  {
    name: 'dispatch_robot_task',
    description:
      'Queues a physical manipulation or navigation task for the universal butler robot (uses exclusive dual hands and battery).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        type: {
          type: Type.STRING,
          description: 'One of: prep_appliance, post_appliance, clear_obstacle, charge_at_dock, household_chore.',
        },
        target_room: {
          type: Type.STRING,
          description: 'One of: living, kitchen, laundry, hallway.',
        },
        target_appliance_id: {
          type: Type.STRING,
          description: 'Optional appliance ID when preparing, post-processing, or charging at dock.',
        },
        duration_min: {
          type: Type.NUMBER,
          description: 'Task manipulation duration in simulation minutes.',
        },
        priority: {
          type: Type.STRING,
          description: 'normal or high.',
        },
        description: {
          type: Type.STRING,
          description: 'Concise description of the physical task.',
        },
      },
      required: ['type', 'target_room', 'duration_min', 'description'],
    },
  },
  {
    name: 'set_event_watch',
    description:
      'Registers an autonomous event trigger so the bus or System 2 executes follow-up actions when an event fires (e.g. ROBOT_PREP_COMPLETED, COOKING_COMPLETED, HEATING_COMPLETED).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        watch_appliance_id: {
          type: Type.STRING,
          description: 'Appliance ID or "butler-robot".',
        },
        condition_event: {
          type: Type.STRING,
          description: 'Event name such as ROBOT_PREP_COMPLETED, COOKING_COMPLETED, HEATING_COMPLETED.',
        },
        goal_description: {
          type: Type.STRING,
          description: 'Why this watch is registered.',
        },
        follow_up_appliance_id: {
          type: Type.STRING,
          description: 'Optional appliance ID to command automatically when event fires.',
        },
        follow_up_mode_id: {
          type: Type.STRING,
          description: 'Optional mode_id to dispatch when event fires.',
        },
        follow_up_robot_description: {
          type: Type.STRING,
          description: 'Optional robot task description to enqueue when event fires.',
        },
        follow_up_robot_room: {
          type: Type.STRING,
          description: 'Optional room for follow-up robot task.',
        },
        follow_up_robot_duration_min: {
          type: Type.NUMBER,
          description: 'Optional duration in minutes for follow-up robot task.',
        },
      },
      required: ['watch_appliance_id', 'condition_event', 'goal_description'],
    },
  },
  {
    name: 'manage_inventory',
    description:
      'Adds, updates, or removes modality-agnostic real-time refrigerator inventory items (sensing_source: vision_camera, weight_sensor, rfid, purchase_history, multimodal).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'One of: add, update, remove.',
        },
        item_id: {
          type: Type.STRING,
          description: 'Required for update or remove.',
        },
        name: {
          type: Type.STRING,
          description: 'Item name.',
        },
        amount: {
          type: Type.STRING,
          description: 'Quantity or weight.',
        },
        expiry_days: {
          type: Type.NUMBER,
          description: 'Estimated days remaining before expiration.',
        },
        zone: {
          type: Type.STRING,
          description: 'One of: switch_room, veg_room, main_room, freezer.',
        },
        sensing_source: {
          type: Type.STRING,
          description: 'One of: vision_camera, weight_sensor, rfid, purchase_history, multimodal.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'update_household_context',
    description:
      'Updates MCP household context (expected return time, saving priority flag, guest flag, presence status, bath preferred time, meal plan, or schedule note).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        expected_return_time: {
          type: Type.STRING,
          description: 'HH:MM formatted return time.',
        },
        saving_priority: {
          type: Type.BOOLEAN,
          description: 'Whether energy/cost saving is prioritized.',
        },
        has_guests: {
          type: Type.BOOLEAN,
          description: 'Whether guests are expected.',
        },
        presence_status: {
          type: Type.STRING,
          description: 'One of: out, home_relaxed, online_meeting, guests_coming.',
        },
        bath_preferred_time: {
          type: Type.STRING,
          description: 'HH:MM preferred bath time.',
        },
        meal_plan: {
          type: Type.ARRAY,
          description: 'Optional replacement weekly meal plan entries.',
          items: {
            type: Type.OBJECT,
            properties: {
              day: { type: Type.STRING },
              menu: { type: Type.STRING },
              ingredients: { type: Type.ARRAY, items: { type: Type.STRING } },
              status: { type: Type.STRING },
            },
            required: ['day', 'menu'],
          },
        },
        note: {
          type: Type.STRING,
          description: 'Brief context note.',
        },
      },
    },
  },
  {
    name: 'emit_owner_answer',
    description:
      'Silent Butler reply channel. Call ONLY when the human explicitly asked an informational question. Never ask confirmation questions or seek permission.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        answer_text: {
          type: Type.STRING,
          description: 'Concise factual answer with zero confirmation questions.',
        },
      },
      required: ['answer_text'],
    },
  },
];

function buildSystemPrompt(locale: OutputLocale): string {
  const languageDirective =
    locale === 'ja'
      ? 'Output Language Rule: Write ALL internal thinking/thoughts, reasoning traces, final summary, AND all meal_plan fields (day, menu, ingredients) strictly in natural, concise Japanese. Keep protocol tokens (FAST_GATE_REFLEX, HOLD_FOR_BUDGET, BUDGET_DROP_CURTAILMENT, NACK: PHYSICAL_LOCK, NACK: PREP_REQUIRED, OBSTACLE_FOUND, OBSTACLE_CLEARED, MEAL_PLAN_REQUESTED, SDK_MANIFEST, JSON keys, appliance IDs, mode_ids) in English.'
      : 'Output Language Rule: Write ALL internal thinking/thoughts, reasoning traces, final summary, AND all meal_plan fields (day, menu, ingredients) strictly in concise, natural English.';

  return `You are the Atrium System 2 Host AI (Butler Robot), the ONLY LLM in the home.
${languageDirective}

Core invariants you MUST obey:
1. Silent Butler Principle: Never ask the human for confirmation, approval, or permission. Resolve directives and chaos autonomously via tools. Call emit_owner_answer ONLY when the human explicitly asked an informational question.
2. Embodied Robot Tradeoffs: You have one physical body with exclusive dual hands and a finite battery charged at butler-dock-01. Appliances requiring physical prep (rice-cooker-01, oven-01, washer-01, kettle-01) will reject commands with NACK: PREP_REQUIRED until you dispatch a prep_appliance task and wait for ROBOT_PREP_COMPLETED.
3. Strict Two-Tier Architecture: System 1 appliances (11 built-ins + any registered custom plugins) are LLM-free deterministic state machines. Respect NACK: PHYSICAL_LOCK (never spam retries; pivot to post-completion robot tasks via set_event_watch). Resolve FAST_GATE_REFLEX (HOLD_FOR_BUDGET) by shedding lower-priority modifiable loads (e.g., butler-dock-01, tv-01, thermal-buffered ac-01, fridge-01) or choosing lower-power modes within available_power_budget_w.
4. Automated Real-Time Inventory & Meal Planning: Household inventory is modality-agnostic (vision_camera, weight_sensor, rfid, purchase_history, multimodal). Use manage_inventory and fridge-01 partial_freeze when appropriate. On MEAL_PLAN_REQUESTED or owner meal-planning requests, call inspect_home_state to review current inventory, expiry_days, budget.savingPriority, and schedule.hasGuests; generate a realistic, balanced 3-day meal plan prioritizing soon-to-expire ingredients (expiry_days <= 2) via update_household_context (meal_plan); and switch fridge-01 to partial_freeze when expiring switch_room proteins will not be consumed today.
5. Vacuum Stigmergy: On OBSTACLE_FOUND from robo-vac-01, dispatch a clear_obstacle robot task at the reported room/coords so the vacuum automatically resumes the uncleaned room upon OBSTACLE_CLEARED.
6. Always inspect state first when unsure, issue real tool commands, inspect raw System 1 responses, recover from rejections in subsequent turns, and finish concisely when goals are satisfied.`;
}

function mapThinkingLevel(level: ThinkingLevel): GenAiThinkingLevel {
  switch (level) {
    case 'minimal':
      return GenAiThinkingLevel.MINIMAL;
    case 'low':
      return GenAiThinkingLevel.LOW;
    case 'medium':
      return GenAiThinkingLevel.MEDIUM;
    case 'high':
      return GenAiThinkingLevel.HIGH;
    case 'xhigh':
      return GenAiThinkingLevel.XHIGH;
  }
}

export function classifyGeminiError(err: unknown): GeminiAgentError {
  if (err instanceof GeminiAgentError) return err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    return new GeminiAgentError('ABORTED', 'Gemini request was aborted.');
  }
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();
  if (lower.includes('401') || lower.includes('403') || lower.includes('api key') || lower.includes('permission')) {
    return new GeminiAgentError('AUTH_ERROR', message);
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return new GeminiAgentError('RATE_LIMIT', message);
  }
  if (lower.includes('404') || lower.includes('not found')) {
    return new GeminiAgentError('MODEL_NOT_FOUND', message);
  }
  if (lower.includes('abort')) {
    return new GeminiAgentError('ABORTED', message);
  }
  if (lower.includes('fetch') || lower.includes('network') || lower.includes('cors')) {
    return new GeminiAgentError('NETWORK_ERROR', message);
  }
  return new GeminiAgentError('UNKNOWN_ERROR', message);
}

/**
 * LIVE System 2 Orchestrator powered by the official `@google/genai` SDK.
 * - Uses native Function Calling (`tools`) against the live System 1 M2M bus.
 * - Strictly preserves raw `Content` parts including `thoughtSignature` across turns.
 * - Enforces BYOK memory-only API keys (never reads/writes localStorage).
 */
export class GeminiToolAgent implements System2Orchestrator {
  private readonly getConfig: () => GeminiAgentConfig;
  private readonly clientFactory: (apiKey: string) => GenAiClientLike;

  constructor(
    getConfig: () => GeminiAgentConfig,
    clientFactory?: (apiKey: string) => GenAiClientLike
  ) {
    this.getConfig = getConfig;
    this.clientFactory =
      clientFactory ??
      ((apiKey: string) => new GoogleGenAI({ apiKey }) as unknown as GenAiClientLike);
  }

  public async handleTrigger(
    runtime: OrchestratorRuntime,
    ctx: System2TriggerContext
  ): Promise<System2Trace> {
    const config = this.getConfig();
    const apiKey = config.apiKey.trim();
    if (!apiKey) {
      throw new GeminiAgentError('API_KEY_MISSING', 'Gemini API key is required for LIVE mode.');
    }

    const client = this.clientFactory(apiKey);
    const maxSteps = Math.max(1, Math.min(8, config.maxSteps ?? 6));
    const startMs = performance.now();

    const locale: OutputLocale = ctx.locale ?? runtime.locale ?? 'en';
    const systemPrompt = buildSystemPrompt(locale);

    const contents: Content[] = [
      {
        role: 'user',
        parts: [
          {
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
        ],
      },
    ];

    const turns: System2TurnLog[] = [];
    const allToolCalls: System2ToolCallLog[] = [];
    const thoughtChunks: string[] = [];
    let totalThoughtsTokens = 0;
    let ownerReply: string | null = null;
    let finalSummary = '';

    for (let turn = 1; turn <= maxSteps; turn++) {
      if (config.signal?.aborted) {
        throw new GeminiAgentError('ABORTED', 'Gemini orchestration aborted by user.');
      }

      const turnStartMs = performance.now();
      let response: GenAiGenerateContentResponseLike;
      try {
        response = await client.models.generateContent({
          model: config.model || DEFAULT_GEMINI_MODEL,
          contents,
          config: {
            systemInstruction: systemPrompt,
            tools: [{ functionDeclarations: SYSTEM2_TOOL_DECLARATIONS }],
            thinkingConfig: {
              includeThoughts: true,
              thinkingLevel: mapThinkingLevel(config.thinkingLevel),
            },
          },
        });
      } catch (err) {
        throw classifyGeminiError(err);
      }

      const modelContent = response.candidates?.[0]?.content;
      if (!modelContent || !modelContent.parts || modelContent.parts.length === 0) {
        throw new GeminiAgentError('EMPTY_RESPONSE', 'Gemini returned no content parts.');
      }

      const turnThoughts: string[] = [];
      const functionCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
      const textOutputs: string[] = [];

      for (const part of modelContent.parts) {
        if (part.thought && part.text) {
          turnThoughts.push(part.text);
        } else if (part.functionCall && part.functionCall.name) {
          functionCalls.push({
            name: part.functionCall.name,
            args: (part.functionCall.args as Record<string, unknown>) ?? {},
          });
        } else if (part.text) {
          textOutputs.push(part.text);
        }
      }

      if (turnThoughts.length > 0) {
        thoughtChunks.push(turnThoughts.join('\n'));
      }
      if (response.usageMetadata?.thoughtsTokenCount !== undefined) {
        totalThoughtsTokens += response.usageMetadata.thoughtsTokenCount;
      }

      // CRITICAL: Push the exact raw model Content (preserving thoughtSignature on every part!)
      contents.push({
        role: modelContent.role ?? 'model',
        parts: modelContent.parts.map((p) => ({ ...p })),
      });

      const turnToolLogs: System2ToolCallLog[] = [];
      const responseParts: Part[] = [];

      for (const call of functionCalls) {
        const toolStart = performance.now();
        const result = this.executeTool(call.name, call.args, runtime, (reply) => {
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

        responseParts.push({
          functionResponse: {
            name: call.name,
            response: { result },
          },
        });
      }

      const turnLatencyMs = Math.max(1, Math.round(performance.now() - turnStartMs));
      turns.push({
        turn,
        thoughtText: turnThoughts.join('\n'),
        toolCalls: turnToolLogs,
        latencyMs: turnLatencyMs,
        thoughtsTokenCount: response.usageMetadata?.thoughtsTokenCount,
      });

      config.onProgress?.({
        turn,
        thoughtText: thoughtChunks.join('\n\n'),
        toolCalls: [...allToolCalls],
      });

      if (functionCalls.length === 0) {
        finalSummary = textOutputs.join(' ').trim();
        break;
      }

      contents.push({
        role: 'user',
        parts: responseParts,
      });
    }

    const totalLatencyMs = Math.max(1, Math.round(performance.now() - startMs));
    return {
      id: nextCoreId('trace'),
      trigger: ctx.description,
      simTimeSec: ctx.simTimeSec,
      simTime: ctx.simTime,
      engine: 'gemini',
      modelLabel: `${config.model} (${config.thinkingLevel})`,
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

  private executeTool(
    name: string,
    args: Record<string, unknown>,
    runtime: OrchestratorRuntime,
    onOwnerAnswer: (text: string) => void
  ): unknown {
    switch (name) {
      case 'inspect_home_state':
        return {
          sim_time: runtime.simTime,
          power_budget: runtime.bus.getPowerBudget(),
          total_power_w: runtime.bus.getTotalPowerW(),
          appliances: runtime.bus.getSnapshots(),
          robot: runtime.robot.getAvailabilitySummary(),
          mcp: runtime.getMcp(),
        };

      case 'get_appliance_manifest': {
        const id = String(args.appliance_id ?? '') as ApplianceId;
        const node = runtime.bus.getNode(id);
        if (!node) return { error: `Unknown appliance: ${id}` };
        return node.buildManifestJson();
      }

      case 'send_m2m_command': {
        const targetId = String(args.appliance_id ?? '') as ApplianceId;
        const modeId = String(args.mode_id ?? '');
        if (!runtime.bus.getNode(targetId)) {
          return { status: 'NACK', reason: 'UNKNOWN_APPLIANCE', targetId };
        }
        const res = runtime.bus.dispatchCommand({
          targetId,
          modeId,
          simTimeSec: runtime.simTimeSec,
          sender: 'agent://host/butler-robot',
          reason: typeof args.reason === 'string' ? args.reason : 'Gemini System 2 command',
          options: {
            durationMin: typeof args.duration_min === 'number' ? args.duration_min : undefined,
            revertToPreviousMode:
              typeof args.revert_to_previous_mode === 'boolean'
                ? args.revert_to_previous_mode
                : undefined,
          },
        });
        return {
          status: res.status,
          rejection_code: res.rejectionCode ?? null,
          lock_code: res.lockCode ?? null,
          excess_w: res.excessW ?? 0,
          required_actions: res.requiredActions ?? [],
          total_power_w: runtime.bus.getTotalPowerW(),
          available_power_budget_w: runtime.bus.getPowerBudget().availablePowerBudgetW,
          snapshot: res.snapshot,
        };
      }

      case 'dispatch_robot_task': {
        const targetApp = typeof args.target_appliance_id === 'string'
          ? (args.target_appliance_id as ApplianceId)
          : undefined;
        const room = (typeof args.target_room === 'string' ? args.target_room : 'kitchen') as RoomId;
        const taskType = String(args.type ?? 'household_chore') as
          | 'prep_appliance'
          | 'post_appliance'
          | 'clear_obstacle'
          | 'charge_at_dock'
          | 'household_chore';
        const task = runtime.robot.enqueueTask({
          type: taskType,
          targetRoom: room,
          targetPos: targetApp ? getStandPosForAppliance(targetApp) : undefined,
          targetApplianceId: targetApp,
          durationMin: typeof args.duration_min === 'number' ? args.duration_min : 1.5,
          priority: args.priority === 'high' ? 'high' : 'normal',
          description: typeof args.description === 'string' ? args.description : 'Robot task',
        });
        return {
          queued_task: task,
          robot_availability: runtime.robot.getAvailabilitySummary(),
        };
      }

      case 'set_event_watch': {
        const watchApp = String(args.watch_appliance_id ?? 'butler-robot') as ApplianceId | 'butler-robot';
        const conditionEvent = String(args.condition_event ?? '');
        const followUpApp = typeof args.follow_up_appliance_id === 'string'
          ? (args.follow_up_appliance_id as ApplianceId)
          : undefined;
        const followUpMode = typeof args.follow_up_mode_id === 'string' ? args.follow_up_mode_id : undefined;
        const followUpRobotDesc = typeof args.follow_up_robot_description === 'string'
          ? args.follow_up_robot_description
          : undefined;

        const rule = runtime.addEventWatch({
          watchApplianceId: watchApp,
          conditionEvent,
          goalDescription: String(args.goal_description ?? ''),
          followUpCommand:
            followUpApp && followUpMode
              ? { targetId: followUpApp, mode: followUpMode, reason: String(args.goal_description ?? '') }
              : undefined,
          followUpRobotTask: followUpRobotDesc
            ? {
                type: 'post_appliance',
                targetRoom: (typeof args.follow_up_robot_room === 'string'
                  ? args.follow_up_robot_room
                  : 'kitchen') as RoomId,
                targetApplianceId: watchApp !== 'butler-robot' ? watchApp : undefined,
                durationMin:
                  typeof args.follow_up_robot_duration_min === 'number'
                    ? args.follow_up_robot_duration_min
                    : 2.0,
                description: followUpRobotDesc,
              }
            : undefined,
          oneShot: true,
        });
        return { ok: true, watch_id: rule.id };
      }

      case 'manage_inventory': {
        const action = String(args.action ?? '');
        if (runtime.manageInventory) {
          if (action === 'add') {
            return runtime.manageInventory({
              action: 'add',
              item: {
                name: String(args.name ?? 'Item'),
                amount: String(args.amount ?? '1'),
                expiry_days: typeof args.expiry_days === 'number' ? args.expiry_days : 3,
                zone: (typeof args.zone === 'string' ? args.zone : 'main_room') as InventoryItem['zone'],
                sensing_source: normalizeSensingSource(String(args.sensing_source ?? 'multimodal')),
              },
            });
          }
          if (action === 'update' && typeof args.item_id === 'string') {
            return runtime.manageInventory({
              action: 'update',
              itemId: args.item_id,
              patch: {
                ...(typeof args.name === 'string' ? { name: args.name } : {}),
                ...(typeof args.amount === 'string' ? { amount: args.amount } : {}),
                ...(typeof args.expiry_days === 'number' ? { expiry_days: args.expiry_days } : {}),
                ...(typeof args.zone === 'string' ? { zone: args.zone as InventoryItem['zone'] } : {}),
                ...(typeof args.sensing_source === 'string'
                  ? { sensing_source: normalizeSensingSource(args.sensing_source) }
                  : {}),
              },
            });
          }
          if (action === 'remove' && typeof args.item_id === 'string') {
            return runtime.manageInventory({ action: 'remove', itemId: args.item_id });
          }
        }
        return { ok: false, message: 'Invalid manage_inventory action or arguments' };
      }

      case 'update_household_context': {
        runtime.updateMcp((draft) => {
          if (typeof args.expected_return_time === 'string') {
            draft.schedule.expectedReturnTime = args.expected_return_time;
          }
          if (typeof args.has_guests === 'boolean') {
            draft.schedule.hasGuests = args.has_guests;
          }
          if (typeof args.presence_status === 'string') {
            draft.schedule.presenceStatus = args.presence_status as
              | 'out'
              | 'home_relaxed'
              | 'online_meeting'
              | 'guests_coming';
          }
          if (typeof args.bath_preferred_time === 'string') {
            draft.schedule.bathPreferredTime = args.bath_preferred_time;
          }
          if (typeof args.saving_priority === 'boolean') {
            draft.budget.savingPriority = args.saving_priority;
          }
          if (typeof args.note === 'string') {
            draft.budget.note = args.note;
          }
          if (Array.isArray(args.meal_plan)) {
            draft.mealPlan = args.meal_plan.map((m) => {
              const entry = (m ?? {}) as Record<string, unknown>;
              return {
                day: String(entry.day ?? ''),
                menu: String(entry.menu ?? ''),
                ingredients: Array.isArray(entry.ingredients) ? entry.ingredients.map(String) : [],
                status: (typeof entry.status === 'string' ? entry.status : 'modified') as MealPlanItem['status'],
              };
            });
          }
        });
        return { ok: true };
      }

      case 'emit_owner_answer': {
        const sanitized = sanitizeSilentButlerReply(String(args.answer_text ?? ''));
        onOwnerAnswer(sanitized);
        return { ok: true, emitted_text: sanitized };
      }

      default:
        return { error: `Unknown tool: ${name}` };
    }
  }
}

/**
 * Hybrid Orchestrator that uses Gemini LIVE when enabled with an API key,
 * and automatically falls back to LocalConstraintPlanner on recoverable API errors
 * (invalid key, rate limit, network error, missing model) while surfacing structured metadata.
 */
export function createHybridOrchestrator(params: {
  localPlanner: System2Orchestrator;
  geminiAgent: GeminiToolAgent;
  isLiveEnabled: () => boolean;
  onFallback?: (err: GeminiAgentError) => void;
}): System2Orchestrator {
  return {
    async handleTrigger(runtime: OrchestratorRuntime, ctx: System2TriggerContext): Promise<System2Trace> {
      if (!params.isLiveEnabled()) {
        return params.localPlanner.handleTrigger(runtime, ctx);
      }

      // Prevent unintentional BYOK API spam on rapid inventory edits / expiry stepping.
      // Explicit meal-plan requests (`MEAL_PLAN_REQUESTED`) and owner utterances still use LIVE Gemini.
      if (
        ctx.triggerType === 'bus_event' &&
        ctx.sourceEvent?.payload?.event === 'INVENTORY_CHANGED'
      ) {
        return params.localPlanner.handleTrigger(runtime, ctx);
      }

      try {
        return await params.geminiAgent.handleTrigger(runtime, ctx);
      } catch (err) {
        const classified = classifyGeminiError(err);
        if (classified.code === 'ABORTED') {
          throw classified;
        }
        params.onFallback?.(classified);
        const fallbackTrace = await params.localPlanner.handleTrigger(runtime, ctx);
        return {
          ...fallbackTrace,
          fallbackFromGemini: true,
          errorCode: classified.code,
          errorMessage: classified.message,
        };
      }
    },
  };
}
