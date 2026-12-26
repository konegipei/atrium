// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { getStandPosForAppliance } from '../floorplan';
import { type OrchestratorRuntime, sanitizeSilentButlerReply } from '../localPlanner';
import {
  type ApplianceId,
  type InventoryItem,
  type MealPlanItem,
  type OutputLocale,
  type RoomId,
  normalizeSensingSource,
} from '../protocol';
import type { AtriumToolDefinition } from './types';

export const ATRIUM_TOOLS: readonly AtriumToolDefinition[] = [
  {
    name: 'inspect_home_state',
    description:
      'Returns the live snapshot of all System 1 appliances, dynamic power budget, robot body state (position, handsState, batterySocPct, queue), and household MCP context.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_appliance_manifest',
    description:
      'Returns the full SDK_MANIFEST JSON for a specific appliance including operating modes, phase power profiles, physical IO prep requirements, curtailment priority, and physical locks.',
    parameters: {
      type: 'object',
      properties: {
        appliance_id: {
          type: 'string',
          description:
            'Appliance ID (all 11 built-ins or registered custom plugins), e.g. butler-dock-01, tv-01, ac-01, robo-vac-01, fridge-01, oven-01, washer-01, water-heater-01, kettle-01, lighting-all, rice-cooker-01.',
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
      type: 'object',
      properties: {
        appliance_id: {
          type: 'string',
          description: 'Target appliance ID.',
        },
        mode_id: {
          type: 'string',
          description: 'Target operating mode_id declared in the appliance manifest.',
        },
        duration_min: {
          type: 'number',
          description: 'Optional override duration in minutes (used for temporary power yield).',
        },
        revert_to_previous_mode: {
          type: 'boolean',
          description:
            'If true with duration_min, requests restoring previous mode when duration elapses.',
        },
        reason: {
          type: 'string',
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
      type: 'object',
      properties: {
        type: {
          type: 'string',
          description:
            'One of: prep_appliance, post_appliance, clear_obstacle, charge_at_dock, household_chore.',
        },
        target_room: {
          type: 'string',
          description: 'One of: living, kitchen, laundry, hallway.',
        },
        target_appliance_id: {
          type: 'string',
          description:
            'Optional appliance ID when preparing, post-processing, or charging at dock.',
        },
        target_obstacle_id: {
          type: 'string',
          description: 'Optional obstacle ID when type is clear_obstacle.',
        },
        duration_min: {
          type: 'number',
          description: 'Task manipulation duration in simulation minutes.',
        },
        priority: {
          type: 'string',
          description: 'normal or high.',
        },
        description: {
          type: 'string',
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
      type: 'object',
      properties: {
        watch_appliance_id: {
          type: 'string',
          description: 'Appliance ID or "butler-robot".',
        },
        condition_event: {
          type: 'string',
          description:
            'Event name such as ROBOT_PREP_COMPLETED, COOKING_COMPLETED, HEATING_COMPLETED.',
        },
        goal_description: {
          type: 'string',
          description: 'Why this watch is registered.',
        },
        follow_up_appliance_id: {
          type: 'string',
          description: 'Optional appliance ID to command automatically when event fires.',
        },
        follow_up_mode_id: {
          type: 'string',
          description: 'Optional mode_id to dispatch when event fires.',
        },
        follow_up_robot_description: {
          type: 'string',
          description: 'Optional robot task description to enqueue when event fires.',
        },
        follow_up_robot_room: {
          type: 'string',
          description: 'Optional room for follow-up robot task.',
        },
        follow_up_robot_duration_min: {
          type: 'number',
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
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: 'One of: add, update, remove.',
        },
        item_id: {
          type: 'string',
          description: 'Required for update or remove.',
        },
        name: {
          type: 'string',
          description: 'Item name.',
        },
        amount: {
          type: 'string',
          description: 'Quantity or weight.',
        },
        expiry_days: {
          type: 'number',
          description: 'Estimated days remaining before expiration.',
        },
        zone: {
          type: 'string',
          description: 'One of: switch_room, veg_room, main_room, freezer.',
        },
        sensing_source: {
          type: 'string',
          description:
            'One of: vision_camera, weight_sensor, rfid, purchase_history, multimodal.',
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
      type: 'object',
      properties: {
        expected_return_time: {
          type: 'string',
          description: 'HH:MM formatted return time.',
        },
        saving_priority: {
          type: 'boolean',
          description: 'Whether energy/cost saving is prioritized.',
        },
        has_guests: {
          type: 'boolean',
          description: 'Whether guests are expected.',
        },
        presence_status: {
          type: 'string',
          description: 'One of: out, home_relaxed, online_meeting, guests_coming.',
        },
        bath_preferred_time: {
          type: 'string',
          description: 'HH:MM preferred bath time.',
        },
        meal_plan: {
          type: 'array',
          description: 'Optional replacement weekly meal plan entries.',
          items: {
            type: 'object',
            properties: {
              day: { type: 'string' },
              menu: { type: 'string' },
              ingredients: { type: 'array', items: { type: 'string' } },
              status: { type: 'string' },
            },
            required: ['day', 'menu'],
          },
        },
        note: {
          type: 'string',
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
      type: 'object',
      properties: {
        answer_text: {
          type: 'string',
          description: 'Concise factual answer with zero confirmation questions.',
        },
      },
      required: ['answer_text'],
    },
  },
];

export function buildSystemPrompt(locale: OutputLocale): string {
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

export function executeAtriumTool(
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
        reason: typeof args.reason === 'string' ? args.reason : 'Host AI System 2 command',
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
      const targetApp =
        typeof args.target_appliance_id === 'string'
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
        targetObstacleId:
          typeof args.target_obstacle_id === 'string' ? args.target_obstacle_id : undefined,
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
      const watchApp = String(args.watch_appliance_id ?? 'butler-robot') as
        | ApplianceId
        | 'butler-robot';
      const conditionEvent = String(args.condition_event ?? '');
      const followUpApp =
        typeof args.follow_up_appliance_id === 'string'
          ? (args.follow_up_appliance_id as ApplianceId)
          : undefined;
      const followUpMode =
        typeof args.follow_up_mode_id === 'string' ? args.follow_up_mode_id : undefined;
      const followUpRobotDesc =
        typeof args.follow_up_robot_description === 'string'
          ? args.follow_up_robot_description
          : undefined;

      const rule = runtime.addEventWatch({
        watchApplianceId: watchApp,
        conditionEvent,
        goalDescription: String(args.goal_description ?? ''),
        followUpCommand:
          followUpApp && followUpMode
            ? {
                targetId: followUpApp,
                mode: followUpMode,
                reason: String(args.goal_description ?? ''),
              }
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
              zone: (typeof args.zone === 'string'
                ? args.zone
                : 'main_room') as InventoryItem['zone'],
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
              ...(typeof args.zone === 'string'
                ? { zone: args.zone as InventoryItem['zone'] }
                : {}),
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
              status: (typeof entry.status === 'string'
                ? entry.status
                : 'modified') as MealPlanItem['status'],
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
