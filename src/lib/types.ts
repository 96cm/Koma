export type TaskStatus = 'todo' | 'in_progress' | 'waiting' | 'done' | 'cancelled';
export type TaskPriority = 'highest' | 'high' | 'medium' | 'low' | 'lowest' | 'none';

export interface TaskItem {
  id: string;
  path: string;
  fileName: string;
  project: string;
  line: number;
  rawLine: string;
  text: string;
  status: TaskStatus;
  priority: TaskPriority;
  scheduled: string | null;
  due: string | null;
  start: string | null;
  created: string | null;
  doneDate: string | null;
  tags: string[];
  milestone?: string;
}

export interface MilestoneInfo {
  id: string;
  project: string;
  path: string;
  line: number;
  title: string;
  targetDate: string | null;
  doneCount: number;
  openCount: number;
  waitingCount: number;
  totalCount: number;
  progressPct: number;
}

export interface ScheduleBlock {
  id: string;
  line: number;
  rawLine: string;
  start: string; // HH:mm
  end: string; // HH:mm
  title: string;
  kind: 'event' | 'block';
  done: boolean;
}

export interface DailyIdea {
  id: string;
  path: string;
  fileName: string;
  date: string;
  line: number;
  rawLine: string;
  text: string;
}

export interface BulletItem {
  line: number;
  text: string;
  rawLine: string;
}

export interface ActivityTodoItem {
  text: string;
  status: TaskStatus;
  line: number;
  rawLine: string;
  path: string;
}

export interface ActivityLogItem {
  id: string;
  date: string;
  line: number;
  time: string;
  project: string;
  kindTag?: string;
  title: string;
  tags: string[];
  done: string[];
  next: string[];
  todos?: ActivityTodoItem[];
}

export interface NoteSummary {
  path: string;
  name: string;
  project: string;
  mtime: number;
  tags: string[];
  status?: string;
  priority?: string;
  category?: string;
  openTaskCount: number;
  doneTaskCount: number;
}

export interface IdeaNote extends NoteSummary {
  concept: string;
  tasks: TaskItem[];
}

export interface ProjectInfo {
  name: string;
  isIdeas: boolean;
  baseNotePath: string;
  baseNoteExists: boolean;
  summary: string;
  status: string;
  repos: string[];
  milestones: MilestoneInfo[];
  ideas: BulletItem[];
  tasks: TaskItem[];
  activityLogs: ActivityLogItem[];
  issues: NoteSummary[];
  plans: NoteSummary[];
  recentNotes: NoteSummary[];
  ideaNotes: IdeaNote[];
}

export interface VaultState {
  today: string;
  now: string;
  vaultName: string;
  projects: ProjectInfo[];
  milestones: MilestoneInfo[];
  overdueTasks: TaskItem[];
  todayTasks: TaskItem[];
  upcomingTasks: TaskItem[];
  focusTasks: TaskItem[];
  doneToday: TaskItem[];
  backlogTasks: TaskItem[];
  scheduleBlocks: ScheduleBlock[];
  daily: {
    todayExists: boolean;
    todayPath: string;
    focusText: string;
    timeline: BulletItem[];
    activityLogs: ActivityLogItem[];
    dailyIdeas: DailyIdea[];
    recentDailyCount: number;
    totalDailyCount: number;
  };
  stats: {
    overdueCount: number;
    todayCount: number;
    upcomingCount: number;
    focusCount: number;
    inProgressCount: number;
    doneTodayCount: number;
    scheduleCount: number;
    totalOpenCount: number;
    dailyIdeasCount: number;
    recentDailyCount: number;
    evictedCount: number;
  };
}

export interface WorktreeInfo {
  repo: string;
  path: string;
  branch: string;
  prunable: boolean;
  date: string;
  subject: string;
  dirty: number;
  summary?: string;
  nextStep?: string;
  recommendation?: 'active' | 'merge' | 'cleanup';
  summaryUpdatedAt?: string;
  taskId?: string;
  taskPath?: string;
  taskText?: string;
}
