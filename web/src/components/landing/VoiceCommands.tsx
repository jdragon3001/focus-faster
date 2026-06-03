import { SectionReveal } from './SectionReveal';

interface VoiceCommand {
  voice: string;
  result: string;
}

const commands: readonly VoiceCommand[] = [
  {
    voice: '"Create a new task called design the pricing page"',
    result: 'Task created with sub-steps',
  },
  {
    voice: '"Mark submit the 1065 as done"',
    result: 'Sub-step completed ✓',
  },
  {
    voice: '"Add a step: review the privacy policy"',
    result: 'Sub-step added to current task',
  },
  {
    voice: '"Move the design task to the Side Project group"',
    result: 'Task moved to Side Project',
  },
];

function MicIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="19" x2="12" y2="22" />
    </svg>
  );
}

function CommandCard({ voice, result }: VoiceCommand) {
  return (
    <div className="bg-white border border-slate-200 shadow-sm rounded-xl p-6 hover:border-slate-300 hover:shadow-md transition-all">
      <div className="relative w-8 h-8 flex items-center justify-center">
        <div className="absolute inset-0 bg-rose-50 rounded-full" />
        <span className="relative text-rose-400">
          <MicIcon />
        </span>
      </div>
      <p className="text-[14px] text-slate-500 italic mt-3">{voice}</p>
      <p className="text-[14px] text-emerald-600 font-medium mt-2">{result}</p>
    </div>
  );
}

export function VoiceCommands() {
  return (
    <section className="py-24 md:py-32 px-6">
      <div className="max-w-4xl mx-auto">
        <SectionReveal>
          <h2 className="text-3xl md:text-4xl font-semibold text-slate-900 tracking-tight text-center">
            Your voice runs the whole app.
          </h2>
          <p className="text-slate-500 mt-4 text-lg max-w-2xl text-center mx-auto">
            Create tasks. Move things around. Mark work complete. All without
            touching your keyboard.
          </p>
        </SectionReveal>

        <div className="grid md:grid-cols-2 gap-4 mt-12">
          {commands.map((cmd) => (
              <SectionReveal key={cmd.voice}>
                <CommandCard voice={cmd.voice} result={cmd.result} />
              </SectionReveal>
            ))}
        </div>
      </div>
    </section>
  );
}
