// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import {
  BUILTIN_REFERENCE_PROFILES,
  SimulationEngine,
  getProfileChaosDropTargetW,
  getProfilePowerSliderMinW,
  getReferenceProfile,
} from '../index';

describe('Multi-profile regional coordination (jp-100v-30a / eu-230v-16a / us-120v-dr)', () => {
  for (const profile of BUILTIN_REFERENCE_PROFILES) {
    describe(`Profile: ${profile.profile_id} (${profile.grid.nominal_voltage_v}V / ${profile.billing.currency})`, () => {
      it('initializes manifests, power budget, and currency from the active profile', () => {
        const engine = new SimulationEngine({ profile });
        const snap = engine.getSnapshot();

        expect(snap.profile.profile_id).toBe(profile.profile_id);
        expect(snap.powerBudget.breakerHardLimitW).toBe(profile.power_budget.breaker_hard_limit_w);
        expect(snap.powerBudget.availablePowerBudgetW).toBe(
          profile.power_budget.available_power_budget_w
        );
        expect(snap.powerBudget.source).toBe(profile.power_budget.source);
        expect(snap.mcp.budget.currency).toBe(profile.billing.currency);
        expect(getProfilePowerSliderMinW(profile)).toBeLessThan(
          profile.power_budget.breaker_hard_limit_w
        );

        for (const node of engine.bus.getAllNodes()) {
          expect(node.manifest.ratedVoltageV).toBe(profile.grid.nominal_voltage_v);
          expect(node.manifest.ratedFrequencyHz).toBe(profile.grid.frequency_hz);
          expect(node.manifest.deterministicGuards.breaker_hard_limit_w).toBe(
            profile.power_budget.breaker_hard_limit_w
          );
        }
      });

      it('enforces FAST_GATE_REFLEX (HOLD_FOR_BUDGET), BUDGET_DROP_CURTAILMENT, and PHYSICAL_LOCK', () => {
        const engine = new SimulationEngine({ profile });

        // Stack active loads across dock + AC + rice cooker boiling lock
        engine.forceApplianceState('butler-dock-01', { modeId: 'wireless_boost' }); // 1800W (p=10)
        engine.forceApplianceState('ac-01', { modeId: 'power_cool' }); // 1150W (p=20)
        engine.forceApplianceState('rice-cooker-01', {
          modeId: 'normal',
          phase: 'boiling',
          remainingSec: 900,
          prepReady: true,
        }); // 1210W (p=90, PHYSICAL_LOCK)
        engine.forceApplianceState('oven-01', { modeId: 'idle', prepReady: true });

        // 1. NACK: PHYSICAL_LOCK must reject interrupting rice cooker during boiling
        const lockRes = engine.dispatchManualCommand('rice-cooker-01', 'idle');
        expect(lockRes.status).toBe('NACK');
        expect(lockRes.rejectionCode).toBe('PHYSICAL_LOCK');

        // 2. FAST_GATE_REFLEX: HOLD_FOR_BUDGET when adding 1400W oven exceeds availablePowerBudgetW
        const holdRes = engine.dispatchManualCommand('oven-01', 'mw_1000w');
        expect(holdRes.status).toBe('HOLD');
        expect(holdRes.rejectionCode).toBe('HOLD_FOR_BUDGET');
        expect(holdRes.packets.some((p) => p.packet_type === 'FAST_GATE_REFLEX')).toBe(true);

        // 3. BUDGET_DROP_CURTAILMENT to profile chaos drop target curtails modifiable loads in priority order
        //    and NEVER curtails PHYSICAL_LOCK rice cooker
        const dropTargetW = getProfileChaosDropTargetW(profile);
        const { curtailment } = engine.setAvailablePowerBudget(dropTargetW, 'demand_response');
        expect(curtailment.curtailed.length).toBeGreaterThanOrEqual(2);
        expect(curtailment.curtailed[0].applianceId).toBe('butler-dock-01');
        expect(curtailment.skippedLocked).toContain('rice-cooker-01');
        expect(engine.bus.getNode('rice-cooker-01')!.getSnapshot().phase).toBe('boiling');
        expect(engine.bus.getNode('rice-cooker-01')!.getSnapshot().modifiable).toBe(false);
        expect(engine.bus.getTotalPowerW()).toBeLessThanOrEqual(dropTargetW);
      });
    });
  }

  it('switches profiles live via setReferenceProfile without corrupting bus state or manifests', () => {
    const engine = new SimulationEngine();
    expect(engine.getSnapshot().profile.profile_id).toBe('jp-100v-30a');
    expect(engine.getSnapshot().mcp.budget.currency).toBe('JPY');

    const eu = getReferenceProfile('eu-230v-16a')!;
    engine.setReferenceProfile(eu);
    expect(engine.getSnapshot().profile.profile_id).toBe('eu-230v-16a');
    expect(engine.getSnapshot().powerBudget.breakerHardLimitW).toBe(3680);
    expect(engine.getSnapshot().powerBudget.availablePowerBudgetW).toBe(3680);
    expect(engine.getSnapshot().mcp.budget.currency).toBe('EUR');
    expect(engine.bus.getNode('ac-01')!.manifest.ratedVoltageV).toBe(230);

    const us = getReferenceProfile('us-120v-dr')!;
    engine.setReferenceProfile(us);
    expect(engine.getSnapshot().profile.profile_id).toBe('us-120v-dr');
    expect(engine.getSnapshot().powerBudget.breakerHardLimitW).toBe(4800);
    expect(engine.getSnapshot().powerBudget.availablePowerBudgetW).toBe(3600);
    expect(engine.getSnapshot().powerBudget.source).toBe('demand_response');
    expect(engine.getSnapshot().mcp.budget.currency).toBe('USD');
    expect(engine.bus.getNode('ac-01')!.manifest.ratedVoltageV).toBe(120);
  });
});
