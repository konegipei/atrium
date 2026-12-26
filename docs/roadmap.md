# Atrium Roadmap

**English** | [日本語](./roadmap.ja.md)

This roadmap tracks the evolution of Atrium by **capabilities and exit criteria**, without relying on fixed calendar dates or external minor specification versions.

---

## Phase 1 (v0.1 Soft Launch) — Specification & Living Studio Reference Simulator

**Goal**: Publish an open, minimal protocol specification paired with an interactive, bilingual, zero-API-key reference simulator under Apache License 2.0.

- **Scope**
  - Legal & security foundations (`LICENSE`, `NOTICE`, `SECURITY.md`) and automated CI (`tsc`, unit tests, production build).
  - Core protocol specification (`spec/v0.1/protocol.md`) and manifest schema (`spec/v0.1/manifest.schema.json`), including modality-agnostic automated real-time inventory sensing, `curtailment_priority` / `BUDGET_DROP_CURTAILMENT`, `PREP_REQUIRED`, and the `robot_charging_dock` category definition.
  - Decoupled regional stress-testbed profile (`profiles/jp-100v-30a/profile.json`) driven by a dynamic power budget model (defaulting to 3,000W).
  - Bilingual documentation (`README.md` / `README.ja.md`) with recorded demo media (`docs/media/`).
  - **Atrium Living Studio** reference simulator backed by a UI-independent pure TypeScript core (`simulator/src/core/`):
    - Full `JA | EN` bilingual UI and locale-aware System 2 output.
    - Interactive 2.5D isometric floorplan covering all 11 built-in appliances (including robot charging dock `butler-dock-01` and SLAM vacuum Stigmergy) plus a switchable `@xyflow/react` Topology View (`Native SDK` / `Matter Proxy` / `Charging Dock`).
    - Interactive dynamic power budget slider (`1,500W–3,000W`) and live chaos injection controls.
    - Modality-agnostic real-time inventory CRUD, household MCP context editing, and live custom `SDK_MANIFEST` plugin registration.
    - Zero-API-key local constraint planner (`LOCAL`) plus optional browser-memory-only BYOK `LIVE` mode.
- **Exit Criteria**
  - Runs locally with zero API key required (`npm test`, `npm run build`, and `npm run dev` succeed cleanly).
  - English-only and Japanese-only users can execute all core coordination scenarios end-to-end.
  - Passes Release Gates 1–4 (privacy/legal hygiene, spec–code alignment, 30-second onboarding with recorded demo media, and zero hits in the public-release scan).
  - Published as a clean-history public repository.

---

## Phase 2 (v0.2 Global & Standalone SDK) — Extracted Packages & Multi-Profile Ecosystem

**Goal**: Extract the deterministic System 1 SDK into standalone packages, expand regional profiles, and add multi-provider host AI adapters for broader international adoption.

**Status**: Implemented and verified in the monorepo workspace; final public npm registry publishing pending package scope confirmation.

- **Scope**
  - Extracted deterministic System 1 core into standalone workspace packages ([`packages/protocol`](../packages/protocol) and [`packages/appliance-sdk`](../packages/appliance-sdk)) with zero UI, browser, or LLM SDK dependencies and `npm pack --dry-run` tarball verification (ready for npm publication).
  - Added overseas regional reference profiles ([`profiles/eu-230v-16a/profile.json`](../profiles/eu-230v-16a/profile.json) and [`profiles/us-120v-dr/profile.json`](../profiles/us-120v-dr/profile.json)) alongside [`profiles/jp-100v-30a/profile.json`](../profiles/jp-100v-30a/profile.json), with live profile switching in Atrium Living Studio.
  - Built a zero-extra-dependency multi-provider Host AI adapter layer (`simulator/src/core/ai/`) supporting Google Gemini, OpenAI-compatible endpoints, Anthropic Messages API, and local Ollama (no API key required) behind a shared `HostAiProviderAdapter` + `ToolCallingOrchestrator` interface with automatic `LOCAL` fallback.
  - Added repository governance ([`CONTRIBUTING.md`](../CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md), PR/Issue templates) and JSON Schemas Draft 2020-12 ([`spec/v0.1/packet.schema.json`](../spec/v0.1/packet.schema.json) and [`spec/v0.1/profile.schema.json`](../spec/v0.1/profile.schema.json)).
- **Exit Criteria**
  - Standalone SDK packages build, pass tests, and pass `npm pack --dry-run` with zero UI or browser dependencies *(verified in workspace; npm registry publish pending final scope check)*.
  - At least two regional reference profiles are validated by automated tests *(3 profiles verified: `jp-100v-30a`, `eu-230v-16a`, `us-120v-dr`)*.
  - Multiple host AI providers run through the shared orchestrator adapter interface *(verified across Gemini, OpenAI-compatible, Ollama, and Anthropic adapters)*.
  - Ready for broad international launch.

---

## Phase 3 (v0.3 Ecosystem Tooling) — Conformance & Benchmarks

**Goal**: Enable third-party appliance, robot, and gateway developers to validate and benchmark Atrium implementations objectively.

**Status**: Implemented and verified in the monorepo workspace (CI-integrated; final public npm registry publishing pending package scope confirmation).

- **Scope**
  - Automated Conformance Test Suite ([`packages/conformance`](../packages/conformance), [`docs/conformance.md`](./conformance.md)) with `C1`–`C7` checks (`SDK_MANIFEST` schema & semantics, `NACK: INVALID_MODE`, `NACK: PHYSICAL_LOCK` + curtailment immunity, `NACK: PREP_REQUIRED`, `FAST_GATE_REFLEX: HOLD_FOR_BUDGET`, `BUDGET_DROP_CURTAILMENT`, and packet envelope validity), CLI (`atrium-conformance`), async black-box `ConformanceNodeAdapter`, and vendor-neutral sample manifest ([`examples/conformance/sample-countertop-oven.manifest.json`](../examples/conformance/sample-countertop-oven.manifest.json)).
  - Reproducible multi-provider orchestration benchmark suite ([`packages/benchmark`](../packages/benchmark), [`docs/benchmarks.md`](./benchmarks.md)) covering scenarios `B1`–`B6` across all 3 regional profiles with deterministic CI gates (0 breaker exceedances, recovery rate, Silent Butler compliance) separated from informational latency and optional live LLM runs.
  - Zero-dependency standard MCP stdio server ([`packages/mcp-server`](../packages/mcp-server), [`docs/mcp-server.md`](./mcp-server.md)) exposing the single-gate M2M Bus via 8 tools, 3 static resources, `atrium://appliances/{applianceId}/manifest` resource template, and `silent_butler_system_prompt`.
  - Lightweight zero-`malloc` ISO C11 System 1 SDK reference port ([`ports/embedded-c`](../ports/embedded-c)) with truncation-safe JSON serialization, footprint measurements (`sizeof(atrium_node_t) = 32 B`), native C11 unit tests, and cross-language `C1`–`C7` conformance validation (`npm run test:embedded`).
- **Exit Criteria**
  - Third parties can automatically validate custom virtual appliance nodes using the Conformance Test Suite *(verified across all 11 built-in appliances × 3 profiles, sample third-party manifest, and the embedded C11 cross-language bridge)*.
  - Reproducible benchmark metrics are published in the repository documentation *(verified and published in [`docs/benchmarks.md`](./benchmarks.md) and [`docs/benchmarks.ja.md`](./benchmarks.ja.md))*.

---

## Phase 4 (v1.0 Real-World Bridge) — Standards & Hardware Validation

**Goal**: Bridge Atrium from virtual simulation into real smart-home protocols and physical safety-critical environments.

- **Scope**
  - **Matter Compatibility Proxy**: Edge-gateway adapter wrapping existing Matter appliances with edge-side admission control and pseudo-lock protection.
  - **Native Atrium SDK** hardware prototypes running deterministic guards directly on appliance microcontrollers.
  - Safety interlock validation with physical robot control layers.
- **Exit Criteria**
  - Pre-emptive power allocation and reflex braking are validated in a Matter and smart-meter test environment.
