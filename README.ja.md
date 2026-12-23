# Atrium

**家庭用 AI ロボットと LLM 非搭載家電のためのオープン協調プロトコル**

[English](./README.md) | **日本語**

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Spec](https://img.shields.io/badge/Spec-v0.1_Draft-0F766E.svg)](./spec/v0.1/protocol.md)
[![Simulator](https://img.shields.io/badge/Simulator-Zero_API_Key_Ready-34D399.svg)](#クイックスタートapiキー不要で即時体験)

**各メーカーの個性を活かしたまま、単一のハブ AI ロボット（System 2）と精鋭の LLM 非搭載家電（System 1）が裏側で静かに協調する — 確認ダイアログゼロのオープン協調プロトコル＆リファレンス・シミュレーター。**

> **Living Studio アップデート**: プロトコル仕様・JSON Schema・リファレンスプロファイル・ロードマップは英語で管理しています。Webシミュレーター **Atrium Living Studio** は **`JA | EN` バイリンガルUI**、**2.5D Japandi アイソメ空間**（全11家電＋カスタム `SDK_MANIFEST` プラグイン）、切替式 **`@xyflow/react` トポロジーView**、動的電力上限スライダーを搭載しています。

---

## デモプレビュー

| 自律調停シーケンス（`FAST_GATE_REFLEX`） | 物理ロック (`NACK`) 自律リカバリー | トポロジー ＆ パケットインスペクター |
| :---: | :---: | :---: |
| ![Fast Gate Arbitration Demo](docs/media/demo-fast-gate.gif) | ![Physical Lock NACK Recovery](docs/media/physical-lock-nack.png) | ![Topology & Packet Inspector](docs/media/packet-inspector.png) |
| *沸騰ロック → `NACK: PHYSICAL_LOCK` → 電力上限低下による抑制 → `NACK: PREP_REQUIRED` → `HOLD_FOR_BUDGET` → トポロジー表示* | *沸騰ロック中のキャンセル拒否（`NACK: PHYSICAL_LOCK`）→ `COOKING_COMPLETED` 監視登録＆冷蔵庫の事前保冷* | *`@xyflow/react` トポロジー（`Native SDK` / `Matter Proxy` / `Charging Dock`）と `FAST_GATE_REFLEX` JSON 詳細* |

---

## なぜ Atrium なのか（M2H から M2M へ）

従来のスマートホームは「家電から人間へ通知し、アプリで操作・承認する **M2H（Machine-to-Human）**」が前提でした。Atrium は以下の3つの構造的課題を解決します。

1. **通知・承認疲れの排除**: 「洗濯を開始していいですか？」といった確認ポップアップで人間を煩わせず、安全性はエッジ側の決定論的ガードで担保します。
2. **全家電へのLLM搭載は非現実的**: コスト・消費電力・遅延・非決定性の観点から、すべての白物家電にLLMを搭載する設計を明確に否定します。
3. **既存規格の上位に欠けている協調層**: 機器制御・電力データやコンテキスト連携の標準は進みつつありますが、**不可逆な物理工程ロック（`NACK: PHYSICAL_LOCK`）**、**ミリ秒の電力待機ブレーキ（`FAST_GATE_REFLEX`）**、**ロボットの身体労働 vs 家電電力のトレードオフ調停**を統合する上位レイヤーはまだありません。

---

## 2階層アーキテクチャ（System 2 × System 1）

Atrium は **Matter**（下位の機器接続・制御・電力/料金データ）の上に位置し、家庭内コンテキストのI/Oには **標準的な MCP サーバー** を活用します。

既存 Matter 家電のファームウェアには `FAST_GATE_REFLEX` や `PHYSICAL_LOCK` が標準搭載されていないため、System 1 を以下の2形態に厳密に区分します。
- **Native Atrium SDK（将来・本命）**: 家電オンデバイスマイコン上で物理ロックとミリ秒待機ブレーキを直接実行。
- **Matter Compatibility Proxy（移行期アダプター）**: エッジゲートウェイ上で既存 Matter 家電をラップし、電力アドミッション制御と疑似ロック保護を代理実行。

```mermaid
flowchart TB
    Owner["住人（一方通行の意図 / 確認ダイアログゼロ）"]

    subgraph System2 ["System 2: ホストAI / 執事ロボット（家庭内唯一のLLM）"]
        Orch["Atrium オーケストレーター（意図解釈・トレードオフ・DAG・回復）"]
        MCP["標準 MCP コンテキストサーバー（予算・予定・在庫・献立・身体タスク）"]
        Body["ロボット身体コントローラー（操作・移動）"]
    end

    subgraph Proto ["Atrium 協調レイヤー（Apache 2.0）"]
        Bus["メッセージプリミティブ（MANIFEST / STATE / COMMAND / RESPONSE / FAST_GATE_REFLEX）"]
        Profile["リファレンスプロファイル（profiles/jp-100v-30a）"]
    end

    subgraph System1 ["System 1: LLM非搭載・決定論的エッジ層"]
        Native["Native Atrium SDK（オンデバイスMCU）"]
        Proxy["Matter Compatibility Proxy（エッジGW）"]
        MatterDev["既存 Matter 家電"]
        Dock["ロボット充電ドックノード（Spec v0.1）"]
    end

    Owner -->|"一方通行チャット"| Orch
    Orch <-->|"MCP I/O"| MCP
    Orch <-->|"身体タスク"| Body
    Orch <-->|"電力予算・コマンド"| Bus
    Profile -.->|"制約・既定値"| Bus
    Bus <--> Native
    Bus <--> Proxy
    Proxy <-->|"Matter"| MatterDev
    Bus <-->|"出力可変負荷"| Dock
```

---

## クイックスタート（APIキー不要で即時体験）

**Atrium Living Studio** は UI 非依存の純粋シミュレーションコア（`simulator/src/core/`）と制約ベース・ローカル System 2 プランナーを搭載しているため、**APIキー無し**ですぐに全11家電・カオス注入・掃除機 Stigmergy・手段非依存在庫編集・トポロジーView を体験できます。

```bash
git clone https://github.com/konegipei/atrium.git
cd atrium/simulator
npm install
npm run dev
```

テスト実行とビルド確認：

```bash
cd simulator
npm test
npm run build
```

### オプション：Live LLM モード（BYOK・ブラウザメモリ保持のみ）

TopBar の **`LIVE`** または鍵アイコンから自身の Gemini API キーを入力できます（`@google/genai` ネイティブ Function Calling＋`thoughtSignature` 厳密保持、BYOKモーダルから任意のGeminiモデルIDを設定可能）。
- UIに入力されたキーは React/Zustand state（**ブラウザのメモリ上のみ**）に保持され、`localStorage`・Cookie・外部サーバーには一切保存されません。
- 無効キー（`AUTH_ERROR`）・空キー（`API_KEY_MISSING`）・レート制限（`RATE_LIMIT`）時は、クラッシュせず自動で `LOCAL` モードへ安全フォールバックします。
- **セキュリティ警告**: GitHub Pages / Cloudflare Pages / Netlify / Vercel などの**公開・静的ホスティング向けビルドでは `VITE_GEMINI_API_KEY` を絶対に設定しないでください**（Vite がクライアント側JSバンドルへ平文埋め込みするため）。

---

## Living Studio で検証できる5つの協調パターン

1. **動的電力上限（`1,500W–3,000W`）× `BUDGET_DROP_CURTAILMENT`**: 上部スライダーで上限を急低下させると、System 1 が `PHYSICAL_LOCK` 負荷を保護しつつ `curtailment_priority` 昇順（`butler-dock-01` → `tv-01` → `ac-01` → `robo-vac-01` → `fridge-01` 断熱待機 → `oven-01`）で決定論的に抑制します。
2. **ロボット身体制約 × `NACK: PREP_REQUIRED`**: レンジ加熱や洗濯開始時に物理セット未完了なら `PREP_REQUIRED` を返却し、執事ロボットが移動・セット完了後に `ROBOT_PREP_COMPLETED` で自動起動します。
3. **予定変更 × `NACK: PHYSICAL_LOCK`**: 沸騰・蒸らし・乾燥ロック中のキャンセルを決定論的に拒否し、完了後の小分け冷凍タスク（`COOKING_COMPLETED` 監視）へ自律転換します。
4. **掃除機 × 執事ロボット Stigmergy（`OBSTACLE_FOUND` → `RESUMING_UNCLEANED_AREA`）**: 床にケーブルを落とすと掃除機が検知・非ブロッキング迂回し、執事ロボットの回収完了後に自動再訪します。
5. **手段非依存在庫編集 ＆ カスタムプラグイン登録（`在庫・MCP` タブ）**: `vision_camera` / `weight_sensor` / `rfid` / `purchase_history` / `multimodal` に対応した在庫CRUDと、`spec/v0.1` `SDK_MANIFEST` JSON（食洗機サンプル同梱）による動的家電追加をその場で試せます。

---

## グローバル仕様とリファレンス・プロファイル

地域ごとの電圧・通貨・契約電力上限はプロトコルコアから分離しています。

- 最初のテストベッド: [`profiles/jp-100v-30a/profile.json`](./profiles/jp-100v-30a/profile.json)（日本住宅の `100V / 30A = 3,000W` という厳しい制約をストレステストベッドとして採用）
- プロトコル自体は太陽光PV・蓄電池・動的料金・デマンドレスポンス等で変動する**動的電力上限（`available_power_budget_w` / ハード上限 `breaker_hard_limit_w`）**をネイティブに扱います。

---

## 設計前提（3つの未来前提）とスコープ外（Non-Goals）

### 設計前提
- **サイレント・バトラー原則**: 確認ダイアログ・承認要求・能動的通知は一切禁止。人間が明示的に照会した場合のみ、確認質問を含まない簡潔な事実を返します。
- **汎用AIロボットの身体能力**: 1台の万能ロボットが家電と協調して物理家事をこなす前提です。
- **手段非依存のリアルタイム在庫センシング**: 庫内カメラ＋ビジョンAI、重量センサー、スマートRFタグ、購買履歴連携など**認識手段を問わず**、100%正確な在庫情報を統一スキーマで扱う前提です。

### スコープ外（v0.1）
- ロボットの低レベル動作計画・マニピュレーション制御
- Matter の置き換え（下位レイヤーとして活用）
- 全白物家電への LLM 個別搭載
- ハードウェアのブレーカー・温度ヒューズ・安全インターロックの代替（詳細は [SECURITY.md](./SECURITY.md) を参照）

---

## リポジトリ構成

- [`spec/v0.1/protocol.md`](./spec/v0.1/protocol.md) — v0.1 プロトコル仕様書（英語）
- [`spec/v0.1/manifest.schema.json`](./spec/v0.1/manifest.schema.json) — `SDK_MANIFEST` 用 JSON Schema（Draft 2020-12）
- [`profiles/jp-100v-30a/profile.json`](./profiles/jp-100v-30a/profile.json) — 最初のリファレンスプロファイル（3,000W ストレステストベッド）
- [`simulator/`](./simulator) — インタラクティブ Web リファレンス・シミュレーター
- [`docs/roadmap.md`](./docs/roadmap.md) — Phase 1〜4 ロードマップ＆完了条件（英語）

---

## ロードマップ概要

- **Phase 1（v0.1 ソフトローンチ）**: 仕様書・JSON Schema・`jp-100v-30a` プロファイル分離・CI・日英バイリンガル対応 **Atrium Living Studio**（全11家電＋`butler-dock-01`、2.5D空間 & `@xyflow/react` トポロジーView、動的電力上限スライダー、手段非依存在庫CRUD & カスタム `SDK_MANIFEST` プラグイン、APIキー不要 `LOCAL` + メモリ保持BYOK `LIVE`）のクリーン公開。
- **Phase 2（v0.2 グローバル＆独立SDK）**: `packages/appliance-sdk` / `packages/protocol` のモノレポ独立・npm公開、追加地域プロファイル、マルチLLMプロバイダーアダプター層、ガバナンス・JSON Schema拡充。
- **Phase 3（v0.3 エコシステム検証基盤）**: 第三者実装向け Conformance Test Suite・複数LLMベンチマーク・標準MCPサーバー化・組み込み向けSDK移植。
- **Phase 4（v1.0 実機ブリッジ）**: Matter Compatibility Proxy・Native SDK ハードウェア試作・実機ロボット安全インターロック検証。

完了条件（Exit Criteria）を含む詳細は [`docs/roadmap.md`](./docs/roadmap.md) をご覧ください。

---

## ライセンス・商標・セキュリティ

- **Apache License, Version 2.0**（[LICENSE](./LICENSE) / [NOTICE](./NOTICE) を参照）。
- Apache 2.0 第6条に基づき、「Atrium」の商標権および準拠テスト未通過での公式互換呼称の利用権は許諾されません。
- 実機電気安全免責・脆弱性報告手順は [SECURITY.md](./SECURITY.md) をご覧ください。
