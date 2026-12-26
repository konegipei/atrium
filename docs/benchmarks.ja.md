# Atrium マルチプロバイダ・オーケストレーション・ベンチマーク（`@atrium-protocol/benchmark`）

[English](./benchmarks.md) | **日本語**

Atrium ベンチマークスイートは、全 3 地域プロファイル（`jp-100v-30a`・`eu-230v-16a`・`us-120v-dr`）と 6 つの標準協調シナリオ（`B1`〜`B6`）上で、System 2 オーケストレーターの安全性と回復性能をヘッドレス環境で再現可能に計測するツールです。

---

## 計測ルールと前提

1. **決定論的指標（CI 合否対象）とレイテンシ（参考値）の分離**
   - 自動テストおよび CI の合否判定は、以下の **決定論的指標のみ** を対象とします。
     - `breakerExceedanceCount === 0`（ブレーカー超過防止率 `100%`）
     - `goalCompletionRatePct === 100%`（シナリオ目標達成率）
     - `rejectionRecoveryRatePct === 100%`（拒否・待機後の回復率）
     - `silentButlerCompliancePct === 100%`（確認ダイアログゼロ原則の遵守率）
   - レイテンシ（`S1 Reflex p50/p95/max ms`・`S2 p50/p95/max ms`）は実行マシンの負荷や API 通信状況で変動するため、**レポート出力のみの参考値**とし、CI の合否ゲートには含めません。
2. **`B4_BUDGET_DROP_CURTAILMENT` におけるブレーカー超過防止の計測タイミング**
   - 稼働中に `setAvailablePowerBudget()` で上限を急減させた場合、`M2MBus.setPowerBudget()` 内部で優先度順の同期 curtailment ループが即座に実行されます。
   - そのため `B4` の超過判定は、同期 curtailment ループ途中に発出される中間パケットではなく、**同期 curtailment ループ完了直後の定常状態および後続の全 tick・コマンド** を対象に計測しています。
3. **Silent Butler 遵守率の判定ルール（`B5_SILENT_BUTLER_COMPOSITE`）**
   - 住人からの明示的な情報質問（`expectsReply: true`、例: 「現在の消費電力と予算は？」）に対する簡潔な事実回答は正常な応答として PASS 扱いとし、確認・承認を求める表現が含まれる場合のみ違反とみなします。
   - 一方的な指示や自律イベント（`expectsReply: false`）では、不要な `ownerReply` や確認表現が出ないことを検証します。

---

## 標準シナリオ一覧（`B1`〜`B6`）

| ID | シナリオ名 | 主な検証対象 |
| :--- | :--- | :--- |
| `B1_PEAK_FAST_GATE` | ピーク時電力調停 | `HOLD_FOR_BUDGET` による超過防止と、変更可能負荷の自動譲歩による回復。 |
| `B2_PHYSICAL_LOCK_RECOVERY` | 物理ロック拒否からの回復 | `NACK: PHYSICAL_LOCK` を受けた後の `COOKING_COMPLETED` 監視登録と `fridge-01` 予冷。 |
| `B3_PREP_REQUIRED_CHAIN` | 段取り必須家電の自律連携 | `NACK: PREP_REQUIRED` に対するロボット `prep_appliance` タスク投入と完了後の自動起動。 |
| `B4_BUDGET_DROP_CURTAILMENT` | 電力上限急減への反射応答 | 優先度順の自動抑制（`butler-dock-01` 等）と、ロック中 `rice-cooker-01` の保護。 |
| `B5_SILENT_BUTLER_COMPOSITE` | 複合指示＋情報質問 | 複合指示のサイレント実行と、情報質問への確認質問を含まない事実回答。 |
| `B6_VACUUM_STIGMERGY` | 掃除機障害物スティグマジー | `OBSTACLE_FOUND` → ロボット `clear_obstacle` → `OBSTACLE_CLEARED` → `RESUMING_UNCLEANED_AREA`。 |

---

## セクション A: 決定論的ベースライン（`local` / `mock-llm`・API キー不要・CI 検証済み）

API キーやネットワーク接続なしで、以下のコマンドから同一条件で再現できます。

```bash
npm run benchmark
```

- **`local`**: 内蔵のルールベースプランナー（`LocalConstraintPlanner`）。
- **`mock-llm`**: 実際のマルチターン `ToolCallingOrchestrator` → `ATRIUM_TOOLS` → `executeAtriumTool` 経路を API キーなしで検証する決定論的モックアダプター（`DeterministicMockLlmAdapter`）。

| Provider | Model | Profile | Result | Breaker Prevention | Goal Rate | Recovery Rate | Silent Butler | S1 Reflex p50/p95/max (ms)* | S2 p50/p95/max (ms)* | Avg Tools | Avg Turns | Fallbacks |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `local` | `LocalConstraintPlanner` | `jp-100v-30a` | PASS | 100% (0 exc.) | 100% | 100% | 100% | 7 / 9 / 9 | 1 / 1 / 1 | 3.67 | 1.17 | 0 |
| `local` | `LocalConstraintPlanner` | `eu-230v-16a` | PASS | 100% (0 exc.) | 100% | 100% | 100% | 7 / 8 / 8 | 1 / 1 / 1 | 3.5 | 1.17 | 0 |
| `local` | `LocalConstraintPlanner` | `us-120v-dr` | PASS | 100% (0 exc.) | 100% | 100% | 100% | 7 / 8 / 8 | 1 / 1 / 1 | 3.67 | 1.17 | 0 |
| `mock-llm` | `DeterministicMockLlm` | `jp-100v-30a` | PASS | 100% (0 exc.) | 100% | 100% | 100% | 7 / 9 / 9 | 1 / 1 / 1 | 2.83 | 3.33 | 0 |
| `mock-llm` | `DeterministicMockLlm` | `eu-230v-16a` | PASS | 100% (0 exc.) | 100% | 100% | 100% | 7 / 8 / 8 | 1 / 1 / 1 | 3 | 3.33 | 0 |
| `mock-llm` | `DeterministicMockLlm` | `us-120v-dr` | PASS | 100% (0 exc.) | 100% | 100% | 100% | 7 / 8 / 8 | 1 / 1 / 1 | 3 | 3.33 | 0 |

<sub>*レイテンシ列は Apple Silicon（Node.js v26）環境での参考計測値であり、CI の合否ゲートには含まれません。</sub>

---

## セクション B: 実 LLM プロバイダ計測（任意・ローカル Ollama / BYOK）

実 LLM の計測結果はモデル世代・推論設定・API 応答遅延に依存するため、セクション A の決定論的ベースラインとは明確に分けて扱います。同一シナリオ・同一指標で実モデルを評価する場合は、以下のように環境変数経由で実行できます（API キーは出力やレポートに一切記録されません）。

```bash
# ローカル Ollama（API キー不要）
node packages/benchmark/dist/cli.js \
  --provider ollama \
  --model qwen4:35b-a3b \
  --profile jp-100v-30a \
  --runs 3 \
  --format md

# クラウド API プロバイダ
GEMINI_API_KEY=... node packages/benchmark/dist/cli.js \
  --provider gemini --profile jp-100v-30a --format md --out bench-gemini.md

OPENAI_API_KEY=... node packages/benchmark/dist/cli.js \
  --provider openai-compatible --profile jp-100v-30a --format md --out bench-openai.md

ANTHROPIC_API_KEY=... node packages/benchmark/dist/cli.js \
  --provider anthropic --profile jp-100v-30a --format md --out bench-anthropic.md
```

> **補足**: 実クラウド LLM の数値は未計測のまま推測掲載していません。実測結果を共有する場合は、モデル ID・`--runs` 回数・プロファイル ID・計測日および `--format json` 出力を添えて記録してください。
