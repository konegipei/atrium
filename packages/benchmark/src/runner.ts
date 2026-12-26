// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { PROTOCOL_VERSION, type ReferenceProfile } from '@atrium-protocol/protocol';
import {
  HOST_AI_PROVIDER_PRESETS,
  ToolCallingOrchestrator,
  createMultiProviderOrchestrator,
} from '../../../simulator/src/core/ai/index';
import {
  LocalConstraintPlanner,
  type System2Orchestrator,
} from '../../../simulator/src/core/localPlanner';
import { aggregateSuiteSummary } from './metrics.js';
import { DeterministicMockLlmAdapter } from './mockProvider.js';
import { ALL_BENCHMARK_SCENARIO_IDS, BENCHMARK_SCENARIOS } from './scenarios.js';
import type {
  BenchmarkProviderConfig,
  BenchmarkRunOptions,
  BenchmarkSuiteReport,
  BenchmarkScenarioId,
  ScenarioRunResult,
} from './types.js';

export function resolveModelLabel(config: BenchmarkProviderConfig): string {
  if (config.provider === 'local') {
    return 'LocalConstraintPlanner';
  }
  if (config.provider === 'mock-llm') {
    return 'DeterministicMockLlm';
  }
  const preset = HOST_AI_PROVIDER_PRESETS[config.provider];
  return config.model?.trim() || preset.defaultModel;
}

export function createBenchmarkOrchestrator(
  config: BenchmarkProviderConfig
): System2Orchestrator {
  if (config.provider === 'local') {
    return new LocalConstraintPlanner();
  }
  if (config.provider === 'mock-llm') {
    const adapter = new DeterministicMockLlmAdapter();
    return new ToolCallingOrchestrator(adapter, () => ({ maxSteps: config.maxSteps ?? 6 }));
  }

  const preset = HOST_AI_PROVIDER_PRESETS[config.provider];
  return createMultiProviderOrchestrator(() => ({
    provider: config.provider as Exclude<BenchmarkProviderConfig['provider'], 'local' | 'mock-llm'>,
    apiKey: config.apiKey ?? '',
    model: config.model?.trim() || preset.defaultModel,
    baseUrl: config.baseUrl?.trim() || preset.defaultBaseUrl,
    thinkingLevel: config.thinkingLevel ?? 'low',
    maxSteps: config.maxSteps ?? 6,
  }));
}

export async function runBenchmarkSuite(
  options: BenchmarkRunOptions
): Promise<BenchmarkSuiteReport> {
  const { profile, providerConfig } = options;
  const scenarioIds = options.scenarioIds ?? ALL_BENCHMARK_SCENARIO_IDS;
  const runsPerScenario = Math.max(1, Math.round(options.runsPerScenario ?? 1));
  const modelLabel = resolveModelLabel(providerConfig);

  const results: ScenarioRunResult[] = [];

  for (const scenarioId of scenarioIds) {
    const scenario = BENCHMARK_SCENARIOS[scenarioId];
    for (let runIndex = 1; runIndex <= runsPerScenario; runIndex++) {
      const orchestrator = createBenchmarkOrchestrator(providerConfig);
      const res = await scenario.execute({
        profile,
        provider: providerConfig.provider,
        modelLabel,
        orchestrator,
        runIndex,
      });
      results.push(res);
    }
  }

  const summary = aggregateSuiteSummary({
    provider: providerConfig.provider,
    modelLabel,
    profileId: profile.profile_id,
    runsPerScenario,
    results,
  });

  return {
    specVersion: PROTOCOL_VERSION,
    generatedAt: new Date().toISOString(),
    summary,
    results,
  };
}

export async function runBenchmarkMatrix(params: {
  profiles: readonly ReferenceProfile[];
  providerConfigs: readonly BenchmarkProviderConfig[];
  scenarioIds?: readonly BenchmarkScenarioId[];
  runsPerScenario?: number;
}): Promise<BenchmarkSuiteReport[]> {
  const reports: BenchmarkSuiteReport[] = [];
  for (const providerConfig of params.providerConfigs) {
    for (const profile of params.profiles) {
      reports.push(
        await runBenchmarkSuite({
          profile,
          providerConfig,
          scenarioIds: params.scenarioIds,
          runsPerScenario: params.runsPerScenario,
        })
      );
    }
  }
  return reports;
}
