import { useEffect, useRef, useCallback } from 'react';
import { useStore } from '../lib/store';
import { ipc } from '../lib/ipc';
import { getAudioLevel } from '../lib/audio';
import { TaskOverlay } from './TaskOverlay';
import { NewTaskMode } from './NewTaskMode';

const R = 14;
const PAD = 20; // room around the card for outward ripples

function perimeterPoints(w: number, h: number, step: number) {
  const pts: { x: number; y: number; nx: number; ny: number; d: number }[] = [];
  let d = 0;

  const add = (x: number, y: number, nx: number, ny: number) => {
    if (pts.length > 0) {
      const p = pts[pts.length - 1];
      d += Math.hypot(x - p.x, y - p.y);
    }
    pts.push({ x, y, nx, ny, d });
  };

  const arcSteps = Math.max(6, Math.ceil((Math.PI / 2 * R) / step));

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

  // No energy → clean rounded rect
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
    ctx.fillStyle = document.documentElement.classList.contains('dark')
      ? 'rgba(10, 10, 12, 0.82)'
      : 'rgba(255, 255, 255, 0.90)';
    ctx.fill();
    ctx.restore();
    return;
  }

  const { pts, total } = perimeterPoints(w, h, 4);

  const displaced: { x: number; y: number }[] = [];
  for (const pt of pts) {
    const t = pt.d / total;

    // Traveling waves — visible bumps that move around the perimeter
    const wave =
      Math.sin(t * Math.PI * 8  - time * 1.2)         * 0.40 +
      Math.sin(t * Math.PI * 12 + time * 0.8 + 1.9)   * 0.30 +
      Math.sin(t * Math.PI * 6  - time * 0.5 + 3.7)   * 0.20 +
      Math.sin(t * Math.PI * 16 + time * 1.5 + 5.2)   * 0.10;

    // Bidirectional: both inward and outward, scaled to energy
    const disp = wave * energy * 12;

    displaced.push({
      x: pt.x + pt.nx * disp,
      y: pt.y + pt.ny * disp,
    });
  }

  // Smooth closed curve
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

  ctx.fillStyle = document.documentElement.classList.contains('dark')
    ? 'rgba(10, 10, 12, 0.82)'
    : 'rgba(255, 255, 255, 0.90)';
  ctx.fill();
  ctx.restore();
}

export function Overlay() {
  const overlayMode = useStore((s) => s.overlayMode);
  const isRecording = useStore((s) => s.isRecording);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const energyRef = useRef(0);
  const timeRef = useRef(0);
  const rafRef = useRef(0);
  const frameCountRef = useRef(0);

  // Resize window to fit content + ripple padding
  const syncSize = useCallback(() => {
    if (contentRef.current) {
      const h = contentRef.current.offsetHeight;
      if (h > 0) ipc.resizeOverlay(h + PAD * 2);
    }
  }, []);

  useEffect(() => {
    if (overlayMode === 'hidden' || !contentRef.current) return;
    syncSize();
    const obs = new ResizeObserver(() => syncSize());
    obs.observe(contentRef.current);
    return () => obs.disconnect();
  }, [overlayMode, syncSize]);

  useEffect(() => {
    if (overlayMode === 'hidden') return;

    const canvas = canvasRef.current;
    const content = contentRef.current;
    if (!canvas || !content) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;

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

      // Audio → energy
      const raw = isRecording ? getAudioLevel() : 0;
      const audioTarget = Math.min(raw * 10, 1);

      if (audioTarget > energyRef.current) {
        energyRef.current += (audioTarget - energyRef.current) * 0.3;
      } else {
        energyRef.current *= 0.993;
      }

      if (energyRef.current > 0.003) {
        timeRef.current += 0.025;
      }

      // Clear & draw card at (PAD, PAD) in canvas
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.restore();

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, PAD * dpr, PAD * dpr);
      drawCardShape(ctx, w, h, energyRef.current, timeRef.current, dpr);
      ctx.restore();

      frameCountRef.current++;
      if (frameCountRef.current % 120 === 0) {
        ipc.debugLog('wave-frame', {
          isRecording,
          raw: Number(raw.toFixed(4)),
          energy: Number(energyRef.current.toFixed(4)),
          size: `${w}x${h}`,
        });
      }

      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafRef.current);
  }, [isRecording, overlayMode]);

  useEffect(() => {
    if (overlayMode === 'hidden') {
      ipc.saveOverlayPosition({ x: window.screenX, y: window.screenY });
    }
  }, [overlayMode]);

  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isRecording) {
          await ipc.setRecording(false);
          try {
            const { stopRecording } = await import('../lib/audio');
            await stopRecording();
          } catch { /* ignore */ }
        }
        ipc.setOverlayMode('hidden');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isRecording]);

  if (overlayMode === 'hidden') {
    return null;
  }

  return (
    <div
      ref={wrapperRef}
      className="select-none"
      style={{
        position: 'relative',
        WebkitAppRegion: 'drag',
      } as React.CSSProperties}
    >
      {/* Canvas is the full area including ripple padding */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          pointerEvents: 'none',
        }}
      />

      {/* Content is inset by PAD so card + ripples are centered */}
      <div
        ref={contentRef}
        style={{
          position: 'relative',
          margin: `${PAD}px`,
        }}
      >
        <div style={{
          WebkitAppRegion: 'no-drag',
          padding: '28px 28px 20px 28px',
        } as React.CSSProperties}>
          {overlayMode === 'task' && <TaskOverlay />}
          {overlayMode === 'new-task' && <NewTaskMode />}
        </div>
      </div>
    </div>
  );
}
