// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listReferenceProfiles } from '../packages/appliance-sdk/dist/index.js';
import { formatReportsText, runConformanceSuite } from '../packages/conformance/dist/index.js';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const BRIDGE_BIN = path.join(REPO_ROOT, 'ports', 'embedded-c', 'build', 'conformance_bridge');

class LineReader {
  constructor(stream) {
    this.buffer = '';
    this.queue = [];
    this.waiters = [];
    this.ended = false;
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      this.buffer += chunk;
      let idx = this.buffer.indexOf('\n');
      while (idx !== -1) {
        const line = this.buffer.slice(0, idx).replace(/\r$/, '');
        this.buffer = this.buffer.slice(idx + 1);
        if (this.waiters.length > 0) {
          this.waiters.shift().resolve(line);
        } else {
          this.queue.push(line);
        }
        idx = this.buffer.indexOf('\n');
      }
    });
    stream.on('end', () => {
      this.ended = true;
      while (this.waiters.length > 0) {
        this.waiters.shift().reject(new Error('Embedded C conformance bridge closed unexpectedly.'));
      }
    });
  }

  readLine() {
    if (this.queue.length > 0) {
      return Promise.resolve(this.queue.shift());
    }
    if (this.ended) {
      return Promise.reject(new Error('Embedded C conformance bridge EOF.'));
    }
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }
}

class EmbeddedCConformanceAdapter {
  constructor(binPath) {
    this.proc = spawn(binPath, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.reader = new LineReader(this.proc.stdout);
    this.stderr = '';
    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', (chunk) => {
      this.stderr += chunk;
    });
    this.exitPromise = new Promise((resolve) => {
      this.proc.on('close', (code) => resolve(code));
    });
  }

  send(line) {
    this.proc.stdin.write(line + '\n');
  }

  async getManifestJson() {
    this.send('MANIFEST');
    return JSON.parse(await this.reader.readLine());
  }

  async reset(ctx) {
    this.send(
      `RESET ${Math.round(ctx.breakerHardLimitW)} ${Math.round(ctx.availablePowerBudgetW)} ${Math.round(ctx.backgroundLoadW)} ${Math.round(ctx.simTimeSec)}`
    );
    const ack = await this.reader.readLine();
    if (ack !== 'OK') {
      throw new Error(`Bridge RESET failed: ${ack} (${this.stderr})`);
    }
  }

  async getSnapshot() {
    this.send('SNAPSHOT');
    return JSON.parse(await this.reader.readLine());
  }

  async getTotalPowerW() {
    const snap = await this.getSnapshot();
    return snap.totalPowerW;
  }

  async forceState(params) {
    const mode = params.modeId ?? 'idle';
    const phase = params.phase ?? '-';
    const prep = params.prepReady ? 1 : 0;
    this.send(`FORCE ${mode} ${phase} ${prep}`);
    const ack = await this.reader.readLine();
    if (ack !== 'OK') {
      throw new Error(`Bridge FORCE failed: ${ack}`);
    }
  }

  async markPrepReady(ready) {
    this.send(`MARK_PREP ${ready ? 1 : 0}`);
    const ack = await this.reader.readLine();
    if (ack !== 'OK') {
      throw new Error(`Bridge MARK_PREP failed: ${ack}`);
    }
  }

  async dispatchCommand(params) {
    this.send(
      `DISPATCH ${params.modeId} ${Math.round(params.simTimeSec)} ${params.bypassPrepCheck ? 1 : 0}`
    );
    const meta = JSON.parse(await this.reader.readLine());
    const packets = [];
    for (let i = 0; i < meta.packetCount; i++) {
      packets.push(JSON.parse(await this.reader.readLine()));
    }
    const snapshot = JSON.parse(await this.reader.readLine());
    return {
      status: meta.status,
      rejectionCode: meta.rejectionCode,
      lockCode: meta.lockCode,
      excessW: meta.excessW,
      packets,
      snapshot,
    };
  }

  async setPowerBudget(params) {
    this.send(
      `SET_BUDGET ${Math.round(params.availablePowerBudgetW)} ${params.source} ${Math.round(params.simTimeSec)}`
    );
    const meta = JSON.parse(await this.reader.readLine());
    const packets = [];
    for (let i = 0; i < meta.packetCount; i++) {
      packets.push(JSON.parse(await this.reader.readLine()));
    }
    const snapshot = JSON.parse(await this.reader.readLine());
    return {
      curtailed: meta.curtailed,
      skippedLocked: meta.skippedLocked,
      remainingOverBudgetW: meta.remainingOverBudgetW,
      packets,
      snapshot,
      totalPowerW: meta.totalPowerW,
    };
  }

  async dispose() {
    if (this.proc.exitCode === null) {
      this.send('QUIT');
      this.proc.stdin.end();
      await this.exitPromise;
    }
    if (this.stderr.trim().length > 0) {
      process.stderr.write(`[embedded-c bridge stderr] ${this.stderr}\n`);
    }
  }
}

async function main() {
  if (!fs.existsSync(BRIDGE_BIN)) {
    throw new Error(`Missing C conformance bridge binary: ${BRIDGE_BIN}. Run "make -C ports/embedded-c all" first.`);
  }

  const profiles = listReferenceProfiles();
  const reports = [];

  for (const profile of profiles) {
    const report = await runConformanceSuite(
      {
        label: `embedded-c11 (sample-countertop-oven-01) @ ${profile.profile_id}`,
        createAdapter: () => new EmbeddedCConformanceAdapter(BRIDGE_BIN),
      },
      { profile }
    );
    reports.push(report);
  }

  console.log(formatReportsText(reports));

  const failed = reports.filter((r) => !r.passed || r.counts.skip > 0);
  if (failed.length > 0) {
    process.stderr.write(
      `\nCross-language embedded C11 conformance FAILED (${failed.length} profile(s) failed or skipped checks).\n`
    );
    process.exit(1);
  }
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
