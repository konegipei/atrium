# Atrium MCP Server (`@atrium-protocol/mcp-server`)

**English** | [日本語](./mcp-server.ja.md)

`@atrium-protocol/mcp-server` exposes the deterministic Atrium System 1 M2M Bus over the standard **Model Context Protocol (MCP)** stdio transport so external AI agents and IDE clients can inspect appliances, dispatch single-gate commands, trigger dynamic power budget changes, and register custom `SDK_MANIFEST` nodes.

---

## Protocol & Transport Guarantees

- **Zero external dependencies**: built directly on Node.js 20+, `@atrium-protocol/protocol`, and `@atrium-protocol/appliance-sdk`.
- **Strict MCP over stdio**: newline-delimited UTF-8 JSON-RPC 2.0 (1 message per line, no `Content-Length` headers). `stdout` contains strictly valid JSON-RPC 2.0 responses; optional diagnostic logs (`--verbose`) go exclusively to `stderr`.
- **Version negotiation**: negotiates `2025-11-25`, `2025-06-18`, `2025-03-26`, and `2024-11-05` during `initialize` (defaults to `2025-11-25` for unknown versions).
- **Notifications & health**: returns no output for notifications without `id` (such as `notifications/initialized`) and responds `{}` to `ping`.
- **Single-gate enforcement**: every mode transition passes through `M2MBus.dispatchCommand()` with strict input validation (`available_power_budget_w` finite in `[500, breaker_hard_limit_w]`, `seconds` finite in `(0, 86400]`, schema + semantic manifest checks, and a 32-node registration cap).

---

## Exposed MCP Primitives

### Tools (8)

| Tool Name | Purpose |
| :--- | :--- |
| `atrium_inspect_bus` | Returns active profile, power budget, total wattage, node count, and all appliance snapshots. |
| `atrium_get_manifest` | Returns wire-format `SDK_MANIFEST` JSON for a specific `appliance_id`. |
| `atrium_send_command` | Dispatches a single-gate command via `M2MBus.dispatchCommand()`; returns raw `ACK`, `NACK` (`PHYSICAL_LOCK`, `PREP_REQUIRED`, `INVALID_MODE`), or `HOLD` (`HOLD_FOR_BUDGET`). |
| `atrium_set_power_budget` | Updates `available_power_budget_w` and runs deterministic `BUDGET_DROP_CURTAILMENT` while skipping locked loads. |
| `atrium_mark_prep_ready` | Updates physical prep readiness (`prepReady`) and emits `ROBOT_PREP_COMPLETED` / `PREP_RESET`. |
| `atrium_advance_time` | Advances simulation time in seconds and executes `M2MBus.tickAll()` phase transitions and Fast Gate checks. |
| `atrium_register_manifest` | Validates and dynamically registers a custom `SDK_MANIFEST` node (up to 32 total nodes). |
| `atrium_switch_profile` | Reinitializes the bus under another canonical regional profile (`jp-100v-30a`, `eu-230v-16a`, `us-120v-dr`). |

### Static Resources (`resources/list`)

- `atrium://bus/status` (`application/json`)
- `atrium://bus/packets` (`application/json`)
- `atrium://profiles` (`application/json`)

### Resource Templates (`resources/templates/list`)

- `atrium://appliances/{applianceId}/manifest` (`application/json`)

### Prompts (`prompts/list`, `prompts/get`)

- `silent_butler_system_prompt` (optional argument: `locale` = `"en"` | `"ja"`)

---

## Running & Connecting from an MCP Client

Build the workspace first:

```bash
npm run build
```

Launch directly on stdio:

```bash
node packages/mcp-server/dist/cli.js --profile jp-100v-30a
```

Optional CLI flags:
- `--profile <id>`: initial regional profile (`jp-100v-30a`, `eu-230v-16a`, `us-120v-dr`)
- `--budget-w <watts>`: optional initial `available_power_budget_w` override
- `--manifest <path.json>`: pre-register custom `SDK_MANIFEST` JSON file(s) at startup (repeatable)
- `--verbose`: write diagnostic messages to `stderr` only

Example MCP client configuration snippet:

```json
{
  "mcpServers": {
    "atrium": {
      "command": "node",
      "args": [
        "/absolute/path/to/atrium/packages/mcp-server/dist/cli.js",
        "--profile",
        "jp-100v-30a"
      ]
    }
  }
}
```
