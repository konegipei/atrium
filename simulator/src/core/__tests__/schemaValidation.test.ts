// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import { ApplianceNode } from '../applianceNode';
import { ALL_BUILTIN_APPLIANCE_IDS, ALL_BUILTIN_MANIFESTS } from '../manifests';
import { HomeM2MPacket } from '../protocol';
import { SimulationEngine } from '../simulationEngine';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../../../..');

function readJson(relPath: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8')) as Record<
    string,
    unknown
  >;
}

function createValidator() {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);

  const manifestSchema = readJson('spec/v0.1/manifest.schema.json');
  const packetSchema = readJson('spec/v0.1/packet.schema.json');
  const profileSchema = readJson('spec/v0.1/profile.schema.json');

  ajv.addSchema(manifestSchema);
  return {
    ajv,
    validateManifest: ajv.compile(manifestSchema),
    validatePacket: ajv.compile(packetSchema),
    validateProfile: ajv.compile(profileSchema),
  };
}

describe('JSON Schema Draft 2020-12 validation (spec/v0.1)', () => {
  it('compiles manifest, packet, and profile schemas cleanly', () => {
    const { validateManifest, validatePacket, validateProfile } = createValidator();
    expect(typeof validateManifest).toBe('function');
    expect(typeof validatePacket).toBe('function');
    expect(typeof validateProfile).toBe('function');
  });

  it('validates all canonical regional reference profiles and rejects invalid profiles', () => {
    const { validateProfile } = createValidator();
    const profileIds = ['jp-100v-30a', 'eu-230v-16a', 'us-120v-dr'];
    let jpProfile: Record<string, unknown> = {};

    for (const id of profileIds) {
      const profile = readJson(`profiles/${id}/profile.json`);
      if (id === 'jp-100v-30a') jpProfile = profile;
      const valid = validateProfile(profile);
      expect(valid, `${id}: ${JSON.stringify(validateProfile.errors)}`).toBe(true);
    }

    // Invalid power_budget.source
    const badSource = structuredClone(jpProfile) as {
      power_budget: Record<string, unknown>;
    };
    badSource.power_budget.source = 'magic_unlimited_grid';
    expect(validateProfile(badSource)).toBe(false);

    // Negative nominal voltage
    const badVoltage = structuredClone(jpProfile) as {
      grid: Record<string, unknown>;
    };
    badVoltage.grid.nominal_voltage_v = -100;
    expect(validateProfile(badVoltage)).toBe(false);

    // Missing billing section
    const missingBilling = structuredClone(jpProfile);
    delete missingBilling.billing;
    expect(validateProfile(missingBilling)).toBe(false);

    // caution_threshold_ratio > 1
    const badRatio = structuredClone(jpProfile) as {
      power_budget: Record<string, unknown>;
    };
    badRatio.power_budget.caution_threshold_ratio = 1.5;
    expect(validateProfile(badRatio)).toBe(false);
  });

  it('validates all 11 built-in ApplianceNode manifests against manifest.schema.json', () => {
    const { validateManifest } = createValidator();

    expect(ALL_BUILTIN_APPLIANCE_IDS).toHaveLength(11);
    for (const id of ALL_BUILTIN_APPLIANCE_IDS) {
      const node = new ApplianceNode(ALL_BUILTIN_MANIFESTS[id]);
      const manifestJson = node.buildManifestJson();
      const valid = validateManifest(manifestJson);
      expect(valid, `${id}: ${JSON.stringify(validateManifest.errors)}`).toBe(true);
    }
  });

  it('validates every emitted SimulationEngine packet across all 5 packet types', () => {
    const { validatePacket } = createValidator();
    const captured: HomeM2MPacket[] = [];

    const engine = new SimulationEngine({ initialBudgetW: 3000 });
    engine.bus.subscribe((pkt) => captured.push(pkt));

    // Re-publish initial SDK_MANIFEST packets so they are captured too
    for (const node of engine.bus.getAllNodes()) {
      engine.bus.emit(node.publishManifest(engine.getSnapshot().simTimeSec));
    }

    // 1. SDK_RESPONSE: ACK
    engine.dispatchManualCommand('tv-01', 'on');

    // 2. SDK_RESPONSE: NACK (PREP_REQUIRED)
    engine.forceApplianceState('oven-01', { modeId: 'idle', prepReady: false });
    engine.dispatchManualCommand('oven-01', 'mw_1000w');

    // 3. SDK_RESPONSE: NACK (INVALID_MODE)
    engine.dispatchManualCommand('tv-01', 'nonexistent_mode');

    // 4. SDK_RESPONSE: NACK (PHYSICAL_LOCK)
    engine.forceApplianceState('rice-cooker-01', {
      modeId: 'normal',
      phase: 'boiling',
      remainingSec: 900,
      prepReady: true,
    });
    engine.dispatchManualCommand('rice-cooker-01', 'idle');

    // 5. FAST_GATE_REFLEX: HOLD_FOR_BUDGET
    engine.setAvailablePowerBudget(1800, 'demand_response');
    engine.forceApplianceState('oven-01', { modeId: 'idle', prepReady: true });
    engine.dispatchManualCommand('oven-01', 'mw_1000w');

    // 6. FAST_GATE_REFLEX: BUDGET_DROP_CURTAILMENT + STATE_BROADCAST
    engine.forceApplianceState('butler-dock-01', { modeId: 'fast_charge' });
    engine.forceApplianceState('ac-01', { modeId: 'stable_cool' });
    engine.setAvailablePowerBudget(1500, 'demand_response');

    // Confirm all 5 packet types were captured
    const seenTypes = new Set(captured.map((p) => p.packet_type));
    expect(seenTypes).toEqual(
      new Set([
        'SDK_MANIFEST',
        'STATE_BROADCAST',
        'ORCHESTRATION_COMMAND',
        'SDK_RESPONSE',
        'FAST_GATE_REFLEX',
      ])
    );

    // Confirm every SDK_RESPONSE variant (ACK + 3 NACK codes) was captured
    const responseStatuses = new Set(
      captured
        .filter((p) => p.packet_type === 'SDK_RESPONSE')
        .map((p) =>
          p.payload.status === 'NACK'
            ? `NACK:${String(p.payload.reason)}`
            : String(p.payload.status)
        )
    );
    expect(responseStatuses).toContain('ACK');
    expect(responseStatuses).toContain('NACK:PREP_REQUIRED');
    expect(responseStatuses).toContain('NACK:INVALID_MODE');
    expect(responseStatuses).toContain('NACK:PHYSICAL_LOCK');

    // Confirm both FAST_GATE_REFLEX actions were captured
    const reflexActions = new Set(
      captured
        .filter((p) => p.packet_type === 'FAST_GATE_REFLEX')
        .map((p) => String(p.payload.action))
    );
    expect(reflexActions).toContain('HOLD_FOR_BUDGET');
    expect(reflexActions).toContain('BUDGET_DROP_CURTAILMENT');

    for (const pkt of captured) {
      const valid = validatePacket(pkt);
      expect(
        valid,
        `Packet ${pkt.packet_type} (${pkt.summary}): ${JSON.stringify(validatePacket.errors)}`
      ).toBe(true);
    }
  });

  it('rejects malformed packets', () => {
    const { validatePacket } = createValidator();
    const base: HomeM2MPacket = {
      id: 'pkt-1',
      tier: 'system1',
      latencyMs: 5,
      protocol: 'atrium/v0.1',
      simTimeSec: 60,
      simTime: '00:01',
      timestamp: 1700000000000,
      packet_type: 'SDK_RESPONSE',
      sender: 'sdk://appliance/tv-01',
      receiver: 'agent://host/butler-robot',
      severity: 'warning',
      summary: 'Test packet',
      payload: { status: 'NACK', reason: 'PHYSICAL_LOCK' },
    };

    expect(validatePacket(base)).toBe(true);

    // Wrong protocol version
    expect(validatePacket({ ...base, protocol: 'atrium/v9.9' })).toBe(false);

    // SDK_RESPONSE NACK missing reason
    expect(validatePacket({ ...base, payload: { status: 'NACK' } })).toBe(false);

    // FAST_GATE_REFLEX with unknown action
    expect(
      validatePacket({
        ...base,
        packet_type: 'FAST_GATE_REFLEX',
        payload: { action: 'UNKNOWN_ACTION' },
      })
    ).toBe(false);
  });
});
