# @atrium-protocol/appliance-sdk

Deterministic, LLM-free System 1 Appliance MCU state machine (`ApplianceNode`), Single-Gate Fast Gate M2M Bus (`M2MBus`), and profile-aware built-in appliance manifests for **Atrium** (`atrium/v0.1`).

> **Pre-release status (v0.2 workspace package):** This package is developed in the Atrium monorepo ahead of public npm publication. Final package scope availability will be confirmed prior to publishing.

## Design Invariants

- **Zero UI / DOM / browser / LLM dependencies**: depends solely on `@atrium-protocol/protocol`.
- **Single-Gate Fast Gate**: all commands pass through `M2MBus.dispatchCommand()` with deterministic `PHYSICAL_LOCK`, `PREP_REQUIRED`, `INVALID_MODE`, `HOLD_FOR_BUDGET`, and `BUDGET_DROP_CURTAILMENT` enforcement.
- **Profile-aware manifests**: use `createBuiltinManifests(profile)` to parameterize rated voltage, frequency, breaker hard limit, and estimated costs from any `ReferenceProfile`.

## License

Apache License, Version 2.0. See `LICENSE` and `NOTICE`.
