// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import {
  ALL_BUILTIN_APPLIANCE_IDS,
  ALL_BUILTIN_MANIFESTS,
  APPLIANCE_SLOTS,
  SimulationEngine,
} from '../index';

describe('All 11 built-in appliances, guards, and curtailment ordering', () => {
  it('instantiates all 11 built-in nodes aligned with floorplan slots and zero vendor trademarks', () => {
    const engine = new SimulationEngine();
    const snap = engine.getSnapshot();
    expect(ALL_BUILTIN_APPLIANCE_IDS).toHaveLength(11);

    const vendorTerms = /\b(panasonic|hitachi|toshiba|sharp|daikin|mitsubishi|sony|samsung|lg|dyson|roborock|roomba|bistro|zoujirushi|zojirushi|tiger)\b/i;

    for (const id of ALL_BUILTIN_APPLIANCE_IDS) {
      expect(snap.appliances[id]).toBeDefined();
      expect(APPLIANCE_SLOTS[id]).toBeDefined();
      const manifest = ALL_BUILTIN_MANIFESTS[id];
      expect(manifest.room).toBe(APPLIANCE_SLOTS[id].room);
      expect(manifest.referenceModel).not.toMatch(vendorTerms);
      expect(manifest.name).not.toMatch(vendorTerms);
    }
  });

  it('enforces washer-01 PREP_REQUIRED, DOOR_WATER_LOCK, and HIGH_TEMP_DOOR_LOCK', () => {
    const engine = new SimulationEngine();
    // Prep required
    const denied = engine.dispatchManualCommand('washer-01', 'standard_wash');
    expect(denied.status).toBe('NACK');
    expect(denied.rejectionCode).toBe('PREP_REQUIRED');

    // Ready -> start wash_and_dry
    engine.forceApplianceState('washer-01', { modeId: 'wash_and_dry', phase: 'spinning', prepReady: true });
    const lockSpin = engine.dispatchManualCommand('washer-01', 'idle');
    expect(lockSpin.status).toBe('NACK');
    expect(lockSpin.rejectionCode).toBe('PHYSICAL_LOCK');
    expect(lockSpin.lockCode).toBe('DOOR_WATER_LOCK');

    engine.forceApplianceState('washer-01', { modeId: 'wash_and_dry', phase: 'drying', prepReady: true });
    const lockDry = engine.dispatchManualCommand('washer-01', 'idle');
    expect(lockDry.status).toBe('NACK');
    expect(lockDry.rejectionCode).toBe('PHYSICAL_LOCK');
    expect(lockDry.lockCode).toBe('HIGH_TEMP_DOOR_LOCK');
  });

  it('chooses soak_wash vs wash_and_dry on heavy dirt depending on guests/robot context', async () => {
    const engineSaving = new SimulationEngine();
    engineSaving.forceApplianceState('washer-01', { modeId: 'idle', prepReady: true });
    engineSaving.updateBudget({ savingPriority: true });
    engineSaving.updateSchedule({ hasGuests: false });
    await engineSaving.sendOwnerUtterance('Muddy laundry heavy dirt wash');
    expect(engineSaving.bus.getNode('washer-01')!.getSnapshot().modeId).toBe('soak_wash');

    const engineGuest = new SimulationEngine();
    engineGuest.forceApplianceState('washer-01', { modeId: 'idle', prepReady: true });
    engineGuest.updateSchedule({ hasGuests: true });
    await engineGuest.sendOwnerUtterance('Muddy laundry heavy dirt wash');
    expect(engineGuest.bus.getNode('washer-01')!.getSnapshot().modeId).toBe('wash_and_dry');
  });

  it('enforces kettle-01 PREP_REQUIRED and BOILING_WATER_LOCK', () => {
    const engine = new SimulationEngine();
    const denied = engine.dispatchManualCommand('kettle-01', 'boil');
    expect(denied.status).toBe('NACK');
    expect(denied.rejectionCode).toBe('PREP_REQUIRED');

    engine.forceApplianceState('kettle-01', { modeId: 'boil', phase: 'boiling', prepReady: true });
    const locked = engine.dispatchManualCommand('kettle-01', 'idle');
    expect(locked.status).toBe('NACK');
    expect(locked.rejectionCode).toBe('PHYSICAL_LOCK');
    expect(locked.lockCode).toBe('BOILING_WATER_LOCK');
  });

  it('curtails 11-node loads in ascending curtailment_priority while skipping PHYSICAL_LOCK nodes', () => {
    const engine = new SimulationEngine();
    engine.bus.setBreakerHardLimit(4500, 18 * 3600);
    engine.bus.setPowerBudget(4500, 'static_contract', 18 * 3600);

    // Activate broad mix of modifiable and locked loads
    engine.forceApplianceState('butler-dock-01', { modeId: 'fast_charge' }); // p=10, 1200W
    engine.forceApplianceState('tv-01', { modeId: 'on' }); // p=15, 120W
    engine.forceApplianceState('ac-01', { modeId: 'stable_cool' }); // p=20, 420W
    engine.forceApplianceState('fridge-01', { modeId: 'normal_cooling' }); // p=30, 95W
    engine.forceApplianceState('oven-01', { modeId: 'mw_500w', prepReady: true }); // p=40, 750W
    engine.forceApplianceState('rice-cooker-01', { modeId: 'normal', phase: 'boiling', prepReady: true }); // p=90, 1210W LOCK
    engine.forceApplianceState('kettle-01', { modeId: 'boil', phase: 'boiling', prepReady: true }); // p=70, 1200W LOCK

    const { curtailment } = engine.setAvailablePowerBudget(2600, 'demand_response');
    const order = curtailment.curtailed.map((c) => c.priority);

    // Two-pass curtailment: Pass 1 (to fallback modes) is strictly ascending,
    // and Pass 2 (to idle if still over budget) is also strictly ascending.
    const pass1 = curtailment.curtailed.filter((c) => c.toMode !== 'idle' || c.applianceId === 'tv-01' || c.applianceId === 'oven-01');
    const pass2 = curtailment.curtailed.filter((c) => !pass1.includes(c));
    for (const seq of [pass1, pass2]) {
      for (let i = 1; i < seq.length; i++) {
        expect(seq[i].priority).toBeGreaterThanOrEqual(seq[i - 1].priority);
      }
    }
    expect(order[0]).toBe(10); // dock first
    expect(order).toContain(15); // tv second
    expect(curtailment.skippedLocked).toContain('rice-cooker-01');
    expect(curtailment.skippedLocked).toContain('kettle-01');
    expect(engine.bus.getNode('rice-cooker-01')!.getSnapshot().currentPowerW).toBe(1210);
    expect(engine.bus.getNode('kettle-01')!.getSnapshot().currentPowerW).toBe(1200);
    expect(engine.bus.getTotalPowerW()).toBeLessThanOrEqual(2600);
  });
});
