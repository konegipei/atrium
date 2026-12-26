# Atrium MCP サーバー（`@atrium-protocol/mcp-server`）

[English](./mcp-server.md) | **日本語**

`@atrium-protocol/mcp-server` は、Atrium の System 1 M2M Bus を標準の **Model Context Protocol（MCP）**（stdio トランスポート）として外部の AI エージェントや開発ツールへ公開するサーバーです。

---

## プロトコル・トランスポート仕様

- **外部依存ゼロ**: Node.js 20+、`@atrium-protocol/protocol`、`@atrium-protocol/appliance-sdk` のみで動作します。
- **MCP over stdio 厳密準拠**: `Content-Length` ヘッダを使わない 1 行 1 メッセージの改行区切り UTF-8 JSON-RPC 2.0 形式で通信します。`stdout` には JSON-RPC 応答のみを出力し、診断ログ（`--verbose`）やエラーはすべて `stderr` に出します。
- **バージョンネゴシエーション**: `initialize` 時に `2025-11-25` / `2025-06-18` / `2025-03-26` / `2024-11-05` をサポートします（未対応バージョン時は `2025-11-25` を返却）。
- **通知と疎通確認**: `id` を持たない通知（`notifications/initialized` 等）には応答を返さず、`ping` には `{}` で応答します。
- **単一ゲートと入力検証**: すべての機器制御コマンドは必ず `M2MBus.dispatchCommand()` を経由します。電力予算（`[500, breaker_hard_limit_w]` の有限値）・時間進行（`(0, 86400]` の有限値）・`SDK_MANIFEST` 検証・登録ノード数上限（32）を厳密にチェックします。

---

## 公開している MCP インターフェース

### Tools（8 種）

| ツール名 | 役割 |
| :--- | :--- |
| `atrium_inspect_bus` | 有効なプロファイル・電力予算・総消費電力・ノード数・全家電スナップショットを取得。 |
| `atrium_get_manifest` | 指定した `appliance_id` の `SDK_MANIFEST` JSON を取得。 |
| `atrium_send_command` | 単一ゲート `M2MBus.dispatchCommand()` 経由で機器を制御し、`ACK` / `NACK`（`PHYSICAL_LOCK` / `PREP_REQUIRED` / `INVALID_MODE`） / `HOLD`（`HOLD_FOR_BUDGET`）を返却。 |
| `atrium_set_power_budget` | `available_power_budget_w` を更新し、ロック中ノードを保護しながら優先度順の `BUDGET_DROP_CURTAILMENT` を実行。 |
| `atrium_mark_prep_ready` | 物理段取り完了状態（`prepReady`）を更新し、`ROBOT_PREP_COMPLETED` / `PREP_RESET` を配信。 |
| `atrium_advance_time` | シミュレーション時間を秒単位で進め、`M2MBus.tickAll()` によるフェーズ遷移と Fast Gate 判定を実行。 |
| `atrium_register_manifest` | カスタム `SDK_MANIFEST` JSON を検証してライブ登録（最大 32 ノード）。 |
| `atrium_switch_profile` | 地域プロファイル（`jp-100v-30a`・`eu-230v-16a`・`us-120v-dr`）を切り替えてバスを再初期化。 |

### 静的 Resources（`resources/list`）

- `atrium://bus/status`（`application/json`）
- `atrium://bus/packets`（`application/json`）
- `atrium://profiles`（`application/json`）

### Resource Templates（`resources/templates/list`）

- `atrium://appliances/{applianceId}/manifest`（`application/json`）

### Prompts（`prompts/list` / `prompts/get`）

- `silent_butler_system_prompt`（任意引数: `locale` = `"en"` | `"ja"`）

---

## 起動方法と MCP クライアント接続例

最初にリポジトリルートでビルドを実行します。

```bash
npm run build
```

stdio サーバーとして直接起動する場合：

```bash
node packages/mcp-server/dist/cli.js --profile jp-100v-30a
```

利用可能な CLI オプション：
- `--profile <id>`: 初期地域プロファイル（`jp-100v-30a` / `eu-230v-16a` / `us-120v-dr`）
- `--budget-w <watts>`: 初期の `available_power_budget_w` 上書き
- `--manifest <path.json>`: 起動時に追加登録するカスタム `SDK_MANIFEST` JSON（複数指定可）
- `--verbose`: 診断ログを `stderr` のみへ出力

MCP クライアント側の設定例：

```json
{
  "mcpServers": {
    "atrium": {
      "command": "node",
      "args": [
        "/absolute/path/to/atrium/packages/mcp-server/dist/cli.js",
        "--profile",
        "jp-100v-30a"
      ]
    }
  }
}
```
