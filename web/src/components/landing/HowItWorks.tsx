import { SectionReveal } from './SectionReveal';

interface Step {
  number: number;
  title: string;
  description: string;
}

const steps: readonly Step[] = [
  {
    number: 1,
    title: 'Press a shortcut',
    description:
      'Hit ⌘⇧Space from any app. A small overlay appears instantly — no window switching required.',
  },
  {
    number: 2,
    title: 'Speak naturally',
    description:
      'Say what you just did in a sentence or two. No script, no format — just talk.',
  },
  {
    number: 3,
    title: 'AI does the rest',
    description:
      'Your transcript gets cleaned up, sub-steps get checked off, and next steps get suggested. All automatically.',
  },
] as const;

export function HowItWorks() {
  return (
    <SectionReveal>
      <section className="bg-slate-50 py-20 md:py-28 px-6">
        <h2 className="text-2xl md:text-3xl font-bold text-slate-900 tracking-tight text-center">
          How it works
        </h2>

        <div className="mt-14 grid md:grid-cols-3 gap-8 max-w-4xl mx-auto relative">
          {/* Connecting lines between number circles (desktop only) */}
          <div
            className="hidden md:block absolute top-4 h-px bg-slate-200"
            style={{ left: 'calc(16.667% + 16px)', right: 'calc(16.667% + 16px)' }}
            aria-hidden="true"
          />

          {steps.map((step) => (
            <div key={step.number} className="text-center relative">
              <div className="w-8 h-8 rounded-full bg-slate-900 text-white text-sm font-medium flex items-center justify-center mx-auto">
                {step.number}
              </div>
              <h3 className="mt-4 text-base font-semibold text-slate-900">
                {step.title}
              </h3>
              <p className="mt-2 text-sm text-slate-500 leading-relaxed max-w-[260px] mx-auto">
                {step.description}
              </p>
            </div>
          ))}
        </div>
      </section>
    </SectionReveal>
  );
}
