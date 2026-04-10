import type { Session } from '../shared/types';

interface SessionSummaryProps {
  session: Session;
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

  return (
    <div className="px-4 py-1.5">
      <div className="flex items-start gap-3">
        <span className="text-[11px] text-slate-500 mt-0.5 w-14 flex-shrink-0 tabular-nums">
          {duration}
        </span>
        <p className="flex-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400 italic whitespace-pre-wrap">
          {session.summary}
        </p>
      </div>
    </div>
  );
}
