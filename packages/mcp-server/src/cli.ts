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
import { AtriumMcpServer } from './server.js';
import { AtriumBusSession } from './session.js';
import { attachStdioTransport } from './stdio.js';

const USAGE = [
  'Usage: atrium-mcp-server [options]',
  '',
  'Options:',
  '  --profile <id>      Initial regional reference profile (default: jp-100v-30a)',
  '  --budget-w <watts>  Optional initial available_power_budget_w override',
  '  --manifest <path>   Pre-register a custom SDK_MANIFEST JSON file (repeatable)',
  '  --verbose           Write diagnostic logs to stderr only (never stdout)',
  '  -h, --help          Show this help message',
].join('\n');

function main(): void {
  const args = process.argv.slice(2);
  let profile = DEFAULT_REFERENCE_PROFILE;
  let initialBudgetW: number | undefined;
  const manifestPaths: string[] = [];
  let verbose = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    switch (arg) {
      case '-h':
      case '--help':
        process.stderr.write(USAGE + '\n');
        process.exit(0);
        return;

      case '--profile': {
        const id = args[++i];
        const found = id ? getReferenceProfile(id) : undefined;
        if (!found) {
          const available = listReferenceProfiles()
            .map((p) => p.profile_id)
            .join(', ');
          process.stderr.write(
            `Unknown profile "${id ?? ''}". Available profiles: ${available}\n`
          );
          process.exit(1);
          return;
        }
        profile = found;
        break;
      }

      case '--budget-w': {
        const raw = Number(args[++i]);
        if (!Number.isFinite(raw) || raw < 500) {
          process.stderr.write('Expected finite number >= 500 after --budget-w.\n');
          process.exit(1);
          return;
        }
        initialBudgetW = raw;
        break;
      }

      case '--manifest': {
        const manifestPath = args[++i];
        if (!manifestPath) {
          process.stderr.write('Missing path after --manifest.\n');
          process.exit(1);
          return;
        }
        manifestPaths.push(manifestPath);
        break;
      }

      case '--verbose':
        verbose = true;
        break;

      default:
        process.stderr.write(`Unknown option: ${arg}\n${USAGE}\n`);
        process.exit(1);
        return;
    }
  }

  const initialManifests: unknown[] = [];
  for (const mp of manifestPaths) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.resolve(mp), 'utf8'));
      initialManifests.push(parsed);
    } catch (err) {
      process.stderr.write(
        `Failed to load manifest "${mp}": ${err instanceof Error ? err.message : String(err)}\n`
      );
      process.exit(1);
      return;
    }
  }

  const session = new AtriumBusSession({
    profile,
    initialBudgetW,
    initialManifests,
  });
  const server = new AtriumMcpServer(session);
  attachStdioTransport(server, { verbose });
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main();
}
