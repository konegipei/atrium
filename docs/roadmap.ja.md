# Atrium ロードマップ

[English](./roadmap.md) | **日本語**

このロードマップは、固定のカレンダー日程や外部のマイナー仕様バージョンに依存せず、**機能（capabilities）と完了条件（exit criteria）** に基づいて Atrium の進化を追跡するものです。

---

## Phase 1 (v0.1 Soft Launch) — 仕様策定と Living Studio リファレンス・シミュレーター

**目標**: Apache License 2.0 のもとで、オープンかつ最小限のプロトコル仕様と、インタラクティブ・バイリンガル・APIキー不要のリファレンス・シミュレーターを公開する。

- **スコープ**
  - 法務・セキュリティ基盤（`LICENSE`、`NOTICE`、`SECURITY.md`）および自動 CI（`tsc`、ユニットテスト、プロダクションビルド）。
  - コアプロトコル仕様（`spec/v0.1/protocol.md`）およびマニフェストスキーマ（`spec/v0.1/manifest.schema.json`）。モダリティに依存しない自動リアルタイム在庫センシング、`curtailment_priority` / `BUDGET_DROP_CURTAILMENT`、`PREP_REQUIRED`、`robot_charging_dock` カテゴリ定義を含む。
  - 動的電力予算モデル（デフォルト 3,000W）で駆動する、分離された地域別ストレステスト用プロファイル（`profiles/jp-100v-30a/profile.json`）。
  - デモメディア（`docs/media/`）を含むバイリンガルドキュメント（`README.md` / `README.ja.md`）。
  - UI 非依存の純粋な TypeScript コア（`simulator/src/core/`）上に構築された **Atrium Living Studio** リファレンス・シミュレーター:
    - 完全な `JA | EN` バイリンガル UI およびロケール対応の System 2 出力。
    - 全11種の組み込み家電（ロボット充電ドック `butler-dock-01` および SLAM 掃除機 Stigmergy を含む）を網羅するインタラクティブな 2.5D アイソメトリック間取り図、ならびに切替式 `@xyflow/react` トポロジーView（`Native SDK` / `Matter Proxy` / `Charging Dock`）。
    - インタラクティブな動的電力上限スライダー（`1,500W–3,000W`）およびライブ・カオスインジェクション制御。
    - モダリティに依存しないリアルタイム在庫 CRUD、家庭内 MCP コンテキスト編集、およびライブでのカスタム `SDK_MANIFEST` プラグイン登録。
    - APIキー不要のローカル制約プランナー（`LOCAL`）に加え、ブラウザメモリ限定・オプションの BYOK `LIVE` モード。
- **完了条件**
  - APIキー不要でローカル実行できる（`npm test`、`npm run build`、`npm run dev` が正常に成功する）。
  - 英語のみ・日本語のみのユーザーがいずれもコア協調シナリオをエンドツーエンドで実行できる。
  - リリースゲート 1〜4（プライバシー・法務衛生、仕様とコードの整合、デモメディアを含む30秒オンボーディング、公開スキャンでのヒットゼロ）を通過する。
  - クリーンな履歴のパブリックリポジトリとして公開されている。

---

## Phase 2 (v0.2 Global & Standalone SDK) — パッケージ分離とマルチプロファイル・エコシステム

**目標**: 決定論的 System 1 SDK をスタンドアロンパッケージとして切り出し、地域プロファイルを拡充し、より幅広い国際的採用に向けてマルチプロバイダのホスト AI アダプターを追加する。

**ステータス**: ワークスペース実装・各種自動検証まで完了（パブリック npm レジストリ公開はスコープ空き状況の最終確認後に実施予定）。

- **スコープ**
  - 決定論的 System 1 コアをスタンドアロンのワークスペースパッケージ（[`packages/protocol`](../packages/protocol) および [`packages/appliance-sdk`](../packages/appliance-sdk)）として抽出し、UI・ブラウザ・LLM SDK 依存ゼロでビルド・テスト・`npm pack --dry-run` を検証（npm 公開準備完了）。
  - デフォルトの [`profiles/jp-100v-30a/profile.json`](../profiles/jp-100v-30a/profile.json) に加え、海外地域の参照プロファイル（[`profiles/eu-230v-16a/profile.json`](../profiles/eu-230v-16a/profile.json) / [`profiles/us-120v-dr/profile.json`](../profiles/us-120v-dr/profile.json)）と Living Studio のライブ切替を追加。
  - 外部 SDK 追加ゼロのマルチプロバイダ Host AI アダプター層（`simulator/src/core/ai/`）を実装し、Google Gemini・OpenAI 互換・Anthropic Messages API・ローカル Ollama（API キー不要）を共通インターフェース（`HostAiProviderAdapter` + `ToolCallingOrchestrator`）および自動 `LOCAL` フォールバック上で動作対応。
  - リポジトリガバナンス（[`CONTRIBUTING.md`](../CONTRIBUTING.md)、[`CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md)、PR/Issue テンプレート）および追加の JSON Schema Draft 2020-12（[`spec/v0.1/packet.schema.json`](../spec/v0.1/packet.schema.json) / [`spec/v0.1/profile.schema.json`](../spec/v0.1/profile.schema.json)）を整備。
- **完了条件**
  - スタンドアロン SDK パッケージが UI・ブラウザ依存ゼロでビルド・テスト・`npm pack --dry-run` を通過する（*ワークスペース検証済み。npm レジストリ実公開はスコープ最終確認後に実施*）。
  - 少なくとも2つの地域参照プロファイルが自動テストで検証されている（*3 プロファイル検証済み: `jp-100v-30a`, `eu-230v-16a`, `us-120v-dr`*）。
  - 複数のホスト AI プロバイダが共通オーケストレーターのアダプターインターフェース上で動作する（*Gemini / OpenAI 互換 / Ollama / Anthropic で検証済み*）。
  - 幅広い国際ローンチの準備が整っている。

---

## Phase 3 (v0.3 Ecosystem Tooling) — 適合性テストとベンチマーク

**目標**: サードパーティの家電・ロボット・ゲートウェイ開発者が Atrium 実装を客観的に検証・ベンチマークできるようにする。

- **スコープ**
  - サードパーティ製家電ノード向けの自動適合性テストスイート（`SDK_MANIFEST` の妥当性、`NACK: PHYSICAL_LOCK` の強制、`FAST_GATE_REFLEX` のアドミッション安全性）。
  - 再現可能なマルチプロバイダ・オーケストレーションのベンチマーク（ブレーカー超過防止、拒否後の回復率、協調レイテンシ）。
  - Atrium M2M Bus を外部エージェントエコシステムへ公開する標準 MCP サーバー。
  - 組み込み環境をターゲットとした軽量 System 1 SDK リファレンス移植版。
- **完了条件**
  - サードパーティが適合性テストスイートを用いてカスタム仮想家電ノードを自動検証できる。
  - 再現可能なベンチマーク指標がリポジトリドキュメントに公開されている。

---

## Phase 4 (v1.0 Real-World Bridge) — 標準規格連携と実機ハードウェア検証

**目標**: Atrium を仮想シミュレーションから実際のスマートホーム・プロトコルおよび物理的な安全重要環境へ橋渡しする。

- **スコープ**
  - **Matter Compatibility Proxy**: 既存の Matter 家電をエッジ側アドミッション制御と疑似ロック保護でラップするエッジゲートウェイ・アダプター。
  - **Native Atrium SDK** ハードウェアプロトタイプ: 家電マイコン上で決定論的ガードを直接実行。
  - 物理ロボット制御層との安全インターロック検証。
- **完了条件**
  - 事前電力配分と反射ブレーキが Matter およびスマートメーターのテスト環境で検証されている。
