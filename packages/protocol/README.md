# @atrium-protocol/protocol

Zero-dependency TypeScript protocol types, wire constants, runtime validators, and JSON Schema (Draft 2020-12) definitions for the **Atrium** coordination protocol (`atrium/v0.1`).

> **Pre-release status (v0.2 workspace package):** This package is developed in the Atrium monorepo ahead of public npm publication. Final package scope availability will be confirmed prior to publishing.

## Included Exports

- Wire constants (`PROTOCOL_VERSION`, `SDK_VERSION`) and strict TypeScript types (`ApplianceManifest`, `HomeM2MPacket`, `ReferenceProfile`, `PowerBudgetState`, etc.)
- Zero-dependency runtime validators:
  - `validateAndNormalizeManifest(raw)`
  - `validateReferenceProfile(raw)`
  - `validateM2MPacket(raw)`
- JSON Schemas synced from the repository's canonical `spec/v0.1/` directory at build time:
  - `@atrium-protocol/protocol/schemas/manifest.schema.json`
  - `@atrium-protocol/protocol/schemas/packet.schema.json`
  - `@atrium-protocol/protocol/schemas/profile.schema.json`

## License

Apache License, Version 2.0. See `LICENSE` and `NOTICE`.
