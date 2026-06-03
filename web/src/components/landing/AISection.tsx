import { SectionReveal } from './SectionReveal';

const features = [
  {
    icon: (
      <svg className="w-5 h-5 text-blue-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.455 2.456L21.75 6l-1.036.259a3.375 3.375 0 0 0-2.455 2.456Z" />
      </svg>
    ),
    title: 'Transcript cleanup',
    body: 'Filler words, false starts, and verbal noise vanish. Your meaning stays intact, polished into clear sentences.',
  },
  {
    icon: (
      <svg className="w-5 h-5 text-emerald-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
      </svg>
    ),
    title: 'Completion detection',
    body: 'When you mention finishing a sub-step, Focus recognizes it and offers to check it off automatically.',
  },
  {
    icon: (
      <svg className="w-5 h-5 text-amber-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 18v-5.25m0 0a6.01 6.01 0 0 0 1.5-.189m-1.5.189a6.01 6.01 0 0 1-1.5-.189m3.75 7.478a12.06 12.06 0 0 1-4.5 0m3.75 2.383a14.406 14.406 0 0 1-3 0M14.25 18v-.192c0-.983.658-1.823 1.508-2.316a7.5 7.5 0 1 0-7.517 0c.85.493 1.509 1.333 1.509 2.316V18" />
      </svg>
    ),
    title: 'Smart suggestions',
    body: 'Based on your task and what you just said, Focus suggests 1-2 concrete next steps to keep momentum.',
  },
] as const;

export function AISection() {
  return (
    <SectionReveal>
      <section className="py-24 md:py-32 px-6">
        <div className="max-w-5xl mx-auto">
          {/* Centered heading */}
          <div className="mb-16 text-center">
            <h2 className="text-3xl md:text-4xl font-bold text-slate-900 tracking-tight mb-4">
              AI that works while you work.
            </h2>
            <p className="text-slate-500 text-lg max-w-2xl mx-auto">
              Every voice log triggers a chain of intelligence you never have to think about.
            </p>
          </div>

          {/* Full-width before/after card */}
          <div className="max-w-2xl mx-auto mb-16">
            <div className="bg-white border border-slate-200 rounded-2xl shadow-lg shadow-slate-200/50 overflow-hidden">
              {/* Raw transcript */}
              <div className="bg-red-50/60 p-5 md:p-6">
                <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-medium text-red-400 mb-3">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-300" />
                  Raw transcript
                </span>
                <p className="text-sm text-slate-500 leading-relaxed">
                  <span className="line-through decoration-red-300/70 text-slate-400">Um,</span> so I just finished the<span className="line-through decoration-red-300/70 text-slate-400">, uh,</span> the API
                  {' '}
                  <span className="line-through decoration-red-300/70 text-slate-400">thing</span>
                  {' '}for the client portal.
                  {' '}
                  <span className="line-through decoration-red-300/70 text-slate-400">Oh and</span> I also started looking at the auth flow
                  {' '}
                  <span className="line-through decoration-red-300/70 text-slate-400">but didn&apos;t get too far with that yet.</span>
                </p>
              </div>

              {/* Arrow divider */}
              <div className="flex items-center justify-center py-2 bg-gradient-to-b from-red-50/30 to-emerald-50/30">
                <div className="w-8 h-8 rounded-full bg-white border border-slate-200 shadow-sm flex items-center justify-center">
                  <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                  </svg>
                </div>
              </div>

              {/* Cleaned transcript */}
              <div className="bg-emerald-50/60 p-5 md:p-6">
                <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-medium text-emerald-500 mb-3">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Cleaned
                </span>
                <p className="text-sm text-emerald-700 leading-relaxed font-medium">
                  Finished the API integration for the client portal. Started reviewing the auth flow.
                </p>
              </div>
            </div>

            {/* Suggested steps card */}
            <div className="mt-3 bg-slate-50 border border-slate-200 rounded-xl p-4 md:p-5">
              <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-medium text-slate-400 mb-2.5">
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m3.75 13.5 10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75Z" />
                </svg>
                Suggested next steps
              </span>
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-slate-600">
                  → Complete auth flow token refresh logic
                </span>
                <span className="text-[11px] text-slate-600">
                  → Write integration tests for portal API
                </span>
              </div>
            </div>
          </div>

          {/* Three-column feature grid */}
          <div className="grid md:grid-cols-3 gap-8">
            {features.map((feature) => (
              <div
                key={feature.title}
                className="flex flex-col items-start gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center">
                  {feature.icon}
                </div>
                <h3 className="text-base font-semibold text-slate-900">
                  {feature.title}
                </h3>
                <p className="text-sm text-slate-500 leading-relaxed">
                  {feature.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </SectionReveal>
  );
}
