import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps/app-with-deps';
import dayjs from 'dayjs';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Folder,
  GitBranch,
  Home,
  Hourglass,
  Layers,
  Lightbulb,
  Menu,
  MessageCircle,
  Moon,
  MoonStar,
  Paperclip,
  Play,
  Plus,
  RefreshCw,
  Sun,
  Sunrise,
  Target,
  X,
} from 'lucide-react';
import ScheduleTimeline from '@/components/ScheduleTimeline';
import TaskRow, { stripLeadingEmoji } from '@/components/TaskRow';
import type {
  ActivityLogItem,
  ActivityTodoItem,
  MilestoneInfo,
  ProjectInfo,
  ScheduleBlock,
  TaskItem,
  VaultState,
  WorktreeInfo,
} from '@/lib/types';

interface NoteBlock {
  id: string;
  startLine: number;
  endLine: number;
  markdown: string;
  preview: string;
}

interface NotePayload {
  path: string;
  title: string;
  content: string;
  blocks?: NoteBlock[];
  frontmatter: Record<string, unknown>;
}

interface PublicStudioConfig {
  pluginId: string;
  title: string;
  vaultName: string;
  projectsDir: string;
  dailyDir: string;
  ideasDir: string;
  guideFile: string;
  hasSourcePath: boolean;
  sourcePathLabel: string;
  timelineHeading: string;
  activityTags: string[];
  scheduleTag: string;
  ideaTag: string;
}

const DEFAULT_STUDIO_CONFIG: PublicStudioConfig = {
  pluginId: 'koma',
  title: 'Koma',
  vaultName: 'Vault',
  projectsDir: 'Projects',
  dailyDir: 'Daily',
  ideasDir: 'Ideas',
  guideFile: '',
  hasSourcePath: false,
  sourcePathLabel: '',
  timelineHeading: '# Timeline',
  activityTags: ['実績', 'meeting'],
  scheduleTag: 'schedule',
  ideaTag: 'idea',
};

interface DateSchedulePayload {
  date: string;
  exists: boolean;
  scheduleBlocks: ScheduleBlock[];
  activityLogs: ActivityLogItem[];
}

interface StudioToolPayload {
  vault?: VaultState;
  vaultPath?: string;
  studioConfig?: PublicStudioConfig;
  initialSpace?: string;
  worktrees?: WorktreeInfo[];
  note?: NotePayload;
  schedule?: DateSchedulePayload;
}

function ProgressRing({ pct, size = 76, stroke = 7, label = '' }: { pct: number; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - Math.min(100, Math.max(0, pct)) / 100);
  return (
    <div className="relative grid place-items-center shrink-0" style={{ width: size, height: size }}>
      <svg className="-rotate-90 w-full h-full" viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" className="stroke-base-300/70" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          className="stroke-primary transition-all duration-300"
          style={{ strokeDasharray: c, strokeDashoffset: offset }}
        />
      </svg>
      <div className="absolute text-center">
        <div className={`font-mono font-bold ${size < 60 ? 'text-[11px]' : 'text-base leading-none'}`}>{Math.round(pct)}%</div>
        {label && <div className="text-[10px] opacity-60 mt-0.5 font-mono">{label}</div>}
      </div>
    </div>
  );
}

function getGreeting() {
  const h = new Date().getHours();
  if (h < 5) return { text: 'Late Night Session', Icon: MoonStar };
  if (h < 12) return { text: 'Good Morning', Icon: Sunrise };
  if (h < 18) return { text: 'Good Afternoon', Icon: Sun };
  return { text: 'Good Evening', Icon: Moon };
}

function MarkdownView({ content }: { content: string }) {
  const html = useMemo(() => {
    const raw = marked.parse(content || '_Empty note_', { async: false, breaks: true, gfm: true }) as string;
    return typeof window !== 'undefined' ? DOMPurify.sanitize(raw) : raw;
  }, [content]);
  return <div className="md-body" dangerouslySetInnerHTML={{ __html: html }} />;
}

function matchProjectWorktrees(project: ProjectInfo, list: WorktreeInfo[] | null): WorktreeInfo[] {
  if (!list || list.length === 0) return [];
  if (project.repos && project.repos.length > 0) {
    const allowed = new Set(project.repos.map((r) => r.toLowerCase()));
    return list.filter((w) => allowed.has(w.repo.toLowerCase()));
  }
  const key = stripLeadingEmoji(project.name).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!key) return [];
  return list.filter((w) => {
    const repoKey = w.repo.toLowerCase().replace(/[^a-z0-9]/g, '');
    const dirName = (w.path.split('/').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return repoKey.includes(key) || dirName.includes(key);
  });
}

function WorktreeCard({
  w,
  canMessage,
  onAnalyze,
  onStart,
  onUnlink,
}: {
  w: WorktreeInfo;
  canMessage: boolean;
  onAnalyze: (wt: WorktreeInfo) => void;
  onStart: (wt: WorktreeInfo) => void;
  onUnlink: (wt: WorktreeInfo) => void;
}) {
  const dirName = w.path.split('/').pop() || w.repo;
  const daysAgo = w.date ? dayjs().diff(dayjs(w.date), 'day') : 0;
  const isStale = w.prunable || daysAgo >= 30;
  const recBadge =
    w.recommendation === 'merge'
      ? { label: 'Ready to merge', cls: 'badge-accent' }
      : w.recommendation === 'cleanup'
        ? { label: 'Cleanup', cls: 'badge-warning' }
        : w.recommendation === 'active'
          ? { label: 'Active', cls: 'badge-info' }
          : null;

  return (
    <div className="card bg-base-200/60 border border-base-300/70 rounded-xl">
      <div className="card-body p-3.5 gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-sm truncate">{dirName}</span>
              {dirName !== w.repo && <span className="text-[11px] opacity-55 font-mono">({w.repo})</span>}
            </div>
            <div className="font-mono text-xs opacity-70 truncate mt-0.5">{w.branch}</div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1 shrink-0">
            {w.dirty > 0 && <span className="badge badge-error badge-xs">{w.dirty} modified</span>}
            {w.prunable && <span className="badge badge-warning badge-xs">Prunable</span>}
            {!w.prunable && isStale && <span className="badge badge-warning badge-xs">Stale {daysAgo}d</span>}
            {recBadge && <span className={`badge badge-xs ${recBadge.cls}`}>{recBadge.label}</span>}
          </div>
        </div>

        {w.summary || w.nextStep ? (
          <div className="rounded-lg bg-base-100/90 border border-base-300/70 p-2.5 text-xs space-y-1 min-w-0 break-words [overflow-wrap:anywhere]">
            {w.summary && <div className="leading-snug">{w.summary}</div>}
            {w.nextStep && (
              <div className="text-[11px] opacity-80">
                <span className="font-semibold">Next:</span> {w.nextStep}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs opacity-65 line-clamp-2 break-words [overflow-wrap:anywhere]">{w.subject || '(no commit message)'}</p>
        )}

        {w.taskText && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-primary/10 border border-primary/30 px-2.5 py-1.5 text-xs">
            <span className="truncate font-medium">Task: {w.taskText}</span>
            <button
              type="button"
              className="btn btn-ghost btn-xs btn-square h-5 w-5 min-h-0 shrink-0"
              title="Unlink task"
              onClick={() => onUnlink(w)}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[11px] font-mono opacity-50">
            {w.date ? w.date.slice(0, 10) : ''}
            {w.summaryUpdatedAt ? ` · AI ${dayjs(w.summaryUpdatedAt).format('M/D')}` : ''}
          </span>
          {canMessage && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="btn btn-xs btn-ghost border border-base-300/80 bg-base-100 rounded-lg gap-1"
                onClick={() => onAnalyze(w)}
              >
                <MessageCircle className="w-3 h-3" />
                <span>{w.summary ? 'Re-check' : 'Analyze'}</span>
              </button>
              <button
                type="button"
                className="btn btn-xs btn-primary rounded-lg gap-1"
                onClick={() => onStart(w)}
              >
                <Play className="w-3 h-3" />
                <span>Start</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MilestoneRow({
  ms,
  today,
  showProject,
  onSelect,
}: {
  ms: MilestoneInfo;
  today: string;
  showProject?: boolean;
  onSelect?: () => void;
}) {
  const isCompleted = ms.totalCount > 0 && ms.openCount === 0;
  const daysLeft = ms.targetDate ? dayjs(ms.targetDate).diff(dayjs(today), 'day') : null;
  const isOverdue = !isCompleted && daysLeft !== null && daysLeft < 0;
  const isSoon = !isCompleted && daysLeft !== null && daysLeft >= 0 && daysLeft <= 7;
  const dateLabel = ms.targetDate
    ? dayjs(ms.targetDate).year() !== dayjs(today).year()
      ? dayjs(ms.targetDate).format('YYYY/M/D')
      : dayjs(ms.targetDate).format('M/D')
    : '';

  const content = (
    <div className="space-y-1.5 min-w-0">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0 flex-1 flex-wrap">
          <Target className={`w-3.5 h-3.5 shrink-0 ${isCompleted ? 'text-accent' : 'opacity-70'}`} />
          {showProject && ms.project && (
            <span className="text-xs font-medium opacity-70 shrink-0">{stripLeadingEmoji(ms.project)}</span>
          )}
          <span className={`text-sm font-semibold min-w-0 break-words [overflow-wrap:anywhere] ${isCompleted ? 'line-through opacity-60' : ''}`}>
            {ms.title}
          </span>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono shrink-0">
          {ms.targetDate && (
            <span className={isOverdue ? 'text-error font-semibold' : isSoon ? 'text-warning font-semibold' : 'opacity-70'}>
              Due {dateLabel}
              {daysLeft !== null && !isCompleted && (
                <span className="ml-1">
                  ({daysLeft < 0 ? `${Math.abs(daysLeft)}d over` : daysLeft === 0 ? 'today' : `${daysLeft}d left`})
                </span>
              )}
            </span>
          )}
          <span className="opacity-65">
            {ms.doneCount}/{ms.totalCount}
          </span>
        </div>
      </div>
      <progress
        className={`progress w-full h-1.5 ${isCompleted ? 'progress-accent' : isOverdue ? 'progress-error' : 'progress-primary'}`}
        value={ms.progressPct}
        max={100}
      />
    </div>
  );

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={onSelect}
        className="w-full text-left rounded-xl border border-base-300/70 bg-base-200/50 hover:border-primary transition-colors p-3"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-base-300/70 bg-base-200/50 p-3">
      {content}
    </div>
  );
}

function ActivityLogCard({
  log,
  highlighted,
  showDate,
  showProject,
  canMessage,
  onResume,
  onToggleTodo,
}: {
  log: ActivityLogItem;
  highlighted: boolean;
  showDate?: boolean;
  showProject?: boolean;
  canMessage: boolean;
  onResume: () => void;
  onToggleTodo?: (todo: ActivityTodoItem) => Promise<void>;
}) {
  const todos = log.todos || [];
  return (
    <div
      id={log.id}
      className={`rounded-xl border p-3.5 space-y-2.5 transition-all ${
        highlighted
          ? 'bg-primary/15 border-primary ring-2 ring-primary/50'
          : 'bg-base-200/55 border-base-300/70'
      }`}
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-x-2 gap-y-0.5 min-w-0 flex-1 flex-wrap">
          <span className="text-[11px] font-mono opacity-60 shrink-0">
            {showDate ? `${dayjs(log.date).format('M/D')} ` : ''}
            {log.time}
          </span>
          {log.kindTag && log.kindTag !== '実績' && (
            <span className="badge badge-xs badge-accent font-medium shrink-0">#{log.kindTag}</span>
          )}
          {showProject && log.project && <span className="text-xs font-medium opacity-70 shrink-0">#{log.project}</span>}
          <span className="text-sm font-semibold min-w-0 break-words [overflow-wrap:anywhere]">{log.title}</span>
        </div>
        {canMessage && log.next.length > 0 && (
          <button
            type="button"
            className="btn btn-xs btn-ghost border border-base-300/80 bg-base-100 rounded-lg gap-1 shrink-0"
            onClick={onResume}
          >
            <MessageCircle className="w-3 h-3" />
            <span>Resume</span>
          </button>
        )}
      </div>

      {(log.done.length > 0 || log.next.length > 0 || todos.length > 0) && (
        <div className="space-y-2 min-w-0">
          {log.done.length > 0 && (
            <div className="border-l-2 border-base-300 pl-3 space-y-1 min-w-0">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider opacity-55">Done</div>
              <ul className="list-disc pl-4 space-y-0.5 text-xs opacity-85 break-words [overflow-wrap:anywhere]">
                {log.done.map((d, idx) => (
                  <li key={idx}>{d}</li>
                ))}
              </ul>
            </div>
          )}

          {log.next.length > 0 && (
            <div className="border-l-2 border-primary pl-3 space-y-1 min-w-0">
              <div className="text-[10.5px] font-bold uppercase tracking-wider opacity-90">Next</div>
              <ul className="list-disc pl-4 space-y-0.5 text-xs font-medium break-words [overflow-wrap:anywhere]">
                {log.next.map((n, idx) => (
                  <li key={idx}>{n}</li>
                ))}
              </ul>
            </div>
          )}

          {todos.length > 0 && (
            <div className="border-l-2 border-accent pl-3 space-y-1 min-w-0">
              <div className="text-[10.5px] font-bold uppercase tracking-wider opacity-85">Todo</div>
              <ul className="space-y-1 text-xs break-words [overflow-wrap:anywhere]">
                {todos.map((td, idx) => {
                  const isDone = td.status === 'done';
                  const isWaiting = td.status === 'waiting';
                  return (
                    <li key={`${td.line}_${idx}`} className="flex items-start gap-2 min-w-0">
                      <button
                        type="button"
                        className={`btn btn-xs btn-circle h-4 w-4 min-h-0 mt-0.5 shrink-0 ${
                          isDone ? 'btn-accent' : isWaiting ? 'btn-warning' : 'btn-ghost border-base-300'
                        }`}
                        title="Toggle todo"
                        disabled={!onToggleTodo}
                        onClick={() => onToggleTodo && void onToggleTodo(td)}
                      >
                        {isDone ? (
                          <Check className="w-2.5 h-2.5" />
                        ) : isWaiting ? (
                          <Hourglass className="w-2.5 h-2.5" />
                        ) : null}
                      </button>
                      <span className={`min-w-0 flex-1 leading-snug ${isDone ? 'line-through opacity-55' : 'font-medium'}`}>
                        {td.text}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function McpStudioApp() {
  const appRef = useRef<App | null>(null);
  const [vault, setVault] = useState<VaultState | null>(null);
  const [studioConfig, setStudioConfig] = useState<PublicStudioConfig>(DEFAULT_STUDIO_CONFIG);
  const [worktrees, setWorktrees] = useState<WorktreeInfo[] | null>(null);
  const [activeSpace, setActiveSpace] = useState('today');
  const [todayTab, setTodayTab] = useState<'today' | 'upcoming' | 'backlog'>('today');
  const [appTaskFilter, setAppTaskFilter] = useState<'open' | 'in_progress' | 'waiting' | 'done' | 'all'>('open');
  const [promoteDest, setPromoteDest] = useState<Record<string, string>>({});
  const [focusTaskId, setFocusTaskId] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [canMessage, setCanMessage] = useState(false);
  const [canUpdateContext, setCanUpdateContext] = useState(false);
  const [wtModal, setWtModal] = useState<{
    repo: string;
    name: string;
    branch: string;
    taskId: string;
    appName: string;
  } | null>(null);
  const [wtBusy, setWtBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [readingNote, setReadingNote] = useState<NotePayload | null>(null);
  const [selectedBlockIds, setSelectedBlockIds] = useState<string[]>([]);
  const [attachedWholeNote, setAttachedWholeNote] = useState(false);
  const [loadingNote, setLoadingNote] = useState(false);
  const [pendingScrollLogId, setPendingScrollLogId] = useState<string | null>(null);
  const [highlightedLogId, setHighlightedLogId] = useState<string | null>(null);
  const [scheduleDate, setScheduleDate] = useState<string>('');
  const [dateSchedule, setDateSchedule] = useState<DateSchedulePayload | null>(null);
  const [loadingScheduleDate, setLoadingScheduleDate] = useState(false);
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  );
  const manualThemeRef = useRef(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const daisyTheme = themeMode === 'dark' ? 'sunset' : 'pastel';
    document.documentElement.setAttribute('data-theme', daisyTheme);
    document.documentElement.style.colorScheme = themeMode;
  }, [themeMode]);

  const toggleThemeMode = () => {
    manualThemeRef.current = true;
    setThemeMode((cur) => (cur === 'dark' ? 'light' : 'dark'));
  };
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2200);
  }, []);

  useEffect(() => {
    if (!pendingScrollLogId) return;
    const targetId = pendingScrollLogId;
    const raf = requestAnimationFrame(() => {
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightedLogId(targetId);
        setTimeout(() => {
          setHighlightedLogId((cur) => (cur === targetId ? null : cur));
        }, 2000);
      }
      setPendingScrollLogId(null);
    });
    return () => cancelAnimationFrame(raf);
  }, [pendingScrollLogId, activeSpace]);

  const applyPayload = useCallback((payload?: StudioToolPayload) => {
    if (!payload) return;
    if (payload.studioConfig) setStudioConfig(payload.studioConfig);
    if (payload.vault) setVault(payload.vault);
    if (payload.schedule) setDateSchedule(payload.schedule);
    if (payload.initialSpace) setActiveSpace(payload.initialSpace);
  }, []);

  const callTool = useCallback(async (name: string, args: Record<string, unknown> = {}) => {
    const app = appRef.current;
    if (!app) throw new Error('MCP App not connected');
    const result = await app.callServerTool({ name, arguments: args });
    if (result.isError) {
      const txt = result.content?.find((c) => c.type === 'text');
      throw new Error(txt && 'text' in txt ? txt.text : 'Tool call failed');
    }
    return (result.structuredContent || {}) as StudioToolPayload;
  }, []);

  const refreshState = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await callTool('studio_get_state');
      applyPayload(data);
      if (scheduleDate && data.vault && scheduleDate !== data.vault.today) {
        const sched = await callTool('studio_get_schedule', { date: scheduleDate });
        if (sched.schedule) setDateSchedule(sched.schedule);
      }
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to refresh vault');
    } finally {
      setRefreshing(false);
    }
  }, [callTool, applyPayload, scheduleDate]);

  const loadWorktrees = useCallback(async () => {
    setWorktrees(null);
    try {
      const data = await callTool('studio_get_worktrees');
      setWorktrees(data.worktrees || []);
    } catch {
      setWorktrees([]);
    }
  }, [callTool]);

  const openNoteReader = useCallback(
    async (relPath: string) => {
      setLoadingNote(true);
      setSelectedBlockIds([]);
      setAttachedWholeNote(false);
      try {
        const data = await callTool('studio_read_note', { path: relPath });
        if (data.note) setReadingNote(data.note);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not open note');
      } finally {
        setLoadingNote(false);
      }
    },
    [callTool, showToast]
  );

  const syncNoteContext = useCallback(
    async (note: NotePayload, blockIds: string[], wholeNote: boolean) => {
      const app = appRef.current;
      if (!app || !canUpdateContext) return;
      const blocks = note.blocks || [];
      const selected = blocks.filter((b) => blockIds.includes(b.id));

      if (!wholeNote && selected.length === 0) {
        await app.updateModelContext({ content: [] }).catch(() => {});
        return;
      }

      const vaultPrefix = studioConfig.vaultName || vault?.vaultName || 'Vault';
      if (wholeNote) {
        await app
          .updateModelContext({
            content: [
              {
                type: 'text',
                text: `Obsidian Vault Note: ${vaultPrefix}/${note.path}\nTitle: ${note.title}\n\n${note.content.slice(0, 6000)}`,
                _meta: {
                  'com.google.antigravity/ui': {
                    label: `${note.title}.md`,
                    description: `${vaultPrefix}/${note.path}`,
                  },
                },
              },
            ],
          })
          .catch(() => {});
        return;
      }

      await app
        .updateModelContext({
          content: selected.map((b) => {
            const lineLabel = b.startLine === b.endLine ? `L${b.startLine}` : `L${b.startLine}-${b.endLine}`;
            return {
              type: 'text' as const,
              text: `Obsidian Vault Note Excerpt: ${vaultPrefix}/${note.path} (${lineLabel})\n\n${b.markdown}`,
              _meta: {
                'com.google.antigravity/ui': {
                  label: `${note.title} (${lineLabel})`,
                  description: b.preview || `${vaultPrefix}/${note.path} ${lineLabel}`,
                  group: { label: `${note.title} (${selected.length})` },
                },
              },
            };
          }),
        })
        .catch(() => {});
    },
    [canUpdateContext, studioConfig.vaultName, vault?.vaultName]
  );

  const toggleBlockSelection = (blockId: string) => {
    if (!readingNote || !canUpdateContext) return;
    const next = selectedBlockIds.includes(blockId)
      ? selectedBlockIds.filter((id) => id !== blockId)
      : [...selectedBlockIds, blockId];
    setAttachedWholeNote(false);
    setSelectedBlockIds(next);
    void syncNoteContext(readingNote, next, false);
    if (next.length > 0) showToast(`Attached ${next.length} block${next.length > 1 ? 's' : ''} to chat`);
    else showToast('Cleared chat context');
  };

  const toggleWholeNoteAttach = () => {
    if (!readingNote || !canUpdateContext) return;
    const nextWhole = !attachedWholeNote;
    setAttachedWholeNote(nextWhole);
    setSelectedBlockIds([]);
    void syncNoteContext(readingNote, [], nextWhole);
    showToast(nextWhole ? `Attached ${readingNote.title}.md to chat` : 'Cleared chat context');
  };

  useEffect(() => {
    let active = true;
    const app = new App({ name: 'Koma', version: '1.0.0' }, {});
    appRef.current = app;

    app.ontoolresult = (result) => {
      if (!active) return;
      const payload = (result.structuredContent || {}) as StudioToolPayload;
      applyPayload(payload);
    };

    app.onhostcontextchanged = (ctx) => {
      if (ctx.theme && !manualThemeRef.current) {
        setThemeMode(ctx.theme === 'dark' ? 'dark' : 'light');
      }
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    };

    app
      .connect()
      .then(async () => {
        if (!active) return;
        const ctx = app.getHostContext();
        if (ctx?.theme && !manualThemeRef.current) {
          setThemeMode(ctx.theme === 'dark' ? 'dark' : 'light');
        }
        if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
        const caps = app.getHostCapabilities();
        setCanMessage(Boolean(caps?.message));
        setCanUpdateContext(Boolean(caps?.updateModelContext));
        try {
          const data = await callTool('studio_get_state');
          if (active) applyPayload(data);
        } catch (err) {
          if (active) setErrorMsg(err instanceof Error ? err.message : 'Failed to load vault');
        }
      })
      .catch((err) => {
        if (active) setErrorMsg(err instanceof Error ? err.message : 'Failed to connect MCP App');
      });

    const onVis = () => {
      if (document.visibilityState === 'visible' && appRef.current) {
        void refreshState();
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [applyPayload, callTool, refreshState]);

  const apps = useMemo(() => (vault ? vault.projects.filter((p) => !p.isIdeas) : []), [vault]);
  const ideasProj = useMemo(() => vault?.projects.find((p) => p.isIdeas), [vault]);

  const focusTask = useMemo(() => {
    if (!vault) return null;
    const pool = [...vault.focusTasks, ...vault.backlogTasks];
    if (focusTaskId) {
      const found = pool.find((t) => t.id === focusTaskId && t.status !== 'done');
      if (found) return found;
    }
    return vault.focusTasks.find((t) => t.status === 'in_progress') || vault.focusTasks[0] || null;
  }, [vault, focusTaskId]);

  const sendToConversation = useCallback(
    async (text: string, opts?: { newThread?: boolean }) => {
      const app = appRef.current;
      if (!app || !canMessage) {
        showToast('Open from side pane to message Antigravity');
        return;
      }
      try {
        await app.sendMessage({
          role: 'user',
          content: [{ type: 'text', text }],
          ...(opts?.newThread ? { _meta: { 'com.google.antigravity/message': { target: 'new' } } } : {}),
        });
        showToast(opts?.newThread ? 'Started new thread (check Conversations list)' : 'Sent to conversation');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to send message');
      }
    },
    [canMessage, showToast]
  );

  const attachTaskContext = useCallback(
    async (task: TaskItem) => {
      const app = appRef.current;
      if (!app || !canUpdateContext) return;
      try {
        await app.updateModelContext({
          content: [
            {
              type: 'text',
              text: `Focus Task: "${task.text}" (project: ${task.project}, file: ${task.path}, line: ${task.line}${task.scheduled ? `, scheduled: ${task.scheduled}` : ''}${task.due ? `, due: ${task.due}` : ''})`,
              _meta: {
                'com.google.antigravity/ui': {
                  label: `${stripLeadingEmoji(task.project)}: ${task.text.slice(0, 28)}`,
                  description: `${task.path} L${task.line}`,
                },
              },
            },
          ],
        });
      } catch {
        // ignore if unsupported
      }
    },
    [canUpdateContext]
  );

  const handleTaskUpdate = async (task: TaskItem, action: 'cycle' | 'toggleToday') => {
    const data = await callTool('studio_update_task', {
      path: task.path,
      line: task.line,
      rawLine: task.rawLine,
      action,
    });
    applyPayload(data);
    showToast(action === 'toggleToday' ? 'Updated Today schedule' : 'Updated task status');
  };

  const handleToggleWait = async (task: TaskItem) => {
    const nextStatus = task.status === 'waiting' ? 'todo' : 'waiting';
    const data = await callTool('studio_update_task', {
      path: task.path,
      line: task.line,
      rawLine: task.rawLine,
      action: 'setStatus',
      status: nextStatus,
    });
    applyPayload(data);
    showToast(nextStatus === 'waiting' ? 'Marked as Waiting (- [?])' : 'Cleared Waiting');
  };

  const handleToggleActivityTodo = async (todo: ActivityTodoItem) => {
    const nextStatus = todo.status === 'done' ? 'todo' : 'done';
    const data = await callTool('studio_update_task', {
      path: todo.path,
      line: todo.line,
      rawLine: todo.rawLine,
      action: 'setStatus',
      status: nextStatus,
    });
    applyPayload(data);
    if (scheduleDate && data.vault && scheduleDate !== data.vault.today) {
      const sched = await callTool('studio_get_schedule', { date: scheduleDate });
      if (sched.schedule) setDateSchedule(sched.schedule);
    }
    showToast(nextStatus === 'done' ? 'Completed todo' : 'Reopened todo');
  };

  const handlePinFocus = async (task: TaskItem) => {
    setFocusTaskId(task.id);
    if (task.status === 'todo') {
      const data = await callTool('studio_update_task', {
        path: task.path,
        line: task.line,
        rawLine: task.rawLine,
        action: 'setStatus',
        status: 'in_progress',
      });
      applyPayload(data);
    }
    void attachTaskContext(task);
    showToast('Pinned to Focus');
  };

  const handleChangeScheduleDate = useCallback(
    async (nextDate: string) => {
      setScheduleDate(nextDate);
      if (vault && nextDate === vault.today) {
        setDateSchedule(null);
        return;
      }
      setLoadingScheduleDate(true);
      try {
        const data = await callTool('studio_get_schedule', { date: nextDate });
        if (data.schedule) setDateSchedule(data.schedule);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to load schedule');
      } finally {
        setLoadingScheduleDate(false);
      }
    },
    [callTool, showToast, vault]
  );

  const activeScheduleDate = scheduleDate || vault?.today || '';

  const handleScheduleTask = async (task: TaskItem, start: string, end: string) => {
    const targetDate = activeScheduleDate || vault?.today;
    const data = await callTool('studio_schedule', {
      action: 'add',
      date: targetDate,
      start,
      end,
      title: `${stripLeadingEmoji(task.project)}: ${task.text}`,
      kind: 'block',
    });
    applyPayload(data);
    const label = targetDate && vault && targetDate !== vault.today ? `${dayjs(targetDate).format('M/D')} ` : '';
    showToast(`Scheduled ${label}${start}-${end}`);
  };

  if (!vault) {
    return (
      <div className="fixed inset-0 h-[100dvh] overflow-hidden grid place-items-center bg-base-200 p-4">
        {errorMsg ? (
          <div className="card bg-base-100 border border-error/40 rounded-2xl max-w-sm">
            <div className="card-body p-5 gap-3 text-center">
              <div className="font-bold text-sm text-error">Failed to load {studioConfig.title}</div>
              <p className="text-xs opacity-75">{errorMsg}</p>
              <button type="button" className="btn btn-sm btn-primary rounded-xl" onClick={() => void refreshState()}>
                Retry
              </button>
            </div>
          </div>
        ) : (
          <span className="loading loading-dots loading-md" />
        )}
      </div>
    );
  }

  const totalToday = vault.stats.focusCount + vault.stats.doneTodayCount;
  const pct = totalToday ? (vault.stats.doneTodayCount / totalToday) * 100 : 0;
  const ideasCount = (ideasProj?.ideaNotes.length || 0) + vault.daily.dailyIdeas.length;

  const todayLists = {
    upcoming: vault.upcomingTasks,
    backlog: vault.backlogTasks.slice(0, 20),
  };

  const activeApp = apps.find((p) => p.name === activeSpace);
  const selectSpace = (id: string) => {
    setActiveSpace(id);
    setSidebarOpen(false);
    if (
      studioConfig.hasSourcePath &&
      (id === 'worktrees' || id === 'projects' || apps.some((a) => a.name === id)) &&
      worktrees === null
    ) {
      void loadWorktrees();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const analyzeWorktree = (wt: WorktreeInfo) => {
    const dirName = wt.path.split('/').pop() || wt.repo;
    void sendToConversation(
      `Worktree「${dirName}」（path: ${wt.path} / repo: ${wt.repo} / branch: ${wt.branch} / dirty: ${wt.dirty} / last commit: ${wt.date.slice(0, 10)}）の git status・直近コミット・差分を確認して、①何をしているブランチか ②次どうすべきか（続行／マージ／古ければ削除クリーンアップ）を簡潔にまとめ、save_worktree_summary ツールで ${studioConfig.title} にも保存して！`
    );
  };

  const startInWorktree = (wt: WorktreeInfo, appName?: string) => {
    const dirName = wt.path.split('/').pop() || wt.repo;
    const vName = studioConfig.vaultName || vault.vaultName;
    const docRefs = [
      appName ? `${vName}/${studioConfig.projectsDir}/${appName}/Document/SPEC.md と DESIGN.md` : '',
      studioConfig.guideFile ? `${vName}/${studioConfig.guideFile}` : '',
    ]
      .filter(Boolean)
      .join('、');
    const lines = [
      `${wt.path}（ブランチ: ${wt.branch}）で作業を開始します。`,
      wt.taskText ? `対象タスク: ${wt.taskText}` : '',
      docRefs ? `関連ドキュメント: ${docRefs} を参照して進めてください。` : '',
      `まず git status と現状を確認して、${dirName} で進める次の手順を提案してください。`,
    ].filter(Boolean);
    void sendToConversation(lines.join('\n'), { newThread: true });
  };

  const unlinkWorktreeTask = async (wt: WorktreeInfo) => {
    const app = appRef.current;
    if (!app) return;
    try {
      const result = await app.callServerTool({
        name: 'studio_link_worktree',
        arguments: { path: wt.path, taskId: '', taskPath: '', taskText: '' },
      });
      const list = (result.structuredContent as { worktrees?: WorktreeInfo[] } | undefined)?.worktrees;
      if (Array.isArray(list)) setWorktrees(list);
      showToast('Unlinked task');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to unlink task');
    }
  };

  const submitCreateWorktree = async () => {
    const app = appRef.current;
    if (!app || !wtModal) return;
    const name = wtModal.name.trim();
    if (!name) {
      showToast('Enter a worktree folder name');
      return;
    }
    const appObj = apps.find((a) => a.name === wtModal.appName);
    const taskObj = appObj?.tasks.find((t) => t.id === wtModal.taskId);
    setWtBusy(true);
    try {
      const result = await app.callServerTool({
        name: 'studio_create_worktree',
        arguments: {
          repo: wtModal.repo,
          name,
          branch: wtModal.branch.trim() || `feat/${name}`,
          taskId: taskObj?.id || '',
          taskPath: taskObj?.path || '',
          taskText: taskObj?.text || '',
        },
      });
      const sc = result.structuredContent as { worktrees?: WorktreeInfo[]; createdPath?: string; branch?: string } | undefined;
      if (Array.isArray(sc?.worktrees)) setWorktrees(sc.worktrees);
      const created = sc?.worktrees?.find((w) => w.path === sc.createdPath);
      setWtModal(null);
      showToast(`Created ${name}`);
      if (created && canMessage) {
        startInWorktree(created, wtModal.appName);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create worktree');
    } finally {
      setWtBusy(false);
    }
  };

  const analyzeProjectWorktrees = (appName: string, list: WorktreeInfo[]) => {
    const summaryLines = list
      .map((w) => `- ${w.path} (branch: ${w.branch}, dirty: ${w.dirty}, date: ${w.date.slice(0, 10)}${w.prunable ? ', prunable' : ''})`)
      .join('\n');
    void sendToConversation(
      `${stripLeadingEmoji(appName)} の Worktrees をまとめて棚卸ししてほしい！各 Worktree の git status・直近コミット・差分を確認して「何をしているか」「次どうすべきか（active / merge / cleanup）」を整理し、それぞれ save_worktree_summary ツールで ${studioConfig.title} の画面に反映して：\n${summaryLines}`
    );
  };

  const currentSpaceTitle =
    activeSpace === 'today'
      ? 'Home'
      : activeSpace === 'ideas'
        ? 'Ideas'
        : activeSpace === 'projects'
          ? 'Projects'
          : activeSpace === 'worktrees'
            ? 'Worktrees'
            : stripLeadingEmoji(activeSpace);

  const viewingScheduleDate = scheduleDate || vault.today;
  const isViewingTodaySchedule = viewingScheduleDate === vault.today;
  const displayedScheduleBlocks =
    !isViewingTodaySchedule && dateSchedule?.date === viewingScheduleDate
      ? dateSchedule.scheduleBlocks
      : vault.scheduleBlocks;
  const displayedActivityLogs =
    !isViewingTodaySchedule && dateSchedule?.date === viewingScheduleDate
      ? dateSchedule.activityLogs
      : vault.daily.activityLogs;

  const { text: greetingLabel, Icon: GreetingIcon } = getGreeting();

  return (
    <>
      <div className={`mcp-shell ${sidebarOpen ? 'sidebar-open' : ''}`}>
        {/* Narrow / Mobile Slim Top Header */}
        <header className="min-[960px]:hidden sticky top-0 z-20 navbar h-12 min-h-0 py-0 px-3 bg-base-100/95 backdrop-blur border-b border-base-300/80">
          <div className="flex-none">
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square rounded-xl"
              aria-label="Open menu"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 min-w-0 px-2">
            <span className="font-bold text-sm truncate block">{currentSpaceTitle}</span>
          </div>
          <div className="flex-none flex items-center gap-1">
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square rounded-xl"
              title={themeMode === 'dark' ? 'Switch to Pastel (Light)' : 'Switch to Sunset (Dark)'}
              onClick={toggleThemeMode}
            >
              {themeMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {studioConfig.guideFile && (
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-square rounded-xl"
                title="Guide / Policy"
                onClick={() => void openNoteReader(studioConfig.guideFile)}
              >
                <FileText className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square rounded-xl"
              title="Refresh Vault"
              onClick={() => void refreshState()}
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </header>

        <div className="mcp-sidebar-backdrop" onClick={() => setSidebarOpen(false)} />

        {/* Desktop & Slide-in Drawer Sidebar */}
        <aside className="mcp-sidebar bg-base-100 border-r border-base-300/80">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-primary text-primary-content flex items-center justify-center">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <div className="font-bold text-sm tracking-tight leading-tight">{studioConfig.title}</div>
                <div className="text-[11px] opacity-60">{vault.vaultName}</div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="btn btn-ghost btn-xs btn-square rounded-lg"
                title={themeMode === 'dark' ? 'Switch to Pastel (Light)' : 'Switch to Sunset (Dark)'}
                onClick={toggleThemeMode}
              >
                {themeMode === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs btn-square rounded-lg"
                title="Refresh Vault"
                onClick={() => void refreshState()}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                className="min-[960px]:hidden btn btn-ghost btn-xs btn-square rounded-lg"
                title="Close menu"
                onClick={() => setSidebarOpen(false)}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto flex flex-col gap-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider opacity-50 px-2 pt-2">Dashboard</div>
            {[
              { id: 'today', label: 'Home', icon: Home, count: vault.stats.focusCount },
              { id: 'ideas', label: 'Ideas', icon: Lightbulb, count: ideasCount },
              { id: 'projects', label: 'Projects', icon: Folder, count: apps.length },
            ].map((s) => {
              const Icon = s.icon;
              const active = activeSpace === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`btn btn-sm justify-start gap-2 rounded-xl w-full ${active ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => selectSpace(s.id)}
                >
                  <Icon className="w-4 h-4 opacity-80" />
                  <span className="truncate flex-1 text-left font-medium">{s.label}</span>
                  <span className={`text-[11px] font-mono ${active ? 'opacity-90' : 'opacity-45'}`}>{s.count}</span>
                </button>
              );
            })}

            <div className="text-[11px] font-semibold uppercase tracking-wider opacity-50 px-2 pt-3">Projects</div>
            {apps.map((p) => {
              const open = p.tasks.filter((t) => t.status === 'todo' || t.status === 'in_progress' || t.status === 'waiting').length;
              const active = activeSpace === p.name;
              return (
                <button
                  key={p.name}
                  type="button"
                  className={`btn btn-sm justify-start gap-2 rounded-xl w-full ${active ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => selectSpace(p.name)}
                >
                  <Folder className="w-4 h-4 opacity-80" />
                  <span className="truncate flex-1 text-left font-medium">{stripLeadingEmoji(p.name)}</span>
                  <span className={`text-[11px] font-mono ${active ? 'opacity-90' : 'opacity-45'}`}>{open}</span>
                </button>
              );
            })}

            {(studioConfig.guideFile || studioConfig.hasSourcePath) && (
              <>
                <div className="text-[11px] font-semibold uppercase tracking-wider opacity-50 px-2 pt-3">Docs &amp; Dev</div>
                {studioConfig.guideFile && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost justify-start gap-2 rounded-xl w-full"
                    onClick={() => {
                      setSidebarOpen(false);
                      void openNoteReader(studioConfig.guideFile);
                    }}
                  >
                    <FileText className="w-4 h-4 opacity-80" />
                    <span className="truncate flex-1 text-left font-medium">Policy / Guide</span>
                  </button>
                )}
                {studioConfig.hasSourcePath && (
                  <button
                    type="button"
                    className={`btn btn-sm justify-start gap-2 rounded-xl w-full ${activeSpace === 'worktrees' ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => selectSpace('worktrees')}
                  >
                    <GitBranch className="w-4 h-4 opacity-80" />
                    <span className="truncate flex-1 text-left font-medium">Worktrees</span>
                    {worktrees !== null && <span className="text-[11px] font-mono opacity-45">{worktrees.length}</span>}
                  </button>
                )}
              </>
            )}
          </nav>

          <div className="mt-auto pt-2">
            <div className="card bg-base-200/80 border border-base-300/70 rounded-2xl">
              <div className="card-body p-3">
                <div className="flex items-center gap-3">
                  <ProgressRing pct={pct} size={44} stroke={5} />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">Daily Progress</div>
                    <div className="text-[11px] opacity-65 font-mono">
                      {vault.stats.doneTodayCount} / {totalToday} done
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="mcp-main">
          <div className="max-w-5xl mx-auto space-y-4">
            {activeSpace === 'today' && (
              <>
                <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                  <div className="card-body p-4 sm:p-5 gap-4">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-2xl bg-primary/25 text-base-content flex items-center justify-center shrink-0">
                          <GreetingIcon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-mono opacity-60">{dayjs(vault.today).format('ddd, MMM D, YYYY')}</div>
                          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight mt-0.5 truncate">{greetingLabel}</h1>
                        </div>
                      </div>
                      <ProgressRing pct={pct} size={74} stroke={7} label={`${vault.stats.doneTodayCount}/${totalToday}`} />
                    </div>
                    <div
                      className={`stats bg-base-200/50 border border-base-300/70 w-full grid ${
                        vault.stats.overdueCount > 0 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
                      }`}
                    >
                      <button
                        type="button"
                        className="stat px-2.5 sm:px-3 py-2.5 text-left hover:bg-base-200/90 transition-colors"
                        onClick={() => setTodayTab('today')}
                      >
                        <div className="stat-title text-[11px] sm:text-xs truncate">In Progress</div>
                        <div className="stat-value text-lg sm:text-xl font-mono">{vault.stats.inProgressCount}</div>
                      </button>
                      <div className="stat px-2.5 sm:px-3 py-2.5">
                        <div className="stat-title text-[11px] sm:text-xs truncate">Scheduled</div>
                        <div className="stat-value text-lg sm:text-xl font-mono">{vault.stats.scheduleCount}</div>
                      </div>
                      <button
                        type="button"
                        className="stat px-2.5 sm:px-3 py-2.5 text-left hover:bg-base-200/90 transition-colors"
                        onClick={() => selectSpace('ideas')}
                      >
                        <div className="stat-title text-[11px] sm:text-xs truncate">Inbox Ideas</div>
                        <div className="stat-value text-lg sm:text-xl font-mono">{vault.stats.dailyIdeasCount}</div>
                      </button>
                      {vault.stats.overdueCount > 0 && (
                        <button
                          type="button"
                          className="stat px-2.5 sm:px-3 py-2.5 text-left hover:bg-base-200/90 transition-colors"
                          onClick={() => setTodayTab('today')}
                        >
                          <div className="stat-title text-[11px] sm:text-xs text-error truncate">Overdue</div>
                          <div className="stat-value text-lg sm:text-xl font-mono text-error">{vault.stats.overdueCount}</div>
                        </button>
                      )}
                    </div>
                  </div>
                </section>

                {focusTask && (
                  <section className="card bg-neutral text-neutral-content rounded-2xl">
                    <div className="card-body p-3.5 sm:px-5 sm:py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-[180px] flex-1">
                          <div className="text-[11px] font-semibold uppercase tracking-wider opacity-75">Now</div>
                          <div className="text-sm sm:text-base font-semibold mt-0.5 break-words">
                            {focusTask.text}{' '}
                            <span className="text-xs font-normal opacity-70 ml-1">· {stripLeadingEmoji(focusTask.project)}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            className="btn btn-sm btn-accent rounded-xl"
                            onClick={async () => {
                              const data = await callTool('studio_update_task', {
                                path: focusTask.path,
                                line: focusTask.line,
                                rawLine: focusTask.rawLine,
                                action: 'setStatus',
                                status: 'done',
                              });
                              setFocusTaskId('');
                              applyPayload(data);
                              showToast('Focus task completed');
                            }}
                          >
                            Done
                          </button>
                          {focusTaskId && (
                            <button type="button" className="btn btn-sm btn-ghost rounded-xl" onClick={() => setFocusTaskId('')}>
                              Unpin
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {(() => {
                  const seenProjects = new Set<string>();
                  const activeMilestones = (vault.milestones || []).filter((m) => {
                    if (m.totalCount > 0 && m.openCount === 0) return false;
                    if (seenProjects.has(m.project)) return false;
                    seenProjects.add(m.project);
                    return true;
                  });
                  if (activeMilestones.length === 0) return null;
                  return (
                    <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                      <div className="card-body p-4 sm:p-5 gap-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-base font-bold tracking-tight">Milestones</h2>
                          <span className="text-xs font-mono opacity-50">{activeMilestones.length}</span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {activeMilestones.map((ms) => (
                            <MilestoneRow
                              key={ms.id}
                              ms={ms}
                              today={vault.today}
                              showProject
                              onSelect={() => selectSpace(ms.project)}
                            />
                          ))}
                        </div>
                      </div>
                    </section>
                  );
                })()}

                <div className="day-plan-grid">
                  <div className="min-w-0">
                    <div role="tablist" className="tabs tabs-lifted px-2 sm:px-4 -mb-px relative z-10 overflow-x-auto max-w-full">
                      {(
                        [
                          ['today', 'Today', vault.stats.todayCount + vault.stats.overdueCount, vault.stats.overdueCount > 0],
                          ['upcoming', 'Upcoming', vault.stats.upcomingCount, false],
                          ['backlog', 'Backlog', vault.backlogTasks.length, false],
                        ] as const
                      ).map(([key, label, cnt, hasOverdue]) => (
                        <button
                          key={key}
                          role="tab"
                          type="button"
                          aria-selected={todayTab === key}
                          className={`tab gap-1 sm:gap-1.5 px-2.5 sm:px-4 font-medium text-xs sm:text-sm whitespace-nowrap [--tab-bg:oklch(var(--b1))] [--tab-border-color:oklch(var(--b3))] ${
                            todayTab === key ? 'tab-active font-semibold' : 'opacity-65 hover:opacity-100'
                          }`}
                          onClick={() => setTodayTab(key)}
                        >
                          <span>{label}</span>
                          <span className={`text-[11px] font-mono ${hasOverdue ? 'text-error font-bold' : 'opacity-50'}`}>
                            {cnt}
                          </span>
                        </button>
                      ))}
                    </div>

                    <section className="card bg-base-100 border border-base-300 rounded-2xl">
                      <div className="card-body p-4 sm:p-5 gap-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div>
                            <h2 className="text-base font-bold tracking-tight">Tasks</h2>
                            <p className="text-xs opacity-60">Schedule tasks onto the timeline or hit Play to start one now.</p>
                          </div>
                          {canMessage && (
                            <button
                              type="button"
                              className="btn btn-xs btn-outline rounded-lg gap-1"
                              onClick={() =>
                                void sendToConversation(
                                  '各プロジェクトのマイルストーン（期日・進捗）と今日の予定・タイムライン・タスクを見て、空き時間にどれを入れるか一緒に Day Plan を組んで！'
                                )
                              }
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>Plan my day</span>
                            </button>
                          )}
                        </div>

                      {todayTab === 'today' ? (
                        <div className="space-y-3">
                          {vault.overdueTasks.length > 0 && (
                            <div className="space-y-2">
                              <div className="text-[11px] font-semibold uppercase tracking-wider text-error px-0.5">
                                Overdue ({vault.overdueTasks.length})
                              </div>
                              {vault.overdueTasks.map((t) => (
                                <TaskRow
                                  key={t.id}
                                  task={t}
                                  today={vault.today}
                                  vaultName={vault.vaultName}
                                  scheduleBlocks={displayedScheduleBlocks}
                                  onUpdate={handleTaskUpdate}
                                  onToggleWait={handleToggleWait}
                                  onPinFocus={handlePinFocus}
                                  onSchedule={handleScheduleTask}
                                  onOpenNote={(p) => void openNoteReader(p)}
                                  onAskDot={(tk) =>
                                    void sendToConversation(
                                      `タスク「${tk.text}」（${tk.project} / ${tk.path} L${tk.line}）の進め方とやる日（⏳）・期日（📅）を一緒に相談したい！`
                                    )
                                  }
                                />
                              ))}
                            </div>
                          )}

                          {vault.todayTasks.length > 0 ? (
                            <div className="space-y-2">
                              {vault.todayTasks.map((t) => (
                                <TaskRow
                                  key={t.id}
                                  task={t}
                                  today={vault.today}
                                  vaultName={vault.vaultName}
                                  scheduleBlocks={displayedScheduleBlocks}
                                  onUpdate={handleTaskUpdate}
                                  onToggleWait={handleToggleWait}
                                  onPinFocus={handlePinFocus}
                                  onSchedule={handleScheduleTask}
                                  onOpenNote={(p) => void openNoteReader(p)}
                                  onAskDot={(tk) =>
                                    void sendToConversation(
                                      `タスク「${tk.text}」（${tk.project} / ${tk.path} L${tk.line}）の進め方とやる日（⏳）・期日（📅）を一緒に相談したい！`
                                    )
                                  }
                                />
                              ))}
                            </div>
                          ) : vault.overdueTasks.length === 0 && vault.doneToday.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-base-300 p-6 text-center text-xs opacity-60">
                              No tasks scheduled for today.
                            </div>
                          ) : null}

                          {vault.doneToday.length > 0 && (
                            <div className="space-y-2 pt-2 border-t border-base-300/70">
                              <div className="text-[11px] font-semibold uppercase tracking-wider opacity-50 px-0.5">
                                Completed Today ({vault.doneToday.length})
                              </div>
                              {vault.doneToday.map((t) => (
                                <TaskRow
                                  key={t.id}
                                  task={t}
                                  today={vault.today}
                                  vaultName={vault.vaultName}
                                  scheduleBlocks={displayedScheduleBlocks}
                                  onUpdate={handleTaskUpdate}
                                  onToggleWait={handleToggleWait}
                                  onPinFocus={handlePinFocus}
                                  onSchedule={handleScheduleTask}
                                  onOpenNote={(p) => void openNoteReader(p)}
                                  onAskDot={(tk) =>
                                    void sendToConversation(
                                      `タスク「${tk.text}」（${tk.project} / ${tk.path} L${tk.line}）について相談したい！`
                                    )
                                  }
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {todayLists[todayTab].length > 0 ? (
                            todayLists[todayTab].map((t) => (
                              <TaskRow
                                key={t.id}
                                task={t}
                                today={vault.today}
                                vaultName={vault.vaultName}
                                scheduleBlocks={displayedScheduleBlocks}
                                onUpdate={handleTaskUpdate}
                                onToggleWait={handleToggleWait}
                                onPinFocus={handlePinFocus}
                                onSchedule={handleScheduleTask}
                                onOpenNote={(p) => void openNoteReader(p)}
                                onAskDot={(tk) =>
                                  void sendToConversation(
                                    `タスク「${tk.text}」（${tk.project} / ${tk.path} L${tk.line}）の進め方とやる日（⏳）・期日（📅）を一緒に相談したい！`
                                  )
                                }
                              />
                            ))
                          ) : (
                            <div className="rounded-xl border border-dashed border-base-300 p-6 text-center text-xs opacity-60">
                              No tasks in this view.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </section>
                  </div>

                  {/* Day-scoped container: ‹ [ Date Lifted Tab ] › -> Schedule + Activity Log */}
                  {(() => {
                    const yesterdayStr = dayjs(vault.today).subtract(1, 'day').format('YYYY-MM-DD');
                    const tomorrowStr = dayjs(vault.today).add(1, 'day').format('YYYY-MM-DD');
                    const dayTitle =
                      viewingScheduleDate === vault.today
                        ? 'Today'
                        : viewingScheduleDate === yesterdayStr
                          ? 'Yesterday'
                          : viewingScheduleDate === tomorrowStr
                            ? 'Tomorrow'
                            : dayjs(viewingScheduleDate).format('ddd');
                    return (
                      <div>
                        <div className="flex items-end justify-between gap-2 px-3 sm:px-4 -mb-px relative z-10">
                          <div className="flex items-end gap-1">
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs btn-square rounded-lg mb-1 opacity-70 hover:opacity-100"
                              title="Previous day"
                              onClick={() =>
                                void handleChangeScheduleDate(
                                  dayjs(viewingScheduleDate).subtract(1, 'day').format('YYYY-MM-DD')
                                )
                              }
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                            <div role="tablist" className="tabs tabs-lifted">
                              <div
                                role="tab"
                                aria-selected
                                className="tab tab-active font-semibold text-xs sm:text-sm gap-1.5 px-4 [--tab-bg:oklch(var(--b1))] [--tab-border-color:oklch(var(--b3))]"
                              >
                                <span>{dayTitle}</span>
                                <span className="text-[11px] font-mono opacity-60">
                                  {dayjs(viewingScheduleDate).format('M/D')}
                                </span>
                                {loadingScheduleDate && <span className="loading loading-spinner loading-xs opacity-60" />}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs btn-square rounded-lg mb-1 opacity-70 hover:opacity-100"
                              title="Next day"
                              onClick={() =>
                                void handleChangeScheduleDate(
                                  dayjs(viewingScheduleDate).add(1, 'day').format('YYYY-MM-DD')
                                )
                              }
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                          {!isViewingTodaySchedule && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs rounded-lg mb-1 text-xs opacity-70 hover:opacity-100"
                              onClick={() => void handleChangeScheduleDate(vault.today)}
                            >
                              Back to Today
                            </button>
                          )}
                        </div>

                        <section className="card bg-base-100 border border-base-300 rounded-2xl overflow-hidden">
                          <div className="card-body p-4 sm:p-5 gap-5">
                          <ScheduleTimeline
                            embedded
                            today={vault.today}
                            date={viewingScheduleDate}
                            blocks={displayedScheduleBlocks}
                            activityLogs={displayedActivityLogs}
                            onSelectActivity={(logId) => {
                              const matchedApp = apps.find((p) => (p.activityLogs || []).some((l) => l.id === logId));
                              if (matchedApp) {
                                setActiveSpace(matchedApp.name);
                                setSidebarOpen(false);
                                if (studioConfig.hasSourcePath && worktrees === null) void loadWorktrees();
                              }
                              setPendingScrollLogId(logId);
                            }}
                            onUpdateTime={async (payload) => {
                              const data = await callTool('studio_schedule', {
                                action: 'update',
                                date: viewingScheduleDate,
                                ...payload,
                              });
                              applyPayload(data);
                              showToast(`Moved to ${payload.start}-${payload.end}`);
                            }}
                            onToggle={async (block: ScheduleBlock) => {
                              const data = await callTool('studio_schedule', {
                                action: 'toggle',
                                date: viewingScheduleDate,
                                line: block.line,
                                rawLine: block.rawLine,
                              });
                              applyPayload(data);
                            }}
                            onDelete={async (block: ScheduleBlock) => {
                              const data = await callTool('studio_schedule', {
                                action: 'delete',
                                date: viewingScheduleDate,
                                line: block.line,
                                rawLine: block.rawLine,
                              });
                              applyPayload(data);
                              showToast('Removed from schedule');
                            }}
                            onAskSchedule={() =>
                              void sendToConversation(
                                isViewingTodaySchedule
                                  ? '今日の予定と空き時間を見て、タスクのタイムブロック案を提案して Daily Note に追加したい！'
                                  : `${viewingScheduleDate} の予定と空き時間を見て、タスクのタイムブロック案を提案して ${viewingScheduleDate} の Daily Note に追加したい！`
                              )
                            }
                          />

                          <div className="pt-4 border-t border-base-300/70 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <h2 className="text-base font-bold tracking-tight">Activity Log</h2>
                                <p className="text-xs opacity-60">
                                  DONE / NEXT &amp; meeting notes from {isViewingTodaySchedule ? "Today's" : viewingScheduleDate} Timeline (
                                  {studioConfig.activityTags.map((t) => `#${t}`).join(' / ')}).
                                </p>
                              </div>
                              <span className="text-xs font-mono opacity-50">{displayedActivityLogs?.length || 0}</span>
                            </div>
                            {displayedActivityLogs && displayedActivityLogs.length > 0 ? (
                              <div className="space-y-2.5">
                                {displayedActivityLogs.map((log) => (
                                  <ActivityLogCard
                                    key={log.id}
                                    log={log}
                                    highlighted={highlightedLogId === log.id}
                                    showProject
                                    canMessage={canMessage}
                                    onToggleTodo={handleToggleActivityTodo}
                                    onResume={() =>
                                      void sendToConversation(
                                        `さっきの実績（${log.time} #${log.project || 'work'} ${log.title}）の続きから再開したい！\nNEXT: ${log.next.join(' / ')}`
                                      )
                                    }
                                  />
                                ))}
                              </div>
                            ) : (
                              <div className="rounded-xl border border-dashed border-base-300 p-5 text-center text-xs opacity-60">
                                No {studioConfig.activityTags.map((t) => `#${t}`).join(' / ')} entries recorded for{' '}
                                {isViewingTodaySchedule ? 'today' : viewingScheduleDate} yet.
                              </div>
                            )}
                          </div>
                        </div>
                      </section>
                      </div>
                    );
                  })()}
                </div>
              </>
            )}

            {activeSpace === 'projects' && (
              <>
                <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                  <div className="card-body p-5 flex-row flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono uppercase opacity-60">Workspace</div>
                      <h1 className="text-2xl font-extrabold tracking-tight mt-0.5">Projects</h1>
                      <p className="text-xs opacity-65 mt-0.5">App base notes, backlogs, ideas, and specs.</p>
                    </div>
                    {(studioConfig.guideFile || studioConfig.hasSourcePath) && (
                      <div className="flex items-center gap-2">
                        {studioConfig.guideFile && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline rounded-xl gap-1.5"
                            onClick={() => void openNoteReader(studioConfig.guideFile)}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Policy</span>
                          </button>
                        )}
                        {studioConfig.hasSourcePath && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline rounded-xl gap-1.5"
                            onClick={() => selectSpace('worktrees')}
                          >
                            <GitBranch className="w-3.5 h-3.5" />
                            <span>Worktrees</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </section>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {apps.map((p) => {
                    const openCount = p.tasks.filter((t) => t.status === 'todo' || t.status === 'in_progress' || t.status === 'waiting').length;
                    const progCount = p.tasks.filter((t) => t.status === 'in_progress').length;
                    const wtCount = matchProjectWorktrees(p, worktrees).length;
                    const latestMtime = p.recentNotes[0]?.mtime;
                    return (
                      <button
                        key={p.name}
                        type="button"
                        className="card bg-base-100 hover:border-primary border border-base-300/80 text-left transition-colors rounded-2xl"
                        onClick={() => selectSpace(p.name)}
                      >
                        <div className="card-body p-5 gap-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[11px] font-mono uppercase opacity-55">{p.status}</div>
                              <h2 className="font-bold text-base truncate mt-0.5">{stripLeadingEmoji(p.name)}</h2>
                            </div>
                            <span className="text-xs font-mono opacity-55 shrink-0">{openCount}</span>
                          </div>
                          <p className="text-xs opacity-70 line-clamp-2 min-h-[2rem]">
                            {p.summary || p.ideas[0]?.text || 'Open to view ideas and backlog tasks.'}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-auto pt-1 text-[11px] opacity-65">
                            {progCount > 0 && <span className="font-semibold text-base-content">Active {progCount}</span>}
                            {wtCount > 0 && <span>WT {wtCount}</span>}
                            <span>Ideas {p.ideas.length}</span>
                            <span>Plans {p.plans.length}</span>
                            {p.issues.length > 0 && (
                              <span className="text-base-content bg-warning/25 px-1.5 py-0.5 rounded font-semibold">Issues {p.issues.length}</span>
                            )}
                            {latestMtime && (
                              <span className="font-mono opacity-75 ml-auto">{dayjs(latestMtime).format('M/D')}</span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {activeSpace === 'ideas' && (
              <>
                <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                  <div className="card-body p-5 gap-2.5">
                    <div className="text-xs font-mono uppercase opacity-60">Space · Ideas</div>
                    <h1 className="text-2xl font-extrabold tracking-tight">Ideas</h1>
                    <p className="text-sm opacity-70">Triage #{studioConfig.ideaTag} notes from Daily into projects or new concepts.</p>
                    <div className="flex flex-wrap items-center gap-3 mt-1 text-xs">
                      <span className="opacity-70 font-mono">
                        Inbox <strong className="text-base-content">{vault.daily.dailyIdeas.length}</strong> · Concepts{' '}
                        <strong className="text-base-content">{ideasProj?.ideaNotes.length || 0}</strong>
                      </span>
                      {canMessage && (
                        <button
                          type="button"
                          className="btn btn-xs btn-primary rounded-lg gap-1"
                          onClick={() => {
                            const guideRef = studioConfig.guideFile
                              ? `${studioConfig.vaultName}/${studioConfig.guideFile} と`
                              : '';
                            void sendToConversation(
                              `新しいアイデアを壁打ちしたい。${guideRef}既存プロジェクトの構成も踏まえて設計しよう！`,
                              { newThread: true }
                            );
                          }}
                        >
                          <Plus className="w-3 h-3" />
                          <span>New Idea Thread</span>
                        </button>
                      )}
                    </div>
                  </div>
                </section>

                <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                  <div className="card-body p-4 sm:p-5 gap-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <h2 className="text-base font-bold tracking-tight">Daily Inbox (#{studioConfig.ideaTag})</h2>
                      {canMessage && (
                        <button
                          type="button"
                          className="btn btn-xs btn-outline rounded-lg gap-1"
                          onClick={() =>
                            void sendToConversation(
                              `Daily の #${studioConfig.ideaTag} と ${studioConfig.ideasDir} のアイデアを整理して優先度を一緒に考えよう！`
                            )
                          }
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>Review</span>
                        </button>
                      )}
                    </div>
                    <div className="space-y-2">
                      {vault.daily.dailyIdeas.length > 0 ? (
                        vault.daily.dailyIdeas.map((item) => {
                          const dest = promoteDest[item.id] || 'new-idea';
                          return (
                            <div
                              key={item.id}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-base-200/60 border border-base-300/70"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-medium break-words [overflow-wrap:anywhere]">{item.text}</div>
                                <button
                                  type="button"
                                  className="text-[11px] font-mono opacity-60 hover:opacity-100 hover:underline mt-0.5"
                                  onClick={() => void openNoteReader(item.path)}
                                >
                                  {item.date}
                                </button>
                              </div>
                              <div className="flex items-center gap-1.5 min-w-0 sm:shrink-0">
                                <select
                                  className="select select-bordered select-xs rounded-lg min-w-0 flex-1 sm:flex-none max-w-full"
                                  value={dest}
                                  onChange={(e) => setPromoteDest({ ...promoteDest, [item.id]: e.target.value })}
                                >
                                  <option value="new-idea">New App Concept</option>
                                  {apps.map((a) => (
                                    <option key={`idea-${a.name}`} value={`app-idea:${a.name}`}>
                                      {stripLeadingEmoji(a.name)} — Idea
                                    </option>
                                  ))}
                                  {apps.map((a) => (
                                    <option key={`task-${a.name}`} value={`app-task:${a.name}`}>
                                      {stripLeadingEmoji(a.name)} — Task
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  className="btn btn-xs btn-primary rounded-lg"
                                  onClick={async () => {
                                    const args: Record<string, unknown> = {
                                      sourcePath: item.path,
                                      line: item.line,
                                      rawLine: item.rawLine,
                                      text: item.text,
                                    };
                                    if (dest === 'new-idea') {
                                      args.destinationType = 'new-idea';
                                    } else {
                                      const [kind, proj] = dest.split(':');
                                      args.destinationType = kind;
                                      args.project = proj;
                                    }
                                    const data = await callTool('studio_promote_idea', args);
                                    applyPayload(data);
                                    showToast('Moved idea');
                                  }}
                                >
                                  Move
                                </button>
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="rounded-xl border border-dashed border-base-300 p-6 text-center text-xs opacity-60">
                          Inbox is empty.
                        </div>
                      )}
                    </div>
                  </div>
                </section>

                <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                  <div className="card-body p-4 sm:p-5 gap-3">
                    <h2 className="text-base font-bold tracking-tight">App Concepts</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {(ideasProj?.ideaNotes || []).length > 0 ? (
                        (ideasProj?.ideaNotes || []).map((n) => (
                          <button
                            key={n.path}
                            type="button"
                            className="card bg-base-200/60 hover:bg-primary/15 border border-base-300/70 rounded-xl transition-colors text-left"
                            onClick={() => void openNoteReader(n.path)}
                          >
                            <div className="card-body p-4 gap-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-sm truncate">{n.name}</span>
                                <span className="text-[11px] opacity-55 shrink-0">{n.status || 'seed'}</span>
                              </div>
                              <p className="text-xs opacity-65 line-clamp-2">{n.concept || 'No summary yet'}</p>
                              <div className="flex items-center justify-between gap-2 mt-auto text-[11px] opacity-55 font-mono">
                                <span>Tasks {n.openTaskCount}</span>
                                <span>{dayjs(n.mtime).format('M/D')}</span>
                              </div>
                            </div>
                          </button>
                        ))
                      ) : (
                        <div className="col-span-full rounded-xl border border-dashed border-base-300 p-6 text-center text-xs opacity-60">
                          No app concepts yet.
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              </>
            )}

            {activeSpace === 'worktrees' && (
              <>
                <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                  <div className="card-body p-5 flex-row flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono uppercase opacity-60">Dev · Git</div>
                      <h1 className="text-2xl font-extrabold tracking-tight mt-0.5">Worktrees</h1>
                      <p className="text-xs opacity-65 mt-0.5">
                        Repositories and branches under {studioConfig.sourcePathLabel || 'configured sourcePath'}
                      </p>
                    </div>
                    <button type="button" className="btn btn-sm btn-outline rounded-xl gap-1.5" onClick={() => void loadWorktrees()}>
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Refresh</span>
                    </button>
                  </div>
                </section>

                <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                  <div className="card-body p-4 sm:p-5">
                    {worktrees === null ? (
                      <div className="p-6 text-center">
                        <span className="loading loading-dots loading-md" />
                      </div>
                    ) : worktrees.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-base-300 p-6 text-center text-xs opacity-60">
                        No worktrees found.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {worktrees.map((w) => (
                          <WorktreeCard
                            key={w.path}
                            w={w}
                            canMessage={canMessage}
                            onAnalyze={analyzeWorktree}
                            onStart={(wt) => startInWorktree(wt)}
                            onUnlink={(wt) => void unlinkWorktreeTask(wt)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              </>
            )}

            {activeApp && (
              <>
                <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                  <div className="card-body p-5 gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost -ml-2 gap-1 rounded-lg"
                        onClick={() => selectSpace('projects')}
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Projects</span>
                      </button>
                      <span className="text-xs font-mono uppercase opacity-60">{activeApp.status}</span>
                    </div>
                    <h1 className="text-2xl font-extrabold tracking-tight">{stripLeadingEmoji(activeApp.name)}</h1>
                    <p className="text-sm opacity-70">{activeApp.summary || 'Ideas, tasks, and notes for this project.'}</p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-0.5 text-xs opacity-70 font-mono">
                      <span>
                        Open <strong className="text-base-content">{activeApp.tasks.filter((t) => t.status === 'todo' || t.status === 'in_progress' || t.status === 'waiting').length}</strong>
                      </span>
                      <span>
                        Done <strong className="text-base-content">{activeApp.tasks.filter((t) => t.status === 'done').length}</strong>
                      </span>
                      {activeApp.issues.length > 0 && (
                        <span className="text-base-content bg-warning/25 px-1.5 py-0.5 rounded font-semibold">Issues {activeApp.issues.length}</span>
                      )}
                      <span>Plans {activeApp.plans.length}</span>
                    </div>
                    <div className="flex flex-wrap gap-2 mt-1">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline rounded-xl gap-1.5"
                        onClick={() => void openNoteReader(activeApp.baseNotePath)}
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Read Note</span>
                      </button>
                      {canMessage && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary rounded-xl gap-1.5"
                          onClick={() =>
                            void sendToConversation(
                              `${stripLeadingEmoji(activeApp.name)}（${activeApp.baseNotePath}）のタスク・アイデア・コード状況を見て、次の一歩を一緒に相談したい！`,
                              { newThread: true }
                            )
                          }
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>New Project Thread</span>
                        </button>
                      )}
                    </div>
                  </div>
                </section>

                {activeApp.milestones && activeApp.milestones.length > 0 && (
                  <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                    <div className="card-body p-4 sm:p-5 gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-base font-bold tracking-tight">Milestones</h2>
                        <span className="text-xs font-mono opacity-50">{activeApp.milestones.length}</span>
                      </div>
                      <div className="space-y-2">
                        {activeApp.milestones.map((ms) => (
                          <MilestoneRow
                            key={ms.id}
                            ms={ms}
                            today={vault.today}
                            onSelect={() => void openNoteReader(ms.path)}
                          />
                        ))}
                      </div>
                    </div>
                  </section>
                )}

                {studioConfig.hasSourcePath && (() => {
                  const projWts = matchProjectWorktrees(activeApp, worktrees);
                  const defaultRepo =
                    activeApp.repos?.[0] ||
                    projWts[0]?.repo ||
                    '';
                  return (
                    <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                      <div className="card-body p-4 sm:p-5 gap-3">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-2">
                            <GitBranch className="w-4 h-4 opacity-70" />
                            <h2 className="text-base font-bold tracking-tight">Worktrees</h2>
                            {worktrees !== null && (
                              <span className="text-xs font-mono opacity-50">{projWts.length}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost btn-square rounded-lg"
                              title="Refresh worktrees"
                              onClick={() => void loadWorktrees()}
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                            {defaultRepo && (
                              <button
                                type="button"
                                className="btn btn-xs btn-primary rounded-lg gap-1"
                                onClick={() =>
                                  setWtModal({
                                    repo: defaultRepo,
                                    name: '',
                                    branch: '',
                                    taskId: '',
                                    appName: activeApp.name,
                                  })
                                }
                              >
                                <Plus className="w-3 h-3" />
                                <span>New</span>
                              </button>
                            )}
                            {canMessage && projWts.length > 0 && (
                              <button
                                type="button"
                                className="btn btn-xs btn-outline rounded-lg gap-1"
                                onClick={() => analyzeProjectWorktrees(activeApp.name, projWts)}
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>Analyze all</span>
                              </button>
                            )}
                          </div>
                        </div>
                        {worktrees === null ? (
                          <div className="p-4 text-center">
                            <span className="loading loading-dots loading-sm" />
                          </div>
                        ) : projWts.length > 0 ? (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            {projWts.map((w) => (
                              <WorktreeCard
                                key={w.path}
                                w={w}
                                canMessage={canMessage}
                                onAnalyze={analyzeWorktree}
                                onStart={(wt) => startInWorktree(wt, activeApp.name)}
                                onUnlink={(wt) => void unlinkWorktreeTask(wt)}
                              />
                            ))}
                          </div>
                        ) : (
                          <div className="rounded-xl border border-dashed border-base-300 p-4 text-center text-xs opacity-60">
                            No matching Git worktrees found under {studioConfig.sourcePathLabel || 'sourcePath'}.
                          </div>
                        )}
                      </div>
                    </section>
                  );
                })()}

                <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                  <div className="card-body p-4 sm:p-5 gap-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <h2 className="text-base font-bold tracking-tight">Tasks</h2>
                      <div className="flex flex-wrap gap-1 bg-base-200/70 p-1 rounded-xl">
                        {(['open', 'in_progress', 'waiting', 'done', 'all'] as const).map((f) => (
                          <button
                            key={f}
                            type="button"
                            className={`btn btn-xs rounded-lg ${appTaskFilter === f ? 'btn-primary' : 'btn-ghost'}`}
                            onClick={() => setAppTaskFilter(f)}
                          >
                            {f === 'open'
                              ? 'Open'
                              : f === 'in_progress'
                                ? 'In Progress'
                                : f === 'waiting'
                                  ? 'Waiting'
                                  : f === 'done'
                                    ? 'Done'
                                    : 'All'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      {activeApp.tasks
                        .filter((t) =>
                          appTaskFilter === 'open'
                            ? t.status === 'todo' || t.status === 'in_progress' || t.status === 'waiting'
                            : appTaskFilter === 'in_progress'
                              ? t.status === 'in_progress'
                              : appTaskFilter === 'waiting'
                                ? t.status === 'waiting'
                                : appTaskFilter === 'done'
                                  ? t.status === 'done'
                                  : true
                        )
                        .slice(0, 40)
                        .map((t) => (
                          <TaskRow
                            key={t.id}
                            task={t}
                            today={vault.today}
                            vaultName={vault.vaultName}
                            scheduleBlocks={displayedScheduleBlocks}
                            hideProject
                            onUpdate={handleTaskUpdate}
                            onToggleWait={handleToggleWait}
                            onPinFocus={handlePinFocus}
                            onSchedule={handleScheduleTask}
                            onOpenNote={(p) => void openNoteReader(p)}
                            onAskDot={(tk) =>
                              void sendToConversation(
                                `タスク「${tk.text}」（${tk.project} / ${tk.path} L${tk.line}）の進め方を相談したい！`
                              )
                            }
                          />
                        ))}
                    </div>
                  </div>
                </section>

                <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                  <div className="card-body p-4 sm:p-5 gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-bold tracking-tight">Activity Log</h2>
                        <p className="text-xs opacity-60">Recent DONE / NEXT entries across Daily Notes.</p>
                      </div>
                      <span className="text-xs font-mono opacity-50">{activeApp.activityLogs?.length || 0}</span>
                    </div>
                    {activeApp.activityLogs && activeApp.activityLogs.length > 0 ? (
                      <div className="space-y-2.5">
                        {activeApp.activityLogs.map((log) => (
                          <ActivityLogCard
                            key={log.id}
                            log={log}
                            highlighted={highlightedLogId === log.id}
                            showDate
                            canMessage={canMessage}
                            onToggleTodo={handleToggleActivityTodo}
                            onResume={() =>
                              void sendToConversation(
                                `${stripLeadingEmoji(activeApp.name)} の前回実績（${log.date} ${log.time} ${log.title}）の続きから再開したい！\nNEXT: ${log.next.join(' / ')}`
                              )
                            }
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-base-300 p-4 text-center text-xs opacity-60">
                        No {studioConfig.activityTags.map((t) => `#${t}`).join(' / ')} entries linked to {stripLeadingEmoji(activeApp.name)} yet.
                      </div>
                    )}
                  </div>
                </section>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                    <div className="card-body p-4 sm:p-5 gap-2">
                      <h2 className="text-base font-bold tracking-tight">Ideas</h2>
                      {activeApp.ideas.length > 0 ? (
                        <ul className="space-y-1.5 min-w-0">
                          {activeApp.ideas.map((item) => (
                            <li
                              key={item.line}
                              className="text-xs p-2.5 rounded-xl bg-base-200/60 border border-base-300/70 break-words [overflow-wrap:anywhere]"
                            >
                              {item.text}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="rounded-xl border border-dashed border-base-300 p-4 text-center text-xs opacity-60">
                          No ideas yet.
                        </div>
                      )}
                    </div>
                  </section>

                  <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
                    <div className="card-body p-4 sm:p-5 gap-2">
                      <h2 className="text-base font-bold tracking-tight">Notes & Plans</h2>
                      <ul className="menu menu-sm p-0 w-full min-w-0">
                        {[...activeApp.issues.slice(0, 4), ...activeApp.plans.slice(0, 6), ...activeApp.recentNotes.slice(0, 8)]
                          .filter((n, idx, arr) => arr.findIndex((x) => x.path === n.path) === idx)
                          .slice(0, 12)
                          .map((n) => (
                            <li key={n.path} className="min-w-0 max-w-full">
                              <button
                                type="button"
                                className="justify-between rounded-xl min-w-0 max-w-full"
                                onClick={() => void openNoteReader(n.path)}
                              >
                                <span className="truncate min-w-0">{n.name}</span>
                                <span className="text-[11px] font-mono opacity-45 shrink-0">{dayjs(n.mtime).format('M/D')}</span>
                              </button>
                            </li>
                          ))}
                      </ul>
                    </div>
                  </section>
                </div>
              </>
            )}
          </div>
        </main>
      </div>

      {/* Narrow / Mobile Bottom Dock */}
      <nav className="min-[960px]:hidden btm-nav mobile-dock z-20 bg-base-100/95 backdrop-blur border-t border-base-300/80">
        <button
          type="button"
          className={activeSpace === 'today' ? 'active text-base-content border-primary bg-primary/10' : 'text-base-content/55 hover:text-base-content/85'}
          onClick={() => selectSpace('today')}
        >
          <Home className="w-5 h-5" />
          <span className="btm-nav-label text-[11px] font-semibold">Home</span>
        </button>
        <button
          type="button"
          className={activeSpace === 'ideas' ? 'active text-base-content border-primary bg-primary/10' : 'text-base-content/55 hover:text-base-content/85'}
          onClick={() => selectSpace('ideas')}
        >
          <Lightbulb className="w-5 h-5" />
          <span className="btm-nav-label text-[11px] font-semibold">Ideas</span>
        </button>
        <button
          type="button"
          className={
            activeSpace === 'projects' || Boolean(activeApp) || activeSpace === 'worktrees'
              ? 'active text-base-content border-primary bg-primary/10'
              : 'text-base-content/55 hover:text-base-content/85'
          }
          onClick={() => selectSpace('projects')}
        >
          <Folder className="w-5 h-5" />
          <span className="btm-nav-label text-[11px] font-semibold">Projects</span>
        </button>
      </nav>

      {/* In-app Markdown Note Reader Modal (with block-level Antigravity context attachment) */}
      {(readingNote || loadingNote) && (
        <div
          className="fixed inset-0 z-50 bg-neutral/40 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (!loadingNote) setReadingNote(null);
          }}
        >
          <div
            className="bg-base-100 w-full sm:max-w-2xl max-h-[85dvh] rounded-t-2xl sm:rounded-2xl border border-base-300 flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-base-300/80 shrink-0">
              <div className="min-w-0 flex-1">
                <div className="font-bold text-sm truncate">{readingNote?.title || 'Loading note...'}</div>
                {readingNote && <div className="text-[11px] font-mono opacity-55 truncate">{readingNote.path}</div>}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {readingNote && canUpdateContext && (
                  <button
                    type="button"
                    className={`btn btn-xs rounded-lg gap-1 ${attachedWholeNote ? 'btn-primary' : 'btn-outline'}`}
                    onClick={toggleWholeNoteAttach}
                  >
                    <Paperclip className="w-3 h-3" />
                    <span>{attachedWholeNote ? 'Attached' : 'Attach Note'}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-xs btn-square rounded-lg shrink-0"
                  onClick={() => setReadingNote(null)}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>

            {readingNote && canUpdateContext && (
              <div className="flex items-center justify-between gap-2 px-4 py-1.5 bg-base-200/70 border-b border-base-300/60 text-[11px]">
                <span className="opacity-70">
                  {selectedBlockIds.length > 0
                    ? `${selectedBlockIds.length} block${selectedBlockIds.length > 1 ? 's' : ''} attached to next chat message`
                    : attachedWholeNote
                      ? 'Whole note attached to next chat message'
                      : 'Tap any section below to attach its lines to Antigravity chat'}
                </span>
                {(selectedBlockIds.length > 0 || attachedWholeNote) && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs h-5 min-h-0 px-1.5 text-[11px]"
                    onClick={() => {
                      setSelectedBlockIds([]);
                      setAttachedWholeNote(false);
                      void syncNoteContext(readingNote, [], false);
                      showToast('Cleared chat context');
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-3 sm:p-5">
              {loadingNote ? (
                <div className="py-10 text-center">
                  <span className="loading loading-dots loading-md" />
                </div>
              ) : readingNote ? (
                readingNote.blocks && readingNote.blocks.length > 0 && canUpdateContext ? (
                  <div className="space-y-1.5">
                    {readingNote.blocks.map((b) => {
                      const selected = selectedBlockIds.includes(b.id);
                      const lineLabel = b.startLine === b.endLine ? `L${b.startLine}` : `L${b.startLine}-${b.endLine}`;
                      return (
                        <div
                          key={b.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => toggleBlockSelection(b.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleBlockSelection(b.id);
                            }
                          }}
                          className={`group relative rounded-xl border px-3 py-2 cursor-pointer transition-colors ${
                            selected
                              ? 'bg-primary/15 border-primary'
                              : 'bg-transparent border-transparent hover:bg-base-200/70 hover:border-base-300/80'
                          }`}
                        >
                          <div className="flex items-center justify-end gap-1 mb-0.5">
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.5 rounded-md flex items-center gap-1 ${
                                selected
                                  ? 'bg-primary text-primary-content font-semibold'
                                  : 'bg-base-200 opacity-50 group-hover:opacity-100'
                              }`}
                            >
                              {selected && <Check className="w-2.5 h-2.5" />}
                              <span>{lineLabel}</span>
                            </span>
                          </div>
                          <MarkdownView content={b.markdown} />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <MarkdownView content={readingNote.content} />
                )
              ) : null}
            </div>
          </div>
        </div>
      )}

      {wtModal && (
        <div
          className="fixed inset-0 z-50 bg-neutral/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => !wtBusy && setWtModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-base-100 border border-base-300 shadow-2xl p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                <GitBranch className="w-4 h-4" />
                <span>New Worktree ({wtModal.repo})</span>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-xs btn-square rounded-lg"
                onClick={() => setWtModal(null)}
                disabled={wtBusy}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <label className="form-control w-full">
                <span className="label-text text-xs font-semibold mb-1">
                  Folder name ({studioConfig.sourcePathLabel}/{wtModal.repo}/&lt;name&gt;)
                </span>
                <input
                  type="text"
                  className="input input-sm input-bordered w-full font-mono rounded-lg"
                  placeholder="feat-auth"
                  value={wtModal.name}
                  onChange={(e) => setWtModal({ ...wtModal, name: e.target.value })}
                />
              </label>

              <label className="form-control w-full">
                <span className="label-text text-xs font-semibold mb-1">Branch (optional)</span>
                <input
                  type="text"
                  className="input input-sm input-bordered w-full font-mono rounded-lg"
                  placeholder={wtModal.name ? `feat/${wtModal.name}` : 'feat/...'}
                  value={wtModal.branch}
                  onChange={(e) => setWtModal({ ...wtModal, branch: e.target.value })}
                />
              </label>

              <label className="form-control w-full">
                <span className="label-text text-xs font-semibold mb-1">Link task (optional)</span>
                <select
                  className="select select-sm select-bordered w-full rounded-lg"
                  value={wtModal.taskId}
                  onChange={(e) => setWtModal({ ...wtModal, taskId: e.target.value })}
                >
                  <option value="">(none)</option>
                  {(apps.find((a) => a.name === wtModal.appName)?.tasks || [])
                    .filter((t) => t.status !== 'done' && t.status !== 'cancelled')
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.text}
                      </option>
                    ))}
                </select>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                className="btn btn-sm btn-ghost rounded-lg"
                onClick={() => setWtModal(null)}
                disabled={wtBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary rounded-lg gap-1"
                onClick={() => void submitCreateWorktree()}
                disabled={wtBusy || !wtModal.name.trim()}
              >
                {wtBusy ? <span className="loading loading-spinner loading-xs" /> : <Play className="w-3.5 h-3.5" />}
                <span>Create &amp; Start</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast toast-bottom toast-center z-50 mb-16 min-[960px]:mb-0">
          <div className="alert bg-neutral text-neutral-content py-2 px-4 rounded-xl shadow-md text-xs font-semibold">{toast}</div>
        </div>
      )}
    </>
  );
}
