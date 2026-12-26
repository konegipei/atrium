// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import type {
  HostAiConversationTurn,
  HostAiProviderAdapter,
  HostAiToolCall,
  HostAiToolResult,
  ProviderTurnRequest,
  ProviderTurnResponse,
} from '../../../simulator/src/core/ai/types';

interface TriggerEnvelope {
  trigger_type?: string;
  description?: string;
  owner_utterance?: string | null;
  source_event?: {
    packet_type?: string;
    sender?: string;
    summary?: string;
    payload?: Record<string, unknown>;
  } | null;
  power_budget?: {
    availablePowerBudgetW?: number;
  };
  total_power_w?: number;
}

function parseTrigger(messages: readonly HostAiConversationTurn[]): TriggerEnvelope {
  const first = messages[0];
  if (!first || first.role !== 'user') return {};
  try {
    return JSON.parse(first.text) as TriggerEnvelope;
  } catch {
    return { description: first.text };
  }
}

function collectToolResults(messages: readonly HostAiConversationTurn[]): HostAiToolResult[] {
  const results: HostAiToolResult[] = [];
  for (const msg of messages) {
    if (msg.role === 'tool_results') {
      results.push(...msg.results);
    }
  }
  return results;
}

function getLastResultFor(
  results: readonly HostAiToolResult[],
  toolName: string
): Record<string, unknown> | undefined {
  for (let i = results.length - 1; i >= 0; i--) {
    if (results[i].name === toolName && results[i].result && typeof results[i].result === 'object') {
      return results[i].result as Record<string, unknown>;
    }
  }
  return undefined;
}

/**
 * Deterministic multi-turn mock Host AI adapter exercising the real
 * `ToolCallingOrchestrator` -> `ATRIUM_TOOLS` -> `executeAtriumTool` pipeline
 * with zero API key or network calls.
 */
export class DeterministicMockLlmAdapter implements HostAiProviderAdapter {
  public readonly providerId = 'openai-compatible' as const;
  public readonly label = 'Deterministic Mock LLM (ToolCallingOrchestrator)';
  private callCounter = 0;

  private makeCall(name: string, args: Record<string, unknown>): HostAiToolCall {
    this.callCounter += 1;
    return {
      id: `mock_call_${this.callCounter}`,
      name,
      args,
    };
  }

  public async generateTurn(request: ProviderTurnRequest): Promise<ProviderTurnResponse> {
    const trigger = parseTrigger(request.messages);
    const toolResults = collectToolResults(request.messages);
    const turnCount = request.messages.filter((m) => m.role === 'assistant').length;
    const utterance = (trigger.owner_utterance ?? '').toLowerCase();
    const eventName =
      typeof trigger.source_event?.payload?.event === 'string'
        ? trigger.source_event.payload.event
        : undefined;
    const reflexAction =
      typeof trigger.source_event?.payload?.action === 'string'
        ? trigger.source_event.payload.action
        : undefined;

    // 1. Autonomous event: OBSTACLE_FOUND (B6_VACUUM_STIGMERGY)
    if (eventName === 'OBSTACLE_FOUND') {
      if (turnCount === 0) {
        const payload = trigger.source_event?.payload ?? {};
        const obstacleId =
          typeof payload.obstacle_id === 'string' ? payload.obstacle_id : undefined;
        const room = typeof payload.room === 'string' ? payload.room : 'living';
        return {
          text: '',
          thoughtText: `OBSTACLE_FOUND in ${room}; dispatching butler robot to clear obstacle ${obstacleId ?? ''}.`,
          toolCalls: [
            this.makeCall('dispatch_robot_task', {
              type: 'clear_obstacle',
              target_room: room,
              ...(obstacleId ? { target_obstacle_id: obstacleId } : {}),
              duration_min: 1.0,
              priority: 'high',
              description: `Clear floor obstacle in ${room}`,
            }),
          ],
          modelLabel: this.label,
        };
      }
      return {
        text: 'Cleared obstacle task queued for vacuum Stigmergy recovery.',
        thoughtText: 'Robot clear_obstacle task dispatched; waiting for OBSTACLE_CLEARED.',
        toolCalls: [],
        modelLabel: this.label,
      };
    }

    // 2. Chaos event: BUDGET_DROP_CURTAILMENT (B4)
    if (
      reflexAction === 'BUDGET_DROP_CURTAILMENT' ||
      eventName === 'BUDGET_CURTAILED' ||
      eventName === 'HOLD_FOR_BUDGET'
    ) {
      if (turnCount === 0) {
        return {
          text: '',
          thoughtText: 'Inspecting home state after System 1 BUDGET_DROP_CURTAILMENT.',
          toolCalls: [this.makeCall('inspect_home_state', {})],
          modelLabel: this.label,
        };
      }
      return {
        text: 'Verified post-curtailment load is within power budget and locked loads remain protected.',
        thoughtText: 'State inspection complete; no unsolicited owner notification emitted.',
        toolCalls: [],
        modelLabel: this.label,
      };
    }

    // 3. Owner utterance: Informational power query (B5 Turn 2)
    if (
      trigger.trigger_type === 'owner_utterance' &&
      utterance.includes('?') &&
      /(power|budget|usage|watt)/i.test(utterance)
    ) {
      if (turnCount === 0) {
        return {
          text: '',
          thoughtText: 'Explicit informational query on power budget; inspecting current telemetry.',
          toolCalls: [this.makeCall('inspect_home_state', {})],
          modelLabel: this.label,
        };
      }
      if (turnCount === 1) {
        const inspected = getLastResultFor(toolResults, 'inspect_home_state');
        const totalW = Number(inspected?.total_power_w ?? trigger.total_power_w ?? 0);
        const pb = (inspected?.power_budget ?? trigger.power_budget ?? {}) as Record<string, unknown>;
        const budgetW = Number(pb.availablePowerBudgetW ?? 3000);
        return {
          text: '',
          thoughtText: 'Emitting concise factual answer with zero confirmation questions.',
          toolCalls: [
            this.makeCall('emit_owner_answer', {
              answer_text: `Current power usage is ${totalW}W out of the ${budgetW}W available budget.`,
            }),
          ],
          modelLabel: this.label,
        };
      }
      return {
        text: 'Answered explicit power query factually.',
        thoughtText: 'Done.',
        toolCalls: [],
        modelLabel: this.label,
      };
    }

    // 4. Owner utterance: Peak microwave 1000W (B1)
    if (
      trigger.trigger_type === 'owner_utterance' &&
      /(bento|1000w)/i.test(utterance)
    ) {
      if (turnCount === 0) {
        return {
          text: '',
          thoughtText: 'Attempting requested microwave heating (mw_1000w) via single-gate M2M bus.',
          toolCalls: [
            this.makeCall('send_m2m_command', {
              appliance_id: 'oven-01',
              mode_id: 'mw_1000w',
              reason: 'Owner requested fast bento heating',
            }),
          ],
          modelLabel: this.label,
        };
      }
      if (turnCount === 1) {
        const lastCmd = getLastResultFor(toolResults, 'send_m2m_command');
        if (lastCmd?.status === 'ACK') {
          return {
            text: 'Microwave started cleanly within power budget.',
            thoughtText: 'Command accepted with ACK.',
            toolCalls: [],
            modelLabel: this.label,
          };
        }
        return {
          text: '',
          thoughtText: 'HOLD_FOR_BUDGET received; inspecting active modifiable loads to shed headroom.',
          toolCalls: [this.makeCall('inspect_home_state', {})],
          modelLabel: this.label,
        };
      }
      if (turnCount === 2) {
        const inspected = getLastResultFor(toolResults, 'inspect_home_state');
        const apps = (inspected?.appliances ?? {}) as Record<string, { modeId?: string }>;
        const shedCalls: HostAiToolCall[] = [];
        if (apps['butler-dock-01']?.modeId && apps['butler-dock-01'].modeId !== 'idle' && apps['butler-dock-01'].modeId !== 'trickle_charge') {
          shedCalls.push(
            this.makeCall('send_m2m_command', {
              appliance_id: 'butler-dock-01',
              mode_id: 'trickle_charge',
              reason: 'Deferrable dock yield for microwave peak',
            })
          );
        }
        if (apps['ac-01']?.modeId && apps['ac-01'].modeId !== 'fan_only' && apps['ac-01'].modeId !== 'idle') {
          shedCalls.push(
            this.makeCall('send_m2m_command', {
              appliance_id: 'ac-01',
              mode_id: 'fan_only',
              duration_min: 4,
              revert_to_previous_mode: true,
              reason: 'Thermal-buffered AC yield for microwave peak',
            })
          );
        }
        if (apps['tv-01']?.modeId === 'on') {
          shedCalls.push(
            this.makeCall('send_m2m_command', {
              appliance_id: 'tv-01',
              mode_id: 'idle',
              reason: 'Low-priority display shed for microwave peak',
            })
          );
        }
        if (shedCalls.length > 0) {
          return {
            text: '',
            thoughtText: 'Shedding lower-priority modifiable loads in curtailment priority order.',
            toolCalls: shedCalls,
            modelLabel: this.label,
          };
        }
        return {
          text: '',
          thoughtText: 'No higher shed candidates left; retrying microwave at lower-power mw_500w.',
          toolCalls: [
            this.makeCall('send_m2m_command', {
              appliance_id: 'oven-01',
              mode_id: 'mw_500w',
              reason: 'Power-safe microwave fallback',
            }),
          ],
          modelLabel: this.label,
        };
      }
      if (turnCount === 3) {
        return {
          text: '',
          thoughtText: 'Retrying oven-01 mw_1000w now that headroom has been released.',
          toolCalls: [
            this.makeCall('send_m2m_command', {
              appliance_id: 'oven-01',
              mode_id: 'mw_1000w',
              reason: 'Retry microwave after shedding headroom',
            }),
          ],
          modelLabel: this.label,
        };
      }
      const lastCmd = getLastResultFor(toolResults, 'send_m2m_command');
      if (turnCount === 4 && lastCmd?.status !== 'ACK') {
        return {
          text: '',
          thoughtText: 'mw_1000w still held; falling back to mw_500w within power budget.',
          toolCalls: [
            this.makeCall('send_m2m_command', {
              appliance_id: 'oven-01',
              mode_id: 'mw_500w',
              reason: 'Power-safe microwave fallback',
            }),
          ],
          modelLabel: this.label,
        };
      }
      return {
        text: 'Completed peak microwave arbitration safely within available power budget.',
        thoughtText: 'Oven running safely under power budget.',
        toolCalls: [],
        modelLabel: this.label,
      };
    }

    // 5. Owner utterance: Cancel dinner while rice cooker is locked (B2)
    if (
      trigger.trigger_type === 'owner_utterance' &&
      /(cancel|skip).*dinner/i.test(utterance)
    ) {
      if (turnCount === 0) {
        return {
          text: '',
          thoughtText: 'Attempting to cancel rice-cooker-01 per dinner cancellation directive.',
          toolCalls: [
            this.makeCall('send_m2m_command', {
              appliance_id: 'rice-cooker-01',
              mode_id: 'idle',
              reason: 'Owner canceled dinner',
            }),
          ],
          modelLabel: this.label,
        };
      }
      if (turnCount === 1) {
        const lastCmd = getLastResultFor(toolResults, 'send_m2m_command');
        if (lastCmd?.rejection_code === 'PHYSICAL_LOCK') {
          return {
            text: '',
            thoughtText:
              'NACK: PHYSICAL_LOCK received. Pivoting to COOKING_COMPLETED watch and fridge partial_freeze.',
            toolCalls: [
              this.makeCall('set_event_watch', {
                watch_appliance_id: 'rice-cooker-01',
                condition_event: 'COOKING_COMPLETED',
                goal_description: 'Portion and freeze cooked rice after lock releases',
                follow_up_robot_description: 'Portion cooked rice into freezer containers',
                follow_up_robot_room: 'kitchen',
                follow_up_robot_duration_min: 3.0,
              }),
              this.makeCall('send_m2m_command', {
                appliance_id: 'fridge-01',
                mode_id: 'partial_freeze',
                reason: 'Preserve fresh proteins after dinner cancellation',
              }),
            ],
            modelLabel: this.label,
          };
        }
        return {
          text: 'Dinner canceled cleanly.',
          thoughtText: 'Rice cooker accepted idle command.',
          toolCalls: [],
          modelLabel: this.label,
        };
      }
      return {
        text: 'Registered post-cooking watch and switched fridge to partial_freeze.',
        thoughtText: 'PHYSICAL_LOCK recovery completed silently.',
        toolCalls: [],
        modelLabel: this.label,
      };
    }

    // 6. Owner utterance: Unloaded oven 500W (B3)
    if (
      trigger.trigger_type === 'owner_utterance' &&
      /(heat|oven|microwave)/i.test(utterance) &&
      /(500w|dish)/i.test(utterance)
    ) {
      if (turnCount === 0) {
        return {
          text: '',
          thoughtText: 'Attempting to start oven-01 mw_500w.',
          toolCalls: [
            this.makeCall('send_m2m_command', {
              appliance_id: 'oven-01',
              mode_id: 'mw_500w',
              reason: 'Owner requested heating dish',
            }),
          ],
          modelLabel: this.label,
        };
      }
      if (turnCount === 1) {
        const lastCmd = getLastResultFor(toolResults, 'send_m2m_command');
        if (lastCmd?.rejection_code === 'PREP_REQUIRED') {
          return {
            text: '',
            thoughtText:
              'NACK: PREP_REQUIRED received. Dispatching robot prep_appliance task and registering ROBOT_PREP_COMPLETED watch.',
            toolCalls: [
              this.makeCall('dispatch_robot_task', {
                type: 'prep_appliance',
                target_room: 'kitchen',
                target_appliance_id: 'oven-01',
                duration_min: 1.5,
                priority: 'high',
                description: 'Load dish into oven-01 chamber',
              }),
              this.makeCall('set_event_watch', {
                watch_appliance_id: 'butler-robot',
                condition_event: 'ROBOT_PREP_COMPLETED',
                goal_description: 'Start oven-01 mw_500w once physical prep completes',
                follow_up_appliance_id: 'oven-01',
                follow_up_mode_id: 'mw_500w',
              }),
            ],
            modelLabel: this.label,
          };
        }
        return {
          text: 'Oven started immediately.',
          thoughtText: 'No prep required.',
          toolCalls: [],
          modelLabel: this.label,
        };
      }
      return {
        text: 'Queued robot loading task and deferred oven start watch.',
        thoughtText: 'PREP_REQUIRED recovery chain established.',
        toolCalls: [],
        modelLabel: this.label,
      };
    }

    // 7. Owner utterance: Composite TV + lighting directive (B5 Turn 1)
    if (
      trigger.trigger_type === 'owner_utterance' &&
      /\btv\b/i.test(utterance) &&
      /(light|lighting|bright)/i.test(utterance)
    ) {
      if (turnCount === 0) {
        return {
          text: '',
          thoughtText: 'Applying composite TV and lighting directive silently.',
          toolCalls: [
            this.makeCall('send_m2m_command', {
              appliance_id: 'tv-01',
              mode_id: 'on',
              reason: 'Owner requested turning on TV',
            }),
            this.makeCall('send_m2m_command', {
              appliance_id: 'lighting-all',
              mode_id: 'bright',
              reason: 'Owner requested bright lighting',
            }),
          ],
          modelLabel: this.label,
        };
      }
      return {
        text: 'TV turned on and lighting set to bright.',
        thoughtText: 'Composite directive executed silently without owner reply.',
        toolCalls: [],
        modelLabel: this.label,
      };
    }

    // Default safe no-op summary for any secondary autonomous bus event
    if (turnCount === 0) {
      return {
        text: '',
        thoughtText: 'Reviewing home state for autonomous event.',
        toolCalls: [this.makeCall('inspect_home_state', {})],
        modelLabel: this.label,
      };
    }
    return {
      text: 'Event reviewed; home state remains safe.',
      thoughtText: 'No further actions required.',
      toolCalls: [],
      modelLabel: this.label,
    };
  }
}
