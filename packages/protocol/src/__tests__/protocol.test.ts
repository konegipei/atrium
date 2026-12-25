// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import {
  PROTOCOL_VERSION,
  SDK_VERSION,
  formatSimClockWithSeconds,
  formatSimTime,
  nextCoreId,
  normalizeSensingSource,
  validateAndNormalizeManifest,
  validateM2MPacket,
  validateReferenceProfile,
  type HomeM2MPacket,
} from '../index.js';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(THIS_DIR, '../..');
const REPO_ROOT = path.resolve(PKG_DIR, '../..');

describe('@atrium-protocol/protocol (pure Node environment, zero runtime dependencies)', () => {
  it('runs without browser/DOM globals and declares zero runtime dependencies', () => {
    expect(typeof globalThis.window).toBe('undefined');
    expect(typeof globalThis.document).toBe('undefined');

    const pkg = JSON.parse(fs.readFileSync(path.join(PKG_DIR, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
  });

  it('exposes wire constants and time/sensing utility helpers', () => {
    expect(PROTOCOL_VERSION).toBe('atrium/v0.1');
    expect(SDK_VERSION).toBe('2.2.0-edge');
    expect(formatSimTime(15 * 3600 + 30 * 60)).toBe('15:30');
    expect(formatSimClockWithSeconds(15 * 3600 + 30 * 60 + 5)).toBe('15:30:05');
    expect(normalizeSensingSource('vision_ai')).toBe('vision_camera');
    expect(normalizeSensingSource('load_cell')).toBe('weight_sensor');
    expect(normalizeSensingSource('smart_tag')).toBe('rfid');
    expect(normalizeSensingSource('receipt')).toBe('purchase_history');
    expect(normalizeSensingSource('other')).toBe('multimodal');
    expect(nextCoreId('test')).not.toBe(nextCoreId('test'));
  });

  it('validates all canonical reference profiles and rejects malformed profiles', () => {
    const profileIds = ['jp-100v-30a', 'eu-230v-16a', 'us-120v-dr'];
    let jpProfile: Record<string, unknown> = {};

    for (const id of profileIds) {
      const profile = JSON.parse(
        fs.readFileSync(path.join(REPO_ROOT, `profiles/${id}/profile.json`), 'utf8')
      ) as Record<string, unknown>;
      if (id === 'jp-100v-30a') jpProfile = profile;
      const ok = validateReferenceProfile(profile);
      expect(ok.ok, `${id}: ${!ok.ok ? ok.errors.join(', ') : ''}`).toBe(true);
    }

    const bad = validateReferenceProfile({
      ...jpProfile,
      power_budget: {
        ...(jpProfile.power_budget as Record<string, unknown>),
        source: 'unknown_source',
        caution_threshold_ratio: 1.5,
      },
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('validates wire SDK_MANIFEST payloads and normalizes into ApplianceManifest', () => {
    const valid = validateAndNormalizeManifest({
      protocol: 'atrium/v0.1',
      packet_type: 'SDK_MANIFEST',
      sdk_version: '2.2.0-edge',
      device_uri: 'sdk://appliance/custom-kettle-01',
      implementation_mode: 'native_sdk',
      identity: {
        category: 'precision_electric_kettle',
        reference_class: 'electric_kettle',
        reference_model: 'Generic Kettle',
        tier: 2,
        location: 'kitchen',
        rated_voltage_v: 100,
        rated_frequency_hz: '50/60',
        max_rated_power_w: 1200,
        standby_power_w: 0.5,
        edge_reflex_latency_ms: 6,
      },
      physical_io_requirements: {
        requires_human_or_robot_prep: true,
        notes: 'Fill water first.',
      },
      operating_modes: [
        { mode_id: 'idle', label: 'Idle', total_duration_min: 0, peak_power_w: 0 },
        { mode_id: 'boil', label: 'Boil', total_duration_min: 3, peak_power_w: 1200 },
      ],
      deterministic_guards: {
        fast_gate_enabled: true,
        breaker_hard_limit_w: 3000,
        curtailment_priority: 70,
        curtailment_fallback_mode: 'idle',
        physical_locks: [],
      },
      telemetry_schema: {},
    });

    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.manifest.id).toBe('custom-kettle-01');
      expect(valid.manifest.defaultModeId).toBe('idle');
    }

    const bad = validateAndNormalizeManifest({ packet_type: 'SDK_MANIFEST', protocol: 'wrong' });
    expect(bad.ok).toBe(false);
  });

  it('validates HomeM2MPacket payloads across all 5 packet types and rejects invalid packets', () => {
    const base = {
      id: 'pkt-1',
      tier: 'system1' as const,
      latencyMs: 6,
      protocol: PROTOCOL_VERSION,
      simTimeSec: 1800,
      simTime: '00:30',
      timestamp: 1700000000000,
      sender: 'sdk://appliance/ac-01',
      receiver: 'agent://host/butler-robot',
      severity: 'info' as const,
      summary: 'Test',
    };

    const samples: HomeM2MPacket[] = [
      {
        ...base,
        packet_type: 'ORCHESTRATION_COMMAND',
        payload: { command_mode: 'stable_cool', reason: 'Test' },
      },
      {
        ...base,
        packet_type: 'SDK_RESPONSE',
        payload: { status: 'ACK', applied_mode: 'stable_cool' },
      },
      {
        ...base,
        packet_type: 'SDK_RESPONSE',
        payload: { status: 'NACK', reason: 'PHYSICAL_LOCK' },
      },
      {
        ...base,
        packet_type: 'FAST_GATE_REFLEX',
        payload: { action: 'HOLD_FOR_BUDGET', excess_w: 400 },
      },
      {
        ...base,
        packet_type: 'STATE_BROADCAST',
        payload: { event: 'BUDGET_CHANGED', available_power_budget_w: 2400 },
      },
    ];

    for (const pkt of samples) {
      const res = validateM2MPacket(pkt);
      expect(res.ok, `${pkt.packet_type}: ${!res.ok ? res.errors.join(', ') : ''}`).toBe(true);
    }

    expect(
      validateM2MPacket({
        ...base,
        packet_type: 'SDK_RESPONSE',
        payload: { status: 'NACK' },
      }).ok
    ).toBe(false);

    expect(
      validateM2MPacket({
        ...base,
        packet_type: 'FAST_GATE_REFLEX',
        payload: { action: 'UNKNOWN' },
      }).ok
    ).toBe(false);
  });

  it('keeps canonical spec/v0.1 schemas valid Draft 2020-12 and synced when dist exists', () => {
    const ajv = new Ajv2020({ strict: false, allErrors: true });
    addFormats(ajv);

    const schemaNames = ['manifest.schema.json', 'packet.schema.json', 'profile.schema.json'];
    const loaded: Record<string, Record<string, unknown>> = {};
    for (const name of schemaNames) {
      const canonical = fs.readFileSync(path.join(REPO_ROOT, 'spec/v0.1', name), 'utf8');
      loaded[name] = JSON.parse(canonical) as Record<string, unknown>;

      const syncedPath = path.join(PKG_DIR, 'dist/schemas', name);
      if (fs.existsSync(syncedPath)) {
        expect(fs.readFileSync(syncedPath, 'utf8')).toBe(canonical);
      }
    }

    ajv.addSchema(loaded['manifest.schema.json']);
    expect(typeof ajv.compile(loaded['manifest.schema.json'])).toBe('function');
    expect(typeof ajv.compile(loaded['packet.schema.json'])).toBe('function');
    expect(typeof ajv.compile(loaded['profile.schema.json'])).toBe('function');
  });
});
