// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import type { ConformanceCheckStatus, ConformanceReport } from './types.js';

function statusTag(status: ConformanceCheckStatus): string {
  switch (status) {
    case 'pass':
      return '[PASS]';
    case 'fail':
      return '[FAIL]';
    case 'skip':
      return '[SKIP]';
  }
}

export function formatReportText(report: ConformanceReport): string {
  const lines: string[] = [];
  const overall = report.passed ? 'PASS' : 'FAIL';
  lines.push(
    `=== ${overall} | ${report.label} | profile=${report.profileId} | spec=${report.specVersion} (${report.durationMs}ms) ===`
  );
  for (const check of report.checks) {
    lines.push(
      `  ${statusTag(check.status)} ${check.id}: ${check.details}`
    );
  }
  lines.push(
    `  Summary: ${report.counts.pass} pass, ${report.counts.fail} fail, ${report.counts.skip} skip`
  );
  return lines.join('\n');
}

export function formatReportsText(reports: readonly ConformanceReport[]): string {
  const sections = reports.map((r) => formatReportText(r));
  let totalTargets = reports.length;
  let passedTargets = 0;
  let failedTargets = 0;
  let passChecks = 0;
  let failChecks = 0;
  let skipChecks = 0;

  for (const r of reports) {
    if (r.passed) passedTargets++;
    else failedTargets++;
    passChecks += r.counts.pass;
    failChecks += r.counts.fail;
    skipChecks += r.counts.skip;
  }

  sections.push(
    [
      '------------------------------------------------------------',
      `TOTAL: ${passedTargets}/${totalTargets} targets passed (${failedTargets} failed) | checks: ${passChecks} pass, ${failChecks} fail, ${skipChecks} skip`,
    ].join('\n')
  );
  return sections.join('\n\n');
}

export function formatReportsJson(reports: readonly ConformanceReport[]): string {
  const passedTargets = reports.filter((r) => r.passed).length;
  const failedTargets = reports.length - passedTargets;
  return JSON.stringify(
    {
      specVersion: reports[0]?.specVersion ?? 'atrium/v0.1',
      passed: failedTargets === 0,
      summary: {
        targets: reports.length,
        passedTargets,
        failedTargets,
        pass: reports.reduce((sum, r) => sum + r.counts.pass, 0),
        fail: reports.reduce((sum, r) => sum + r.counts.fail, 0),
        skip: reports.reduce((sum, r) => sum + r.counts.skip, 0),
      },
      reports,
    },
    null,
    2
  );
}
