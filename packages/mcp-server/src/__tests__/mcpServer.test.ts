// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AtriumBusSession,
  AtriumMcpServer,
  DEFAULT_PROTOCOL_VERSION,
  JSONRPC_ERROR_CODES,
  MAX_REGISTERED_NODES,
  type JsonRpcResponse,
  type JsonRpcSuccessResponse,
} from '../index.js';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../../../..');
const CLI_PATH = path.resolve(THIS_DIR, '../../dist/cli.js');

function readJson(relPath: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8')) as Record<
    string,
    unknown
  >;
}

function parseToolJson(resp: JsonRpcResponse | null): {
  isError: boolean;
  data: Record<string, unknown>;
} {
  expect(resp).not.toBeNull();
  const ok = resp as JsonRpcSuccessResponse;
  const result = ok.result as { content: Array<{ type: string; text: string }>; isError?: boolean };
  return {
    isError: Boolean(result.isError),
    data: JSON.parse(result.content[0].text) as Record<string, unknown>,
  };
}

describe('@atrium-protocol/mcp-server', () => {
  it('handles initialize version negotiation, ignores notifications, and responds to ping', () => {
    const server = new AtriumMcpServer();

    for (const ver of ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']) {
      const res = server.handleMessage({
        jsonrpc: '2.0',
        id: ver,
        method: 'initialize',
        params: { protocolVersion: ver },
      }) as JsonRpcSuccessResponse;
      expect((res.result as { protocolVersion: string }).protocolVersion).toBe(ver);
    }

    const fallback = server.handleMessage({
      jsonrpc: '2.0',
      id: 'future',
      method: 'initialize',
      params: { protocolVersion: '2099-01-01' },
    }) as JsonRpcSuccessResponse;
    expect((fallback.result as { protocolVersion: string }).protocolVersion).toBe(
      DEFAULT_PROTOCOL_VERSION
    );

    // Notifications MUST return null (no stdout emission)
    expect(
      server.handleMessage({
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      })
    ).toBeNull();

    // Ping responds with empty object
    const ping = server.handleMessage({
      jsonrpc: '2.0',
      id: 42,
      method: 'ping',
    }) as JsonRpcSuccessResponse;
    expect(ping.id).toBe(42);
    expect(ping.result).toEqual({});

    // Unknown method returns -32601
    const unknown = server.handleMessage({
      jsonrpc: '2.0',
      id: 99,
      method: 'unknown/method',
    }) as { error: { code: number } };
    expect(unknown.error.code).toBe(JSONRPC_ERROR_CODES.METHOD_NOT_FOUND);
  });

  it('separates static resources from parameterized resource templates and supports prompts', () => {
    const server = new AtriumMcpServer();

    const listRes = server.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'resources/list',
    }) as JsonRpcSuccessResponse;
    const resources = (listRes.result as { resources: Array<{ uri: string }> }).resources;
    expect(resources.map((r) => r.uri)).toEqual([
      'atrium://bus/status',
      'atrium://bus/packets',
      'atrium://profiles',
    ]);
    expect(resources.some((r) => r.uri.includes('{'))).toBe(false);

    const tplRes = server.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'resources/templates/list',
    }) as JsonRpcSuccessResponse;
    const templates = (
      tplRes.result as { resourceTemplates: Array<{ uriTemplate: string }> }
    ).resourceTemplates;
    expect(templates.map((t) => t.uriTemplate)).toContain(
      'atrium://appliances/{applianceId}/manifest'
    );

    const readStatus = server.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'resources/read',
      params: { uri: 'atrium://bus/status' },
    }) as JsonRpcSuccessResponse;
    const statusJson = JSON.parse(
      (readStatus.result as { contents: Array<{ text: string }> }).contents[0].text
    ) as { nodeCount: number };
    expect(statusJson.nodeCount).toBe(11);

    const readManifest = server.handleMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/read',
      params: { uri: 'atrium://appliances/rice-cooker-01/manifest' },
    }) as JsonRpcSuccessResponse;
    const manifestJson = JSON.parse(
      (readManifest.result as { contents: Array<{ text: string }> }).contents[0].text
    ) as { device_uri: string };
    expect(manifestJson.device_uri).toBe('sdk://appliance/rice-cooker-01');

    const promptRes = server.handleMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'prompts/get',
      params: { name: 'silent_butler_system_prompt', arguments: { locale: 'ja' } },
    }) as JsonRpcSuccessResponse;
    const promptText = (
      promptRes.result as { messages: Array<{ content: { text: string } }> }
    ).messages[0].content.text;
    expect(promptText).toContain('Silent Butler');
    expect(promptText).toContain('Japanese');
  });

  it('enforces single-gate safety, input validation, manifest registration, and node cap', () => {
    const server = new AtriumMcpServer(new AtriumBusSession());

    // 1. PREP_REQUIRED -> mark_prep_ready -> ACK
    const nackPrep = parseToolJson(
      server.handleMessage({
        jsonrpc: '2.0',
        id: 'p1',
        method: 'tools/call',
        params: {
          name: 'atrium_send_command',
          arguments: { appliance_id: 'oven-01', mode_id: 'mw_500w' },
        },
      })
    );
    expect(nackPrep.isError).toBe(false);
    expect(nackPrep.data.status).toBe('NACK');
    expect(nackPrep.data.rejection_code).toBe('PREP_REQUIRED');

    const marked = parseToolJson(
      server.handleMessage({
        jsonrpc: '2.0',
        id: 'p2',
        method: 'tools/call',
        params: {
          name: 'atrium_mark_prep_ready',
          arguments: { appliance_id: 'oven-01', ready: true },
        },
      })
    );
    expect(marked.isError).toBe(false);

    const ackOven = parseToolJson(
      server.handleMessage({
        jsonrpc: '2.0',
        id: 'p3',
        method: 'tools/call',
        params: {
          name: 'atrium_send_command',
          arguments: { appliance_id: 'oven-01', mode_id: 'mw_500w' },
        },
      })
    );
    expect(ackOven.data.status).toBe('ACK');

    // 2. Invalid power budget and invalid advance_time rejected cleanly
    expect(
      parseToolJson(
        server.handleMessage({
          jsonrpc: '2.0',
          id: 'v1',
          method: 'tools/call',
          params: {
            name: 'atrium_set_power_budget',
            arguments: { available_power_budget_w: 100 },
          },
        })
      ).isError
    ).toBe(true);

    expect(
      parseToolJson(
        server.handleMessage({
          jsonrpc: '2.0',
          id: 'v2',
          method: 'tools/call',
          params: {
            name: 'atrium_set_power_budget',
            arguments: { available_power_budget_w: 99999 },
          },
        })
      ).isError
    ).toBe(true);

    expect(
      parseToolJson(
        server.handleMessage({
          jsonrpc: '2.0',
          id: 'v3',
          method: 'tools/call',
          params: {
            name: 'atrium_set_power_budget',
            arguments: { available_power_budget_w: 2000, source: 'bogus_source' },
          },
        })
      ).isError
    ).toBe(true);

    expect(
      parseToolJson(
        server.handleMessage({
          jsonrpc: '2.0',
          id: 'v4',
          method: 'tools/call',
          params: { name: 'atrium_advance_time', arguments: { seconds: -10 } },
        })
      ).isError
    ).toBe(true);

    expect(
      parseToolJson(
        server.handleMessage({
          jsonrpc: '2.0',
          id: 'v5',
          method: 'tools/call',
          params: { name: 'atrium_advance_time', arguments: { seconds: 999999 } },
        })
      ).isError
    ).toBe(true);

    // 3. Register valid custom manifest & reject invalid manifest
    const badManifest = parseToolJson(
      server.handleMessage({
        jsonrpc: '2.0',
        id: 'm0',
        method: 'tools/call',
        params: { name: 'atrium_register_manifest', arguments: { manifest: { bad: true } } },
      })
    );
    expect(badManifest.isError).toBe(true);

    const sampleManifest = readJson('examples/conformance/sample-countertop-oven.manifest.json');
    const regOk = parseToolJson(
      server.handleMessage({
        jsonrpc: '2.0',
        id: 'm1',
        method: 'tools/call',
        params: { name: 'atrium_register_manifest', arguments: { manifest: sampleManifest } },
      })
    );
    expect(regOk.isError).toBe(false);
    expect(regOk.data.appliance_id).toBe('sample-countertop-oven-01');

    // Enforce max node cap (32)
    for (let i = 1; i <= MAX_REGISTERED_NODES; i++) {
      const clone = structuredClone(sampleManifest) as Record<string, unknown>;
      clone.device_uri = `sdk://appliance/custom-cap-${i}`;
      const res = server.session.registerManifest(clone);
      if (i <= MAX_REGISTERED_NODES - 12) {
        expect(res.ok).toBe(true);
      } else {
        expect(res.ok).toBe(false);
      }
    }

    // 4. Profile switch updates breaker constraints
    const switched = parseToolJson(
      server.handleMessage({
        jsonrpc: '2.0',
        id: 'sw1',
        method: 'tools/call',
        params: { name: 'atrium_switch_profile', arguments: { profile_id: 'us-120v-dr' } },
      })
    );
    expect(switched.isError).toBe(false);
    const status = switched.data.status as { powerBudget: { breakerHardLimitW: number; availablePowerBudgetW: number } };
    expect(status.powerBudget.breakerHardLimitW).toBe(4800);
    expect(status.powerBudget.availablePowerBudgetW).toBe(3600);
  });

  it('completes real subprocess stdio JSON-RPC round-trip verifying PHYSICAL_LOCK, HOLD_FOR_BUDGET, and BUDGET_DROP_CURTAILMENT', async () => {
    expect(fs.existsSync(CLI_PATH)).toBe(true);

    const child = spawn(process.execPath, [CLI_PATH, '--profile', 'jp-100v-30a'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdoutRaw = '';
    let stderrRaw = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdoutRaw += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderrRaw += chunk;
    });

    const requests: unknown[] = [
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-11-25' },
      },
      // Notification: MUST produce ZERO response line
      {
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      },
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'ping',
      },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/list',
      },
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'resources/templates/list',
      },
      // Move rice-cooker-01 to rapid (3 min soak -> boiling lock!)
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'atrium_send_command',
          arguments: { appliance_id: 'rice-cooker-01', mode_id: 'rapid' },
        },
      },
      {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'atrium_advance_time', arguments: { seconds: 190 } },
      },
      // Attempt to cancel while boiling -> NACK: PHYSICAL_LOCK
      {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'atrium_send_command',
          arguments: { appliance_id: 'rice-cooker-01', mode_id: 'idle' },
        },
      },
      // Trim AC to eco so butler-dock-01 fast_charge (1200W) ACKs cleanly (~2850W <= 3000W),
      // then prep oven and try mw_1000w (1400W) -> HOLD_FOR_BUDGET (4250W > 3000W)
      {
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: {
          name: 'atrium_send_command',
          arguments: { appliance_id: 'ac-01', mode_id: 'dehumidify_eco' },
        },
      },
      {
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: {
          name: 'atrium_send_command',
          arguments: { appliance_id: 'butler-dock-01', mode_id: 'fast_charge' },
        },
      },
      {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: {
          name: 'atrium_mark_prep_ready',
          arguments: { appliance_id: 'oven-01', ready: true },
        },
      },
      {
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: {
          name: 'atrium_send_command',
          arguments: { appliance_id: 'oven-01', mode_id: 'mw_1000w' },
        },
      },
      // Drop power budget to 1800W -> BUDGET_DROP_CURTAILMENT while rice-cooker-01 stays locked
      {
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: {
          name: 'atrium_set_power_budget',
          arguments: { available_power_budget_w: 1800, source: 'demand_response' },
        },
      },
    ];

    for (const msg of requests) {
      child.stdin.write(JSON.stringify(msg) + '\n');
    }
    child.stdin.end();

    const exitCode = await new Promise<number | null>((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });

    expect(exitCode).toBe(0);
    expect(stderrRaw).toBe('');

    const lines = stdoutRaw.split('\n').filter((l) => l.length > 0);
    // 12 responses expected (13 messages minus 1 notification)
    expect(lines).toHaveLength(12);
    expect(stdoutRaw).not.toContain('Content-Length');

    const responses = new Map<number, JsonRpcSuccessResponse>();
    for (const line of lines) {
      const parsed = JSON.parse(line) as JsonRpcSuccessResponse;
      expect(parsed.jsonrpc).toBe('2.0');
      responses.set(parsed.id as number, parsed);
    }

    const init = responses.get(1)!.result as { protocolVersion: string };
    expect(init.protocolVersion).toBe('2025-11-25');

    const tools = (responses.get(3)!.result as { tools: Array<{ name: string }> }).tools;
    expect(tools).toHaveLength(8);

    const templates = (
      responses.get(4)!.result as { resourceTemplates: Array<{ uriTemplate: string }> }
    ).resourceTemplates;
    expect(templates[0].uriTemplate).toBe('atrium://appliances/{applianceId}/manifest');

    const lockResp = parseToolJson(responses.get(7)!);
    expect(lockResp.data.status).toBe('NACK');
    expect(lockResp.data.rejection_code).toBe('PHYSICAL_LOCK');

    const dockAck = parseToolJson(responses.get(9)!);
    expect(dockAck.data.status).toBe('ACK');

    const fastGateResp = parseToolJson(responses.get(11)!);
    expect(fastGateResp.data.status).toBe('HOLD');
    expect(fastGateResp.data.rejection_code).toBe('HOLD_FOR_BUDGET');

    const curtailResp = parseToolJson(responses.get(12)!);
    expect(curtailResp.isError).toBe(false);
    expect((curtailResp.data.total_power_w as number) <= 1800).toBe(true);
    const curtailment = curtailResp.data.curtailment as {
      curtailed: Array<{ applianceId: string }>;
      skippedLocked: string[];
    };
    expect(curtailment.skippedLocked).toContain('rice-cooker-01');
    expect(curtailment.curtailed.some((c) => c.applianceId === 'butler-dock-01')).toBe(true);
  });
});
