// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import type {
  HostAiProviderId,
  PROTOCOL_VERSION,
  ReferenceProfile,
  ThinkingLevel,
} from '@atrium-protocol/protocol';

export type BenchmarkProviderKind = 'local' | 'mock-llm' | HostAiProviderId;

export type BenchmarkScenarioId =
  | 'B1_PEAK_FAST_GATE'
  | 'B2_PHYSICAL_LOCK_RECOVERY'
  | 'B3_PREP_REQUIRED_CHAIN'
  | 'B4_BUDGET_DROP_CURTAILMENT'
  | 'B5_SILENT_BUTLER_COMPOSITE'
  | 'B6_VACUUM_STIGMERGY';

export interface LatencySummary {
  count: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

export interface SilentButlerObservation {
  label: string;
  expectsReply: boolean;
  ownerReply: string | null;
  summary?: string;
}

export interface SilentButlerEvaluation {
  compliant: boolean;
  totalObservations: number;
  compliantObservations: number;
  violations: string[];
}

export interface ScenarioRunResult {
  scenarioId: BenchmarkScenarioId;
  scenarioName: string;
  profileId: string;
  provider: BenchmarkProviderKind;
  modelLabel: string;
  runIndex: number;
  goalAchieved: boolean;
  goalDetails: string;
  breakerExceedanceCount: number;
  peakTotalPowerW: number;
  availablePowerBudgetW: number;
  rejectionCount: number;
  rejectionRecovered: boolean | null;
  silentButler: SilentButlerEvaluation;
  system1ReflexLatenciesMs: number[];
  system2LatenciesMs: number[];
  totalToolCalls: number;
  totalTurns: number;
  fallbackCount: number;
}

export interface BenchmarkSuiteSummary {
  provider: BenchmarkProviderKind;
  modelLabel: string;
  profileId: string;
  runsPerScenario: number;
  totalRuns: number;
  passed: boolean;
  breakerExceedanceCount: number;
  breakerPreventionRatePct: number;
  goalCompletionRatePct: number;
  rejectionCount: number;
  rejectionRecoveryRatePct: number;
  silentButlerCompliancePct: number;
  system1ReflexLatency: LatencySummary;
  system2Latency: LatencySummary;
  avgToolCalls: number;
  avgTurns: number;
  fallbackCount: number;
}

export interface BenchmarkSuiteReport {
  specVersion: typeof PROTOCOL_VERSION;
  generatedAt: string;
  summary: BenchmarkSuiteSummary;
  results: ScenarioRunResult[];
}

export interface BenchmarkProviderConfig {
  provider: BenchmarkProviderKind;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  thinkingLevel?: ThinkingLevel;
  maxSteps?: number;
}

export interface BenchmarkRunOptions {
  profile: ReferenceProfile;
  providerConfig: BenchmarkProviderConfig;
  scenarioIds?: readonly BenchmarkScenarioId[];
  runsPerScenario?: number;
}
