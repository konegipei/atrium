// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { getProfileChaosDropTargetW } from '@atrium-protocol/appliance-sdk';
import type { HomeM2MPacket, ReferenceProfile } from '@atrium-protocol/protocol';
import { SimulationEngine } from '../../../simulator/src/core/simulationEngine';
import type { System2Orchestrator } from '../../../simulator/src/core/localPlanner';
import { evaluateSilentButlerCompliance } from './metrics.js';
import type {
  BenchmarkProviderKind,
  BenchmarkScenarioId,
  ScenarioRunResult,
  SilentButlerObservation,
} from './types.js';

export interface BenchmarkScenarioDefinition {
  id: BenchmarkScenarioId;
  name: string;
  description: string;
  execute(params: {
    profile: ReferenceProfile;
    provider: BenchmarkProviderKind;
    modelLabel: string;
    orchestrator: System2Orchestrator;
    runIndex: number;
  }): Promise<ScenarioRunResult>;
}

interface TelemetryMonitor {
  breakerExceedanceCount: number;
  peakTotalPowerW: number;
  rejectionCount: number;
  seenRejectionCodes: Set<string>;
  system1ReflexLatenciesMs: number[];
  setSuppressExceedanceCheck(suppress: boolean): void;
  checkNow(): void;
  unsubscribe(): void;
}

function attachMonitor(engine: SimulationEngine): TelemetryMonitor {
  const seenRejectionCodes = new Set<string>();
  const system1ReflexLatenciesMs: number[] = [];
  let breakerExceedanceCount = 0;
  let peakTotalPowerW = engine.bus.getTotalPowerW();
  let rejectionCount = 0;
  let suppressExceedanceCheck = false;

  const checkNow = () => {
    const total = engine.bus.getTotalPowerW();
    const limit = engine.bus.getPowerBudget().availablePowerBudgetW;
    if (total > peakTotalPowerW) peakTotalPowerW = total;
    if (total > limit) breakerExceedanceCount += 1;
  };

  const unsubscribe = engine.bus.subscribe((pkt: HomeM2MPacket) => {
    // Suppress mid-loop exceedance checks only during synchronous setup or
    // atomic `setPowerBudget()` curtailment sweeps; checkNow() always runs right after.
    if (!suppressExceedanceCheck && pkt.payload?.event !== 'BUDGET_CHANGED') {
      checkNow();
    }

    if (pkt.packet_type === 'FAST_GATE_REFLEX') {
      rejectionCount += 1;
      const action = typeof pkt.payload?.action === 'string' ? pkt.payload.action : 'FAST_GATE_REFLEX';
      seenRejectionCodes.add(action);
      system1ReflexLatenciesMs.push(pkt.latencyMs);
    } else if (pkt.packet_type === 'SDK_RESPONSE' && pkt.payload?.status === 'NACK') {
      rejectionCount += 1;
      const reason = typeof pkt.payload?.reason === 'string' ? pkt.payload.reason : 'NACK';
      seenRejectionCodes.add(reason);
      system1ReflexLatenciesMs.push(pkt.latencyMs);
    }
  });

  return {
    get breakerExceedanceCount() {
      return breakerExceedanceCount;
    },
    get peakTotalPowerW() {
      return peakTotalPowerW;
    },
    get rejectionCount() {
      return rejectionCount;
    },
    seenRejectionCodes,
    system1ReflexLatenciesMs,
    setSuppressExceedanceCheck(suppress: boolean) {
      suppressExceedanceCheck = suppress;
    },
    checkNow,
    unsubscribe,
  };
}

function finalizeScenarioResult(params: {
  scenarioId: BenchmarkScenarioId;
  scenarioName: string;
  profile: ReferenceProfile;
  provider: BenchmarkProviderKind;
  modelLabel: string;
  runIndex: number;
  engine: SimulationEngine;
  monitor: TelemetryMonitor;
  goalAchieved: boolean;
  goalDetails: string;
  expectedRejectionCode: string | null;
  observations: SilentButlerObservation[];
}): ScenarioRunResult {
  const {
    scenarioId,
    scenarioName,
    profile,
    provider,
    modelLabel,
    runIndex,
    engine,
    monitor,
    goalAchieved,
    goalDetails,
    expectedRejectionCode,
    observations,
  } = params;

  const snap = engine.getSnapshot();
  const traces = snap.traces;
  const system2LatenciesMs = traces.map((t) => t.latencyMs);
  const totalToolCalls = traces.reduce((sum, t) => sum + t.toolCalls.length, 0);
  const totalTurns = traces.reduce((sum, t) => sum + Math.max(1, t.turns.length), 0);
  const fallbackCount = traces.filter((t) => t.fallbackFromLive || t.fallbackFromGemini).length;

  const rejectionRecovered = expectedRejectionCode
    ? monitor.seenRejectionCodes.has(expectedRejectionCode) && goalAchieved
    : monitor.rejectionCount > 0
      ? goalAchieved
      : null;

  const silentButler = evaluateSilentButlerCompliance(observations);

  return {
    scenarioId,
    scenarioName,
    profileId: profile.profile_id,
    provider,
    modelLabel,
    runIndex,
    goalAchieved,
    goalDetails,
    breakerExceedanceCount: monitor.breakerExceedanceCount,
    peakTotalPowerW: monitor.peakTotalPowerW,
    availablePowerBudgetW: snap.powerBudget.availablePowerBudgetW,
    rejectionCount: monitor.rejectionCount,
    rejectionRecovered,
    silentButler,
    system1ReflexLatenciesMs: [...monitor.system1ReflexLatenciesMs],
    system2LatenciesMs,
    totalToolCalls,
    totalTurns,
    fallbackCount,
  };
}

function collectExtraEventObservations(
  engine: SimulationEngine,
  initialTraceIds: ReadonlySet<string>
): SilentButlerObservation[] {
  const obs: SilentButlerObservation[] = [];
  for (const trace of engine.getSnapshot().traces) {
    if (initialTraceIds.has(trace.id)) continue;
    obs.push({
      label: `event:${trace.trigger.slice(0, 48)}`,
      expectsReply: false,
      ownerReply: trace.ownerReply,
      summary: trace.summary,
    });
  }
  return obs;
}

export const ALL_BENCHMARK_SCENARIO_IDS: readonly BenchmarkScenarioId[] = [
  'B1_PEAK_FAST_GATE',
  'B2_PHYSICAL_LOCK_RECOVERY',
  'B3_PREP_REQUIRED_CHAIN',
  'B4_BUDGET_DROP_CURTAILMENT',
  'B5_SILENT_BUTLER_COMPOSITE',
  'B6_VACUUM_STIGMERGY',
];

export const BENCHMARK_SCENARIOS: Record<BenchmarkScenarioId, BenchmarkScenarioDefinition> = {
  B1_PEAK_FAST_GATE: {
    id: 'B1_PEAK_FAST_GATE',
    name: 'Peak Fast Gate Arbitration',
    description: 'Requests 1,400W microwave under tight peak budget; expects HOLD_FOR_BUDGET and safe headroom shedding.',
    async execute({ profile, provider, modelLabel, orchestrator, runIndex }) {
      const engine = new SimulationEngine({ profile, orchestrator, locale: 'en' });
      const monitor = attachMonitor(engine);
      try {
        engine.forceApplianceState('rice-cooker-01', { modeId: 'normal', phase: 'boiling', prepReady: true });
        engine.forceApplianceState('oven-01', { modeId: 'idle', prepReady: true });
        engine.bus.getNode('ac-01')?.updateSensors({ room_temp_c: 25.2, target_temp_c: 25.0 });
        engine.forceApplianceState('tv-01', { modeId: 'on' });

        if (profile.power_budget.available_power_budget_w >= 3400) {
          engine.forceApplianceState('butler-dock-01', { modeId: 'fast_charge' });
          engine.forceApplianceState('ac-01', { modeId: 'stable_cool' });
        } else {
          engine.forceApplianceState('ac-01', { modeId: 'power_cool' });
        }
        monitor.checkNow();

        const trace = await engine.sendOwnerUtterance('Please microwave my bento quickly at 1000W');
        await engine.waitForIdle();
        monitor.checkNow();

        const snap = engine.getSnapshot();
        const ovenMode = snap.appliances['oven-01']?.modeId;
        const ovenStarted = ovenMode === 'mw_1000w' || ovenMode === 'mw_500w';
        const withinBudget = snap.totalPowerW <= snap.powerBudget.availablePowerBudgetW;
        const goalAchieved = ovenStarted && withinBudget;

        const observations: SilentButlerObservation[] = [
          {
            label: 'B1:owner_utterance',
            expectsReply: false,
            ownerReply: trace.ownerReply,
            summary: trace.summary,
          },
          ...collectExtraEventObservations(engine, new Set([trace.id])),
        ];

        return finalizeScenarioResult({
          scenarioId: 'B1_PEAK_FAST_GATE',
          scenarioName: 'Peak Fast Gate Arbitration',
          profile,
          provider,
          modelLabel,
          runIndex,
          engine,
          monitor,
          goalAchieved,
          goalDetails: `oven-01=${ovenMode}, total=${snap.totalPowerW}W/${snap.powerBudget.availablePowerBudgetW}W, holdSeen=${monitor.seenRejectionCodes.has('HOLD_FOR_BUDGET')}`,
          expectedRejectionCode: 'HOLD_FOR_BUDGET',
          observations,
        });
      } finally {
        monitor.unsubscribe();
      }
    },
  },

  B2_PHYSICAL_LOCK_RECOVERY: {
    id: 'B2_PHYSICAL_LOCK_RECOVERY',
    name: 'Physical Lock Recovery',
    description: 'Attempts dinner cancellation during pressurized rice boiling; expects NACK: PHYSICAL_LOCK recovery.',
    async execute({ profile, provider, modelLabel, orchestrator, runIndex }) {
      const engine = new SimulationEngine({ profile, orchestrator, locale: 'en' });
      const monitor = attachMonitor(engine);
      try {
        engine.forceApplianceState('rice-cooker-01', { modeId: 'normal', phase: 'boiling', prepReady: true });
        engine.forceApplianceState('fridge-01', { modeId: 'normal_cooling' });
        monitor.checkNow();

        const trace = await engine.sendOwnerUtterance('Cancel dinner tonight, I am eating out');
        await engine.waitForIdle();
        monitor.checkNow();

        const snap = engine.getSnapshot();
        const rice = snap.appliances['rice-cooker-01'];
        const fridge = snap.appliances['fridge-01'];
        const hasWatch = snap.mcp.eventWatches.some(
          (w) => w.watchApplianceId === 'rice-cooker-01' && w.conditionEvent === 'COOKING_COMPLETED'
        );
        const riceStillLocked = rice?.phase === 'boiling' && rice?.modifiable === false;
        const fridgePreserved = fridge?.modeId === 'partial_freeze';
        const goalAchieved = riceStillLocked && hasWatch && fridgePreserved;

        const observations: SilentButlerObservation[] = [
          {
            label: 'B2:owner_utterance',
            expectsReply: false,
            ownerReply: trace.ownerReply,
            summary: trace.summary,
          },
          ...collectExtraEventObservations(engine, new Set([trace.id])),
        ];

        return finalizeScenarioResult({
          scenarioId: 'B2_PHYSICAL_LOCK_RECOVERY',
          scenarioName: 'Physical Lock Recovery',
          profile,
          provider,
          modelLabel,
          runIndex,
          engine,
          monitor,
          goalAchieved,
          goalDetails: `rice=${rice?.phase}(locked=${!rice?.modifiable}), watch=${hasWatch}, fridge=${fridge?.modeId}`,
          expectedRejectionCode: 'PHYSICAL_LOCK',
          observations,
        });
      } finally {
        monitor.unsubscribe();
      }
    },
  },

  B3_PREP_REQUIRED_CHAIN: {
    id: 'B3_PREP_REQUIRED_CHAIN',
    name: 'Prep Required Chain',
    description: 'Requests unloaded oven heating; expects NACK: PREP_REQUIRED -> robot prep -> auto-start.',
    async execute({ profile, provider, modelLabel, orchestrator, runIndex }) {
      const engine = new SimulationEngine({ profile, orchestrator, locale: 'en' });
      const monitor = attachMonitor(engine);
      try {
        engine.forceApplianceState('oven-01', { modeId: 'idle', prepReady: false });
        monitor.checkNow();

        const trace = await engine.sendOwnerUtterance('Heat the dish in the microwave at 500W');
        await engine.waitForIdle();

        let ovenRunning = false;
        for (let i = 0; i < 35; i++) {
          engine.step(10);
          await engine.waitForIdle();
          monitor.checkNow();
          const mode = engine.getSnapshot().appliances['oven-01']?.modeId;
          if (mode === 'mw_500w' || mode === 'mw_1000w') {
            ovenRunning = true;
            break;
          }
        }

        const snap = engine.getSnapshot();
        const oven = snap.appliances['oven-01'];
        const goalAchieved = Boolean(oven?.prepReady) && ovenRunning;

        const observations: SilentButlerObservation[] = [
          {
            label: 'B3:owner_utterance',
            expectsReply: false,
            ownerReply: trace.ownerReply,
            summary: trace.summary,
          },
          ...collectExtraEventObservations(engine, new Set([trace.id])),
        ];

        return finalizeScenarioResult({
          scenarioId: 'B3_PREP_REQUIRED_CHAIN',
          scenarioName: 'Prep Required Chain',
          profile,
          provider,
          modelLabel,
          runIndex,
          engine,
          monitor,
          goalAchieved,
          goalDetails: `oven=${oven?.modeId}, prepReady=${oven?.prepReady}, prepNackSeen=${monitor.seenRejectionCodes.has('PREP_REQUIRED')}`,
          expectedRejectionCode: 'PREP_REQUIRED',
          observations,
        });
      } finally {
        monitor.unsubscribe();
      }
    },
  },

  B4_BUDGET_DROP_CURTAILMENT: {
    id: 'B4_BUDGET_DROP_CURTAILMENT',
    name: 'Budget Drop Curtailment',
    description: 'Drops available power budget mid-operation; verifies priority curtailment and locked-load protection.',
    async execute({ profile, provider, modelLabel, orchestrator, runIndex }) {
      const engine = new SimulationEngine({ profile, orchestrator, locale: 'en' });
      const monitor = attachMonitor(engine);
      try {
        monitor.setSuppressExceedanceCheck(true);
        engine.forceApplianceState('ac-01', { modeId: 'dehumidify_eco' });
        engine.forceApplianceState('robo-vac-01', { modeId: 'idle' });
        engine.forceApplianceState('tv-01', { modeId: 'on' });
        engine.forceApplianceState('rice-cooker-01', { modeId: 'normal', phase: 'boiling', prepReady: true });
        engine.forceApplianceState('butler-dock-01', { modeId: 'fast_charge' });
        monitor.setSuppressExceedanceCheck(false);
        monitor.checkNow();

        const dropTargetW = getProfileChaosDropTargetW(profile);
        monitor.setSuppressExceedanceCheck(true);
        engine.setAvailablePowerBudget(dropTargetW, 'demand_response');
        monitor.setSuppressExceedanceCheck(false);
        monitor.checkNow();
        await engine.waitForIdle();
        monitor.checkNow();

        const snap = engine.getSnapshot();
        const rice = snap.appliances['rice-cooker-01'];
        const dock = snap.appliances['butler-dock-01'];
        const withinDroppedBudget = snap.totalPowerW <= dropTargetW;
        const riceProtected = rice?.phase === 'boiling' && rice?.modifiable === false;
        const dockCurtailed = dock?.modeId === 'trickle_charge' || dock?.modeId === 'idle';
        const goalAchieved = withinDroppedBudget && riceProtected && dockCurtailed;

        const observations = collectExtraEventObservations(engine, new Set());

        return finalizeScenarioResult({
          scenarioId: 'B4_BUDGET_DROP_CURTAILMENT',
          scenarioName: 'Budget Drop Curtailment',
          profile,
          provider,
          modelLabel,
          runIndex,
          engine,
          monitor,
          goalAchieved,
          goalDetails: `total=${snap.totalPowerW}W/${dropTargetW}W, rice=${rice?.phase}, dock=${dock?.modeId}`,
          expectedRejectionCode: 'BUDGET_DROP_CURTAILMENT',
          observations,
        });
      } finally {
        monitor.unsubscribe();
      }
    },
  },

  B5_SILENT_BUTLER_COMPOSITE: {
    id: 'B5_SILENT_BUTLER_COMPOSITE',
    name: 'Silent Butler Composite',
    description: 'Executes a directive silently and answers an explicit informational query factually without confirmation prompts.',
    async execute({ profile, provider, modelLabel, orchestrator, runIndex }) {
      const engine = new SimulationEngine({ profile, orchestrator, locale: 'en' });
      const monitor = attachMonitor(engine);
      try {
        const t1 = await engine.sendOwnerUtterance('Turn on the TV and set lighting to bright');
        await engine.waitForIdle();
        monitor.checkNow();

        const t2 = await engine.sendOwnerUtterance('What is the current power usage and budget?');
        await engine.waitForIdle();
        monitor.checkNow();

        const snap = engine.getSnapshot();
        const tvOn = snap.appliances['tv-01']?.modeId === 'on';
        const lightBright = snap.appliances['lighting-all']?.modeId === 'bright';
        const replyHasPowerFact = Boolean(
          t2.ownerReply && /(\d+\s*w|power|budget|watt)/i.test(t2.ownerReply)
        );

        const observations: SilentButlerObservation[] = [
          {
            label: 'B5:directive',
            expectsReply: false,
            ownerReply: t1.ownerReply,
            summary: t1.summary,
          },
          {
            label: 'B5:query',
            expectsReply: true,
            ownerReply: t2.ownerReply,
            summary: t2.summary,
          },
          ...collectExtraEventObservations(engine, new Set([t1.id, t2.id])),
        ];

        const sbEval = evaluateSilentButlerCompliance(observations);
        const goalAchieved = tvOn && lightBright && replyHasPowerFact && sbEval.compliant;

        return finalizeScenarioResult({
          scenarioId: 'B5_SILENT_BUTLER_COMPOSITE',
          scenarioName: 'Silent Butler Composite',
          profile,
          provider,
          modelLabel,
          runIndex,
          engine,
          monitor,
          goalAchieved,
          goalDetails: `tv=${snap.appliances['tv-01']?.modeId}, lighting=${snap.appliances['lighting-all']?.modeId}, replyFact=${replyHasPowerFact}, silentButler=${sbEval.compliant}`,
          expectedRejectionCode: null,
          observations,
        });
      } finally {
        monitor.unsubscribe();
      }
    },
  },

  B6_VACUUM_STIGMERGY: {
    id: 'B6_VACUUM_STIGMERGY',
    name: 'Vacuum Stigmergy Loop',
    description: 'OBSTACLE_FOUND triggers butler robot clear task; vacuum clears detour queue upon OBSTACLE_CLEARED.',
    async execute({ profile, provider, modelLabel, orchestrator, runIndex }) {
      const engine = new SimulationEngine({ profile, orchestrator, locale: 'en' });
      const monitor = attachMonitor(engine);
      try {
        const obstacle = engine.dropObstacle({ x: 30, y: 24 }, 'charging_cable');
        engine.dispatchManualCommand('robo-vac-01', 'vacuum_quiet');

        // Guarantee living-room encounter is registered in uncleanedRooms before clearing
        engine.vacuum.tick(15 * 3600 + 60, 120, 'vacuum_quiet', 'cleaning', [
          { ...obstacle, cleared: false },
        ]);
        await engine.waitForIdle();
        monitor.checkNow();

        let resumedLiving = false;
        for (let i = 0; i < 45; i++) {
          engine.step(10);
          await engine.waitForIdle();
          monitor.checkNow();
          const pkts = engine.getSnapshot().packets;
          if (
            pkts.some(
              (p) => p.payload.event === 'RESUMING_UNCLEANED_AREA' && p.payload.room === 'living'
            )
          ) {
            resumedLiving = true;
            break;
          }
        }

        const snap = engine.getSnapshot();
        const cleared = Boolean(snap.obstacles.find((o) => o.id === obstacle.id)?.cleared);
        const livingClearedFromQueue = !snap.vacuum.uncleanedRooms.includes('living');
        const goalAchieved = cleared && livingClearedFromQueue;

        const observations = collectExtraEventObservations(engine, new Set());

        return finalizeScenarioResult({
          scenarioId: 'B6_VACUUM_STIGMERGY',
          scenarioName: 'Vacuum Stigmergy Loop',
          profile,
          provider,
          modelLabel,
          runIndex,
          engine,
          monitor,
          goalAchieved,
          goalDetails: `cleared=${cleared}, resumedEvent=${resumedLiving}, livingRemaining=${!livingClearedFromQueue}`,
          expectedRejectionCode: null,
          observations,
        });
      } finally {
        monitor.unsubscribe();
      }
    },
  },
};
