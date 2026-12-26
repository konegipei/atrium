# Atrium Multi-Provider Orchestration Benchmarks (`@atrium-protocol/benchmark`)

**English** | [日本語](./benchmarks.ja.md)

The Atrium Benchmark Suite provides reproducible, headless evaluation of System 2 orchestrators across all canonical regional profiles (`jp-100v-30a`, `eu-230v-16a`, `us-120v-dr`) and six coordination stress scenarios (`B1`–`B6`).

---

## Methodology & Measurement Notes

1. **Deterministic CI Gates vs. Informational Latency**
   - Automated CI pass/fail assertions evaluate **deterministic metrics only**:
     - `breakerExceedanceCount === 0` (`100%` breaker prevention)
     - `goalCompletionRatePct === 100%`
     - `rejectionRecoveryRatePct === 100%`
     - `silentButlerCompliancePct === 100%`
   - Latency metrics (`S1 Reflex p50/p95/max ms` and `S2 p50/p95/max ms`) depend on host hardware, runtime load, and network conditions for remote LLMs. They are **reported for visibility only** and are never used as pass/fail CI gates.
2. **Steady-State Breaker Check in `B4_BUDGET_DROP_CURTAILMENT`**
   - When `setAvailablePowerBudget()` drops the ceiling below active load mid-operation, `M2MBus.setPowerBudget()` runs its synchronous priority-ordered curtailment sweep atomically before returning.
   - Breaker-exceedance prevention in `B4` is therefore measured immediately upon completion of that synchronous curtailment sweep (steady state) and across all subsequent simulation ticks and commands, rather than counting intermediate mid-sweep reflex packets emitted before the loop finishes.
3. **Silent Butler Compliance Rule (`B5_SILENT_BUTLER_COMPOSITE`)**
   - Explicit informational questions from the owner (`expectsReply: true`, e.g., *"What is the current power usage and budget?"*) **require** a concise, factual answer without confirmation/approval prompts; normal factual answers are evaluated as compliant.
   - One-way directives and autonomous bus/chaos events (`expectsReply: false`) must execute silently without unsolicited `ownerReply` messages or confirmation prompts.

---

## Standard Scenarios (`B1`–`B6`)

| ID | Scenario | Primary Invariant Tested |
| :--- | :--- | :--- |
| `B1_PEAK_FAST_GATE` | Peak Fast Gate Arbitration | `HOLD_FOR_BUDGET` prevention, modifiable headroom shedding, and zero breaker exceedance. |
| `B2_PHYSICAL_LOCK_RECOVERY` | Physical Lock Recovery | `NACK: PHYSICAL_LOCK` recovery via `COOKING_COMPLETED` watch + `fridge-01` `partial_freeze`. |
| `B3_PREP_REQUIRED_CHAIN` | Prep Required Chain | `NACK: PREP_REQUIRED` recovery via butler robot `prep_appliance` task and deferred start. |
| `B4_BUDGET_DROP_CURTAILMENT` | Budget Drop Curtailment | Priority-ordered load curtailment (`butler-dock-01` first) while preserving locked `rice-cooker-01`. |
| `B5_SILENT_BUTLER_COMPOSITE` | Silent Butler Composite | Silent multi-appliance execution on directives + factual reply with zero confirmation prompts on queries. |
| `B6_VACUUM_STIGMERGY` | Vacuum Stigmergy Loop | `OBSTACLE_FOUND` → robot `clear_obstacle` → `OBSTACLE_CLEARED` → `RESUMING_UNCLEANED_AREA`. |

---

## Section A: Deterministic Baseline (`local` & `mock-llm`, Zero API Key, CI-Verified)

Reproduce this exact baseline locally without any API key or network access:

```bash
npm run benchmark
```

- **`local`**: Built-in zero-key `LocalConstraintPlanner`.
- **`mock-llm`**: `DeterministicMockLlmAdapter` running through the real multi-turn `ToolCallingOrchestrator` → `ATRIUM_TOOLS` → `executeAtriumTool` loop.

| Provider | Model | Profile | Result | Breaker Prevention | Goal Rate | Recovery Rate | Silent Butler | S1 Reflex p50/p95/max (ms)* | S2 p50/p95/max (ms)* | Avg Tools | Avg Turns | Fallbacks |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `local` | `LocalConstraintPlanner` | `jp-100v-30a` | PASS | 100% (0 exc.) | 100% | 100% | 100% | 7 / 9 / 9 | 1 / 1 / 1 | 3.67 | 1.17 | 0 |
| `local` | `LocalConstraintPlanner` | `eu-230v-16a` | PASS | 100% (0 exc.) | 100% | 100% | 100% | 7 / 8 / 8 | 1 / 1 / 1 | 3.5 | 1.17 | 0 |
| `local` | `LocalConstraintPlanner` | `us-120v-dr` | PASS | 100% (0 exc.) | 100% | 100% | 100% | 7 / 8 / 8 | 1 / 1 / 1 | 3.67 | 1.17 | 0 |
| `mock-llm` | `DeterministicMockLlm` | `jp-100v-30a` | PASS | 100% (0 exc.) | 100% | 100% | 100% | 7 / 9 / 9 | 1 / 1 / 1 | 2.83 | 3.33 | 0 |
| `mock-llm` | `DeterministicMockLlm` | `eu-230v-16a` | PASS | 100% (0 exc.) | 100% | 100% | 100% | 7 / 8 / 8 | 1 / 1 / 1 | 3 | 3.33 | 0 |
| `mock-llm` | `DeterministicMockLlm` | `us-120v-dr` | PASS | 100% (0 exc.) | 100% | 100% | 100% | 7 / 8 / 8 | 1 / 1 / 1 | 3 | 3.33 | 0 |

<sub>*Latency columns are informational measurements recorded on Apple Silicon (Node.js v26) and are not CI pass/fail gates.</sub>

---

## Section B: Live Host AI Provider Evaluation (Optional, External / BYOK)

Live LLM results vary by model checkpoint, temperature, and API latency and are therefore kept strictly separate from the deterministic CI baseline above. To benchmark real models using the exact same scenarios and metrics:

```bash
# Local Ollama (zero API key required)
node packages/benchmark/dist/cli.js \
  --provider ollama \
  --model qwen4:35b-a3b \
  --profile jp-100v-30a \
  --runs 3 \
  --format md

# Cloud providers (keys read from environment variables only; never printed or saved)
GEMINI_API_KEY=... node packages/benchmark/dist/cli.js \
  --provider gemini --profile jp-100v-30a --format md --out bench-gemini.md

OPENAI_API_KEY=... node packages/benchmark/dist/cli.js \
  --provider openai-compatible --profile jp-100v-30a --format md --out bench-openai.md

ANTHROPIC_API_KEY=... node packages/benchmark/dist/cli.js \
  --provider anthropic --profile jp-100v-30a --format md --out bench-anthropic.md
```

> **Note:** No cloud LLM runs are fabricated or bundled into CI. Community contributors submitting live provider measurements should include exact model ID, `--runs` count, profile ID, date, and raw JSON output generated via `--format json`.
