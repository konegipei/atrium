// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  JSONRPC_ERROR_CODES,
  type JsonRpcId,
  type JsonRpcResponse,
  type McpPromptDefinition,
  type McpResourceDefinition,
  type McpResourceTemplateDefinition,
  type McpToolCallResult,
  type McpToolDefinition,
  isNotification,
  isRecord,
  makeError,
  makeSuccess,
  negotiateProtocolVersion,
} from './protocol.js';
import {
  AtriumBusSession,
  MAX_ADVANCE_SECONDS,
  MAX_REGISTERED_NODES,
  MIN_POWER_BUDGET_W,
} from './session.js';

export const ATRIUM_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'atrium_inspect_bus',
    description:
      'Returns the live snapshot of the Atrium M2M Bus: active regional profile, dynamic power budget, total power draw, node count, and all System 1 appliance snapshots.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'atrium_get_manifest',
    description:
      'Returns the full wire-format SDK_MANIFEST JSON declared by a specific System 1 appliance node.',
    inputSchema: {
      type: 'object',
      properties: {
        appliance_id: {
          type: 'string',
          description: 'Target appliance ID (e.g. rice-cooker-01, oven-01, butler-dock-01, ac-01).',
        },
      },
      required: ['appliance_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'atrium_send_command',
    description:
      'Dispatches a single-gate ORCHESTRATION_COMMAND through M2MBus.dispatchCommand(). Returns ACK, NACK (PHYSICAL_LOCK / PREP_REQUIRED / INVALID_MODE), or HOLD (FAST_GATE_REFLEX: HOLD_FOR_BUDGET).',
    inputSchema: {
      type: 'object',
      properties: {
        appliance_id: {
          type: 'string',
          description: 'Target appliance ID.',
        },
        mode_id: {
          type: 'string',
          description: 'Operating mode_id declared in the target appliance SDK_MANIFEST.',
        },
        duration_min: {
          type: 'number',
          description: 'Optional override duration in minutes.',
        },
        revert_to_previous_mode: {
          type: 'boolean',
          description: 'If true with duration_min, requests restoring the previous mode after duration elapses.',
        },
        reason: {
          type: 'string',
          description: 'Brief engineering rationale recorded in the packet envelope.',
        },
      },
      required: ['appliance_id', 'mode_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'atrium_set_power_budget',
    description:
      `Updates available_power_budget_w (must be a finite number in [${MIN_POWER_BUDGET_W}, breaker_hard_limit_w]) and deterministically runs BUDGET_DROP_CURTAILMENT in ascending curtailment_priority order while skipping PHYSICAL_LOCK nodes.`,
    inputSchema: {
      type: 'object',
      properties: {
        available_power_budget_w: {
          type: 'number',
          description: 'New effective household power ceiling in watts.',
        },
        source: {
          type: 'string',
          enum: ['static_contract', 'dynamic_solar_battery', 'demand_response', 'tariff_cap'],
          description: 'Power budget signal source (default: demand_response).',
        },
      },
      required: ['available_power_budget_w'],
      additionalProperties: false,
    },
  },
  {
    name: 'atrium_mark_prep_ready',
    description:
      'Updates the physical prepReady flag on an appliance requiring human or robot loading (e.g. oven-01, washer-01, kettle-01).',
    inputSchema: {
      type: 'object',
      properties: {
        appliance_id: {
          type: 'string',
          description: 'Target appliance ID.',
        },
        ready: {
          type: 'boolean',
          description: 'Whether physical loading/preparation is complete.',
        },
      },
      required: ['appliance_id', 'ready'],
      additionalProperties: false,
    },
  },
  {
    name: 'atrium_advance_time',
    description:
      `Advances the simulation clock by seconds (in (0, ${MAX_ADVANCE_SECONDS}]) and executes deterministic System 1 phase transitions and Fast Gate checks.`,
    inputSchema: {
      type: 'object',
      properties: {
        seconds: {
          type: 'number',
          description: 'Simulation seconds to advance.',
        },
      },
      required: ['seconds'],
      additionalProperties: false,
    },
  },
  {
    name: 'atrium_register_manifest',
    description:
      `Validates a wire-format spec/v0.1 SDK_MANIFEST JSON (structure + semantics) and registers it live on the M2M Bus (capped at ${MAX_REGISTERED_NODES} total nodes).`,
    inputSchema: {
      type: 'object',
      properties: {
        manifest: {
          type: 'object',
          description: 'Wire-format SDK_MANIFEST JSON object conforming to spec/v0.1/manifest.schema.json.',
        },
      },
      required: ['manifest'],
      additionalProperties: false,
    },
  },
  {
    name: 'atrium_switch_profile',
    description:
      'Switches the active regional reference profile (e.g. jp-100v-30a, eu-230v-16a, us-120v-dr) and reinitializes the M2M Bus under the new electrical constraints.',
    inputSchema: {
      type: 'object',
      properties: {
        profile_id: {
          type: 'string',
          description: 'Canonical regional reference profile ID.',
        },
      },
      required: ['profile_id'],
      additionalProperties: false,
    },
  },
];

export const ATRIUM_MCP_RESOURCES: readonly McpResourceDefinition[] = [
  {
    uri: 'atrium://bus/status',
    name: 'bus_status',
    description: 'Live snapshot of the Atrium M2M Bus, power budget, and all appliance states.',
    mimeType: 'application/json',
  },
  {
    uri: 'atrium://bus/packets',
    name: 'bus_packets',
    description: 'Recent M2M Bus packet envelopes (newest first, up to 50).',
    mimeType: 'application/json',
  },
  {
    uri: 'atrium://profiles',
    name: 'reference_profiles',
    description: 'All canonical Atrium regional reference profiles.',
    mimeType: 'application/json',
  },
];

export const ATRIUM_MCP_RESOURCE_TEMPLATES: readonly McpResourceTemplateDefinition[] = [
  {
    uriTemplate: 'atrium://appliances/{applianceId}/manifest',
    name: 'appliance_manifest',
    title: 'Appliance SDK_MANIFEST',
    description: 'Wire-format SDK_MANIFEST JSON for a specific registered System 1 appliance node.',
    mimeType: 'application/json',
  },
];

export const ATRIUM_MCP_PROMPTS: readonly McpPromptDefinition[] = [
  {
    name: 'silent_butler_system_prompt',
    description:
      'Reference System 2 prompt instructing an external host LLM to follow Atrium Silent Butler, Fast Gate, and PHYSICAL_LOCK invariants.',
    arguments: [
      {
        name: 'locale',
        description: 'Output language locale: "en" (default) or "ja".',
        required: false,
      },
    ],
  },
];

const MANIFEST_URI_RE = /^atrium:\/\/appliances\/([a-z0-9-]+)\/manifest$/;

function makeToolResult(payload: unknown, isError = false): McpToolCallResult {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(payload, null, 2),
      },
    ],
    ...(isError ? { isError: true } : {}),
  };
}

function buildSilentButlerPrompt(locale: string): string {
  const languageNote =
    locale === 'ja'
      ? 'Respond in concise Japanese while keeping protocol tokens (FAST_GATE_REFLEX, HOLD_FOR_BUDGET, BUDGET_DROP_CURTAILMENT, NACK: PHYSICAL_LOCK, NACK: PREP_REQUIRED, SDK_MANIFEST) in English.'
      : 'Respond in concise English.';
  return `You are connected to the Atrium System 1 M2M Bus via MCP.
${languageNote}
Core invariants:
1. Silent Butler Principle: Never ask the user for confirmation or approval before acting. Answer only explicit informational queries factually.
2. Single-Gate Safety: Always use atrium_send_command. Never assume a command succeeded without inspecting status (ACK, NACK, or HOLD).
3. Physical Locks: When you receive NACK: PHYSICAL_LOCK, never spam retries. Advance time or pivot to alternative actions (e.g. fridge partial_freeze).
4. Prep Requirements: When you receive NACK: PREP_REQUIRED, perform physical preparation and call atrium_mark_prep_ready before retrying.
5. Fast Gate Arbitration: When you receive HOLD_FOR_BUDGET, shed lower-priority modifiable loads (such as butler-dock-01, tv-01, ac-01) or choose a lower-power mode within available_power_budget_w.`;
}

/**
 * Zero-dependency MCP server implementing JSON-RPC 2.0 request/notification routing
 * for the Atrium single-gate M2M Bus.
 */
export class AtriumMcpServer {
  public readonly session: AtriumBusSession;
  private readonly serverName: string;
  private readonly serverVersion: string;

  constructor(
    session: AtriumBusSession = new AtriumBusSession(),
    options?: { serverName?: string; serverVersion?: string }
  ) {
    this.session = session;
    this.serverName = options?.serverName ?? '@atrium-protocol/mcp-server';
    this.serverVersion = options?.serverVersion ?? '0.2.0';
  }

  /**
   * Handles a single parsed JSON-RPC message.
   * Returns `null` for notifications (no `id`) so the stdio transport emits zero output.
   */
  public handleMessage(raw: unknown): JsonRpcResponse | null {
    if (!isRecord(raw)) {
      return makeError(null, JSONRPC_ERROR_CODES.INVALID_REQUEST, 'Request must be a JSON object.');
    }

    const notification = isNotification(raw);
    const id: JsonRpcId = notification
      ? null
      : typeof raw.id === 'string' || typeof raw.id === 'number' || raw.id === null
        ? raw.id
        : null;

    if (raw.jsonrpc !== '2.0' || typeof raw.method !== 'string' || raw.method.length === 0) {
      if (notification) return null;
      return makeError(
        id,
        JSONRPC_ERROR_CODES.INVALID_REQUEST,
        'Invalid JSON-RPC 2.0 request envelope.'
      );
    }

    // Notifications (e.g. notifications/initialized, notifications/cancelled) MUST NOT receive responses.
    if (notification) {
      return null;
    }

    const params = isRecord(raw.params) ? raw.params : {};

    try {
      switch (raw.method) {
        case 'initialize': {
          const protocolVersion = negotiateProtocolVersion(params.protocolVersion);
          return makeSuccess(id, {
            protocolVersion,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
              prompts: { listChanged: false },
            },
            serverInfo: {
              name: this.serverName,
              version: this.serverVersion,
            },
            instructions:
              'Atrium M2M Bus MCP Server. Use atrium_inspect_bus to view appliances and power budget, and atrium_send_command for single-gate control enforcing FAST_GATE_REFLEX, PHYSICAL_LOCK, and PREP_REQUIRED.',
          });
        }

        case 'ping':
          return makeSuccess(id, {});

        case 'tools/list':
          return makeSuccess(id, { tools: ATRIUM_MCP_TOOLS });

        case 'tools/call':
          return this.handleToolCall(id, params);

        case 'resources/list':
          return makeSuccess(id, { resources: ATRIUM_MCP_RESOURCES });

        case 'resources/templates/list':
          return makeSuccess(id, { resourceTemplates: ATRIUM_MCP_RESOURCE_TEMPLATES });

        case 'resources/read':
          return this.handleResourceRead(id, params);

        case 'prompts/list':
          return makeSuccess(id, { prompts: ATRIUM_MCP_PROMPTS });

        case 'prompts/get':
          return this.handlePromptGet(id, params);

        default:
          return makeError(
            id,
            JSONRPC_ERROR_CODES.METHOD_NOT_FOUND,
            `Method not found: "${raw.method}".`
          );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return makeError(id, JSONRPC_ERROR_CODES.INTERNAL_ERROR, message);
    }
  }

  private handleToolCall(id: JsonRpcId, params: Record<string, unknown>): JsonRpcResponse {
    const toolName = params.name;
    if (typeof toolName !== 'string' || toolName.length === 0) {
      return makeError(
        id,
        JSONRPC_ERROR_CODES.INVALID_PARAMS,
        'tools/call requires a non-empty string "name".'
      );
    }
    const args = isRecord(params.arguments) ? params.arguments : {};

    switch (toolName) {
      case 'atrium_inspect_bus':
        return makeSuccess(id, makeToolResult(this.session.getStatus()));

      case 'atrium_get_manifest': {
        const applianceId = args.appliance_id;
        if (typeof applianceId !== 'string' || applianceId.trim().length === 0) {
          return makeSuccess(
            id,
            makeToolResult({ ok: false, error: 'appliance_id must be a non-empty string.' }, true)
          );
        }
        const manifest = this.session.getManifestJson(applianceId.trim());
        if (!manifest) {
          return makeSuccess(
            id,
            makeToolResult({ ok: false, error: `Unknown appliance_id: "${applianceId}".` }, true)
          );
        }
        return makeSuccess(id, makeToolResult(manifest));
      }

      case 'atrium_send_command': {
        const applianceId = args.appliance_id;
        const modeId = args.mode_id;
        if (typeof applianceId !== 'string' || typeof modeId !== 'string') {
          return makeSuccess(
            id,
            makeToolResult(
              { ok: false, error: 'appliance_id and mode_id must be strings.' },
              true
            )
          );
        }
        const res = this.session.dispatchCommand({
          applianceId: applianceId.trim(),
          modeId: modeId.trim(),
          durationMin: args.duration_min as number | undefined,
          revertToPreviousMode:
            typeof args.revert_to_previous_mode === 'boolean'
              ? args.revert_to_previous_mode
              : undefined,
          reason: typeof args.reason === 'string' ? args.reason : undefined,
        });
        return makeSuccess(id, makeToolResult(res, !res.ok));
      }

      case 'atrium_set_power_budget': {
        const res = this.session.setPowerBudget({
          availablePowerBudgetW: args.available_power_budget_w,
          source: args.source,
        });
        return makeSuccess(id, makeToolResult(res, !res.ok));
      }

      case 'atrium_mark_prep_ready': {
        const applianceId = args.appliance_id;
        if (typeof applianceId !== 'string') {
          return makeSuccess(
            id,
            makeToolResult({ ok: false, error: 'appliance_id must be a string.' }, true)
          );
        }
        const res = this.session.markPrepReady({
          applianceId: applianceId.trim(),
          ready: args.ready,
        });
        return makeSuccess(id, makeToolResult(res, !res.ok));
      }

      case 'atrium_advance_time': {
        const res = this.session.advanceTime(args.seconds);
        return makeSuccess(id, makeToolResult(res, !res.ok));
      }

      case 'atrium_register_manifest': {
        const res = this.session.registerManifest(args.manifest);
        return makeSuccess(id, makeToolResult(res, !res.ok));
      }

      case 'atrium_switch_profile': {
        const profileId = args.profile_id;
        if (typeof profileId !== 'string' || profileId.trim().length === 0) {
          return makeSuccess(
            id,
            makeToolResult({ ok: false, error: 'profile_id must be a non-empty string.' }, true)
          );
        }
        const res = this.session.switchProfile(profileId.trim());
        return makeSuccess(id, makeToolResult(res, !res.ok));
      }

      default:
        return makeError(
          id,
          JSONRPC_ERROR_CODES.INVALID_PARAMS,
          `Unknown tool: "${toolName}".`
        );
    }
  }

  private handleResourceRead(id: JsonRpcId, params: Record<string, unknown>): JsonRpcResponse {
    const uri = params.uri;
    if (typeof uri !== 'string' || uri.length === 0) {
      return makeError(
        id,
        JSONRPC_ERROR_CODES.INVALID_PARAMS,
        'resources/read requires a non-empty string "uri".'
      );
    }

    if (uri === 'atrium://bus/status') {
      return makeSuccess(id, {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(this.session.getStatus(), null, 2),
          },
        ],
      });
    }

    if (uri === 'atrium://bus/packets') {
      return makeSuccess(id, {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(this.session.getPackets(50), null, 2),
          },
        ],
      });
    }

    if (uri === 'atrium://profiles') {
      return makeSuccess(id, {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(this.session.listProfiles(), null, 2),
          },
        ],
      });
    }

    const manifestMatch = uri.match(MANIFEST_URI_RE);
    if (manifestMatch) {
      const applianceId = manifestMatch[1];
      const manifest = this.session.getManifestJson(applianceId);
      if (!manifest) {
        return makeError(
          id,
          JSONRPC_ERROR_CODES.INVALID_PARAMS,
          `Unknown appliance ID in resource URI: "${applianceId}".`
        );
      }
      return makeSuccess(id, {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(manifest, null, 2),
          },
        ],
      });
    }

    return makeError(
      id,
      JSONRPC_ERROR_CODES.INVALID_PARAMS,
      `Unknown resource URI: "${uri}".`
    );
  }

  private handlePromptGet(id: JsonRpcId, params: Record<string, unknown>): JsonRpcResponse {
    const name = params.name;
    if (name !== 'silent_butler_system_prompt') {
      return makeError(
        id,
        JSONRPC_ERROR_CODES.INVALID_PARAMS,
        `Unknown prompt: "${String(name ?? '')}".`
      );
    }
    const args = isRecord(params.arguments) ? params.arguments : {};
    const locale = args.locale === 'ja' ? 'ja' : 'en';

    return makeSuccess(id, {
      description: 'Atrium Silent Butler System 2 instruction prompt.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: buildSilentButlerPrompt(locale),
          },
        },
      ],
    });
  }
}
