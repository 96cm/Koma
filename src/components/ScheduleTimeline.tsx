import { useEffect, useMemo, useRef } from 'react';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin, { type EventResizeDoneArg } from '@fullcalendar/interaction';
import type { EventClickArg, EventContentArg, EventDropArg } from '@fullcalendar/core';
import dayjs from 'dayjs';
import { Check, MessageCircle, RotateCcw, X } from 'lucide-react';
import type { ActivityLogItem, ScheduleBlock } from '@/lib/types';

interface Props {
  today: string;
  date?: string;
  blocks: ScheduleBlock[];
  activityLogs?: ActivityLogItem[];
  embedded?: boolean;
  onUpdateTime: (payload: { line: number; rawLine: string; start: string; end: string }) => Promise<void>;
  onToggle: (block: ScheduleBlock) => Promise<void>;
  onDelete: (block: ScheduleBlock) => Promise<void>;
  onAskSchedule: () => void;
  onSelectActivity?: (logId: string) => void;
  onSelectBlock?: (block: ScheduleBlock) => void;
}

function parseLogRange(timeStr: string): { start: string; end: string } | null {
  const m = (timeStr || '').match(/^(\d{1,2}:\d{2})(?:\s*[-–〜~]\s*(\d{1,2}:\d{2}))?$/);
  if (!m) return null;
  const start = m[1].padStart(5, '0');
  let end = m[2] ? m[2].padStart(5, '0') : '';
  const toMin = (t: string) => {
    const [h, min] = t.split(':').map(Number);
    return h * 60 + min;
  };
  const fromMin = (total: number) => {
    const clamped = Math.min(23 * 60 + 59, Math.max(0, total));
    return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
  };
  const sMin = toMin(start);
  let eMin = end ? toMin(end) : sMin + 30;
  if (eMin <= sMin) eMin = sMin + 30;
  end = fromMin(eMin);
  return { start, end };
}

export default function ScheduleTimeline({
  today,
  date,
  blocks,
  activityLogs = [],
  embedded = false,
  onUpdateTime,
  onToggle,
  onDelete,
  onAskSchedule,
  onSelectActivity,
  onSelectBlock,
}: Props) {
  const calendarRef = useRef<FullCalendar | null>(null);
  const activeDate = date || today;
  const isToday = activeDate === today;

  const initialScrollTime = useMemo(() => {
    if (isToday) {
      const h = Math.max(0, dayjs().hour() - 1);
      return `${String(h).padStart(2, '0')}:00:00`;
    }
    const times: string[] = [
      ...blocks.map((b) => b.start),
      ...activityLogs.map((l) => parseLogRange(l.time)?.start).filter((x): x is string => Boolean(x)),
    ].sort();
    if (times.length > 0) {
      const earliestHour = Number(times[0].slice(0, 2));
      if (!Number.isNaN(earliestHour)) {
        return `${String(Math.max(0, earliestHour - 1)).padStart(2, '0')}:00:00`;
      }
    }
    return '08:00:00';
  }, [isToday, activeDate, blocks, activityLogs]);

  const scrolledDateRef = useRef<string>('');
  const scrolledWithDataRef = useRef<boolean>(false);

  useEffect(() => {
    const api = calendarRef.current?.getApi();
    if (!api) return;
    const dateChanged = scrolledDateRef.current !== activeDate;
    const hasItems = blocks.length > 0 || activityLogs.length > 0;
    if (dateChanged) {
      api.gotoDate(activeDate);
      api.scrollToTime(initialScrollTime);
      scrolledDateRef.current = activeDate;
      scrolledWithDataRef.current = hasItems;
    } else if (!scrolledWithDataRef.current && hasItems && !isToday) {
      api.scrollToTime(initialScrollTime);
      scrolledWithDataRef.current = true;
    }
  }, [activeDate, initialScrollTime, blocks.length, activityLogs.length, isToday]);

  const events = useMemo(() => {
    const planned = blocks.map((b) => ({
      id: b.id,
      title: b.title,
      start: `${activeDate}T${b.start}:00`,
      end: `${activeDate}T${b.end}:00`,
      editable: true,
      classNames: [
        b.kind === 'event' ? 'fc-event-item' : 'fc-block-item',
        ...(b.done ? ['fc-done-item'] : []),
      ],
      extendedProps: { block: b },
    }));

    const actuals = activityLogs
      .map((log) => {
        const range = parseLogRange(log.time);
        if (!range) return null;
        return {
          id: `act:${log.id}`,
          title: log.project ? `#${log.project} ${log.title}` : log.title,
          start: `${activeDate}T${range.start}:00`,
          end: `${activeDate}T${range.end}:00`,
          editable: false,
          classNames: ['fc-activity-item'],
          extendedProps: { activity: log, start: range.start, end: range.end },
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return [...planned, ...actuals];
  }, [blocks, activityLogs, activeDate]);

  const handleDropOrResize = async (arg: EventDropArg | EventResizeDoneArg) => {
    const block = arg.event.extendedProps.block as ScheduleBlock | undefined;
    if (!block || !arg.event.start) return;
    const startDt = dayjs(arg.event.start);
    const endDt = arg.event.end ? dayjs(arg.event.end) : startDt.add(60, 'minute');
    const newStart = startDt.format('HH:mm');
    const newEnd = endDt.isAfter(startDt, 'day') && endDt.format('HH:mm') === '00:00' ? '23:59' : endDt.format('HH:mm');
    try {
      await onUpdateTime({ line: block.line, rawLine: block.rawLine, start: newStart, end: newEnd });
    } catch {
      arg.revert();
    }
  };

  const handleEventClick = (arg: EventClickArg) => {
    arg.jsEvent.preventDefault();
    const activity = arg.event.extendedProps.activity as ActivityLogItem | undefined;
    if (activity && onSelectActivity) {
      onSelectActivity(activity.id);
      return;
    }
    const block = arg.event.extendedProps.block as ScheduleBlock | undefined;
    if (block && onSelectBlock) {
      onSelectBlock(block);
    }
  };

  const renderEventContent = (arg: EventContentArg) => {
    const activity = arg.event.extendedProps.activity as ActivityLogItem | undefined;
    if (activity) {
      const start = String(arg.event.extendedProps.start || '');
      const end = String(arg.event.extendedProps.end || '');
      return (
        <div className="w-full h-full overflow-hidden leading-tight">
          <div className="flex items-center gap-1 min-w-0">
            <span className="font-mono text-[10px] opacity-65 shrink-0">
              {start}–{end}
            </span>
            {activity.kindTag && activity.kindTag !== '実績' && (
              <span className="font-semibold text-[10px] opacity-75 shrink-0">#{activity.kindTag}</span>
            )}
            {activity.project && <span className="font-bold text-[10.5px] shrink-0">#{activity.project}</span>}
          </div>
          <div className="font-medium truncate text-[11.5px]">{activity.title}</div>
        </div>
      );
    }

    const block = arg.event.extendedProps.block as ScheduleBlock | undefined;
    if (!block) return null;
    return (
      <div className="flex items-start justify-between gap-1 w-full h-full overflow-hidden">
        <div className="min-w-0 flex-1 leading-tight">
          <div className="font-mono text-[10px] opacity-70">
            {block.start}–{block.end}
          </div>
          <div className="font-semibold truncate">{block.title}</div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            className="btn btn-ghost btn-xs btn-square h-5 w-5 min-h-0"
            title="Toggle done"
            onClick={(e) => {
              e.stopPropagation();
              onToggle(block);
            }}
          >
            {block.done ? <RotateCcw className="w-3 h-3" /> : <Check className="w-3 h-3" />}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs btn-square h-5 w-5 min-h-0 opacity-60 hover:opacity-100"
            title="Remove"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(block);
            }}
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  const inner = (
    <>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-base font-bold tracking-tight">Schedule</h2>
          <p className="text-xs opacity-60">
            Drag to move or resize. Synced to {isToday ? 'Today' : activeDate} Daily Note.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {activityLogs.length > 0 ? (
            <div className="flex items-center gap-2 text-[11px] opacity-70">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-primary" />
                <span>Plan {blocks.length}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-accent" />
                <span>Actual {activityLogs.length}</span>
              </span>
            </div>
          ) : (
            <span className="text-xs font-mono opacity-50">{blocks.length}</span>
          )}
          <button type="button" className="btn btn-xs btn-outline rounded-lg gap-1" onClick={onAskSchedule}>
            <MessageCircle className="w-3 h-3" />
            <span>Ask AI</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-base-300/70 bg-base-200/30 p-2 overflow-hidden">
        <FullCalendar
          ref={calendarRef}
          plugins={[timeGridPlugin, interactionPlugin]}
          initialView="timeGridDay"
          initialDate={activeDate}
          headerToolbar={false}
          dayHeaders={false}
          allDaySlot={false}
          slotMinTime="00:00:00"
          slotMaxTime="24:00:00"
          scrollTime={initialScrollTime}
          scrollTimeReset={false}
          slotDuration="00:30:00"
          slotLabelFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
          nowIndicator={isToday}
          editable
          height={500}
          events={events}
          eventDrop={handleDropOrResize}
          eventResize={handleDropOrResize}
          eventClick={handleEventClick}
          eventContent={renderEventContent}
        />
      </div>
    </>
  );

  if (embedded) {
    return <div className="space-y-3">{inner}</div>;
  }

  return (
    <section className="card bg-base-100 border border-base-300/80 rounded-2xl">
      <div className="card-body p-4 sm:p-5 gap-3">{inner}</div>
    </section>
  );
}
