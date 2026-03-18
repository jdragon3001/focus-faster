import type { Session } from '../shared/types';

interface SessionSummaryProps {
  session: Session;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  let h = d.getHours();
  const m = d.getMinutes();
  const ampm = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${h}:${m.toString().padStart(2, '0')}${ampm}`;
}

function formatDuration(startIso: string, endIso: string): string {
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 60) return `${totalMin} min`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function SessionSummary({ session }: SessionSummaryProps) {
  if (!session.summary || !session.ended_at) return null;

  const duration = formatDuration(session.started_at, session.ended_at);
  const timeRange = `${formatTime(session.started_at)}\u2013${formatTime(session.ended_at)}`;

  return (
    <div className="mx-4 my-3 px-4 py-3 rounded-lg bg-slate-100 border border-slate-200 dark:bg-slate-800/50 dark:border-white/5">
      <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-2 font-medium">
        Session Summary &middot; {duration} &middot; {timeRange}
      </div>
      <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
        {session.summary}
      </p>
    </div>
  );
}
