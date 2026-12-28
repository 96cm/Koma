import { useState } from 'react';
import dayjs from 'dayjs';
import { Check, Clock, Hourglass, MessageCircle, Play, X } from 'lucide-react';
import type { ScheduleBlock, TaskItem } from '@/lib/types';

export function stripLeadingEmoji(name: string) {
  return name.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '').trim() || name;
}

function addMinutes(hhmm: string, delta: number) {
  const [h, m] = hhmm.split(':').map(Number);
  const total = Math.min(23 * 60 + 30, Math.max(0, h * 60 + m + delta));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function defaultStartTime(blocks: ScheduleBlock[]) {
  const now = dayjs();
  let mins = Math.ceil((now.hour() * 60 + now.minute()) / 30) * 30;
  if (mins < 7 * 60) mins = 9 * 60;
  if (mins > 22 * 60) mins = 21 * 60;
  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };
  for (let i = 0; i < 16; i++) {
    const s = mins + i * 30;
    const e = s + 60;
    if (e > 23 * 60) break;
    if (!blocks.some((b) => s < toMin(b.end) && e > toMin(b.start))) {
      return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    }
  }
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

interface Props {
  task: TaskItem;
  today: string;
  vaultName: string;
  scheduleBlocks: ScheduleBlock[];
  hideProject?: boolean;
  highlighted?: boolean;
  onUpdate: (task: TaskItem, action: 'cycle' | 'toggleToday') => Promise<void>;
  onToggleWait?: (task: TaskItem) => Promise<void>;
  onPinFocus: (task: TaskItem) => Promise<void>;
  onSchedule: (task: TaskItem, start: string, end: string) => Promise<void>;
  onAskDot: (task: TaskItem) => void;
  onOpenNote?: (path: string) => void;
}

export default function TaskRow({
  task,
  today,
  scheduleBlocks,
  hideProject,
  highlighted,
  onUpdate,
  onToggleWait,
  onPinFocus,
  onSchedule,
  onAskDot,
  onOpenNote,
}: Props) {
  const [showBlock, setShowBlock] = useState(false);
  const [blockStart, setBlockStart] = useState(() => defaultStartTime(scheduleBlocks));

  const isToday = Boolean(task.scheduled && task.scheduled <= today);
  const isOverdue = Boolean((task.due && task.due < today) || (task.scheduled && task.scheduled < today));
  const prioMap: Record<string, string> = { highest: 'Urgent', high: 'High', medium: 'Medium', low: 'Low' };

  const statusBtnCls =
    task.status === 'done'
      ? 'btn-accent'
      : task.status === 'in_progress'
        ? 'btn-secondary'
        : task.status === 'waiting'
          ? 'btn-warning'
          : 'btn-ghost border-base-300';

  return (
    <div
      id={task.id}
      className={`rounded-xl border p-3 transition-all ${
        highlighted
          ? 'bg-primary/15 border-primary ring-2 ring-primary/50'
          : task.status === 'in_progress'
            ? 'bg-secondary/15 border-secondary'
            : task.status === 'waiting'
              ? 'bg-warning/10 border-warning/60'
              : task.status === 'done'
                ? 'bg-base-200/50 border-base-300/60 opacity-60'
                : 'bg-base-100 border-base-300/70 hover:border-primary'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          className={`btn btn-xs btn-circle ${statusBtnCls} mt-0.5 shrink-0`}
          title="Cycle status: Todo -> In Progress -> Done"
          onClick={() => onUpdate(task, 'cycle')}
        >
          {task.status === 'done' ? (
            <Check className="w-3 h-3" />
          ) : task.status === 'in_progress' ? (
            <span className="w-2 h-2 rounded-full bg-current" />
          ) : task.status === 'waiting' ? (
            <Hourglass className="w-3 h-3" />
          ) : null}
        </button>
        <div className="min-w-0 flex-1">
          <div
            className={`text-sm font-medium leading-snug break-words [overflow-wrap:anywhere] ${
              task.status === 'done' ? 'line-through opacity-70' : ''
            }`}
          >
            {task.text}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5 pl-8">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 text-[11px] text-base-content/65">
          {!hideProject && <span className="font-medium text-base-content/80">{stripLeadingEmoji(task.project)}</span>}
          {task.status === 'in_progress' && (
            <span className="inline-flex items-center gap-1 font-semibold text-base-content bg-secondary/30 px-1.5 py-0.5 rounded-md text-[10.5px]">
              In Progress
            </span>
          )}
          {task.status === 'waiting' && (
            <span className="inline-flex items-center gap-1 font-semibold text-base-content bg-warning/30 px-1.5 py-0.5 rounded-md text-[10.5px]">
              Waiting
            </span>
          )}
          {task.scheduled && (
            <span className={`font-mono ${isOverdue ? 'text-error font-semibold' : isToday ? 'text-base-content font-semibold' : ''}`}>
              {task.scheduled}
            </span>
          )}
          {task.due && (
            <span className={`font-mono ${isOverdue ? 'text-error font-semibold' : ''}`}>
              Due {task.due}
            </span>
          )}
          {task.priority !== 'none' && prioMap[task.priority] && (
            <span className="font-medium opacity-80">{prioMap[task.priority]}</span>
          )}
          {onOpenNote ? (
            <button
              type="button"
              className="max-w-[160px] truncate cursor-pointer opacity-75 hover:opacity-100 hover:underline transition-opacity"
              title={`Read ${task.fileName}`}
              onClick={() => onOpenNote(task.path)}
            >
              {task.fileName}
            </button>
          ) : (
            <span className="max-w-[160px] truncate opacity-75">{task.fileName}</span>
          )}
        </div>

        <div className="flex items-center gap-1 ml-auto shrink-0">
          {task.status !== 'done' && (
            <>
              <button
                type="button"
                className={`btn btn-xs ${isToday ? 'btn-secondary' : 'btn-ghost border-base-300/80'} rounded-lg`}
                onClick={() => onUpdate(task, 'toggleToday')}
              >
                {isToday ? 'Today' : '+ Today'}
              </button>
              <button
                type="button"
                className={`btn btn-xs btn-square ${showBlock ? 'btn-primary' : 'btn-ghost border-base-300/80'} rounded-lg`}
                title="Timeblock"
                onClick={() => {
                  setBlockStart(defaultStartTime(scheduleBlocks));
                  setShowBlock((v) => !v);
                }}
              >
                <Clock className="w-3.5 h-3.5" />
              </button>
              {onToggleWait && (
                <button
                  type="button"
                  className={`btn btn-xs btn-square rounded-lg ${task.status === 'waiting' ? 'btn-warning' : 'btn-ghost border-base-300/80'}`}
                  title={task.status === 'waiting' ? 'Clear Waiting (- [?])' : 'Mark as Waiting (- [?])'}
                  onClick={() => onToggleWait(task)}
                >
                  <Hourglass className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                className={`btn btn-xs btn-square rounded-lg ${task.status === 'in_progress' ? 'btn-secondary' : 'btn-ghost border-base-300/80'}`}
                title="Start / Play now"
                onClick={() => onPinFocus(task)}
              >
                <Play className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-xs btn-square btn-ghost border-base-300/80 rounded-lg"
            title="Discuss with Assistant"
            onClick={() => onAskDot(task)}
          >
            <MessageCircle className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {showBlock && (
        <div className="mt-2.5 p-2.5 rounded-xl bg-base-200/80 border border-base-300 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold">Timeblock:</span>
          <input
            type="time"
            className="input input-bordered input-xs font-mono"
            value={blockStart}
            onChange={(e) => setBlockStart(e.target.value)}
          />
          <div className="join">
            {[30, 60, 90].map((dur) => (
              <button
                key={dur}
                type="button"
                className="btn btn-xs join-item btn-primary"
                onClick={async () => {
                  await onSchedule(task, blockStart, addMinutes(blockStart, dur));
                  setShowBlock(false);
                }}
              >
                {dur}m
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-xs btn-ghost btn-square ml-auto" onClick={() => setShowBlock(false)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
