---
name: setup-koma
description: Inspect a local Obsidian Vault and configure, adapt, build, and install Koma (Obsidian productivity dashboard MCP App) for Antigravity or OpenAI Codex on any Mac. Use when setting up Koma on a new machine or adapting it to a different Vault folder structure.
---

# Setup Koma (Obsidian Productivity Dashboard)

このスキルは、現在の Mac の Obsidian Vault と利用中のエージェント環境（**Antigravity** または **OpenAI Codex**）に合わせて **Koma** をセットアップ・調整・検証するための手順書です。

---

## Step 1: 利用環境と対象 Vault の確認

まず以下を確認する（分からない項目はユーザーに短く質問する）。

1. **利用するホスト環境**：
   - **Antigravity**（MCP App プラグイン：`~/.gemini/config/plugins/<pluginId>/`）
   - **Codex Desktop / CLI**（MCP Apps / stdio MCP：`~/.codex/config.toml` または Codex プラグイン）
2. **Obsidian Vault のパス**（`vaultPath`）
3. **Git リポジトリ群の親フォルダ**（`sourcePath`。Worktrees 管理を使わない場合は空文字 `""`）
4. **表示名 / プラグイン ID**（既定：`title: "Koma"`, `pluginId: "koma"`）

---

## Step 2: 実 Vault の構成をスキャン

`vaultPath` が分かったら、推測せず実際のディレクトリと直近ノートを確認する。

1. **トップレベル＆2階層目のフォルダ構成**を確認し、以下に該当するパスを特定する：
   - `dailyDir`（Daily Note の親フォルダ。直下フラットでも `YYYY/MM/YYYY-MM-DD.md` のような年・月サブフォルダ分けでも自動対応）
   - `dailyFormat`（任意。空文字 `""` にすると `.obsidian/daily-notes.json` や Periodic Notes の `format` を自動検出し、無ければ `YYYY-MM-DD`。明示指定例：`"YYYY/MM/YYYY-MM-DD"`）
   - `projectsDir`（プロジェクトノート群のフォルダ）
   - `ideasDir`（アイデアノート用フォルダ。`projectsDir` 配下でも Vault 直下でも可）
   - `templateDir`（テンプレートフォルダ。任意・不要なら `""`）
   - `guideFile`（設計方針・運用ガイド MD。無ければ `""`）
2. **Thino (`obsidian-memos`) 設定**：
   - `<vaultPath>/.obsidian/plugins/obsidian-memos/data.json` があれば `ProcessEntriesBelow` を確認する（`koma.config.json` で `timelineHeading: ""` にしておけば実行時に自動検出される。Thino 未導入の場合は `timelineHeading` を明示指定すること）。
3. **直近の Daily Note（2〜3件）** を確認：
   - タイムブロックの書式（`#schedule` 等）
   - 作業ログ・会議メモのタグや書式（`#実績`, `#meeting` 等の `activityTags`、Teams 要約の箇条書き構造）
   - アイデアメモのタグ（`#idea` 等）
   - Obsidian Tasks の日付絵文字（`⏳` / `📅` / `✅`）
4. **プロジェクトフォルダの構成パターン**を確認：
   - **Pattern A（標準 / Folder Note 型）**：`<projectsDir>/<Project>/<Project>.md` → そのまま動作
   - **Pattern B（フラット型）**：`<projectsDir>/<Project>.md`（サブフォルダなし）→ Step 3 で `vault.ts` を調整
   - **Pattern C（別名代表ノート型）**：`<projectsDir>/<Project>/index.md` や `README.md` → Step 3 で `vault.ts` を調整
   - **Pattern D（多階層 / PARA / プロジェクトフォルダなし）**：複数ルートや Vault 全体スキャンが必要 → Step 3 で方針をユーザーに確認し `vault.ts` を調整

---

## Step 3: `koma.config.json` 作成と必要に応じたコード調整

1. `koma.config.example.json` をコピーしてリポジトリ直下に `koma.config.json`（`.gitignore` 対象）を作成し、Step 2 の調査結果を反映する。
   - 必須項目（`pluginId` / `title` / `vaultPath` / `projectsDir` / `dailyDir` / `ideasDir`）や指定パスが欠落・不存在の場合は Fail Fast でエラーになるため、漏れなく設定する。
2. Step 2 で **標準と異なる構成** が見つかった場合のみ、必要最小限で以下を調整する：
   - プロジェクト検出：`src/lib/vault.ts` の `listProjectDirs()` と `getVaultState()`
   - 会議メモ／作業ログの抽出：`src/lib/vault.ts` の `parseActivityLogs()`（例：Teams 要約の見出し構造や別タグ形式）
   - タスク収集範囲：`src/lib/vault.ts` の `getVaultState()`（`DEV_ROOT` 以外のフォルダも含めたい場合）
3. 依存導入と型チェックを実行する：
   ```bash
   npm install
   npm run typecheck
   ```

---

## Step 4: ホスト別のビルド＆インストール

### Route A: Antigravity で使う場合（ネイティブ MCP App プラグイン）

1. ワンコマンドでビルド＆インストールする：
   ```bash
   npm run install:plugin
   ```
   - `~/.gemini/config/plugins/<pluginId>/` に `dist/{app.html,mcp-server.mjs}`、`plugin.json`、`mcp_config.json`（安定 `node` パス自動解決）、`koma.config.json`、`assets/logo.svg`、`rules/AGENTS.md`（未作成時のみ）が生成される。
2. Antigravity の **Plugins Manager** で有効化する（既存更新時は MCP サーバーを再読み込み）。
3. サイドペインの `+` または左サイドバーから `open_studio` が開くことを確認する。

### Route B: OpenAI Codex（Desktop / CLI）で使う場合

**前提**：
- **MCP Apps の標準仕様（`_meta.ui.resourceUri` + `@modelcontextprotocol/ext-apps` の `ui/*` postMessage JSON-RPC）と stdio MCP サーバー本体は Codex でも共通で動く**。
- `_meta["com.google.antigravity/ui"]` 等の Antigravity 固有拡張キーは Codex 側では無視されるため、必要に応じて OpenAI/Codex 側の拡張メタデータ（`availableDisplayModes` / `openai/ui` 等）を実機 Codex のバージョンに合わせて確認・併記する。

導入手順：
1. まず成果物をビルドする：
   ```bash
   npm run install:plugin
   ```
2. Codex に stdio MCP サーバーとして登録する（CLI 例）：
   ```bash
   codex mcp add <pluginId> -- <stable-node-path> ~/.gemini/config/plugins/<pluginId>/dist/mcp-server.mjs
   ```
   または `~/.codex/config.toml` に `[mcp_servers.<pluginId>]` を追記する（`env` に `KOMA_CONFIG_PATH` を明示してもよい）。
3. **Codex Desktop で UI パネルを出す場合の調整ポイント**：
   - まず Codex Desktop から `open_studio` を呼び出して表示と `displayMode`（`inline` / `fullscreen` / `pip`）の挙動を確認する。
   - `app.sendMessage` の `_meta["com.google.antigravity/message"]` がエラーになる場合は、標準パラメータのみへ整える。
4. **Codex CLI のみ（GUI なし）** の場合：
   - MCP ツール（`open_studio` のテキストサマリー、`get_recent_activity`、`save_worktree_summary`）はそのまま使える。

---

## Step 5: 動作検証（必須）

完了報告の前に、生成された `mcp-server.mjs` を直接 stdio で叩いて、実 Vault のデータが正しく読めることを必ず確認する：

- `initialize` → `tools/call`（`studio_get_state`）を実行し、以下を検証する：
  - `studioConfig.timelineHeading` が実 Vault の Thino 見出しと一致しているか
  - `vault.projects` に期待通りのプロジェクトが並んでいるか
  - `vault.todayTasks` / `vault.scheduleBlocks` / `vault.daily.activityLogs` が正しく抽出されているか
  - `sourcePath` や `guideFile` が空のとき `hasSourcePath: false` / `guideFile: ""` になっているか

確認が通ったら、設定内容・変更箇所・起動方法をユーザーへ簡潔に報告して完了とする。
