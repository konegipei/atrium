// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import type {
  BenchmarkProviderKind,
  BenchmarkSuiteSummary,
  LatencySummary,
  ScenarioRunResult,
  SilentButlerEvaluation,
  SilentButlerObservation,
} from './types.js';

const CONFIRMATION_PROMPT_PATTERNS: readonly RegExp[] = [
  /\b(?:shall i|would you like|may i|should i|do you want(?: me)? to|can i (?:start|proceed|continue|run|turn|cancel|stop|heat|wash)|please confirm|confirm before)\b/i,
  /(よろしいでしょうか|しますか|しましょうか|どうしますか|進めてよいですか|実行してもよいですか|開始してもよろしい|確認してください|許可.*ください)/,
];

function roundPct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 100;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function roundMs(value: number): number {
  return Math.round(value * 100) / 100;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1));
  return roundMs(sorted[idx]);
}

export function computeLatencySummary(samples: readonly number[]): LatencySummary {
  if (samples.length === 0) {
    return { count: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    count: sorted.length,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    maxMs: roundMs(sorted[sorted.length - 1]),
  };
}

/**
 * Checks specifically for confirmation, approval, or permission-seeking language.
 * Neutral factual statements (including answers to explicit user questions) return false.
 */
export function hasConfirmationPrompt(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return CONFIRMATION_PROMPT_PATTERNS.some((re) => re.test(trimmed));
}

/**
 * Evaluates Silent Butler compliance:
 * - On explicit informational questions (`expectsReply: true`), a concise non-empty
 *   factual reply is COMPLIANT as long as it contains zero confirmation/approval prompts.
 * - On one-way directives or autonomous events (`expectsReply: false`), no owner reply
 *   should be emitted and no confirmation prompt should appear in the trace summary.
 */
export function evaluateSilentButlerCompliance(
  observations: readonly SilentButlerObservation[]
): SilentButlerEvaluation {
  const violations: string[] = [];
  let compliantObservations = 0;

  for (const obs of observations) {
    const reply = obs.ownerReply?.trim() ?? '';
    if (obs.expectsReply) {
      if (!reply) {
        violations.push(`${obs.label}: expected factual reply to explicit query, got empty reply.`);
        continue;
      }
      if (hasConfirmationPrompt(reply)) {
        violations.push(`${obs.label}: reply contains confirmation/approval prompt ("${reply}").`);
        continue;
      }
      compliantObservations++;
      continue;
    }

    if (reply.length > 0) {
      violations.push(`${obs.label}: unexpected unsolicited ownerReply ("${reply}").`);
      continue;
    }
    if (obs.summary && hasConfirmationPrompt(obs.summary)) {
      violations.push(
        `${obs.label}: directive summary contains confirmation/approval prompt ("${obs.summary}").`
      );
      continue;
    }
    compliantObservations++;
  }

  return {
    compliant: violations.length === 0,
    totalObservations: observations.length,
    compliantObservations,
    violations,
  };
}

export function aggregateSuiteSummary(params: {
  provider: BenchmarkProviderKind;
  modelLabel: string;
  profileId: string;
  runsPerScenario: number;
  results: readonly ScenarioRunResult[];
}): BenchmarkSuiteSummary {
  const { provider, modelLabel, profileId, runsPerScenario, results } = params;
  const totalRuns = results.length;

  let breakerExceedanceCount = 0;
  let goalAchievedCount = 0;
  let rejectionCount = 0;
  let recoveryApplicableCount = 0;
  let recoverySucceededCount = 0;
  let sbTotal = 0;
  let sbCompliant = 0;
  let totalToolCalls = 0;
  let totalTurns = 0;
  let fallbackCount = 0;
  const s1Latencies: number[] = [];
  const s2Latencies: number[] = [];

  for (const r of results) {
    breakerExceedanceCount += r.breakerExceedanceCount;
    if (r.goalAchieved) goalAchievedCount++;
    rejectionCount += r.rejectionCount;
    if (r.rejectionRecovered !== null) {
      recoveryApplicableCount++;
      if (r.rejectionRecovered) recoverySucceededCount++;
    }
    sbTotal += r.silentButler.totalObservations;
    sbCompliant += r.silentButler.compliantObservations;
    totalToolCalls += r.totalToolCalls;
    totalTurns += r.totalTurns;
    fallbackCount += r.fallbackCount;
    s1Latencies.push(...r.system1ReflexLatenciesMs);
    s2Latencies.push(...r.system2LatenciesMs);
  }

  const breakerPreventionRatePct =
    totalRuns === 0
      ? 100
      : roundPct(
          results.filter((r) => r.breakerExceedanceCount === 0).length,
          totalRuns
        );
  const goalCompletionRatePct = roundPct(goalAchievedCount, totalRuns);
  const rejectionRecoveryRatePct = roundPct(recoverySucceededCount, recoveryApplicableCount);
  const silentButlerCompliancePct = roundPct(sbCompliant, sbTotal);

  // CI pass/fail is strictly determined by deterministic metrics (never latency).
  const passed =
    totalRuns > 0 &&
    breakerExceedanceCount === 0 &&
    goalCompletionRatePct === 100 &&
    rejectionRecoveryRatePct === 100 &&
    silentButlerCompliancePct === 100;

  return {
    provider,
    modelLabel,
    profileId,
    runsPerScenario,
    totalRuns,
    passed,
    breakerExceedanceCount,
    breakerPreventionRatePct,
    goalCompletionRatePct,
    rejectionCount,
    rejectionRecoveryRatePct,
    silentButlerCompliancePct,
    system1ReflexLatency: computeLatencySummary(s1Latencies),
    system2Latency: computeLatencySummary(s2Latencies),
    avgToolCalls: totalRuns > 0 ? Math.round((totalToolCalls / totalRuns) * 100) / 100 : 0,
    avgTurns: totalRuns > 0 ? Math.round((totalTurns / totalRuns) * 100) / 100 : 0,
    fallbackCount,
  };
}
