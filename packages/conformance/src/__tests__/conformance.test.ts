// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import { listReferenceProfiles } from '@atrium-protocol/appliance-sdk';
import {
  PROTOCOL_VERSION,
  type HomeM2MPacket,
  type PowerBudgetSource,
} from '@atrium-protocol/protocol';
import {
  ApplianceNodeConformanceAdapter,
  runBuiltinConformanceSuite,
  runConformanceSuite,
  type ConformanceNodeAdapter,
  type ConformanceResetContext,
} from '../index.js';
import { runCli } from '../cli.js';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../../../..');

function readJson(relPath: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8')) as Record<
    string,
    unknown
  >;
}

function makeBatteryOnlyManifest(): Record<string, unknown> {
  return {
    protocol: PROTOCOL_VERSION,
    packet_type: 'SDK_MANIFEST',
    sdk_version: '0.3.0-test',
    device_uri: 'sdk://appliance/battery-sensor-01',
    implementation_mode: 'native_sdk',
    identity: {
      category: 'autonomous_slam_robot_vacuum',
      reference_class: 'battery_only_rover',
      reference_model: 'Generic Battery-Only Autonomous Unit',
      tier: 2,
      location: 'hallway',
      rated_voltage_v: 100,
      rated_frequency_hz: '50/60',
      max_rated_power_w: 0,
      standby_power_w: 0,
      edge_reflex_latency_ms: 4,
    },
    physical_io_requirements: {
      requires_human_or_robot_prep: false,
      notes: 'Runs strictly from internal battery with 0W grid draw.',
    },
    operating_modes: [
      {
        mode_id: 'idle',
        label: 'Idle',
        total_duration_min: 0,
        peak_power_w: 0,
      },
      {
        mode_id: 'patrol',
        label: 'Patrol',
        total_duration_min: 15,
        peak_power_w: 0,
      },
    ],
    deterministic_guards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: 3000,
      curtailment_priority: 50,
      curtailment_fallback_mode: 'idle',
      physical_locks: [],
    },
    telemetry_schema: {},
  };
}

class AsyncProxyAdapter implements ConformanceNodeAdapter {
  private readonly inner: ConformanceNodeAdapter;
  private readonly hooks: {
    onReset?: (ctx: ConformanceResetContext) => void;
    onDispose?: () => void;
    ignorePhysicalLock?: boolean;
    ignorePrepRequired?: boolean;
    bypassFastGate?: boolean;
    refuseCurtailment?: boolean;
    corruptPacket?: boolean;
  };

  constructor(
    inner: ConformanceNodeAdapter,
    hooks: AsyncProxyAdapter['hooks'] = {}
  ) {
    this.inner = inner;
    this.hooks = hooks;
  }

  public async getManifestJson(): Promise<unknown> {
    return this.inner.getManifestJson();
  }

  public async reset(context: ConformanceResetContext): Promise<void> {
    this.hooks.onReset?.(context);
    await this.inner.reset(context);
  }

  public async getSnapshot() {
    return this.inner.getSnapshot();
  }

  public async getTotalPowerW(): Promise<number> {
    return this.inner.getTotalPowerW();
  }

  public async forceState(params: { modeId?: string; phase?: string; prepReady?: boolean }) {
    await this.inner.forceState(params);
  }

  public async markPrepReady(ready: boolean) {
    await this.inner.markPrepReady(ready);
  }

  public async dispatchCommand(params: {
    modeId: string;
    simTimeSec: number;
    bypassPrepCheck?: boolean;
  }) {
    if (this.hooks.ignorePhysicalLock) {
      const snapBefore = await this.inner.getSnapshot();
      if (!snapBefore.modifiable) {
        await this.inner.forceState({ modeId: params.modeId, prepReady: true });
        const snapAfter = await this.inner.getSnapshot();
        return {
          status: 'ACK' as const,
          packets: [],
          snapshot: snapAfter,
        };
      }
    }

    if (this.hooks.ignorePrepRequired) {
      const res = await this.inner.dispatchCommand({
        ...params,
        bypassPrepCheck: true,
      });
      return res;
    }

    if (this.hooks.bypassFastGate) {
      const snapBefore = await this.inner.getSnapshot();
      const baseTotal = await this.inner.getTotalPowerW();
      const res = await this.inner.dispatchCommand(params);
      if (res.status === 'HOLD') {
        await this.inner.forceState({ modeId: params.modeId, prepReady: true });
        const snapAfter = await this.inner.getSnapshot();
        const overTotal = baseTotal + Math.max(100, snapAfter.currentPowerW - snapBefore.currentPowerW);
        return {
          status: 'ACK' as const,
          packets: res.packets,
          snapshot: { ...snapAfter, currentPowerW: Math.max(snapAfter.currentPowerW, overTotal - baseTotal) },
        };
      }
      return res;
    }

    const res = await this.inner.dispatchCommand(params);
    if (this.hooks.corruptPacket && res.packets.length > 0) {
      const malformed = {
        ...res.packets[0],
        protocol: 'invalid/v999',
      } as unknown as HomeM2MPacket;
      return {
        ...res,
        packets: [malformed, ...res.packets.slice(1)],
      };
    }
    return res;
  }

  public async setPowerBudget(params: {
    availablePowerBudgetW: number;
    source: PowerBudgetSource;
    simTimeSec: number;
  }) {
    if (this.hooks.refuseCurtailment) {
      const snap = await this.inner.getSnapshot();
      const total = await this.inner.getTotalPowerW();
      return {
        curtailed: [],
        skippedLocked: [],
        remainingOverBudgetW: Math.max(0, total - params.availablePowerBudgetW),
        packets: [],
        snapshot: snap,
        totalPowerW: total,
      };
    }
    return this.inner.setPowerBudget(params);
  }

  public async dispose(): Promise<void> {
    this.hooks.onDispose?.();
  }
}

describe('@atrium-protocol/conformance', () => {
  it('passes all 11 built-in appliances across all 3 canonical regional profiles', async () => {
    const profiles = listReferenceProfiles();
    expect(profiles.length).toBe(3);

    const reports = await runBuiltinConformanceSuite({ profiles });
    expect(reports).toHaveLength(11 * 3);

    for (const report of reports) {
      expect(
        report.passed,
        `${report.label} failed: ${JSON.stringify(report.checks.filter((c) => c.status === 'fail'), null, 2)}`
      ).toBe(true);
      expect(report.counts.fail).toBe(0);
    }
  });

  it('validates sample-countertop-oven.manifest.json against Draft 2020-12 schema and passes C1-C7 with 0 skips', async () => {
    const sampleManifest = readJson('examples/conformance/sample-countertop-oven.manifest.json');
    const schema = readJson('spec/v0.1/manifest.schema.json');

    const ajv = new Ajv2020({ strict: false, allErrors: true });
    addFormats(ajv);
    const validate = ajv.compile(schema);
    expect(validate(sampleManifest), JSON.stringify(validate.errors)).toBe(true);

    const report = await runConformanceSuite({
      label: 'sample-countertop-oven',
      manifestJson: sampleManifest,
    });
    expect(report.passed).toBe(true);
    expect(report.counts.pass).toBe(7);
    expect(report.counts.fail).toBe(0);
    expect(report.counts.skip).toBe(0);
  });

  it('skips C5 and C6 cleanly for 0W battery-only devices instead of false-failing', async () => {
    const report = await runConformanceSuite({
      label: 'battery-only',
      manifestJson: makeBatteryOnlyManifest(),
    });
    expect(report.passed).toBe(true);
    const c5 = report.checks.find((c) => c.id === 'C5_FAST_GATE_ADMISSION_SAFETY');
    const c6 = report.checks.find((c) => c.id === 'C6_BUDGET_DROP_CURTAILMENT');
    expect(c5?.status).toBe('skip');
    expect(c6?.status).toBe('skip');
  });

  it('fails C1 cleanly on structurally invalid manifest JSON', async () => {
    const report = await runConformanceSuite({
      label: 'bad-structure',
      manifestJson: { protocol: 'wrong/v0', packet_type: 'NOPE' },
    });
    expect(report.passed).toBe(false);
    expect(report.checks[0].id).toBe('C1_MANIFEST_SCHEMA');
    expect(report.checks[0].status).toBe('fail');
    expect(report.checks.slice(1).every((c) => c.status === 'skip')).toBe(true);
  });

  it('fails C1 on semantically invalid manifests (missing fallback mode or standby > max)', async () => {
    const badFallback = readJson('examples/conformance/sample-countertop-oven.manifest.json');
    (badFallback.deterministic_guards as Record<string, unknown>).curtailment_fallback_mode =
      'nonexistent_mode';
    const report1 = await runConformanceSuite({ manifestJson: badFallback });
    expect(report1.passed).toBe(false);
    expect(report1.checks.find((c) => c.id === 'C1_MANIFEST_SCHEMA')?.status).toBe('fail');
    expect(report1.checks.find((c) => c.id === 'C6_BUDGET_DROP_CURTAILMENT')?.status).toBe('fail');

    const badStandby = readJson('examples/conformance/sample-countertop-oven.manifest.json');
    (badStandby.identity as Record<string, unknown>).standby_power_w = 9999;
    const report2 = await runConformanceSuite({ manifestJson: badStandby });
    expect(report2.passed).toBe(false);
    expect(report2.checks.find((c) => c.id === 'C1_MANIFEST_SCHEMA')?.status).toBe('fail');
  });

  it('detects behavioral violations via async custom ConformanceNodeAdapter', async () => {
    const sample = readJson('examples/conformance/sample-countertop-oven.manifest.json');

    const lockBypassReport = await runConformanceSuite({
      adapter: new AsyncProxyAdapter(new ApplianceNodeConformanceAdapter({ manifestJson: sample }), {
        ignorePhysicalLock: true,
      }),
    });
    expect(lockBypassReport.passed).toBe(false);
    expect(lockBypassReport.checks.find((c) => c.id === 'C3_PHYSICAL_LOCK_ENFORCEMENT')?.status).toBe('fail');

    const prepBypassReport = await runConformanceSuite({
      adapter: new AsyncProxyAdapter(new ApplianceNodeConformanceAdapter({ manifestJson: sample }), {
        ignorePrepRequired: true,
      }),
    });
    expect(prepBypassReport.passed).toBe(false);
    expect(prepBypassReport.checks.find((c) => c.id === 'C4_PREP_REQUIRED_ENFORCEMENT')?.status).toBe('fail');

    const gateBypassReport = await runConformanceSuite({
      adapter: new AsyncProxyAdapter(new ApplianceNodeConformanceAdapter({ manifestJson: sample }), {
        bypassFastGate: true,
      }),
    });
    expect(gateBypassReport.passed).toBe(false);
    expect(gateBypassReport.checks.find((c) => c.id === 'C5_FAST_GATE_ADMISSION_SAFETY')?.status).toBe('fail');

    const curtailRefuseReport = await runConformanceSuite({
      adapter: new AsyncProxyAdapter(new ApplianceNodeConformanceAdapter({ manifestJson: sample }), {
        refuseCurtailment: true,
      }),
    });
    expect(curtailRefuseReport.passed).toBe(false);
    expect(curtailRefuseReport.checks.find((c) => c.id === 'C6_BUDGET_DROP_CURTAILMENT')?.status).toBe('fail');

    const badPacketReport = await runConformanceSuite({
      adapter: new AsyncProxyAdapter(new ApplianceNodeConformanceAdapter({ manifestJson: sample }), {
        corruptPacket: true,
      }),
    });
    expect(badPacketReport.passed).toBe(false);
    expect(badPacketReport.checks.find((c) => c.id === 'C7_PACKET_ENVELOPE_VALIDITY')?.status).toBe('fail');
  });

  it('creates and disposes a fresh adapter per check in createAdapter factory mode', async () => {
    const sample = readJson('examples/conformance/sample-countertop-oven.manifest.json');
    let created = 0;
    let disposed = 0;
    let resets = 0;

    const report = await runConformanceSuite({
      label: 'factory-isolated',
      createAdapter: async () => {
        created++;
        return new AsyncProxyAdapter(
          new ApplianceNodeConformanceAdapter({ manifestJson: sample }),
          {
            onReset: () => {
              resets++;
            },
            onDispose: () => {
              disposed++;
            },
          }
        );
      },
    });

    expect(report.passed).toBe(true);
    expect(created).toBeGreaterThanOrEqual(6);
    expect(resets).toBeGreaterThanOrEqual(5);
    expect(disposed).toBe(created);
  });

  it('supports CLI invocations for builtin, manifest, JSON output, and failure exit codes', async () => {
    const samplePath = path.join(REPO_ROOT, 'examples/conformance/sample-countertop-oven.manifest.json');

    const sampleRes = await runCli(['--manifest', samplePath, '--format', 'json']);
    expect(sampleRes.exitCode).toBe(0);
    const parsedSample = JSON.parse(sampleRes.stdout) as { passed: boolean; summary: { targets: number } };
    expect(parsedSample.passed).toBe(true);
    expect(parsedSample.summary.targets).toBe(1);

    const builtinRes = await runCli(['--builtin', '--all-profiles', '--format', 'json']);
    expect(builtinRes.exitCode).toBe(0);
    const parsedBuiltin = JSON.parse(builtinRes.stdout) as { passed: boolean; summary: { targets: number } };
    expect(parsedBuiltin.passed).toBe(true);
    expect(parsedBuiltin.summary.targets).toBe(33);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atrium-conformance-'));
    try {
      const badFile = path.join(tmpDir, 'bad.json');
      fs.writeFileSync(badFile, JSON.stringify({ protocol: 'bad' }), 'utf8');
      const failRes = await runCli(['--manifest', badFile]);
      expect(failRes.exitCode).toBe(1);
      expect(failRes.stdout).toContain('[FAIL]');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
