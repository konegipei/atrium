// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  ALL_BUILTIN_APPLIANCE_IDS,
  ApplianceNode,
  DEFAULT_REFERENCE_PROFILE,
  M2MBus,
  createBuiltinManifests,
  createDefaultPowerBudget,
  getReferenceProfile,
  listReferenceProfiles,
} from '@atrium-protocol/appliance-sdk';
import {
  formatSimTime,
  validateAndNormalizeManifest,
  type ApplianceId,
  type ApplianceManifest,
  type ApplianceSnapshot,
  type HomeM2MPacket,
  type PowerBudgetSource,
  type PowerBudgetState,
  type ReferenceProfile,
} from '@atrium-protocol/protocol';
import { isRecord } from './protocol.js';

export const DEFAULT_START_SIM_TIME_SEC = 15 * 3600 + 30 * 60; // 15:30:00
export const MAX_PACKET_HISTORY = 200;
export const MAX_REGISTERED_NODES = 32;
export const MAX_ADVANCE_SECONDS = 86400;
export const MIN_POWER_BUDGET_W = 500;

const VALID_BUDGET_SOURCES = new Set<PowerBudgetSource>([
  'static_contract',
  'dynamic_solar_battery',
  'demand_response',
  'tariff_cap',
]);

export interface AtriumBusSessionOptions {
  profile?: ReferenceProfile;
  initialBudgetW?: number;
  initialManifests?: readonly unknown[];
  simTimeSec?: number;
}

export interface AtriumBusStatus {
  simTimeSec: number;
  simTime: string;
  profile: ReferenceProfile;
  powerBudget: PowerBudgetState;
  totalPowerW: number;
  nodeCount: number;
  appliances: Record<string, ApplianceSnapshot>;
}

function collectSemanticManifestErrors(
  rawManifest: unknown,
  normalized: ApplianceManifest
): string[] {
  const errors: string[] = [];
  if (!isRecord(rawManifest)) {
    return ['Manifest must be a JSON object.'];
  }
  if (typeof rawManifest.sdk_version !== 'string' || rawManifest.sdk_version.trim().length === 0) {
    errors.push('sdk_version must be a non-empty string.');
  }

  const rawModes = Array.isArray(rawManifest.operating_modes) ? rawManifest.operating_modes : [];
  const modeIds = new Set<string>();
  for (let i = 0; i < rawModes.length; i++) {
    const mo = isRecord(rawModes[i]) ? rawModes[i] : undefined;
    if (!mo) {
      errors.push(`operating_modes[${i}] must be an object.`);
      continue;
    }
    const modeId = typeof mo.mode_id === 'string' ? mo.mode_id.trim() : '';
    if (modeId) {
      if (modeIds.has(modeId)) {
        errors.push(`Duplicate mode_id "${modeId}" in operating_modes.`);
      }
      modeIds.add(modeId);
    }
  }

  if (normalized.standbyPowerW > normalized.maxRatedPowerW) {
    errors.push(
      `identity.standby_power_w (${normalized.standbyPowerW}W) exceeds identity.max_rated_power_w (${normalized.maxRatedPowerW}W).`
    );
  }

  const guards = isRecord(rawManifest.deterministic_guards) ? rawManifest.deterministic_guards : {};
  if (guards.curtailment_priority !== undefined) {
    const p = guards.curtailment_priority;
    if (typeof p !== 'number' || !Number.isInteger(p) || p < 1 || p > 100) {
      errors.push('deterministic_guards.curtailment_priority must be an integer between 1 and 100.');
    }
  }
  if (guards.curtailment_fallback_mode !== undefined) {
    const fallback = guards.curtailment_fallback_mode;
    if (typeof fallback !== 'string' || !modeIds.has(fallback)) {
      errors.push(
        `deterministic_guards.curtailment_fallback_mode "${String(fallback)}" does not exist in operating_modes.`
      );
    }
  }

  return errors;
}

/**
 * Stateful headless Atrium System 1 M2M Bus session exposed over MCP.
 * Every mode command strictly traverses `M2MBus.dispatchCommand()` (zero bypasses).
 */
export class AtriumBusSession {
  private profile: ReferenceProfile;
  private bus!: M2MBus;
  private simTimeSec: number;
  private packets: HomeM2MPacket[] = [];
  private unsubscribeBus?: () => void;

  constructor(options: AtriumBusSessionOptions = {}) {
    this.profile = structuredClone(options.profile ?? DEFAULT_REFERENCE_PROFILE);
    this.simTimeSec = options.simTimeSec ?? DEFAULT_START_SIM_TIME_SEC;
    this.initializeBus(this.profile, options.initialBudgetW);

    if (options.initialManifests && options.initialManifests.length > 0) {
      for (const raw of options.initialManifests) {
        const res = this.registerManifest(raw);
        if (!res.ok) {
          throw new Error(`Invalid startup manifest: ${res.errors.join('; ')}`);
        }
      }
    }
  }

  private createInitialNodes(profile: ReferenceProfile): ApplianceNode[] {
    const manifests = createBuiltinManifests(profile);
    return ALL_BUILTIN_APPLIANCE_IDS.map((id) => {
      const manifest = manifests[id];
      switch (id) {
        case 'butler-dock-01':
          return new ApplianceNode(manifest, {
            modeId: 'idle',
            sensors: { robot_docked: false, docked_robot_soc_pct: 86 },
          });
        case 'tv-01':
          return new ApplianceNode(manifest, { modeId: 'idle' });
        case 'ac-01':
          return new ApplianceNode(manifest, {
            modeId: 'stable_cool',
            sensors: { room_temp_c: 25.2, target_temp_c: 25.0, outdoor_temp_c: 31.5 },
          });
        case 'robo-vac-01':
          return new ApplianceNode(manifest, {
            modeId: 'dock_charge_only',
            sensors: { current_room: 'dock', uncleaned_rooms: [], battery_pct: 94 },
          });
        case 'fridge-01':
          return new ApplianceNode(manifest, {
            modeId: 'normal_cooling',
            sensors: { zone_mode: 'chilled_0c' },
          });
        case 'oven-01':
          return new ApplianceNode(manifest, {
            modeId: 'idle',
            prepReady: false,
            sensors: { chamber_temp_c: 24, reserved_menu: null },
          });
        case 'washer-01':
          return new ApplianceNode(manifest, {
            modeId: 'idle',
            prepReady: false,
            sensors: { turbidity: 'normal', load_kg: 4.5 },
          });
        case 'water-heater-01':
          return new ApplianceNode(manifest, {
            modeId: 'idle',
            sensors: { bath_target_time: '20:30', bath_temp_c: 41 },
          });
        case 'kettle-01':
          return new ApplianceNode(manifest, {
            modeId: 'idle',
            prepReady: false,
            sensors: { water_temp_c: 24, target_water_temp_c: 90 },
          });
        case 'lighting-all':
          return new ApplianceNode(manifest, { modeId: 'eco' });
        case 'rice-cooker-01':
          return new ApplianceNode(manifest, {
            modeId: 'sweet_soak',
            phase: 'soaking',
            remainingSec: 56 * 60,
            prepReady: true,
            sensors: { rice_amount_go: 3 },
          });
      }
    });
  }

  private initializeBus(profile: ReferenceProfile, initialBudgetW?: number): void {
    this.unsubscribeBus?.();
    this.profile = structuredClone(profile);
    this.packets = [];

    const budget = createDefaultPowerBudget(this.profile, formatSimTime(this.simTimeSec));
    if (initialBudgetW !== undefined) {
      if (
        typeof initialBudgetW !== 'number' ||
        !Number.isFinite(initialBudgetW) ||
        initialBudgetW < MIN_POWER_BUDGET_W ||
        initialBudgetW > budget.breakerHardLimitW
      ) {
        throw new Error(
          `initialBudgetW must be a finite number between ${MIN_POWER_BUDGET_W} and ${budget.breakerHardLimitW}.`
        );
      }
      budget.availablePowerBudgetW = Math.round(initialBudgetW);
    }

    const nodes = this.createInitialNodes(this.profile);
    this.bus = new M2MBus(nodes, budget);
    this.unsubscribeBus = this.bus.subscribe((pkt) => {
      this.packets = [pkt, ...this.packets].slice(0, MAX_PACKET_HISTORY);
    });

    for (const node of this.bus.getAllNodes()) {
      this.bus.emit(node.publishManifest(this.simTimeSec));
    }
  }

  public getStatus(): AtriumBusStatus {
    return {
      simTimeSec: this.simTimeSec,
      simTime: formatSimTime(this.simTimeSec),
      profile: structuredClone(this.profile),
      powerBudget: this.bus.getPowerBudget(),
      totalPowerW: this.bus.getTotalPowerW(),
      nodeCount: this.bus.getAllNodes().length,
      appliances: this.bus.getSnapshots(),
    };
  }

  public getPackets(limit = 50): HomeM2MPacket[] {
    const clamped = Math.max(1, Math.min(MAX_PACKET_HISTORY, Math.floor(limit)));
    return this.packets.slice(0, clamped);
  }

  public listProfiles(): readonly ReferenceProfile[] {
    return listReferenceProfiles();
  }

  public getManifestJson(applianceId: string): Record<string, unknown> | null {
    const node = this.bus.getNode(applianceId as ApplianceId);
    if (!node) return null;
    return node.buildManifestJson();
  }

  public dispatchCommand(params: {
    applianceId: string;
    modeId: string;
    durationMin?: number;
    revertToPreviousMode?: boolean;
    reason?: string;
  }) {
    const node = this.bus.getNode(params.applianceId as ApplianceId);
    if (!node) {
      return {
        ok: false as const,
        error: `Unknown appliance_id: "${params.applianceId}".`,
      };
    }
    if (typeof params.modeId !== 'string' || params.modeId.trim().length === 0) {
      return {
        ok: false as const,
        error: 'mode_id must be a non-empty string.',
      };
    }
    if (
      params.durationMin !== undefined &&
      (typeof params.durationMin !== 'number' ||
        !Number.isFinite(params.durationMin) ||
        params.durationMin < 0)
    ) {
      return {
        ok: false as const,
        error: 'duration_min must be a non-negative finite number.',
      };
    }

    const res = this.bus.dispatchCommand({
      targetId: params.applianceId as ApplianceId,
      modeId: params.modeId,
      simTimeSec: this.simTimeSec,
      sender: 'agent://host/butler-robot',
      reason: params.reason ?? 'MCP client command',
      options: {
        durationMin: params.durationMin,
        revertToPreviousMode: params.revertToPreviousMode,
      },
    });

    return {
      ok: true as const,
      status: res.status,
      rejection_code: res.rejectionCode ?? null,
      lock_code: res.lockCode ?? null,
      excess_w: res.excessW ?? 0,
      required_actions: res.requiredActions ?? [],
      total_power_w: this.bus.getTotalPowerW(),
      available_power_budget_w: this.bus.getPowerBudget().availablePowerBudgetW,
      packets: res.packets,
      snapshot: res.snapshot,
    };
  }

  public setPowerBudget(params: { availablePowerBudgetW: unknown; source?: unknown }) {
    const rawBudget = params.availablePowerBudgetW;
    const hardLimitW = this.bus.getPowerBudget().breakerHardLimitW;

    if (typeof rawBudget !== 'number' || !Number.isFinite(rawBudget)) {
      return {
        ok: false as const,
        error: 'available_power_budget_w must be a finite number.',
      };
    }
    if (rawBudget < MIN_POWER_BUDGET_W || rawBudget > hardLimitW) {
      return {
        ok: false as const,
        error: `available_power_budget_w must be between ${MIN_POWER_BUDGET_W} and breaker_hard_limit_w (${hardLimitW}W).`,
      };
    }

    const source: PowerBudgetSource =
      params.source === undefined
        ? 'demand_response'
        : typeof params.source === 'string' && VALID_BUDGET_SOURCES.has(params.source as PowerBudgetSource)
          ? (params.source as PowerBudgetSource)
          : (null as unknown as PowerBudgetSource);

    if (!source) {
      return {
        ok: false as const,
        error: `Invalid source "${String(params.source)}". Expected one of: ${Array.from(VALID_BUDGET_SOURCES).join(', ')}.`,
      };
    }

    const result = this.bus.setPowerBudget(Math.round(rawBudget), source, this.simTimeSec);
    return {
      ok: true as const,
      power_budget: result.budget,
      total_power_w: this.bus.getTotalPowerW(),
      curtailment: result.curtailment,
    };
  }

  public markPrepReady(params: { applianceId: string; ready: unknown }) {
    const node = this.bus.getNode(params.applianceId as ApplianceId);
    if (!node) {
      return {
        ok: false as const,
        error: `Unknown appliance_id: "${params.applianceId}".`,
      };
    }
    if (typeof params.ready !== 'boolean') {
      return {
        ok: false as const,
        error: 'ready must be a boolean.',
      };
    }

    node.markPrepReady(params.ready);
    const pkt = node.broadcastState(
      this.simTimeSec,
      params.ready
        ? `${node.manifest.shortName}: Physical prep marked ready`
        : `${node.manifest.shortName}: Physical prep reset`,
      {
        event: params.ready ? 'ROBOT_PREP_COMPLETED' : 'PREP_RESET',
        appliance_id: node.id,
      },
      params.ready ? 'success' : 'info'
    );
    this.bus.emit(pkt);

    return {
      ok: true as const,
      snapshot: node.getSnapshot(),
      packet: pkt,
    };
  }

  public advanceTime(seconds: unknown) {
    if (
      typeof seconds !== 'number' ||
      !Number.isFinite(seconds) ||
      seconds <= 0 ||
      seconds > MAX_ADVANCE_SECONDS
    ) {
      return {
        ok: false as const,
        error: `seconds must be a finite number in (0, ${MAX_ADVANCE_SECONDS}].`,
      };
    }

    const emitted: HomeM2MPacket[] = [];
    let remaining = seconds;
    while (remaining > 0) {
      const chunk = Math.min(60, remaining);
      this.simTimeSec += chunk;
      emitted.push(...this.bus.tickAll(this.simTimeSec, chunk));
      remaining -= chunk;
    }

    return {
      ok: true as const,
      advanced_seconds: seconds,
      sim_time_sec: this.simTimeSec,
      sim_time: formatSimTime(this.simTimeSec),
      total_power_w: this.bus.getTotalPowerW(),
      available_power_budget_w: this.bus.getPowerBudget().availablePowerBudgetW,
      emitted_packets: emitted,
      appliances: this.bus.getSnapshots(),
    };
  }

  public registerManifest(
    rawManifest: unknown
  ):
    | { ok: true; appliance_id: string; snapshot: ApplianceSnapshot; packet: HomeM2MPacket }
    | { ok: false; errors: string[] } {
    const hardLimitW = this.bus.getPowerBudget().breakerHardLimitW;
    const normalized = validateAndNormalizeManifest(rawManifest, hardLimitW);
    if (!normalized.ok) {
      return normalized;
    }

    const semanticErrors = collectSemanticManifestErrors(rawManifest, normalized.manifest);
    if (semanticErrors.length > 0) {
      return { ok: false, errors: semanticErrors };
    }

    const alreadyExists = Boolean(this.bus.getNode(normalized.manifest.id));
    if (!alreadyExists && this.bus.getAllNodes().length >= MAX_REGISTERED_NODES) {
      return {
        ok: false,
        errors: [`Maximum registered node limit (${MAX_REGISTERED_NODES}) reached.`],
      };
    }

    const node = new ApplianceNode(normalized.manifest, {
      modeId: normalized.manifest.defaultModeId,
      prepReady: !normalized.manifest.physicalIoRequirements.requires_human_or_robot_prep,
    });
    this.bus.registerNode(node);
    const packet = node.publishManifest(this.simTimeSec);
    this.bus.emit(packet);

    return {
      ok: true,
      appliance_id: node.id,
      snapshot: node.getSnapshot(),
      packet,
    };
  }

  public switchProfile(profileId: string) {
    const target = getReferenceProfile(profileId);
    if (!target) {
      const available = listReferenceProfiles()
        .map((p) => p.profile_id)
        .join(', ');
      return {
        ok: false as const,
        error: `Unknown profile_id "${profileId}". Available: ${available}.`,
      };
    }
    this.simTimeSec = DEFAULT_START_SIM_TIME_SEC;
    this.initializeBus(target);
    return {
      ok: true as const,
      status: this.getStatus(),
    };
  }
}
