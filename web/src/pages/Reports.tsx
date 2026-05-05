import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useTasksStore } from '../stores/tasks';
import type { ReportData, ReportTaskEntry, Group } from '../types';

type Preset = 'today' | 'yesterday' | 'this-week' | 'last-week' | 'this-month';

function getDateRange(preset: Preset): { start: string; end: string; label: string } {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  switch (preset) {
    case 'today': {
      const end = new Date(today.getTime() + 86400000);
      return { start: today.toISOString(), end: end.toISOString(), label: 'Today' };
    }
    case 'yesterday': {
      const start = new Date(today.getTime() - 86400000);
      return { start: start.toISOString(), end: today.toISOString(), label: 'Yesterday' };
    }
    case 'this-week': {
      const dayOfWeek = today.getDay();
      const monday = new Date(today.getTime() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1) * 86400000);
      const end = new Date(today.getTime() + 86400000);
      return { start: monday.toISOString(), end: end.toISOString(), label: 'This Week' };
    }
    case 'last-week': {
      const dayOfWeek = today.getDay();
      const thisMonday = new Date(today.getTime() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1) * 86400000);
      const lastMonday = new Date(thisMonday.getTime() - 7 * 86400000);
      return { start: lastMonday.toISOString(), end: thisMonday.toISOString(), label: 'Last Week' };
    }
    case 'this-month': {
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const end = new Date(today.getTime() + 86400000);
      return { start: monthStart.toISOString(), end: end.toISOString(), label: 'This Month' };
    }
  }
}

function formatDuration(minutes: number): string {
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatTime(isoString: string): string {
  return new Date(isoString).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).toLowerCase();
}

interface TasksByGroup {
  groupName: string;
  tasks: ReportTaskEntry[];
}

function groupByGroup(tasks: ReportTaskEntry[]): TasksByGroup[] {
  const map = new Map<string, TasksByGroup>();
  for (const entry of tasks) {
    const key = entry.group_name;
    if (!map.has(key)) {
      map.set(key, { groupName: key, tasks: [] });
    }
    map.get(key)!.tasks.push(entry);
  }
  return [...map.values()].sort((a, b) => b.tasks.length - a.tasks.length);
}

function generateMarkdown(report: ReportData, summary: string | null, label: string): string {
  const lines: string[] = [];
  lines.push(`# ${label} Report`);
  lines.push('');

  if (summary) {
    lines.push(summary);
    lines.push('');
  }

  lines.push(`**${report.total_tasks} tasks completed** | ${formatDuration(report.total_session_minutes)} tracked`);
  lines.push('');

  const groups = groupByGroup(report.tasks);
  for (const group of groups) {
    lines.push(`## ${group.groupName}`);
    for (const entry of group.tasks) {
      const time = entry.task.ended_at ? formatTime(entry.task.ended_at) : '';
      lines.push(`- ${entry.task.title}${time ? ` (${time})` : ''}`);
      if (entry.task.description) {
        lines.push(`  ${entry.task.description}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function Reports() {
  const storeGroups = useTasksStore((s) => s.groups);
  const fetchGroups = useTasksStore((s) => s.fetchGroups);
  const [preset, setPreset] = useState<Preset>('today');
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  const [report, setReport] = useState<ReportData | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetchGroups();
  }, [fetchGroups]);

  const fetchReport = useCallback(async () => {
    setIsLoading(true);
    setSummary(null);
    const range = getDateRange(preset);

    let taskQuery = supabase
      .from('tasks')
      .select('*')
      .eq('status', 'completed')
      .gte('ended_at', range.start)
      .lt('ended_at', range.end)
      .order('ended_at', { ascending: false });

    if (groupFilter) {
      taskQuery = taskQuery.eq('group_id', groupFilter);
    }

    const { data: tasks } = await taskQuery;
    if (!tasks || tasks.length === 0) {
      setReport({
        start_date: range.start,
        end_date: range.end,
        group_filter: groupFilter,
        tasks: [],
        total_tasks: 0,
        total_session_minutes: 0,
      });
      setIsLoading(false);
      return;
    }

    const taskIds = tasks.map((t) => t.id);
    const { data: groups } = await supabase.from('groups').select('id, name');
    const groupMap = new Map((groups ?? []).map((g) => [g.id, g.name]));

    const { data: logEntries } = await supabase
      .from('log_entries')
      .select('task_id, cleaned_text, transcript, created_at')
      .in('task_id', taskIds)
      .gte('created_at', range.start)
      .lt('created_at', range.end)
      .order('created_at', { ascending: true });

    const { data: sessions } = await supabase
      .from('sessions')
      .select('task_id, started_at, ended_at')
      .in('task_id', taskIds)
      .not('ended_at', 'is', null);

    const reportTasks: ReportTaskEntry[] = tasks.map((task) => {
      const taskLogs = (logEntries ?? []).filter((le) => le.task_id === task.id);
      const taskSessions = (sessions ?? []).filter((s) => s.task_id === task.id);
      let totalMs = 0;
      for (const s of taskSessions) {
        if (s.started_at && s.ended_at) {
          const diff = new Date(s.ended_at).getTime() - new Date(s.started_at).getTime();
          if (diff > 0) totalMs += diff;
        }
      }
      return {
        task,
        group_name: groupMap.get(task.group_id) ?? 'Unknown',
        log_entries: taskLogs.map((le) => ({ text: le.cleaned_text || le.transcript, created_at: le.created_at })),
        session_minutes: Math.round(totalMs / 60000),
      };
    });

    const totalMinutes = reportTasks.reduce((sum, t) => sum + t.session_minutes, 0);
    setReport({
      start_date: range.start,
      end_date: range.end,
      group_filter: groupFilter,
      tasks: reportTasks,
      total_tasks: tasks.length,
      total_session_minutes: totalMinutes,
    });
    setIsLoading(false);
  }, [preset, groupFilter]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const handleGenerateSummary = useCallback(async () => {
    if (!report || report.total_tasks === 0) return;
    setIsSummarizing(true);
    const range = getDateRange(preset);
    const { data, error } = await supabase.functions.invoke('report-summary', {
      body: {
        start_date: range.start,
        end_date: range.end,
        group_id: groupFilter,
      },
    });
    if (!error && data?.summary) {
      setSummary(data.summary as string);
    }
    setIsSummarizing(false);
  }, [report, preset, groupFilter]);

  const handleExport = useCallback(async () => {
    if (!report) return;
    const range = getDateRange(preset);
    const md = generateMarkdown(report, summary, range.label);
    await navigator.clipboard.writeText(md);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [report, summary, preset]);

  const range = getDateRange(preset);
  const groups = report ? groupByGroup(report.tasks) : [];

  const presets: { key: Preset; label: string }[] = [
    { key: 'today', label: 'Today' },
    { key: 'yesterday', label: 'Yesterday' },
    { key: 'this-week', label: 'This Week' },
    { key: 'last-week', label: 'Last Week' },
    { key: 'this-month', label: 'This Month' },
  ];

  return (
    <div className="h-dvh flex flex-col bg-white dark:bg-slate-900 overflow-hidden">
      {/* Header */}
      <div className="flex-shrink-0 px-6 pt-6 pb-4 border-b border-slate-200 dark:border-white/5">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-lg font-semibold text-slate-800 dark:text-slate-100">Reports</h1>
          <Link
            to="/"
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors text-sm"
          >
            Back to tasks
          </Link>
        </div>

        {/* Date presets */}
        <div className="flex gap-1 mb-3 flex-wrap">
          {presets.map((p) => (
            <button
              key={p.key}
              onClick={() => setPreset(p.key)}
              className={`px-2.5 py-1 rounded text-[11px] transition-colors ${
                preset === p.key
                  ? 'bg-accent-purple/15 text-accent-purple font-medium'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Group filter + actions */}
        <div className="flex items-center gap-3 flex-wrap">
          <select
            value={groupFilter ?? ''}
            onChange={(e) => setGroupFilter(e.target.value || null)}
            className="text-xs bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-white/5 rounded px-2 py-1 text-slate-700 dark:text-slate-300 outline-none"
          >
            <option value="">All Groups</option>
            {storeGroups.map((g: Group) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>

          {report && report.total_tasks > 0 && (
            <div className="flex items-center gap-3 ml-auto">
              <button
                onClick={handleGenerateSummary}
                disabled={isSummarizing}
                className="text-[11px] text-accent-purple hover:text-accent-purple/80 transition-colors disabled:opacity-50"
              >
                {isSummarizing ? 'Generating...' : summary ? 'Regenerate summary' : 'Generate AI summary'}
              </button>
              <button
                onClick={handleExport}
                className="text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition-colors"
              >
                {copied ? 'Copied!' : 'Export'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-6 py-4">
        {isLoading && (
          <div className="flex items-center justify-center py-12">
            <div className="w-5 h-5 rounded-full border-2 border-t-transparent animate-spin border-slate-400 dark:border-slate-600" />
          </div>
        )}

        {!isLoading && report && report.total_tasks === 0 && (
          <div className="flex items-center justify-center py-12">
            <p className="text-sm text-slate-400 dark:text-slate-600">No completed tasks for {range.label.toLowerCase()}</p>
          </div>
        )}

        {!isLoading && report && report.total_tasks > 0 && (
          <>
            {/* Summary */}
            {summary && (
              <div className="mb-5 p-4 rounded-lg bg-accent-purple/[0.04] dark:bg-accent-purple/[0.06] border border-accent-purple/10">
                <p className="text-[13px] leading-relaxed text-slate-700 dark:text-slate-200">{summary}</p>
              </div>
            )}

            {/* Stats bar */}
            <div className="flex items-center gap-4 mb-5 text-[12px] text-slate-500 dark:text-slate-500">
              <span>{report.total_tasks} task{report.total_tasks !== 1 ? 's' : ''} completed</span>
              {report.total_session_minutes > 0 && (
                <span>{formatDuration(report.total_session_minutes)} tracked</span>
              )}
            </div>

            {/* Task list by group */}
            {groups.map((group) => (
              <div key={group.groupName} className="mb-5">
                <h3 className="text-[11px] uppercase tracking-wider text-slate-400 dark:text-slate-600 font-medium mb-2">
                  {group.groupName}
                </h3>
                <div className="flex flex-col gap-1">
                  {group.tasks.map((entry) => (
                    <div
                      key={entry.task.id}
                      className="flex items-start gap-2.5 py-2 px-3 rounded-md hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <span className="text-accent-green/60 mt-0.5 text-xs flex-shrink-0">&#10003;</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] text-slate-700 dark:text-slate-200">{entry.task.title}</p>
                        {entry.task.description && (
                          <p className="text-[11px] text-slate-400 dark:text-slate-600 mt-0.5 leading-relaxed">
                            {entry.task.description}
                          </p>
                        )}
                        {entry.log_entries.length > 0 && !entry.task.description && (
                          <p className="text-[11px] text-slate-400 dark:text-slate-600 mt-0.5 italic">
                            {entry.log_entries[entry.log_entries.length - 1].text.length > 100
                              ? entry.log_entries[entry.log_entries.length - 1].text.slice(0, 100) + '...'
                              : entry.log_entries[entry.log_entries.length - 1].text}
                          </p>
                        )}
                      </div>
                      <div className="flex-shrink-0 text-right">
                        {entry.task.ended_at && (
                          <p className="text-[10px] text-slate-400 dark:text-slate-600">{formatTime(entry.task.ended_at)}</p>
                        )}
                        {entry.session_minutes > 0 && (
                          <p className="text-[10px] text-slate-400/60 dark:text-slate-700">{formatDuration(entry.session_minutes)}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
