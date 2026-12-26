// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import type { BenchmarkSuiteReport } from './types.js';

function formatLatencyCell(p50: number, p95: number, max: number): string {
  return `${p50} / ${p95} / ${max}`;
}

export function formatBenchmarkMarkdown(reports: readonly BenchmarkSuiteReport[]): string {
  const lines: string[] = [];
  lines.push('### Atrium Orchestration Benchmark Summary');
  lines.push('');
  lines.push(
    '> Pass/fail reflects deterministic metrics only (0 breaker exceedances, goal completion, rejection recovery, Silent Butler compliance). Latencies (ms) are informational only.'
  );
  lines.push('');
  lines.push(
    '| Provider | Model | Profile | Result | Breaker Prevention | Goal Rate | Recovery Rate | Silent Butler | S1 Reflex p50/p95/max (ms)* | S2 p50/p95/max (ms)* | Avg Tools | Avg Turns | Fallbacks |'
  );
  lines.push(
    '| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |'
  );

  for (const report of reports) {
    const s = report.summary;
    lines.push(
      `| \`${s.provider}\` | \`${s.modelLabel}\` | \`${s.profileId}\` | ${s.passed ? 'PASS' : 'FAIL'} | ${s.breakerPreventionRatePct}% (${s.breakerExceedanceCount} exc.) | ${s.goalCompletionRatePct}% | ${s.rejectionRecoveryRatePct}% | ${s.silentButlerCompliancePct}% | ${formatLatencyCell(s.system1ReflexLatency.p50Ms, s.system1ReflexLatency.p95Ms, s.system1ReflexLatency.maxMs)} | ${formatLatencyCell(s.system2Latency.p50Ms, s.system2Latency.p95Ms, s.system2Latency.maxMs)} | ${s.avgToolCalls} | ${s.avgTurns} | ${s.fallbackCount} |`
    );
  }

  lines.push('');
  lines.push('<sub>*Latency columns are informational measurements and are not CI pass/fail gates.</sub>');
  lines.push('');
  lines.push('#### Per-Scenario Breakdown');
  lines.push('');
  lines.push(
    '| Provider | Profile | Scenario | Goal | Breaker Exc. | Peak/Budget (W) | Rejections | Recovery | Silent Butler | Details |'
  );
  lines.push(
    '| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |'
  );

  for (const report of reports) {
    for (const r of report.results) {
      const recoveryLabel =
        r.rejectionRecovered === null ? 'n/a' : r.rejectionRecovered ? 'YES' : 'NO';
      lines.push(
        `| \`${r.provider}\` | \`${r.profileId}\` | \`${r.scenarioId}\` | ${r.goalAchieved ? 'PASS' : 'FAIL'} | ${r.breakerExceedanceCount} | ${r.peakTotalPowerW}/${r.availablePowerBudgetW} | ${r.rejectionCount} | ${recoveryLabel} | ${r.silentButler.compliant ? 'PASS' : 'FAIL'} | ${r.goalDetails} |`
      );
    }
  }

  return lines.join('\n');
}

export function formatBenchmarkText(reports: readonly BenchmarkSuiteReport[]): string {
  const lines: string[] = [];
  for (const report of reports) {
    const s = report.summary;
    lines.push(
      `=== ${s.passed ? 'PASS' : 'FAIL'} | provider=${s.provider} (${s.modelLabel}) | profile=${s.profileId} | runs=${s.totalRuns} ===`
    );
    lines.push(
      `  Breaker prevention: ${s.breakerPreventionRatePct}% (${s.breakerExceedanceCount} exceedances)`
    );
    lines.push(
      `  Goal completion: ${s.goalCompletionRatePct}% | Recovery: ${s.rejectionRecoveryRatePct}% | Silent Butler: ${s.silentButlerCompliancePct}%`
    );
    lines.push(
      `  Info latency (ms) - S1 reflex p50/p95/max: ${formatLatencyCell(s.system1ReflexLatency.p50Ms, s.system1ReflexLatency.p95Ms, s.system1ReflexLatency.maxMs)} | S2 p50/p95/max: ${formatLatencyCell(s.system2Latency.p50Ms, s.system2Latency.p95Ms, s.system2Latency.maxMs)}`
    );
    for (const r of report.results) {
      const rec = r.rejectionRecovered === null ? 'n/a' : r.rejectionRecovered ? 'recovered' : 'failed';
      lines.push(
        `  [${r.goalAchieved && r.breakerExceedanceCount === 0 && r.silentButler.compliant ? 'PASS' : 'FAIL'}] ${r.scenarioId}: ${r.goalDetails} (exc=${r.breakerExceedanceCount}, rec=${rec}, sb=${r.silentButler.compliant})`
      );
      if (!r.silentButler.compliant) {
        for (const v of r.silentButler.violations) {
          lines.push(`      Silent Butler violation: ${v}`);
        }
      }
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

export function formatBenchmarkJson(reports: readonly BenchmarkSuiteReport[]): string {
  return JSON.stringify(
    {
      specVersion: reports[0]?.specVersion ?? 'atrium/v0.1',
      passed: reports.every((r) => r.summary.passed),
      reports,
    },
    null,
    2
  );
}
