# Koma — Obsidian Productivity Dashboard (MCP App)

> 時間の「コマ（タイムブロック）」とタスクを進める「駒」を、AI の横でひとつに見渡す Obsidian コックピット。

Obsidian Vault を単一データソースとして、**Day Plan（タスク＋予定＆実績カレンダー）**、**Thino タイムライン（作業実績・会議メモ・アイデア受信箱）**、**プロジェクト管理＆Git Worktrees** を AI エージェント（Antigravity / OpenAI Codex 等）の画面内でそのまま操作できる **MCP App プラグイン** です。

常駐 Web サーバーや外部 AI API キーを必要とせず、単一 HTML バンドル（`dist/app.html`）＋ stdio MCP サーバー（`dist/mcp-server.mjs`）だけで動作します。個人用 Vault でも仕事用 Vault でも、`koma.config.json` を差し替えるだけで同じコードベースを運用できます。

---

## 主な機能

### Home（Day Plan コックピット）
- **Header Summary & Milestones & Now バー**：時間帯アイコン付き挨拶・SVG 達成リング・DaisyUI Stats・進行中タスクのピン留めバーに加え、各プロジェクトの直近アクティブ **Milestones（1 プロジェクト 1 件・進捗バー・期日・残日数）** を俯瞰表示（常に現在基準固定）。ライト（`pastel`）／ダーク（`sunset`）テーマはホスト設定へ自動追従＋手動トグル切替対応
- **Tasks（Today / Upcoming / Backlog）**：
  - `Today` タブでは `Overdue` を上部に自動強調し、当日完了済み（`Completed Today`）は下部に区切り線＋取り消し線で表示
  - ステータス巡回（`[ ]` → `[/]` → `[x] ✅ YYYY-MM-DD`）、`Waiting` 切替（`[?]`・砂時計アイコン）、`+ Today` 切替、時間割ブロック追加（30m / 60m / 90m）、`▶︎ Play`（Now ピン留め）に対応
- **日別タイムラインカード（日付タブ → Schedule ＋ Activity Log）**：
  - Tasks の下に `‹` `[ Today · M/D ]` `›` の凸タブ（`tabs-lifted`）を配置し、配下の **Schedule** と **Activity Log** を選択日で一体切替
  - **Schedule（FullCalendar 予実重ね表示）**：07:00–23:00 の時間軸に **予定（Plan / `#schedule`）** と **実績・会議（Actual / `#実績`・`#meeting` 等）** を重ねて表示。予定の D&D 移動・リサイズ・完了トグル・削除を選択日の Daily Note へ書き戻し、実績クリックで該当プロジェクトの `Activity Log` へ自動ジャンプ
  - **Activity Log**：選択日の Thino 見出し配下から `DONE` / `NEXT` や会議メモを時系列カード表示。`Resume` で `NEXT` の続きを会話へ渡して即再開

### Ideas & Projects
- **Ideas**：Daily Note の `#idea` 受信箱を新規構想ノートや既存プロジェクトのアイデア／タスクへ 1 クリック昇格（元行は `#idea-moved` に更新）
- **Projects**：プロジェクトカード一覧＋詳細画面（タスク絞込・過去日横断の Activity Log・アイデアメモ・設計／計画ノート一覧）
- **内蔵 Markdown リーダー＆行ブロック添付**：ノート本文をモーダル内（`marked` + `DOMPurify`）で閲覧。見出し・段落ブロック（元ファイルの行番号 `L14-L19` 付き）やノート全体をタップするだけで `updateModelContext` 経由でチャット入力欄へピル添付
- **Git Worktrees 統合（任意・`sourcePath` 設定時のみ表示）**：
  - プロジェクト Frontmatter の `repos:`（未指定時は名前一致）で Worktree を自動紐付け、30日以上未更新は `Stale Xd` 表示
  - `+ New` で `main/` から同階層へ Worktree 作成＆タスク紐付け（`%% wt:<name> %%`）、`Start` で作業開始、`Analyze` / `Analyze all` から AI 棚卸し結果を `save_worktree_summary` でカードへ永続表示

### 耐性・セキュリティ設計
- **iCloud Drive dataless 耐性**：未ダウンロードファイル（`size > 0 && blocks === 0`）をブロックせずスキップ
- **パストラバーサル防止**：全読み書きで `vaultPath` 配下であることを検証
- **柔軟な表示制御**：`sourcePath: ""` なら Worktrees UI を、`guideFile: ""` なら Policy / Guide ボタンを自動非表示

---

## セットアップ（新しい Mac での導入手順）

### おすすめ：AI エージェントに任せる（Antigravity / Codex 両対応）

このリポジトリには [.agents/skills/setup-koma/SKILL.md](.agents/skills/setup-koma/SKILL.md) が同梱されています。
新しい Mac で clone してリポジトリを開き、Antigravity または Codex に次のように伝えてください：

> 「`setup-koma` スキルを使って、この Mac の Obsidian Vault 用に Koma をセットアップして」

実際の Vault 構成（フォルダ階層・Thino 設定・会議メモの書式）をスキャンした上で、`koma.config.json` の生成・必要に応じた差分調整・ビルド＆インストール・stdio 疎通確認まで進めてくれます。

### 手動セットアップ

```bash
git clone <repo-url> koma
cd koma
npm install
cp koma.config.example.json koma.config.json
# koma.config.json を対象 Vault に合わせて編集
npm run install:plugin
```

`npm run install:plugin` で以下が `~/.gemini/config/plugins/<pluginId>/` へ自動生成されます：

- `dist/app.html`（単一 HTML バンドルの MCP App UI）
- `dist/mcp-server.mjs`（stdio MCP サーバー本体）
- `plugin.json` / `mcp_config.json`（現在マシンの安定 `node` パスを自動解決）
- `koma.config.json`（実行時設定コピー）
- `assets/logo.svg`
- `rules/AGENTS.md`（初回のみ自動生成。既存ルールがある場合は保持、`--overwrite-rules` で再生成可）

Antigravity の **Plugins Manager** で有効化すれば、サイドペインの `+` や左サイドバーから開けます。Codex で使う場合は `codex mcp add`（または `~/.codex/config.toml`）へ `dist/mcp-server.mjs` を登録してください。

---

## `koma.config.json` リファレンス

`koma.config.json` は `.gitignore` 対象です。環境変数でも上書きできます。
**設定漏れ防止（Fail Fast）**：`koma.config.json` 未作成・必須項目（`pluginId` / `title` / `vaultPath` / `projectsDir` / `dailyDir` / `ideasDir`）の欠落・指定パスの不存在・Thino 未導入かつ `timelineHeading` 空欄の場合はサイレント動作せず即エラーで停止します。

| キー | 例 | 必須 | 説明 |
|---|---|---|---|
| `pluginId` | `"koma"` | 必須 | プラグイン／MCP サーバー ID（`~/.gemini/config/plugins/<pluginId>` に配置） |
| `title` | `"Koma"` | 必須 | UI ヘッダー・サイドバーに表示する名前 |
| `vaultPath` | `"~/Obsidian/Work"` | 必須 | Obsidian Vault のルートパス（`~` 展開対応） |
| `projectsDir` | `"Projects"` | 必須 | プロジェクトフォルダの Vault 相対パス |
| `dailyDir` | `"Daily"` | 必須 | Daily Note の親フォルダ（フラット構成・年/月サブフォルダ構成どちらも再帰スキャン対応） |
| `dailyFormat` | `""` | 任意 | 新規作成時のパス書式（例: `"YYYY/MM/YYYY-MM-DD"`）。**空文字にすると `.obsidian/daily-notes.json` / Periodic Notes の `format` を自動検出**（未設定時は `"YYYY-MM-DD"`） |
| `ideasDir` | `"Ideas"` | 必須 | アイデアノートフォルダの Vault 相対パス（`projectsDir` 配下でも Vault 直下でも可） |
| `sourcePath` | `"~/Documents/source"` | 任意 | Git リポジトリ群の親フォルダ。空文字 `""` で Worktrees UI を非表示 |
| `templateDir` | `"Templates"` | 任意 | `Daily.md` / `Idea.md` テンプレートフォルダの Vault 相対パス |
| `guideFile` | `""` | 任意 | 設計ガイド／ポリシー MD の Vault 相対パス。空文字 `""` で Policy ボタンを非表示 |
| `timelineHeading` | `""` | 条件付必須 | Thino 見出し（例: `"# Timeline"`）。**空文字にすると `.obsidian/plugins/obsidian-memos/data.json` の `ProcessEntriesBelow` を自動検出** |
| `activityTags` | `["実績", "meeting"]` | 任意 | Activity Log とカレンダー実績枠に表示する Thino タグ一覧 |
| `scheduleTag` | `"schedule"` | 任意 | タイムブロック予定に使うタグ |
| `ideaTag` | `"idea"` | 任意 | Daily Inbox のアイデアに使うタグ |

---

## 対応する Obsidian / Thino 記法

- **マイルストーン（プロジェクトノート内見出し）**：`## 🎯 v1.0 リリース 📅 2027-01-15`（配下のタスクから進捗率・残日数を自動集計）
- **タスク（Obsidian Tasks 互換）**：`- [ ] 内容 ⏳ YYYY-MM-DD 📅 YYYY-MM-DD`（`[/]` 進行中、`[?]` 待ち／Waiting、`[x] ✅ YYYY-MM-DD` 完了）
- **予定タイムブロック（Daily 最下部の Thino 見出し配下）**：`- [ ] 10:00-11:00 作業内容 #schedule`
- **作業ログ・会議メモ（Daily 最下部の Thino 見出し配下）**：
  ```markdown
  - 14:00-15:00 #meeting #ProjectA 週次定例
    - ✅ DONE
      - 決定事項や実施内容
    - ➡️ NEXT
      - 再開1手目のしおり（予定時刻は書かず、`#schedule` 側で管理）
    - ☑️ TODO（任意：新しく発生した宿題がある時だけ。Tasks へ自動連動）
      - [ ] 仕様書を更新する ⏳ 2026-12-29
  ```
  ※ `DONE` / `NEXT` 見出しなしの通常箇条書き（Teams 要約メモ等）もそのままカード表示されます。
- **思いつきメモ**：`- 15:30 アイデア内容 #idea`

---

## アーキテクチャ & 設計

### 全体構成

常駐 HTTP サーバーを持たず、**Vite（`vite-plugin-singlefile`）で 1 ファイル化した UI（`dist/app.html`）** と **esbuild でバンドルした stdio MCP サーバー（`dist/mcp-server.mjs`）** で完結します。すべての Vault 読み書きは MCP サーバー経由で実行されます。

```mermaid
flowchart LR
  subgraph Vault["Obsidian Vault (vaultPath)"]
    Dev["projectsDir / ideasDir"]
    Daily["dailyDir/YYYY-MM-DD.md"]
    Tpl["templateDir / guideFile"]
    Thino[".obsidian/plugins/obsidian-memos/data.json"]
  end

  subgraph Plugin["Installed Plugin (~/.gemini/config/plugins/<pluginId>)"]
    Cfg["koma.config.json"]
    McpSrv["dist/mcp-server.mjs (stdio MCP Server)"]
    McpHtml["dist/app.html (Vite singlefile + ext-apps)"]
    WtNotes["worktree-notes.json"]
  end

  subgraph Host["AI Host (Antigravity / Codex)"]
    AG["MCP Client & UI Host"]
  end

  Cfg --> McpSrv
  Thino --> McpSrv
  Dev <--> McpSrv
  Daily <--> McpSrv
  Tpl --> McpSrv
  WtNotes <--> McpSrv

  McpSrv <-->|"stdio JSON-RPC"| AG
  McpHtml <-->|"postMessage JSON-RPC"| AG
```

### ドメインモデル（オブジェクト指向クラス図）

Koma が扱う概念はすべて Obsidian Markdown（＋軽量メタ JSON）に永続化されるドメインオブジェクトとして整理されています。

```mermaid
classDiagram
  class TaskStatus {
    <<enumeration>>
    todo : "[ ]"
    in_progress : "[/]"
    waiting : "[?]"
    done : "[x]"
    cancelled : "[-]"
  }

  class DailyNote {
    +string date
    +string path
    +string timelineHeading
    +ensureExists()
    +getSchedule()
  }

  class Project {
    +string name
    +string baseNotePath
    +string status
    +string[] repos
    +BulletItem[] ideas
    +matchWorktrees()
    +aggregateLogs()
  }

  class Milestone {
    +string id
    +string title
    +string targetDate
    +number doneCount
    +number openCount
    +number progressPct
    +daysRemaining(today)
    +isCompleted()
  }

  class DailyIdea {
    +string id
    +string date
    +string text
    +promoteToProjectIdea(project)
    +promoteToTask(project)
    +promoteToNewConcept(title)
  }

  class Task {
    +string id
    +string text
    +TaskStatus status
    +string scheduled
    +string due
    +TaskPriority priority
    +cycleStatus()
    +toggleWaiting()
    +toggleToday()
    +pinToNow()
    +timeblock(date, start, end)
  }

  class ScheduleBlock {
    +string id
    +string start
    +string end
    +string title
    +string kind
    +boolean done
    +moveOrResize(start, end)
    +toggleDone()
    +delete()
  }

  class ActivityLog {
    +string id
    +string date
    +string time
    +string kindTag
    +string project
    +string title
    +string[] done
    +string[] next
    +resumeInChat()
    +jumpToProject()
  }

  class Worktree {
    +string repo
    +string path
    +string branch
    +number dirty
    +boolean prunable
    +string summary
    +string nextStep
    +string recommendation
    +createFromMain(name, branch)
    +linkTask(task)
    +saveSummary(summary, nextStep, rec)
    +startSession()
  }

  DailyNote "1" *-- "0..*" ScheduleBlock : contains (#schedule)
  DailyNote "1" *-- "0..*" ActivityLog : contains (activityTags)
  DailyNote "1" *-- "0..*" DailyIdea : contains (#idea)
  Project "1" *-- "0..*" Milestone : defines (## 🎯)
  Milestone "0..1" *-- "0..*" Task : scopes
  Project "1" *-- "0..*" Task : owns
  Project "1" o-- "0..*" ActivityLog : aggregates by tag
  Project "1" o-- "0..*" Worktree : links via repos
  ActivityLog "1" *-- "0..*" Task : spawns (☑️ TODO)
  Worktree "0..1" --> "0..1" Task : focuses (%% wt:name %%)
  Task "0..*" ..> "0..*" ScheduleBlock : projects time onto
  DailyIdea ..> Project : promotes into
  Task --> TaskStatus : has
```

| オブジェクト | 実体（永続化先） | 責務・不変条件（Invariants） |
|---|---|---|
| **DailyNote** | `dailyDir/YYYY-MM-DD.md` | 1 日単位のコンテナ。Thino 見出し（`timelineHeading`）を常にファイル最下部に維持 |
| **Project** | `projectsDir/<Name>/<Name>.md` | マイルストーン・タスク・アイデアメモ・設計ノート・Worktree・過去実績を束ねるハブ |
| **Milestone** | プロジェクトノート内の `## 🎯 ... 📅 YYYY-MM-DD` 見出し | 長期目標・リリース単位のスコープ。配下タスクから進捗率・残日数を自動算出 |
| **DailyIdea** | Daily `#idea` 行 | 未確定の断片。昇格時は移動先へ追記し、元行を `#idea-moved` へ遷移 |
| **Task** | 各ノートの `- [ ]` 等 | 完了まで追跡する「約束」。現行マイルストーンに入れるものだけチェックボックス化（`- [?]` で相手待ち） |
| **ScheduleBlock** | Daily `#schedule` 行 | 1 日の時間枠（Plan）。Task 本体とは独立し、カレンダー上の移動で元タスクを汚さない |
| **ActivityLog** | Daily `activityTags` 行 | 実績（Actual）＋再開しおり（`DONE` / `NEXT`）。発生した宿題のみ `☑️ TODO`（`- [ ]`）で Task を生成 |
| **Worktree** | `sourcePath/<repo>/<name>` ＋ `worktree-notes.json` | 実装作業ディレクトリ。Task と 1:1 紐付け（`%% wt:<name> %%`）し、AI 棚卸し結果を保持 |

### 提供 MCP ツール & リソース

- **UI リソース**：`ui://<pluginId>/app.html`（`text/html;profile=mcp-app`、CSP で Google Fonts のみ許可）

| ツール名 | 公開範囲 | 用途 |
|---|---|---|
| `open_studio` | モデル＋UI | ダッシュボード UI を開く。Vault 最新状態＋`PublicStudioConfig` を返却 |
| `save_worktree_summary` | モデル | Worktree の AI 棚卸し結果（概要・次の一歩・推奨）を `worktree-notes.json` へ保存 |
| `get_recent_activity` | モデル | 直近 N 分の更新ノート・Git コミット・当日実績ログを一括取得（自動化向け） |
| `studio_get_state` | App 専用 | Vault 全体の最新状態・タスク分類・予定・実績・`studioConfig` を再取得 |
| `studio_get_schedule` | App 専用 | 指定日（`YYYY-MM-DD`）の Daily Note から予定ブロックと実績ログを取得 |
| `studio_schedule` | App 専用 | 指定日（既定は今日）の予定ブロック追加・移動／リサイズ・完了切替・削除 |
| `studio_update_task` | App 専用 | タスクの状態遷移・Today 切替・日付設定・優先度更新 |
| `studio_promote_idea` | App 専用 | Daily `#idea` の昇格＆元行の `#idea-moved` 更新 |
| `studio_read_note` | App 専用 | ノート本文・Frontmatter・行番号付き Markdown ブロック配列を取得 |
| `studio_get_worktrees` / `studio_create_worktree` / `studio_link_worktree` | App 専用 | Git Worktree 一覧取得・`main/` からの新規作成・タスク紐付け（`%% wt:<name> %%`） |

### カスタマイズポイント（どこをいじればよいか）

| やりたいこと | 対象ファイル・関数 |
|---|---|
| プロジェクトフォルダ構成を変える（フラット `.md` / `index.md` / PARA 等） | `src/lib/vault.ts`（`listProjectDirs` / `getVaultState`） |
| 作業ログ・会議メモのタグや箇条書き書式を変える | `src/lib/vault.ts`（`parseActivityLogs`） |
| 予定タイムブロックの解析・書き戻し形式を変える | `src/lib/vault.ts`（`parseScheduleBlocks` / `addScheduleBlock` / `updateScheduleBlock`） |
| タスク抽出や日付絵文字のルールを変える | `src/lib/vault.ts`（`parseTaskLine` / `applyTaskUpdate`） |
| UI の画面構成・カード・ボタン・プロンプト文言を変える | `mcp/ui/McpStudioApp.tsx`、`src/components/TaskRow.tsx`、`src/components/ScheduleTimeline.tsx` |
| 配色テーマ・フォント・カレンダー／Markdown スタイルを変える | `tailwind.config.ts`、`mcp/ui/mcp.css`、`mcp/ui/index.html` |
| MCP ツールやホスト固有 `_meta`（Antigravity / Codex 拡張）を追加・変更する | `mcp/server.ts` |
| 設定項目・必須バリデーション・インストール処理を変える | `src/lib/config.ts`、`scripts/install-plugin.mjs` |

### 設計上の制約・ハマり防止メモ

- **iframe 隔離前提**：MCP App の iframe では `localStorage` 等が永続化されないため、永続状態は必ず Vault Markdown または `worktree-notes.json` に保存する
- **ホスト機能差分の吸収**：`McpStudioApp.tsx` は `app.getHostCapabilities()` で `message` / `updateModelContext` の可否を判定し、非対応ビュー（`global` や別ホスト）でも安全に動作する
- **キャッシュ整合性**：`vault.ts` は `fileCache` で高速化しているため、Vault へ書き込む関数は必ず直後に `fileCache.delete(path)` を呼ぶ
- **ESM バンドル**：`gray-matter` 等の CJS 依存を動かすため、`install-plugin.mjs` の esbuild で `createRequire` バナーを付与している
- **Node パスの安定化**：Homebrew 環境でアップグレード後に壊れないよう、`install-plugin.mjs` が Cellar パスを `/opt/homebrew/bin/node`（または `/usr/local/bin/node`）へ自動正規化する

---

## ディレクトリ構成 & 開発コマンド

```text
.
├── .agents/skills/setup-koma/SKILL.md    # Antigravity / Codex 共通セットアップスキル
├── .editorconfig
├── assets/logo.svg                       # プラグインアイコン
├── koma.config.example.json              # 設定テンプレート
├── mcp/
│   ├── server.ts                         # stdio MCP サーバー（@modelcontextprotocol/sdk）
│   └── ui/                               # MCP App UI（@modelcontextprotocol/ext-apps + DaisyUI）
│       ├── index.html
│       ├── main.tsx
│       ├── mcp.css
│       └── McpStudioApp.tsx
├── scripts/install-plugin.mjs            # Vite + esbuild ビルド＆プラグインインストーラ
├── src/
│   ├── components/                       # TaskRow, ScheduleTimeline
│   └── lib/                              # config.ts, vault.ts, types.ts
├── tailwind.config.ts                    # DaisyUI pastel / sunset テーマ＆フォント設定
└── vite.mcp.config.ts                    # 単一 HTML バンドル設定
```

```bash
npm run typecheck       # TypeScript 型チェック（tsc --noEmit）
npm run install:plugin  # UI/サーバービルド＆プラグイン配置（build:mcp と同一）
```
