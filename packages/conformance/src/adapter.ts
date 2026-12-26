// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  ApplianceNode,
  M2MBus,
  createBuiltinManifests,
  DEFAULT_REFERENCE_PROFILE,
} from '@atrium-protocol/appliance-sdk';
import {
  formatSimTime,
  validateAndNormalizeManifest,
  type ApplianceManifest,
  type ApplianceSnapshot,
  type BuiltinApplianceId,
  type PowerBudgetSource,
  type ReferenceProfile,
} from '@atrium-protocol/protocol';
import type {
  ConformanceCommandResult,
  ConformanceCurtailmentResult,
  ConformanceNodeAdapter,
  ConformanceResetContext,
} from './types.js';

const BACKGROUND_LOAD_ID = '__conformance-bg-load__';

function createBackgroundLoadNode(
  loadW: number,
  profile: ReferenceProfile,
  breakerHardLimitW: number
): ApplianceNode {
  const manifest: ApplianceManifest = {
    id: BACKGROUND_LOAD_ID,
    uri: `sdk://appliance/${BACKGROUND_LOAD_ID}`,
    name: 'Conformance Synthetic Background Load',
    shortName: 'BG-Load',
    tier: 1,
    room: 'hallway',
    category: 'hybrid_bath_water_heater',
    implementationMode: 'native_sdk',
    referenceClass: 'synthetic_conformance_load',
    referenceModel: 'Synthetic Locked Background Load',
    ratedVoltageV: profile.grid.nominal_voltage_v,
    ratedFrequencyHz: profile.grid.frequency_hz,
    maxRatedPowerW: loadW,
    standbyPowerW: 0,
    edgeReflexLatencyMs: 1,
    physicalIoRequirements: {
      requires_human_or_robot_prep: false,
      notes: 'Synthetic locked background load used during conformance testing.',
    },
    deterministicGuards: {
      fast_gate_enabled: false,
      breaker_hard_limit_w: breakerHardLimitW,
      curtailment_priority: 100,
      curtailment_fallback_mode: 'bg_active',
      physical_locks: [
        {
          when_phase_in: ['locked_load'],
          when_mode_is: 'bg_active',
          reject_commands: ['mode_change', 'cancel', 'curtail'],
          response_status: 'NACK',
          error_code: 'PHYSICAL_LOCK',
          reason: 'Synthetic background load is locked for deterministic conformance testing.',
        },
      ],
    },
    telemetrySchema: {},
    defaultModeId: 'bg_active',
    modes: [
      {
        id: 'bg_active',
        label: 'Locked Background Load',
        powerW: loadW,
        durationMin: 0,
        noiseDb: 0,
        description: 'Constant non-modifiable background load.',
        phases: [
          {
            phase: 'locked_load',
            duration_min: 0,
            power_w: loadW,
            modifiable: false,
            cancellable: false,
            lock_code: 'CONFORMANCE_BG_LOCK',
          },
        ],
      },
    ],
  };

  return new ApplianceNode(manifest, { modeId: 'bg_active', phase: 'locked_load' });
}

/**
 * Built-in ConformanceNodeAdapter backed by `@atrium-protocol/appliance-sdk`'s
 * `ApplianceNode` and `M2MBus`. Rebuilds both target node and bus on every `reset()`
 * so zero state leaks between conformance checks.
 */
export class ApplianceNodeConformanceAdapter implements ConformanceNodeAdapter {
  private readonly rawManifestJson: unknown;
  private readonly prebuiltManifest?: ApplianceManifest;
  private bus: M2MBus | null = null;
  private targetNode: ApplianceNode | null = null;

  constructor(source: { manifestJson: unknown } | { manifest: ApplianceManifest }) {
    if ('manifest' in source) {
      this.prebuiltManifest = structuredClone(source.manifest);
      const tempNode = new ApplianceNode(this.prebuiltManifest);
      this.rawManifestJson = tempNode.buildManifestJson();
    } else {
      this.rawManifestJson = structuredClone(source.manifestJson);
    }
  }

  public getManifestJson(): unknown {
    return structuredClone(this.rawManifestJson);
  }

  public reset(context: ConformanceResetContext): void {
    const manifest = this.resolveManifest(context.breakerHardLimitW);
    const targetNode = new ApplianceNode(manifest);
    const nodes: ApplianceNode[] = [targetNode];

    if (context.backgroundLoadW > 0) {
      nodes.push(
        createBackgroundLoadNode(
          Math.round(context.backgroundLoadW),
          context.profile,
          context.breakerHardLimitW
        )
      );
    }

    this.targetNode = targetNode;
    this.bus = new M2MBus(nodes, {
      breakerHardLimitW: context.breakerHardLimitW,
      availablePowerBudgetW: context.availablePowerBudgetW,
      cautionThresholdRatio: context.profile.power_budget.caution_threshold_ratio,
      source: context.profile.power_budget.source,
      updatedAtSimTime: formatSimTime(context.simTimeSec),
    });
  }

  public getSnapshot(): ApplianceSnapshot {
    return this.requireNode().getSnapshot();
  }

  public getTotalPowerW(): number {
    return this.requireBus().getTotalPowerW();
  }

  public forceState(params: {
    modeId?: string;
    phase?: string;
    prepReady?: boolean;
  }): void {
    this.requireNode().forceState(params);
  }

  public markPrepReady(ready: boolean): void {
    this.requireNode().markPrepReady(ready);
  }

  public dispatchCommand(params: {
    modeId: string;
    simTimeSec: number;
    bypassPrepCheck?: boolean;
  }): ConformanceCommandResult {
    const bus = this.requireBus();
    const node = this.requireNode();
    const res = bus.dispatchCommand({
      targetId: node.id,
      modeId: params.modeId,
      simTimeSec: params.simTimeSec,
      sender: 'agent://host/butler-robot',
      reason: 'Conformance verification command',
      options: {
        bypassPrepCheck: params.bypassPrepCheck,
      },
    });
    return {
      status: res.status,
      rejectionCode: res.rejectionCode,
      lockCode: res.lockCode,
      requiredActions: res.requiredActions,
      excessW: res.excessW,
      packets: res.packets,
      snapshot: res.snapshot,
    };
  }

  public setPowerBudget(params: {
    availablePowerBudgetW: number;
    source: PowerBudgetSource;
    simTimeSec: number;
  }): ConformanceCurtailmentResult {
    const bus = this.requireBus();
    const node = this.requireNode();
    const { curtailment } = bus.setPowerBudget(
      params.availablePowerBudgetW,
      params.source,
      params.simTimeSec
    );
    return {
      curtailed: curtailment.curtailed,
      skippedLocked: curtailment.skippedLocked,
      remainingOverBudgetW: curtailment.remainingOverBudgetW,
      packets: curtailment.packets,
      snapshot: node.getSnapshot(),
      totalPowerW: bus.getTotalPowerW(),
    };
  }

  private resolveManifest(breakerHardLimitW: number): ApplianceManifest {
    if (this.prebuiltManifest) {
      return structuredClone(this.prebuiltManifest);
    }
    const normalized = validateAndNormalizeManifest(this.rawManifestJson, breakerHardLimitW);
    if (!normalized.ok) {
      throw new Error(`Invalid SDK_MANIFEST: ${normalized.errors.join('; ')}`);
    }
    return normalized.manifest;
  }

  private requireBus(): M2MBus {
    if (!this.bus) {
      throw new Error('ConformanceNodeAdapter.reset() must be called before invoking bus methods.');
    }
    return this.bus;
  }

  private requireNode(): ApplianceNode {
    if (!this.targetNode) {
      throw new Error('ConformanceNodeAdapter.reset() must be called before invoking node methods.');
    }
    return this.targetNode;
  }
}

export function createManifestAdapter(manifestJson: unknown): ApplianceNodeConformanceAdapter {
  return new ApplianceNodeConformanceAdapter({ manifestJson });
}

export function createBuiltinManifestJson(
  applianceId: BuiltinApplianceId,
  profile: ReferenceProfile = DEFAULT_REFERENCE_PROFILE
): Record<string, unknown> {
  const manifests = createBuiltinManifests(profile);
  const manifest = manifests[applianceId];
  return new ApplianceNode(manifest).buildManifestJson();
}
