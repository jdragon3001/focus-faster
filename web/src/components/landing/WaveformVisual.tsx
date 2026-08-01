import { useEffect, useRef, useCallback } from 'react';

const BAR_COUNT = 40;
const BAR_WIDTH = 2.5;
const BAR_GAP = 2.5;
const BAR_MIN = 3;
const BAR_MAX = 36;
const CANVAS_HEIGHT = 48;

function usePrefersReducedMotion(): boolean {
  const query = typeof window !== 'undefined'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  return query?.matches ?? false;
}

export function WaveformVisual({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef(0);
  const timeRef = useRef(0);
  const reducedMotion = usePrefersReducedMotion();
  const isVisibleRef = useRef(true);

  const totalWidth = BAR_COUNT * (BAR_WIDTH + BAR_GAP) - BAR_GAP;

  const draw = useCallback((ctx: CanvasRenderingContext2D, dpr: number) => {
    const w = totalWidth;
    const h = CANVAS_HEIGHT;
    ctx.clearRect(0, 0, w * dpr, h * dpr);
    ctx.save();
    ctx.scale(dpr, dpr);

    const t = timeRef.current;

    for (let i = 0; i < BAR_COUNT; i++) {
      const x = i * (BAR_WIDTH + BAR_GAP);
      const pos = i / BAR_COUNT;

      const wave1 = Math.sin(pos * Math.PI * 3 + t * 1.8) * 0.35;
      const wave2 = Math.sin(pos * Math.PI * 5 - t * 1.2 + 1.5) * 0.25;
      const wave3 = Math.sin(pos * Math.PI * 7 + t * 0.7 + 3.2) * 0.15;
      const wave4 = Math.sin(pos * Math.PI * 2 - t * 0.4 + 5.0) * 0.25;

      const combined = 0.5 + wave1 + wave2 + wave3 + wave4;
      const envelope = Math.sin(pos * Math.PI) * 0.7 + 0.3;
      const barHeight = BAR_MIN + (BAR_MAX - BAR_MIN) * Math.max(0, Math.min(1, combined)) * envelope;

      const y = (h - barHeight) / 2;

      const lightness = 58 - combined * 12;
      const alpha = 0.5 + envelope * 0.4;

      ctx.fillStyle = `hsla(220, 12%, ${lightness}%, ${alpha})`;
      ctx.beginPath();
      ctx.roundRect(x, y, BAR_WIDTH, barHeight, BAR_WIDTH / 2);
      ctx.fill();
    }

    ctx.restore();
  }, [totalWidth]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = totalWidth * dpr;
    canvas.height = CANVAS_HEIGHT * dpr;
    canvas.style.width = `${totalWidth}px`;
    canvas.style.height = `${CANVAS_HEIGHT}px`;

    if (reducedMotion) {
      timeRef.current = 2;
      draw(ctx, dpr);
      return;
    }

    const wrapperEl = canvas.parentElement;
    let obs: IntersectionObserver | undefined;
    if (wrapperEl) {
      obs = new IntersectionObserver(([entry]) => {
        isVisibleRef.current = entry.isIntersecting;
      }, { threshold: 0.05 });
      obs.observe(wrapperEl);
    }

    const animate = () => {
      if (isVisibleRef.current && !document.hidden) {
        timeRef.current += 0.02;
        draw(ctx, dpr);
      }
      rafRef.current = requestAnimationFrame(animate);
    };
    rafRef.current = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafRef.current);
      // Without this the observer stays registered against a detached node on
      // every remount of this component.
      obs?.disconnect();
    };
  }, [draw, totalWidth, reducedMotion]);

  return (
    <div className={className}>
      <div className="relative flex flex-col items-center">
        <div className="w-[340px] bg-white border border-slate-200 rounded-2xl shadow-lg shadow-slate-200/50 p-6">

          {/* Top section: Recording state */}
          <div className="flex items-center gap-2 mb-3">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="text-[12px] text-slate-400">Recording</span>
          </div>

          <div className="flex justify-center">
            <canvas ref={canvasRef} />
          </div>

          <p className="mt-3 text-[13px] text-slate-400 italic leading-relaxed">
            "Just finished the API integration, moving on to tests..."
          </p>

          {/* Divider with AI label */}
          <div className="relative my-5">
            <div className="h-px bg-slate-100" />
            <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-white px-2 text-[10px] uppercase tracking-wider text-slate-300">
              AI
            </span>
          </div>

          {/* Bottom section: Cleaned output */}
          <div className="flex items-start gap-2">
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              fill="none"
              className="text-emerald-500 flex-shrink-0 mt-0.5"
            >
              <path
                d="M11.5 3.5L5.5 9.5L2.5 6.5"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="text-[13px] text-slate-700 font-medium leading-relaxed">
              Finished the API integration. Moving on to tests.
            </span>
          </div>

          <div className="flex items-center gap-1.5 mt-3 ml-[22px]">
            <span className="text-[12px] text-slate-300">&rarr;</span>
            <span className="text-[12px] text-slate-400">
              Write unit tests for auth endpoints
            </span>
          </div>

        </div>
      </div>
    </div>
  );
}
