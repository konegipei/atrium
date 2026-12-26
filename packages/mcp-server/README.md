# @atrium-protocol/mcp-server

Zero-external-dependency standard **Model Context Protocol (MCP)** stdio server exposing the single-gate **Atrium** System 1 M2M Bus (`atrium/v0.1`).

## Features

- **Strict MCP over stdio**: newline-delimited UTF-8 JSON-RPC 2.0 (no `Content-Length` headers, zero non-JSON output on `stdout`, logs on `stderr` only).
- **Protocol Negotiation**: supports `2025-11-25`, `2025-06-18`, `2025-03-26`, and `2024-11-05`. Properly ignores notifications (`notifications/initialized`, etc.) and responds to `ping`.
- **Single-Gate Safety**: all mode commands pass strictly through `M2MBus.dispatchCommand()` enforcing `FAST_GATE_REFLEX`, `BUDGET_DROP_CURTAILMENT`, `NACK: PHYSICAL_LOCK`, `NACK: PREP_REQUIRED`, and `NACK: INVALID_MODE`.

## Exposed MCP Surface

### Tools (8)
- `atrium_inspect_bus`
- `atrium_get_manifest`
- `atrium_send_command`
- `atrium_set_power_budget`
- `atrium_mark_prep_ready`
- `atrium_advance_time`
- `atrium_register_manifest`
- `atrium_switch_profile`

### Resources (static)
- `atrium://bus/status`
- `atrium://bus/packets`
- `atrium://profiles`

### Resource Templates
- `atrium://appliances/{applianceId}/manifest`

### Prompts
- `silent_butler_system_prompt` (optional argument: `locale` = `en` | `ja`)

## CLI Usage

```bash
node packages/mcp-server/dist/cli.js --profile jp-100v-30a
```

## Example MCP Client Configuration

```json
{
  "mcpServers": {
    "atrium": {
      "command": "node",
      "args": [
        "/path/to/atrium/packages/mcp-server/dist/cli.js",
        "--profile",
        "jp-100v-30a"
      ]
    }
  }
}
```

## License

Apache License, Version 2.0. See `LICENSE` and `NOTICE`.
