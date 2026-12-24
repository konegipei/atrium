// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../index';

describe('VacuumBody Stigmergy loop (OBSTACLE_FOUND -> detour -> clear -> revisit)', () => {
  it('detects floor obstacle, detours non-blocking, and revisits after Butler Robot clears it', async () => {
    const engine = new SimulationEngine();
    // Place cable obstacle near living room patrol center (29, 24)
    const obstacle = engine.dropObstacle({ x: 30, y: 24 }, 'charging_cable');

    // Start quiet vacuum cleaning (robot is already dispatched to clear cable via OBSTACLE_FOUND,
    // so let's also verify direct vacuum encounter & RESUMING_UNCLEANED_AREA!)
    engine.dispatchManualCommand('robo-vac-01', 'vacuum_quiet');

    // Run vacuum ticks directly against an uncleared obstacle first
    const vacEvents = engine.vacuum.tick(15 * 3600 + 60, 120, 'vacuum_quiet', 'cleaning', [
      { ...obstacle, cleared: false },
    ]);
    expect(vacEvents.some((p) => p.payload.event === 'OBSTACLE_FOUND')).toBe(true);
    expect(engine.vacuum.getState().uncleanedRooms).toContain('living');

    // Now advance simulation so Butler Robot clears the obstacle and emits OBSTACLE_CLEARED
    let resumedLiving = false;
    for (let i = 0; i < 40; i++) {
      engine.step(10);
      await engine.waitForIdle();
      const pkts = engine.getSnapshot().packets;
      if (pkts.some((p) => p.payload.event === 'RESUMING_UNCLEANED_AREA' && p.payload.room === 'living')) {
        resumedLiving = true;
        break;
      }
    }

    expect(resumedLiving).toBe(true);
    expect(engine.getSnapshot().obstacles.find((o) => o.id === obstacle.id)?.cleared).toBe(true);
    expect(engine.vacuum.getState().uncleanedRooms).not.toContain('living');
  });
});
