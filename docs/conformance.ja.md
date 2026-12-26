# Atrium 適合性テストスイート（`@atrium-protocol/conformance`）

[English](./conformance.md) | **日本語**

Atrium 適合性テストスイートは、サードパーティ製の家電マニフェスト（`SDK_MANIFEST`）や独自 System 1 ノード実装が、[`spec/v0.1/protocol.md`](../spec/v0.1/protocol.md) で定めた安全ガード・物理ロック・電力調停ルールを満たしているかを客観的に自動検証するライブラリおよび CLI です。

---

## 検証マトリクス（`C1`〜`C7`）

| チェック ID | 検証内容 | スキップ条件 |
| :--- | :--- | :--- |
| `C1_MANIFEST_SCHEMA` | `SDK_MANIFEST` の構造（`validateAndNormalizeManifest`）および意味的整合性（`sdk_version` 非空、`mode_id` 重複なし、`standby_power_w <= max_rated_power_w`、`curtailment_priority` 1–100 整数、`curtailment_fallback_mode` / `post_transition_mode` / `physical_locks.when_mode_is` の参照整合性、非負フェーズ定義）を検証。 | スキップなし。 |
| `C2_INVALID_MODE_NACK` | 未定義モード送信時に `NACK: INVALID_MODE` を返し、モード・フェーズ・消費電力が変化しないことを検証。 | `C1` の構造解析に失敗した場合のみスキップ。 |
| `C3_PHYSICAL_LOCK_ENFORCEMENT` | 宣言されたロック状態（`modifiable: false` または `physical_locks` 該当）で別モード要求が `NACK: PHYSICAL_LOCK` となり、`BUDGET_DROP_CURTAILMENT` 時にもロック中ノードが保護・スキップされることを検証。 | ロック対象フェーズ／ルールを持たないマニフェストではスキップ。 |
| `C4_PREP_REQUIRED_ENFORCEMENT` | `prepReady: false` での稼働要求が `NACK: PREP_REQUIRED` となり、`idle`/`off` は免除され、`prepReady: true` 後に `ACK` へ遷移することを検証。 | `requires_human_or_robot_prep` が `false` の場合はスキップ。 |
| `C5_FAST_GATE_ADMISSION_SAFETY` | 対象ノードの最大消費電力モードを基準にロック済み背景負荷を動的算出し、予算超過となる起動要求が `HOLD_FOR_BUDGET`（`FAST_GATE_REFLEX`）で止まり総電力が予算を 1W も超えないことを検証。 | 全モードが 0W（バッテリー駆動専用など電力増分なし）の機器ではスキップ。 |
| `C6_BUDGET_DROP_CURTAILMENT` | 変更可能な稼働状態から `available_power_budget_w` を引き下げた際、`curtailment_fallback_mode`（またはより低電力モード）へ決定論的に縮小し `BUDGET_DROP_CURTAILMENT` が発火することを検証。 | フォールバック先より消費電力が大きい変更可能モードがない場合はスキップ。 |
| `C7_PACKET_ENVELOPE_VALIDITY` | `C2`〜`C6` の実行中に送出された全パケットを `validateM2MPacket()` で検証。 | 実行パケットが 0 件の場合のみスキップ。 |

---

## クイックスタート（CLI）

### 1. 内蔵 11 家電 × 全 3 地域プロファイルを一括検証

```bash
npm run conformance
```

33 ターゲット（`内蔵 11 家電 × [jp-100v-30a, eu-230v-16a, us-120v-dr]`）を検証し、すべて PASS した場合のみ終了コード `0` で終了します。

### 2. サードパーティ製 `SDK_MANIFEST` JSON を検証

実在メーカー名を含まないサンプルマニフェストを [`examples/conformance/sample-countertop-oven.manifest.json`](../examples/conformance/sample-countertop-oven.manifest.json) に同梱しています。

```bash
node packages/conformance/dist/cli.js \
  --manifest examples/conformance/sample-countertop-oven.manifest.json \
  --all-profiles
```

CI や外部ツール連携には `--format json` を指定できます。

---

## ライブラリ利用とクロス言語検証

`@atrium-protocol/conformance` の `ConformanceNodeAdapter` は全メソッドが非同期（`Promise`）対応になっており、`createAdapter` ファクトリを渡すことで各テストケース（`C2`〜`C6`）ごとにインスタンスを分離生成・`dispose()` できるため、ケース間の状態リークを防げます。

```ts
import { runConformanceSuite } from '@atrium-protocol/conformance';

// 方式 A: SDK_MANIFEST JSON を内蔵の仮想 ApplianceNode で検証
const manifestReport = await runConformanceSuite({ manifestJson });

// 方式 B: 独自の System 1 実装や外部プロセス（MCU / C ブリッジ等）をブラックボックス検証
const customReport = await runConformanceSuite({
  label: 'my-custom-mcu-node',
  createAdapter: async () => createMyAsyncAdapter(),
});
```

組み込み C11 リファレンス実装（`ports/embedded-c/build/conformance_bridge`）をそのまま接続して `C1`〜`C7` を検証する実例は [`scripts/test-embedded-conformance.mjs`](../scripts/test-embedded-conformance.mjs) にあります。

```bash
npm run test:embedded
```
