// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulationEngine';
import { APPLIANCE_SLOTS, getDockChargeLogicalPos } from '../floorplan';

describe('Physical guards (PREP_REQUIRED / PHYSICAL_LOCK) & RobotBody', () => {
  it('enforces NACK: PREP_REQUIRED on oven-01 until robot completes physical prep', () => {
    const engine = new SimulationEngine();
    // Initial oven-01 has prepReady = false
    const denied = engine.dispatchManualCommand('oven-01', 'mw_500w');
    expect(denied.status).toBe('NACK');
    expect(denied.rejectionCode).toBe('PREP_REQUIRED');
    expect(denied.requiredActions?.length).toBeGreaterThan(0);
    expect(engine.bus.getNode('oven-01')!.getSnapshot().modeId).toBe('idle');

    // Enqueue robot prep task and advance simulation until completed
    engine.robot.enqueueTask({
      type: 'prep_appliance',
      targetRoom: 'kitchen',
      targetPos: APPLIANCE_SLOTS['oven-01'].standPos,
      targetApplianceId: 'oven-01',
      durationMin: 1.5,
      priority: 'high',
      description: 'Load dish into oven',
    });

    for (let i = 0; i < 40; i++) {
      engine.step(10); // 400 sec total
    }

    expect(engine.bus.getNode('oven-01')!.isPrepReady()).toBe(true);
    const allowed = engine.dispatchManualCommand('oven-01', 'mw_500w');
    expect(allowed.status).toBe('ACK');
    expect(engine.bus.getNode('oven-01')!.getSnapshot().modeId).toBe('mw_500w');
  });

  it('enforces exclusive dual-hand locking (second task queues until first completes)', () => {
    const engine = new SimulationEngine();
    engine.robot.enqueueTask({
      type: 'household_chore',
      targetRoom: 'kitchen',
      targetPos: { x: 74, y: 19 },
      durationMin: 2,
      description: 'First chore',
    });
    engine.robot.enqueueTask({
      type: 'household_chore',
      targetRoom: 'living',
      targetPos: { x: 20, y: 16 },
      durationMin: 2,
      description: 'Second chore',
    });

    const state = engine.robot.getState();
    expect(state.activeTask?.description).toBe('First chore');
    expect(state.taskQueue).toHaveLength(1);
    expect(state.taskQueue[0].description).toBe('Second chore');
    expect(state.handsState).toBe('moving');

    // Advance enough for both tasks to complete
    for (let i = 0; i < 60; i++) engine.step(10);
    const done = engine.robot.getState();
    expect(done.completedTasksCount).toBe(2);
    expect(done.handsState).toBe('free');
  });

  it('drains battery during work and recharges at butler-dock-01', () => {
    const engine = new SimulationEngine();
    const startSoc = engine.robot.getState().batterySocPct;

    engine.robot.enqueueTask({
      type: 'charge_at_dock',
      targetRoom: 'hallway',
      targetApplianceId: 'butler-dock-01',
      durationMin: 10,
      description: 'Dock for fast charge',
    });
    engine.dispatchManualCommand('butler-dock-01', 'fast_charge');

    // Walk toward dock (battery drains while walking before docking)
    for (let i = 0; i < 6; i++) engine.step(10);
    const walkingSoc = engine.robot.getState().batterySocPct;
    expect(walkingSoc).toBeLessThan(startSoc);

    // Finish walking to dock
    for (let i = 0; i < 12; i++) engine.step(10);
    const arrivedSoc = engine.robot.getState().batterySocPct;
    const dockAnchor = getDockChargeLogicalPos();
    expect(APPLIANCE_SLOTS['butler-dock-01'].pos).toEqual(dockAnchor);
    expect(APPLIANCE_SLOTS['butler-dock-01'].standPos).toEqual(dockAnchor);
    expect(engine.robot.getState().isDocked).toBe(true);
    expect(engine.robot.getState().pos).toEqual(dockAnchor);

    // Charge at 1.8%/min for 5 minutes
    for (let i = 0; i < 30; i++) engine.step(10);
    const chargedSoc = engine.robot.getState().batterySocPct;
    expect(chargedSoc).toBeGreaterThan(arrivedSoc + 5);
  });

  it('enforces PHYSICAL_LOCK in boiling/steaming while allowing changes during soaking', () => {
    const engine = new SimulationEngine();
    // Initially in soaking -> modifiable
    const soakRes = engine.dispatchManualCommand('rice-cooker-01', 'rapid');
    expect(soakRes.status).toBe('ACK');

    // Force boiling phase -> locked
    engine.forceApplianceState('rice-cooker-01', { modeId: 'normal', phase: 'boiling', remainingSec: 900, prepReady: true });
    const boilCancel = engine.dispatchManualCommand('rice-cooker-01', 'idle');
    expect(boilCancel.status).toBe('NACK');
    expect(boilCancel.rejectionCode).toBe('PHYSICAL_LOCK');
    expect(boilCancel.lockCode).toBe('PRESSURIZED_VESSEL_LOCK');

    // Force steaming phase -> locked
    engine.forceApplianceState('rice-cooker-01', { modeId: 'normal', phase: 'steaming', remainingSec: 600, prepReady: true });
    const steamCancel = engine.dispatchManualCommand('rice-cooker-01', 'idle');
    expect(steamCancel.status).toBe('NACK');
    expect(steamCancel.rejectionCode).toBe('PHYSICAL_LOCK');
    expect(steamCancel.lockCode).toBe('THERMAL_QUALITY_LOCK');
  });
});
