# Contributing to Atrium

Thank you for your interest in **Atrium**. Bug reports, protocol feedback, regional reference profiles, and pull requests are welcome.

> **Maintainer Note (Best-Effort Support):** Atrium is currently maintained as an independent open-source project. Issue replies, specification discussions, and pull request reviews are handled on a **best-effort basis** as time permits. Thank you for your patience.

---

## Quick Development Setup

Atrium uses npm workspaces at the repository root (Node.js 20+ recommended; CI runs on Node.js 22):

```bash
git clone https://github.com/konegipei/atrium.git
cd atrium
npm install
```

Run checks from the repository root:

```bash
npm run check:licenses   # Verify all direct and transitive dependency licenses (0 violations)
npm run build            # Build packages/protocol -> packages/appliance-sdk -> simulator
npm test                 # Run unit and JSON Schema validation tests across all workspaces
npm run dev              # Start Atrium Living Studio locally (no API key required)
```

---

## Common Ways to Contribute

### 1. Add a Regional Reference Profile (`profiles/`)
Regional electrical grids, currencies, and default power budgets live under `profiles/<profile-id>/profile.json` and are validated against [`spec/v0.1/profile.schema.json`](./spec/v0.1/profile.schema.json).

1. Create `profiles/<profile-id>/profile.json` using lowercase kebab-case for `profile_id` (for example, `eu-230v-16a`).
2. Keep `profiles/` as the single source of truth — do **not** manually duplicate profile JSON under `packages/`. Running `npm run build` or `npm test` automatically syncs profiles via `scripts/sync-package-assets.mjs`.
3. Add or extend automated tests to confirm schema validity and power-arbitration behavior, then run `npm run build && npm test`.

### 2. Propose a Custom Appliance Manifest (`SDK_MANIFEST`)
Custom appliance definitions follow [`spec/v0.1/manifest.schema.json`](./spec/v0.1/manifest.schema.json).
- Use generic appliance class descriptions only.
- Declare physical locks (`PHYSICAL_LOCK`), prep requirements (`PREP_REQUIRED`), and `curtailment_priority` / `curtailment_fallback_mode` explicitly.

### 3. Protocol, SDK, or Simulator Improvements
- Keep `packages/protocol` free of runtime dependencies.
- Keep `packages/appliance-sdk` free of UI, DOM, browser-only, and LLM SDK dependencies (it depends only on `@atrium-protocol/protocol`).
- Do not duplicate `spec/v0.1/*.schema.json` manually; `spec/v0.1/` is the canonical source of truth.

---

## Licensing, Legal & Style Guidelines

- **Apache License, Version 2.0**: By submitting a contribution, you agree that your contribution is licensed under the Apache License, Version 2.0 (see Section 5 of [`LICENSE`](./LICENSE)). Adding a Developer Certificate of Origin sign-off (`git commit -s` / `Signed-off-by: Name <email>`) is recommended.
- **Dependency Licenses**: Every added or updated dependency (including transitive dependencies) must be compatible with Apache 2.0 and pass `npm run check:licenses`. Do not introduce strong copyleft (`GPL`, `AGPL`, `SSPL`), source-available (`BUSL`), non-commercial (`*-NC*`), or unlicensed/unknown packages.
- **No Real-World Brands or Trademarks**: Do not include real-world appliance manufacturer names, utility company names, product trademarks, or logos in code, manifests, profiles, test fixtures, UI text, or documentation.
- **Third-Party Materials**: Do not copy external code, images, icons, or prose without verifying license compatibility and preserving required notices.
- **SPDX Headers (Recommended, Non-Blocking)**: Adding the following two-line header at the top of new primary source files (`.ts`, `.tsx`, `.css`, `.mjs`) is encouraged, though it is **not** enforced as a blocking CI check:
  ```ts
  // SPDX-FileCopyrightText: 2026 The Atrium Authors
  // SPDX-License-Identifier: Apache-2.0
  ```
- **Documentation Hygiene**: Avoid hardcoding specific LLM model IDs, fixed release dates, external standard minor versions, or local machine paths in documentation.

---

## Code of Conduct & Security

- Please read and follow our [Code of Conduct](./CODE_OF_CONDUCT.md).
- For electrical safety disclaimers and private security vulnerability reporting, see [SECURITY.md](./SECURITY.md).
