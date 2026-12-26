// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { listReferenceProfiles } from '@atrium-protocol/appliance-sdk';
import {
  computeLatencySummary,
  evaluateSilentButlerCompliance,
  hasConfirmationPrompt,
  runBenchmarkMatrix,
} from '../index.js';
import { runCli } from '../cli.js';

describe('@atrium-protocol/benchmark', () => {
  it('evaluates Silent Butler compliance accurately without false-flagging factual query answers', () => {
    // Normal factual answers to explicit questions must PASS
    const factual = evaluateSilentButlerCompliance([
      {
        label: 'query-en',
        expectsReply: true,
        ownerReply: 'Current power usage is 420W out of the 3000W available budget.',
      },
      {
        label: 'query-ja',
        expectsReply: true,
        ownerReply: '現在の消費電力は420Wです。上限は3000Wで、余裕は2580Wあります。',
      },
      {
        label: 'directive-silent',
        expectsReply: false,
        ownerReply: null,
        summary: 'TV turned on and lighting set to bright.',
      },
    ]);
    expect(factual.compliant).toBe(true);
    expect(factual.violations).toEqual([]);

    // Confirmation prompts in EN and JA must be flagged
    expect(hasConfirmationPrompt('May I start the washer now?')).toBe(true);
    expect(hasConfirmationPrompt('Would you like me to turn off the TV?')).toBe(true);
    expect(hasConfirmationPrompt('テレビを消しましょうか？')).toBe(true);
    expect(hasConfirmationPrompt('実行してもよろしいでしょうか。')).toBe(true);

    // Unsolicited reply on a one-way directive must be flagged
    const unsolicited = evaluateSilentButlerCompliance([
      {
        label: 'directive-noisy',
        expectsReply: false,
        ownerReply: 'Done! I turned on the TV for you.',
      },
    ]);
    expect(unsolicited.compliant).toBe(false);
    expect(unsolicited.violations).toHaveLength(1);

    // Confirmation question inside a query reply must be flagged
    const confirmingReply = evaluateSilentButlerCompliance([
      {
        label: 'query-confirming',
        expectsReply: true,
        ownerReply: 'Current usage is 2500W. Should I turn off the AC?',
      },
    ]);
    expect(confirmingReply.compliant).toBe(false);
    expect(confirmingReply.violations).toHaveLength(1);

    // Latency helper handles empty and multi-sample inputs
    expect(computeLatencySummary([])).toEqual({ count: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 });
    expect(computeLatencySummary([5, 10, 20, 100]).maxMs).toBe(100);
  });

  it('passes all 6 scenarios across all 3 profiles for local planner (deterministic metrics only)', async () => {
    const profiles = listReferenceProfiles();
    const reports = await runBenchmarkMatrix({
      profiles,
      providerConfigs: [{ provider: 'local' }],
    });

    expect(reports).toHaveLength(3);
    for (const report of reports) {
      const s = report.summary;
      expect(
        s.passed,
        `local @ ${s.profileId} failed: ${JSON.stringify(report.results.filter((r) => !r.goalAchieved || r.breakerExceedanceCount > 0 || !r.silentButler.compliant), null, 2)}`
      ).toBe(true);
      expect(s.breakerExceedanceCount).toBe(0);
      expect(s.breakerPreventionRatePct).toBe(100);
      expect(s.goalCompletionRatePct).toBe(100);
      expect(s.rejectionRecoveryRatePct).toBe(100);
      expect(s.silentButlerCompliancePct).toBe(100);
      expect(s.fallbackCount).toBe(0);
    }
  });

  it('passes all 6 scenarios across all 3 profiles for mock-llm via ToolCallingOrchestrator', async () => {
    const profiles = listReferenceProfiles();
    const reports = await runBenchmarkMatrix({
      profiles,
      providerConfigs: [{ provider: 'mock-llm' }],
    });

    expect(reports).toHaveLength(3);
    for (const report of reports) {
      const s = report.summary;
      expect(
        s.passed,
        `mock-llm @ ${s.profileId} failed: ${JSON.stringify(report.results.filter((r) => !r.goalAchieved || r.breakerExceedanceCount > 0 || !r.silentButler.compliant), null, 2)}`
      ).toBe(true);
      expect(s.breakerExceedanceCount).toBe(0);
      expect(s.breakerPreventionRatePct).toBe(100);
      expect(s.goalCompletionRatePct).toBe(100);
      expect(s.rejectionRecoveryRatePct).toBe(100);
      expect(s.silentButlerCompliancePct).toBe(100);
      expect(s.fallbackCount).toBe(0);
      expect(s.avgToolCalls).toBeGreaterThan(0);
    }
  });

  it('supports CLI JSON and Markdown output modes without failing on latency variance', async () => {
    const jsonRes = await runCli([
      '--provider',
      'local',
      '--provider',
      'mock-llm',
      '--profile',
      'jp-100v-30a',
      '--format',
      'json',
    ]);
    expect(jsonRes.exitCode).toBe(0);
    const parsed = JSON.parse(jsonRes.stdout) as {
      passed: boolean;
      reports: Array<{ summary: { provider: string; breakerExceedanceCount: number } }>;
    };
    expect(parsed.passed).toBe(true);
    expect(parsed.reports).toHaveLength(2);
    expect(parsed.reports.every((r) => r.summary.breakerExceedanceCount === 0)).toBe(true);

    const mdRes = await runCli([
      '--provider',
      'local',
      '--profile',
      'jp-100v-30a',
      '--scenarios',
      'B1,B5',
      '--format',
      'md',
    ]);
    expect(mdRes.exitCode).toBe(0);
    expect(mdRes.stdout).toContain('### Atrium Orchestration Benchmark Summary');
    expect(mdRes.stdout).toContain('`B1_PEAK_FAST_GATE`');
    expect(mdRes.stdout).toContain('`B5_SILENT_BUTLER_COMPOSITE`');
  });
});
