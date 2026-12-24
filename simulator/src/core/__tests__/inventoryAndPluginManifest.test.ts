// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../index';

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
});
