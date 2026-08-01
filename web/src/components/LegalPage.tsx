import { useEffect } from 'react';
import { Link } from 'react-router-dom';

interface LegalPageProps {
  title: string;
  lastUpdated: string;
  children: React.ReactNode;
}

export function LegalPage({ title, lastUpdated, children }: LegalPageProps) {
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · Focus`;
    return () => {
      document.title = previous;
    };
  }, [title]);

  return (
    <div className="min-h-screen bg-white text-slate-900 dark:bg-[#0a0a0c] dark:text-slate-100">
      <div className="mx-auto max-w-2xl px-6 py-16">
        <Link
          to="/"
          className="text-sm text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
        >
          &larr; Back to Focus
        </Link>

        <h1 className="mt-8 text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-slate-500">Last updated {lastUpdated}</p>

        <div className="mt-10 space-y-10">{children}</div>
      </div>
    </div>
  );
}

export function LegalSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold mb-3">{title}</h2>
      <div className="space-y-3 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-2 [&_a]:text-accent-blue [&_a]:underline [&_strong]:text-slate-900 dark:[&_strong]:text-slate-100">
        {children}
      </div>
    </section>
  );
}
