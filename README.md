# Atrium

**Open Coordination Protocol for Home AI Robots & Smart Appliances**

**English** | [日本語](./README.ja.md)

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Spec](https://img.shields.io/badge/Spec-v0.1_Draft-0F766E.svg)](./spec/v0.1/protocol.md)
[![Live Demo](https://img.shields.io/badge/Live_Demo-atrium--demo.konegipei.workers.dev-1D6B62.svg)](https://atrium-demo.konegipei.workers.dev)
[![Simulator](https://img.shields.io/badge/Simulator-Zero_API_Key_Ready-34D399.svg)](#quick-start-zero-api-key-required)

**Live Demo (no API key required):** [Atrium Living Studio](https://atrium-demo.konegipei.workers.dev)

**An open protocol designed to let one home AI robot (System 2) coordinate rule-based appliances (System 1) across manufacturers without confirmation dialogs.**

> Protocol specifications, schemas, reference profiles, and roadmap are in English. The **Atrium Living Studio** simulator supports `JA | EN`, 11 appliances, switchable regional profiles (`jp-100v-30a`, `eu-230v-16a`, `us-120v-dr`), custom device definitions (`SDK_MANIFEST`), a topology view, and dynamic power budgeting. *(v0.1/v0.2 are simulator-verified; real-world hardware and Matter validation are planned for Phase 4.)*

---

## Demo Preview

| Automatic Power Balancing | Safe Refusal During Active Cycles | Network View & Decision Log |
| :---: | :---: | :---: |
| ![Fast Gate Arbitration Demo](docs/media/demo-fast-gate.gif) | ![Physical Lock NACK Recovery](docs/media/physical-lock-nack.png) | ![Topology & Packet Inspector](docs/media/packet-inspector.png) |
| *When power drops while a rice cooker cannot stop, lower-priority loads are throttled and a microwave start is held automatically* | *A cancel request during boiling is safely refused; the system schedules post-cook handling and pre-chills the fridge instead* | *Relationship map of the AI robot, bus, and appliances alongside a structured power-limit hold decision log* |

---

## Why Atrium? (From M2H to M2M)

Most smart homes rely on **M2H (Machine-to-Human)**: appliances tend to send notifications, ask for approval, and leave conflict resolution to a human or phone app.

Atrium targets three gaps:

1. **No Confirmation Popups**: It is designed to replace approval prompts such as *"May I start the wash cycle?"* with rule-based safety checks on the appliance side.
2. **Offline Appliances & Siloed Vendors**: Most homes mix non-connected appliances with smart products that are often siloed in separate vendor apps, making cross-brand coordination difficult.
3. **Missing Coordination Layer**: Device standards handle basic control and power readings, and context protocols (MCP) share household data, but a common standard layer for **cycles that cannot be stopped mid-run**, **millisecond power-limit holds**, and **robot-labor vs. electricity tradeoffs** is not yet widely established.

---

## Two-Tier Architecture (System 2 × System 1)

Atrium is designed to run **above Matter** (device connectivity, control, energy/tariff data) and interface with **MCP (Model Context Protocol) servers** for household context such as schedules, budgets, and food inventory.

Rather than putting an LLM inside every appliance—which adds cost, power draw, latency, and unpredictable behavior—Atrium keeps one LLM in the **hub robot (System 2)** and limits each **appliance (System 1)** to lightweight, rule-based safety and state reporting. Existing offline appliances are intended to be handled through physical manipulation by the home AI robot.

Because most existing Matter appliances do not include automatic power-limit holds or mid-cycle refusal logic in firmware by default, System 1 defines two deployment models *(real-world validation planned for Phase 4)*:
- **Native Atrium SDK** *(target)*: Intended to run directly on the appliance microcontroller to enforce mid-cycle locks and millisecond start holds.
- **Matter Compatibility Proxy** *(transitional)*: Intended to run on a home edge gateway to wrap existing Matter appliances with power-limit holds and inferred lock protection.

```mermaid
flowchart TB
    User["<b>Resident</b><br/>One-way intent / Zero confirmation dialogs"]

    subgraph S2["System 2: Host AI / Home AI Robot (Single LLM in the home)"]
        Orch["<b>Atrium Orchestrator</b><br/>Intent, trade-offs, planning &amp; recovery"]
        Body["<b>Robot Body Controller</b><br/>Manipulation &amp; navigation"]
        MCP["<b>Standard MCP Context Servers</b><br/>Budget, schedule, inventory, menu &amp; task queue"]
        Orch <-->|"Physical tasks"| Body
        Orch <-->|"MCP I/O"| MCP
    end

    subgraph Coord["Atrium Coordination Layer (Apache 2.0)"]
        direction LR
        Profile["<b>Reference Profiles</b><br/>profiles/jp-100v-30a, eu-230v-16a, us-120v-dr"]
        Primitives["<b>Message Primitives</b><br/>MANIFEST / STATE / COMMAND<br/>RESPONSE / FAST_GATE_REFLEX"]
        Profile -.->|"Constraints &amp; defaults"| Primitives
    end

    subgraph S1["System 1: Rule-based Appliance Edge Layer"]
        Native["<b>Native Atrium SDK</b><br/>On-device MCU"]
        Proxy["<b>Matter Compatibility Proxy</b><br/>Edge GW"]
        Dock["<b>Robot Charging Dock Node</b><br/>Variable-power load"]
        Matter["<b>Existing Matter Appliances</b>"]
        Proxy <-->|"Matter"| Matter
    end

    User -->|"One-way chat"| Orch
    Orch <-->|"Commands &amp; power budget / State &amp; responses"| Coord
    Coord <--> Native
    Coord <--> Proxy
    Coord <--> Dock

    classDef userNode fill:#ffffff,stroke:#57606a,stroke-width:1.5px,color:#1f2328
    classDef defaultNode fill:#f6f8fa,stroke:#8b949e,stroke-width:1px,color:#1f2328
    classDef coreNode fill:#ddf4ff,stroke:#0969da,stroke-width:1.5px,color:#1f2328

    class User userNode
    class Orch,Body,MCP,Native,Proxy,Dock,Matter defaultNode
    class Profile,Primitives coreNode

    style S2 fill:none,stroke:#8b949e,stroke-width:1px,stroke-dasharray:5 5
    style Coord fill:none,stroke:#0969da,stroke-width:2px
    style S1 fill:none,stroke:#8b949e,stroke-width:1px,stroke-dasharray:5 5
```

---

## Quick Start (Zero API Key Required)

The repository is organized as an npm workspaces monorepo (`packages/protocol`, `packages/appliance-sdk`, and `simulator/`). **Atrium Living Studio** includes a local rule-based planner, so it runs without an API key.

```bash
git clone https://github.com/konegipei/atrium.git
cd atrium
npm install
npm run dev
```

Run license checks, build, and tests from the repository root:

```bash
npm run check:licenses
npm run build
npm test
```

### Optional: Live LLM Mode (BYOK, Multi-Provider, Browser Memory Only)

To run System 2 with a real LLM, open the **bring your own key (BYOK)** modal in Living Studio and choose a provider with a configurable model ID:
- **Google Gemini** (via `@google/genai` function calling with `thoughtSignature` preservation and configurable thinking level)
- **OpenAI-Compatible Endpoints** (standard `fetch` against `/chat/completions`, suitable for cloud or self-hosted endpoints)
- **Anthropic Messages API** (standard `fetch` with direct-browser-access header support)
- **Local LLM (Ollama)** (runs without an API key against `http://localhost:11434/v1` when CORS is enabled via `OLLAMA_ORIGINS`)

Security and fallback invariants:
- API keys are kept in **browser memory only** (React/Zustand state) — never persisted to `localStorage`, `sessionStorage`, cookies, or any Atrium server.
- On missing/invalid keys (`API_KEY_MISSING` / `AUTH_ERROR`), rate limits (`RATE_LIMIT`), or CORS/network errors (`CORS_ERROR` / `NETWORK_ERROR`), the simulator falls back to `LOCAL` mode with a notice.
- **Security Warning**: Do **not** set `VITE_*` secret environment variables for public or static builds (GitHub Pages, Cloudflare Workers/Pages, Netlify, Vercel, etc.); Vite inlines `VITE_*` values into client-side JavaScript.

---

## Standalone Workspace Packages (v0.2, Prepared for npm)

The deterministic System 1 core is extracted into two standalone workspace packages with zero UI, DOM, browser, or LLM SDK dependencies:

- [`packages/protocol`](./packages/protocol) (`@atrium-protocol/protocol`): zero runtime dependencies; exports wire types, constants, runtime validators (`validateAndNormalizeManifest`, `validateReferenceProfile`, `validateM2MPacket`), and canonical v0.1 JSON Schemas synced from `spec/v0.1/` at build time.
- [`packages/appliance-sdk`](./packages/appliance-sdk) (`@atrium-protocol/appliance-sdk`): depends only on `@atrium-protocol/protocol`; exports `ApplianceNode`, `M2MBus`, `ApplianceManifestRegistry`, profile helpers, and `createBuiltinManifests(profile)`.

> **Publication Note:** These packages are prepared for public npm publication (`npm pack --dry-run` verified) and are currently consumed via npm workspaces in this repository. Public npm registry publishing will follow after final scope availability confirmation.

Example usage inside this workspace (Node.js ESM, no browser required):

```ts
import {
  ApplianceNode,
  M2MBus,
  createBuiltinManifests,
  createDefaultPowerBudget,
  getReferenceProfile,
} from '@atrium-protocol/appliance-sdk';

const profile = getReferenceProfile('eu-230v-16a');
const manifests = createBuiltinManifests(profile);
const bus = new M2MBus(
  [new ApplianceNode(manifests['ac-01']), new ApplianceNode(manifests['oven-01'])],
  createDefaultPowerBudget(profile)
);
```

---

## What You Can Test in Living Studio

1. **Dynamic Power Budget & Regional Profiles**: Switch live between `jp-100v-30a` (3,000W / JPY), `eu-230v-16a` (3,680W / EUR), and `us-120v-dr` (4,800W hard / 3,600W DR / USD). Lowering the power ceiling mid-run automatically pauses or throttles lower-priority appliances (`BUDGET_DROP_CURTAILMENT`) while protecting cycles that must not be interrupted.
2. **Physical Prep Before Start**: Appliances that need loading first decline a start request (`NACK: PREP_REQUIRED`) until the robot finishes loading them and reports completion (`ROBOT_PREP_COMPLETED`).
3. **Schedule Changes Mid-Cycle**: Canceling dinner while a rice cooker is boiling or steaming is safely refused (`NACK: PHYSICAL_LOCK`); the planner registers a completion watch (`COOKING_COMPLETED`) instead.
4. **Obstacle Sharing & Cleanup**: Dropping an obstacle on the floor lets the robot vacuum share its location, detour around it, and revisit the area after the home robot clears it (stigmergy: `OBSTACLE_FOUND` → `RESUMING_UNCLEANED_AREA`).
5. **Inventory & Custom Appliances**: Edit food inventory items with their detection method (camera vision, weight sensor, RFID, purchase history, or multimodal), or add a custom appliance via a JSON capability manifest (`SDK_MANIFEST`) to see it appear on both the floorplan and topology view.

---

## Global Protocol, Pluggable Reference Profiles

Regional electrical constraints, currencies, and default power budgets are decoupled from the protocol core and validated against [`spec/v0.1/profile.schema.json`](./spec/v0.1/profile.schema.json).

- [`profiles/jp-100v-30a/profile.json`](./profiles/jp-100v-30a/profile.json) *(default)*: `100V / 30A = 3,000W` (`static_contract`, `JPY`) — tight breaker ceiling for testing automatic power holds and throttling (`FAST_GATE_REFLEX`).
- [`profiles/eu-230v-16a/profile.json`](./profiles/eu-230v-16a/profile.json): `230V / 16A = 3,680W` (`static_contract`, `EUR`) — European single-phase residential circuit.
- [`profiles/us-120v-dr/profile.json`](./profiles/us-120v-dr/profile.json): `120V / 40A` (`4,800W` hard limit with a `3,600W` active `demand_response` cap, `USD`) — demonstrates dynamic budgeting below the hardware breaker ceiling.
- The available power limit (`available_power_budget_w`) is modeled to adjust dynamically within the breaker ceiling (`breaker_hard_limit_w`), designed to accommodate solar PV, home batteries, dynamic electricity rates, and utility curtailment signals.

---

## Design Assumptions & Non-Goals

### Design Assumptions
- **Silent Butler**: Targets zero confirmation dialogs and unsolicited notifications. Factual text replies occur only on direct questions, without follow-up confirmations.
- **General-Purpose Robot**: Assumes one domestic robot capable of physical manipulation alongside appliances.
- **Real-Time Inventory**: Assumes accurate food inventory regardless of sensing method (vision AI, weight sensors, RFID, purchase history, or multimodal), normalized to one schema.

### Non-Goals (v0.1)
- Not a low-level robot motion or manipulation planner.
- Not a replacement for Matter (designed to run above it as a coordination and safety layer).
- Not an LLM-per-appliance architecture (only System 2 uses an LLM; System 1 stays rule-based).
- Not a replacement for hardware circuit breakers, thermal fuses, or regulatory safety interlocks. See [SECURITY.md](./SECURITY.md).

---

## Ecosystem Tooling (v0.3 — Conformance, Benchmarks, MCP Server & Embedded C11)

Atrium v0.3 adds four zero-bloat ecosystem tools for validating, benchmarking, integrating, and embedding System 1 and System 2 implementations:

- **Conformance Test Suite** ([`packages/conformance`](./packages/conformance) / [Guide](./docs/conformance.md)): Automated `C1`–`C7` verification for third-party `SDK_MANIFEST` files and async custom adapters (`npm run conformance`). Includes a vendor-neutral sample at [`examples/conformance/sample-countertop-oven.manifest.json`](./examples/conformance/sample-countertop-oven.manifest.json).
- **Multi-Provider Orchestration Benchmarks** ([`packages/benchmark`](./packages/benchmark) / [Report & Guide](./docs/benchmarks.md)): Headless, DOM-free evaluation across scenarios `B1`–`B6` and all 3 regional profiles (`npm run benchmark`), separating deterministic CI baselines (`local`, `mock-llm`) from optional live LLM runs.
- **Standard MCP Server** ([`packages/mcp-server`](./packages/mcp-server) / [Guide](./docs/mcp-server.md)): Zero-external-dependency JSON-RPC 2.0 over stdio server exposing the single-gate M2M Bus (8 tools, 3 static resources, `atrium://appliances/{applianceId}/manifest` resource template, and `silent_butler_system_prompt`).
- **Lightweight Embedded C11 Port** ([`ports/embedded-c`](./ports/embedded-c)): Zero-`malloc`, strict ISO C11 System 1 reference implementation (`sizeof(atrium_node_t) = 32 B`, `sizeof(atrium_bus_t) = 144 B`) with truncation-safe JSON serialization and cross-language `C1`–`C7` conformance verification (`npm run test:embedded`).

---

## Repository Map

- [`spec/v0.1/protocol.md`](./spec/v0.1/protocol.md) — v0.1 protocol specification
- [`spec/v0.1/manifest.schema.json`](./spec/v0.1/manifest.schema.json), [`packet.schema.json`](./spec/v0.1/packet.schema.json), [`profile.schema.json`](./spec/v0.1/profile.schema.json) — JSON Schemas (Draft 2020-12)
- [`packages/protocol/`](./packages/protocol) — Zero-dependency wire types, validators, and synced JSON Schemas
- [`packages/appliance-sdk/`](./packages/appliance-sdk) — UI-free System 1 `ApplianceNode`, `M2MBus`, and profile-aware manifests
- [`packages/conformance/`](./packages/conformance) — Automated `C1`–`C7` conformance test suite library and CLI (`atrium-conformance`)
- [`packages/benchmark/`](./packages/benchmark) — Reproducible multi-provider System 2 orchestration benchmark suite (`atrium-benchmark`)
- [`packages/mcp-server/`](./packages/mcp-server) — Zero-dependency standard MCP stdio server (`atrium-mcp-server`)
- [`ports/embedded-c/`](./ports/embedded-c) — Zero-`malloc` ISO C11 System 1 SDK reference port and cross-language conformance bridge
- [`examples/conformance/`](./examples/conformance) — Vendor-neutral third-party `SDK_MANIFEST` sample
- [`profiles/`](./profiles) — Canonical regional reference profiles (`jp-100v-30a`, `eu-230v-16a`, `us-120v-dr`)
- [`simulator/`](./simulator) — Atrium Living Studio Web reference simulator & multi-provider Host AI adapters
- [`docs/`](./docs/roadmap.md) — Roadmap, [Conformance Guide](./docs/conformance.md), [Benchmark Report](./docs/benchmarks.md), and [MCP Server Guide](./docs/mcp-server.md)
- [`CONTRIBUTING.md`](./CONTRIBUTING.md) & [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) — Contribution guidelines and community standards

---

## Roadmap Summary

- **Phase 1 (v0.1 — Complete)**: Protocol spec, manifest JSON Schema, `jp-100v-30a` profile, CI, and **Atrium Living Studio** reference simulator.
- **Phase 2 (v0.2 — Implemented in Workspace, Prepared for npm Publish)**: Standalone `packages/protocol` and `packages/appliance-sdk`, EU/US reference profiles, multi-provider Host AI adapters, packet/profile JSON Schemas, and repository governance.
- **Phase 3 (v0.3 — Implemented & Verified in Workspace)**: Automated conformance suite (`@atrium-protocol/conformance`), reproducible multi-provider benchmarks (`@atrium-protocol/benchmark`), standard MCP stdio server (`@atrium-protocol/mcp-server`), and zero-`malloc` ISO C11 embedded reference port (`ports/embedded-c/`) verified cross-language.
- **Phase 4 (v1.0 — Planned)**: Matter Compatibility Proxy, native SDK hardware prototypes, and physical robot safety-interlock validation.

See [`docs/roadmap.md`](./docs/roadmap.md) for exit criteria.

---

## License, Trademarks & Security

- Licensed under the **Apache License, Version 2.0**. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
- Per Apache 2.0 Section 6, this license does not grant trademark rights to "Atrium"; official compatibility claims require conformance validation.
- Electrical safety disclaimers and vulnerability reporting: [SECURITY.md](./SECURITY.md).
