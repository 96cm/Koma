import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface StudioConfig {
  pluginId: string;
  title: string;
  vaultPath: string;
  sourcePath: string;
  repoPaths: Record<string, string>;
  projectsDir: string;
  dailyDir: string;
  dailyFormat: string;
  ideasDir: string;
  templateDir: string;
  guideFile: string;
  timelineHeading: string;
  activityTags: string[];
  scheduleTag: string;
  ideaTag: string;
  worktreeNotesPath: string;
}

export interface PublicStudioConfig {
  pluginId: string;
  title: string;
  vaultName: string;
  projectsDir: string;
  dailyDir: string;
  dailyFormat: string;
  ideasDir: string;
  guideFile: string;
  hasSourcePath: boolean;
  sourcePathLabel: string;
  timelineHeading: string;
  activityTags: string[];
  scheduleTag: string;
  ideaTag: string;
}

function expandHome(p: string): string {
  const trimmed = (p || '').trim();
  if (!trimmed) return '';
  if (trimmed === '~') return homedir();
  if (trimmed.startsWith('~/')) return join(homedir(), trimmed.slice(2));
  return trimmed;
}

function shortenHome(p: string): string {
  if (!p) return '';
  const home = homedir();
  if (p === home) return '~';
  if (p.startsWith(home + '/')) return `~/${p.slice(home.length + 1)}`;
  return p;
}

function normalizeRelDir(p: string): string {
  return p.replace(/^\/+|\/+$/g, '');
}

function detectDailyFormat(vaultPath: string): string {
  try {
    const coreDailyPath = join(vaultPath, '.obsidian', 'daily-notes.json');
    if (existsSync(coreDailyPath)) {
      const parsed = JSON.parse(readFileSync(coreDailyPath, 'utf8')) as { format?: string };
      if (typeof parsed.format === 'string' && parsed.format.trim()) {
        return parsed.format.trim();
      }
    }
  } catch {
    // fall through
  }
  try {
    const periodicPath = join(vaultPath, '.obsidian', 'plugins', 'periodic-notes', 'data.json');
    if (existsSync(periodicPath)) {
      const parsed = JSON.parse(readFileSync(periodicPath, 'utf8')) as { daily?: { format?: string } };
      if (typeof parsed.daily?.format === 'string' && parsed.daily.format.trim()) {
        return parsed.daily.format.trim();
      }
    }
  } catch {
    // fall through
  }
  return 'YYYY-MM-DD';
}

function detectThinoHeading(vaultPath: string): string | null {
  const memosPath = join(vaultPath, '.obsidian', 'plugins', 'obsidian-memos', 'data.json');
  if (!existsSync(memosPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(memosPath, 'utf8')) as { ProcessEntriesBelow?: string };
    if (typeof parsed.ProcessEntriesBelow === 'string' && parsed.ProcessEntriesBelow.trim()) {
      return parsed.ProcessEntriesBelow.trim();
    }
  } catch (err) {
    throw new Error(`Failed to parse Thino config (${memosPath}): ${err instanceof Error ? err.message : String(err)}`);
  }
  return null;
}

function loadJsonFile(filePath: string): Record<string, unknown> {
  const raw = JSON.parse(readFileSync(filePath, 'utf8'));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Invalid Koma config JSON (expected object): ${filePath}`);
  }
  return raw as Record<string, unknown>;
}

function findConfigFile(): { path: string; data: Record<string, unknown> } | null {
  const explicitEnv = process.env.KOMA_CONFIG_PATH || process.env.STUDIO_CONFIG_PATH;
  if (explicitEnv) {
    const explicit = resolve(expandHome(explicitEnv));
    if (!existsSync(explicit)) {
      throw new Error(`KOMA_CONFIG_PATH does not exist: ${explicit}`);
    }
    return { path: explicit, data: loadJsonFile(explicit) };
  }

  const candidates: string[] = [];
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    // Plugin dist/mcp-server.mjs -> ../koma.config.json
    candidates.push(resolve(here, '..', 'koma.config.json'));
    // Source repo src/lib/config.ts -> ../../koma.config.json
    candidates.push(resolve(here, '..', '..', 'koma.config.json'));
  } catch {
    // ignore
  }
  candidates.push(resolve(process.cwd(), 'koma.config.json'));

  for (const c of candidates) {
    if (c && existsSync(c)) return { path: c, data: loadJsonFile(c) };
  }
  return null;
}

function reqStr(val: unknown, key: string, source: string): string {
  if (typeof val === 'string' && val.trim()) return val.trim();
  throw new Error(`Missing required config field "${key}" (loaded from ${source}).`);
}

function optStr(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val.trim() : fallback;
}

function strArray(val: unknown, fallback: string[]): string[] {
  if (Array.isArray(val)) {
    const arr = val.map((v) => String(v).replace(/^#/, '').trim()).filter(Boolean);
    if (arr.length > 0) return arr;
  }
  if (typeof val === 'string' && val.trim()) {
    const arr = val
      .split(',')
      .map((v) => v.replace(/^#/, '').trim())
      .filter(Boolean);
    if (arr.length > 0) return arr;
  }
  return fallback;
}

function parseRepoPaths(val: unknown): Record<string, string> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return {};
  const result: Record<string, string> = {};
  for (const [name, rawPath] of Object.entries(val as Record<string, unknown>)) {
    const key = name.trim();
    if (!key || typeof rawPath !== 'string') continue;
    const expanded = expandHome(rawPath);
    if (!expanded) continue;
    result[key] = resolve(expanded);
  }
  return result;
}

export function loadStudioConfig(): StudioConfig {
  const found = findConfigFile();
  if (!found && !process.env.VAULT_PATH) {
    throw new Error(
      'koma.config.json not found (and VAULT_PATH env var is not set). ' +
        'Copy koma.config.example.json to koma.config.json and configure your Obsidian Vault paths.'
    );
  }

  const source = found?.path || 'environment variables';
  const file = found?.data || {};

  const pluginId = reqStr(process.env.STUDIO_PLUGIN_ID ?? file.pluginId, 'pluginId', source);
  const title = reqStr(process.env.STUDIO_TITLE ?? file.title, 'title', source);

  const rawVault = reqStr(process.env.VAULT_PATH ?? file.vaultPath, 'vaultPath', source);
  const vaultPath = resolve(expandHome(rawVault));
  if (!existsSync(vaultPath)) {
    throw new Error(`Configured vaultPath does not exist: ${vaultPath} (from ${source})`);
  }

  const rawSource = optStr(
    process.env.SOURCE_PATH !== undefined ? process.env.SOURCE_PATH : file.sourcePath,
    ''
  );
  const sourcePath = rawSource ? resolve(expandHome(rawSource)) : '';
  if (sourcePath && !existsSync(sourcePath)) {
    throw new Error(`Configured sourcePath does not exist: ${sourcePath} (from ${source})`);
  }
  const repoPaths = parseRepoPaths(file.repoPaths);

  const projectsDir = normalizeRelDir(reqStr(process.env.PROJECTS_DIR ?? file.projectsDir, 'projectsDir', source));
  const dailyDir = normalizeRelDir(reqStr(process.env.DAILY_DIR ?? file.dailyDir, 'dailyDir', source));
  const explicitDailyFormat = optStr(process.env.DAILY_FORMAT ?? file.dailyFormat, '');
  const dailyFormat = explicitDailyFormat || detectDailyFormat(vaultPath);
  const ideasDir = normalizeRelDir(reqStr(process.env.IDEAS_DIR ?? file.ideasDir, 'ideasDir', source));
  const templateDir = normalizeRelDir(optStr(process.env.TEMPLATE_DIR ?? file.templateDir, ''));
  const guideFile = normalizeRelDir(
    optStr(process.env.GUIDE_FILE !== undefined ? process.env.GUIDE_FILE : file.guideFile, '')
  );
  if (guideFile && !existsSync(join(vaultPath, ...guideFile.split('/')))) {
    throw new Error(`Configured guideFile does not exist in vault: ${guideFile} (vault: ${vaultPath})`);
  }

  const explicitTimeline = optStr(process.env.TIMELINE_HEADING ?? file.timelineHeading, '');
  const detectedTimeline = explicitTimeline ? null : detectThinoHeading(vaultPath);
  const timelineHeading = explicitTimeline || detectedTimeline || '';
  if (!timelineHeading) {
    throw new Error(
      `Could not detect Thino heading from .obsidian/plugins/obsidian-memos/data.json and "timelineHeading" is empty (${source}). ` +
        'Set "timelineHeading" explicitly in koma.config.json (e.g. "# Timeline").'
    );
  }

  const activityTags = strArray(process.env.ACTIVITY_TAGS ?? file.activityTags, ['実績', 'meeting']);
  const scheduleTag = optStr(process.env.SCHEDULE_TAG ?? file.scheduleTag, 'schedule').replace(/^#/, '');
  const ideaTag = optStr(process.env.IDEA_TAG ?? file.ideaTag, 'idea').replace(/^#/, '');

  const rawWtNotes = optStr(
    process.env.WORKTREE_NOTES_PATH ?? file.worktreeNotesPath,
    join(homedir(), '.gemini', 'config', 'plugins', pluginId, 'worktree-notes.json')
  );
  const worktreeNotesPath = resolve(expandHome(rawWtNotes));

  return {
    pluginId,
    title,
    vaultPath,
    sourcePath,
    repoPaths,
    projectsDir,
    dailyDir,
    dailyFormat,
    ideasDir,
    templateDir,
    guideFile,
    timelineHeading,
    activityTags,
    scheduleTag,
    ideaTag,
    worktreeNotesPath,
  };
}

export function getPublicStudioConfig(cfg: StudioConfig): PublicStudioConfig {
  const vaultName = cfg.vaultPath.split('/').filter(Boolean).pop() || 'Vault';
  return {
    pluginId: cfg.pluginId,
    title: cfg.title,
    vaultName,
    projectsDir: cfg.projectsDir,
    dailyDir: cfg.dailyDir,
    dailyFormat: cfg.dailyFormat,
    ideasDir: cfg.ideasDir,
    guideFile: cfg.guideFile,
    hasSourcePath: Boolean(cfg.sourcePath),
    sourcePathLabel: shortenHome(cfg.sourcePath),
    timelineHeading: cfg.timelineHeading,
    activityTags: cfg.activityTags,
    scheduleTag: cfg.scheduleTag,
    ideaTag: cfg.ideaTag,
  };
}
