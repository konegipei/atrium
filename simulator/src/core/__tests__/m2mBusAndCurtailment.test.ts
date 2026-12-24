// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { ApplianceNode } from '../applianceNode';
import { M2MBus } from '../m2mBus';
import { PHASE_A_MANIFESTS, createDefaultPowerBudget } from '../manifests';

function makeBus(initialBudgetW = 3000) {
  const dock = new ApplianceNode(PHASE_A_MANIFESTS['butler-dock-01'], { modeId: 'idle' });
  const ac = new ApplianceNode(PHASE_A_MANIFESTS['ac-01'], {
    modeId: 'stable_cool',
    sensors: { room_temp_c: 25.0, target_temp_c: 25.0, outdoor_temp_c: 32.0 },
  });
  const oven = new ApplianceNode(PHASE_A_MANIFESTS['oven-01'], { modeId: 'idle', prepReady: true });
  const rice = new ApplianceNode(PHASE_A_MANIFESTS['rice-cooker-01'], { modeId: 'idle', prepReady: true });

  const budget = createDefaultPowerBudget(undefined, '18:00');
  budget.availablePowerBudgetW = initialBudgetW;
  return new M2MBus([dock, ac, oven, rice], budget);
}

describe('M2MBus single-gate Fast Gate & BUDGET_DROP_CURTAILMENT', () => {
  it('blocks over-budget commands including manual operator dispatches with HOLD_FOR_BUDGET', () => {
    const bus = makeBus(2000);
    // rice boiling = 1210W, ac stable_cool = 420W, dock idle = 2W -> 1632W total
    bus.getNode('rice-cooker-01')!.forceState({ modeId: 'normal', phase: 'boiling', remainingSec: 900, prepReady: true });

    // Manual command trying to start oven 1400W -> projected 3032W > 2000W
    const res = bus.dispatchCommand({
      targetId: 'oven-01',
      modeId: 'mw_1000w',
      simTimeSec: 18 * 3600,
      sender: 'user://manual-ui',
    });

    expect(res.status).toBe('HOLD');
    expect(res.rejectionCode).toBe('HOLD_FOR_BUDGET');
    expect(res.excessW).toBe(1032);
    expect(res.packets.some((p) => p.packet_type === 'FAST_GATE_REFLEX')).toBe(true);
    expect(bus.getTotalPowerW()).toBeLessThanOrEqual(2000);
  });

  it('curtails active modifiable loads in ascending curtailment_priority order and NEVER curtails PHYSICAL_LOCK', () => {
    const bus = makeBus(3500);
    bus.setBreakerHardLimit(3500, 18 * 3600);
    bus.setPowerBudget(3500, 'static_contract', 18 * 3600);

    // Activate all 4 loads:
    // dock fast_charge (1200W, p=10), ac stable_cool (420W, p=20), oven mw_500w (750W, p=40), rice boiling (1210W, p=90 LOCKED)
    bus.getNode('butler-dock-01')!.forceState({ modeId: 'fast_charge' });
    bus.getNode('ac-01')!.forceState({ modeId: 'stable_cool' });
    bus.getNode('oven-01')!.forceState({ modeId: 'mw_500w', prepReady: true });
    bus.getNode('rice-cooker-01')!.forceState({ modeId: 'normal', phase: 'boiling', remainingSec: 900, prepReady: true });

    expect(bus.getTotalPowerW()).toBe(1200 + 420 + 750 + 1210); // 3580W

    // Drop available power budget sharply to 1900W
    const { curtailment } = bus.setPowerBudget(1900, 'demand_response', 18 * 3600 + 10);

    // Verify strict ascending priority order
    const priorities = curtailment.curtailed.map((c) => c.priority);
    expect(priorities[0]).toBe(10); // butler-dock-01 curtailed first
    expect(priorities).toContain(20); // ac-01 curtailed second
    expect(curtailment.skippedLocked).toContain('rice-cooker-01');

    // Rice cooker in boiling lock MUST remain running at 1210W!
    const riceSnap = bus.getNode('rice-cooker-01')!.getSnapshot();
    expect(riceSnap.phase).toBe('boiling');
    expect(riceSnap.modifiable).toBe(false);
    expect(riceSnap.currentPowerW).toBe(1210);

    // Total load MUST now be <= 1900W
    expect(bus.getTotalPowerW()).toBeLessThanOrEqual(1900);
    expect(
      curtailment.packets.some(
        (p) => p.packet_type === 'FAST_GATE_REFLEX' && p.payload.action === 'BUDGET_DROP_CURTAILMENT'
      )
    ).toBe(true);
  });

  it('checks Fast Gate and curtails lower-priority loads before soaking -> boiling phase jump', () => {
    const bus = makeBus(2000);
    // Start dock at fast_charge (1200W) + ac at stable_cool (420W) + rice at soaking (20W) = 1640W
    bus.getNode('butler-dock-01')!.forceState({ modeId: 'fast_charge' });
    bus.getNode('ac-01')!.forceState({ modeId: 'stable_cool' });
    bus.getNode('rice-cooker-01')!.forceState({
      modeId: 'normal',
      phase: 'soaking',
      remainingSec: 30 * 60 + 5, // 5 sec left in soaking!
      prepReady: true,
    });

    // Advance 10 sec so rice transitions soaking (20W) -> boiling (1210W, +1190W delta -> 2830W > 2000W)
    const emitted = bus.tickAll(17 * 3600, 10);

    // Minimal curtailment: shedding dock (1200W -> 300W, -900W) covers the 830W deficit,
    // so ac-01 stays comfortably at stable_cool (420W) and total = 1930W <= 2000W!
    expect(bus.getNode('butler-dock-01')!.getSnapshot().modeId).toBe('trickle_charge');
    expect(bus.getNode('ac-01')!.getSnapshot().modeId).toBe('stable_cool');
    expect(bus.getNode('rice-cooker-01')!.getSnapshot().phase).toBe('boiling');
    expect(bus.getTotalPowerW()).toBe(1930);
    expect(emitted.some((p) => p.packet_type === 'FAST_GATE_REFLEX')).toBe(true);
  });
});
