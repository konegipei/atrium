// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulationEngine';
import { sanitizeSilentButlerReply } from '../localPlanner';

describe('LocalConstraintPlanner (Zero-Key System 2) & Chaos scenarios', () => {
  it('solves multi-goal composite prompts simultaneously without regex short-circuiting', async () => {
    const engine = new SimulationEngine();
    // Prep oven so we can see direct heating + AC climate adjustment in one composite request
    engine.forceApplianceState('oven-01', { modeId: 'idle', prepReady: true });

    const trace = await engine.sendOwnerUtterance(
      '18時に帰宅するからエアコン23度にして、お弁当もレンジで温めて'
    );

    expect(trace.engine).toBe('local');
    expect(trace.ownerReply).toBeNull(); // Silent Butler principle
    expect(engine.getSnapshot().mcp.schedule.expectedReturnTime).toBe('18:00');
    expect(engine.bus.getNode('ac-01')!.getSnapshot().sensors.target_temp_c).toBe(23);
    expect(engine.bus.getNode('oven-01')!.getSnapshot().modeId).not.toBe('idle');
    expect(engine.bus.getTotalPowerW()).toBeLessThanOrEqual(3000);
  });

  it('auto-dispatches robot prep on NACK: PREP_REQUIRED and starts oven after ROBOT_PREP_COMPLETED', async () => {
    const engine = new SimulationEngine();
    expect(engine.bus.getNode('oven-01')!.isPrepReady()).toBe(false);

    const trace = await engine.sendOwnerUtterance('Please reheat bento in microwave');
    expect(trace.ownerReply).toBeNull();
    expect(engine.robot.getState().activeTask?.type).toBe('prep_appliance');
    expect(engine.getSnapshot().mcp.eventWatches.some((w) => w.conditionEvent === 'ROBOT_PREP_COMPLETED')).toBe(true);

    // Advance simulation until robot walks to kitchen, finishes loading, and auto-starts oven
    let ovenStarted = false;
    for (let i = 0; i < 30; i++) {
      engine.step(10);
      await engine.waitForIdle();
      if (engine.bus.getNode('oven-01')!.getSnapshot().modeId === 'mw_1000w') {
        ovenStarted = true;
        break;
      }
    }

    expect(ovenStarted).toBe(true);
    expect(engine.bus.getNode('oven-01')!.isPrepReady()).toBe(true);
  });

  it('keeps total load <= 1800W when budget drops mid-operation from 3000W to 1800W', async () => {
    const engine = new SimulationEngine();
    engine.forceApplianceState('butler-dock-01', { modeId: 'fast_charge' });
    engine.forceApplianceState('ac-01', { modeId: 'stable_cool' });
    engine.forceApplianceState('oven-01', { modeId: 'mw_500w', prepReady: true });
    // 11-node total: dock(1200) + ac(420) + oven(750) + rice_soak(18) + vac_charge(85) + fridge(95) + light_eco(40) + water_heater(2) = 2610W
    expect(engine.bus.getTotalPowerW()).toBe(2610);

    engine.setAvailablePowerBudget(1800, 'demand_response');
    await engine.waitForIdle();

    expect(engine.bus.getTotalPowerW()).toBeLessThanOrEqual(1800);
    expect(engine.getSnapshot().packets.some((p) => p.payload.action === 'BUDGET_DROP_CURTAILMENT')).toBe(true);
    expect(engine.getSnapshot().traces.length).toBeGreaterThan(0);
  });

  it('schedules post-cook rice freezing task when cancel hits PHYSICAL_LOCK (JA & EN)', async () => {
    const engine = new SimulationEngine();
    engine.forceApplianceState('rice-cooker-01', {
      modeId: 'normal',
      phase: 'boiling',
      remainingSec: 60,
      prepReady: true,
    });

    const trace = await engine.sendOwnerUtterance('今日やっぱり夜ご飯いらない！');
    expect(trace.ownerReply).toBeNull();
    expect(engine.bus.getNode('rice-cooker-01')!.getSnapshot().phase).toBe('boiling');
    expect(
      engine.getSnapshot().mcp.eventWatches.some((w) => w.conditionEvent === 'COOKING_COMPLETED')
    ).toBe(true);

    const engineEn = new SimulationEngine({ locale: 'en' });
    engineEn.forceApplianceState('rice-cooker-01', {
      modeId: 'normal',
      phase: 'boiling',
      remainingSec: 60,
      prepReady: true,
    });
    const traceEn = await engineEn.sendOwnerUtterance('Skip dinner tonight');
    expect(traceEn.ownerReply).toBeNull();
    expect(engineEn.bus.getNode('rice-cooker-01')!.getSnapshot().phase).toBe('boiling');
    expect(
      engineEn.getSnapshot().mcp.eventWatches.some((w) => w.conditionEvent === 'COOKING_COMPLETED')
    ).toBe(true);
    expect(traceEn.thoughtText).toContain('PHYSICAL_LOCK');
  });

  it('enforces Silent Butler invariant: directives return null; queries return factual text without confirmations', async () => {
    const engine = new SimulationEngine();
    const directiveTrace = await engine.sendOwnerUtterance('Set AC to 24C');
    expect(directiveTrace.ownerReply).toBeNull();

    const queryTrace = await engine.sendOwnerUtterance('What is the current power budget?');
    expect(queryTrace.ownerReply).toBeTruthy();
    expect(queryTrace.ownerReply).toContain('3000W');
    expect(queryTrace.ownerReply).not.toMatch(/(よろしいでしょうか|しますか|shall i|would you like|may i)/i);

    expect(sanitizeSilentButlerReply('Load is 438W. Shall I turn off the AC?')).toBe('Load is 438W.');
  });

  it('autonomously wakes System 2 when soaking -> boiling phase jump triggers BUDGET_DROP_CURTAILMENT', async () => {
    const engine = new SimulationEngine({ initialBudgetW: 2000 });
    engine.forceApplianceState('butler-dock-01', { modeId: 'fast_charge' });
    engine.forceApplianceState('ac-01', { modeId: 'stable_cool' });
    engine.forceApplianceState('rice-cooker-01', {
      modeId: 'normal',
      phase: 'soaking',
      remainingSec: 30 * 60 + 5,
      prepReady: true,
    });

    // Advance 10 sec so rice cooker jumps soaking -> boiling and bus curtails dock autonomously
    engine.step(10);
    await engine.waitForIdle();

    expect(engine.bus.getNode('rice-cooker-01')!.getSnapshot().phase).toBe('boiling');
    expect(engine.bus.getNode('butler-dock-01')!.getSnapshot().modeId).toBe('trickle_charge');
    expect(engine.bus.getTotalPowerW()).toBeLessThanOrEqual(2000);
    const traces = engine.getSnapshot().traces;
    expect(traces.length).toBeGreaterThan(0);
    expect(
      traces.some(
        (t) =>
          t.trigger.includes('BUDGET_DROP_CURTAILMENT') ||
          t.thoughtText.includes('BUDGET_DROP_CURTAILMENT')
      )
    ).toBe(true);
  });
});
