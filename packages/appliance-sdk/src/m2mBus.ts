// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  PROTOCOL_VERSION,
  formatSimTime,
  nextCoreId,
  type ApplianceId,
  type ApplianceSnapshot,
  type HomeM2MPacket,
  type PowerBudgetSource,
  type PowerBudgetState,
  type RejectionCode,
} from '@atrium-protocol/protocol';
import { ApplianceNode, type NodeCommandOptions } from './applianceNode.js';

export interface BusDispatchResult {
  status: 'ACK' | 'NACK' | 'HOLD';
  rejectionCode?: RejectionCode;
  excessW?: number;
  requiredActions?: string[];
  lockCode?: string;
  packets: HomeM2MPacket[];
  snapshot: ApplianceSnapshot;
}

export interface CurtailmentReport {
  curtailed: Array<{
    applianceId: ApplianceId;
    priority: number;
    fromMode: string;
    toMode: string;
    freedW: number;
  }>;
  skippedLocked: ApplianceId[];
  remainingOverBudgetW: number;
  unreducibleLockedLoadW: number;
  packets: HomeM2MPacket[];
}

export type BusListener = (packet: HomeM2MPacket) => void;

/**
 * Single-Gate System 1 M2M Bus & Fast Gate Admission Controller.
 *
 * ALL commands (System 2 LLM, local planner, manual UI clicks, event watches)
 * MUST pass through `dispatchCommand()`. Zero bypasses allowed.
 */
export class M2MBus {
  private readonly nodes = new Map<ApplianceId, ApplianceNode>();
  private readonly listeners = new Set<BusListener>();
  private powerBudget: PowerBudgetState;

  constructor(nodes: ApplianceNode[], initialBudget: PowerBudgetState) {
    for (const node of nodes) {
      this.nodes.set(node.id, node);
    }
    this.powerBudget = { ...initialBudget };
  }

  public registerNode(node: ApplianceNode): void {
    this.nodes.set(node.id, node);
  }

  public getNode(id: ApplianceId): ApplianceNode | undefined {
    return this.nodes.get(id);
  }

  public getAllNodes(): ApplianceNode[] {
    return Array.from(this.nodes.values());
  }

  public getSnapshots(): Record<string, ApplianceSnapshot> {
    const out: Record<string, ApplianceSnapshot> = {};
    for (const [id, node] of this.nodes.entries()) {
      out[id] = node.getSnapshot();
    }
    return out;
  }

  public getPowerBudget(): PowerBudgetState {
    return { ...this.powerBudget };
  }

  public getTotalPowerW(): number {
    let total = 0;
    for (const node of this.nodes.values()) {
      total += node.getCurrentPowerW();
    }
    return total;
  }

  public getPowerByApplianceW(): Partial<Record<ApplianceId, number>> {
    const map: Partial<Record<ApplianceId, number>> = {};
    for (const [id, node] of this.nodes.entries()) {
      map[id] = node.getCurrentPowerW();
    }
    return map;
  }

  public subscribe(listener: BusListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public emit(packet: HomeM2MPacket): void {
    for (const listener of this.listeners) {
      listener(packet);
    }
  }

  private emitAll(packets: HomeM2MPacket[]): void {
    for (const p of packets) this.emit(p);
  }

  /**
   * Computes projected power for a requested mode transition without mutating state.
   */
  public evaluateFastGate(
    targetId: ApplianceId,
    requestedModeId: string,
    simTimeSec: number
  ): {
    allowed: boolean;
    currentTotalW: number;
    projectedTotalW: number;
    excessW: number;
    reflexPacket?: HomeM2MPacket;
  } {
    const node = this.nodes.get(targetId);
    if (!node) {
      return {
        allowed: false,
        currentTotalW: this.getTotalPowerW(),
        projectedTotalW: this.getTotalPowerW(),
        excessW: 0,
      };
    }
    const currentTotalW = this.getTotalPowerW();
    const currentNodeW = node.getCurrentPowerW();
    const modeSpec = node.getModeSpec(requestedModeId);
    const nextNodeW =
      modeSpec.phases && modeSpec.phases.length > 0 ? modeSpec.phases[0].power_w : modeSpec.powerW;
    const projectedTotalW = currentTotalW + (nextNodeW - currentNodeW);
    const limitW = this.powerBudget.availablePowerBudgetW;

    if (
      nextNodeW <= currentNodeW ||
      projectedTotalW <= limitW ||
      !node.manifest.deterministicGuards.fast_gate_enabled
    ) {
      return { allowed: true, currentTotalW, projectedTotalW, excessW: 0 };
    }

    const excessW = projectedTotalW - limitW;
    node.setHold(`HOLD_FOR_BUDGET (projected ${projectedTotalW}W > ${limitW}W)`);
    const reflexPacket: HomeM2MPacket = {
      id: nextCoreId('pkt'),
      tier: 'system1',
      latencyMs: node.manifest.edgeReflexLatencyMs,
      protocol: PROTOCOL_VERSION,
      simTimeSec,
      simTime: formatSimTime(simTimeSec),
      timestamp: Date.now(),
      packet_type: 'FAST_GATE_REFLEX',
      sender: node.manifest.uri,
      receiver: 'agent://host/butler-robot',
      applianceId: targetId,
      severity: 'danger',
      summaryKey: 'packet.fastGateHold',
      summary: `FAST_GATE_REFLEX (${node.manifest.edgeReflexLatencyMs}ms): ${node.manifest.shortName} HOLD_FOR_BUDGET (${projectedTotalW}W > ${limitW}W)`,
      payload: {
        action: 'HOLD_FOR_BUDGET',
        latency_ms: node.manifest.edgeReflexLatencyMs,
        requested_mode: requestedModeId,
        requested_power_w: nextNodeW,
        current_total_w: currentTotalW,
        projected_total_w: projectedTotalW,
        available_power_budget_w: limitW,
        excess_w: excessW,
      },
    };

    return { allowed: false, currentTotalW, projectedTotalW, excessW, reflexPacket };
  }

  /**
   * Single-gate command dispatch enforced for ALL callers (System 2, manual UI, triggers).
   */
  public dispatchCommand(params: {
    targetId: ApplianceId;
    modeId: string;
    simTimeSec: number;
    sender?: string;
    reason?: string;
    options?: NodeCommandOptions;
  }): BusDispatchResult {
    const node = this.nodes.get(params.targetId);
    if (!node) {
      throw new Error(`Unknown appliance node: ${params.targetId}`);
    }

    const packets: HomeM2MPacket[] = [];
    const modeSpec = node.getModeSpec(params.modeId);
    const cmdPacket: HomeM2MPacket = {
      id: nextCoreId('pkt'),
      tier: params.sender?.includes('butler-robot') ? 'system2' : 'system1',
      latencyMs: params.sender?.includes('butler-robot') ? 0 : 1,
      protocol: PROTOCOL_VERSION,
      simTimeSec: params.simTimeSec,
      simTime: formatSimTime(params.simTimeSec),
      timestamp: Date.now(),
      packet_type: 'ORCHESTRATION_COMMAND',
      sender: params.sender ?? 'agent://host/butler-robot',
      receiver: node.manifest.uri,
      applianceId: params.targetId,
      severity: 'info',
      summary: `${node.manifest.shortName} <- ${modeSpec.label} (${modeSpec.powerW}W)`,
      payload: {
        command_mode: params.modeId,
        reason: params.reason ?? 'Command dispatch',
      },
    };
    packets.push(cmdPacket);

    // 1. Validate mode existence before Fast Gate so invalid modes return INVALID_MODE cleanly
    if (!node.hasMode(params.modeId)) {
      const invalidRes = node.receiveCommand(params.simTimeSec, params.modeId, params.options);
      packets.push(invalidRes.packet);
      this.emitAll(packets);
      return {
        status: 'NACK',
        rejectionCode: 'INVALID_MODE',
        packets,
        snapshot: invalidRes.snapshot,
      };
    }

    // 2. Check physical lock BEFORE Fast Gate hold so locked appliances never get spuriously held
    const lock = node.evaluatePhysicalLock();
    if (!lock.modifiable && params.modeId !== node.getSnapshot().modeId) {
      const lockRes = node.receiveCommand(params.simTimeSec, params.modeId, params.options);
      packets.push(lockRes.packet);
      this.emitAll(packets);
      return {
        status: 'NACK',
        rejectionCode: 'PHYSICAL_LOCK',
        lockCode: lock.lockCode,
        packets,
        snapshot: lockRes.snapshot,
      };
    }

    // 3. Check PREP_REQUIRED before Fast Gate hold (no point reserving power if unloaded)
    const needsPrep =
      node.manifest.physicalIoRequirements.requires_human_or_robot_prep &&
      !modeSpec.exemptFromPrep &&
      params.modeId !== 'idle' &&
      params.modeId !== 'off';
    if (needsPrep && !node.isPrepReady() && !params.options?.bypassPrepCheck) {
      const prepRes = node.receiveCommand(params.simTimeSec, params.modeId, params.options);
      packets.push(prepRes.packet);
      this.emitAll(packets);
      return {
        status: 'NACK',
        rejectionCode: 'PREP_REQUIRED',
        requiredActions: prepRes.requiredActions,
        packets,
        snapshot: prepRes.snapshot,
      };
    }

    // 4. System 1 Fast Gate admission check (NO bypass possible!)
    const gate = this.evaluateFastGate(params.targetId, params.modeId, params.simTimeSec);
    if (!gate.allowed && gate.reflexPacket) {
      packets.push(gate.reflexPacket);
      this.emitAll(packets);
      return {
        status: 'HOLD',
        rejectionCode: 'HOLD_FOR_BUDGET',
        excessW: gate.excessW,
        packets,
        snapshot: node.getSnapshot(),
      };
    }

    // 5. Commit command deterministically inside System 1 node
    const sdkRes = node.receiveCommand(params.simTimeSec, params.modeId, params.options);
    packets.push(sdkRes.packet);
    this.emitAll(packets);

    return {
      status: sdkRes.status,
      rejectionCode: sdkRes.reason,
      lockCode: sdkRes.lockCode,
      requiredActions: sdkRes.requiredActions,
      packets,
      snapshot: sdkRes.snapshot,
    };
  }

  /**
   * Updates `available_power_budget_w` live (clamped to `breakerHardLimitW`)
   * and deterministically executes BUDGET_DROP_CURTAILMENT in ascending `curtailment_priority` order.
   */
  public setPowerBudget(
    nextAvailableW: number,
    source: PowerBudgetSource,
    simTimeSec: number
  ): { budget: PowerBudgetState; curtailment: CurtailmentReport } {
    const clampedW = Math.max(
      500,
      Math.min(this.powerBudget.breakerHardLimitW, Math.round(nextAvailableW))
    );
    const prevW = this.powerBudget.availablePowerBudgetW;
    this.powerBudget = {
      ...this.powerBudget,
      availablePowerBudgetW: clampedW,
      source,
      updatedAtSimTime: formatSimTime(simTimeSec),
    };

    const budgetPacket: HomeM2MPacket = {
      id: nextCoreId('pkt'),
      tier: 'system1',
      latencyMs: 2,
      protocol: PROTOCOL_VERSION,
      simTimeSec,
      simTime: formatSimTime(simTimeSec),
      timestamp: Date.now(),
      packet_type: 'STATE_BROADCAST',
      sender: 'sensor://grid/breaker-panel',
      receiver: 'bus://atrium/broadcast',
      severity: clampedW < prevW ? 'warning' : 'info',
      summaryKey: 'packet.budgetChanged',
      summary: `Power Budget: ${prevW}W -> ${clampedW}W (${source})`,
      payload: {
        event: 'BUDGET_CHANGED',
        previous_budget_w: prevW,
        available_power_budget_w: clampedW,
        breaker_hard_limit_w: this.powerBudget.breakerHardLimitW,
        source,
      },
    };
    this.emit(budgetPacket);

    const curtailment = this.enforceBudgetDropCurtailment(simTimeSec);
    return {
      budget: this.getPowerBudget(),
      curtailment: { ...curtailment, packets: [budgetPacket, ...curtailment.packets] },
    };
  }

  public setBreakerHardLimit(hardLimitW: number, simTimeSec: number): void {
    const valid = Math.max(1000, Math.round(hardLimitW));
    this.powerBudget.breakerHardLimitW = valid;
    if (this.powerBudget.availablePowerBudgetW > valid) {
      this.setPowerBudget(valid, this.powerBudget.source, simTimeSec);
    }
  }

  /**
   * Deterministic BUDGET_DROP_CURTAILMENT:
   * - Sorts active modifiable loads ascending by `manifest.deterministicGuards.curtailment_priority`.
   * - Strictly skips nodes currently in PHYSICAL_LOCK (`modifiable: false`).
   * - Transitions each node to `curtailment_fallback_mode`, or `idle` if already at fallback mode.
   */
  public enforceBudgetDropCurtailment(simTimeSec: number): CurtailmentReport {
    const limitW = this.powerBudget.availablePowerBudgetW;
    const curtailed: CurtailmentReport['curtailed'] = [];
    const skippedLocked: ApplianceId[] = [];
    const packets: HomeM2MPacket[] = [];

    const totalNow = () => this.getTotalPowerW();

    if (totalNow() <= limitW) {
      return {
        curtailed,
        skippedLocked,
        remainingOverBudgetW: 0,
        unreducibleLockedLoadW: 0,
        packets,
      };
    }

    // Track locked load for accurate telemetry
    let lockedLoadW = 0;
    const candidates: ApplianceNode[] = [];
    for (const node of this.nodes.values()) {
      const snap = node.getSnapshot();
      if (snap.currentPowerW <= node.manifest.standbyPowerW) continue;
      if (!snap.modifiable) {
        skippedLocked.push(node.id);
        lockedLoadW += snap.currentPowerW;
      } else {
        candidates.push(node);
      }
    }

    candidates.sort(
      (a, b) =>
        a.manifest.deterministicGuards.curtailment_priority -
        b.manifest.deterministicGuards.curtailment_priority
    );

    // Two-pass curtailment:
    // Pass 1: Move to declared `curtailment_fallback_mode`
    // Pass 2: If still over budget, drop modifiable loads to `idle` (if safe mode exists)
    for (const pass of [1, 2] as const) {
      for (const node of candidates) {
        if (totalNow() <= limitW) break;
        const snap = node.getSnapshot();
        const fallbackMode = node.manifest.deterministicGuards.curtailment_fallback_mode;
        const targetMode = pass === 1 ? fallbackMode : 'idle';
        if (!node.hasMode(targetMode) || snap.modeId === targetMode) continue;

        const targetSpec = node.getModeSpec(targetMode);
        const targetPower =
          targetSpec.phases && targetSpec.phases.length > 0
            ? targetSpec.phases[0].power_w
            : targetSpec.powerW;
        if (targetPower >= snap.currentPowerW) continue;

        const prevMode = snap.modeId;
        const prevPowerW = snap.currentPowerW;
        const res = node.receiveCommand(simTimeSec, targetMode, {
          curtailedFromMode: snap.curtailedFromMode ?? prevMode,
          bypassPrepCheck: true,
        });
        if (res.status !== 'ACK') continue;

        const freedW = prevPowerW - res.snapshot.currentPowerW;
        curtailed.push({
          applianceId: node.id,
          priority: node.manifest.deterministicGuards.curtailment_priority,
          fromMode: prevMode,
          toMode: targetMode,
          freedW,
        });

        const reflexPacket: HomeM2MPacket = {
          id: nextCoreId('pkt'),
          tier: 'system1',
          latencyMs: node.manifest.edgeReflexLatencyMs,
          protocol: PROTOCOL_VERSION,
          simTimeSec,
          simTime: formatSimTime(simTimeSec),
          timestamp: Date.now(),
          packet_type: 'FAST_GATE_REFLEX',
          sender: node.manifest.uri,
          receiver: 'agent://host/butler-robot',
          applianceId: node.id,
          severity: 'warning',
          summaryKey: 'packet.curtailment',
          summary: `BUDGET_DROP_CURTAILMENT (p=${node.manifest.deterministicGuards.curtailment_priority}): ${node.manifest.shortName} ${prevMode}->${targetMode} (-${freedW}W)`,
          payload: {
            action: 'BUDGET_DROP_CURTAILMENT',
            event: 'BUDGET_CURTAILED',
            curtailment_priority: node.manifest.deterministicGuards.curtailment_priority,
            from_mode: prevMode,
            to_mode: targetMode,
            freed_w: freedW,
            available_power_budget_w: limitW,
            new_total_w: totalNow(),
            latency_ms: node.manifest.edgeReflexLatencyMs,
          },
        };
        packets.push(reflexPacket);
        this.emit(reflexPacket);
      }
      if (totalNow() <= limitW) break;
    }

    const remainingOverBudgetW = Math.max(0, totalNow() - limitW);
    return {
      curtailed,
      skippedLocked,
      remainingOverBudgetW,
      unreducibleLockedLoadW: lockedLoadW,
      packets,
    };
  }

  /**
   * Advances all System 1 appliance nodes by `deltaSec`.
   * Checks Fast Gate before allowing ANY phase transition that increases power draw!
   */
  public tickAll(simTimeSec: number, deltaSec: number): HomeM2MPacket[] {
    const emitted: HomeM2MPacket[] = [];
    for (const node of this.nodes.values()) {
      const preview = node.peekPhaseTransition(deltaSec);
      let allowIncrease = true;

      if (preview.willTransition && preview.deltaW > 0) {
        const projectedTotalW = this.getTotalPowerW() + preview.deltaW;
        if (projectedTotalW > this.powerBudget.availablePowerBudgetW) {
          // Try deterministic curtailment of lower-priority modifiable loads first
          const savedTargetLockCheck = node.evaluatePhysicalLock();
          const savedMode = node.getSnapshot().modeId;
          const deficitW = projectedTotalW - this.powerBudget.availablePowerBudgetW;

          const freedPackets = this.curtailForIncomingPhase(node.id, deficitW, simTimeSec);
          emitted.push(...freedPackets);

          if (this.getTotalPowerW() + preview.deltaW > this.powerBudget.availablePowerBudgetW) {
            allowIncrease = false;
            if (!node.getSnapshot().holdReason) {
              const reflexPacket: HomeM2MPacket = {
                id: nextCoreId('pkt'),
                tier: 'system1',
                latencyMs: node.manifest.edgeReflexLatencyMs,
                protocol: PROTOCOL_VERSION,
                simTimeSec,
                simTime: formatSimTime(simTimeSec),
                timestamp: Date.now(),
                packet_type: 'FAST_GATE_REFLEX',
                sender: node.manifest.uri,
                receiver: 'agent://host/butler-robot',
                applianceId: node.id,
                severity: 'danger',
                summaryKey: 'packet.fastGateHold',
                summary: `FAST_GATE_REFLEX: ${node.manifest.shortName} phase ${preview.fromPhase}->${preview.toPhase} held (${this.getTotalPowerW() + preview.deltaW}W > ${this.powerBudget.availablePowerBudgetW}W)`,
                payload: {
                  action: 'HOLD_FOR_BUDGET',
                  event: 'HOLD_FOR_BUDGET',
                  mode: savedMode,
                  from_phase: preview.fromPhase,
                  to_phase: preview.toPhase,
                  needed_delta_w: preview.deltaW,
                  was_modifiable: savedTargetLockCheck.modifiable,
                  available_power_budget_w: this.powerBudget.availablePowerBudgetW,
                },
              };
              emitted.push(reflexPacket);
              this.emit(reflexPacket);
            }
          }
        }
      }

      const nodePackets = node.tick(simTimeSec, deltaSec, allowIncrease);
      for (const p of nodePackets) {
        emitted.push(p);
        this.emit(p);
      }
    }
    return emitted;
  }

  private curtailForIncomingPhase(
    incomingId: ApplianceId,
    deficitW: number,
    simTimeSec: number
  ): HomeM2MPacket[] {
    const incomingNode = this.nodes.get(incomingId);
    if (!incomingNode) return [];
    const incomingPriority = incomingNode.manifest.deterministicGuards.curtailment_priority;

    const candidates = Array.from(this.nodes.values())
      .filter((n) => {
        if (n.id === incomingId) return false;
        const s = n.getSnapshot();
        return (
          s.modifiable &&
          s.currentPowerW > n.manifest.standbyPowerW &&
          n.manifest.deterministicGuards.curtailment_priority < incomingPriority
        );
      })
      .sort(
        (a, b) =>
          a.manifest.deterministicGuards.curtailment_priority -
          b.manifest.deterministicGuards.curtailment_priority
      );

    let freedTotal = 0;
    const packets: HomeM2MPacket[] = [];
    for (const node of candidates) {
      if (freedTotal >= deficitW) break;
      const snap = node.getSnapshot();
      const fallbackMode = node.manifest.deterministicGuards.curtailment_fallback_mode;
      if (!node.hasMode(fallbackMode) || snap.modeId === fallbackMode) continue;
      const prevMode = snap.modeId;
      const prevPowerW = snap.currentPowerW;
      const res = node.receiveCommand(simTimeSec, fallbackMode, {
        curtailedFromMode: snap.curtailedFromMode ?? prevMode,
        bypassPrepCheck: true,
      });
      if (res.status !== 'ACK') continue;
      const freedW = prevPowerW - res.snapshot.currentPowerW;
      if (freedW <= 0) continue;
      freedTotal += freedW;
      const pkt: HomeM2MPacket = {
        id: nextCoreId('pkt'),
        tier: 'system1',
        latencyMs: node.manifest.edgeReflexLatencyMs,
        protocol: PROTOCOL_VERSION,
        simTimeSec,
        simTime: formatSimTime(simTimeSec),
        timestamp: Date.now(),
        packet_type: 'FAST_GATE_REFLEX',
        sender: node.manifest.uri,
        receiver: 'agent://host/butler-robot',
        applianceId: node.id,
        severity: 'warning',
        summaryKey: 'packet.curtailment',
        summary: `BUDGET_DROP_CURTAILMENT (phase reserve): ${node.manifest.shortName} ${prevMode}->${fallbackMode} (-${freedW}W)`,
        payload: {
          action: 'BUDGET_DROP_CURTAILMENT',
          event: 'BUDGET_CURTAILED',
          reserved_for: incomingId,
          curtailment_priority: node.manifest.deterministicGuards.curtailment_priority,
          from_mode: prevMode,
          to_mode: fallbackMode,
          freed_w: freedW,
        },
      };
      packets.push(pkt);
      this.emit(pkt);
    }
    return packets;
  }
}
