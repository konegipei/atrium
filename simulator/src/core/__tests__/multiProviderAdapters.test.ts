// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AnthropicProviderAdapter,
  OpenAICompatibleAdapter,
  SimulationEngine,
  ToolCallingOrchestrator,
  createHybridOrchestrator,
  createMultiProviderOrchestrator,
  type FetchLike,
  type HostAiProviderId,
} from '../index';
import { LocalConstraintPlanner } from '../localPlanner';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SIM_SRC_DIR = path.resolve(THIS_DIR, '../..');

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Multi-provider Host AI adapters (OpenAI-compatible / Ollama / Anthropic / Gemini)', () => {
  it('OpenAICompatibleAdapter recovers from HOLD_FOR_BUDGET across multiple tool turns', async () => {
    const capturedRequests: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    let turn = 0;

    const mockFetch: FetchLike = async (input, init) => {
      turn += 1;
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      capturedRequests.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body,
      });

      if (turn === 1) {
        // Try starting oven at 1400W -> will hit FAST_GATE_REFLEX HOLD_FOR_BUDGET
        return makeJsonResponse({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                reasoning_content: 'Attempting to heat bento at 1000W microwave mode.',
                tool_calls: [
                  {
                    id: 'call_oven_1',
                    type: 'function',
                    function: {
                      name: 'send_m2m_command',
                      arguments: JSON.stringify({ appliance_id: 'oven-01', mode_id: 'mw_1000w' }),
                    },
                  },
                ],
              },
            },
          ],
        });
      }

      if (turn === 2) {
        // Saw HOLD_FOR_BUDGET: curtail dock from fast_charge (1200W) to trickle_charge (300W), then retry oven
        return makeJsonResponse({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                reasoning_content: 'Budget held; curtailing charging dock first to free headroom.',
                tool_calls: [
                  {
                    id: 'call_dock_2',
                    type: 'function',
                    function: {
                      name: 'send_m2m_command',
                      arguments: JSON.stringify({
                        appliance_id: 'butler-dock-01',
                        mode_id: 'trickle_charge',
                        reason: 'Free power headroom for oven',
                      }),
                    },
                  },
                  {
                    id: 'call_oven_3',
                    type: 'function',
                    function: {
                      name: 'send_m2m_command',
                      arguments: JSON.stringify({ appliance_id: 'oven-01', mode_id: 'mw_1000w' }),
                    },
                  },
                ],
              },
            },
          ],
        });
      }

      return makeJsonResponse({
        choices: [
          {
            message: {
              role: 'assistant',
              content: 'Curtailed dock to trickle_charge and started oven-01 safely within budget.',
            },
          },
        ],
      });
    };

    const adapter = new OpenAICompatibleAdapter(
      () => ({
        providerId: 'openai-compatible',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
        apiKey: 'sk-memory-only-test',
      }),
      mockFetch
    );

    const engine = new SimulationEngine({
      initialBudgetW: 2500,
      orchestrator: new ToolCallingOrchestrator(adapter),
    });
    engine.forceApplianceState('butler-dock-01', { modeId: 'fast_charge' }); // 1200W
    engine.forceApplianceState('ac-01', { modeId: 'stable_cool' }); // 420W
    engine.forceApplianceState('oven-01', { modeId: 'idle', prepReady: true });

    const trace = await engine.sendOwnerUtterance('Reheat my bento fast');

    expect(trace.engine).toBe('openai-compatible');
    expect(trace.providerId).toBe('openai-compatible');
    expect(trace.turns).toHaveLength(3);
    expect(trace.thoughtText).toContain('curtailing charging dock');
    expect(capturedRequests[0].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(capturedRequests[0].headers.authorization).toBe('Bearer sk-memory-only-test');

    // First tool call hit real System 1 HOLD_FOR_BUDGET, third succeeded with ACK
    const firstResult = trace.toolCalls[0].result as { status: string; rejection_code: string };
    const thirdResult = trace.toolCalls[2].result as { status: string };
    expect(firstResult.status).toBe('HOLD');
    expect(firstResult.rejection_code).toBe('HOLD_FOR_BUDGET');
    expect(thirdResult.status).toBe('ACK');
    expect(engine.bus.getNode('butler-dock-01')!.getSnapshot().modeId).toBe('trickle_charge');
    expect(engine.bus.getNode('oven-01')!.getSnapshot().modeId).toBe('mw_1000w');
    expect(engine.bus.getTotalPowerW()).toBeLessThanOrEqual(2500);

    // Turn 2 request must carry matching tool_call_id from Turn 1
    const turn2Messages = capturedRequests[1].body.messages as Array<{ role: string; tool_call_id?: string }>;
    expect(turn2Messages.some((m) => m.role === 'tool' && m.tool_call_id === 'call_oven_1')).toBe(
      true
    );
  });

  it('Ollama preset runs with zero API key, recovers from PHYSICAL_LOCK, and falls back on CORS error', async () => {
    const capturedHeaders: Record<string, string>[] = [];
    let turn = 0;

    const ollamaMockFetch: FetchLike = async (_input, init) => {
      turn += 1;
      capturedHeaders.push((init?.headers ?? {}) as Record<string, string>);

      if (turn === 1) {
        return makeJsonResponse({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'ollama_call_1',
                    type: 'function',
                    function: {
                      name: 'send_m2m_command',
                      arguments: JSON.stringify({ appliance_id: 'rice-cooker-01', mode_id: 'idle' }),
                    },
                  },
                ],
              },
            },
          ],
        });
      }

      if (turn === 2) {
        // Recover from NACK: PHYSICAL_LOCK by registering post-cook watch & fridge partial_freeze
        return makeJsonResponse({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'ollama_call_2',
                    type: 'function',
                    function: {
                      name: 'set_event_watch',
                      arguments: JSON.stringify({
                        watch_appliance_id: 'rice-cooker-01',
                        condition_event: 'COOKING_COMPLETED',
                        goal_description: 'Portion and freeze cooked rice after lock finishes',
                        follow_up_robot_description: 'Portion cooked rice into freezer containers',
                        follow_up_robot_room: 'kitchen',
                        follow_up_robot_duration_min: 3,
                      }),
                    },
                  },
                  {
                    id: 'ollama_call_3',
                    type: 'function',
                    function: {
                      name: 'send_m2m_command',
                      arguments: JSON.stringify({
                        appliance_id: 'fridge-01',
                        mode_id: 'partial_freeze',
                      }),
                    },
                  },
                ],
              },
            },
          ],
        });
      }

      return makeJsonResponse({
        choices: [
          {
            message: {
              role: 'assistant',
              content: 'Respected PHYSICAL_LOCK; scheduled post-cook portioning and partial_freeze.',
            },
          },
        ],
      });
    };

    const ollamaAdapter = new OpenAICompatibleAdapter(
      () => ({
        providerId: 'ollama',
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen2.5:7b',
        apiKey: '',
        requiresApiKey: false,
      }),
      ollamaMockFetch
    );

    const engine = new SimulationEngine({
      orchestrator: new ToolCallingOrchestrator(ollamaAdapter),
    });
    engine.forceApplianceState('rice-cooker-01', {
      modeId: 'normal',
      phase: 'boiling',
      remainingSec: 900,
      prepReady: true,
    });

    const trace = await engine.sendOwnerUtterance('Skip dinner tonight');
    expect(trace.engine).toBe('ollama');
    expect(capturedHeaders[0].authorization).toBeUndefined();
    expect((trace.toolCalls[0].result as { rejection_code: string }).rejection_code).toBe(
      'PHYSICAL_LOCK'
    );
    expect(engine.getSnapshot().mcp.eventWatches.some((w) => w.conditionEvent === 'COOKING_COMPLETED')).toBe(true);
    expect(engine.bus.getNode('fridge-01')!.getSnapshot().modeId).toBe('partial_freeze');

    // CORS / unreachable local server safely falls back to LOCAL planner with OLLAMA_ORIGINS hint
    const corsFailingAdapter = new OpenAICompatibleAdapter(
      () => ({
        providerId: 'ollama',
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen2.5:7b',
        apiKey: '',
        requiresApiKey: false,
      }),
      async () => {
        throw new TypeError('Failed to fetch');
      }
    );

    let fallbackCode: string | undefined;
    const hybrid = createHybridOrchestrator({
      localPlanner: new LocalConstraintPlanner(),
      liveOrchestrator: new ToolCallingOrchestrator(corsFailingAdapter),
      isLiveEnabled: () => true,
      onFallback: (err) => {
        fallbackCode = err.code;
      },
    });
    const fallbackEngine = new SimulationEngine({ orchestrator: hybrid });
    const fbTrace = await fallbackEngine.sendOwnerUtterance('Set AC to 24C');
    expect(fallbackCode).toBe('CORS_ERROR');
    expect(fbTrace.engine).toBe('local');
    expect(fbTrace.fallbackFromLive).toBe(true);
    expect(fbTrace.errorMessage).toContain('OLLAMA_ORIGINS');
    expect(fallbackEngine.bus.getNode('ac-01')!.getSnapshot().sensors.target_temp_c).toBe(24);
  });

  it('AnthropicProviderAdapter sends browser-direct header, preserves thinking blocks, handles PHYSICAL_LOCK, and falls back on AUTH_ERROR / RATE_LIMIT', async () => {
    const capturedCalls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    let turn = 0;

    const anthropicFetch: FetchLike = async (input, init) => {
      turn += 1;
      capturedCalls.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      });

      if (turn === 1) {
        return makeJsonResponse({
          content: [
            { type: 'thinking', thinking: 'Checking rice cooker cancellation safety first.' },
            {
              type: 'tool_use',
              id: 'toolu_rice_1',
              name: 'send_m2m_command',
              input: { appliance_id: 'rice-cooker-01', mode_id: 'idle' },
            },
          ],
        });
      }

      if (turn === 2) {
        return makeJsonResponse({
          content: [
            { type: 'thinking', thinking: 'PHYSICAL_LOCK active; pivoting to event watch and factual answer.' },
            {
              type: 'tool_use',
              id: 'toolu_watch_2',
              name: 'set_event_watch',
              input: {
                watch_appliance_id: 'rice-cooker-01',
                condition_event: 'COOKING_COMPLETED',
                goal_description: 'Store cooked rice safely',
                follow_up_robot_description: 'Portion and freeze rice',
                follow_up_robot_room: 'kitchen',
                follow_up_robot_duration_min: 2.5,
              },
            },
          ],
        });
      }

      return makeJsonResponse({
        content: [
          { type: 'text', text: 'Rice cooker lock respected; post-cook freezing scheduled.' },
        ],
      });
    };

    const anthropicAdapter = new AnthropicProviderAdapter(
      () => ({
        apiKey: 'sk-ant-memory-test',
        model: 'claude-sonnet-4-20250514',
      }),
      anthropicFetch
    );

    const engine = new SimulationEngine({
      orchestrator: new ToolCallingOrchestrator(anthropicAdapter),
    });
    engine.forceApplianceState('rice-cooker-01', {
      modeId: 'normal',
      phase: 'boiling',
      remainingSec: 600,
      prepReady: true,
    });

    const trace = await engine.sendOwnerUtterance('Cancel dinner');
    expect(trace.engine).toBe('anthropic');
    expect(trace.turns).toHaveLength(3);
    expect(trace.thoughtText).toContain('PHYSICAL_LOCK active');

    // Verify required Anthropic browser-direct BYOK headers
    expect(capturedCalls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(capturedCalls[0].headers['x-api-key']).toBe('sk-ant-memory-test');
    expect(capturedCalls[0].headers['anthropic-version']).toBe('2023-06-01');
    expect(capturedCalls[0].headers['anthropic-dangerous-direct-browser-access']).toBe('true');

    // Verify Turn 2 preserved raw assistant thinking + tool_use blocks and sent tool_result
    const turn2Messages = capturedCalls[1].body.messages as Array<{
      role: string;
      content: Array<{ type: string; tool_use_id?: string }>;
    }>;
    const assistantMsg = turn2Messages.find((m) => m.role === 'assistant');
    expect(assistantMsg?.content.some((b) => b.type === 'thinking')).toBe(true);
    const toolResultMsg = turn2Messages[turn2Messages.length - 1];
    expect(toolResultMsg.role).toBe('user');
    expect(toolResultMsg.content[0].type).toBe('tool_result');
    expect(toolResultMsg.content[0].tool_use_id).toBe('toolu_rice_1');

    // 401 AUTH_ERROR and 429 RATE_LIMIT must fall back cleanly to LOCAL
    for (const [status, expectedCode] of [
      [401, 'AUTH_ERROR'],
      [429, 'RATE_LIMIT'],
    ] as const) {
      const failingAnthropic = new AnthropicProviderAdapter(
        () => ({ apiKey: 'bad-key', model: 'claude-sonnet-4-20250514' }),
        async () => makeJsonResponse({ error: { message: 'rejected' } }, status)
      );
      const hybrid = createHybridOrchestrator({
        localPlanner: new LocalConstraintPlanner(),
        liveOrchestrator: new ToolCallingOrchestrator(failingAnthropic),
        isLiveEnabled: () => true,
      });
      const fbEngine = new SimulationEngine({ orchestrator: hybrid });
      const fbTrace = await fbEngine.sendOwnerUtterance('Set AC to 25C');
      expect(fbTrace.engine).toBe('local');
      expect(fbTrace.fallbackFromLive).toBe(true);
      expect(fbTrace.errorCode).toBe(expectedCode);
    }
  });

  it('switches providers dynamically through createMultiProviderOrchestrator and never persists keys to browser storage', async () => {
    let activeProvider: HostAiProviderId = 'ollama';
    const orchestrator = createMultiProviderOrchestrator(
      () => ({
        provider: activeProvider,
        apiKey: activeProvider === 'ollama' ? '' : 'memory-only-key',
        model: activeProvider === 'ollama' ? 'qwen2.5:7b' : 'claude-sonnet-4-20250514',
        baseUrl:
          activeProvider === 'ollama'
            ? 'http://localhost:11434/v1'
            : 'https://api.anthropic.com',
        thinkingLevel: 'low',
      }),
      {
        fetchImpl: async (input) => {
          if (String(input).includes('anthropic')) {
            return makeJsonResponse({ content: [{ type: 'text', text: 'Anthropic ready.' }] });
          }
          return makeJsonResponse({
            choices: [{ message: { role: 'assistant', content: 'Ollama ready.' } }],
          });
        },
      }
    );

    const engine = new SimulationEngine({ orchestrator });
    const trace1 = await engine.sendOwnerUtterance('Summarize status');
    expect(trace1.engine).toBe('ollama');

    activeProvider = 'anthropic';
    const trace2 = await engine.sendOwnerUtterance('Summarize status');
    expect(trace2.engine).toBe('anthropic');

    // Security invariant: no localStorage / sessionStorage / document.cookie access in BYOK/AI code
    const filesToAudit = [
      'store/useLivingStudioStore.ts',
      'components/ByokModal.tsx',
      'core/ai/types.ts',
      'core/ai/orchestrator.ts',
      'core/ai/adapters/geminiAdapter.ts',
      'core/ai/adapters/openAiCompatibleAdapter.ts',
      'core/ai/adapters/anthropicAdapter.ts',
    ];
    for (const rel of filesToAudit) {
      const src = fs.readFileSync(path.join(SIM_SRC_DIR, rel), 'utf8');
      expect(src, `${rel} must not access localStorage`).not.toMatch(/\blocalStorage\s*[.[\]]/);
      expect(src, `${rel} must not access sessionStorage`).not.toMatch(/\bsessionStorage\s*[.[\]]/);
      expect(src, `${rel} must not access document.cookie`).not.toMatch(/document\.cookie/);
    }
  });
});
