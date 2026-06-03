import type { ReactNode } from 'react';
import { SectionReveal } from './SectionReveal';

interface FeatureCardProps {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  iconBg: string;
}

function FeatureCard({ icon, title, children, iconBg }: FeatureCardProps) {
  return (
    <div className="flex h-full flex-col bg-white border border-slate-200 rounded-xl p-5 hover:shadow-md transition-shadow">
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center mb-3 ${iconBg}`}>
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-slate-900 mb-1.5">{title}</h3>
      <div className="text-[13px] text-slate-500 leading-relaxed">{children}</div>
    </div>
  );
}

function MenuBarIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" className="text-blue-500">
      <rect x="2" y="3" width="20" height="2.5" rx="1.25" fill="currentColor" />
      <rect x="2" y="8" width="20" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function AppendLogIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" className="text-purple-500">
      <path d="M4 6h16M4 10h13M4 14h10M4 18h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function SummaryIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" className="text-emerald-500">
      <rect x="3" y="2" width="18" height="20" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 7h8M8 12h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="16" cy="17" r="2.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function ShortcutIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" className="text-amber-500">
      <rect x="2" y="4" width="20" height="16" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
      <rect x="5" y="7.5" width="4" height="3" rx="0.75" fill="currentColor" />
      <rect x="11" y="7.5" width="4" height="3" rx="0.75" fill="currentColor" />
      <rect x="7" y="13" width="10" height="3" rx="0.75" fill="currentColor" />
    </svg>
  );
}

function CloudSyncIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" className="text-rose-500">
      <path d="M6.5 19a4.5 4.5 0 0 1-.42-8.98 7 7 0 0 1 13.84 0A4.5 4.5 0 0 1 17.5 19H6.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M12 13v4m0-4l-1.5 1.5M12 13l1.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MobileIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" className="text-amber-500">
      <rect x="5" y="2" width="14" height="20" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="18.5" r="1.25" fill="currentColor" />
      <path d="M9 5.5h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5 text-[11px] text-slate-500 font-mono">
      {children}
    </kbd>
  );
}

export function FeatureGrid() {
  return (
    <section className="py-20 md:py-28 px-6">
      <div className="max-w-5xl mx-auto">
        <SectionReveal>
          <h2 className="text-2xl md:text-3xl font-bold text-slate-900 tracking-tight text-center mb-12">
            Everything else you'd want to know.
          </h2>
        </SectionReveal>

        <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4">
          <SectionReveal>
            <FeatureCard icon={<MenuBarIcon />} title="Menu bar native" iconBg="bg-blue-50">
              Lives in your menu bar. No dock icon. No window clutter. Overlays appear and disappear in milliseconds.
            </FeatureCard>
          </SectionReveal>

          <SectionReveal>
            <FeatureCard icon={<AppendLogIcon />} title="Append-only log" iconBg="bg-purple-50">
              Your work log can't be edited or deleted. An honest record of what you actually did.
            </FeatureCard>
          </SectionReveal>

          <SectionReveal>
            <FeatureCard icon={<SummaryIcon />} title="Session summaries" iconBg="bg-emerald-50">
              End a work session and get an AI-written narrative of what you accomplished and what's next.
            </FeatureCard>
          </SectionReveal>

          <SectionReveal>
            <FeatureCard icon={<ShortcutIcon />} title="Global shortcuts" iconBg="bg-amber-50">
              <div className="flex flex-wrap items-center gap-1.5">
                <Kbd>&#8984;&#8679;Space</Kbd>
                <span>to log</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                <Kbd>&#8984;&#8679;L</Kbd>
                <span>full window</span>
              </div>
            </FeatureCard>
          </SectionReveal>

          <SectionReveal>
            <FeatureCard icon={<CloudSyncIcon />} title="Cloud synced" iconBg="bg-rose-50">
              Your data syncs across devices via the cloud. Pick up where you left off, anywhere.
            </FeatureCard>
          </SectionReveal>

          <SectionReveal>
            <FeatureCard icon={<MobileIcon />} title="iOS with Action Button" iconBg="bg-amber-50">
              Press your iPhone's Action Button to voice-log instantly. Dynamic Island shows your current task.
              <span className="inline-block mt-2 text-[10px] uppercase tracking-wider text-amber-600 bg-amber-50 rounded-full px-2 py-0.5">
                Coming soon
              </span>
            </FeatureCard>
          </SectionReveal>
        </div>
      </div>
    </section>
  );
}
