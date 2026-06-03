import { Link } from 'react-router-dom';
import { SectionReveal } from './SectionReveal';

export function CTASection() {
  return (
    <SectionReveal>
      <section className="flex min-h-[40vh] items-center justify-center bg-slate-50 px-6 py-24 md:py-32">
        <div className="text-center">
          <h2 className="text-3xl font-bold tracking-tight text-slate-900 md:text-4xl">
            Stop losing track of your day.
          </h2>

          <p className="mx-auto mt-4 max-w-md text-lg text-slate-500">
            Focus is available now for macOS. Create an account and start
            logging.
          </p>

          <div className="mt-8">
            <Link
              to="/register"
              className="inline-block rounded-lg bg-slate-900 px-6 py-3 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              Get started — it's free
            </Link>
          </div>

          <p className="mt-6 text-[13px] italic text-slate-400">
            Built by one person who kept forgetting what they worked on.
          </p>
        </div>
      </section>
    </SectionReveal>
  );
}
