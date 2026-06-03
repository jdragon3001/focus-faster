import { SectionReveal } from './SectionReveal';

export function AISection() {
  return (
    <SectionReveal>
      <section className="py-20 md:py-28 px-6 bg-slate-50">
        <div className="max-w-3xl mx-auto">
          <div className="mb-12 text-center">
            <h2 className="text-2xl md:text-3xl font-bold text-slate-900 tracking-tight mb-4">
              AI that works while you work.
            </h2>
            <p className="text-slate-500 text-lg max-w-xl mx-auto">
              Every voice log gets cleaned up, checked against your sub-steps, and turned into suggested next actions.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl shadow-lg shadow-slate-200/50 overflow-hidden">
            <div className="bg-red-50/50 p-5 md:p-6">
              <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-medium text-red-400 mb-3">
                <span className="w-1.5 h-1.5 rounded-full bg-red-300" />
                What you said
              </span>
              <p className="text-sm text-slate-500 leading-relaxed">
                <span className="line-through decoration-red-300/70 text-slate-400">Um,</span>{' '}
                so I just finished the
                <span className="line-through decoration-red-300/70 text-slate-400">, uh,</span>{' '}
                the API
                {' '}<span className="line-through decoration-red-300/70 text-slate-400">thing</span>{' '}
                for the client portal.
                {' '}<span className="line-through decoration-red-300/70 text-slate-400">Oh and</span>{' '}
                I also started looking at the auth flow
                {' '}<span className="line-through decoration-red-300/70 text-slate-400">but didn&apos;t get too far with that yet.</span>
              </p>
            </div>

            <div className="flex items-center justify-center py-2 bg-gradient-to-b from-red-50/30 to-emerald-50/30">
              <div className="w-8 h-8 rounded-full bg-white border border-slate-200 shadow-sm flex items-center justify-center">
                <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                </svg>
              </div>
            </div>

            <div className="bg-emerald-50/50 p-5 md:p-6">
              <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-medium text-emerald-500 mb-3">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                What Focus saves
              </span>
              <p className="text-sm text-emerald-700 leading-relaxed font-medium">
                Finished the API integration for the client portal. Started reviewing the auth flow.
              </p>
              <div className="mt-4 pt-3 border-t border-emerald-200/50 flex flex-col gap-1">
                <span className="text-[11px] text-emerald-600/70">
                  ✓ &quot;Build client portal API&quot; marked complete
                </span>
                <span className="text-[11px] text-slate-500">
                  → Suggested: Complete auth flow token refresh logic
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </SectionReveal>
  );
}
