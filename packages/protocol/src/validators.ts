// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  PROTOCOL_VERSION,
  type ApplianceManifest,
  type ApplianceModeSpec,
  type DeterministicGuardRule,
  type HomeM2MPacket,
  type ImplementationMode,
  type OperatingPhaseSpec,
  type PacketType,
  type PowerBudgetSource,
  type ReferenceProfile,
  type RoomId,
} from './types.js';

const VALID_ROOMS = new Set<RoomId>(['living', 'kitchen', 'laundry', 'hallway']);
const DEVICE_URI_RE = /^sdk:\/\/appliance\/([a-z0-9-]+)$/;
const PROFILE_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REGION_RE = /^[A-Z]{2,3}$/;
const LOCALE_RE = /^[a-z]{2}(-[A-Z]{2})?$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const SIM_TIME_RE = /^\d{2}:\d{2}(:\d{2})?$/;

const VALID_BUDGET_SOURCES = new Set<PowerBudgetSource>([
  'static_contract',
  'dynamic_solar_battery',
  'demand_response',
  'tariff_cap',
]);

const VALID_PACKET_TYPES = new Set<PacketType>([
  'SDK_MANIFEST',
  'STATE_BROADCAST',
  'FAST_GATE_REFLEX',
  'ORCHESTRATION_COMMAND',
  'SDK_RESPONSE',
]);

const VALID_TIERS = new Set(['system1', 'system2']);
const VALID_SEVERITIES = new Set(['info', 'success', 'warning', 'danger']);
const VALID_NACK_REASONS = new Set(['PHYSICAL_LOCK', 'PREP_REQUIRED', 'INVALID_MODE']);
const VALID_REFLEX_ACTIONS = new Set(['HOLD_FOR_BUDGET', 'BUDGET_DROP_CURTAILMENT']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Validates and normalizes a `spec/v0.1/manifest.schema.json` wire-format SDK_MANIFEST
 * into an internal `ApplianceManifest` object for dynamic runtime registration.
 */
export function validateAndNormalizeManifest(
  raw: unknown,
  defaultBreakerHardLimitW = 3000
): { ok: true; manifest: ApplianceManifest } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { ok: false, errors: ['Manifest must be a JSON object.'] };
  }

  if (raw.packet_type === 'SDK_MANIFEST' || raw.identity) {
    if (raw.protocol !== PROTOCOL_VERSION) {
      errors.push(`Expected protocol "${PROTOCOL_VERSION}".`);
    }
    if (raw.packet_type !== 'SDK_MANIFEST') {
      errors.push('Expected packet_type "SDK_MANIFEST".');
    }
    const uri = typeof raw.device_uri === 'string' ? raw.device_uri : '';
    const uriMatch = uri.match(DEVICE_URI_RE);
    if (!uriMatch) {
      errors.push('device_uri must match ^sdk://appliance/[a-z0-9-]+$.');
    }

    const identity = isRecord(raw.identity) ? raw.identity : {};
    const category = typeof identity.category === 'string' ? identity.category : '';
    if (!category) errors.push('identity.category is required.');

    const loc =
      typeof identity.location === 'string' && VALID_ROOMS.has(identity.location as RoomId)
        ? (identity.location as RoomId)
        : 'kitchen';
    const maxRatedPowerW = Number(identity.max_rated_power_w);
    if (!Number.isFinite(maxRatedPowerW) || maxRatedPowerW < 0) {
      errors.push('identity.max_rated_power_w must be a non-negative number.');
    }

    const rawModes = Array.isArray(raw.operating_modes) ? raw.operating_modes : [];
    if (rawModes.length === 0) {
      errors.push('operating_modes must contain at least one mode.');
    }
    const modes: ApplianceModeSpec[] = rawModes.map((m, idx) => {
      const mo = isRecord(m) ? m : {};
      const modeId = typeof mo.mode_id === 'string' ? mo.mode_id.trim() : '';
      if (!modeId) errors.push(`operating_modes[${idx}].mode_id is required.`);
      const phases = Array.isArray(mo.phases)
        ? (mo.phases as OperatingPhaseSpec[])
        : undefined;
      return {
        id: modeId || `mode-${idx}`,
        label: typeof mo.label === 'string' ? mo.label : modeId,
        powerW: Number.isFinite(Number(mo.peak_power_w)) ? Number(mo.peak_power_w) : 0,
        avgPowerW: Number.isFinite(Number(mo.avg_power_w)) ? Number(mo.avg_power_w) : undefined,
        durationMin: Number.isFinite(Number(mo.total_duration_min))
          ? Number(mo.total_duration_min)
          : 0,
        noiseDb: Number.isFinite(Number(mo.acoustic_db)) ? Number(mo.acoustic_db) : 0,
        description: typeof mo.label === 'string' ? mo.label : modeId,
        phases,
        post_transition_mode:
          typeof mo.post_transition_mode === 'string' ? mo.post_transition_mode : undefined,
        exemptFromPrep: modeId === 'idle' || modeId === 'off',
      };
    });

    const guards = isRecord(raw.deterministic_guards) ? raw.deterministic_guards : {};
    const rawLocks = Array.isArray(guards.physical_locks)
      ? (guards.physical_locks as DeterministicGuardRule[])
      : [];
    const hardLimit = Number(
      guards.breaker_hard_limit_w ?? guards.main_breaker_limit_w ?? defaultBreakerHardLimitW
    );
    if (!Number.isFinite(hardLimit) || hardLimit <= 0) {
      errors.push('deterministic_guards.breaker_hard_limit_w must be positive.');
    }
    const priority = Number.isFinite(Number(guards.curtailment_priority))
      ? Math.max(1, Math.min(100, Math.round(Number(guards.curtailment_priority))))
      : 50;
    const fallbackMode =
      typeof guards.curtailment_fallback_mode === 'string' &&
      guards.curtailment_fallback_mode.trim()
        ? guards.curtailment_fallback_mode.trim()
        : (modes[0]?.id ?? 'idle');

    const physIo = isRecord(raw.physical_io_requirements) ? raw.physical_io_requirements : {};
    if (typeof physIo.requires_human_or_robot_prep !== 'boolean') {
      errors.push('physical_io_requirements.requires_human_or_robot_prep must be boolean.');
    }

    if (errors.length > 0) return { ok: false, errors };

    const id = uriMatch![1];
    const implMode: ImplementationMode =
      raw.implementation_mode === 'matter_proxy' ? 'matter_proxy' : 'native_sdk';

    return {
      ok: true,
      manifest: {
        id,
        uri: `sdk://appliance/${id}`,
        name: typeof identity.reference_model === 'string' ? identity.reference_model : id,
        shortName: id,
        tier: identity.tier === 2 ? 2 : 1,
        room: loc,
        category,
        implementationMode: implMode,
        referenceClass:
          typeof identity.reference_class === 'string' ? identity.reference_class : category,
        referenceModel:
          typeof identity.reference_model === 'string' ? identity.reference_model : category,
        ratedVoltageV: Number(identity.rated_voltage_v) || 100,
        ratedFrequencyHz:
          typeof identity.rated_frequency_hz === 'string' ? identity.rated_frequency_hz : '50/60',
        maxRatedPowerW,
        standbyPowerW: Number(identity.standby_power_w) || 0,
        edgeReflexLatencyMs: Number(identity.edge_reflex_latency_ms) || 8,
        physicalIoRequirements: {
          requires_human_or_robot_prep: Boolean(physIo.requires_human_or_robot_prep),
          prep_duration_min: Number.isFinite(Number(physIo.prep_duration_min))
            ? Number(physIo.prep_duration_min)
            : undefined,
          prep_actions: Array.isArray(physIo.prep_actions)
            ? physIo.prep_actions.map(String)
            : undefined,
          post_completion_actions: Array.isArray(physIo.post_completion_actions)
            ? physIo.post_completion_actions.map(String)
            : undefined,
          notes: typeof physIo.notes === 'string' ? physIo.notes : '',
        },
        deterministicGuards: {
          fast_gate_enabled: guards.fast_gate_enabled !== false,
          breaker_hard_limit_w: hardLimit,
          curtailment_priority: priority,
          curtailment_fallback_mode: fallbackMode,
          physical_locks: rawLocks,
        },
        telemetrySchema: isRecord(raw.telemetry_schema) ? raw.telemetry_schema : {},
        modes,
        defaultModeId: modes.some((m) => m.id === 'idle') ? 'idle' : modes[0].id,
      },
    };
  }

  return {
    ok: false,
    errors: ['Manifest must follow spec/v0.1 SDK_MANIFEST format (packet_type: "SDK_MANIFEST").'],
  };
}

/**
 * Zero-dependency runtime validator aligned with `spec/v0.1/profile.schema.json`.
 */
export function validateReferenceProfile(
  raw: unknown
): { ok: true; profile: ReferenceProfile } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { ok: false, errors: ['Reference profile must be a JSON object.'] };
  }

  if (raw.schema_version !== '0.1') {
    errors.push('schema_version must be "0.1".');
  }
  if (typeof raw.profile_id !== 'string' || !PROFILE_ID_RE.test(raw.profile_id)) {
    errors.push('profile_id must match ^[a-z0-9]+(?:-[a-z0-9]+)*$.');
  }
  if (!isNonEmptyString(raw.name)) {
    errors.push('name must be a non-empty string.');
  }
  if (!isNonEmptyString(raw.description)) {
    errors.push('description must be a non-empty string.');
  }
  if (typeof raw.region !== 'string' || !REGION_RE.test(raw.region)) {
    errors.push('region must match ^[A-Z]{2,3}$.');
  }
  if (typeof raw.locale !== 'string' || !LOCALE_RE.test(raw.locale)) {
    errors.push('locale must match ^[a-z]{2}(-[A-Z]{2})?$.');
  }

  if (!isRecord(raw.grid)) {
    errors.push('grid must be an object.');
  } else {
    if (typeof raw.grid.nominal_voltage_v !== 'number' || raw.grid.nominal_voltage_v <= 0) {
      errors.push('grid.nominal_voltage_v must be a positive number.');
    }
    if (!isNonEmptyString(raw.grid.frequency_hz)) {
      errors.push('grid.frequency_hz must be a non-empty string.');
    }
    if (
      typeof raw.grid.main_breaker_amperes !== 'number' ||
      raw.grid.main_breaker_amperes <= 0
    ) {
      errors.push('grid.main_breaker_amperes must be a positive number.');
    }
  }

  if (!isRecord(raw.power_budget)) {
    errors.push('power_budget must be an object.');
  } else {
    const pb = raw.power_budget;
    if (typeof pb.breaker_hard_limit_w !== 'number' || pb.breaker_hard_limit_w <= 0) {
      errors.push('power_budget.breaker_hard_limit_w must be a positive number.');
    }
    if (typeof pb.available_power_budget_w !== 'number' || pb.available_power_budget_w <= 0) {
      errors.push('power_budget.available_power_budget_w must be a positive number.');
    }
    if (
      typeof pb.caution_threshold_ratio !== 'number' ||
      pb.caution_threshold_ratio <= 0 ||
      pb.caution_threshold_ratio > 1
    ) {
      errors.push('power_budget.caution_threshold_ratio must be in (0, 1].');
    }
    if (
      typeof pb.source !== 'string' ||
      !VALID_BUDGET_SOURCES.has(pb.source as PowerBudgetSource)
    ) {
      errors.push('power_budget.source must be a valid PowerBudgetSource.');
    }
    if (
      pb.slider_min_w !== undefined &&
      (typeof pb.slider_min_w !== 'number' || pb.slider_min_w < 500)
    ) {
      errors.push('power_budget.slider_min_w must be a number >= 500.');
    }
    if (
      pb.chaos_drop_target_w !== undefined &&
      (typeof pb.chaos_drop_target_w !== 'number' || pb.chaos_drop_target_w < 500)
    ) {
      errors.push('power_budget.chaos_drop_target_w must be a number >= 500.');
    }
  }

  if (!isRecord(raw.billing)) {
    errors.push('billing must be an object.');
  } else {
    if (typeof raw.billing.currency !== 'string' || !CURRENCY_RE.test(raw.billing.currency)) {
      errors.push('billing.currency must be a 3-letter ISO 4217 code.');
    }
    if (
      typeof raw.billing.default_tariff_per_kwh !== 'number' ||
      raw.billing.default_tariff_per_kwh < 0
    ) {
      errors.push('billing.default_tariff_per_kwh must be a non-negative number.');
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, profile: raw as unknown as ReferenceProfile };
}

/**
 * Zero-dependency runtime validator aligned with `spec/v0.1/packet.schema.json`.
 */
export function validateM2MPacket(
  raw: unknown
): { ok: true; packet: HomeM2MPacket } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { ok: false, errors: ['Packet must be a JSON object.'] };
  }

  if (!isNonEmptyString(raw.id)) errors.push('id must be a non-empty string.');
  if (typeof raw.tier !== 'string' || !VALID_TIERS.has(raw.tier)) {
    errors.push('tier must be "system1" or "system2".');
  }
  if (typeof raw.latencyMs !== 'number' || !Number.isFinite(raw.latencyMs) || raw.latencyMs < 0) {
    errors.push('latencyMs must be a non-negative number.');
  }
  if (raw.protocol !== PROTOCOL_VERSION) {
    errors.push(`protocol must be "${PROTOCOL_VERSION}".`);
  }
  if (
    typeof raw.simTimeSec !== 'number' ||
    !Number.isFinite(raw.simTimeSec) ||
    raw.simTimeSec < 0
  ) {
    errors.push('simTimeSec must be a non-negative number.');
  }
  if (typeof raw.simTime !== 'string' || !SIM_TIME_RE.test(raw.simTime)) {
    errors.push('simTime must match HH:MM or HH:MM:SS.');
  }
  if (typeof raw.timestamp !== 'number' || !Number.isFinite(raw.timestamp) || raw.timestamp < 0) {
    errors.push('timestamp must be a non-negative number.');
  }
  if (
    typeof raw.packet_type !== 'string' ||
    !VALID_PACKET_TYPES.has(raw.packet_type as PacketType)
  ) {
    errors.push('packet_type must be a valid Atrium PacketType.');
  }
  if (!isNonEmptyString(raw.sender)) errors.push('sender must be a non-empty string.');
  if (!isNonEmptyString(raw.receiver)) errors.push('receiver must be a non-empty string.');
  if (typeof raw.severity !== 'string' || !VALID_SEVERITIES.has(raw.severity)) {
    errors.push('severity must be info | success | warning | danger.');
  }
  if (!isNonEmptyString(raw.summary)) errors.push('summary must be a non-empty string.');
  if (raw.applianceId !== undefined && !isNonEmptyString(raw.applianceId)) {
    errors.push('applianceId must be a non-empty string when provided.');
  }
  if (raw.summaryKey !== undefined && !isNonEmptyString(raw.summaryKey)) {
    errors.push('summaryKey must be a non-empty string when provided.');
  }

  if (!isRecord(raw.payload)) {
    errors.push('payload must be a JSON object.');
  } else {
    const payload = raw.payload;
    switch (raw.packet_type) {
      case 'SDK_MANIFEST': {
        const res = validateAndNormalizeManifest(payload);
        if (!res.ok) {
          for (const err of res.errors) {
            errors.push(`payload: ${err}`);
          }
        }
        break;
      }
      case 'ORCHESTRATION_COMMAND': {
        if (!isNonEmptyString(payload.command_mode)) {
          errors.push('ORCHESTRATION_COMMAND payload.command_mode must be a non-empty string.');
        }
        break;
      }
      case 'SDK_RESPONSE': {
        if (payload.status !== 'ACK' && payload.status !== 'NACK') {
          errors.push('SDK_RESPONSE payload.status must be "ACK" or "NACK".');
        } else if (payload.status === 'NACK') {
          if (typeof payload.reason !== 'string' || !VALID_NACK_REASONS.has(payload.reason)) {
            errors.push(
              'SDK_RESPONSE NACK payload.reason must be PHYSICAL_LOCK | PREP_REQUIRED | INVALID_MODE.'
            );
          }
        } else if (!isNonEmptyString(payload.applied_mode)) {
          errors.push('SDK_RESPONSE ACK payload.applied_mode must be a non-empty string.');
        }
        break;
      }
      case 'FAST_GATE_REFLEX': {
        if (typeof payload.action !== 'string' || !VALID_REFLEX_ACTIONS.has(payload.action)) {
          errors.push(
            'FAST_GATE_REFLEX payload.action must be HOLD_FOR_BUDGET or BUDGET_DROP_CURTAILMENT.'
          );
        }
        break;
      }
      case 'STATE_BROADCAST': {
        if (Object.keys(payload).length === 0) {
          errors.push('STATE_BROADCAST payload must contain at least one property.');
        }
        break;
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, packet: raw as unknown as HomeM2MPacket };
}
