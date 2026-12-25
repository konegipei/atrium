// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReferenceProfile } from '@atrium-protocol/protocol';
import { describe, expect, it } from 'vitest';
import {
  ALL_BUILTIN_APPLIANCE_IDS,
  ALL_BUILTIN_MANIFESTS,
  ApplianceManifestRegistry,
  ApplianceNode,
  BUILTIN_REFERENCE_PROFILES,
  M2MBus,
  createBuiltinManifests,
  createDefaultPowerBudget,
  getProfileChaosDropTargetW,
  getProfilePowerSliderMinW,
  getReferenceProfile,
  listReferenceProfiles,
  validateAndNormalizeManifest,
} from '../index.js';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(THIS_DIR, '../..');

describe('@atrium-protocol/appliance-sdk (standalone Node runtime, zero UI/browser/LLM deps)', () => {
  it('runs without browser/DOM globals and depends strictly on @atrium-protocol/protocol', () => {
    expect(typeof globalThis.window).toBe('undefined');
    expect(typeof globalThis.document).toBe('undefined');

    const pkg = JSON.parse(fs.readFileSync(path.join(PKG_DIR, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    expect(Object.keys(pkg.dependencies ?? {})).toEqual(['@atrium-protocol/protocol']);
  });

  it('enforces single-gate Fast Gate HOLD_FOR_BUDGET, PREP_REQUIRED, INVALID_MODE, and PHYSICAL_LOCK', () => {
    const budget = createDefaultPowerBudget(undefined, '18:00');
    budget.availablePowerBudgetW = 2000;

    const bus = new M2MBus(
      [
        new ApplianceNode(ALL_BUILTIN_MANIFESTS['ac-01'], { modeId: 'stable_cool' }),
        new ApplianceNode(ALL_BUILTIN_MANIFESTS['oven-01'], { modeId: 'idle', prepReady: false }),
        new ApplianceNode(ALL_BUILTIN_MANIFESTS['rice-cooker-01'], {
          modeId: 'normal',
          phase: 'boiling',
          remainingSec: 900,
          prepReady: true,
        }),
      ],
      budget
    );

    // INVALID_MODE
    const invalid = bus.dispatchCommand({
      targetId: 'ac-01',
      modeId: 'nonexistent',
      simTimeSec: 18 * 3600,
    });
    expect(invalid.status).toBe('NACK');
    expect(invalid.rejectionCode).toBe('INVALID_MODE');

    // PHYSICAL_LOCK
    const locked = bus.dispatchCommand({
      targetId: 'rice-cooker-01',
      modeId: 'idle',
      simTimeSec: 18 * 3600,
    });
    expect(locked.status).toBe('NACK');
    expect(locked.rejectionCode).toBe('PHYSICAL_LOCK');

    // PREP_REQUIRED
    const prep = bus.dispatchCommand({
      targetId: 'oven-01',
      modeId: 'mw_1000w',
      simTimeSec: 18 * 3600,
    });
    expect(prep.status).toBe('NACK');
    expect(prep.rejectionCode).toBe('PREP_REQUIRED');

    // HOLD_FOR_BUDGET once prepped (1210W + 420W + 1400W = 3030W > 2000W)
    bus.getNode('oven-01')!.markPrepReady(true);
    const hold = bus.dispatchCommand({
      targetId: 'oven-01',
      modeId: 'mw_1000w',
      simTimeSec: 18 * 3600,
    });
    expect(hold.status).toBe('HOLD');
    expect(hold.rejectionCode).toBe('HOLD_FOR_BUDGET');
    expect(hold.excessW).toBe(1030);
    expect(bus.getTotalPowerW()).toBeLessThanOrEqual(2000);
  });

  it('executes deterministic BUDGET_DROP_CURTAILMENT in ascending priority order while preserving PHYSICAL_LOCK', () => {
    const budget = createDefaultPowerBudget(undefined, '18:00');
    const bus = new M2MBus(
      [
        new ApplianceNode(ALL_BUILTIN_MANIFESTS['butler-dock-01'], { modeId: 'fast_charge' }),
        new ApplianceNode(ALL_BUILTIN_MANIFESTS['ac-01'], { modeId: 'stable_cool' }),
        new ApplianceNode(ALL_BUILTIN_MANIFESTS['rice-cooker-01'], {
          modeId: 'normal',
          phase: 'boiling',
          remainingSec: 900,
          prepReady: true,
        }),
      ],
      budget
    );

    expect(bus.getTotalPowerW()).toBe(1200 + 420 + 1210);

    const { curtailment } = bus.setPowerBudget(1800, 'demand_response', 18 * 3600 + 5);
    expect(curtailment.curtailed.map((c) => c.applianceId)).toEqual(['butler-dock-01', 'ac-01']);
    expect(curtailment.skippedLocked).toContain('rice-cooker-01');
    expect(bus.getNode('rice-cooker-01')!.getSnapshot().phase).toBe('boiling');
    expect(bus.getTotalPowerW()).toBeLessThanOrEqual(1800);
  });

  it('exposes all canonical regional profiles synced from profiles/ with slider and chaos targets', () => {
    const profiles = listReferenceProfiles();
    expect(profiles.map((p) => p.profile_id)).toEqual([
      'jp-100v-30a',
      'eu-230v-16a',
      'us-120v-dr',
    ]);
    expect(BUILTIN_REFERENCE_PROFILES).toHaveLength(3);

    const eu = getReferenceProfile('eu-230v-16a');
    expect(eu?.grid.nominal_voltage_v).toBe(230);
    expect(eu?.billing.currency).toBe('EUR');
    expect(getProfilePowerSliderMinW(eu!)).toBe(1800);
    expect(getProfileChaosDropTargetW(eu!)).toBe(2200);

    const us = getReferenceProfile('us-120v-dr');
    expect(us?.power_budget.breaker_hard_limit_w).toBe(4800);
    expect(us?.power_budget.available_power_budget_w).toBe(3600);
    expect(us?.power_budget.source).toBe('demand_response');
    expect(getProfileChaosDropTargetW(us!)).toBe(2000);
  });

  it('parameterizes built-in manifests from any ReferenceProfile and registers custom SDK_MANIFEST nodes', () => {
    const euProfile: ReferenceProfile = {
      schema_version: '0.1',
      profile_id: 'eu-230v-16a',
      name: 'EU Test Profile',
      description: 'Test profile',
      region: 'EU',
      locale: 'en-IE',
      grid: {
        nominal_voltage_v: 230,
        frequency_hz: '50',
        main_breaker_amperes: 16,
      },
      power_budget: {
        breaker_hard_limit_w: 3680,
        available_power_budget_w: 3680,
        caution_threshold_ratio: 0.85,
        source: 'static_contract',
      },
      billing: {
        currency: 'EUR',
        default_tariff_per_kwh: 0.32,
      },
    };

    const manifests = createBuiltinManifests(euProfile);
    expect(Object.keys(manifests)).toHaveLength(ALL_BUILTIN_APPLIANCE_IDS.length);
    for (const id of ALL_BUILTIN_APPLIANCE_IDS) {
      expect(manifests[id].ratedVoltageV).toBe(230);
      expect(manifests[id].ratedFrequencyHz).toBe('50');
      expect(manifests[id].deterministicGuards.breaker_hard_limit_w).toBe(3680);
    }

    const parsed = validateAndNormalizeManifest({
      protocol: 'atrium/v0.1',
      packet_type: 'SDK_MANIFEST',
      sdk_version: '2.2.0-edge',
      device_uri: 'sdk://appliance/custom-pump-01',
      identity: {
        category: 'hybrid_bath_water_heater',
        reference_class: 'heat_pump',
        reference_model: 'Generic Heat Pump',
        tier: 2,
        location: 'laundry',
        rated_voltage_v: 230,
        rated_frequency_hz: '50',
        max_rated_power_w: 600,
        standby_power_w: 2,
        edge_reflex_latency_ms: 6,
      },
      physical_io_requirements: {
        requires_human_or_robot_prep: false,
        notes: 'Autonomous heat pump.',
      },
      operating_modes: [
        { mode_id: 'idle', label: 'Idle', total_duration_min: 0, peak_power_w: 2 },
        { mode_id: 'heat', label: 'Heat', total_duration_min: 30, peak_power_w: 600 },
      ],
      deterministic_guards: {
        fast_gate_enabled: true,
        breaker_hard_limit_w: 3680,
        curtailment_priority: 35,
        curtailment_fallback_mode: 'idle',
        physical_locks: [],
      },
      telemetry_schema: {},
    });

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const registry = new ApplianceManifestRegistry(Object.values(manifests));
      registry.register(parsed.manifest);
      expect(registry.has('custom-pump-01')).toBe(true);
    }
  });
});
