// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  PROTOCOL_VERSION,
  SDK_VERSION,
  formatSimTime,
  nextCoreId,
  type ApplianceId,
  type ApplianceManifest,
  type ApplianceModeSpec,
  type ApplianceSensors,
  type ApplianceSnapshot,
  type HomeM2MPacket,
  type OperatingPhaseSpec,
} from '@atrium-protocol/protocol';

export interface NodeCommandOptions {
  durationMin?: number;
  revertToPreviousMode?: boolean;
  sensorPatch?: Partial<ApplianceSensors>;
  bypassPrepCheck?: boolean;
  curtailedFromMode?: string;
}

export interface NodeCommandResult {
  status: 'ACK' | 'NACK';
  reason?: 'PHYSICAL_LOCK' | 'PREP_REQUIRED' | 'INVALID_MODE';
  lockCode?: string;
  requiredActions?: string[];
  packet: HomeM2MPacket;
  snapshot: ApplianceSnapshot;
}

export interface PhaseTransitionPreview {
  willTransition: boolean;
  fromPhase: string;
  toPhase?: string;
  fromPowerW: number;
  toPowerW: number;
  deltaW: number;
}

/**
 * Pure deterministic System 1 Appliance MCU State Machine (LLM-free).
 * - 100% Manifest-driven operating phases (tracked in seconds).
 * - Enforces PHYSICAL_LOCK and PREP_REQUIRED guards deterministically.
 * - Supports temporary yield/restore and BUDGET_DROP_CURTAILMENT fallback.
 * - Category-keyed sensor physics (never hardcoded by appliance ID).
 */
export class ApplianceNode {
  public readonly manifest: ApplianceManifest;
  private modeId: string;
  private phaseIndex = 0;
  private phaseElapsedSec = 0;
  private totalRemainingSec = 0;
  private totalDurationSec = 0;
  private sensors: ApplianceSensors;
  private holdReason?: string;
  private heldTransitionTarget?: { phaseIndex: number; powerW: number };
  private prepReady: boolean;
  private curtailedFromMode?: string;
  private revertState?: { modeId: string; remainingSec: number };

  constructor(
    manifest: ApplianceManifest,
    initial: {
      modeId?: string;
      phase?: string;
      remainingSec?: number;
      prepReady?: boolean;
      sensors?: Partial<ApplianceSensors>;
    } = {}
  ) {
    this.manifest = manifest;
    this.modeId = initial.modeId ?? manifest.defaultModeId;
    this.sensors = structuredClone(initial.sensors ?? {});
    this.prepReady = initial.prepReady ?? !manifest.physicalIoRequirements.requires_human_or_robot_prep;

    const mode = this.getModeSpec(this.modeId);
    this.totalDurationSec = Math.max(0, mode.durationMin * 60);

    if (mode.phases && mode.phases.length > 0) {
      if (initial.phase) {
        const idx = mode.phases.findIndex((p) => p.phase === initial.phase);
        this.phaseIndex = idx >= 0 ? idx : 0;
      } else {
        this.phaseIndex = 0;
      }
      this.phaseElapsedSec = 0;
      const remainingPhasesSec = mode.phases
        .slice(this.phaseIndex)
        .reduce((acc, p) => acc + Math.max(0, p.duration_min * 60), 0);
      this.totalRemainingSec =
        initial.remainingSec !== undefined ? Math.max(0, initial.remainingSec) : remainingPhasesSec;
      if (initial.remainingSec !== undefined && mode.phases[this.phaseIndex].duration_min > 0) {
        const futureSec = mode.phases
          .slice(this.phaseIndex + 1)
          .reduce((acc, p) => acc + Math.max(0, p.duration_min * 60), 0);
        const currentPhaseDur = mode.phases[this.phaseIndex].duration_min * 60;
        this.phaseElapsedSec = Math.max(
          0,
          Math.min(currentPhaseDur, currentPhaseDur - (this.totalRemainingSec - futureSec))
        );
      }
    } else {
      this.phaseIndex = 0;
      this.phaseElapsedSec = 0;
      this.totalRemainingSec =
        initial.remainingSec !== undefined ? Math.max(0, initial.remainingSec) : this.totalDurationSec;
    }

    this.recomputeCategorySensors();
  }

  public get id(): ApplianceId {
    return this.manifest.id;
  }

  public getModeSpec(modeId: string): ApplianceModeSpec {
    return this.manifest.modes.find((m) => m.id === modeId) ?? this.manifest.modes[0];
  }

  public hasMode(modeId: string): boolean {
    return this.manifest.modes.some((m) => m.id === modeId);
  }

  private getCurrentPhaseSpec(): OperatingPhaseSpec | null {
    const mode = this.getModeSpec(this.modeId);
    if (!mode.phases || mode.phases.length === 0) return null;
    return mode.phases[Math.min(this.phaseIndex, mode.phases.length - 1)] ?? null;
  }

  public getCurrentPhaseName(): string {
    const phaseSpec = this.getCurrentPhaseSpec();
    if (phaseSpec) return phaseSpec.phase;
    if (this.modeId === 'idle' || this.modeId === 'off') return 'idle';
    if (this.manifest.category === 'robot_charging_dock') {
      return this.modeId === 'idle' ? 'idle' : 'charging';
    }
    if (this.manifest.category === 'inverter_room_air_conditioner') {
      return this.modeId === 'fan_only' ? 'fan_only' : 'cooling';
    }
    if (this.manifest.category === 'smart_inventory_refrigerator') {
      return this.modeId === 'compressor_idle' ? 'idle_insulated' : 'cooling';
    }
    if (this.manifest.category === 'autonomous_slam_robot_vacuum') {
      if (this.modeId === 'dock_charge_only') return 'charging';
      if (this.modeId === 'dock_empty_bin') return 'emptying_bin';
      return 'cleaning';
    }
    return 'active';
  }

  public getCurrentPowerW(): number {
    if (this.holdReason && !this.heldTransitionTarget) {
      return this.manifest.standbyPowerW;
    }
    const phaseSpec = this.getCurrentPhaseSpec();
    if (phaseSpec) return phaseSpec.power_w;
    return this.getModeSpec(this.modeId).powerW;
  }

  public getHeldTransitionTarget(): { phaseIndex: number; powerW: number } | undefined {
    return this.heldTransitionTarget;
  }

  public isPrepReady(): boolean {
    return this.prepReady;
  }

  public markPrepReady(ready: boolean): void {
    this.prepReady = ready;
  }

  public setHold(reason: string | undefined, transitionTarget?: { phaseIndex: number; powerW: number }): void {
    this.holdReason = reason;
    this.heldTransitionTarget = reason ? transitionTarget : undefined;
  }

  public updateSensors(patch: Partial<ApplianceSensors>): void {
    this.sensors = { ...this.sensors, ...patch };
    this.recomputeCategorySensors();
  }

  public evaluatePhysicalLock(): {
    modifiable: boolean;
    cancellable: boolean;
    reason?: string;
    lockCode?: string;
  } {
    const phaseSpec = this.getCurrentPhaseSpec();
    if (phaseSpec && !phaseSpec.modifiable) {
      const rule = this.manifest.deterministicGuards.physical_locks.find(
        (r) =>
          (!r.when_phase_in || r.when_phase_in.includes(phaseSpec.phase)) &&
          (!r.when_mode_is || r.when_mode_is === this.modeId)
      );
      return {
        modifiable: false,
        cancellable: phaseSpec.cancellable,
        lockCode: phaseSpec.lock_code ?? 'PHYSICAL_LOCK',
        reason: rule?.reason ?? `Phase "${phaseSpec.phase}" is physically locked.`,
      };
    }

    const currentPhase = this.getCurrentPhaseName();
    for (const guard of this.manifest.deterministicGuards.physical_locks) {
      const phaseMatch = !guard.when_phase_in || guard.when_phase_in.includes(currentPhase);
      const modeMatch = !guard.when_mode_is || guard.when_mode_is === this.modeId;
      if (phaseMatch && modeMatch) {
        return {
          modifiable: false,
          cancellable: false,
          lockCode: 'PHYSICAL_LOCK',
          reason: guard.reason,
        };
      }
    }

    return { modifiable: true, cancellable: true };
  }

  private recomputeCategorySensors(): void {
    switch (this.manifest.category) {
      case 'inverter_room_air_conditioner': {
        const roomTemp = this.sensors.room_temp_c ?? 25.2;
        const targetTemp = this.sensors.target_temp_c ?? 25.0;
        this.sensors.thermal_buffer_available = Math.abs(roomTemp - targetTemp) <= 1.0;
        break;
      }
      case 'pressure_ih_rice_cooker': {
        const phase = this.getCurrentPhaseName();
        if (phase === 'boiling') {
          this.sensors.inner_pot_temp_c = 104;
          this.sensors.internal_pressure_atm = 1.22;
        } else if (phase === 'steaming') {
          this.sensors.inner_pot_temp_c = 98;
          this.sensors.internal_pressure_atm = 1.04;
        } else if (phase === 'soaking') {
          this.sensors.inner_pot_temp_c = 24;
          this.sensors.internal_pressure_atm = 1.0;
        } else if (phase === 'warming') {
          this.sensors.inner_pot_temp_c = 73;
          this.sensors.internal_pressure_atm = 1.0;
        } else {
          this.sensors.inner_pot_temp_c = 22;
          this.sensors.internal_pressure_atm = 1.0;
        }
        break;
      }
      case 'robot_charging_dock': {
        const powerKw = this.getCurrentPowerW() / 1000;
        this.sensors.charging_kw_capability = Number(powerKw.toFixed(2));
        break;
      }
      case 'smart_inventory_refrigerator': {
        if (this.modeId === 'partial_freeze') {
          this.sensors.zone_mode = 'partial_minus_3c';
        } else if (this.modeId === 'normal_cooling') {
          this.sensors.zone_mode = 'chilled_0c';
        }
        break;
      }
      default:
        break;
    }
  }

  public getSnapshot(): ApplianceSnapshot {
    this.recomputeCategorySensors();
    const mode = this.getModeSpec(this.modeId);
    const phaseSpec = this.getCurrentPhaseSpec();
    const lock = this.evaluatePhysicalLock();
    const phaseDurSec = phaseSpec ? phaseSpec.duration_min * 60 : this.totalDurationSec;
    const phaseProgressPct =
      phaseDurSec > 0
        ? Math.min(100, Math.max(0, Math.round((this.phaseElapsedSec / phaseDurSec) * 100)))
        : 0;
    const isOn =
      this.modeId !== 'idle' &&
      this.modeId !== 'off' &&
      this.getCurrentPowerW() > this.manifest.standbyPowerW;

    return {
      id: this.manifest.id,
      uri: this.manifest.uri,
      name: this.manifest.name,
      shortName: this.manifest.shortName,
      tier: this.manifest.tier,
      room: this.manifest.room,
      category: this.manifest.category,
      implementationMode: this.manifest.implementationMode,
      modeId: mode.id,
      modeLabel: mode.label,
      phase: this.getCurrentPhaseName(),
      phaseIndex: this.phaseIndex,
      phaseProgressPct,
      currentPowerW: this.getCurrentPowerW(),
      noiseDb: mode.noiseDb ?? 0,
      remainingSec: Math.round(this.totalRemainingSec),
      remainingMin: Math.ceil(this.totalRemainingSec / 60),
      totalDurationMin: mode.durationMin,
      modifiable: lock.modifiable,
      cancellable: lock.cancellable,
      prepReady: this.prepReady,
      requiresPrep: this.manifest.physicalIoRequirements.requires_human_or_robot_prep,
      lockedReason: lock.reason,
      lockCode: lock.lockCode,
      holdReason: this.holdReason,
      curtailedFromMode: this.curtailedFromMode,
      isOn,
      sensors: structuredClone(this.sensors),
    };
  }

  public buildManifestJson(): Record<string, unknown> {
    return {
      protocol: PROTOCOL_VERSION,
      packet_type: 'SDK_MANIFEST',
      sdk_version: SDK_VERSION,
      device_uri: this.manifest.uri,
      implementation_mode: this.manifest.implementationMode,
      identity: {
        category: this.manifest.category,
        reference_class: this.manifest.referenceClass,
        reference_model: this.manifest.referenceModel,
        tier: this.manifest.tier,
        location: this.manifest.room,
        rated_voltage_v: this.manifest.ratedVoltageV,
        rated_frequency_hz: this.manifest.ratedFrequencyHz,
        max_rated_power_w: this.manifest.maxRatedPowerW,
        standby_power_w: this.manifest.standbyPowerW,
        edge_reflex_latency_ms: this.manifest.edgeReflexLatencyMs,
      },
      physical_io_requirements: this.manifest.physicalIoRequirements,
      operating_modes: this.manifest.modes.map((m) => ({
        mode_id: m.id,
        label: m.label,
        total_duration_min: m.durationMin,
        peak_power_w: m.powerW,
        ...(m.avgPowerW !== undefined ? { avg_power_w: m.avgPowerW } : {}),
        ...(m.estimatedEnergyWh !== undefined ? { estimated_energy_wh: m.estimatedEnergyWh } : {}),
        ...(m.estimatedCost !== undefined ? { estimated_cost: m.estimatedCost } : {}),
        ...(m.noiseDb !== undefined ? { acoustic_db: m.noiseDb } : {}),
        ...(m.phases ? { phases: m.phases } : {}),
        ...(m.post_transition_mode ? { post_transition_mode: m.post_transition_mode } : {}),
      })),
      deterministic_guards: this.manifest.deterministicGuards,
      telemetry_schema: this.manifest.telemetrySchema,
    };
  }

  public publishManifest(simTimeSec: number): HomeM2MPacket {
    return {
      id: nextCoreId('pkt'),
      tier: 'system1',
      latencyMs: this.manifest.edgeReflexLatencyMs,
      protocol: PROTOCOL_VERSION,
      simTimeSec,
      simTime: formatSimTime(simTimeSec),
      timestamp: Date.now(),
      packet_type: 'SDK_MANIFEST',
      sender: this.manifest.uri,
      receiver: 'agent://host/butler-robot',
      applianceId: this.manifest.id,
      severity: 'info',
      summaryKey: 'packet.manifest',
      summary: `${this.manifest.shortName}: SDK_MANIFEST v${SDK_VERSION} published`,
      payload: this.buildManifestJson(),
    };
  }

  public broadcastState(
    simTimeSec: number,
    summary: string,
    extraEvent?: Record<string, unknown>,
    severity: HomeM2MPacket['severity'] = 'info',
    summaryKey?: string
  ): HomeM2MPacket {
    const snap = this.getSnapshot();
    return {
      id: nextCoreId('pkt'),
      tier: 'system1',
      latencyMs: this.manifest.edgeReflexLatencyMs,
      protocol: PROTOCOL_VERSION,
      simTimeSec,
      simTime: formatSimTime(simTimeSec),
      timestamp: Date.now(),
      packet_type: 'STATE_BROADCAST',
      sender: this.manifest.uri,
      receiver: 'bus://atrium/broadcast',
      applianceId: this.manifest.id,
      severity,
      summaryKey,
      summary,
      payload: {
        mode: snap.modeId,
        phase: snap.phase,
        current_power_w: snap.currentPowerW,
        modifiable: snap.modifiable,
        prep_ready: snap.prepReady,
        sensors: snap.sensors,
        ...(extraEvent ?? {}),
      },
    };
  }

  public forceState(params: {
    modeId?: string;
    phase?: string;
    remainingSec?: number;
    prepReady?: boolean;
    sensors?: Partial<ApplianceSensors>;
    holdReason?: string;
    curtailedFromMode?: string;
  }): void {
    if (params.modeId !== undefined && this.hasMode(params.modeId)) {
      this.modeId = params.modeId;
      const spec = this.getModeSpec(this.modeId);
      this.totalDurationSec = spec.durationMin * 60;
      this.phaseIndex = 0;
      this.phaseElapsedSec = 0;
      if (spec.phases && spec.phases.length > 0 && params.phase) {
        const idx = spec.phases.findIndex((p) => p.phase === params.phase);
        if (idx >= 0) this.phaseIndex = idx;
      }
      const remainingPhasesSec = spec.phases
        ? spec.phases.slice(this.phaseIndex).reduce((s, p) => s + p.duration_min * 60, 0)
        : this.totalDurationSec;
      this.totalRemainingSec = params.remainingSec ?? remainingPhasesSec;
      if (
        params.remainingSec !== undefined &&
        spec.phases &&
        spec.phases[this.phaseIndex]?.duration_min > 0
      ) {
        const futureSec = spec.phases
          .slice(this.phaseIndex + 1)
          .reduce((s, p) => s + Math.max(0, p.duration_min * 60), 0);
        const currentPhaseDur = spec.phases[this.phaseIndex].duration_min * 60;
        this.phaseElapsedSec = Math.max(
          0,
          Math.min(currentPhaseDur, currentPhaseDur - (this.totalRemainingSec - futureSec))
        );
      }
    } else if (params.phase !== undefined) {
      const spec = this.getModeSpec(this.modeId);
      if (spec.phases) {
        const idx = spec.phases.findIndex((p) => p.phase === params.phase);
        if (idx >= 0) {
          this.phaseIndex = idx;
          this.phaseElapsedSec = 0;
        }
      }
    }
    if (params.remainingSec !== undefined) {
      this.totalRemainingSec = Math.max(0, params.remainingSec);
    }
    if (params.prepReady !== undefined) {
      this.prepReady = params.prepReady;
    }
    if (params.sensors) {
      this.sensors = { ...this.sensors, ...params.sensors };
    }
    this.holdReason = params.holdReason;
    this.heldTransitionTarget = undefined;
    this.curtailedFromMode = params.curtailedFromMode;
    this.revertState = undefined;
    this.recomputeCategorySensors();
  }

  /**
   * Determines whether advancing by `deltaSec` would transition into a different manifest phase.
   */
  public peekPhaseTransition(deltaSec: number): PhaseTransitionPreview {
    const mode = this.getModeSpec(this.modeId);
    const currentPowerW = this.getCurrentPowerW();
    const fromPhase = this.getCurrentPhaseName();

    if (this.heldTransitionTarget && mode.phases) {
      const next = mode.phases[this.heldTransitionTarget.phaseIndex];
      if (next) {
        return {
          willTransition: true,
          fromPhase,
          toPhase: next.phase,
          fromPowerW: currentPowerW,
          toPowerW: next.power_w,
          deltaW: next.power_w - currentPowerW,
        };
      }
    }

    if (!mode.phases || mode.phases.length === 0) {
      return {
        willTransition: false,
        fromPhase,
        fromPowerW: currentPowerW,
        toPowerW: currentPowerW,
        deltaW: 0,
      };
    }
    const phaseSpec = mode.phases[this.phaseIndex];
    if (!phaseSpec || phaseSpec.duration_min <= 0) {
      return {
        willTransition: false,
        fromPhase,
        fromPowerW: currentPowerW,
        toPowerW: currentPowerW,
        deltaW: 0,
      };
    }
    const durSec = phaseSpec.duration_min * 60;
    if (this.phaseElapsedSec + deltaSec >= durSec && this.phaseIndex + 1 < mode.phases.length) {
      const next = mode.phases[this.phaseIndex + 1];
      return {
        willTransition: true,
        fromPhase,
        toPhase: next.phase,
        fromPowerW: currentPowerW,
        toPowerW: next.power_w,
        deltaW: next.power_w - currentPowerW,
      };
    }

    return {
      willTransition: false,
      fromPhase,
      fromPowerW: currentPowerW,
      toPowerW: currentPowerW,
      deltaW: 0,
    };
  }

  /**
   * Deterministic command handler executing all System 1 guards (INVALID_MODE, PHYSICAL_LOCK, PREP_REQUIRED).
   */
  public receiveCommand(
    simTimeSec: number,
    requestedModeId: string,
    options: NodeCommandOptions = {}
  ): NodeCommandResult {
    const modeSpec = this.manifest.modes.find((m) => m.id === requestedModeId);
    if (!modeSpec) {
      return {
        status: 'NACK',
        reason: 'INVALID_MODE',
        snapshot: this.getSnapshot(),
        packet: {
          id: nextCoreId('pkt'),
          tier: 'system1',
          latencyMs: this.manifest.edgeReflexLatencyMs,
          protocol: PROTOCOL_VERSION,
          simTimeSec,
          simTime: formatSimTime(simTimeSec),
          timestamp: Date.now(),
          packet_type: 'SDK_RESPONSE',
          sender: this.manifest.uri,
          receiver: 'agent://host/butler-robot',
          applianceId: this.manifest.id,
          severity: 'warning',
          summary: `${this.manifest.shortName}: NACK INVALID_MODE (${requestedModeId})`,
          payload: { status: 'NACK', reason: 'INVALID_MODE', requested_mode: requestedModeId },
        },
      };
    }

    // 1. PHYSICAL_LOCK guard
    const lock = this.evaluatePhysicalLock();
    if (!lock.modifiable && requestedModeId !== this.modeId) {
      return {
        status: 'NACK',
        reason: 'PHYSICAL_LOCK',
        lockCode: lock.lockCode,
        snapshot: this.getSnapshot(),
        packet: {
          id: nextCoreId('pkt'),
          tier: 'system1',
          latencyMs: this.manifest.edgeReflexLatencyMs,
          protocol: PROTOCOL_VERSION,
          simTimeSec,
          simTime: formatSimTime(simTimeSec),
          timestamp: Date.now(),
          packet_type: 'SDK_RESPONSE',
          sender: this.manifest.uri,
          receiver: 'agent://host/butler-robot',
          applianceId: this.manifest.id,
          severity: 'danger',
          summaryKey: 'packet.nackLock',
          summary: `${this.manifest.shortName}: NACK PHYSICAL_LOCK (${this.getCurrentPhaseName()} / ${lock.lockCode ?? 'LOCK'})`,
          payload: {
            status: 'NACK',
            reason: 'PHYSICAL_LOCK',
            lock_code: lock.lockCode ?? 'PHYSICAL_LOCK',
            current_phase: this.getCurrentPhaseName(),
            requested_mode: requestedModeId,
            detail: lock.reason,
          },
        },
      };
    }

    // 2. PREP_REQUIRED guard
    const needsPrep =
      this.manifest.physicalIoRequirements.requires_human_or_robot_prep &&
      !modeSpec.exemptFromPrep &&
      requestedModeId !== 'idle' &&
      requestedModeId !== 'off';
    if (needsPrep && !this.prepReady && !options.bypassPrepCheck) {
      const requiredActions = this.manifest.physicalIoRequirements.prep_actions ?? ['Physical loading'];
      return {
        status: 'NACK',
        reason: 'PREP_REQUIRED',
        requiredActions,
        snapshot: this.getSnapshot(),
        packet: {
          id: nextCoreId('pkt'),
          tier: 'system1',
          latencyMs: this.manifest.edgeReflexLatencyMs,
          protocol: PROTOCOL_VERSION,
          simTimeSec,
          simTime: formatSimTime(simTimeSec),
          timestamp: Date.now(),
          packet_type: 'SDK_RESPONSE',
          sender: this.manifest.uri,
          receiver: 'agent://host/butler-robot',
          applianceId: this.manifest.id,
          severity: 'warning',
          summaryKey: 'packet.nackPrep',
          summary: `${this.manifest.shortName}: NACK PREP_REQUIRED (${requiredActions[0]})`,
          payload: {
            status: 'NACK',
            reason: 'PREP_REQUIRED',
            requested_mode: requestedModeId,
            required_actions: requiredActions,
            prep_duration_min: this.manifest.physicalIoRequirements.prep_duration_min ?? 1.5,
          },
        },
      };
    }

    if (
      options.revertToPreviousMode &&
      options.durationMin &&
      options.durationMin > 0 &&
      this.modeId !== requestedModeId
    ) {
      this.revertState = {
        modeId: this.modeId,
        remainingSec: options.durationMin * 60,
      };
    } else if (!options.curtailedFromMode) {
      this.revertState = undefined;
    }

    this.holdReason = undefined;
    this.heldTransitionTarget = undefined;
    this.curtailedFromMode = options.curtailedFromMode;
    this.modeId = requestedModeId;
    this.phaseIndex = 0;
    this.phaseElapsedSec = 0;
    this.totalDurationSec =
      options.durationMin !== undefined ? options.durationMin * 60 : modeSpec.durationMin * 60;
    this.totalRemainingSec = this.totalDurationSec;

    if (options.sensorPatch) {
      this.sensors = { ...this.sensors, ...options.sensorPatch };
    }

    this.recomputeCategorySensors();
    const snap = this.getSnapshot();

    return {
      status: 'ACK',
      snapshot: snap,
      packet: {
        id: nextCoreId('pkt'),
        tier: 'system1',
        latencyMs: this.manifest.edgeReflexLatencyMs,
        protocol: PROTOCOL_VERSION,
        simTimeSec,
        simTime: formatSimTime(simTimeSec),
        timestamp: Date.now(),
        packet_type: 'SDK_RESPONSE',
        sender: this.manifest.uri,
        receiver: 'agent://host/butler-robot',
        applianceId: this.manifest.id,
        severity: 'success',
        summaryKey: 'packet.ack',
        summary: `${this.manifest.shortName}: ACK (${modeSpec.label} · ${snap.currentPowerW}W)`,
        payload: {
          status: 'ACK',
          applied_mode: modeSpec.id,
          phase: snap.phase,
          current_power_w: snap.currentPowerW,
          remaining_min: snap.remainingMin,
        },
      },
    };
  }

  /**
   * Advances the appliance state machine by `deltaSec` seconds using manifest-defined phases.
   */
  public tick(simTimeSec: number, deltaSec: number, allowPhasePowerIncrease = true): HomeM2MPacket[] {
    const emitted: HomeM2MPacket[] = [];
    const deltaMin = deltaSec / 60;

    // Temporary yield restore timer
    if (this.revertState) {
      this.revertState.remainingSec -= deltaSec;
      if (this.revertState.remainingSec <= 0) {
        const restoreMode = this.revertState.modeId;
        this.revertState = undefined;
        emitted.push(
          this.broadcastState(
            simTimeSec,
            `${this.manifest.shortName}: Temporary yield elapsed — requesting restore to ${restoreMode}`,
            { event: 'POWER_YIELD_COMPLETE', restore_mode: restoreMode },
            'info'
          )
        );
      }
    }

    // Category-keyed continuous sensor physics
    if (this.manifest.category === 'inverter_room_air_conditioner') {
      const outdoor = this.sensors.outdoor_temp_c ?? 31.5;
      const current = this.sensors.room_temp_c ?? 25.2;
      const target = this.sensors.target_temp_c ?? 25.0;
      let nextTemp = current;
      if (this.modeId === 'power_cool') {
        nextTemp = Math.max(target, current - 0.35 * deltaMin);
      } else if (this.modeId === 'stable_cool') {
        nextTemp = current + (target - current) * Math.min(1, 0.25 * deltaMin);
      } else if (this.modeId === 'dehumidify_eco') {
        nextTemp = current + (target + 0.4 - current) * Math.min(1, 0.15 * deltaMin);
      } else {
        nextTemp = Math.min(outdoor, current + 0.1 * deltaMin);
      }
      this.sensors.room_temp_c = Number(nextTemp.toFixed(1));
      this.recomputeCategorySensors();
    }

    if (this.manifest.category === 'steam_convection_microwave_oven') {
      const chamber = this.sensors.chamber_temp_c ?? 24;
      if (this.modeId === 'oven_grill') {
        this.sensors.chamber_temp_c = Math.round(Math.min(220, chamber + 25 * deltaMin));
      } else if (this.modeId !== 'idle') {
        this.sensors.chamber_temp_c = Math.round(Math.min(95, chamber + 12 * deltaMin));
      } else {
        this.sensors.chamber_temp_c = Math.round(Math.max(24, chamber - 6 * deltaMin));
      }
    }

    if (this.manifest.category === 'precision_electric_kettle') {
      const target = this.sensors.target_water_temp_c ?? 90;
      const current = this.sensors.water_temp_c ?? 24;
      if (this.modeId === 'boil') {
        this.sensors.water_temp_c = Math.round(Math.min(target, current + 25 * deltaMin));
      } else {
        this.sensors.water_temp_c = Math.round(Math.max(24, current - 2 * deltaMin));
      }
    }

    // If held waiting for power admission on next phase, resume if allowed
    if (this.heldTransitionTarget) {
      if (!allowPhasePowerIncrease) {
        return emitted;
      }
      const targetIdx = this.heldTransitionTarget.phaseIndex;
      this.holdReason = undefined;
      this.heldTransitionTarget = undefined;
      const mode = this.getModeSpec(this.modeId);
      if (mode.phases && mode.phases[targetIdx]) {
        this.phaseIndex = targetIdx;
        this.phaseElapsedSec = 0;
        const nextPhase = mode.phases[targetIdx];
        this.recomputeCategorySensors();
        emitted.push(
          this.broadcastState(
            simTimeSec,
            `${this.manifest.shortName}: Budget granted — entered ${nextPhase.phase} (${nextPhase.power_w}W)`,
            {
              event: 'PHASE_CHANGED',
              phase: nextPhase.phase,
              modifiable: nextPhase.modifiable,
              lock_code: nextPhase.lock_code,
            },
            nextPhase.modifiable ? 'info' : 'warning'
          )
        );
      }
    }

    const mode = this.getModeSpec(this.modeId);
    if (this.modeId === 'idle' || this.modeId === 'off' || mode.durationMin === 0) {
      return emitted;
    }

    if (mode.phases && mode.phases.length > 0) {
      const phaseSpec = mode.phases[this.phaseIndex];
      if (!phaseSpec || phaseSpec.duration_min <= 0) return emitted;
      const phaseDurSec = phaseSpec.duration_min * 60;
      this.phaseElapsedSec += deltaSec;
      this.totalRemainingSec = Math.max(0, this.totalRemainingSec - deltaSec);

      if (this.phaseElapsedSec >= phaseDurSec) {
        if (this.phaseIndex + 1 < mode.phases.length) {
          const nextPhase = mode.phases[this.phaseIndex + 1];
          if (nextPhase.power_w > phaseSpec.power_w && !allowPhasePowerIncrease) {
            this.phaseElapsedSec = phaseDurSec;
            this.heldTransitionTarget = { phaseIndex: this.phaseIndex + 1, powerW: nextPhase.power_w };
            this.holdReason = `HOLD_FOR_BUDGET (next phase ${nextPhase.phase} requires ${nextPhase.power_w}W)`;
            return emitted;
          }
          this.phaseIndex += 1;
          this.phaseElapsedSec = 0;
          this.recomputeCategorySensors();
          emitted.push(
            this.broadcastState(
              simTimeSec,
              `${this.manifest.shortName}: Entered phase "${nextPhase.phase}" (${nextPhase.power_w}W)${
                nextPhase.lock_code ? ` [${nextPhase.lock_code}]` : ''
              }`,
              {
                event: 'PHASE_CHANGED',
                phase: nextPhase.phase,
                modifiable: nextPhase.modifiable,
                lock_code: nextPhase.lock_code,
              },
              nextPhase.modifiable ? 'info' : 'warning'
            )
          );
        } else {
          // Final phase completed
          emitted.push(...this.completeModeCycle(simTimeSec, mode));
        }
      }
    } else if (this.totalRemainingSec > 0) {
      this.totalRemainingSec = Math.max(0, this.totalRemainingSec - deltaSec);
      if (this.totalRemainingSec === 0) {
        emitted.push(...this.completeModeCycle(simTimeSec, mode));
      }
    }

    return emitted;
  }

  private completeModeCycle(simTimeSec: number, completedMode: ApplianceModeSpec): HomeM2MPacket[] {
    const nextModeId = completedMode.post_transition_mode ?? 'idle';
    this.modeId = nextModeId;
    this.phaseIndex = 0;
    this.phaseElapsedSec = 0;
    this.totalRemainingSec = 0;
    this.totalDurationSec = 0;
    this.curtailedFromMode = undefined;
    this.holdReason = undefined;
    this.heldTransitionTarget = undefined;

    // Reset prepReady after a physical cycle completes so next cook requires fresh prep
    if (this.manifest.physicalIoRequirements.requires_human_or_robot_prep) {
      this.prepReady = false;
    }

    this.recomputeCategorySensors();

    const eventName =
      this.manifest.category === 'pressure_ih_rice_cooker'
        ? 'COOKING_COMPLETED'
        : this.manifest.category === 'steam_convection_microwave_oven'
          ? 'HEATING_COMPLETED'
          : this.manifest.category === 'heat_pump_drum_washer_dryer'
            ? 'WASH_COMPLETED'
            : this.manifest.category === 'precision_electric_kettle'
              ? 'TARGET_TEMP_REACHED'
              : this.manifest.category === 'hybrid_bath_water_heater'
                ? 'BATH_READY'
                : this.manifest.category === 'autonomous_slam_robot_vacuum'
                  ? completedMode.id === 'dock_empty_bin'
                    ? 'BIN_EMPTIED'
                    : 'CLEANING_COMPLETED'
                  : 'CYCLE_COMPLETED';

    const extraPayload: Record<string, unknown> = {
      event: eventName,
      completed_mode: completedMode.id,
      next_mode: nextModeId,
    };
    if (this.manifest.category === 'heat_pump_drum_washer_dryer') {
      extraPayload.needs_hanging = completedMode.id !== 'wash_and_dry';
    }
    if (this.manifest.category === 'precision_electric_kettle') {
      extraPayload.water_temp_c = this.sensors.target_water_temp_c ?? 90;
    }

    return [
      this.broadcastState(
        simTimeSec,
        `${this.manifest.shortName}: ${completedMode.label} completed -> ${nextModeId}`,
        extraPayload,
        'success'
      ),
    ];
  }
}
