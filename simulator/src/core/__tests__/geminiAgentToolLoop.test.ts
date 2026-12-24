// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { Content } from '@google/genai';
import {
  DEFAULT_GEMINI_MODEL,
  GeminiToolAgent,
  GenAiClientLike,
  createHybridOrchestrator,
} from '../geminiAgent';
import { LocalConstraintPlanner } from '../localPlanner';
import { SimulationEngine } from '../simulationEngine';

describe('GeminiToolAgent (@google/genai Function Calling loop)', () => {
  it('preserves thoughtSignature across turns and recovers from PREP_REQUIRED & HOLD_FOR_BUDGET', async () => {
    const capturedContentsSnapshots: Content[][] = [];
    let callCount = 0;

    const fakeClient: GenAiClientLike = {
      models: {
        generateContent: async ({ contents }) => {
          // Deep clone contents passed on each turn so we can inspect preservation
          capturedContentsSnapshots.push(JSON.parse(JSON.stringify(contents)));
          callCount += 1;

          if (callCount === 1) {
            // Turn 1: try starting oven directly (will get NACK: PREP_REQUIRED!)
            return {
              usageMetadata: { thoughtsTokenCount: 42 },
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [
                      { thought: true, text: 'Let me start the oven microwave now.' },
                      {
                        thoughtSignature: 'sig-turn-1-opaque',
                        functionCall: {
                          name: 'send_m2m_command',
                          args: { appliance_id: 'oven-01', mode_id: 'mw_1000w' },
                        },
                      },
                    ],
                  },
                },
              ],
            };
          }

          if (callCount === 2) {
            // Turn 2: saw NACK: PREP_REQUIRED, so dispatch robot prep + register watch
            return {
              usageMetadata: { thoughtsTokenCount: 55 },
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [
                      { thought: true, text: 'Oven needs physical prep first; dispatching butler robot.' },
                      {
                        thoughtSignature: 'sig-turn-2-opaque',
                        functionCall: {
                          name: 'dispatch_robot_task',
                          args: {
                            type: 'prep_appliance',
                            target_room: 'kitchen',
                            target_appliance_id: 'oven-01',
                            duration_min: 1.5,
                            priority: 'high',
                            description: 'Load bento into oven',
                          },
                        },
                      },
                      {
                        functionCall: {
                          name: 'set_event_watch',
                          args: {
                            watch_appliance_id: 'butler-robot',
                            condition_event: 'ROBOT_PREP_COMPLETED',
                            goal_description: 'Start oven after loading',
                            follow_up_appliance_id: 'oven-01',
                            follow_up_mode_id: 'mw_1000w',
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            };
          }

          // Turn 3: final summary
          return {
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [{ text: 'Dispatched robot prep and armed auto-start watch.' }],
                },
              },
            ],
          };
        },
      },
    };

    const agent = new GeminiToolAgent(
      () => ({
        apiKey: 'test-key-memory-only',
        model: 'gemini-4-hydrogen',
        thinkingLevel: 'low',
      }),
      () => fakeClient
    );

    const engine = new SimulationEngine({ orchestrator: agent });
    const trace = await engine.sendOwnerUtterance('Heat my bento please');

    expect(trace.engine).toBe('gemini');
    expect(trace.turns).toHaveLength(3);
    expect(trace.thoughtsTokenCount).toBe(97);

    // First tool call MUST have received real System 1 NACK: PREP_REQUIRED
    const firstResult = trace.toolCalls[0].result as { status: string; rejection_code: string };
    expect(firstResult.status).toBe('NACK');
    expect(firstResult.rejection_code).toBe('PREP_REQUIRED');

    // CRITICAL: verify thoughtSignature from Turn 1 was preserved verbatim in Turn 2 contents!
    const turn2ModelMsg = capturedContentsSnapshots[1].find((c) => c.role === 'model');
    expect(turn2ModelMsg?.parts?.some((p) => p.thoughtSignature === 'sig-turn-1-opaque')).toBe(true);

    // And Turn 2 thoughtSignature was preserved in Turn 3 contents!
    const turn3ModelMsgs = capturedContentsSnapshots[2].filter((c) => c.role === 'model');
    expect(
      turn3ModelMsgs.some((m) => m.parts?.some((p) => p.thoughtSignature === 'sig-turn-2-opaque'))
    ).toBe(true);
  });

  it('safely falls back to LocalConstraintPlanner on RATE_LIMIT / AUTH_ERROR', async () => {
    const failingClient: GenAiClientLike = {
      models: {
        generateContent: async () => {
          throw new Error('429 RESOURCE_EXHAUSTED: Rate limit exceeded');
        },
      },
    };

    let fallbackCode: string | undefined;
    const geminiAgent = new GeminiToolAgent(
      () => ({
        apiKey: 'bad-or-limited-key',
        model: 'gemini-4-hydrogen',
        thinkingLevel: 'low',
      }),
      () => failingClient
    );

    const hybrid = createHybridOrchestrator({
      localPlanner: new LocalConstraintPlanner(),
      geminiAgent,
      isLiveEnabled: () => true,
      onFallback: (err) => {
        fallbackCode = err.code;
      },
    });

    const engine = new SimulationEngine({ orchestrator: hybrid });
    const trace = await engine.sendOwnerUtterance('Set AC to 24C');

    expect(fallbackCode).toBe('RATE_LIMIT');
    expect(trace.engine).toBe('local');
    expect(trace.fallbackFromGemini).toBe(true);
    expect(trace.errorCode).toBe('RATE_LIMIT');
    expect(engine.bus.getNode('ac-01')!.getSnapshot().sensors.target_temp_c).toBe(24);
  });

  it('safely falls back to LocalConstraintPlanner on invalid BYOK API key (AUTH_ERROR)', async () => {
    const authFailClient: GenAiClientLike = {
      models: {
        generateContent: async () => {
          throw new Error('401 Unauthorized: API key not valid. Please pass a valid API key.');
        },
      },
    };

    const geminiAgent = new GeminiToolAgent(
      () => ({
        apiKey: 'invalid-byok-key',
        model: 'gemini-4-hydrogen',
        thinkingLevel: 'low',
      }),
      () => authFailClient
    );

    const hybrid = createHybridOrchestrator({
      localPlanner: new LocalConstraintPlanner(),
      geminiAgent,
      isLiveEnabled: () => true,
    });

    const engine = new SimulationEngine({ orchestrator: hybrid });
    const trace = await engine.sendOwnerUtterance('Set AC to 23C');

    expect(trace.engine).toBe('local');
    expect(trace.fallbackFromGemini).toBe(true);
    expect(trace.errorCode).toBe('AUTH_ERROR');
    expect(engine.bus.getNode('ac-01')!.getSnapshot().sensors.target_temp_c).toBe(23);
  });

  it('safely falls back to LocalConstraintPlanner when BYOK API key is empty (API_KEY_MISSING)', async () => {
    const geminiAgent = new GeminiToolAgent(() => ({
      apiKey: '   ',
      model: 'gemini-4-hydrogen',
      thinkingLevel: 'low',
    }));

    const hybrid = createHybridOrchestrator({
      localPlanner: new LocalConstraintPlanner(),
      geminiAgent,
      isLiveEnabled: () => true,
    });

    const engine = new SimulationEngine({ orchestrator: hybrid });
    const trace = await engine.sendOwnerUtterance('Set AC to 26C');

    expect(trace.engine).toBe('local');
    expect(trace.fallbackFromGemini).toBe(true);
    expect(trace.errorCode).toBe('API_KEY_MISSING');
    expect(engine.bus.getNode('ac-01')!.getSnapshot().sensors.target_temp_c).toBe(26);
  });

  it('defaults to gemini-4-hydrogen and forwards locale rule into systemInstruction', async () => {
    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-4-hydrogen');
    let capturedSystem = '';
    const agent = new GeminiToolAgent(
      () => ({
        apiKey: 'test-key',
        model: DEFAULT_GEMINI_MODEL,
        thinkingLevel: 'low',
      }),
      () => ({
        models: {
          generateContent: async ({ config }) => {
            capturedSystem = config?.systemInstruction ?? '';
            return {
              candidates: [{ content: { role: 'model', parts: [{ text: '完了しました。' }] } }],
            };
          },
        },
      })
    );

    const engineJa = new SimulationEngine({ orchestrator: agent, locale: 'ja' });
    await engineJa.sendOwnerUtterance('今の状態をまとめて');
    expect(capturedSystem).toContain('Japanese');
  });
});
