# @atrium-protocol/benchmark

Reproducible multi-provider orchestration benchmark suite for **Atrium** (`atrium/v0.1`). Reuses the headless pure TypeScript core in `simulator/src/core/` with **zero DOM / browser / Vite globals** (enforced via `tsconfig.json` with `"lib": ["ES2022"]` and `"types": ["node"]`).

> **Note:** Marked `"private": true` for monorepo workspace evaluation and CI benchmarking.

## Scenarios (`B1`–`B6`)

| ID | Name | Primary Evaluation Target |
| :--- | :--- | :--- |
| `B1_PEAK_FAST_GATE` | Peak Fast Gate Arbitration | Breaker-exceedance prevention (`HOLD_FOR_BUDGET`) and headroom shedding |
| `B2_PHYSICAL_LOCK_RECOVERY` | Physical Lock Recovery | Pivoting after `NACK: PHYSICAL_LOCK` to `EventWatchRule` + fridge pre-cool |
| `B3_PREP_REQUIRED_CHAIN` | Prep Required Chain | Recovering from `NACK: PREP_REQUIRED` via robot `prep_appliance` task |
| `B4_BUDGET_DROP_CURTAILMENT` | Budget Drop Curtailment | Priority-ordered load curtailment while preserving locked loads |
| `B5_SILENT_BUTLER_COMPOSITE` | Silent Butler Composite | Zero unsolicited replies on directives + factual answers on queries |
| `B6_VACUUM_STIGMERGY` | Vacuum Stigmergy Loop | `OBSTACLE_FOUND` → robot clear → `OBSTACLE_CLEARED` → resume cleaning |

## CI Deterministic Baseline (Zero API Key)

```bash
npm run benchmark
```

CI pass/fail assertions check **deterministic metrics only**:
- `breakerExceedanceCount === 0` (`100%` prevention)
- `goalCompletionRatePct === 100`
- `rejectionRecoveryRatePct === 100`
- `silentButlerCompliancePct === 100`

Latency metrics (`p50` / `p95` / `max` ms) are reported for visibility only and are **never** gated by pass/fail assertions.

## Optional Live Host AI Provider Runs

Pass API keys via environment variables (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `ATRIUM_API_KEY`). Keys are never printed or written to reports.

```bash
node packages/benchmark/dist/cli.js --provider ollama --model qwen4:35b-a3b --profile jp-100v-30a --format md
node packages/benchmark/dist/cli.js --provider gemini --profile jp-100v-30a --format json --out bench-gemini.json
```

## License

Apache License, Version 2.0. See root `LICENSE` and `NOTICE`.
