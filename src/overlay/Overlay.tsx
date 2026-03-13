import { useEffect, useRef, useCallback } from 'react';
import { useStore } from '../lib/store';
import { ipc } from '../lib/ipc';
import { getAudioLevel } from '../lib/audio';
import { TaskOverlay } from './TaskOverlay';
import { NewTaskMode } from './NewTaskMode';

const R = 14;

/**
 * Draw the card shape onto the canvas.
 * When silent: perfect rounded rect.
 * When speaking: all four edges pulsate outward from center, fading near corners.
 * The displacement is driven by audio level — no voice = no movement.
 */
function drawCardShape(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  level: number,
  time: number,
  dpr: number,
  // Ring buffer of recent audio peaks for organic movement
  peakHistory: Float32Array,
  peakIndex: number,
) {
  ctx.clearRect(0, 0, w * dpr, h * dpr);

  // No audio → perfect rounded rect, skip all wave math
  if (level < 0.002) {
    ctx.save();
    ctx.scale(dpr, dpr);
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

  ctx.save();
  ctx.scale(dpr, dpr);

  const cx = w / 2;
  const cy = h / 2;

  // Use multiple peak history samples for organic, non-periodic displacement
  const peakAt = (offset: number) => {
    const idx = ((peakIndex - offset) % peakHistory.length + peakHistory.length) % peakHistory.length;
    return peakHistory[idx];
  };

  // Displacement function: audio-driven, position-dependent, non-repeating
  const displace = (pos: number, edgeLen: number, seed: number): number => {
    // Normalized position along edge [0, 1]
    const t = pos / edgeLen;
    // Fade to zero at corners (smooth hermite)
    const cornerDist = Math.min(t, 1 - t) * 2; // 0 at ends, 1 at middle
    const fade = cornerDist < 0.3
      ? cornerDist / 0.3 * cornerDist / 0.3 // quadratic ease in
      : 1;

    // Mix of audio-reactive components with different "frequencies"
    // Use peak history for organic, non-periodic feel
    const p0 = peakAt(0);
    const p1 = peakAt(3);
    const p2 = peakAt(7);
    const p3 = peakAt(12);

    const wave =
      Math.sin(t * 3.14 + time * 2.1 + seed) * p0 * 0.4 +
      Math.sin(t * 5.7 + time * 1.3 + seed * 2.3) * p1 * 0.3 +
      Math.sin(t * 8.2 + time * 3.7 + seed * 0.7) * p2 * 0.2 +
      Math.sin(t * 2.1 + time * 0.8 + seed * 3.1) * p3 * 0.1;

    // Scale: base pulse from current level + wave modulation
    const baseDisplace = level * 6;
    const waveDisplace = wave * 12;

    return (baseDisplace + waveDisplace) * fade;
  };

  const step = 2;

  ctx.beginPath();

  // --- Top edge (displacement outward = negative Y) ---
  ctx.moveTo(R, 0);
  for (let x = R; x <= w - R; x += step) {
    const d = displace(x - R, w - 2 * R, 0);
    ctx.lineTo(x, -d);
  }
  ctx.lineTo(w - R, 0);

  // Top-right corner
  ctx.quadraticCurveTo(w, 0, w, R);

  // --- Right edge (displacement outward = positive X) ---
  for (let y = R; y <= h - R; y += step) {
    const d = displace(y - R, h - 2 * R, 100);
    ctx.lineTo(w + d, y);
  }
  ctx.lineTo(w, h - R);

  // Bottom-right corner
  ctx.quadraticCurveTo(w, h, w - R, h);

  // --- Bottom edge (displacement outward = positive Y) ---
  for (let x = w - R; x >= R; x -= step) {
    const d = displace(x - R, w - 2 * R, 200);
    ctx.lineTo(x, h + d);
  }
  ctx.lineTo(R, h);

  // Bottom-left corner
  ctx.quadraticCurveTo(0, h, 0, h - R);

  // --- Left edge (displacement outward = negative X) ---
  for (let y = h - R; y >= R; y -= step) {
    const d = displace(y - R, h - 2 * R, 300);
    ctx.lineTo(-d, y);
  }
  ctx.lineTo(0, R);

  // Top-left corner
  ctx.quadraticCurveTo(0, 0, R, 0);

  ctx.closePath();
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
  const levelRef = useRef(0);
  const timeRef = useRef(0);
  const rafRef = useRef(0);
  const frameCountRef = useRef(0);

  // Ring buffer of recent audio peak values for organic displacement
  const peakHistoryRef = useRef(new Float32Array(20));
  const peakIndexRef = useRef(0);
  const peakTickRef = useRef(0);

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

  // Animation loop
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

      // Canvas needs padding for outward displacement
      const pad = 30;
      const cw = (w + pad * 2) * dpr;
      const ch = (h + pad * 2) * dpr;
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
        canvas.style.width = `${w + pad * 2}px`;
        canvas.style.height = `${h + pad * 2}px`;
        canvas.style.left = `${-pad}px`;
        canvas.style.top = `${-pad}px`;
      }

      // Audio level smoothing
      const raw = isRecording ? getAudioLevel() : 0;
      const target = Math.min(raw * 8, 1);
      const attack = target > levelRef.current ? 0.4 : 0.08;
      levelRef.current += (target - levelRef.current) * attack;

      // Only advance time when there's audio (no voice = frozen = still)
      if (levelRef.current > 0.002) {
        timeRef.current += 0.04 + levelRef.current * 0.15;
      }

      // Record peak into ring buffer every ~3 frames for varied history
      peakTickRef.current++;
      if (peakTickRef.current % 3 === 0) {
        peakIndexRef.current = (peakIndexRef.current + 1) % peakHistoryRef.current.length;
        peakHistoryRef.current[peakIndexRef.current] = levelRef.current;
      }

      // Translate context so card is drawn at (pad, pad)
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.restore();

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, pad * dpr, pad * dpr);

      drawCardShape(
        ctx, w, h,
        levelRef.current,
        timeRef.current,
        dpr,
        peakHistoryRef.current,
        peakIndexRef.current,
      );

      ctx.restore();

      // Debug
      frameCountRef.current++;
      if (frameCountRef.current % 120 === 0) {
        ipc.debugLog('wave-frame', {
          isRecording,
          rawAudio: Number(raw.toFixed(4)),
          level: Number(levelRef.current.toFixed(4)),
          time: Number(timeRef.current.toFixed(2)),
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
      {/* Canvas draws the card background with pulsating edges */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          pointerEvents: 'none',
        }}
      />

      {/* Content on top */}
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
