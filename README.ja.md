# Atrium

**家庭用 AI ロボットとスマート家電のためのオープン協調プロトコル**

[English](./README.md) | **日本語**

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Spec](https://img.shields.io/badge/Spec-v0.1_Draft-0F766E.svg)](./spec/v0.1/protocol.md)
[![Live Demo](https://img.shields.io/badge/Live_Demo-atrium--demo.konegipei.workers.dev-1D6B62.svg)](https://atrium-demo.konegipei.workers.dev)
[![Simulator](https://img.shields.io/badge/Simulator-Zero_API_Key_Ready-34D399.svg)](#クイックスタートapiキー不要)

**Live Demo（APIキー不要）：** [Atrium Living Studio](https://atrium-demo.konegipei.workers.dev)

**単一の家庭用 AI ロボット（System 2）が、メーカーを問わずルールベースの家電（System 1）を確認ダイアログなしで協調制御する設計のオープンプロトコルです。**

> 仕様書・JSON Schema・プロファイル・ロードマップは英語を基準としています。**Atrium Living Studio** は `JA | EN` 表示、11 家電、地域プロファイル切替（`jp-100v-30a` / `eu-230v-16a` / `us-120v-dr`）、カスタム家電定義（`SDK_MANIFEST`）、機器同士の接続図表示、動的電力予算制御に対応しています。※ v0.1/v0.2 はシミュレーターによる検証版であり、実機連携は Phase 4 で予定しています。

---

## デモプレビュー

| 電力上限の自動調整 | 途中で止められない工程の保護 | 接続図と判定ログ |
| :---: | :---: | :---: |
| ![Fast Gate Arbitration Demo](docs/media/demo-fast-gate.gif) | ![Physical Lock NACK Recovery](docs/media/physical-lock-nack.png) | ![Topology & Packet Inspector](docs/media/packet-inspector.png) |
| *炊飯器の沸騰中に電力上限が下がると、優先度の低い家電を自動で抑制し、電子レンジの起動も待機させてブレーカー超過を防ぎます* | *沸騰中のキャンセル要求を自動で拒否し、代わりに炊き上がり後の処理予定を登録して冷蔵庫を事前保冷します* | *AI ロボット・通信バス・各家電の接続図と、電力上限超過を防ぐために起動を待機させたときの判定ログ（JSON）* |

---

## なぜ Atrium なのか（M2H から M2M へ）

従来のスマートホームは、家電が通知や承認要求を人間に出す **M2H（Machine-to-Human）** が中心です。Atrium は次の3点を課題として捉えています。

1. **確認ポップアップの廃止**: 「洗濯を開始していいですか？」のような承認通知を、家電側のルールベースな安全チェックに置き換える設計です。
2. **IoT 非対応家電の多さとメーカー分断**: 現実の家庭にはネットワーク非対応の家電が多く、対応製品もメーカーごとのアプリに閉じがちで横断連携が難しい状況です。
3. **上位の協調層の不在**: 機器制御や電力情報の取得、外部データ連携（MCP）の標準はあるものの、**途中で止められない工程の保護**、**電力上限を超えないためのミリ秒単位の起動制限・自動待機**、**ロボットの作業と消費電力のバランス調整**を扱う共通の標準レイヤーはまだ普及していません。

---

## 2階層アーキテクチャ（System 2 × System 1）

Atrium は **Matter**（機器接続・制御・電力/料金データ）の上位で動作し、予定・予算・在庫といった家庭内データの読み書きには **MCP（Model Context Protocol）サーバー** と連携する設計です。

各家電に LLM を搭載するとコスト・消費電力・遅延・動作の不安定さが増すため、家庭内で LLM を持つのは **ハブとなるロボット（System 2）だけ** に絞り、**各家電（System 1）** は軽量なルールベースの安全保護と状態共有だけを担当させます。ネットワーク非対応の既存家電については、家庭用 AI ロボットが物理的に操作して補う前提です。

多くの既存 Matter 家電は電力上限超過時の自動待機や工程ロック機能を標準では持たないため、System 1 を2形態に分けています（実機検証は Phase 4 予定）。
- **Native Atrium SDK（目標構成）**: 家電のマイコン上で工程ロックと電力上限超過を防ぐミリ秒単位の起動制限・自動待機を実行する想定です。
- **Matter Compatibility Proxy（移行期アダプター）**: 家庭内のエッジゲートウェイ上で既存 Matter 家電をラップし、起動制限・自動待機と疑似ロック保護を代理実行する設計です。

```mermaid
flowchart TB
    User["<b>住人</b><br/>指示を一方的に伝える / 確認ダイアログなし"]

    subgraph S2["System 2: ホストAI / 家庭用 AI ロボット（家庭内唯一のLLM）"]
        Orch["<b>Atrium オーケストレーター</b><br/>意図解釈・トレードオフ・手順計画・回復"]
        Body["<b>ロボット身体コントローラー</b><br/>操作・移動"]
        MCP["<b>標準 MCP コンテキストサーバー</b><br/>予算・予定・在庫・献立・作業キュー"]
        Orch <-->|"身体タスク"| Body
        Orch <-->|"MCP I/O"| MCP
    end

    subgraph Coord["Atrium 協調レイヤー（Apache 2.0）"]
        direction LR
        Profile["<b>リファレンスプロファイル</b><br/>profiles/jp-100v-30a, eu-230v-16a, us-120v-dr"]
        Primitives["<b>メッセージプリミティブ</b><br/>MANIFEST / STATE / COMMAND<br/>RESPONSE / FAST_GATE_REFLEX"]
        Profile -.->|"制約・既定値"| Primitives
    end

    subgraph S1["System 1: ルールベースの家電エッジ層"]
        Native["<b>Native Atrium SDK</b><br/>オンデバイス MCU"]
        Proxy["<b>Matter Compatibility Proxy</b><br/>エッジ GW"]
        Dock["<b>ロボット充電ドックノード</b><br/>出力可変負荷"]
        Matter["<b>既存 Matter 家電</b>"]
        Proxy <-->|"Matter"| Matter
    end

    User -->|"一方的な指示"| Orch
    Orch <-->|"コマンド・電力予算 / 状態・応答"| Coord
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

## クイックスタート（APIキー不要）

本リポジトリはルート配下の npm workspaces モノレポ（`packages/protocol`・`packages/appliance-sdk`・`simulator/`）として構成しています。ローカルのルールベース・プランナーを内蔵しているため、API キーなしで動作します。

```bash
git clone https://github.com/konegipei/atrium.git
cd atrium
npm install
npm run dev
```

ライセンス検査・ビルド・テスト（リポジトリルートで実行）：

```bash
npm run check:licenses
npm run build
npm test
```

### オプション：Live LLM モード（BYOK・マルチプロバイダ・メモリ保持のみ）

Living Studio の **自身の API キーを入力する方式（BYOK）** モーダルから、以下のプロバイダと任意のモデル ID を選択して実 LLM による `LIVE` モードを利用できます。
- **Google Gemini**（`@google/genai` Function Calling・`thoughtSignature` 保持・推論レベル設定対応）
- **OpenAI 互換エンドポイント**（標準 `fetch` による `/chat/completions` 呼び出し。クラウドおよびセルフホスト API に対応）
- **Anthropic Messages API**（標準 `fetch` を使い、ブラウザからの直接呼び出しに対応）
- **ローカル LLM（Ollama）**（`OLLAMA_ORIGINS` で CORS を許可した `http://localhost:11434/v1` に対し、API キー不要で実行可能）

セキュリティとエラー時の動作ルール：
- API キーは **ブラウザメモリのみ**（React/Zustand state）に保持し、`localStorage`・`sessionStorage`・Cookie・Atrium 側サーバーには一切保存・送信しません。
- キー未入力／認証エラー（`API_KEY_MISSING` / `AUTH_ERROR`）・レート制限（`RATE_LIMIT`）・CORS／通信エラー（`CORS_ERROR` / `NETWORK_ERROR`）時は通知を表示し、`LOCAL` モードへ安全にフォールバックします。
- **セキュリティ警告**: 公開・静的ホスティング（GitHub Pages / Cloudflare Workers・Pages / Netlify / Vercel 等）のビルドでは **`VITE_*` の秘密環境変数を設定しないでください**。Vite がクライアント側 JS に値を埋め込みます。

---

## スタンドアロン・ワークスペースパッケージ（v0.2・npm 公開準備中）

決定論的な System 1 コアは、UI・DOM・ブラウザ API・LLM SDK 依存ゼロの独立ワークスペースパッケージとして切り出しています。

- [`packages/protocol`](./packages/protocol)（`@atrium-protocol/protocol`）: ランタイム依存ゼロ。型定義・定数・バリデータ（`validateAndNormalizeManifest` / `validateReferenceProfile` / `validateM2MPacket`）およびビルド時に `spec/v0.1/` から同期される JSON Schema を提供。
- [`packages/appliance-sdk`](./packages/appliance-sdk)（`@atrium-protocol/appliance-sdk`）: 依存は `@atrium-protocol/protocol` のみ。`ApplianceNode`・`M2MBus`・`ApplianceManifestRegistry`・プロファイル補助関数・`createBuiltinManifests(profile)` を提供。

> **公開ステータスについて**: 両パッケージは `npm pack --dry-run` によるパッケージ構成検証まで完了していますが、パブリック npm レジストリへの実公開はスコープ空き状況の最終確認後に行う予定です。現在は本リポジトリ内の npm workspaces から参照・利用できます。

本ワークスペース内での利用例（Node.js ESM・ブラウザ不要）：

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

## Living Studio で検証できる5つの協調パターン

1. **動的電力上限と地域プロファイル切替**: `jp-100v-30a`（3,000W / JPY）・`eu-230v-16a`（3,680W / EUR）・`us-120v-dr`（ハード 4,800W / DR 3,600W / USD）を画面上部から切り替えられます。稼働中に電力上限を下げると、途中で止められない工程を保護しつつ、優先度の低い家電から自動で抑制します（`BUDGET_DROP_CURTAILMENT`）。
2. **起動前の物理作業と待機**: 食材のセットなど事前作業が必要な家電は、未準備の間は起動要求を断り（`NACK: PREP_REQUIRED`）、ロボットの作業完了後（`ROBOT_PREP_COMPLETED`）に起動します。
3. **予定変更時の安全な拒否**: 沸騰や蒸らし中など途中で止められない工程ではキャンセルを拒否し（`NACK: PHYSICAL_LOCK`）、完了後の処理予定（`COOKING_COMPLETED` 監視）へ切り替えます。
4. **障害物の位置共有と再清掃**: 床に障害物を置くと、ロボット掃除機がその位置を共有して迂回し、家庭用ロボットの回収後に未清掃エリアへ戻ります（Stigmergy: `OBSTACLE_FOUND` → `RESUMING_UNCLEANED_AREA`）。
5. **在庫編集とカスタム家電の追加**: 認識手段（カメラ映像・重量センサー・RFID・購買履歴・複合方式）付きの食品在庫を編集できるほか、機能仕様 JSON（`SDK_MANIFEST`）から新しい家電を間取り図・接続図へ追加できます。

---

## グローバル仕様とリファレンス・プロファイル

地域ごとの電圧・通貨・契約電力上限はプロトコルコアから分離し、[`spec/v0.1/profile.schema.json`](./spec/v0.1/profile.schema.json) でスキーマ検証しています。

- [`profiles/jp-100v-30a/profile.json`](./profiles/jp-100v-30a/profile.json)（既定）: `100V / 30A = 3,000W`（`static_contract`, `JPY`）— 電力上限超過を防ぐ自動待機・抑制の検証用。
- [`profiles/eu-230v-16a/profile.json`](./profiles/eu-230v-16a/profile.json): `230V / 16A = 3,680W`（`static_contract`, `EUR`）— 欧州の単相住宅回路向け。
- [`profiles/us-120v-dr/profile.json`](./profiles/us-120v-dr/profile.json): `120V / 40A`（ハード上限 `4,800W` / 有効な `demand_response` 上限 `3,600W`, `USD`）— ハード上限以下での動的電力予算制御の検証用。
- 利用可能な電力上限（`available_power_budget_w`）は契約ブレーカー上限（`breaker_hard_limit_w`）の範囲で動的に変動するモデルで、太陽光 PV・蓄電池・動的料金・デマンドレスポンス等を扱える設計です。

---

## 設計前提とスコープ外（Non-Goals）

### 設計前提
- **サイレント・バトラー**: 確認ダイアログや能動的な通知を出さない方針です。明示的な質問時のみ、確認質問を含まない事実を返します。
- **汎用ロボット**: 1 台の家庭用ロボットが家電と協調して物理作業を行う前提です。
- **リアルタイム在庫**: 手段（ビジョン AI・重量センサー・RFID・購買履歴・マルチモーダル）を問わず、正確な食品在庫を単一スキーマで扱う前提です。

### スコープ外（v0.1）
- ロボットの低レベル動作計画・マニピュレーション制御
- Matter の置き換え（下位レイヤーとして連携する設計）
- 各家電への LLM 搭載（LLM は System 2 のみ、System 1 はルールベース）
- ハードウェアのブレーカー・温度ヒューズ・安全インターロックの代替（詳細は [SECURITY.md](./SECURITY.md)／[日本語](./SECURITY.ja.md)）

---

## エコシステムツール群（v0.3 — 適合性テスト・ベンチマーク・MCP サーバー・組み込み C11）

Atrium v0.3 では、サードパーティの検証・計測・外部エージェント連携・マイコン組み込みに向けた 4 つのツール群を追加しています。

- **自動適合性テストスイート**（[`packages/conformance`](./packages/conformance) / [ガイド](./docs/conformance.ja.md)）: `SDK_MANIFEST` や非同期カスタムアダプターを `C1`〜`C7` で自動検証（`npm run conformance`）。サンプルマニフェスト [`examples/conformance/sample-countertop-oven.manifest.json`](./examples/conformance/sample-countertop-oven.manifest.json) 同梱。
- **マルチプロバイダ・ベンチマーク**（[`packages/benchmark`](./packages/benchmark) / [レポート＆ガイド](./docs/benchmarks.ja.md)）: 全 6 シナリオ（`B1`〜`B6`）× 3 地域プロファイルをヘッドレス・DOM 非依存で計測（`npm run benchmark`）。決定論的 CI ベースライン（`local` / `mock-llm`）と任意の実 LLM 計測を明確に分離。
- **標準 MCP サーバー**（[`packages/mcp-server`](./packages/mcp-server) / [ガイド](./docs/mcp-server.ja.md)）: 外部依存ゼロの改行区切り JSON-RPC 2.0 over stdio 実装。単一ゲート M2M Bus を 8 ツール・3 静的リソース・リソーステンプレート（`atrium://appliances/{applianceId}/manifest`）・プロンプトとして公開。
- **組み込み向け軽量 C11 移植版**（[`ports/embedded-c`](./ports/embedded-c)）: `malloc` ゼロ・厳格 ISO C11 の System 1 リファレンス実装（`sizeof(atrium_node_t) = 32 B`, `sizeof(atrium_bus_t) = 144 B`）。切り詰め検知付き JSON シリアライザとクロス言語 `C1`〜`C7` 適合性テストを実装（`npm run test:embedded`）。

---

## リポジトリ構成

- [`spec/v0.1/protocol.md`](./spec/v0.1/protocol.md) — v0.1 プロトコル仕様書（英語）
- [`spec/v0.1/manifest.schema.json`](./spec/v0.1/manifest.schema.json)・[`packet.schema.json`](./spec/v0.1/packet.schema.json)・[`profile.schema.json`](./spec/v0.1/profile.schema.json) — JSON Schema（Draft 2020-12）
- [`packages/protocol/`](./packages/protocol) — ランタイム依存ゼロの型・バリデータ・同期済み JSON Schema
- [`packages/appliance-sdk/`](./packages/appliance-sdk) — UI 非依存の System 1 `ApplianceNode`・`M2MBus`・プロファイル対応マニフェスト
- [`packages/conformance/`](./packages/conformance) — 自動適合性テストスイートおよび CLI（`atrium-conformance`）
- [`packages/benchmark/`](./packages/benchmark) — 再現可能なマルチプロバイダ・オーケストレーション・ベンチマーク（`atrium-benchmark`）
- [`packages/mcp-server/`](./packages/mcp-server) — 外部依存ゼロの標準 MCP stdio サーバー（`atrium-mcp-server`）
- [`ports/embedded-c/`](./ports/embedded-c) — `malloc` ゼロの ISO C11 System 1 SDK リファレンス移植版・適合性ブリッジ
- [`examples/conformance/`](./examples/conformance) — サードパーティ向けサンプル `SDK_MANIFEST`
- [`profiles/`](./profiles) — 地域リファレンスプロファイル（`jp-100v-30a`, `eu-230v-16a`, `us-120v-dr`）
- [`simulator/`](./simulator) — Atrium Living Studio Web リファレンス・シミュレーターおよびマルチプロバイダ Host AI アダプター
- [`docs/`](./docs/roadmap.ja.md) — ロードマップ、[適合性テストガイド](./docs/conformance.ja.md)、[ベンチマークガイド](./docs/benchmarks.ja.md)、[MCP サーバーガイド](./docs/mcp-server.ja.md)
- [`CONTRIBUTING.md`](./CONTRIBUTING.md)・[`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) — コントリビュート用ガイド・行動規範

---

## ロードマップ概要

- **Phase 1（v0.1・完了）**: 仕様書・マニフェスト JSON Schema・`jp-100v-30a` プロファイル・CI・**Atrium Living Studio** リファレンス・シミュレーター。
- **Phase 2（v0.2・ワークスペース実装完了／npm 公開準備完了）**: `packages/protocol` / `packages/appliance-sdk` の独立、欧州・北米プロファイル追加、マルチプロバイダ Host AI アダプター、パケット・プロファイル JSON Schema、コントリビュート用ガイド・行動規範。
- **Phase 3（v0.3・ワークスペース実装＆検証完了）**: 自動適合性テストスイート（`@atrium-protocol/conformance`）、再現可能なマルチプロバイダ・ベンチマーク（`@atrium-protocol/benchmark`）、標準 MCP stdio サーバー（`@atrium-protocol/mcp-server`）、クロス言語検証済みの ISO C11 組み込みリファレンス実装（`ports/embedded-c/`）。
- **Phase 4（v1.0・予定）**: Matter Compatibility Proxy、Native SDK ハードウェア試作、実機ロボット安全インターロック検証。

完了条件（Exit Criteria）を含む詳細は [`docs/roadmap.md`](./docs/roadmap.md)（[日本語](./docs/roadmap.ja.md)）を参照してください。

---

## ライセンス・商標・セキュリティ

- **Apache License, Version 2.0**（[LICENSE](./LICENSE) / [NOTICE](./NOTICE) を参照）。
- Apache 2.0 第6条に基づき、本ライセンスは「Atrium」の商標権を許諾しません。公式互換を称するには適合性検証が必要です。
- 電気安全免責・脆弱性報告手順: [SECURITY.md](./SECURITY.md)（[日本語](./SECURITY.ja.md)）。
