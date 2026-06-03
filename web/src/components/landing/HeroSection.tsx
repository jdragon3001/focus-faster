import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { WaveformVisual } from './WaveformVisual';

const EASE_OUT_EXPO = 'cubic-bezier(0.16, 1, 0.3, 1)';

function entryStyle(mounted: boolean, delay: number): React.CSSProperties {
  return {
    opacity: mounted ? 1 : 0,
    transform: mounted ? 'translateY(0)' : 'translateY(12px)',
    transition: `opacity 600ms ${EASE_OUT_EXPO} ${delay}ms, transform 600ms ${EASE_OUT_EXPO} ${delay}ms`,
  };
}

export function HeroSection() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <section className="relative min-h-[85vh] bg-white px-6 md:px-12 pt-28">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: 'radial-gradient(ellipse at 60% 50%, rgba(241,245,249,0.8) 0%, rgba(255,255,255,0) 70%)',
        }}
      />

      <div className="relative mx-auto flex max-w-6xl flex-col items-center md:flex-row md:items-center md:gap-16 lg:gap-20">
        <div className="flex-1 max-w-xl text-center md:text-left">
          <span
            className="mb-5 inline-block rounded-full bg-slate-100 px-3 py-1 text-[11px] uppercase tracking-wider text-slate-500"
            style={entryStyle(mounted, 100)}
          >
            macOS menu bar app
          </span>

          <h1
            className="text-4xl font-bold tracking-tight text-slate-900 md:text-5xl lg:text-6xl"
            style={{ lineHeight: 1.08, ...entryStyle(mounted, 200) }}
          >
            Log your work with your voice.
          </h1>

          <p
            className="mt-5 max-w-md text-lg leading-relaxed text-slate-500 mx-auto md:mx-0"
            style={entryStyle(mounted, 300)}
          >
            A macOS menu bar app that keeps you accountable. Press a shortcut, speak what you did, and AI cleans it up instantly.
          </p>

          <div
            className="mt-8 flex flex-row items-center gap-3 justify-center md:justify-start"
            style={entryStyle(mounted, 400)}
          >
            <Link
              to="/register"
              className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              Get started
            </Link>
            <Link
              to="/login"
              className="text-sm font-medium text-slate-500 transition-colors hover:text-slate-700"
            >
              Sign in
            </Link>
          </div>
        </div>

        <div
          className="mt-12 flex flex-1 items-center justify-center md:mt-0"
          style={entryStyle(mounted, 500)}
        >
          <WaveformVisual />
        </div>
      </div>
    </section>
  );
}
