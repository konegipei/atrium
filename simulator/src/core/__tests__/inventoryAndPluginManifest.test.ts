// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GEMINI_MODEL,
  GeminiToolAgent,
  GenAiClientLike,
  LocalConstraintPlanner,
  SimulationEngine,
  createHybridOrchestrator,
} from '../index';

describe('Modality-agnostic inventory CRUD, MCP updates, and custom manifest plugin API', () => {
  it('supports CRUD with sensing_source normalization, partial_freeze shelf-life extension, and INVENTORY_CHANGED wake', async () => {
    const engine = new SimulationEngine({ locale: 'ja' });

    const added = engine.addInventoryItem({
      name: 'Salmon Fillet',
      amount: '2 cuts',
      expiry_days: 2,
      zone: 'switch_room',
      sensing_source: 'vision_ai' as never,
    });
    expect(added.sensing_source).toBe('vision_camera');

    const added2 = engine.addInventoryItem({
      name: 'Soy Milk',
      amount: '1L',
      expiry_days: 5,
      zone: 'main_room',
      sensing_source: 'purchase_sync' as never,
    });
    expect(added2.sensing_source).toBe('purchase_history');

    // Sync check on fridge-01 sensors
    expect(
      (engine.bus.getNode('fridge-01')!.getSnapshot().sensors.inventory ?? []).some(
        (i) => i.item_id === added.item_id
      )
    ).toBe(true);

    // Partial freeze extends switch_room expiry to >= 7 days
    engine.dispatchManualCommand('fridge-01', 'partial_freeze');
    expect(
      engine.getSnapshot().mcp.inventory.find((i) => i.item_id === added.item_id)!.expiry_days
    ).toBeGreaterThanOrEqual(7);

    // Advance expiry slowly under partial_freeze (0.25x for switch_room vs 1.0x for main_room)
    engine.advanceInventoryExpiry(2);
    expect(
      engine.getSnapshot().mcp.inventory.find((i) => i.item_id === added.item_id)!.expiry_days
    ).toBe(6.5);
    expect(
      engine.getSnapshot().mcp.inventory.find((i) => i.item_id === added2.item_id)!.expiry_days
    ).toBe(3);

    // Removing an item triggers INVENTORY_CHANGED and wakes System 2 in Japanese locale
    engine.removeInventoryItem(added2.item_id);
    await engine.waitForIdle();
    const latestTrace = engine.getSnapshot().traces[0];
    expect(latestTrace.thoughtText).toContain('INVENTORY_CHANGED');
    expect(latestTrace.thoughtText).toMatch(/[\u3040-\u30ff\u4e00-\u9faf]/);
  });

  it('validates and registers custom spec/v0.1 SDK_MANIFEST plugin nodes onto the Fast Gate bus', () => {
    const engine = new SimulationEngine();

    // Malformed manifest rejected cleanly
    const bad = engine.registerCustomAppliance({ packet_type: 'INVALID' });
    expect(bad.ok).toBe(false);

    // Valid wire-format spec/v0.1 manifest (dishwasher)
    const valid = engine.registerCustomAppliance({
      protocol: 'atrium/v0.1',
      packet_type: 'SDK_MANIFEST',
      sdk_version: '2.2.0-edge',
      device_uri: 'sdk://appliance/dishwasher-01',
      implementation_mode: 'native_sdk',
      identity: {
        category: 'heat_pump_drum_washer_dryer',
        reference_class: 'built_in_dishwasher',
        reference_model: 'Generic Built-in Dishwasher',
        tier: 1,
        location: 'kitchen',
        rated_voltage_v: 100,
        rated_frequency_hz: '50/60',
        max_rated_power_w: 1100,
        standby_power_w: 1,
        edge_reflex_latency_ms: 8,
      },
      physical_io_requirements: {
        requires_human_or_robot_prep: true,
        prep_duration_min: 1.5,
        prep_actions: ['Load dirty dishes and detergent'],
        notes: 'Custom plugin node.',
      },
      operating_modes: [
        { mode_id: 'idle', label: 'Idle', total_duration_min: 0, peak_power_w: 0 },
        { mode_id: 'eco_wash', label: 'Eco Wash', total_duration_min: 45, peak_power_w: 900 },
      ],
      deterministic_guards: {
        fast_gate_enabled: true,
        breaker_hard_limit_w: 3000,
        curtailment_priority: 35,
        curtailment_fallback_mode: 'idle',
        physical_locks: [],
      },
      telemetry_schema: {},
    });

    expect(valid.ok).toBe(true);
    expect(engine.getSnapshot().appliances['dishwasher-01']).toBeDefined();

    // Enforces PREP_REQUIRED through the single-gate M2MBus
    const prepDeny = engine.dispatchManualCommand('dishwasher-01', 'eco_wash');
    expect(prepDeny.status).toBe('NACK');
    expect(prepDeny.rejectionCode).toBe('PREP_REQUIRED');
  });

  it('ships 34 generic default items across all 4 zones and 5 sensing sources with 3-day meal plan', () => {
    const engineEn = new SimulationEngine({ locale: 'en' });
    const { inventory, mealPlan } = engineEn.getSnapshot().mcp;

    expect(inventory).toHaveLength(34);
    expect(mealPlan).toHaveLength(3);

    const zones = new Set(inventory.map((i) => i.zone));
    expect(zones).toEqual(new Set(['switch_room', 'veg_room', 'main_room', 'freezer']));

    const sources = new Set(inventory.map((i) => i.sensing_source));
    expect(sources).toEqual(
      new Set(['vision_camera', 'weight_sensor', 'rfid', 'purchase_history', 'multimodal'])
    );

    const vendorTerms = /\b(panasonic|hitachi|toshiba|sharp|daikin|mitsubishi|sony|samsung|lg|dyson|roborock|roomba|bistro|zoujirushi|zojirushi|tiger|ajinomoto|kikkoman|mizkan|meiji|morinaga|snow brand)\b/i;
    for (const item of inventory) {
      expect(item.name).not.toMatch(vendorTerms);
    }
  });

  it('localizes untouched default inventory & meal plan on locale switch while preserving custom items', () => {
    const engine = new SimulationEngine({ locale: 'en' });
    expect(engine.getSnapshot().mcp.inventory.find((i) => i.item_id === 'inv-001')?.name).toBe(
      'Chicken Thigh'
    );

    const custom = engine.addInventoryItem({
      name: 'Homemade Pickles',
      amount: '1 jar',
      expiry_days: 10,
      zone: 'main_room',
      sensing_source: 'vision_camera',
    });

    engine.updateInventoryItem('inv-002', { name: 'Wild Salmon Special' });

    engine.setLocale('ja');
    const jaMcp = engine.getSnapshot().mcp;
    expect(jaMcp.inventory.find((i) => i.item_id === 'inv-001')?.name).toBe('鶏もも肉');
    expect(jaMcp.inventory.find((i) => i.item_id === 'inv-002')?.name).toBe('Wild Salmon Special');
    expect(jaMcp.inventory.find((i) => i.item_id === custom.item_id)?.name).toBe('Homemade Pickles');
    expect(jaMcp.mealPlan[0].day).toBe('今日（夕食）');

    engine.setLocale('en');
    const enMcp = engine.getSnapshot().mcp;
    expect(enMcp.inventory.find((i) => i.item_id === 'inv-001')?.name).toBe('Chicken Thigh');
    expect(enMcp.mealPlan[0].day).toBe('Today (Dinner)');
  });

  it('rebuilds balanced 3-day meal plan from owner utterances in JA and EN without breaking Silent Butler', async () => {
    const engineJa = new SimulationEngine({ locale: 'ja' });
    const traceJa = await engineJa.sendOwnerUtterance('冷蔵庫の在庫で献立を作って');
    expect(traceJa.ownerReply).toBeNull();
    expect(engineJa.getSnapshot().mcp.mealPlan).toHaveLength(3);
    expect(engineJa.getSnapshot().mcp.mealPlan[0].status).toBe('modified');
    expect(engineJa.getSnapshot().mcp.mealPlan[0].menu).toContain('鶏もも肉');
    expect(engineJa.getSnapshot().mcp.mealPlan[0].menu).toContain('もやし');

    const engineEn = new SimulationEngine({ locale: 'en' });
    const traceEn = await engineEn.sendOwnerUtterance('Create a meal plan from the fridge');
    expect(traceEn.ownerReply).toBeNull();
    expect(engineEn.getSnapshot().mcp.mealPlan).toHaveLength(3);
    expect(engineEn.getSnapshot().mcp.mealPlan[0].status).toBe('modified');
    expect(engineEn.getSnapshot().mcp.mealPlan[0].menu).toContain('Chicken Thigh');
    expect(engineEn.getSnapshot().mcp.mealPlan[0].menu).toContain('Bean Sprouts');
  });

  it('routes INVENTORY_CHANGED to local planner in LIVE mode while using Gemini for explicit MEAL_PLAN_REQUESTED in active locale', async () => {
    let geminiCallCount = 0;
    let capturedSystem = '';
    let capturedUserPayload = '';

    const mockClient: GenAiClientLike = {
      models: {
        generateContent: async ({ contents, config }) => {
          geminiCallCount += 1;
          capturedSystem = config?.systemInstruction ?? '';
          const firstUser = contents.find((c) => c.role === 'user');
          if (!capturedUserPayload) {
            capturedUserPayload = firstUser?.parts?.[0]?.text ?? '';
          }

          if (geminiCallCount === 1) {
            return {
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [
                      {
                        functionCall: {
                          name: 'update_household_context',
                          args: {
                            meal_plan: [
                              {
                                day: '今日（夕食）',
                                menu: '鶏もも肉ともやしの照り焼き',
                                ingredients: ['鶏もも肉 350g', 'もやし 1袋'],
                                status: 'modified',
                              },
                              {
                                day: '明日（夕食）',
                                menu: '生鮭とほうれん草のクリーム煮',
                                ingredients: ['生鮭切り身 2切れ', 'ほうれん草 1束'],
                                status: 'modified',
                              },
                              {
                                day: '明後日（夕食）',
                                menu: '豚こまとキャベツの回鍋肉風',
                                ingredients: ['豚こま切れ肉 300g', 'キャベツ 1/2玉'],
                                status: 'modified',
                              },
                            ],
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            };
          }

          return {
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [{ text: '日本語で3日分の献立を再編成しました。' }],
                },
              },
            ],
          };
        },
      },
    };

    const geminiAgent = new GeminiToolAgent(
      () => ({
        apiKey: 'mock-memory-key',
        model: DEFAULT_GEMINI_MODEL,
        thinkingLevel: 'low',
      }),
      () => mockClient
    );

    const hybrid = createHybridOrchestrator({
      localPlanner: new LocalConstraintPlanner(),
      geminiAgent,
      isLiveEnabled: () => true,
    });

    const engine = new SimulationEngine({ orchestrator: hybrid, locale: 'ja' });

    // Rapid inventory mutations must NOT trigger Gemini API calls
    engine.removeInventoryItem('inv-034');
    await engine.waitForIdle();
    engine.advanceInventoryExpiry(1);
    await engine.waitForIdle();
    expect(geminiCallCount).toBe(0);
    expect(engine.getSnapshot().traces[0].engine).toBe('local');

    // Explicit Replan action MUST trigger Gemini API with JA locale rule
    await engine.requestMealPlanUpdate();
    expect(geminiCallCount).toBeGreaterThanOrEqual(1);
    expect(capturedSystem).toContain('Japanese');
    expect(capturedSystem).toContain('meal_plan');
    expect(JSON.parse(capturedUserPayload).ui_locale).toBe('ja');

    const latest = engine.getSnapshot().traces[0];
    expect(latest.engine).toBe('gemini');
    expect(engine.getSnapshot().mcp.mealPlan[0].menu).toBe('鶏もも肉ともやしの照り焼き');
  });
});
