import { useEffect, useRef, useState, useCallback } from 'react';

// ─── Types ───────────────────────────────────────────────────────────

type OverlayState = 'idle' | 'recording' | 'processing' | 'done';

interface OverlayMockupProps {
  state?: OverlayState;
  className?: string;
}

// ─── Constants ───────────────────────────────────────────────────────

const R = 14;
const PAD = 20;

// ─── Perimeter geometry ──────────────────────────────────────────────

interface PerimeterPoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
  d: number;
}

function perimeterPoints(
  w: number,
  h: number,
  step = 4,
): { pts: PerimeterPoint[]; total: number } {
  const pts: PerimeterPoint[] = [];
  let d = 0;

  const add = (x: number, y: number, nx: number, ny: number) => {
    if (pts.length > 0) {
      const p = pts[pts.length - 1];
      d += Math.hypot(x - p.x, y - p.y);
    }
    pts.push({ x, y, nx, ny, d });
  };

  const arcSteps = Math.max(6, Math.ceil(((Math.PI / 2) * R) / step));

  // Top edge
  for (let x = R; x <= w - R; x += step) add(x, 0, 0, -1);
  // Top-right arc
  for (let i = 0; i <= arcSteps; i++) {
    const a = -Math.PI / 2 + (Math.PI / 2) * (i / arcSteps);
    add(w - R + R * Math.cos(a), R + R * Math.sin(a), Math.cos(a), Math.sin(a));
  }
  // Right edge
  for (let y = R + step; y <= h - R; y += step) add(w, y, 1, 0);
  // Bottom-right arc
  for (let i = 0; i <= arcSteps; i++) {
    const a = (Math.PI / 2) * (i / arcSteps);
    add(w - R + R * Math.cos(a), h - R + R * Math.sin(a), Math.cos(a), Math.sin(a));
  }
  // Bottom edge
  for (let x = w - R - step; x >= R; x -= step) add(x, h, 0, 1);
  // Bottom-left arc
  for (let i = 0; i <= arcSteps; i++) {
    const a = Math.PI / 2 + (Math.PI / 2) * (i / arcSteps);
    add(R + R * Math.cos(a), h - R + R * Math.sin(a), Math.cos(a), Math.sin(a));
  }
  // Left edge
  for (let y = h - R - step; y >= R; y -= step) add(0, y, -1, 0);
  // Top-left arc
  for (let i = 0; i <= arcSteps; i++) {
    const a = Math.PI + (Math.PI / 2) * (i / arcSteps);
    add(R + R * Math.cos(a), R + R * Math.sin(a), Math.cos(a), Math.sin(a));
  }

  return { pts, total: d };
}

// ─── Canvas draw ─────────────────────────────────────────────────────

function drawCardShape(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  energy: number,
  time: number,
  dpr: number,
) {
  ctx.save();
  ctx.scale(dpr, dpr);

  // No energy: clean rounded rect
  if (energy < 0.003) {
    ctx.beginPath();
    ctx.moveTo(R, 0);
    ctx.lineTo(w - R, 0);
    ctx.quadraticCurveTo(w, 0, w, R);
    ctx.lineTo(w, h - R);
    ctx.quadraticCurveTo(w, h, w - R, h);
    ctx.lineTo(R, h);
    ctx.quadraticCurveTo(0, h, 0, h - R);
    ctx.lineTo(0, R);
    ctx.quadraticCurveTo(0, 0, R, 0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(10, 10, 12, 0.82)';
    ctx.fill();
    ctx.restore();
    return;
  }

  const { pts, total } = perimeterPoints(w, h, 4);

  const displaced: { x: number; y: number }[] = [];
  for (const pt of pts) {
    const t = pt.d / total;

    const wave =
      Math.sin(t * Math.PI * 8 - time * 1.2) * 0.4 +
      Math.sin(t * Math.PI * 12 + time * 0.8 + 1.9) * 0.3 +
      Math.sin(t * Math.PI * 6 - time * 0.5 + 3.7) * 0.2 +
      Math.sin(t * Math.PI * 16 + time * 1.5 + 5.2) * 0.1;

    const disp = wave * energy * 12;

    displaced.push({
      x: pt.x + pt.nx * disp,
      y: pt.y + pt.ny * disp,
    });
  }

  // Smooth closed curve through displaced points
  ctx.beginPath();
  const n = displaced.length;
  const last = displaced[n - 1];
  const first = displaced[0];
  const startX = (last.x + first.x) / 2;
  const startY = (last.y + first.y) / 2;
  ctx.moveTo(startX, startY);

  for (let i = 0; i < n; i++) {
    const curr = displaced[i];
    const next = displaced[(i + 1) % n];
    const mx = (curr.x + next.x) / 2;
    const my = (curr.y + next.y) / 2;
    ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
  }
  ctx.quadraticCurveTo(first.x, first.y, startX, startY);
  ctx.closePath();

  ctx.fillStyle = 'rgba(10, 10, 12, 0.82)';
  ctx.fill();
  ctx.restore();
}

// ─── Reduced-motion hook ─────────────────────────────────────────────

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  return reduced;
}

// ─── Energy targets per state ────────────────────────────────────────

function energyTargetForState(state: OverlayState, timeCounter: number): number {
  switch (state) {
    case 'idle':
      return (
        0.3 +
        0.2 * Math.sin(timeCounter * 0.6) +
        0.1 * Math.sin(timeCounter * 1.02)
      );
    case 'recording':
      return (
        0.6 +
        0.25 * Math.sin(timeCounter * 0.8) +
        0.15 * Math.sin(timeCounter * 1.3)
      );
    case 'processing':
      return (
        0.15 +
        0.1 * Math.sin(timeCounter * 0.4) +
        0.05 * Math.sin(timeCounter * 0.9)
      );
    case 'done':
      return (
        0.2 +
        0.15 * Math.sin(timeCounter * 0.5) +
        0.08 * Math.sin(timeCounter * 0.85)
      );
    default:
      return 0.3;
  }
}

// ─── Content for each state ──────────────────────────────────────────

function IdleContent() {
  return (
    <>
      {/* Task header */}
      <div className="pb-2">
        <div className="flex items-center gap-2">
          <span
            className="w-1.5 h-1.5 rounded-full flex-shrink-0"
            style={{ background: '#6ee7b7' }}
          />
          <span className="text-[13px] font-medium text-[#f0f0f0]">
            Design the pricing page
          </span>
        </div>
      </div>

      {/* Sub-steps */}
      <div className="pb-1.5">
        <div className="mb-1.5 border-t border-white/[0.04]" />
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2 py-0.5">
            <span
              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
              style={{ border: '1px solid #888' }}
            />
            <span className="text-[11px] text-[#aaa]">
              Draft layout wireframes
            </span>
          </div>
          <div className="flex items-center gap-2 py-0.5">
            <span
              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
              style={{ border: '1px solid #999' }}
            />
            <span className="text-[11px] text-[#666]">
              Write copy for each tier
            </span>
          </div>
          <div className="flex items-center gap-2 py-0.5">
            <span
              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
              style={{ border: '1px solid #999' }}
            />
            <span className="text-[11px] text-[#666]">Review with team</span>
          </div>
        </div>
      </div>

      {/* Last log */}
      <div className="pb-1.5">
        <div className="mb-1.5 border-t border-white/[0.04]" />
        <p className="text-[11px] italic text-[#666]">
          Finished competitor analysis and gathered pricing benchmarks
        </p>
      </div>

      {/* Record button */}
      <div className="pt-1">
        <div className="flex justify-center">
          <span className="px-4 py-1.5 rounded-lg text-[12px] text-[#666] bg-white/[0.04]">
            Click to record
          </span>
        </div>
      </div>
    </>
  );
}

function RecordingContent() {
  return (
    <>
      {/* Task header */}
      <div className="pb-2">
        <div className="flex items-center gap-2">
          <span
            className="w-1.5 h-1.5 rounded-full flex-shrink-0"
            style={{ background: '#6ee7b7' }}
          />
          <span className="text-[13px] font-medium text-[#f0f0f0]">
            Design the pricing page
          </span>
        </div>
      </div>

      {/* Sub-steps (visible during recording) */}
      <div className="pb-2">
        <div className="mb-1.5 border-t border-white/[0.04]" />
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2 py-0.5">
            <span
              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
              style={{ border: '1px solid #888' }}
            />
            <span className="text-[11px] text-[#aaa]">
              Draft layout wireframes
            </span>
          </div>
          <div className="flex items-center gap-2 py-0.5">
            <span
              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
              style={{ border: '1px solid #999' }}
            />
            <span className="text-[11px] text-[#666]">
              Write copy for each tier
            </span>
          </div>
          <div className="flex items-center gap-2 py-0.5">
            <span
              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
              style={{ border: '1px solid #999' }}
            />
            <span className="text-[11px] text-[#666]">Review with team</span>
          </div>
        </div>
      </div>

      {/* Listening indicator */}
      <div className="flex items-center justify-center gap-2 py-2">
        <span className="w-2 h-2 rounded-full animate-pulse bg-red-400" />
        <span className="text-[11px] text-[#999]">Listening...</span>
      </div>

      {/* Cancel / Done buttons */}
      <div className="flex justify-center gap-2 mt-1">
        <span className="px-4 py-1.5 rounded-lg text-[12px] text-[#666]">
          Cancel
        </span>
        <span
          className="px-4 py-1.5 rounded-lg text-[12px] font-medium text-red-400"
          style={{ background: 'rgba(248, 113, 113, 0.08)' }}
        >
          Done
        </span>
      </div>
    </>
  );
}

function ProcessingContent() {
  return (
    <>
      {/* Task header */}
      <div className="pb-2">
        <div className="flex items-center gap-2">
          <span
            className="w-1.5 h-1.5 rounded-full flex-shrink-0"
            style={{ background: '#6ee7b7' }}
          />
          <span className="text-[13px] font-medium text-[#f0f0f0]">
            Design the pricing page
          </span>
        </div>
      </div>

      {/* Spinner */}
      <div className="flex flex-col items-center gap-2 py-3">
        <div className="w-4 h-4 rounded-full border-2 border-t-transparent animate-spin border-[#888]" />
        <p className="text-[11px] text-[#888]">Processing...</p>
      </div>
    </>
  );
}

function DoneContent() {
  return (
    <>
      {/* Task header */}
      <div className="pb-2">
        <div className="flex items-center gap-2">
          <span
            className="w-1.5 h-1.5 rounded-full flex-shrink-0"
            style={{ background: '#6ee7b7' }}
          />
          <span className="text-[13px] font-medium text-[#f0f0f0]">
            Design the pricing page
          </span>
        </div>
      </div>

      {/* Transcript */}
      <div className="py-1">
        <p className="text-[12px] leading-relaxed text-[#6ee7b7]">
          Finished the wireframe for the three-tier layout. Going with a
          horizontal card grid, free tier on the left.
        </p>

        {/* Analyzing indicator */}
        <div className="flex items-center gap-1.5 mt-2">
          <div className="w-3 h-3 rounded-full border border-t-transparent animate-spin border-[#666]" />
          <span className="text-[10px] text-[#666]">Analyzing...</span>
        </div>

        {/* Suggested steps */}
        <div className="mt-2 pt-2 border-t border-white/[0.04]">
          <p className="text-[10px] mb-1.5 text-[#666]">
            Suggested next steps
          </p>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="w-1 h-1 rounded-full flex-shrink-0 bg-[#555]" />
              <span className="text-[11px] flex-1 text-[#999]">
                Build high-fidelity mockup in Figma
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-1 h-1 rounded-full flex-shrink-0 bg-[#555]" />
              <span className="text-[11px] flex-1 text-[#999]">
                Write feature comparison matrix
              </span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

// ─── Main component ──────────────────────────────────────────────────

export function OverlayMockup({
  state = 'idle',
  className,
}: OverlayMockupProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef(0);
  const timeRef = useRef(0);
  const energyRef = useRef(0);
  const isVisibleRef = useRef(true);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (reducedMotion) return;

    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const intersectionObs = new IntersectionObserver(
      ([entry]) => {
        isVisibleRef.current = entry.isIntersecting && !document.hidden;
      },
      { threshold: 0.05 },
    );
    intersectionObs.observe(wrapper);

    const onVisChange = () => {
      if (document.hidden) {
        isVisibleRef.current = false;
      } else {
        const rect = wrapper.getBoundingClientRect();
        isVisibleRef.current = rect.bottom > 0 && rect.top < window.innerHeight;
      }
    };
    document.addEventListener('visibilitychange', onVisChange);

    return () => {
      intersectionObs.disconnect();
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [reducedMotion]);

  // Animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const content = contentRef.current;
    if (!canvas || !content) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

    const animate = () => {
      const w = content.offsetWidth;
      const h = content.offsetHeight;

      if (w === 0 || h === 0) {
        rafRef.current = requestAnimationFrame(animate);
        return;
      }

      // Canvas covers content + padding on all sides
      const cw = (w + PAD * 2) * dpr;
      const ch = (h + PAD * 2) * dpr;
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
        canvas.style.width = `${w + PAD * 2}px`;
        canvas.style.height = `${h + PAD * 2}px`;
      }

      if (reducedMotion) {
        // Static: draw once with zero energy
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cw, ch);
        ctx.restore();

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, PAD * dpr, PAD * dpr);
        drawCardShape(ctx, w, h, 0, 0, dpr);
        ctx.restore();
        // No further animation frames
        return;
      }

      // Pause when not visible
      if (!isVisibleRef.current) {
        rafRef.current = requestAnimationFrame(animate);
        return;
      }

      // Synthetic breathing energy
      timeRef.current += 0.025;
      const target = energyTargetForState(state, timeRef.current);

      // Smooth energy transitions
      if (target > energyRef.current) {
        energyRef.current += (target - energyRef.current) * 0.08;
      } else {
        energyRef.current += (target - energyRef.current) * 0.04;
      }

      // Clear and draw
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.restore();

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, PAD * dpr, PAD * dpr);
      drawCardShape(ctx, w, h, energyRef.current, timeRef.current, dpr);
      ctx.restore();

      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafRef.current);
  }, [state, reducedMotion]);

  const contentForState = () => {
    switch (state) {
      case 'recording':
        return <RecordingContent />;
      case 'processing':
        return <ProcessingContent />;
      case 'done':
        return <DoneContent />;
      case 'idle':
      default:
        return <IdleContent />;
    }
  };

  return (
    <div
      ref={wrapperRef}
      className={`relative w-[380px] max-w-[calc(100vw-2rem)] mx-auto ${className ?? ''}`}
      style={{ minWidth: 320 }}
    >
      {/* Canvas: full area including ripple overflow padding */}
      <canvas
        ref={canvasRef}
        className="absolute top-0 left-0 pointer-events-none"
      />

      {/* Content: inset by PAD so card background aligns */}
      <div
        ref={contentRef}
        style={{ margin: `${PAD}px` }}
        className="relative"
      >
        <div style={{ padding: '28px 28px 20px 28px' }}>
          {contentForState()}
        </div>
      </div>
    </div>
  );
}
