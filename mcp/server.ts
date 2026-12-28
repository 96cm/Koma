import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  PUBLIC_STUDIO_CONFIG,
  STUDIO_CONFIG,
  VAULT_PATH,
  addScheduleBlock,
  applyTaskUpdate,
  createWorktree,
  deleteScheduleBlock,
  getRecentActivity,
  getScheduleForDate,
  getVaultState,
  getWorktrees,
  linkWorktreeTask,
  promoteDailyIdea,
  readVaultNote,
  saveWorktreeSummary,
  toggleScheduleBlock,
  updateScheduleBlock,
} from '../src/lib/vault';

const APP_URI = `ui://${STUDIO_CONFIG.pluginId}/app.html`;
const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_HTML_PATH = process.env.STUDIO_APP_HTML || join(__dirname, 'app.html');

const server = new McpServer({
  name: STUDIO_CONFIG.pluginId,
  version: '1.0.0',
});

function buildStateSummary(state: ReturnType<typeof getVaultState>) {
  const seenProjects = new Set<string>();
  const activeMs = (state.milestones || []).filter((m) => {
    if (m.totalCount > 0 && m.openCount === 0) return false;
    if (seenProjects.has(m.project)) return false;
    seenProjects.add(m.project);
    return true;
  });
  const msLine =
    activeMs.length > 0
      ? `- Active milestones: ${activeMs
          .map((m) => `${m.project}/${m.title} (${m.doneCount}/${m.totalCount}${m.targetDate ? `, due ${m.targetDate}` : ''})`)
          .join('; ')}`
      : '';
  return [
    `${STUDIO_CONFIG.title} (${state.today})`,
    `- In Progress: ${state.stats.inProgressCount} / Today: ${state.stats.todayCount} / Overdue: ${state.stats.overdueCount} / Done Today: ${state.stats.doneTodayCount}`,
    `- Scheduled blocks: ${state.stats.scheduleCount}`,
    `- Daily #${STUDIO_CONFIG.ideaTag} inbox: ${state.stats.dailyIdeasCount}`,
    ...(msLine ? [msLine] : []),
    `- Projects: ${state.projects.filter((p) => !p.isIdeas).map((p) => p.name).join(', ')}`,
  ].join('\n');
}

function stateToolResponse(initialSpace?: string) {
  const vault = getVaultState();
  return {
    content: [{ type: 'text' as const, text: buildStateSummary(vault) }],
    structuredContent: {
      vault,
      vaultPath: VAULT_PATH,
      studioConfig: PUBLIC_STUDIO_CONFIG,
      initialSpace: initialSpace || 'today',
    },
  };
}

// 1. UI Resource (single self-contained HTML bundle)
server.registerResource(
  `${STUDIO_CONFIG.pluginId}-app`,
  APP_URI,
  {
    title: `${STUDIO_CONFIG.title} Dashboard`,
    description: 'Obsidian Vault Day Plan, FullCalendar Schedule, Ideas, and Projects dashboard.',
    mimeType: 'text/html;profile=mcp-app',
    _meta: {
      ui: {
        prefersBorder: false,
        csp: {
          resourceDomains: ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'],
        },
      },
    },
  },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: 'text/html;profile=mcp-app',
        text: readFileSync(APP_HTML_PATH, 'utf8'),
      },
    ],
  })
);

// 2. Entrypoint tool: openable from left sidebar (global), side pane "+" (aux_pane), and chat
server.registerTool(
  'open_studio',
  {
    title: STUDIO_CONFIG.title,
    description: `Open the ${STUDIO_CONFIG.title} Obsidian dashboard (Today tasks, schedule timeline, Ideas inbox, Projects).`,
    inputSchema: {
      space: z.enum(['today', 'ideas', 'projects', 'worktrees']).optional(),
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: STUDIO_CONFIG.title, hideFloatingComposer: true },
          { type: 'global', title: STUDIO_CONFIG.title },
        ],
      },
    },
  },
  async (args) => stateToolResponse(args?.space)
);

server.registerTool(
  'save_worktree_summary',
  {
    title: 'Save Worktree AI Summary',
    description:
      `Save a concise summary of what a Git worktree is doing, its recommended next step, and status (active / merge / cleanup) so it appears on the project card in ${STUDIO_CONFIG.title}.`,
    inputSchema: {
      path: z.string().describe('Absolute path of the worktree directory'),
      summary: z.string().describe('1-2 sentence summary of what this branch/worktree is working on'),
      nextStep: z.string().describe('Recommended next action (e.g. finish tests and merge, or delete stale worktree)'),
      recommendation: z.enum(['active', 'merge', 'cleanup']).optional(),
    },
  },
  async (args) => {
    const record = saveWorktreeSummary(args);
    return {
      content: [
        {
          type: 'text' as const,
          text: `Saved summary for ${args.path}: ${record.summary} / Next: ${record.nextStep}`,
        },
      ],
      structuredContent: { path: args.path, ...record },
    };
  }
);

server.registerTool(
  'get_recent_activity',
  {
    title: 'Get Recent Activity',
    description:
      `Collect recent Antigravity conversations, modified Obsidian notes, Git commits, and existing today activity logs (${STUDIO_CONFIG.activityTags.map((t) => `#${t}`).join(', ')}) within the last N minutes.`,
    inputSchema: {
      sinceMinutes: z.number().min(5).max(2880).optional().describe('Lookback window in minutes (default 70)'),
    },
  },
  async (args) => {
    const report = await getRecentActivity(args?.sinceMinutes ?? 70);
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(report, null, 2) }],
      structuredContent: report as unknown as Record<string, unknown>,
    };
  }
);

// 3. App-only tools (called directly by the UI via app.callServerTool)
const APP_ONLY_META = { ui: { visibility: ['app'] } };

server.registerTool(
  'studio_get_state',
  {
    title: 'Get Studio State',
    description: `Refresh Obsidian Vault state for ${STUDIO_CONFIG.title} UI.`,
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => stateToolResponse()
);

server.registerTool(
  'studio_get_worktrees',
  {
    title: 'Get Git Worktrees',
    description: 'List Git worktrees under SOURCE_PATH.',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    const worktrees = getWorktrees();
    return {
      content: [{ type: 'text' as const, text: `${worktrees.length} worktrees` }],
      structuredContent: { worktrees },
    };
  }
);

server.registerTool(
  'studio_create_worktree',
  {
    title: 'Create Git Worktree',
    description: 'Create a sibling Git worktree from main/ (or reuse if present) and optionally link a task.',
    inputSchema: {
      repo: z.string(),
      name: z.string(),
      branch: z.string().optional(),
      taskId: z.string().optional(),
      taskPath: z.string().optional(),
      taskText: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const result = createWorktree(args);
    return {
      content: [{ type: 'text' as const, text: `Created ${result.createdPath} (${result.branch})` }],
      structuredContent: result,
    };
  }
);

server.registerTool(
  'studio_link_worktree',
  {
    title: 'Link Task to Worktree',
    description: 'Link or unlink an Obsidian task with a Git worktree in worktree-notes.json.',
    inputSchema: {
      path: z.string(),
      taskId: z.string().optional(),
      taskPath: z.string().optional(),
      taskText: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    linkWorktreeTask(args);
    const worktrees = getWorktrees();
    return {
      content: [{ type: 'text' as const, text: args.taskText ? `Linked task to ${args.path}` : `Unlinked task from ${args.path}` }],
      structuredContent: { worktrees },
    };
  }
);

server.registerTool(
  'studio_update_task',
  {
    title: 'Update Vault Task',
    description: 'Update an Obsidian task status, scheduled date, or due date.',
    inputSchema: {
      path: z.string(),
      line: z.number().optional(),
      rawLine: z.string().optional(),
      action: z.enum(['cycle', 'setStatus', 'toggleToday', 'setDates', 'setPriority']),
      status: z.enum(['todo', 'in_progress', 'waiting', 'done', 'cancelled']).optional(),
      scheduledDate: z.string().optional(),
      dueDate: z.string().optional(),
      priority: z.enum(['highest', 'high', 'medium', 'low', 'lowest', 'none']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    applyTaskUpdate(args);
    return stateToolResponse();
  }
);

server.registerTool(
  'studio_get_schedule',
  {
    title: 'Get Daily Schedule by Date',
    description: 'Read schedule blocks and activity logs from a specific Daily Note date (YYYY-MM-DD).',
    inputSchema: {
      date: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const schedule = getScheduleForDate(args.date);
    return {
      content: [{ type: 'text' as const, text: `${schedule.date}: ${schedule.scheduleBlocks.length} blocks` }],
      structuredContent: { schedule },
    };
  }
);

server.registerTool(
  'studio_schedule',
  {
    title: 'Update Daily Schedule',
    description: 'Add, move/resize, toggle, or delete a schedule block in a Daily Note (defaults to today).',
    inputSchema: {
      action: z.enum(['add', 'update', 'toggle', 'delete']),
      date: z.string().optional(),
      line: z.number().optional(),
      rawLine: z.string().optional(),
      start: z.string().optional(),
      end: z.string().optional(),
      title: z.string().optional(),
      kind: z.enum(['event', 'block']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    if (args.action === 'add') {
      if (!args.start || !args.title) throw new Error('start and title are required');
      addScheduleBlock({ date: args.date, start: args.start, end: args.end, title: args.title, kind: args.kind });
    } else if (args.action === 'update') {
      if (!args.start || !args.end) throw new Error('start and end are required');
      updateScheduleBlock({ date: args.date, line: args.line, rawLine: args.rawLine, start: args.start, end: args.end });
    } else if (args.action === 'toggle') {
      toggleScheduleBlock({ date: args.date, line: args.line, rawLine: args.rawLine });
    } else if (args.action === 'delete') {
      deleteScheduleBlock({ date: args.date, line: args.line, rawLine: args.rawLine });
    }
    const base = stateToolResponse();
    const schedule = getScheduleForDate(args.date);
    return {
      ...base,
      structuredContent: {
        ...base.structuredContent,
        schedule,
      },
    };
  }
);

server.registerTool(
  'studio_promote_idea',
  {
    title: 'Promote Daily Idea',
    description: 'Move a Daily #idea entry into a project note or new app concept.',
    inputSchema: {
      sourcePath: z.string(),
      line: z.number().optional(),
      rawLine: z.string().optional(),
      text: z.string(),
      destinationType: z.enum(['new-idea', 'app-idea', 'app-task']),
      project: z.string().optional(),
      title: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    promoteDailyIdea(args);
    return stateToolResponse();
  }
);

server.registerTool(
  'studio_read_note',
  {
    title: 'Read Vault Markdown Note',
    description: 'Read a Markdown note from the Obsidian Vault for in-app viewing.',
    inputSchema: {
      path: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const note = readVaultNote(args.path);
    return {
      content: [{ type: 'text' as const, text: note.title }],
      structuredContent: { note },
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(`${STUDIO_CONFIG.pluginId} MCP server fatal error:`, err);
  process.exit(1);
});
