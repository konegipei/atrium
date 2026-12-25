# @atrium-protocol/appliance-sdk

Deterministic, LLM-free System 1 Appliance MCU state machine (`ApplianceNode`), Single-Gate Fast Gate M2M Bus (`M2MBus`), regional profile helpers, and profile-aware built-in appliance manifests for **Atrium** (`atrium/v0.1`).

> **Publication Status (v0.2 Workspace Package):** This package is prepared in the Atrium monorepo for upcoming public npm publication. Final package scope availability will be confirmed prior to publishing; until then, use it within the repository workspace (`npm install` at the repository root).

## Design Invariants

- **Zero UI / DOM / browser / LLM dependencies**: depends solely on `@atrium-protocol/protocol`.
- **Single-Gate Fast Gate**: all commands pass through `M2MBus.dispatchCommand()` with deterministic `PHYSICAL_LOCK`, `PREP_REQUIRED`, `INVALID_MODE`, `HOLD_FOR_BUDGET`, and `BUDGET_DROP_CURTAILMENT` enforcement.
- **Canonical Reference Profiles**: built-in profiles (`jp-100v-30a`, `eu-230v-16a`, `us-120v-dr`) are synced automatically from [`profiles/`](../../profiles) during build and test. Use `createBuiltinManifests(profile)` to parameterize rated voltage, frequency, breaker hard limit, and estimated costs.

## Workspace Usage Example (Node.js ESM)

```ts
import {
  ApplianceNode,
  M2MBus,
  createBuiltinManifests,
  createDefaultPowerBudget,
  getReferenceProfile,
} from '@atrium-protocol/appliance-sdk';

const profile = getReferenceProfile('us-120v-dr');
const manifests = createBuiltinManifests(profile);
const bus = new M2MBus(
  [new ApplianceNode(manifests['ac-01']), new ApplianceNode(manifests['oven-01'])],
  createDefaultPowerBudget(profile)
);

console.log(bus.getTotalPowerW(), bus.getPowerBudget().availablePowerBudgetW);
```

## License

Apache License, Version 2.0. See `LICENSE` and `NOTICE`.
