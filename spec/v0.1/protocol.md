# Atrium Protocol Specification (v0.1 Draft)

- **Protocol Identifier**: `atrium/v0.1` (spec series `v0.1`)
- **Status**: Draft Reference Specification (Virtual Simulator Verified)
- **License**: Apache License, Version 2.0

---

## 1. Overview & Core Philosophy

**Atrium** is an open coordination, physical-safety, and power-arbitration protocol designed for autonomous homes where a single general-purpose domestic AI robot collaborates directly with smart appliances.

Every conformant Atrium system MUST uphold four uncompromising principles:

1. **Silent Butler Principle (Zero Unsolicited Notifications / Zero Confirmation Dialogs)**
   - Appliances and the host robot MUST NOT interrupt humans with approval dialogs, popups, or unsolicited confirmation prompts (e.g., *"May I start the washer?"*).
   - One-way human intent is accepted and executed autonomously in the background.
   - Concise, factual text responses are emitted **only** when a human explicitly asks an informational query (e.g., inventory status, meal plan, or energy usage), and such responses MUST NOT contain confirmation questions.
2. **Universal Domestic Robot Capability**
   - The host robot is modeled as a single general-purpose physical agent capable of performing household manipulation tasks (cooking prep, loading/unloading appliances, line-drying laundry, clearing floor obstacles, portioning food for freezing) at human-equivalent speed and reliability.
   - The orchestrator evaluates explicit tradeoffs between **robot physical labor** and **appliance electrical power / cycle cost / noise**.
3. **Automated Real-Time Inventory Sensing (Modality-Agnostic)**
   - The specification assumes **100% accurate, real-time household food inventory** (item identity, quantity, expiration horizon, and storage zone).
   - This requirement is strictly **implementation-agnostic**: conformant refrigerators and kitchens may use internal cameras with vision AI, weight/load-cell shelves, RAIN RFID packaging tags, purchase-history ingestion, or multimodal combinations thereof. All modalities map into a single unified inventory schema.
4. **Strict Two-Tier Architecture**
   - **System 2 (Host AI / Butler Robot)**: The **sole LLM** in the household. Responsible for intent interpretation, context lookups via MCP, multi-stage orchestration across physical robot tasks and appliances, pre-emptive power budgeting, and deterministic rejection recovery.
   - **System 1 (Appliance Edge Nodes / Atrium SDK)**: **LLM-free**, deterministic modules executing four responsibilities only: self-declaring physical capabilities (`SDK_MANIFEST`), broadcasting state/events asynchronously (`STATE_BROADCAST` / stigmergy), enforcing physical irreversibility guards (`NACK: PHYSICAL_LOCK`), and applying millisecond admission braking (`FAST_GATE_REFLEX`).

---

## 2. Design Assumptions & Non-Goals

### Intentional Design Assumptions
- Domestic robots operate reliably inside standard residential floor plans alongside appliances.
- Real-time food inventory accuracy is achieved through automated sensing pipelines (cameras + vision AI, weight sensors, smart tags, or multimodal fusion).
- Deterministic edge guards—not human approval prompts—bear primary responsibility for preventing invalid physical transitions and power budget overruns.

### Explicit Non-Goals (v0.1)
- **Not a low-level robot motion/VLA planner**: Grasp planning, navigation, and manipulation control remain inside the robot's embodied controller.
- **Not a replacement for Matter**: Atrium sits *above* Matter as a coordination, physical-safety, and body-vs-power arbitration layer.
- **Not LLM-per-appliance**: Placing LLMs inside white goods is explicitly rejected due to cost, latency, energy overhead, and nondeterminism.
- **Not a substitute for hardware electrical protection**: Software-level `FAST_GATE_REFLEX` never replaces certified circuit breakers, thermal fuses, or pressure interlocks.

---

## 3. Standards Layering & System 1 Deployment Models

Atrium intentionally keeps its external integration surface minimal:
- **Matter** provides lower-layer device connectivity, baseline control, and energy/tariff data.
- **Standard MCP servers** provide external and household context I/O (budget, schedule, automated inventory, meal plan, robot task queue).
- **Atrium** provides upper-layer autonomous coordination, deterministic physical locking, millisecond admission braking, and robot-body-vs-power arbitration.

### Two Forms of System 1 (Critical Distinction)

Existing Matter appliances do **not** natively ship with `FAST_GATE_REFLEX` or `NACK: PHYSICAL_LOCK` inside their factory firmware. Therefore, Atrium strictly distinguishes two System 1 deployment forms:

1. **Native Atrium SDK** *(Target / Long-Term)*: Embedded directly inside the appliance microcontroller/firmware. Executes physical phase locks and millisecond admission braking locally with lowest latency and highest physical fidelity.
2. **Matter Compatibility Proxy** *(Transitional Adapter)*: Runs on a local edge gateway and wraps existing Matter appliances. Performs edge-side admission control (`HOLD_FOR_BUDGET`) and inferred/pseudo-lock protection using exposed Matter operational states and power measurements.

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
        Profile["Reference Profiles (e.g. jp-100v-30a)"]
    end

    subgraph System1 ["System 1: LLM-Free Deterministic Layer"]
        Native["Native Atrium SDK (On-Device MCU: True Physical Lock & Fast Gate)"]
        Proxy["Matter Compatibility Proxy (Edge Gateway: Admission Control & Pseudo-Lock)"]
        MatterDev["Existing Matter Appliances & Energy Devices"]
        Dock["Robot Charging Dock Node (robot_charging_dock: 1-2kW Deferrable Load)"]
    end

    Owner -->|"One-way chat"| Orch
    Orch <-->|"MCP I/O"| MCP
    Orch <-->|"Physical tasks"| Body
    Orch <-->|"Budget & Commands"| Bus
    Profile -.->|"Constraints & Defaults"| Bus
    Bus <--> Native
    Bus <--> Proxy
    Proxy <-->|"Matter"| MatterDev
    Bus <-->|"Deferrable Arbitration"| Dock
```

---

## 4. Dynamic Power Budget Model

Rather than hardcoding a single regional breaker limit (such as `3000W`), the Atrium protocol models an explicit, dynamic **Power Budget** synchronized across System 1 and System 2:

```json
{
  "power_budget": {
    "breaker_hard_limit_w": 3000,
    "available_power_budget_w": 3000,
    "caution_threshold_ratio": 0.8667,
    "source": "static_contract",
    "updated_at": "18:10:00"
  }
}
```

| Field | Type | Description |
| :--- | :--- | :--- |
| `breaker_hard_limit_w` | `number` | Immutable physical panel/contract safety ceiling. `available_power_budget_w` MUST never exceed this value for safety admission checks. |
| `available_power_budget_w` | `number` | Effective real-time ceiling used by `FAST_GATE_REFLEX`. May rise or fall with local solar PV, home battery discharge, dynamic tariffs, or grid curtailment signals (always capped by `breaker_hard_limit_w`). |
| `caution_threshold_ratio` | `number` | Ratio (`0`–`1`) above which System 2 and UI telemetry flag caution / pre-emptive arbitration. |
| `source` | `enum` | `static_contract` \| `dynamic_solar_battery` \| `demand_response` \| `tariff_cap`. |

When `source` is `static_contract` (as in the default `profiles/jp-100v-30a/profile.json`), `available_power_budget_w` equals `breaker_hard_limit_w` (`3000W`).

---

## 5. Standard Device Categories & Robot Charging Dock

Every appliance node declares its `identity.category` in `SDK_MANIFEST`. Core v0.1 categories include:

- `heat_pump_drum_washer_dryer`
- `pressure_ih_rice_cooker`
- `steam_convection_microwave_oven`
- `inverter_room_air_conditioner`
- `smart_inventory_refrigerator` (supports any automated real-time inventory modality; legacy simulator ID `rfid_smart_refrigerator` remains accepted for compatibility)
- `autonomous_slam_robot_vacuum`
- `precision_electric_kettle`
- `hybrid_bath_water_heater`
- `smart_oled_tv`
- `multi_room_led_lighting`
- **`robot_charging_dock`**

### `robot_charging_dock` Specification (`butler-dock-01`)
Modern domestic robots use high-power fast charging or foot-integrated wireless inductive pads in the **1–2 kW** class. Under tight residential budgets, the robot's own dock is a first-class **deferrable, throttleable power load**:
- Typical operating modes: `idle` (standby), `trickle_charge` (low-power maintenance), `fast_charge` (high-power conductive or inductive charging), `wireless_boost` (peak opportunity charging).
- Participates identically in `FAST_GATE_REFLEX`: if a kitchen appliance starts during dinner peak, the dock can throttle down in milliseconds to release power headroom without interrupting ongoing cooking.
- Exposes battery `soc_pct` and upcoming task readiness so System 2 can balance **charging urgency vs. appliance power demand**.

---

## 6. Protocol Packet Primitives

All messages use JSON envelopes validated against [packet.schema.json](./packet.schema.json) and tagged with `protocol` and `packet_type`:

| `packet_type` | Direction | Responsibility |
| :--- | :--- | :--- |
| `SDK_MANIFEST` | System 1 → System 2 | Self-declaration of device identity, electrical ratings, operating modes, phase power profiles, `physical_io_requirements`, `deterministic_guards`, and `telemetry_schema`. Validated against [manifest.schema.json](./manifest.schema.json). |
| `STATE_BROADCAST` | System 1 / System 2 → Bus | Asynchronous stigmergic updates (current phase, power draw, sensor telemetry, events such as `OBSTACLE_FOUND`, `OBSTACLE_CLEARED`, `WASH_COMPLETED`, `COOKING_COMPLETED`). |
| `ORCHESTRATION_COMMAND` | System 2 → System 1 | Mode transition request with optional `duration_min`, `revert_to_previous_mode`, and sensor parameters (`target_temp_c`, `reserved_menu`, etc.). |
| `SDK_RESPONSE` | System 1 → System 2 | Deterministic `ACK` or `NACK` response. |
| `FAST_GATE_REFLEX` | System 1 → System 2 | Millisecond admission brake triggered when `projected_total_w > available_power_budget_w`, issuing `HOLD_FOR_BUDGET` and requesting System 2 arbitration. |

### Deterministic Rejection & Reflex Codes
- **`HOLD_FOR_BUDGET`** (`FAST_GATE_REFLEX`): Startup withheld because projected household power exceeds `available_power_budget_w`.
- **`BUDGET_DROP_CURTAILMENT`** (`FAST_GATE_REFLEX`): Triggered when `available_power_budget_w` drops mid-operation below active household load. System 1 deterministically curtails active modifiable loads in ascending `curtailment_priority` order into `curtailment_fallback_mode` (or `idle` if still over budget), strictly skipping nodes in `PHYSICAL_LOCK` (`modifiable: false`).
- **`PHYSICAL_LOCK`** (`SDK_RESPONSE` / `NACK`): Requested transition violates an active irreversible physical phase (e.g., `PRESSURIZED_VESSEL_LOCK`, `THERMAL_QUALITY_LOCK`). System 2 MUST pivot to a recovery strategy (such as post-completion robot manipulation) rather than retrying the rejected command.
- **`PREP_REQUIRED`** (`SDK_RESPONSE` / `NACK`): Returned by appliances declaring `physical_io_requirements.requires_human_or_robot_prep = true` when a start command arrives before physical preparation is completed.
- **`INVALID_MODE`** (`SDK_RESPONSE` / `NACK`): Requested mode ID does not exist in the device manifest.

---

## 7. Automated Inventory Schema (Modality-Agnostic)

Inventory entries exposed via refrigerator telemetry or household MCP servers represent *what* is present, independent of *how* it was detected:
- `item_id` / `tag_id` (string): Unique identifier from any sensing pipeline (vision track ID, RFID EPC, barcode/GS1 URI, etc.).
- `name` (string): Normalized ingredient label.
- `amount` (string): Quantity or mass estimate.
- `expiry_days` (number): Estimated days remaining before expiration.
- `zone` (enum): Storage zone (`switch_room` | `veg_room` | `main_room` | `freezer`).
- `sensing_source` (optional enum): `vision_camera` | `weight_sensor` | `rfid` | `purchase_history` | `multimodal`.

---

## 8. Reference Profiles

Regional electrical characteristics, currencies, and default power ceilings are **never hardcoded** into the protocol core. Instead, they are packaged as pluggable **Reference Profiles** under `profiles/` and validated against [profile.schema.json](./profile.schema.json).

Included reference profiles:
- [`profiles/jp-100v-30a/profile.json`](../../profiles/jp-100v-30a/profile.json) — Default high-density, low-breaker residential testbed (`100V / 30A = 3,000W`, `static_contract`, `JPY`) that reliably exercises `FAST_GATE_REFLEX` and pre-emptive arbitration.
- [`profiles/eu-230v-16a/profile.json`](../../profiles/eu-230v-16a/profile.json) — European single-phase residential circuit (`230V / 16A = 3,680W`, `static_contract`, `EUR`).
- [`profiles/us-120v-dr/profile.json`](../../profiles/us-120v-dr/profile.json) — North American demand-response testbed (`120V / 40A`, `4,800W` hard breaker limit with a `3,600W` active `demand_response` cap, `USD`).
