#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_REFERENCE_PROFILE,
  getReferenceProfile,
  listReferenceProfiles,
} from '@atrium-protocol/appliance-sdk';
import type { ReferenceProfile, ThinkingLevel } from '@atrium-protocol/protocol';
import {
  formatBenchmarkJson,
  formatBenchmarkMarkdown,
  formatBenchmarkText,
} from './reporters.js';
import { runBenchmarkMatrix } from './runner.js';
import { ALL_BENCHMARK_SCENARIO_IDS } from './scenarios.js';
import type {
  BenchmarkProviderConfig,
  BenchmarkProviderKind,
  BenchmarkScenarioId,
} from './types.js';

export interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

const VALID_PROVIDERS = new Set<BenchmarkProviderKind>([
  'local',
  'mock-llm',
  'gemini',
  'openai-compatible',
  'anthropic',
  'ollama',
]);

const VALID_THINKING_LEVELS = new Set<ThinkingLevel>(['minimal', 'low', 'medium', 'high', 'xhigh']);

const USAGE = [
  'Usage: atrium-benchmark [options]',
  '',
  'Options:',
  '  --provider <kind>       local | mock-llm | gemini | openai-compatible | anthropic | ollama (repeatable; default: local)',
  '  --profile <id>          Reference profile ID (default: jp-100v-30a)',
  '  --all-profiles          Run across all canonical reference profiles',
  '  --scenarios <list>      Comma-separated scenario IDs (default: all B1..B6)',
  '  --runs <n>              Repetitions per scenario (default: 1)',
  '  --model <id>            Model ID override for live providers',
  '  --base-url <url>        Base URL override for OpenAI-compatible/Anthropic/Ollama providers',
  '  --thinking-level <lvl>  Gemini thinking level (minimal|low|medium|high|xhigh)',
  '  --format <type>         Output format: text | md | json (default: text)',
  '  --out <path>            Write formatted report to a file in addition to stdout',
  '  -h, --help              Show this help message',
  '',
  'Environment variables (for live providers only; never printed):',
  '  ATRIUM_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY',
].join('\n');

function resolveApiKeyFromEnv(provider: BenchmarkProviderKind): string | undefined {
  if (provider === 'local' || provider === 'mock-llm' || provider === 'ollama') {
    return process.env.ATRIUM_API_KEY;
  }
  if (provider === 'gemini') {
    return process.env.GEMINI_API_KEY ?? process.env.ATRIUM_API_KEY;
  }
  if (provider === 'anthropic') {
    return process.env.ANTHROPIC_API_KEY ?? process.env.ATRIUM_API_KEY;
  }
  return process.env.OPENAI_API_KEY ?? process.env.ATRIUM_API_KEY;
}

export async function runCli(argv: string[]): Promise<CliResult> {
  const providers: BenchmarkProviderKind[] = [];
  let profileId: string | undefined;
  let allProfiles = false;
  let scenarioIds: BenchmarkScenarioId[] | undefined;
  let runsPerScenario = 1;
  let model: string | undefined;
  let baseUrl: string | undefined;
  let thinkingLevel: ThinkingLevel | undefined;
  let format: 'text' | 'md' | 'json' = 'text';
  let outPath: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        return { exitCode: 0, stdout: USAGE + '\n', stderr: '' };

      case '--provider': {
        const value = argv[++i] as BenchmarkProviderKind | undefined;
        if (!value || !VALID_PROVIDERS.has(value)) {
          return {
            exitCode: 1,
            stdout: '',
            stderr: `Invalid provider "${value ?? ''}".\n${USAGE}\n`,
          };
        }
        providers.push(value);
        break;
      }

      case '--profile': {
        const value = argv[++i];
        if (!value) {
          return { exitCode: 1, stdout: '', stderr: 'Missing profile ID after --profile.\n' };
        }
        profileId = value;
        break;
      }

      case '--all-profiles':
        allProfiles = true;
        break;

      case '--scenarios': {
        const raw = argv[++i];
        if (!raw) {
          return { exitCode: 1, stdout: '', stderr: 'Missing scenario list after --scenarios.\n' };
        }
        const parsed = raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        for (const id of parsed) {
          const match = ALL_BENCHMARK_SCENARIO_IDS.find(
            (valid) => valid === id || valid.startsWith(`${id}_`)
          );
          if (!match) {
            return {
              exitCode: 1,
              stdout: '',
              stderr: `Unknown scenario "${id}". Valid IDs: ${ALL_BENCHMARK_SCENARIO_IDS.join(', ')}\n`,
            };
          }
          if (!scenarioIds) scenarioIds = [];
          scenarioIds.push(match);
        }
        break;
      }

      case '--runs': {
        const raw = Number(argv[++i]);
        if (!Number.isInteger(raw) || raw < 1 || raw > 20) {
          return {
            exitCode: 1,
            stdout: '',
            stderr: 'Expected integer between 1 and 20 after --runs.\n',
          };
        }
        runsPerScenario = raw;
        break;
      }

      case '--model':
        model = argv[++i];
        if (!model) {
          return { exitCode: 1, stdout: '', stderr: 'Missing model ID after --model.\n' };
        }
        break;

      case '--base-url':
        baseUrl = argv[++i];
        if (!baseUrl) {
          return { exitCode: 1, stdout: '', stderr: 'Missing URL after --base-url.\n' };
        }
        break;

      case '--thinking-level': {
        const raw = argv[++i] as ThinkingLevel | undefined;
        if (!raw || !VALID_THINKING_LEVELS.has(raw)) {
          return {
            exitCode: 1,
            stdout: '',
            stderr: `Invalid thinking level "${raw ?? ''}".\n`,
          };
        }
        thinkingLevel = raw;
        break;
      }

      case '--format': {
        const value = argv[++i];
        if (value !== 'text' && value !== 'md' && value !== 'json') {
          return {
            exitCode: 1,
            stdout: '',
            stderr: `Invalid format "${value ?? ''}". Expected text, md, or json.\n`,
          };
        }
        format = value;
        break;
      }

      case '--out':
        outPath = argv[++i];
        if (!outPath) {
          return { exitCode: 1, stdout: '', stderr: 'Missing path after --out.\n' };
        }
        break;

      default:
        return { exitCode: 1, stdout: '', stderr: `Unknown option: ${arg}\n${USAGE}\n` };
    }
  }

  const effectiveProviders: BenchmarkProviderKind[] =
    providers.length > 0 ? providers : ['local'];

  let profiles: readonly ReferenceProfile[];
  if (allProfiles) {
    profiles = listReferenceProfiles();
  } else if (profileId) {
    const found = getReferenceProfile(profileId);
    if (!found) {
      return {
        exitCode: 1,
        stdout: '',
        stderr: `Unknown profile "${profileId}".\n`,
      };
    }
    profiles = [found];
  } else {
    profiles = [DEFAULT_REFERENCE_PROFILE];
  }

  const providerConfigs: BenchmarkProviderConfig[] = effectiveProviders.map((provider) => ({
    provider,
    apiKey: resolveApiKeyFromEnv(provider),
    model,
    baseUrl,
    thinkingLevel,
  }));

  const reports = await runBenchmarkMatrix({
    profiles,
    providerConfigs,
    scenarioIds,
    runsPerScenario,
  });

  const formatted =
    format === 'json'
      ? formatBenchmarkJson(reports)
      : format === 'md'
        ? formatBenchmarkMarkdown(reports)
        : formatBenchmarkText(reports);

  if (outPath) {
    const resolvedOut = path.resolve(outPath);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(resolvedOut, formatted + '\n', 'utf8');
  }

  const allPassed = reports.every((r) => r.summary.passed);
  return {
    exitCode: allPassed ? 0 : 1,
    stdout: formatted + '\n',
    stderr: '',
  };
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  runCli(process.argv.slice(2))
    .then((result) => {
      if (result.stdout) process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      process.exit(result.exitCode);
    })
    .catch((err) => {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    });
}
