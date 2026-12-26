# Atrium Conformance Test Suite (`@atrium-protocol/conformance`)

**English** | [日本語](./conformance.ja.md)

The Atrium Conformance Test Suite verifies whether a System 1 appliance capability manifest (`SDK_MANIFEST`) or custom node implementation upholds the deterministic safety, physical-lock, and power-arbitration invariants defined in [`spec/v0.1/protocol.md`](../spec/v0.1/protocol.md).

---

## Conformance Matrix (`C1`–`C7`)

| Check ID | Verification Scope | Skip Conditions |
| :--- | :--- | :--- |
| `C1_MANIFEST_SCHEMA` | Validates `SDK_MANIFEST` wire structure (`validateAndNormalizeManifest`) and semantic consistency: non-empty `sdk_version`, unique `mode_id`s, `standby_power_w <= max_rated_power_w`, integer `curtailment_priority` in `[1, 100]`, valid `curtailment_fallback_mode`, valid `post_transition_mode` / `physical_locks.when_mode_is` references, and non-negative phase specs. | Never skipped. |
| `C2_INVALID_MODE_NACK` | Dispatches an unknown mode and asserts `NACK: INVALID_MODE` with unchanged mode, phase, and power draw. | Skipped only if `C1` structural parsing failed. |
| `C3_PHYSICAL_LOCK_ENFORCEMENT` | Enters a declared locked phase (`modifiable: false` or matching `physical_locks` rule), asserts mode changes return `NACK: PHYSICAL_LOCK`, and verifies the locked node is skipped during `BUDGET_DROP_CURTAILMENT`. | Skipped if the manifest declares no non-modifiable phases or `physical_locks` rules. |
| `C4_PREP_REQUIRED_ENFORCEMENT` | Verifies active modes return `NACK: PREP_REQUIRED` when `prepReady` is `false`, `idle`/`off` remain exempt, and active commands return `ACK` after `prepReady` becomes `true`. | Skipped if `requires_human_or_robot_prep` is `false`. |
| `C5_FAST_GATE_ADMISSION_SAFETY` | Dynamically sizes a locked background load relative to the node's highest-power mode so startup projects above `available_power_budget_w`; asserts `HOLD_FOR_BUDGET` (`FAST_GATE_REFLEX`) with zero budget exceedance. | Skipped for 0W-only devices (no positive power delta across modes). |
| `C6_BUDGET_DROP_CURTAILMENT` | Lowers `available_power_budget_w` during active modifiable operation; asserts deterministic curtailment to `curtailment_fallback_mode` (or lower) and `BUDGET_DROP_CURTAILMENT` emission. | Skipped if no modifiable mode draws more than `curtailment_fallback_mode` within budget. |
| `C7_PACKET_ENVELOPE_VALIDITY` | Validates every packet emitted during `C2`–`C6` via `validateM2MPacket()`. | Skipped if no runtime packets were emitted. |

---

## Quick Start (CLI)

### 1. Validate all 11 built-in appliances across all 3 regional profiles

```bash
npm run conformance
```

This runs 33 targets (`11 built-in appliances × [jp-100v-30a, eu-230v-16a, us-120v-dr]`) and exits with code `0` only if every check passes.

### 2. Validate a custom third-party `SDK_MANIFEST` JSON file

A vendor-neutral reference sample is included at [`examples/conformance/sample-countertop-oven.manifest.json`](../examples/conformance/sample-countertop-oven.manifest.json):

```bash
node packages/conformance/dist/cli.js \
  --manifest examples/conformance/sample-countertop-oven.manifest.json \
  --all-profiles
```

For machine-readable CI output, add `--format json`.

---

## Programmatic Usage & Cross-Language Testing

`@atrium-protocol/conformance` exposes an async-first black-box adapter interface (`ConformanceNodeAdapter`) where every method may return a value or a `Promise`. Passing `createAdapter` creates and disposes an isolated instance for each check (`C2`–`C6`) so state cannot leak across checks.

```ts
import { runConformanceSuite } from '@atrium-protocol/conformance';

// Mode A: Validate a wire-format SDK_MANIFEST JSON using the built-in ApplianceNode harness
const manifestReport = await runConformanceSuite({ manifestJson });

// Mode B: Validate a custom or out-of-process System 1 implementation
const customReport = await runConformanceSuite({
  label: 'my-custom-mcu-node',
  createAdapter: async () => createMyAsyncAdapter(),
});
```

For a complete cross-language example driving the ISO C11 embedded reference port (`ports/embedded-c/build/conformance_bridge`), see [`scripts/test-embedded-conformance.mjs`](../scripts/test-embedded-conformance.mjs) and run:

```bash
npm run test:embedded
```
