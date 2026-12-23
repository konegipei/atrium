# Atrium

**Open Coordination Protocol for Home AI Robots & Deterministic Appliances**

**English** | [日本語](./README.ja.md)

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Spec](https://img.shields.io/badge/Spec-v0.1_Draft-0F766E.svg)](./spec/v0.1/protocol.md)
[![Simulator](https://img.shields.io/badge/Simulator-Zero_API_Key_Ready-34D399.svg)](#quick-start-zero-api-key-required)

**Let every appliance manufacturer keep its own strengths while a single hub AI robot (System 2) and best-in-class LLM-free appliances (System 1) coordinate quietly behind the scenes — with zero confirmation dialogs.**

> **Living Studio Update**: Protocol specifications, schemas, reference profiles, and roadmap are written in English. The interactive **Atrium Living Studio** Web simulator ships with **full `JA | EN` bilingual UI**, an interactive **2.5D Japandi isometric floorplan** (11 built-in appliances + custom `SDK_MANIFEST` plugins), a switchable **`@xyflow/react` Topology View**, and a live dynamic power budget slider.

---

## Demo Preview

| End-to-End Arbitration (`FAST_GATE_REFLEX`) | Physical Lock (`NACK`) Recovery | Topology & Packet Inspector |
| :---: | :---: | :---: |
| ![Fast Gate Arbitration Demo](docs/media/demo-fast-gate.gif) | ![Physical Lock NACK Recovery](docs/media/physical-lock-nack.png) | ![Topology & Packet Inspector](docs/media/packet-inspector.png) |
| *Boiling lock → `NACK: PHYSICAL_LOCK` → budget drop curtailment → `NACK: PREP_REQUIRED` → `HOLD_FOR_BUDGET` → live Topology View* | *Irreversible boiling phase rejects cancel (`NACK: PHYSICAL_LOCK`) → arms `COOKING_COMPLETED` watch & pre-chills fridge* | *`@xyflow/react` Topology (`Native SDK` / `Matter Proxy` / `Charging Dock`) paired with expanded `FAST_GATE_REFLEX` JSON payload* |

---

## Why Atrium? (From M2H to M2M)

Today's smart homes are designed around **M2H (Machine-to-Human)**: every appliance pushes notifications, requests approvals, and expects a human (or a phone app) to coordinate conflicts.

Atrium addresses three structural gaps:

1. **Notification Fatigue**: Autonomous homes should not interrupt humans with *"May I start the wash cycle?"* confirmation popups. Safety belongs in deterministic edge guards, not user dialogs.
2. **LLM-per-Appliance Doesn't Scale**: Embedding expensive, nondeterministic LLMs inside every white-goods appliance is impractical for cost, power, latency, and safety.
3. **Missing Coordination Layer Above Device Standards**: Connectivity standards handle device control and energy telemetry, and context standards expose household data—but neither natively arbitrates **irreversible physical phase locks (`NACK: PHYSICAL_LOCK`)**, **millisecond power admission braking (`FAST_GATE_REFLEX`)**, and **robot physical labor vs. electrical power tradeoffs**.

---

## Two-Tier Architecture (System 2 × System 1)

Atrium sits cleanly **above Matter** (lower device connectivity, control, and energy/tariff data) and pairs with **standard MCP servers** (household context I/O).

Because existing Matter appliances do not yet include `FAST_GATE_REFLEX` or `PHYSICAL_LOCK` in factory firmware, System 1 explicitly distinguishes two deployment models:
- **Native Atrium SDK** *(target)*: On-device microcontroller module executing true physical locks and millisecond admission braking directly.
- **Matter Compatibility Proxy** *(transitional)*: Edge gateway adapter wrapping existing Matter appliances with admission control and pseudo-lock protection.

```mermaid
flowchart TB
    Owner["Human Owner (One-way Intent / Zero Confirmation Dialogs)"]

    subgraph System2 ["System 2: Host AI / Butler Robot (Sole Household LLM)"]
        Orch["Atrium Orchestrator (Intent, Tradeoffs, DAG, Recovery)"]
        MCP["Standard MCP Context Servers (Budget, Schedule, Inventory, Meal Plan, Tasks)"]
        Body["Robot Physical Controller (Manipulation & Navigation)"]
    end

    subgraph Proto ["Atrium Coordination Layer (Apache 2.0)"]
        Bus["Message Primitives (MANIFEST, STATE, COMMAND, RESPONSE, FAST_GATE_REFLEX)"]
        Profile["Reference Profiles (profiles/jp-100v-30a)"]
    end

    subgraph System1 ["System 1: LLM-Free Deterministic Layer"]
        Native["Native Atrium SDK (On-Device MCU)"]
        Proxy["Matter Compatibility Proxy (Edge Gateway)"]
        MatterDev["Existing Matter Appliances"]
        Dock["Robot Charging Dock Node (Spec v0.1)"]
    end

    Owner -->|"One-way chat"| Orch
    Orch <-->|"MCP I/O"| MCP
    Orch <-->|"Physical tasks"| Body
    Orch <-->|"Budget & Commands"| Bus
    Profile -.->|"Constraints & Defaults"| Bus
    Bus <--> Native
    Bus <--> Proxy
    Proxy <-->|"Matter"| MatterDev
    Bus <-->|"Deferrable Load"| Dock
```

---

## Quick Start (Zero API Key Required)

The **Atrium Living Studio** ships with a UI-independent simulation core (`simulator/src/core/`) and a built-in constraint-based local System 2 planner, so you can explore all **11 appliances**, live chaos events, vacuum Stigmergy, inventory edits, and the Topology View immediately with **no API key**.

```bash
git clone https://github.com/konegipei/atrium.git
cd atrium/simulator
npm install
npm run dev
```

Run tests and verify the production build:

```bash
cd simulator
npm test
npm run build
```

### Optional: Live LLM Mode (BYOK, Browser Memory Only)

Click **`LIVE`** or the key icon in the TopBar to enter your own Gemini API key (powered by `@google/genai` native Function Calling with `thoughtSignature` preservation, with a configurable Gemini model ID inside the BYOK modal).
- Keys entered in the BYOK modal are kept strictly in React/Zustand state (**browser memory only**) — never stored in `localStorage`, cookies, or a backend server.
- On invalid keys (`AUTH_ERROR`), empty keys (`API_KEY_MISSING`), or rate limits (`RATE_LIMIT`), the simulator automatically falls back to `LOCAL` mode with a clear notice.
- **Security Warning**: **Never set `VITE_GEMINI_API_KEY` when building for public or static hosting** (GitHub Pages, Cloudflare Pages, Netlify, Vercel, etc.). Vite inlines `VITE_*` variables into client-side JavaScript bundles, which exposes them to every visitor.

---

## What You Can Test in Living Studio

1. **Live Dynamic Power Budget (`1,500W–3,000W`) & `BUDGET_DROP_CURTAILMENT`**: Drag the TopBar power ceiling slider down mid-operation; System 1 deterministically curtails modifiable loads in ascending `curtailment_priority` (`butler-dock-01` → `tv-01` → `ac-01` → `robo-vac-01` → `fridge-01` eco hold → `oven-01`) while protecting `PHYSICAL_LOCK` phases (`rice-cooker-01`, `washer-01`, `kettle-01`).
2. **Embodied Robot & `NACK: PREP_REQUIRED`**: Request microwave reheating or laundry; appliances requiring physical loading reject with `PREP_REQUIRED` until the butler robot walks over, completes prep, and triggers `ROBOT_PREP_COMPLETED`.
3. **Schedule Change × `NACK: PHYSICAL_LOCK`**: Watch pressurized boiling/steaming reject cancellation and pivot to a post-completion freezing watch (`COOKING_COMPLETED`).
4. **Vacuum × Butler Stigmergy (`OBSTACLE_FOUND` → `RESUMING_UNCLEANED_AREA`)**: Drop a cable on the 2.5D floor; the SLAM vacuum collides, detours non-blocking, and revisits once the butler robot clears it.
5. **Modality-Agnostic Inventory & Custom Plugins (`Inventory / MCP` tab)**: Add/edit/remove refrigerator items with `sensing_source` (`vision_camera`, `weight_sensor`, `rfid`, `purchase_history`, `multimodal`) or paste a `spec/v0.1` `SDK_MANIFEST` JSON (e.g., the built-in Dishwasher sample) to register a live System 1 node onto both the 2.5D floorplan and the `@xyflow/react` Topology View.

---

## Global Protocol, Pluggable Reference Profiles

Regional electrical constraints, currencies, and default power budgets are decoupled from the protocol core.

- Default profile: [`profiles/jp-100v-30a/profile.json`](./profiles/jp-100v-30a/profile.json) — a high-density, low-breaker residential testbed (`100V / 30A = 3,000W`) designed to stress-test `FAST_GATE_REFLEX` and pre-emptive power budgeting.
- The protocol models a **dynamic power budget** (`available_power_budget_w` capped by `breaker_hard_limit_w`), ready for solar PV, battery discharge, dynamic tariffs, and curtailment signals.

---

## Design Assumptions & Non-Goals

### Intentional Design Assumptions
- **Silent Butler Principle**: Zero confirmation dialogs or unsolicited approval notifications. Concise factual text replies occur **only** when a human explicitly asks a question (and never ask follow-up confirmations).
- **Universal Domestic Robot**: Assumes a single general-purpose robot capable of household physical manipulation alongside appliances.
- **Automated Real-Time Inventory Sensing**: Assumes 100% accurate real-time food inventory independent of sensing modality—cameras + vision AI, weight sensors, smart RF tags, purchase history, or multimodal fusion all map to a single unified inventory schema.

### Non-Goals (v0.1)
- Not a low-level robot motion or manipulation planner.
- Not a replacement for Matter (runs above it as a coordination and safety layer).
- Not an LLM-inside-every-appliance architecture.
- Not a replacement for hardware circuit breakers, thermal fuses, or regulatory safety interlocks. See [SECURITY.md](./SECURITY.md).

---

## Repository Map

- [`spec/v0.1/protocol.md`](./spec/v0.1/protocol.md) — Core v0.1 protocol specification
- [`spec/v0.1/manifest.schema.json`](./spec/v0.1/manifest.schema.json) — JSON Schema (Draft 2020-12) for `SDK_MANIFEST`
- [`profiles/jp-100v-30a/profile.json`](./profiles/jp-100v-30a/profile.json) — First Reference Profile (3,000W stress testbed)
- [`simulator/`](./simulator) — Interactive Web Reference Simulator
- [`docs/roadmap.md`](./docs/roadmap.md) — Full Phase 1–4 roadmap with exit criteria

---

## Roadmap Summary

- **Phase 1 (v0.1 Soft Launch)**: Specification, JSON Schema, decoupled `jp-100v-30a` profile, CI, and the bilingual (`JA | EN`) **Atrium Living Studio** reference simulator (11 appliances + `butler-dock-01`, 2.5D floorplan & `@xyflow/react` Topology View, dynamic power budget slider, inventory CRUD & custom `SDK_MANIFEST` plugins, zero-API-key `LOCAL` + memory-only BYOK `LIVE`).
- **Phase 2 (v0.2 Global & Standalone SDK)**: Standalone `packages/appliance-sdk` and `packages/protocol` packages on npm, additional overseas regional profiles, multi-provider host AI adapter layer, and expanded governance/schemas.
- **Phase 3 (v0.3 Ecosystem Tooling)**: Conformance Test Suite, reproducible multi-provider benchmarks, standard MCP server, embedded SDK ports.
- **Phase 4 (v1.0 Real-World Bridge)**: Matter Compatibility Proxy, native SDK hardware prototypes, physical robot safety-interlock validation.

See [`docs/roadmap.md`](./docs/roadmap.md) for exit criteria.

---

## License, Trademarks & Security

- Licensed under the **Apache License, Version 2.0**. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
- Per Apache 2.0 Section 6, this license does **not** grant trademark rights to the "Atrium" name or claims of official compatibility without passing conformance validation.
- Electrical safety disclaimers and vulnerability reporting instructions are documented in [SECURITY.md](./SECURITY.md).
