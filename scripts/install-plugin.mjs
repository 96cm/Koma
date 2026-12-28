#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

function expandHome(p) {
	const trimmed = String(p || '').trim();
	if (!trimmed) return '';
	if (trimmed === '~') return homedir();
	if (trimmed.startsWith('~/')) return join(homedir(), trimmed.slice(2));
	return trimmed;
}

function detectThinoHeading(vaultPath) {
	const memosPath = join(expandHome(vaultPath), '.obsidian', 'plugins', 'obsidian-memos', 'data.json');
	if (!existsSync(memosPath)) return '';
	const parsed = JSON.parse(readFileSync(memosPath, 'utf8'));
	if (typeof parsed.ProcessEntriesBelow === 'string' && parsed.ProcessEntriesBelow.trim()) {
		return parsed.ProcessEntriesBelow.trim();
	}
	return '';
}

function reqField(raw, key, configPath) {
	if (typeof raw[key] === 'string' && raw[key].trim()) return raw[key].trim();
	throw new Error(`Missing required field "${key}" in ${configPath}`);
}

function parseArgs(argv) {
	const opts = { configPath: '', overwriteRules: false };
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === '--config' && argv[i + 1]) {
			opts.configPath = argv[++i];
		} else if (argv[i] === '--overwrite-rules') {
			opts.overwriteRules = true;
		}
	}
	return opts;
}

function loadConfig(explicitPath) {
	const candidates = [
		explicitPath ? resolve(expandHome(explicitPath)) : '',
		process.env.KOMA_CONFIG_PATH ? resolve(expandHome(process.env.KOMA_CONFIG_PATH)) : '',
		process.env.STUDIO_CONFIG_PATH ? resolve(expandHome(process.env.STUDIO_CONFIG_PATH)) : '',
		join(repoRoot, 'koma.config.json'),
	].filter(Boolean);

	let chosen = '';
	for (const c of candidates) {
		if (existsSync(c)) {
			chosen = c;
			break;
		}
	}

	if (!chosen) {
		throw new Error(
			'koma.config.json not found.\n' +
				'Run: cp koma.config.example.json koma.config.json\n' +
				'Then edit koma.config.json for your Obsidian Vault and re-run npm run install:plugin.'
		);
	}

	const raw = JSON.parse(readFileSync(chosen, 'utf8'));
	const pluginId = reqField(raw, 'pluginId', chosen);
	if (!/^[a-z0-9][a-z0-9-_]*$/i.test(pluginId)) {
		throw new Error(`Invalid pluginId "${pluginId}". Use alphanumeric, hyphen, or underscore.`);
	}

	const title = reqField(raw, 'title', chosen);
	const vaultPath = reqField(raw, 'vaultPath', chosen);
	const resolvedVault = resolve(expandHome(vaultPath));
	if (!existsSync(resolvedVault)) {
		throw new Error(`Configured vaultPath does not exist: ${resolvedVault} (in ${chosen})`);
	}

	const sourcePath = typeof raw.sourcePath === 'string' ? raw.sourcePath.trim() : '';
	if (sourcePath && !existsSync(resolve(expandHome(sourcePath)))) {
		throw new Error(`Configured sourcePath does not exist: ${resolve(expandHome(sourcePath))} (in ${chosen})`);
	}

	const projectsDir = reqField(raw, 'projectsDir', chosen);
	const dailyDir = reqField(raw, 'dailyDir', chosen);
	const ideasDir = reqField(raw, 'ideasDir', chosen);
	const templateDir = typeof raw.templateDir === 'string' ? raw.templateDir.trim() : '';
	const guideFile = typeof raw.guideFile === 'string' ? raw.guideFile.trim() : '';
	if (guideFile && !existsSync(join(resolvedVault, ...guideFile.replace(/^\/+|\/+$/g, '').split('/')))) {
		throw new Error(`Configured guideFile does not exist in vault: ${guideFile} (vault: ${resolvedVault})`);
	}

	const timelineHeading = String(raw.timelineHeading || '').trim() || detectThinoHeading(vaultPath);
	if (!timelineHeading) {
		throw new Error(
			`Could not auto-detect Thino heading from .obsidian/plugins/obsidian-memos/data.json and "timelineHeading" is empty (in ${chosen}).\n` +
				'Set "timelineHeading" explicitly (e.g. "# Timeline").'
		);
	}

	return {
		configFile: chosen,
		raw,
		pluginId,
		title,
		vaultPath,
		sourcePath,
		projectsDir,
		dailyDir,
		ideasDir,
		templateDir,
		guideFile,
		timelineHeading,
		activityTags:
			Array.isArray(raw.activityTags) && raw.activityTags.length > 0
				? raw.activityTags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean)
				: ['実績', 'meeting'],
		scheduleTag: String(raw.scheduleTag || 'schedule').replace(/^#/, '').trim(),
		ideaTag: String(raw.ideaTag || 'idea').replace(/^#/, '').trim(),
	};
}

function buildDefaultRules(cfg) {
	const actTags = cfg.activityTags.map((t) => `\`#${t}\``).join(' / ');
	const lines = [
		`# ${cfg.title} / Obsidian Vault Rules`,
		'',
		`Obsidian Vault（\`${cfg.vaultPath}\`）のタスク・アイデア・作業ログを扱う際は、以下の運用ルールに従うこと。`,
		'',
		'## 1. タスク・マイルストーン・アイデアの線引き',
		'',
		'- **マイルストーン（`## 🎯 <タイトル> 📅 YYYY-MM-DD`）**：各プロジェクト基本ノートに現行マイルストーンを見出しで定義し、その配下に実行対象タスクを置く。',
		'- **タスク（`- [ ]`）**：実行対象（現行マイルストーン・対応必須）のものだけをチェックボックスにする。',
		'- **アイデアメモ（`- `）**：将来案・改善候補はチェックボックスにせず、各プロジェクト基本ノートのアイデア欄に箇条書き（`- `）で留める。',
		'',
		'## 2. 保存先ルーティング',
		'',
		`- **プロジェクト未定の思いつき**：\`${cfg.dailyDir}/YYYY-MM-DD.md\` 最下部の \`${cfg.timelineHeading}\` 末尾に \`- HH:mm 内容 #${cfg.ideaTag}\` で追記する（\`${cfg.timelineHeading}\` は必ずファイル最下部に維持する）。`,
		`- **既存プロジェクトのタスク／アイデア**：\`${cfg.projectsDir}/<Project>/<Project>.md\` に記録する。`,
		`- **新規構想・アイデアノート**：\`${cfg.ideasDir}/<タイトル>.md\` に作成する。`,
		'',
		`## 3. Obsidian Tasks・ステータス・予定・実績記法（\`${cfg.timelineHeading}\` 統一）`,
		'',
		'- ステータス記号：`- [ ]` 未着手 / `- [/]` 進行中 / `- [?]` 待ち（Waiting） / `- [x]` 完了',
		'- やる日（Scheduled）：`⏳ YYYY-MM-DD`',
		'- 期日（Due）：`📅 YYYY-MM-DD`',
		`- 今日の予定・タイムブロック：\`${cfg.dailyDir}/YYYY-MM-DD.md\` 最下部の \`${cfg.timelineHeading}\` 末尾に \`- [ ] HH:mm-HH:mm 内容 #${cfg.scheduleTag}\` 形式で記録する。`,
		`- 作業ログ・会議記録：\`${cfg.timelineHeading}\` 末尾に \`- HH:mm-HH:mm ${actTags} #プロジェクト名 テーマ\`（開始〜終了時刻）＋インデントで \`✅ DONE\` / \`➡️ NEXT\` を記録し、新しく発生した宿題がある場合のみ任意で \`☑️ TODO\`（\`- [ ]\`）を追記する（\`➡️ NEXT\` には予定時刻・時間帯を書かず、再開1手目のみ書く）。`,
	];

	if (cfg.guideFile || cfg.sourcePath) {
		lines.push('', `## 4. ガイド・${cfg.title} 連携`, '');
		if (cfg.guideFile) {
			lines.push(`- 設計や方針確認時は \`${cfg.guideFile}\` を参照すること。`);
		}
		if (cfg.sourcePath) {
			lines.push(
				`- Git Worktree の調査・棚卸しを行った場合は、\`save_worktree_summary\` MCP ツールで「概要・次の一歩・推奨（\`active\` / \`merge\` / \`cleanup\`）」を ${cfg.title} のカードへ反映すること。`
			);
		}
	}

	return `${lines.join('\n')}\n`;
}

function resolveStableNodePath() {
	const exe = process.execPath;
	if (exe.startsWith('/opt/homebrew/Cellar/') && existsSync('/opt/homebrew/bin/node')) {
		return '/opt/homebrew/bin/node';
	}
	if (exe.startsWith('/usr/local/Cellar/') && existsSync('/usr/local/bin/node')) {
		return '/usr/local/bin/node';
	}
	return exe;
}

function main() {
	const opts = parseArgs(process.argv.slice(2));
	const cfg = loadConfig(opts.configPath);
	const pluginDir = join(homedir(), '.gemini', 'config', 'plugins', cfg.pluginId);
	const distDir = join(pluginDir, 'dist');
	const assetsDir = join(pluginDir, 'assets');
	const rulesDir = join(pluginDir, 'rules');

	const viteBin = join(repoRoot, 'node_modules', '.bin', 'vite');
	const esbuildBin = join(repoRoot, 'node_modules', '.bin', 'esbuild');

	console.log(`[koma] Config: ${cfg.configFile}`);
	console.log(`[koma] Target: ${pluginDir} (${cfg.title})`);
	console.log(`[koma] Timeline heading: ${cfg.timelineHeading} | Activity tags: ${cfg.activityTags.map((t) => `#${t}`).join(', ')}`);

	// 1. Build single-file MCP App UI
	console.log('[koma] Building MCP App UI...');
	execFileSync(viteBin, ['build', '-c', 'vite.mcp.config.ts'], {
		cwd: repoRoot,
		stdio: 'inherit',
	});

	mkdirSync(distDir, { recursive: true });
	mkdirSync(assetsDir, { recursive: true });
	mkdirSync(rulesDir, { recursive: true });

	copyFileSync(join(repoRoot, 'dist-mcp-ui', 'index.html'), join(distDir, 'app.html'));

	// 2. Bundle MCP server
	console.log('[koma] Bundling MCP server...');
	execFileSync(
		esbuildBin,
		[
			'mcp/server.ts',
			'--bundle',
			'--platform=node',
			'--format=esm',
			'--target=node20',
			'--banner:js=import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
			`--outfile=${join(distDir, 'mcp-server.mjs')}`,
		],
		{
			cwd: repoRoot,
			stdio: 'inherit',
		}
	);

	// 3. Copy koma.config.json into plugin root so runtime loads the exact machine config
	writeFileSync(join(pluginDir, 'koma.config.json'), `${JSON.stringify(cfg.raw, null, 2)}\n`, 'utf8');

	// 4. Write plugin.json
	const pluginJson = {
		name: cfg.pluginId,
		displayName: cfg.title,
		version: '1.0.0',
		description:
			'Obsidian Vault productivity dashboard (Day Plan tasks, FullCalendar schedule timeline, Ideas inbox, and Projects) running natively inside Antigravity.',
		logo: 'assets/logo.svg',
		suggestedPrompts: [
			`Open ${cfg.title} and plan my day based on today's schedule and backlog`,
			`Review my Daily #${cfg.ideaTag} inbox and organize next steps across projects`,
			`Summarize today's open tasks and recent activity logs`,
		],
	};
	writeFileSync(join(pluginDir, 'plugin.json'), `${JSON.stringify(pluginJson, null, 2)}\n`, 'utf8');

	// 5. Write mcp_config.json with a stable node binary path for this machine
	const nodeBin = resolveStableNodePath();
	const mcpConfig = {
		mcpServers: {
			[cfg.pluginId]: {
				command: nodeBin,
				args: ['${PLUGIN_ROOT}/dist/mcp-server.mjs'],
			},
		},
	};
	writeFileSync(join(pluginDir, 'mcp_config.json'), `${JSON.stringify(mcpConfig, null, 2)}\n`, 'utf8');

	// 6. Copy logo asset
	const logoSrc = join(repoRoot, 'assets', 'logo.svg');
	if (existsSync(logoSrc)) {
		copyFileSync(logoSrc, join(assetsDir, 'logo.svg'));
	}

	// 7. Write rules/AGENTS.md only if absent (or --overwrite-rules)
	const rulesPath = join(rulesDir, 'AGENTS.md');
	if (opts.overwriteRules || !existsSync(rulesPath)) {
		writeFileSync(rulesPath, buildDefaultRules(cfg), 'utf8');
		console.log(`[koma] Wrote rules: ${rulesPath}`);
	} else {
		console.log(`[koma] Kept existing rules: ${rulesPath}`);
	}

	console.log(`\n[koma] Installed "${cfg.title}" to ${pluginDir}`);
	console.log(`[koma] Node binary: ${nodeBin}`);
}

main();
