import { useEffect, useRef, useCallback } from 'react';
import { useStore } from '../lib/store';
import { ipc } from '../lib/ipc';
import { getAudioLevel } from '../lib/audio';
import { TaskOverlay } from './TaskOverlay';
import { NewTaskMode } from './NewTaskMode';

const R = 14;

/**
 * Draw a rounded-rect card shape with a wavy right edge onto a canvas.
 * The wave responds to audio level and phase.
 */
function drawCardShape(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  phase: number,
  amp: number,
  dpr: number,
) {
  ctx.clearRect(0, 0, w * dpr, h * dpr);
  ctx.save();
  ctx.scale(dpr, dpr);

  // Build the card path: rounded left corners, wavy right edge
  ctx.beginPath();

  // Top-left corner
  ctx.moveTo(R, 0);
  // Top edge to right
  ctx.lineTo(w, 0);

  // Right edge: wavy when amp > 0
  if (amp > 0.5) {
    const step = 2;
    const points: { x: number; y: number }[] = [];

    for (let y = 0; y <= h; y += step) {
      const edgeDist = Math.min(y, h - y);
      const t = Math.min(1, edgeDist / 28);
      const fade = t * t * (3 - 2 * t);

      const wave =
        Math.sin(y * 0.05 + phase) * 0.5 +
        Math.sin(y * 0.03 + phase * 0.7 + 1.3) * 0.35 +
        Math.sin(y * 0.07 + phase * 1.3 + 2.6) * 0.15;

      points.push({ x: w + wave * amp * fade, y });
    }

    // Smooth curve through points
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (i === 0) {
        ctx.lineTo(p.x, p.y);
      } else {
        const prev = points[i - 1];
        const mx = (prev.x + p.x) / 2;
        const my = (prev.y + p.y) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
      }
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
  } else {
    // Straight right edge with rounded corners
    ctx.quadraticCurveTo(w, 0, w, R);
    ctx.lineTo(w, h - R);
    ctx.quadraticCurveTo(w, h, w - R, h);
  }

  // Bottom edge to left
  ctx.lineTo(R, h);
  // Bottom-left corner
  ctx.quadraticCurveTo(0, h, 0, h - R);
  // Left edge
  ctx.lineTo(0, R);
  // Top-left corner
  ctx.quadraticCurveTo(0, 0, R, 0);

  ctx.closePath();

  // Fill with the dark semi-transparent card color
  ctx.fillStyle = 'rgba(10, 10, 12, 0.82)';
  ctx.fill();

  ctx.restore();
}

export function Overlay() {
  const overlayMode = useStore((s) => s.overlayMode);
  const isRecording = useStore((s) => s.isRecording);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef(0);
  const levelRef = useRef(0);
  const rafRef = useRef(0);
  const frameCountRef = useRef(0);

  // Auto-resize overlay window
  const syncSize = useCallback(() => {
    if (wrapperRef.current) {
      const h = wrapperRef.current.offsetHeight;
      if (h > 0) ipc.resizeOverlay(h);
    }
  }, []);

  useEffect(() => {
    if (overlayMode === 'hidden' || !wrapperRef.current) return;
    syncSize();
    const obs = new ResizeObserver(() => syncSize());
    obs.observe(wrapperRef.current);
    return () => obs.disconnect();
  }, [overlayMode, syncSize]);

  // Animation loop — draws card shape on canvas every frame
  useEffect(() => {
    if (overlayMode === 'hidden') return;

    const canvas = canvasRef.current;
    const content = contentRef.current;
    if (!canvas || !content) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;

    ipc.debugLog('Canvas animation started', { isRecording, overlayMode, dpr });

    const animate = () => {
      const w = content.offsetWidth;
      const h = content.offsetHeight;

      if (w === 0 || h === 0) {
        rafRef.current = requestAnimationFrame(animate);
        return;
      }

      // Resize canvas to match content
      const cw = w * dpr;
      const ch = h * dpr;
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }

      // Audio smoothing
      const raw = isRecording ? getAudioLevel() : 0;
      const target = Math.min(raw * 6, 1);
      const attack = target > levelRef.current ? 0.35 : 0.12;
      levelRef.current += (target - levelRef.current) * attack;
      phaseRef.current += isRecording ? 0.07 : 0.005;

      const level = levelRef.current;
      const amp = (!isRecording && level < 0.003) ? 0 : 8 + level * 18;

      drawCardShape(ctx, w, h, phaseRef.current, amp, dpr);

      // Debug: log every 120 frames (~2 seconds)
      frameCountRef.current++;
      if (frameCountRef.current % 120 === 0) {
        ipc.debugLog('wave-frame', {
          isRecording,
          rawAudio: Number(raw.toFixed(4)),
          smoothedLevel: Number(level.toFixed(4)),
          amp: Number(amp.toFixed(1)),
          phase: Number(phaseRef.current.toFixed(2)),
          size: `${w}x${h}`,
        });
      }

      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafRef.current);
  }, [isRecording, overlayMode]);

  // Save position on hide
  useEffect(() => {
    if (overlayMode === 'hidden') {
      ipc.saveOverlayPosition({ x: window.screenX, y: window.screenY });
    }
  }, [overlayMode]);

  // Esc to dismiss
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
      {/* Canvas draws the card background shape (with wavy right edge) */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          pointerEvents: 'none',
        }}
      />

      {/* Content sits on top of the canvas background */}
      <div
        ref={contentRef}
        style={{
          position: 'relative',
        }}
      >
        <div style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          {overlayMode === 'task' && <TaskOverlay />}
          {overlayMode === 'new-task' && <NewTaskMode />}
        </div>
      </div>
    </div>
  );
}
