# @atrium-protocol/conformance

Automated **Atrium v0.1** conformance test suite library and CLI (`atrium-conformance`) for verifying third-party System 1 `SDK_MANIFEST` declarations and custom appliance node implementations.

> **Workspace Status:** Prepared inside the Atrium monorepo alongside `@atrium-protocol/protocol` and `@atrium-protocol/appliance-sdk` with zero extra external dependencies.

## Checks Executed (`C1`–`C7`)

| Check ID | Description |
| :--- | :--- |
| `C1_MANIFEST_SCHEMA` | Validates wire-format `SDK_MANIFEST` structure and semantic invariants (unique `mode_id`s, `standby_power_w <= max_rated_power_w`, `curtailment_priority` range, `curtailment_fallback_mode`, `post_transition_mode`, `physical_locks` references, non-negative phase specs). |
| `C2_INVALID_MODE_NACK` | Verifies unknown modes return `NACK: INVALID_MODE` with unchanged node state. |
| `C3_PHYSICAL_LOCK_ENFORCEMENT` | Verifies non-modifiable / locked states reject mode changes with `NACK: PHYSICAL_LOCK` and resist `BUDGET_DROP_CURTAILMENT`. Skipped when no locks are declared. |
| `C4_PREP_REQUIRED_ENFORCEMENT` | Verifies prep-required appliances reject active commands with `NACK: PREP_REQUIRED` when `prepReady` is `false`, exempt `idle`/`off`, and `ACK` after `prepReady` becomes `true`. Skipped when prep is not required. |
| `C5_FAST_GATE_ADMISSION_SAFETY` | Dynamically sizes a locked background load so switching to the highest-power mode exceeds `available_power_budget_w`; verifies `HOLD_FOR_BUDGET` (`FAST_GATE_REFLEX`) with zero budget exceedance. Skipped for 0W-only devices with no positive power delta. |
| `C6_BUDGET_DROP_CURTAILMENT` | Lowers `available_power_budget_w` during active modifiable operation; verifies deterministic curtailment to `curtailment_fallback_mode` (or lower) and `BUDGET_DROP_CURTAILMENT` emission. |
| `C7_PACKET_ENVELOPE_VALIDITY` | Validates every packet emitted during `C2`–`C6` against `validateM2MPacket()`. |

## CLI Usage

```bash
# Validate all 11 built-in appliances across all canonical regional profiles
npm run conformance

# Validate a custom third-party SDK_MANIFEST JSON file
node packages/conformance/dist/cli.js --manifest examples/conformance/sample-countertop-oven.manifest.json

# Validate against a specific profile with JSON output
node packages/conformance/dist/cli.js --builtin --profile eu-230v-16a --format json
```

## Library Usage (Async Adapter Friendly)

```ts
import { runConformanceSuite } from '@atrium-protocol/conformance';

// 1. Validate a wire-format SDK_MANIFEST JSON using the built-in ApplianceNode adapter
const report = await runConformanceSuite({ manifestJson });

// 2. Validate a custom implementation (sync or async, e.g., an external MCU/C bridge process)
// Pass `createAdapter` for a fresh instance per check, or `adapter` with `reset()` isolation.
const customReport = await runConformanceSuite({
  label: 'custom-mcu-node',
  createAdapter: async () => createMyAsyncAdapter(),
});
```

## License

Apache License, Version 2.0. See `LICENSE` and `NOTICE`.
