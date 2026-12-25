# @atrium-protocol/protocol

Zero-dependency TypeScript protocol types, wire constants, runtime validators, and JSON Schema (Draft 2020-12) definitions for the **Atrium** coordination protocol (`atrium/v0.1`).

> **Publication Status (v0.2 Workspace Package):** This package is prepared in the Atrium monorepo for upcoming public npm publication. Final package scope availability will be confirmed prior to publishing; until then, use it within the repository workspace (`npm install` at the repository root).

## Included Exports

- Wire constants (`PROTOCOL_VERSION`, `SDK_VERSION`) and strict TypeScript types (`ApplianceManifest`, `HomeM2MPacket`, `ReferenceProfile`, `PowerBudgetState`, `HostAiProviderId`, etc.)
- Zero-dependency runtime validators:
  - `validateAndNormalizeManifest(raw, defaultBreakerHardLimitW?)`
  - `validateReferenceProfile(raw)`
  - `validateM2MPacket(raw)`
- JSON Schemas synced automatically from the repository's canonical [`spec/v0.1/`](../../spec/v0.1) directory at build time (never manually duplicated):
  - `@atrium-protocol/protocol/schemas/manifest.schema.json`
  - `@atrium-protocol/protocol/schemas/packet.schema.json`
  - `@atrium-protocol/protocol/schemas/profile.schema.json`

## Workspace Usage Example (Node.js ESM)

```ts
import {
  PROTOCOL_VERSION,
  validateM2MPacket,
  validateReferenceProfile,
} from '@atrium-protocol/protocol';

console.log(PROTOCOL_VERSION); // "atrium/v0.1"
```

## License

Apache License, Version 2.0. See `LICENSE` and `NOTICE`.
