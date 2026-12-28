import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import dayjs from 'dayjs';
import matter from 'gray-matter';
import { getPublicStudioConfig, loadStudioConfig } from './config';
import type {
  ActivityLogItem,
  BulletItem,
  DailyIdea,
  MilestoneInfo,
  NoteSummary,
  ProjectInfo,
  ScheduleBlock,
  TaskItem,
  TaskPriority,
  TaskStatus,
  VaultState,
  WorktreeInfo,
} from './types';

export const STUDIO_CONFIG = loadStudioConfig();
export const PUBLIC_STUDIO_CONFIG = getPublicStudioConfig(STUDIO_CONFIG);

export const VAULT_PATH = STUDIO_CONFIG.vaultPath;
export const PROJECTS_REL = STUDIO_CONFIG.projectsDir;
export const DAILY_REL = STUDIO_CONFIG.dailyDir;
export const DAILY_FORMAT = STUDIO_CONFIG.dailyFormat || 'YYYY-MM-DD';
export const IDEAS_REL = STUDIO_CONFIG.ideasDir;
export const IDEAS_DIR_NAME = basename(IDEAS_REL);
export const DEV_ROOT = join(VAULT_PATH, ...PROJECTS_REL.split('/'));
export const DAILY_ROOT = join(VAULT_PATH, ...DAILY_REL.split('/'));
export const IDEAS_ROOT = join(VAULT_PATH, ...IDEAS_REL.split('/'));
export const TEMPLATE_ROOT = STUDIO_CONFIG.templateDir
  ? join(VAULT_PATH, ...STUDIO_CONFIG.templateDir.split('/'))
  : '';
export const ARCHITECTURE_POLICY_PATH = STUDIO_CONFIG.guideFile
  ? join(VAULT_PATH, ...STUDIO_CONFIG.guideFile.split('/'))
  : '';
export const GUIDE_ROOT = ARCHITECTURE_POLICY_PATH ? dirname(ARCHITECTURE_POLICY_PATH) : '';
export const SOURCE_PATH = STUDIO_CONFIG.sourcePath;
const REPO_PATHS = STUDIO_CONFIG.repoPaths;
const WORKTREE_NOTES_PATH = STUDIO_CONFIG.worktreeNotesPath;

function isGitRepoDir(dir: string): boolean {
  return Boolean(dir && statSync(join(dir, '.git'), { throwIfNoEntry: false })?.isDirectory());
}

function resolveRepoDir(repoName: string): string | null {
  const override = REPO_PATHS[repoName];
  if (override && isGitRepoDir(override)) return override;
  if (!SOURCE_PATH || !existsSync(SOURCE_PATH)) return null;
  const topDir = join(SOURCE_PATH, repoName);
  if (isGitRepoDir(topDir)) return topDir;
  const mainDir = join(topDir, 'main');
  if (isGitRepoDir(mainDir)) return mainDir;
  return null;
}

function listRepoNames(): string[] {
  const names = new Set<string>(Object.keys(REPO_PATHS));
  if (SOURCE_PATH && existsSync(SOURCE_PATH)) {
    try {
      for (const e of readdirSync(SOURCE_PATH, { withFileTypes: true })) {
        if (!e.isDirectory() || e.name.startsWith('.')) continue;
        names.add(e.name);
      }
    } catch {
      // ignore
    }
  }
  return Array.from(names);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const TIMELINE_HEADING = STUDIO_CONFIG.timelineHeading || '# Timeline';
const TIMELINE_HEADING_TEXT = TIMELINE_HEADING.replace(/^#+\s*/, '').trim() || 'Timeline';
const TIMELINE_HEADING_REGEX = new RegExp(`^${escapeRegExp(TIMELINE_HEADING_TEXT)}(?:\\s|$)`, 'i');
const TIMELINE_LINE_REGEX = new RegExp(`^(#+\\s+${escapeRegExp(TIMELINE_HEADING_TEXT)}(?:\\s|$))`, 'im');

const SCHEDULE_TAG = STUDIO_CONFIG.scheduleTag || 'schedule';
const SCHEDULE_TAG_TEST = new RegExp(`(?:^|\\s)#${escapeRegExp(SCHEDULE_TAG)}(?=\\s|$)`, 'i');
const SCHEDULE_TAG_STRIP = new RegExp(`\\s*#${escapeRegExp(SCHEDULE_TAG)}(?=\\s|$)`, 'gi');

const IDEA_TAG = STUDIO_CONFIG.ideaTag || 'idea';
const IDEA_TAG_TEST = new RegExp(`(?:^|\\s)#${escapeRegExp(IDEA_TAG)}(?=\\s|$)`, 'i');
const IDEA_TAG_STRIP = new RegExp(`#${escapeRegExp(IDEA_TAG)}(?=\\s|$)`, 'gi');

const ACTIVITY_TAGS = STUDIO_CONFIG.activityTags.length > 0 ? STUDIO_CONFIG.activityTags : ['実績', 'meeting'];
const ACTIVITY_TAG_SET = new Set(ACTIVITY_TAGS.map((t) => t.toLowerCase()));
const NON_PROJECT_TAG_SET = new Set([
  ...ACTIVITY_TAG_SET,
  IDEA_TAG.toLowerCase(),
  SCHEDULE_TAG.toLowerCase(),
]);

const IDEAS_INSIDE_DEV = IDEAS_ROOT.startsWith(DEV_ROOT + sep);

const SKIP_DIRS = new Set(['.git', '.obsidian', 'node_modules', 'source', '.trash', '.claude']);

const PRIORITY_MAP: Record<string, TaskPriority> = {
  '🔺': 'highest',
  '⏫': 'high',
  '🔼': 'medium',
  '🔽': 'low',
  '⏬': 'lowest',
};

const PRIORITY_EMOJI: Record<TaskPriority, string> = {
  highest: '🔺',
  high: '⏫',
  medium: '🔼',
  low: '🔽',
  lowest: '⏬',
  none: '',
};

interface CachedFile {
  mtimeMs: number;
  size: number;
  blocks: number;
  text: string;
}

const globalForCache = globalThis as unknown as { __vaultFileCache?: Map<string, CachedFile> };
const fileCache = (globalForCache.__vaultFileCache ??= new Map<string, CachedFile>());

export function todayStr() {
  return dayjs().format('YYYY-MM-DD');
}

export function safeVaultPath(relPath: string): string {
  if (!relPath) throw new Error('Invalid path');
  const full = resolve(VAULT_PATH, relPath);
  if (!full.startsWith(VAULT_PATH + sep) && full !== VAULT_PATH) {
    throw new Error('Path escapes vault');
  }
  return full;
}

function readMarkdownFast(filePath: string): { text: string; mtime: number; evicted: boolean } {
  let st;
  try {
    st = statSync(filePath);
  } catch {
    return { text: '', mtime: 0, evicted: false };
  }
  const cached = fileCache.get(filePath);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size && cached.blocks === st.blocks) {
    return { text: cached.text, mtime: st.mtimeMs, evicted: false };
  }
  // Skip iCloud Drive dataless (cloud-evicted) files so server never blocks
  if (st.size > 0 && st.blocks === 0) {
    return { text: cached?.text || '', mtime: st.mtimeMs, evicted: true };
  }
  try {
    const text = readFileSync(filePath, 'utf8');
    fileCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, blocks: st.blocks, text });
    return { text, mtime: st.mtimeMs, evicted: false };
  } catch {
    return { text: cached?.text || '', mtime: st.mtimeMs, evicted: false };
  }
}

function walkMarkdown(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name) || entry.isSymbolicLink()) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkMarkdown(full));
    } else if (entry.name.endsWith('.md')) {
      results.push(full);
    }
  }
  return results;
}

function parseFrontmatterSafe(text: string): Record<string, unknown> & { tags: string[] } {
  try {
    const { data } = matter(text);
    const rawTags = data.tags;
    const tags = Array.isArray(rawTags)
      ? rawTags.map((t) => String(t))
      : typeof rawTags === 'string'
        ? rawTags.split(/[\s,]+/).filter(Boolean)
        : [];
    return { ...data, tags };
  } catch {
    return { tags: [] };
  }
}

function parseTaskLine(
  line: string,
  lineIndex: number,
  meta: { path: string; name: string; project: string }
): TaskItem | null {
  const m = line.match(/^(\s*)- \[([ xX\/\-?])\] (.*)$/);
  if (!m) return null;
  const symbol = m[2];
  const body = m[3];
  const status: TaskStatus =
    symbol === '/'
      ? 'in_progress'
      : symbol === '?'
        ? 'waiting'
        : symbol === 'x' || symbol === 'X'
          ? 'done'
          : symbol === '-'
            ? 'cancelled'
            : 'todo';

  const scheduled = body.match(/⏳\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
  const due = body.match(/📅\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
  const start = body.match(/🛫\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
  const created = body.match(/➕\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
  const doneDate = body.match(/✅\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;

  let priority: TaskPriority = 'none';
  for (const [emoji, level] of Object.entries(PRIORITY_MAP)) {
    if (body.includes(emoji)) {
      priority = level;
      break;
    }
  }

  const tags = [...body.matchAll(/(?:^|\s)(#[^\s#]+)/g)].map((t) => t[1]);
  const cleanText = body
    .replace(/\s*%%[\s\S]*?%%/g, '')
    .replace(/[⏳📅🛫➕✅❌]\s*\d{4}-\d{2}-\d{2}/g, '')
    .replace(/[🔺⏫🔼🔽⏬]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanText) return null;

  return {
    id: `${meta.path}:${lineIndex}`,
    path: meta.path,
    fileName: meta.name,
    project: meta.project,
    line: lineIndex,
    rawLine: line,
    text: cleanText,
    status,
    priority,
    scheduled,
    due,
    start,
    created,
    doneDate,
    tags,
  };
}

function extractSectionBullets(text: string, headingPattern: RegExp): BulletItem[] {
  const lines = text.split(/\r?\n/);
  let inSection = false;
  let sectionLevel = 2;
  const items: BulletItem[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(/^(#+)\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      if (inSection && level <= sectionLevel) break;
      if (headingPattern.test(heading[2])) {
        inSection = true;
        sectionLevel = level;
        continue;
      }
    }
    if (!inSection) continue;
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    if (bullet) {
      const content = bullet[1].trim();
      if (content && !/^\[[ xX\/-]\]/.test(content)) {
        items.push({ line: i, text: content, rawLine: line });
      }
    }
  }
  return items;
}

function extractSectionText(text: string, headingPattern: RegExp): string {
  const lines = text.split(/\r?\n/);
  let inSection = false;
  let sectionLevel = 1;
  const body: string[] = [];
  for (const line of lines) {
    const heading = line.match(/^(#+)\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      if (inSection && level <= sectionLevel) break;
      if (headingPattern.test(heading[2])) {
        inSection = true;
        sectionLevel = level;
        continue;
      }
    }
    if (inSection) body.push(line);
  }
  return body.join('\n').trim();
}

function parseScheduleBlocks(text: string): ScheduleBlock[] {
  const lines = text.split(/\r?\n/);
  let inLegacySchedule = false;
  let legacyLevel = 2;
  let inTimeline = false;
  let timelineLevel = 1;
  const blocks: ScheduleBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(/^(#+)\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      if (inLegacySchedule && level <= legacyLevel) inLegacySchedule = false;
      if (inTimeline && level <= timelineLevel) inTimeline = false;
      if (/今日の予定|タイムブロック|Schedule/i.test(heading[2])) {
        inLegacySchedule = true;
        legacyLevel = level;
        continue;
      }
      if (TIMELINE_HEADING_REGEX.test(heading[2].trim())) {
        inTimeline = true;
        timelineLevel = level;
        continue;
      }
    }
    const isTimelineSchedule = inTimeline && SCHEDULE_TAG_TEST.test(line);
    if (!inLegacySchedule && !isTimelineSchedule) continue;
    const m = line.match(
      /^\s*[-*]\s+(?:(\[[ xX\/-]\])\s+)?(\d{1,2}:\d{2})(?:\s*[-–〜~]\s*(\d{1,2}:\d{2}))?\s+(.+)$/
    );
    if (!m) continue;
    const checkbox = m[1];
    const start = m[2].padStart(5, '0');
    let end = m[3] ? m[3].padStart(5, '0') : '';
    if (!end) {
      const [h, min] = start.split(':').map(Number);
      const total = Math.min(23 * 60 + 59, h * 60 + min + 60);
      end = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    }
    const cleanTitle = m[4].replace(SCHEDULE_TAG_STRIP, '').trim();
    blocks.push({
      id: `sched:${i}`,
      line: i,
      rawLine: line,
      start,
      end,
      title: cleanTitle || m[4].trim(),
      kind: checkbox ? 'block' : 'event',
      done: checkbox ? /\[[xX]\]/.test(checkbox) : false,
    });
  }
  blocks.sort((a, b) => a.start.localeCompare(b.start));
  return blocks;
}

function listProjectDirs(): string[] {
  if (!existsSync(DEV_ROOT)) return [];
  return readdirSync(DEV_ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name))
    .map((e) => e.name)
    .sort((a, b) => {
      if (IDEAS_INSIDE_DEV && a === IDEAS_DIR_NAME) return 1;
      if (IDEAS_INSIDE_DEV && b === IDEAS_DIR_NAME) return -1;
      return a.localeCompare(b, 'ja');
    });
}

function parseActivityLogs(text: string, date: string, relPath = `${DAILY_REL}/${date}.md`): ActivityLogItem[] {
  const lines = text.split(/\r?\n/);
  let start = -1;
  let level = 1;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#+)\s+(.*)$/);
    if (m && TIMELINE_HEADING_REGEX.test(m[2].trim())) {
      start = i + 1;
      level = m[1].length;
      break;
    }
  }
  if (start === -1) return [];

  const items: ActivityLogItem[] = [];
  let i = start;
  while (i < lines.length) {
    const heading = lines[i].match(/^(#+)\s+/);
    if (heading && heading[1].length <= level) break;

    const top = lines[i].match(/^[-*]\s+(\d{1,2}:\d{2})(?:\s*[-–〜~]\s*(\d{1,2}:\d{2}))?\s+(.*)$/);
    if (!top) {
      i++;
      continue;
    }

    const lineNum = i;
    const startT = top[1].padStart(5, '0');
    const endT = top[2] ? top[2].padStart(5, '0') : '';
    const time = endT ? `${startT}-${endT}` : startT;
    const rest = top[3].trim();
    const tags = Array.from(rest.matchAll(/#([^\s#]+)/g)).map((m) => m[1]);
    const kindTag = tags.find((t) => ACTIVITY_TAG_SET.has(t.toLowerCase()));
    i++;

    const done: string[] = [];
    const next: string[] = [];
    const todos: NonNullable<ActivityLogItem['todos']> = [];
    let mode: 'done' | 'next' | 'todo' | 'none' = 'none';

    while (i < lines.length) {
      const subLine = lines[i];
      if (/^(#+)\s+/.test(subLine) || /^[-*]\s+/.test(subLine)) break;
      const subBullet = subLine.match(/^[\t ]+[-*]\s+(.*)$/);
      if (subBullet) {
        const val = subBullet[1].trim();
        if (/^(?:✅\s*)?DONE\b/i.test(val)) {
          mode = 'done';
        } else if (/^(?:➡️?\s*)?NEXT\b/i.test(val)) {
          mode = 'next';
        } else if (/^(?:☑️?\s*)?TODO\b/i.test(val)) {
          mode = 'todo';
        } else if (val) {
          const parsedTodo = parseTaskLine(subLine, i, { path: relPath, name: date, project: DAILY_REL });
          if (mode === 'todo' || parsedTodo) {
            if (parsedTodo) {
              todos.push({
                text: parsedTodo.text,
                status: parsedTodo.status,
                line: i,
                rawLine: subLine,
                path: relPath,
              });
            } else {
              todos.push({
                text: val,
                status: 'todo',
                line: i,
                rawLine: subLine,
                path: relPath,
              });
            }
          } else if (mode === 'next') {
            next.push(val);
          } else {
            done.push(val);
          }
        }
      }
      i++;
    }

    if (!kindTag) continue;

    const project = tags.find((t) => !NON_PROJECT_TAG_SET.has(t.toLowerCase())) || '';
    const title = rest
      .replace(/#[^\s#]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    items.push({
      id: `log_${date}_${lineNum}_${time}`,
      date,
      line: lineNum,
      time,
      project,
      kindTag,
      title: title || project || kindTag || 'Activity',
      tags,
      done,
      next,
      ...(todos.length > 0 ? { todos } : {}),
    });
  }

  return items.reverse();
}

function defaultDailyRel(date: string): string {
  const formatted = dayjs(date).format(DAILY_FORMAT).replace(/^\/+|\/+$/g, '').replace(/\.md$/i, '');
  return `${DAILY_REL}/${formatted}.md`;
}

function findDailyFileForDate(date: string): { full: string; rel: string } | null {
  const preferredRel = defaultDailyRel(date);
  const preferredFull = join(VAULT_PATH, ...preferredRel.split('/'));
  if (existsSync(preferredFull)) {
    return { full: preferredFull, rel: preferredRel };
  }
  if (!existsSync(DAILY_ROOT)) return null;
  const targetName = `${date}.md`;
  for (const full of walkMarkdown(DAILY_ROOT)) {
    if (basename(full) === targetName) {
      return { full, rel: relative(VAULT_PATH, full).split(sep).join('/') };
    }
  }
  return null;
}

function readDailyData(today: string) {
  const defaultTodayRel = defaultDailyRel(today);
  if (!existsSync(DAILY_ROOT)) {
    return {
      todayExists: false,
      todayPath: defaultTodayRel,
      focusText: '',
      timeline: [] as BulletItem[],
      activityLogs: [] as ActivityLogItem[],
      allActivityLogs: [] as ActivityLogItem[],
      scheduleBlocks: [] as ScheduleBlock[],
      dailyIdeas: [] as DailyIdea[],
      dailyTasks: [] as TaskItem[],
      recentDailyCount: 0,
      totalDailyCount: 0,
    };
  }
  const files = walkMarkdown(DAILY_ROOT)
    .map((full) => ({ full, name: basename(full) }))
    .filter((x) => /^\d{4}-\d{2}-\d{2}\.md$/.test(x.name))
    .sort((a, b) => b.name.localeCompare(a.name));

  const dailyIdeas: DailyIdea[] = [];
  const dailyTasks: TaskItem[] = [];
  const allActivityLogs: ActivityLogItem[] = [];
  let todayExists = false;
  let todayPath = defaultTodayRel;
  let focusText = '';
  let timeline: BulletItem[] = [];
  let activityLogs: ActivityLogItem[] = [];
  let scheduleBlocks: ScheduleBlock[] = [];

  for (const { full, name } of files) {
    const rel = relative(VAULT_PATH, full).split(sep).join('/');
    const date = name.replace(/\.md$/, '');
    const { text } = readMarkdownFast(full);
    if (!text) continue;

    const lines = text.split(/\r?\n/);
    let inScheduleSection = false;
    let schedLevel = 2;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const heading = line.match(/^(#+)\s+(.*)$/);
      if (heading) {
        if (inScheduleSection && heading[1].length <= schedLevel) inScheduleSection = false;
        if (/今日の予定|タイムブロック|Schedule/i.test(heading[2])) {
          inScheduleSection = true;
          schedLevel = heading[1].length;
        }
      }
      if (IDEA_TAG_TEST.test(line) && /^\s*[-*]\s+/.test(line) && !/^\s*[-*]\s+\[[xX-]\]/.test(line)) {
        const clean = line
          .replace(/^\s*[-*]\s+(?:\[[ \/]\]\s+)?/, '')
          .replace(/^\d{1,2}:\d{2}\s+/, '')
          .replace(IDEA_TAG_STRIP, '')
          .trim();
        if (clean) {
          dailyIdeas.push({
            id: `${rel}:${i}`,
            path: rel,
            fileName: date,
            date,
            line: i,
            rawLine: line,
            text: clean,
          });
        }
      }
      if (!inScheduleSection && !SCHEDULE_TAG_TEST.test(line)) {
        const task = parseTaskLine(line, i, { path: rel, name: date, project: DAILY_REL });
        if (task) {
          if (!task.scheduled && !task.due) task.scheduled = date;
          dailyTasks.push(task);
        }
      }
    }

    const fileLogs = parseActivityLogs(text, date, rel);
    if (fileLogs.length > 0) allActivityLogs.push(...fileLogs);

    if (date === today) {
      todayExists = true;
      todayPath = rel;
      focusText = extractSectionText(text, /今日の進め方/);
      timeline = extractSectionBullets(text, TIMELINE_HEADING_REGEX).slice(-12).reverse();
      activityLogs = fileLogs;
      scheduleBlocks = parseScheduleBlocks(text);
    }
  }

  const cutoffStr = dayjs().subtract(14, 'day').format('YYYY-MM-DD');
  const recentDailyCount = files.filter((f) => f.name.slice(0, 10) >= cutoffStr).length;

  return {
    todayExists,
    todayPath,
    focusText,
    timeline,
    activityLogs,
    allActivityLogs,
    scheduleBlocks,
    dailyIdeas,
    dailyTasks,
    recentDailyCount,
    totalDailyCount: files.length,
  };
}

export function getVaultState(): VaultState {
  const today = todayStr();
  const projectNames = listProjectDirs();
  const files = walkMarkdown(DEV_ROOT);

  const allTasks: TaskItem[] = [];
  const projectMap = new Map<string, ProjectInfo>();

  for (const name of projectNames) {
    const isIdeas = IDEAS_INSIDE_DEV && name === IDEAS_DIR_NAME;
    projectMap.set(name, {
      name,
      isIdeas,
      baseNotePath: `${PROJECTS_REL}/${name}/${name}.md`,
      baseNoteExists: existsSync(join(DEV_ROOT, name, `${name}.md`)),
      summary: '',
      status: 'active',
      repos: [],
      milestones: [],
      ideas: [],
      tasks: [],
      activityLogs: [],
      issues: [],
      plans: [],
      recentNotes: [],
      ideaNotes: [],
    });
  }

  if (!IDEAS_INSIDE_DEV) {
    projectMap.set(IDEAS_DIR_NAME, {
      name: IDEAS_DIR_NAME,
      isIdeas: true,
      baseNotePath: `${IDEAS_REL}/${IDEAS_DIR_NAME}.md`,
      baseNoteExists: existsSync(join(IDEAS_ROOT, `${IDEAS_DIR_NAME}.md`)),
      summary: '',
      status: 'active',
      repos: [],
      milestones: [],
      ideas: [],
      tasks: [],
      activityLogs: [],
      issues: [],
      plans: [],
      recentNotes: [],
      ideaNotes: [],
    });
  }

  let evictedCount = 0;

  const processProjectFile = (file: string, forcedProject?: string) => {
    const { text, mtime, evicted } = readMarkdownFast(file);
    if (evicted) evictedCount++;
    if (!mtime) return;

    const rel = relative(VAULT_PATH, file).split(sep).join('/');
    const relFromDev = relative(DEV_ROOT, file).split(sep);
    const project = forcedProject ?? (relFromDev.length > 1 ? relFromDev[0] : '');
    const name = basename(file, '.md');
    const fm = parseFrontmatterSafe(text);

    const fileTasks: TaskItem[] = [];
    const fileMilestones: MilestoneInfo[] = [];
    const isProjectBaseNote = Boolean(project && name === project);
    let currentMilestone: { info: MilestoneInfo; level: number } | null = null;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const hMatch = lines[i].match(/^(#{2,6})\s+(.*)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        const headingText = hMatch[2].trim();
        if (currentMilestone && level <= currentMilestone.level) {
          currentMilestone = null;
        }
        const msMatch = isProjectBaseNote ? headingText.match(/^🎯\s+(.+)$/) : null;
        if (msMatch) {
          const rawTitle = msMatch[1].trim();
          const targetDate = rawTitle.match(/📅\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
          const cleanTitle = rawTitle.replace(/📅\s*\d{4}-\d{2}-\d{2}/g, '').replace(/\s+/g, ' ').trim();
          if (cleanTitle) {
            const info: MilestoneInfo = {
              id: `ms:${rel}:${i}`,
              project,
              path: rel,
              line: i,
              title: cleanTitle,
              targetDate,
              doneCount: 0,
              openCount: 0,
              waitingCount: 0,
              totalCount: 0,
              progressPct: 0,
            };
            fileMilestones.push(info);
            currentMilestone = { info, level };
          }
        }
        continue;
      }

      const task = parseTaskLine(lines[i], i, { path: rel, name, project });
      if (task) {
        if (currentMilestone) {
          task.milestone = currentMilestone.info.title;
          if (task.status !== 'cancelled') {
            currentMilestone.info.totalCount++;
            if (task.status === 'done') currentMilestone.info.doneCount++;
            else {
              currentMilestone.info.openCount++;
              if (task.status === 'waiting') currentMilestone.info.waitingCount++;
            }
          }
        }
        fileTasks.push(task);
        allTasks.push(task);
      }
    }

    const validMilestones = fileMilestones.filter((ms) => Boolean(ms.targetDate) || ms.totalCount > 0);
    for (const ms of validMilestones) {
      ms.progressPct = ms.totalCount > 0 ? Math.round((ms.doneCount / ms.totalCount) * 100) : 0;
    }

    const noteObj: NoteSummary = {
      path: rel,
      name,
      project,
      mtime,
      tags: fm.tags,
      status: typeof fm.status === 'string' ? fm.status : undefined,
      priority: typeof fm.priority === 'string' ? fm.priority : undefined,
      category: typeof fm.category === 'string' ? fm.category : undefined,
      openTaskCount: fileTasks.filter((t) => t.status === 'todo' || t.status === 'in_progress' || t.status === 'waiting').length,
      doneTaskCount: fileTasks.filter((t) => t.status === 'done').length,
    };

    if (project && projectMap.has(project)) {
      const proj = projectMap.get(project)!;
      proj.recentNotes.push(noteObj);
      proj.tasks.push(...fileTasks);
      if (validMilestones.length > 0) proj.milestones.push(...validMilestones);

      if (name === project) {
        proj.baseNoteExists = true;
        proj.status = noteObj.status || 'active';
        if (Array.isArray(fm.repos)) {
          proj.repos = fm.repos.map((r) => String(r).trim()).filter(Boolean);
        } else if (typeof fm.repos === 'string' && fm.repos.trim()) {
          proj.repos = [fm.repos.trim()];
        }
        proj.ideas = extractSectionBullets(text, /アイデアメモ|Ideas/i);
        const summaryMatch = text.match(/^#\s+[^\n]+\r?\n+([^#\-\n>][^\n]+)/m);
        if (summaryMatch) proj.summary = summaryMatch[1].trim();
      }

      if (proj.isIdeas && name !== proj.name) {
        const concept = extractSectionBullets(text, /一言コンセプト|Concept|Summary/i)[0]?.text || '';
        proj.ideaNotes.push({ ...noteObj, concept, tasks: fileTasks });
      }

      if (fm.tags.includes('issue') && name !== 'LIST') proj.issues.push(noteObj);
      if (fm.tags.includes('plan') || fm.tags.includes('phase')) proj.plans.push(noteObj);
    }
  };

  for (const file of files) {
    processProjectFile(file);
  }
  if (!IDEAS_INSIDE_DEV && existsSync(IDEAS_ROOT)) {
    for (const file of walkMarkdown(IDEAS_ROOT)) {
      processProjectFile(file, IDEAS_DIR_NAME);
    }
  }

  const daily = readDailyData(today);
  allTasks.push(...daily.dailyTasks);

  const normalizeKey = (s: string) =>
    s
      .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '')
      .toLowerCase()
      .replace(/[\s_-]+/g, '');

  const projectMatchKeys = new Map<string, Set<string>>();
  for (const proj of projectMap.values()) {
    const keys = new Set<string>();
    const baseKey = normalizeKey(proj.name);
    if (baseKey) keys.add(baseKey);
    for (const r of proj.repos) {
      const rk = normalizeKey(r);
      if (rk) keys.add(rk);
    }
    const baseNote = proj.recentNotes.find((n) => n.name === proj.name);
    for (const t of baseNote?.tags || []) {
      const tk = normalizeKey(t);
      if (tk && !['app', 'foldernote', 'moc', 'web', 'ios'].includes(tk)) keys.add(tk);
    }
    projectMatchKeys.set(proj.name, keys);
  }

  for (const log of daily.allActivityLogs) {
    const logTags = log.tags
      .filter((t) => !NON_PROJECT_TAG_SET.has(t.toLowerCase()))
      .map(normalizeKey)
      .filter(Boolean);
    for (const proj of projectMap.values()) {
      if (proj.isIdeas) continue;
      const keys = projectMatchKeys.get(proj.name);
      if (!keys) continue;
      if (logTags.some((lt) => keys.has(lt))) {
        if (proj.activityLogs.length < 15) proj.activityLogs.push(log);
      }
    }
  }

  const allMilestones: MilestoneInfo[] = [];
  for (const proj of projectMap.values()) {
    proj.recentNotes.sort((a, b) => b.mtime - a.mtime);
    proj.plans.sort((a, b) => b.mtime - a.mtime);
    proj.ideaNotes.sort((a, b) => b.mtime - a.mtime);
    proj.milestones.sort((a, b) => {
      const aDone = a.totalCount > 0 && a.openCount === 0;
      const bDone = b.totalCount > 0 && b.openCount === 0;
      if (aDone !== bDone) return aDone ? 1 : -1;
      return (a.targetDate || '9999-99-99').localeCompare(b.targetDate || '9999-99-99');
    });
    if (!proj.isIdeas) allMilestones.push(...proj.milestones);
  }

  allMilestones.sort((a, b) => {
    const aDone = a.totalCount > 0 && a.openCount === 0;
    const bDone = b.totalCount > 0 && b.openCount === 0;
    if (aDone !== bDone) return aDone ? 1 : -1;
    return (a.targetDate || '9999-99-99').localeCompare(b.targetDate || '9999-99-99');
  });

  const isPast = (d: string | null) => Boolean(d && d < today);
  const isToday = (d: string | null) => Boolean(d && d === today);
  const isFuture = (d: string | null) => Boolean(d && d > today);
  const isTodayOrPast = (d: string | null) => Boolean(d && d <= today);

  const isOpen = (s: TaskStatus) => s === 'todo' || s === 'in_progress' || s === 'waiting';

  const overdueTasks = allTasks.filter((t) => isOpen(t.status) && (isPast(t.due) || isPast(t.scheduled)));
  const todayTasks = allTasks.filter(
    (t) =>
      (t.status === 'in_progress' && !isPast(t.due) && !isPast(t.scheduled)) ||
      ((t.status === 'todo' || t.status === 'waiting') && (isToday(t.scheduled) || isToday(t.due) || isToday(t.start)))
  );
  const upcomingTasks = allTasks.filter(
    (t) =>
      (t.status === 'todo' || t.status === 'waiting') &&
      !isTodayOrPast(t.scheduled) &&
      !isTodayOrPast(t.due) &&
      (isFuture(t.scheduled) || isFuture(t.due) || isFuture(t.start))
  );
  const focusTasks = allTasks.filter(
    (t) =>
      t.status === 'in_progress' ||
      ((t.status === 'todo' || t.status === 'waiting') && (isTodayOrPast(t.scheduled) || isTodayOrPast(t.due) || isTodayOrPast(t.start)))
  );
  const doneToday = allTasks.filter((t) => t.status === 'done' && t.doneDate === today);
  const backlogTasks = allTasks.filter(
    (t) => (t.status === 'todo' || t.status === 'waiting') && t.project !== DAILY_REL && !t.scheduled && !t.due && !t.start
  );

  const statusRank: Record<TaskStatus, number> = {
    in_progress: 0,
    todo: 1,
    waiting: 2,
    done: 3,
    cancelled: 4,
  };
  const priorityRank: Record<TaskPriority, number> = {
    highest: 0,
    high: 1,
    medium: 2,
    none: 3,
    low: 4,
    lowest: 5,
  };
  const sortTasks = (arr: TaskItem[]) =>
    arr.sort((a, b) => {
      if (a.status !== b.status) return statusRank[a.status] - statusRank[b.status];
      const pa = priorityRank[a.priority];
      const pb = priorityRank[b.priority];
      if (pa !== pb) return pa - pb;
      return (a.scheduled || a.due || '9999').localeCompare(b.scheduled || b.due || '9999');
    });

  sortTasks(overdueTasks);
  sortTasks(todayTasks);
  sortTasks(upcomingTasks);
  sortTasks(focusTasks);
  sortTasks(backlogTasks);

  return {
    today,
    now: new Date().toISOString(),
    vaultName: basename(VAULT_PATH),
    projects: [...projectMap.values()],
    milestones: allMilestones,
    overdueTasks,
    todayTasks,
    upcomingTasks,
    focusTasks,
    doneToday,
    backlogTasks,
    scheduleBlocks: daily.scheduleBlocks,
    daily: {
      todayExists: daily.todayExists,
      todayPath: daily.todayPath,
      focusText: daily.focusText,
      timeline: daily.timeline,
      activityLogs: daily.activityLogs,
      dailyIdeas: daily.dailyIdeas,
      recentDailyCount: daily.recentDailyCount,
      totalDailyCount: daily.totalDailyCount,
    },
    stats: {
      overdueCount: overdueTasks.length,
      todayCount: todayTasks.length,
      upcomingCount: upcomingTasks.length,
      focusCount: focusTasks.length,
      inProgressCount: focusTasks.filter((t) => t.status === 'in_progress').length,
      doneTodayCount: doneToday.length,
      scheduleCount: daily.scheduleBlocks.length,
      totalOpenCount: allTasks.filter((t) => isOpen(t.status)).length,
      dailyIdeasCount: daily.dailyIdeas.length,
      recentDailyCount: daily.recentDailyCount,
      evictedCount,
    },
  };
}

export interface WorktreeSummaryRecord {
  summary: string;
  nextStep: string;
  recommendation?: 'active' | 'merge' | 'cleanup';
  updatedAt: string;
  taskId?: string;
  taskPath?: string;
  taskText?: string;
}

function readWorktreeNotes(): Record<string, WorktreeSummaryRecord> {
  if (!existsSync(WORKTREE_NOTES_PATH)) return {};
  try {
    const parsed = JSON.parse(readFileSync(WORKTREE_NOTES_PATH, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, WorktreeSummaryRecord>) : {};
  } catch {
    return {};
  }
}

export function saveWorktreeSummary(params: {
  path: string;
  summary: string;
  nextStep: string;
  recommendation?: 'active' | 'merge' | 'cleanup';
}): WorktreeSummaryRecord {
  const key = resolve(params.path);
  const notes = readWorktreeNotes();
  const existing = notes[key];
  const record: WorktreeSummaryRecord = {
    summary: params.summary.trim(),
    nextStep: params.nextStep.trim(),
    recommendation: params.recommendation,
    updatedAt: dayjs().toISOString(),
    taskId: existing?.taskId,
    taskPath: existing?.taskPath,
    taskText: existing?.taskText,
  };
  notes[key] = record;
  mkdirSync(dirname(WORKTREE_NOTES_PATH), { recursive: true });
  writeFileSync(WORKTREE_NOTES_PATH, JSON.stringify(notes, null, 2), 'utf8');
  return record;
}

function updateTaskWorktreeComment(params: {
  taskPath: string;
  taskText: string;
  worktreeName?: string;
}) {
  try {
    const full = safeVaultPath(params.taskPath);
    if (!existsSync(full)) return;
    const content = readFileSync(full, 'utf8');
    const lines = content.split(/\r?\n/);
    const needle = params.taskText.trim();
    const idx = lines.findIndex((l) => /^\s*- \[/.test(l) && l.includes(needle));
    if (idx === -1) return;
    let updated = lines[idx].replace(/\s*%%\s*wt:[^\s%]+\s*%%/g, '').trimEnd();
    if (params.worktreeName) {
      updated = `${updated} %% wt:${params.worktreeName} %%`;
    }
    if (updated === lines[idx]) return;
    lines[idx] = updated;
    writeFileSync(full, lines.join('\n'), 'utf8');
    fileCache.delete(full);
  } catch {
    // keep link in worktree-notes.json even if note could not be updated
  }
}

export function linkWorktreeTask(params: {
  path: string;
  taskId?: string;
  taskPath?: string;
  taskText?: string;
}): WorktreeSummaryRecord {
  const key = resolve(params.path);
  const notes = readWorktreeNotes();
  const existing = notes[key];
  const nextTaskPath = params.taskPath?.trim() || undefined;
  const nextTaskText = params.taskText?.trim() || undefined;
  const wtName = basename(key);

  if (nextTaskPath && nextTaskText) {
    updateTaskWorktreeComment({ taskPath: nextTaskPath, taskText: nextTaskText, worktreeName: wtName });
  } else if (existing?.taskPath && existing?.taskText) {
    updateTaskWorktreeComment({ taskPath: existing.taskPath, taskText: existing.taskText });
  }

  const record: WorktreeSummaryRecord = {
    summary: existing?.summary ?? '',
    nextStep: existing?.nextStep ?? '',
    recommendation: existing?.recommendation,
    updatedAt: dayjs().toISOString(),
    taskId: params.taskId?.trim() || undefined,
    taskPath: nextTaskPath,
    taskText: nextTaskText,
  };
  notes[key] = record;
  mkdirSync(dirname(WORKTREE_NOTES_PATH), { recursive: true });
  writeFileSync(WORKTREE_NOTES_PATH, JSON.stringify(notes, null, 2), 'utf8');
  return record;
}

export function createWorktree(params: {
  repo: string;
  name: string;
  branch?: string;
  taskId?: string;
  taskPath?: string;
  taskText?: string;
}): { createdPath: string; branch: string; worktrees: WorktreeInfo[] } {
  const repo = params.repo.trim();
  const name = params.name.trim();
  if (!/^[a-zA-Z0-9._-]+$/.test(repo)) {
    throw new Error(`Invalid repo name: ${repo}`);
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
    throw new Error(`Invalid worktree folder name: ${name}`);
  }
  if (!SOURCE_PATH && !REPO_PATHS[repo]) {
    throw new Error('sourcePath is not configured in koma.config.json');
  }
  const repoDir = resolveRepoDir(repo);
  if (!repoDir) {
    throw new Error(`Git repository not found for ${repo} (checked repoPaths and ${PUBLIC_STUDIO_CONFIG.sourcePathLabel}/${repo})`);
  }
  const targetPath = resolve(dirname(repoDir), name);
  const branch = (params.branch?.trim() || `feat/${name}`).replace(/^refs\/heads\//, '');
  if (!existsSync(targetPath)) {
    try {
      execFileSync('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: repoDir });
      execFileSync('git', ['worktree', 'add', targetPath, branch], { cwd: repoDir, encoding: 'utf8' });
    } catch {
      execFileSync('git', ['worktree', 'add', targetPath, '-b', branch], { cwd: repoDir, encoding: 'utf8' });
    }
  }
  if (params.taskId || params.taskText) {
    linkWorktreeTask({
      path: targetPath,
      taskId: params.taskId,
      taskPath: params.taskPath,
      taskText: params.taskText,
    });
  }
  return { createdPath: targetPath, branch, worktrees: getWorktrees() };
}

export interface RecentActivityReport {
  today: string;
  tomorrow: string;
  now: string;
  sinceMinutes: number;
  conversations: Array<{
    id: string;
    title: string;
    summary: string;
    createTime: string;
    updateTime: string;
    tags: string[];
  }>;
  conversationsAvailable: boolean;
  modifiedNotes: Array<{
    path: string;
    project: string;
    name: string;
    mtime: string;
  }>;
  recentCommits: Array<{
    repo: string;
    branch: string;
    date: string;
    subject: string;
  }>;
  existingTodayLogs: ActivityLogItem[];
}

export async function getRecentActivity(sinceMinutes = 70): Promise<RecentActivityReport> {
  const nowDt = dayjs();
  const today = nowDt.format('YYYY-MM-DD');
  const tomorrow = nowDt.add(1, 'day').format('YYYY-MM-DD');
  const now = nowDt.format('HH:mm');
  const cutoffMs = Date.now() - sinceMinutes * 60 * 1000;

  // 1. Antigravity conversations (if LS env vars are available in MCP server process)
  const conversations: RecentActivityReport['conversations'] = [];
  let conversationsAvailable = false;
  const lsAddr = (process.env.ANTIGRAVITY_LS_ADDRESS || '').trim();
  const csrf = (process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim();
  if (lsAddr && csrf) {
    try {
      const res = await fetch(`http://${lsAddr}/product.v1.ConversationService/ListConversations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': csrf,
        },
        body: JSON.stringify({ pageSize: 25, includeArchived: false }),
      });
      if (res.ok) {
        conversationsAvailable = true;
        const data = (await res.json()) as {
          conversations?: Array<{
            id?: string;
            metadata?: { createTime?: string; tags?: string[] };
            annotations?: { title?: string; tags?: string[] };
            state?: { summary?: string; updateTime?: string };
          }>;
        };
        for (const c of data.conversations || []) {
          const upd = c.state?.updateTime || c.metadata?.createTime || '';
          const updMs = upd ? Date.parse(upd) : 0;
          if (!updMs || updMs < cutoffMs) continue;
          const tags = Array.from(new Set([...(c.metadata?.tags || []), ...(c.annotations?.tags || [])]));
          conversations.push({
            id: c.id || '',
            title: (c.annotations?.title || c.state?.summary || '').trim(),
            summary: (c.state?.summary || '').trim(),
            createTime: c.metadata?.createTime || '',
            updateTime: upd,
            tags,
          });
        }
      }
    } catch {
      // ignore if LS unreachable
    }
  }

  // 2. Recently modified Obsidian notes under projectsDir (and guideFile dir if configured)
  const modifiedNotes: RecentActivityReport['modifiedNotes'] = [];
  const noteRoots = [DEV_ROOT, ...(GUIDE_ROOT ? [GUIDE_ROOT] : []), ...(!IDEAS_INSIDE_DEV ? [IDEAS_ROOT] : [])];
  for (const root of noteRoots) {
    for (const file of walkMarkdown(root)) {
      try {
        const st = statSync(file);
        if (st.mtimeMs < cutoffMs) continue;
        const rel = relative(VAULT_PATH, file).split(sep).join('/');
        const relDev = relative(DEV_ROOT, file).split(sep);
        const project = file.startsWith(DEV_ROOT) && relDev.length > 1 ? relDev[0] : 'Guide';
        modifiedNotes.push({
          path: rel,
          project,
          name: basename(file, '.md'),
          mtime: dayjs(st.mtimeMs).format('YYYY-MM-DD HH:mm'),
        });
      } catch {
        // ignore
      }
    }
  }
  modifiedNotes.sort((a, b) => b.mtime.localeCompare(a.mtime));

  // 3. Recent Git commits across SOURCE_PATH and repoPaths overrides
  const recentCommits: RecentActivityReport['recentCommits'] = [];
  const repoNames = listRepoNames();
  if (repoNames.length > 0) {
    const sinceIso = new Date(cutoffMs).toISOString();
    try {
      for (const repoName of repoNames) {
        const repoDir = resolveRepoDir(repoName);
        if (!repoDir) continue;
        try {
          const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoDir, encoding: 'utf8' }).trim();
          const out = execFileSync('git', ['log', `--since=${sinceIso}`, '-n', '10', '--format=%cI%x09%s'], {
            cwd: repoDir,
            encoding: 'utf8',
          }).trim();
          if (!out) continue;
          for (const line of out.split('\n')) {
            const [date, subject] = line.split('\t');
            if (subject) recentCommits.push({ repo: repoName, branch, date: date || '', subject });
          }
        } catch {
          // skip repo
        }
      }
    } catch {
      // ignore
    }
  }
  recentCommits.sort((a, b) => b.date.localeCompare(a.date));

  const daily = readDailyData(today);

  return {
    today,
    tomorrow,
    now,
    sinceMinutes,
    conversations,
    conversationsAvailable,
    modifiedNotes: modifiedNotes.slice(0, 20),
    recentCommits: recentCommits.slice(0, 20),
    existingTodayLogs: daily.activityLogs,
  };
}

export function getWorktrees(): WorktreeInfo[] {
  const repoNames = listRepoNames();
  if (repoNames.length === 0) return [];
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const notes = readWorktreeNotes();
  const seen = new Set<string>();
  const items: WorktreeInfo[] = [];

  for (const repoName of repoNames) {
    try {
      const repoDir = resolveRepoDir(repoName);
      if (!repoDir) continue;
      for (const block of git(repoDir, 'worktree', 'list', '--porcelain').split('\n\n')) {
        const field = (k: string) => block.match(new RegExp(`^${k} (.*)$`, 'm'))?.[1];
        const wtPath = field('worktree');
        const head = field('HEAD');
        if (!wtPath || !head || seen.has(wtPath)) continue;
        seen.add(wtPath);
        const branch = field('branch')?.replace('refs/heads/', '') ?? '(detached)';
        const prunable = /^prunable/m.test(block);
        let date = '';
        let subject = '';
        try {
          [date, subject] = git(repoDir, 'log', '-1', '--format=%cI%x09%s', head).split('\t');
        } catch {
          // ignore
        }
        let dirty = 0;
        if (!prunable && existsSync(wtPath)) {
          try {
            dirty = git(wtPath, 'status', '--porcelain').split('\n').filter(Boolean).length;
          } catch {
            dirty = 0;
          }
        }
        const saved = notes[resolve(wtPath)];
        items.push({
          repo: repoName,
          path: wtPath,
          branch,
          prunable,
          date: date || '',
          subject: subject || '',
          dirty,
          summary: saved?.summary,
          nextStep: saved?.nextStep,
          recommendation: saved?.recommendation,
          summaryUpdatedAt: saved?.updatedAt,
          taskId: saved?.taskId,
          taskPath: saved?.taskPath,
          taskText: saved?.taskText,
        });
      }
    } catch {
      // skip unreadable repo
    }
  }
  return items.sort((a, b) => b.date.localeCompare(a.date));
}

// --- Writers ---

export function ensureTodayDaily(today = todayStr()): string {
  const existing = findDailyFileForDate(today);
  if (existing) return existing.full;
  const rel = defaultDailyRel(today);
  const dailyPath = join(VAULT_PATH, ...rel.split('/'));
  mkdirSync(dirname(dailyPath), { recursive: true });
  const tplPath = TEMPLATE_ROOT ? join(TEMPLATE_ROOT, 'Daily.md') : '';
  let content = `# 🎯 今日の進め方\n\n- \n\n---\n\n${TIMELINE_HEADING}\n`;
  if (tplPath && existsSync(tplPath)) {
    content = readFileSync(tplPath, 'utf8').replaceAll('{{date}}', today);
  }
  writeFileSync(dailyPath, content, 'utf8');
  return dailyPath;
}

function insertUnderHeading(content: string, headingRegex: RegExp, newLine: string, fallbackHeading: string): string {
  const lines = content.split(/\r?\n/);
  let headingIdx = -1;
  let headingLevel = 2;

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#+)\s+(.*)$/);
    if (m && headingRegex.test(m[2])) {
      headingIdx = i;
      headingLevel = m[1].length;
      break;
    }
  }

  if (headingIdx === -1) {
    return `${content.replace(/\s+$/, '')}\n\n${fallbackHeading}\n\n${newLine}\n`;
  }

  let endIdx = lines.length;
  for (let i = headingIdx + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(#+)\s+/);
    if (m && m[1].length <= headingLevel) {
      endIdx = i;
      break;
    }
  }

  for (let i = headingIdx + 1; i < endIdx; i++) {
    if (/^\s*-\s*(?:\[\s*\]\s*)?$/.test(lines[i])) {
      lines[i] = newLine;
      return lines.join('\n');
    }
  }

  let insertAt = headingIdx + 1;
  for (let i = endIdx - 1; i > headingIdx; i--) {
    if (lines[i].trim() !== '' && lines[i].trim() !== '---') {
      insertAt = i + 1;
      break;
    }
  }
  if (insertAt === headingIdx + 1) lines.splice(insertAt, 0, '', newLine);
  else lines.splice(insertAt, 0, newLine);
  return lines.join('\n');
}

function validIsoDate(d?: string | null): string | null {
  if (!d) return null;
  const s = d.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function insertBeforeTrailingDates(line: string, token: string): string {
  if (/\s+[➕✅]\s*\d{4}-\d{2}-\d{2}/.test(line)) {
    return line.replace(/(\s+[➕✅]\s*\d{4}-\d{2}-\d{2})/, ` ${token}$1`);
  }
  return `${line.trimEnd()} ${token}`;
}

export function applyTaskUpdate(params: {
  path: string;
  line?: number;
  rawLine?: string;
  action: 'cycle' | 'setStatus' | 'toggleToday' | 'setDates' | 'setPriority';
  status?: TaskStatus;
  priority?: TaskPriority;
  scheduledDate?: string | null;
  dueDate?: string | null;
}) {
  const full = safeVaultPath(params.path);
  const content = readFileSync(full, 'utf8');
  const lines = content.split(/\r?\n/);

  let targetIdx =
    typeof params.line === 'number' && params.rawLine && lines[params.line] === params.rawLine ? params.line : -1;
  if (targetIdx === -1 && params.rawLine) targetIdx = lines.findIndex((l) => l === params.rawLine);
  if (
    targetIdx === -1 &&
    typeof params.line === 'number' &&
    params.line >= 0 &&
    params.line < lines.length &&
    /^\s*- \[/.test(lines[params.line])
  ) {
    targetIdx = params.line;
  }
  if (targetIdx === -1) throw new Error('Task line not found');

  let updated = lines[targetIdx];
  const today = todayStr();

  if (params.action === 'cycle' || params.action === 'setStatus') {
    const currentSym = updated.match(/^(\s*- \[)([ xX\/\-?])(\])/)?.[2] ?? ' ';
    const nextSym =
      params.action === 'cycle'
        ? currentSym === ' '
          ? '/'
          : currentSym === '/' || currentSym === '?'
            ? 'x'
            : ' '
        : params.status === 'in_progress'
          ? '/'
          : params.status === 'waiting'
            ? '?'
            : params.status === 'done'
              ? 'x'
              : params.status === 'cancelled'
                ? '-'
                : ' ';
    updated = updated.replace(/^(\s*- \[)[ xX\/\-?](\])/, `$1${nextSym}$2`);
    updated = updated.replace(/\s*✅\s*\d{4}-\d{2}-\d{2}/g, '');
    if (nextSym === 'x') updated = `${updated.trimEnd()} ✅ ${today}`;
  } else if (params.action === 'toggleToday') {
    if (new RegExp(`⏳\\s*${today}`).test(updated)) {
      updated = updated.replace(/\s*⏳\s*\d{4}-\d{2}-\d{2}/g, '').trimEnd();
    } else if (/⏳\s*\d{4}-\d{2}-\d{2}/.test(updated)) {
      updated = updated.replace(/⏳\s*\d{4}-\d{2}-\d{2}/, `⏳ ${today}`);
    } else {
      updated = insertBeforeTrailingDates(updated, `⏳ ${today}`);
    }
  } else if (params.action === 'setDates') {
    if (params.scheduledDate !== undefined) {
      const sd = validIsoDate(params.scheduledDate);
      updated = updated.replace(/\s*⏳\s*\d{4}-\d{2}-\d{2}/g, '').trimEnd();
      if (sd) {
        if (/\s+📅\s*\d{4}-\d{2}-\d{2}/.test(updated)) {
          updated = updated.replace(/(\s+📅\s*\d{4}-\d{2}-\d{2})/, ` ⏳ ${sd}$1`);
        } else {
          updated = insertBeforeTrailingDates(updated, `⏳ ${sd}`);
        }
      }
    }
    if (params.dueDate !== undefined) {
      const dd = validIsoDate(params.dueDate);
      updated = updated.replace(/\s*📅\s*\d{4}-\d{2}-\d{2}/g, '').trimEnd();
      if (dd) {
        updated = insertBeforeTrailingDates(updated, `📅 ${dd}`);
      }
    }
  } else if (params.action === 'setPriority' && params.priority) {
    const emoji = PRIORITY_EMOJI[params.priority] || '';
    updated = updated.replace(/\s*[🔺⏫🔼🔽⏬]/g, '');
    if (emoji) {
      if (/\s+[⏳📅🛫➕✅]\s*\d{4}-\d{2}-\d{2}/.test(updated)) {
        updated = updated.replace(/(\s+[⏳📅🛫➕✅]\s*\d{4}-\d{2}-\d{2})/, ` ${emoji}$1`);
      } else {
        updated = `${updated.trimEnd()} ${emoji}`;
      }
    }
  }

  lines[targetIdx] = updated;
  writeFileSync(full, lines.join('\n'), 'utf8');
  fileCache.delete(full);
  return { ok: true, line: targetIdx, updated };
}

function formatMultilineEntry(firstLineBuilder: (first: string) => string, rawText: string): string {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd());
  const first = (lines.shift() || '').trim();
  const head = firstLineBuilder(first);
  const rest = lines.filter((l, i, arr) => l.trim() !== '' || (i > 0 && i < arr.length - 1));
  if (!rest.length) return head;
  return [head, ...rest.map((l) => (l.trim() ? `  ${l}` : ''))].join('\n');
}

export function applyCapture(params: {
  target?: 'daily-idea' | 'daily-task' | 'app-task' | 'app-idea' | 'new-idea';
  kind?: 'task' | 'idea';
  project?: string;
  text?: string;
  title?: string;
  concept?: string;
  scheduleToday?: boolean;
  scheduledDate?: string;
  dueDate?: string;
  priority?: TaskPriority;
}) {
  const today = todayStr();
  const time = dayjs().format('HH:mm');
  const clean = (params.text || '').trim();
  const projName = (params.project || '').trim();
  const schedDate = validIsoDate(params.scheduledDate) || (params.scheduleToday ? today : null);
  const dueDate = validIsoDate(params.dueDate);
  const taskSuffix = (includeSched: boolean) => {
    const parts: string[] = [];
    if (params.priority && PRIORITY_EMOJI[params.priority]) parts.push(PRIORITY_EMOJI[params.priority]);
    if (includeSched && schedDate) parts.push(`⏳ ${schedDate}`);
    if (dueDate) parts.push(`📅 ${dueDate}`);
    parts.push(`➕ ${today}`);
    return parts.length ? ` ${parts.join(' ')}` : '';
  };

  // Resolve unified (kind + optional project) routing rule
  let resolvedTarget = params.target;
  if (!resolvedTarget && params.kind) {
    if (params.kind === 'idea') resolvedTarget = projName ? 'app-idea' : 'daily-idea';
    else resolvedTarget = projName ? 'app-task' : 'daily-task';
  }

  if (resolvedTarget === 'daily-idea') {
    if (!clean) throw new Error('Text is required');
    const dailyPath = ensureTodayDaily(today);
    const content = readFileSync(dailyPath, 'utf8');
    const hasTag = IDEA_TAG_TEST.test(clean);
    const entry = formatMultilineEntry((first) => `- ${time} ${first}${hasTag ? '' : ` #${IDEA_TAG}`}`, clean);
    writeFileSync(dailyPath, insertUnderHeading(content, TIMELINE_HEADING_REGEX, entry, TIMELINE_HEADING), 'utf8');
    fileCache.delete(dailyPath);
    return { ok: true, path: relative(VAULT_PATH, dailyPath).split(sep).join('/') };
  }

  if (resolvedTarget === 'daily-task') {
    if (!clean) throw new Error('Text is required');
    const dailyPath = ensureTodayDaily(today);
    let content = readFileSync(dailyPath, 'utf8');
    const taskLine = formatMultilineEntry((first) => `- [ ] ${first}${taskSuffix(Boolean(validIsoDate(params.scheduledDate)))}`, clean);

    if (!/^##\s+(?:✅\s*)?(?:今日のタスク|タスク|Tasks)/m.test(content)) {
      if (TIMELINE_LINE_REGEX.test(content)) {
        content = content.replace(TIMELINE_LINE_REGEX, `## ✅ タスク\n\n${taskLine}\n\n---\n\n$1`);
      } else {
        content = `${content.replace(/\s+$/, '')}\n\n## ✅ タスク\n\n${taskLine}\n`;
      }
    } else {
      content = insertUnderHeading(content, /今日のタスク|^✅?\s*タスク$|^Tasks$/i, taskLine, '## ✅ タスク');
    }
    writeFileSync(dailyPath, content, 'utf8');
    fileCache.delete(dailyPath);
    return { ok: true, path: relative(VAULT_PATH, dailyPath).split(sep).join('/') };
  }

  if (resolvedTarget === 'new-idea') {
    const rawTitle = (params.title || clean).trim();
    if (!rawTitle) throw new Error('Title is required');
    const safeName = rawTitle.replace(/[\\/:*?"<>|]/g, '-').slice(0, 60);
    mkdirSync(IDEAS_ROOT, { recursive: true });
    const filePath = join(IDEAS_ROOT, `${safeName}.md`);
    const tplPath = TEMPLATE_ROOT ? join(TEMPLATE_ROOT, 'Idea.md') : '';
    let content = '';
    if (tplPath && existsSync(tplPath)) {
      content = readFileSync(tplPath, 'utf8').replaceAll('{{date}}', today).replaceAll('{{title}}', rawTitle);
      if (params.concept) {
        content = insertUnderHeading(content, /一言コンセプト|Concept/i, `- ${params.concept}`, '## 一言コンセプト');
      }
    } else {
      content = `---\ntags:\n  - app-idea\nstatus: seed\npriority: medium\ndate: "${today}"\n---\n\n# ${rawTitle}\n\n## 一言コンセプト\n\n- ${params.concept || ''}\n\n## ✅ 次の一歩（Tasks）\n\n- [ ] Define MVP scope ➕ ${today}\n`;
    }
    writeFileSync(filePath, content, 'utf8');
    fileCache.delete(filePath);
    return { ok: true, path: `${IDEAS_REL}/${safeName}.md` };
  }

  if (!clean) throw new Error('Text is required');
  const targetProject = projName || IDEAS_DIR_NAME;
  const targetRel =
    !IDEAS_INSIDE_DEV && targetProject === IDEAS_DIR_NAME
      ? `${IDEAS_REL}/${IDEAS_DIR_NAME}.md`
      : `${PROJECTS_REL}/${targetProject}/${targetProject}.md`;
  const basePath = safeVaultPath(targetRel);
  if (!existsSync(basePath)) {
    mkdirSync(dirname(basePath), { recursive: true });
    writeFileSync(
      basePath,
      `---\ntags:\n  - app\n  - folder-note\nstatus: active\ndate: "${today}"\n---\n\n# ${targetProject}\n\n## 💡 アイデアメモ\n\n- \n\n## ✅ やりたいこと・次の一歩\n\n- \n`,
      'utf8'
    );
  }
  const content = readFileSync(basePath, 'utf8');

  if (resolvedTarget === 'app-idea') {
    const entry = formatMultilineEntry((first) => `- ${first}`, clean);
    writeFileSync(basePath, insertUnderHeading(content, /アイデアメモ|Ideas/i, entry, '## 💡 アイデアメモ'), 'utf8');
    fileCache.delete(basePath);
    return { ok: true, path: targetRel };
  }

  const taskLine = formatMultilineEntry((first) => `- [ ] ${first}${taskSuffix(true)}`, clean);
  writeFileSync(
    basePath,
    insertUnderHeading(content, /やりたいこと|次の一歩|Tasks/i, taskLine, '## ✅ やりたいこと・次の一歩'),
    'utf8'
  );
  fileCache.delete(basePath);
  return { ok: true, path: targetRel };
}

function normTime(t: string): string {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) throw new Error('Invalid time format (HH:mm)');
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

export function getScheduleForDate(dateStr?: string): {
  date: string;
  exists: boolean;
  scheduleBlocks: ScheduleBlock[];
  activityLogs: ActivityLogItem[];
} {
  const date = validIsoDate(dateStr) || todayStr();
  const found = findDailyFileForDate(date);
  if (!found) {
    return { date, exists: false, scheduleBlocks: [], activityLogs: [] };
  }
  const { text } = readMarkdownFast(found.full);
  if (!text) {
    return { date, exists: true, scheduleBlocks: [], activityLogs: [] };
  }
  return {
    date,
    exists: true,
    scheduleBlocks: parseScheduleBlocks(text),
    activityLogs: parseActivityLogs(text, date, found.rel),
  };
}

export function addScheduleBlock(params: {
  date?: string;
  start: string;
  end?: string;
  title: string;
  kind?: 'event' | 'block';
}) {
  const cleanTitle = (params.title || '').trim();
  if (!cleanTitle) throw new Error('Title is required');
  const s = normTime(params.start);
  const e = params.end ? normTime(params.end) : '';
  const timeRange = e ? `${s}-${e}` : s;
  const hasTag = SCHEDULE_TAG_TEST.test(cleanTitle);
  const suffix = hasTag ? '' : ` #${SCHEDULE_TAG}`;
  const line = params.kind === 'event' ? `- ${timeRange} ${cleanTitle}${suffix}` : `- [ ] ${timeRange} ${cleanTitle}${suffix}`;

  const targetDate = validIsoDate(params.date) || todayStr();
  const dailyPath = ensureTodayDaily(targetDate);
  const content = readFileSync(dailyPath, 'utf8');
  writeFileSync(dailyPath, insertUnderHeading(content, TIMELINE_HEADING_REGEX, line, TIMELINE_HEADING), 'utf8');
  fileCache.delete(dailyPath);
  return { ok: true, date: targetDate, path: relative(VAULT_PATH, dailyPath).split(sep).join('/') };
}

export function updateScheduleBlock(params: { date?: string; line?: number; rawLine?: string; start: string; end: string }) {
  const targetDate = validIsoDate(params.date) || todayStr();
  const dailyPath = ensureTodayDaily(targetDate);
  const content = readFileSync(dailyPath, 'utf8');
  const lines = content.split(/\r?\n/);
  let idx =
    typeof params.line === 'number' && params.rawLine && lines[params.line] === params.rawLine ? params.line : -1;
  if (idx === -1 && params.rawLine) idx = lines.findIndex((l) => l === params.rawLine);
  if (idx === -1) throw new Error('Schedule item not found');

  const s = normTime(params.start);
  const e = normTime(params.end);
  lines[idx] = lines[idx].replace(/(\d{1,2}:\d{2})(?:\s*[-–〜~]\s*(\d{1,2}:\d{2}))?/, `${s}-${e}`);
  writeFileSync(dailyPath, lines.join('\n'), 'utf8');
  fileCache.delete(dailyPath);
  return { ok: true, date: targetDate };
}

export function toggleScheduleBlock(params: { date?: string; line?: number; rawLine?: string }) {
  const targetDate = validIsoDate(params.date) || todayStr();
  const dailyPath = ensureTodayDaily(targetDate);
  const content = readFileSync(dailyPath, 'utf8');
  const lines = content.split(/\r?\n/);
  let idx =
    typeof params.line === 'number' && params.rawLine && lines[params.line] === params.rawLine ? params.line : -1;
  if (idx === -1 && params.rawLine) idx = lines.findIndex((l) => l === params.rawLine);
  if (idx === -1) throw new Error('Schedule item not found');

  if (/^\s*-\s+\[ \]/.test(lines[idx])) lines[idx] = lines[idx].replace(/^(\s*-\s+)\[ \]/, '$1[x]');
  else if (/^\s*-\s+\[[xX]\]/.test(lines[idx])) lines[idx] = lines[idx].replace(/^(\s*-\s+)\[[xX]\]/, '$1[ ]');
  else lines[idx] = lines[idx].replace(/^(\s*-\s+)/, '$1[x] ');
  writeFileSync(dailyPath, lines.join('\n'), 'utf8');
  fileCache.delete(dailyPath);
  return { ok: true, date: targetDate };
}

export function deleteScheduleBlock(params: { date?: string; line?: number; rawLine?: string }) {
  const targetDate = validIsoDate(params.date) || todayStr();
  const dailyPath = ensureTodayDaily(targetDate);
  const content = readFileSync(dailyPath, 'utf8');
  const lines = content.split(/\r?\n/);
  let idx =
    typeof params.line === 'number' && params.rawLine && lines[params.line] === params.rawLine ? params.line : -1;
  if (idx === -1 && params.rawLine) idx = lines.findIndex((l) => l === params.rawLine);
  if (idx === -1) throw new Error('Schedule item not found');
  lines.splice(idx, 1);
  writeFileSync(dailyPath, lines.join('\n'), 'utf8');
  fileCache.delete(dailyPath);
  return { ok: true, date: targetDate };
}

export interface VaultNoteBlock {
  id: string;
  startLine: number;
  endLine: number;
  markdown: string;
  preview: string;
}

function splitMarkdownBlocks(rawText: string): { content: string; blocks: VaultNoteBlock[]; frontmatter: Record<string, unknown> } {
  const parsed = matter(rawText);
  const allLines = rawText.split(/\r?\n/);

  let bodyStartIdx = 0;
  if (allLines[0]?.trim() === '---') {
    for (let i = 1; i < allLines.length; i++) {
      if (allLines[i].trim() === '---') {
        bodyStartIdx = i + 1;
        break;
      }
    }
  }

  const blocks: VaultNoteBlock[] = [];
  let i = bodyStartIdx;
  while (i < allLines.length) {
    if (!allLines[i].trim()) {
      i++;
      continue;
    }

    const startIdx = i;
    const line = allLines[i];

    // Fenced code block
    if (/^```/.test(line.trim())) {
      i++;
      while (i < allLines.length && !/^```/.test(allLines[i].trim())) i++;
      if (i < allLines.length) i++;
    } else if (/^#{1,6}\s/.test(line)) {
      // Heading as its own selectable block
      i++;
    } else {
      // Paragraph / list / blockquote / table until blank line, heading, or fence
      i++;
      while (
        i < allLines.length &&
        allLines[i].trim() &&
        !/^#{1,6}\s/.test(allLines[i]) &&
        !/^```/.test(allLines[i].trim())
      ) {
        i++;
      }
    }

    const slice = allLines.slice(startIdx, i);
    const md = slice.join('\n').trim();
    if (!md) continue;
    const startLine = startIdx + 1;
    const endLine = i;
    const preview = md
      .replace(/^#+\s*/, '')
      .replace(/[*_`[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 48);
    blocks.push({
      id: `b_${startLine}_${endLine}`,
      startLine,
      endLine,
      markdown: md,
      preview,
    });
  }

  return {
    content: parsed.content.trim(),
    blocks,
    frontmatter: (parsed.data || {}) as Record<string, unknown>,
  };
}

export function readVaultNote(relPath: string): {
  path: string;
  title: string;
  content: string;
  blocks: VaultNoteBlock[];
  frontmatter: Record<string, unknown>;
} {
  const full = safeVaultPath(relPath);
  if (!existsSync(full)) {
    throw new Error(`Note not found: ${relPath}`);
  }
  const { text, evicted } = readMarkdownFast(full);
  if (evicted && !text) {
    throw new Error(`This note is stored in iCloud only (not downloaded locally): ${relPath}`);
  }
  const { content, blocks, frontmatter } = splitMarkdownBlocks(text);
  const title =
    (typeof frontmatter.title === 'string' && frontmatter.title.trim()) ||
    basename(relPath, '.md');
  return {
    path: relPath,
    title,
    content,
    blocks,
    frontmatter,
  };
}

export function promoteDailyIdea(params: {
  sourcePath: string;
  line?: number;
  rawLine?: string;
  destinationType: 'new-idea' | 'app-idea' | 'app-task';
  project?: string;
  title?: string;
  text: string;
}) {
  const res =
    params.destinationType === 'new-idea'
      ? applyCapture({ target: 'new-idea', title: params.title || params.text.slice(0, 30), concept: params.text })
      : params.destinationType === 'app-task'
        ? applyCapture({ target: 'app-task', project: params.project, text: params.text, scheduleToday: false })
        : applyCapture({ target: 'app-idea', project: params.project, text: params.text });

  const full = safeVaultPath(params.sourcePath);
  const content = readFileSync(full, 'utf8');
  const lines = content.split(/\r?\n/);
  let idx =
    typeof params.line === 'number' && params.rawLine && lines[params.line] === params.rawLine ? params.line : -1;
  if (idx === -1 && params.rawLine) idx = lines.findIndex((l) => l === params.rawLine);
  if (idx !== -1) {
    lines[idx] = lines[idx].replace(IDEA_TAG_STRIP, `#${IDEA_TAG}-moved`);
    writeFileSync(full, lines.join('\n'), 'utf8');
    fileCache.delete(full);
  }
  return { ok: true, destination: res.path };
}
