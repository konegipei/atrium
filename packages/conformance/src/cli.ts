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
import type { ReferenceProfile } from '@atrium-protocol/protocol';
import { formatReportsJson, formatReportsText } from './formatters.js';
import { runBuiltinConformanceSuite, runConformanceSuite } from './runner.js';
import type { ConformanceReport } from './types.js';

export interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

const USAGE = [
  'Usage: atrium-conformance [options]',
  '',
  'Options:',
  '  --manifest <path>   Validate a wire-format SDK_MANIFEST JSON file (repeatable)',
  '  --builtin           Validate all 11 built-in Atrium appliance nodes',
  '  --profile <id>      Reference profile ID (default: jp-100v-30a)',
  '  --all-profiles      Run against all canonical reference profiles',
  '  --format <type>     Output format: text | json (default: text)',
  '  -h, --help          Show this help message',
].join('\n');

export async function runCli(argv: string[]): Promise<CliResult> {
  const manifestPaths: string[] = [];
  let runBuiltin = false;
  let profileId: string | undefined;
  let allProfiles = false;
  let format: 'text' | 'json' = 'text';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        return { exitCode: 0, stdout: USAGE + '\n', stderr: '' };

      case '--manifest': {
        const value = argv[++i];
        if (!value) {
          return { exitCode: 1, stdout: '', stderr: 'Missing file path after --manifest.\n' };
        }
        manifestPaths.push(value);
        break;
      }

      case '--builtin':
        runBuiltin = true;
        break;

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

      case '--format': {
        const value = argv[++i];
        if (value !== 'text' && value !== 'json') {
          return {
            exitCode: 1,
            stdout: '',
            stderr: `Invalid format "${value ?? ''}". Expected "text" or "json".\n`,
          };
        }
        format = value;
        break;
      }

      default:
        return { exitCode: 1, stdout: '', stderr: `Unknown option: ${arg}\n${USAGE}\n` };
    }
  }

  if (manifestPaths.length === 0 && !runBuiltin) {
    return {
      exitCode: 1,
      stdout: '',
      stderr: `Specify at least one --manifest <path> or --builtin.\n${USAGE}\n`,
    };
  }

  let profiles: readonly ReferenceProfile[];
  if (allProfiles) {
    profiles = listReferenceProfiles();
  } else if (profileId) {
    const found = getReferenceProfile(profileId);
    if (!found) {
      const available = listReferenceProfiles()
        .map((p) => p.profile_id)
        .join(', ');
      return {
        exitCode: 1,
        stdout: '',
        stderr: `Unknown profile "${profileId}". Available profiles: ${available}\n`,
      };
    }
    profiles = [found];
  } else {
    profiles = [DEFAULT_REFERENCE_PROFILE];
  }

  const reports: ConformanceReport[] = [];

  for (const manifestPath of manifestPaths) {
    const resolved = path.resolve(manifestPath);
    let parsed: unknown;
    try {
      const raw = fs.readFileSync(resolved, 'utf8');
      parsed = JSON.parse(raw);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        exitCode: 1,
        stdout: '',
        stderr: `Failed to read manifest "${manifestPath}": ${msg}\n`,
      };
    }

    for (const profile of profiles) {
      const report = await runConformanceSuite(
        {
          label: `${path.basename(manifestPath)} @ ${profile.profile_id}`,
          manifestJson: parsed,
        },
        { profile }
      );
      reports.push(report);
    }
  }

  if (runBuiltin) {
    const builtinReports = await runBuiltinConformanceSuite({ profiles });
    reports.push(...builtinReports);
  }

  const allPassed = reports.every((r) => r.passed);
  const stdout =
    format === 'json' ? formatReportsJson(reports) + '\n' : formatReportsText(reports) + '\n';

  return {
    exitCode: allPassed ? 0 : 1,
    stdout,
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
