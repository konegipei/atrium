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

- **Scope**
  - Extract `simulator/src/core/` into standalone workspace packages (`packages/appliance-sdk` and `packages/protocol`) published to npm with zero UI or browser dependencies.
  - Additional overseas regional reference profiles contributed alongside the default JP profile.
  - Multi-provider host AI adapter layer supporting multiple cloud and local LLM runtimes.
  - Expanded repository governance (`CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`) and additional JSON Schemas (packet and profile schemas).
- **Exit Criteria**
  - Standalone SDK packages build, publish, and pass tests with zero UI or browser dependencies.
  - At least two regional reference profiles are validated by automated tests.
  - Multiple host AI providers run through the shared orchestrator adapter interface.
  - Ready for broad international launch.

---

## Phase 3 (v0.3 Ecosystem Tooling) — Conformance & Benchmarks

**Goal**: Enable third-party appliance, robot, and gateway developers to validate and benchmark Atrium implementations objectively.

- **Scope**
  - Automated Conformance Test Suite for third-party appliance nodes (`SDK_MANIFEST` validity, `NACK: PHYSICAL_LOCK` enforcement, `FAST_GATE_REFLEX` admission safety).
  - Reproducible multi-provider orchestration benchmarks (breaker-exceedance prevention, rejection recovery rate, coordination latency).
  - Standard MCP server exposing the Atrium M2M Bus to external agent ecosystems.
  - Lightweight System 1 SDK reference ports targeting embedded environments.
- **Exit Criteria**
  - Third parties can automatically validate custom virtual appliance nodes using the Conformance Test Suite.
  - Reproducible benchmark metrics are published in the repository documentation.

---

## Phase 4 (v1.0 Real-World Bridge) — Standards & Hardware Validation

**Goal**: Bridge Atrium from virtual simulation into real smart-home protocols and physical safety-critical environments.

- **Scope**
  - **Matter Compatibility Proxy**: Edge-gateway adapter wrapping existing Matter appliances with edge-side admission control and pseudo-lock protection.
  - **Native Atrium SDK** hardware prototypes running deterministic guards directly on appliance microcontrollers.
  - Safety interlock validation with physical robot control layers.
- **Exit Criteria**
  - Pre-emptive power allocation and reflex braking are validated in a Matter and smart-meter test environment.
