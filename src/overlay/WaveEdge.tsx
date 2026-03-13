import { useEffect, useRef } from 'react';
import { getAudioLevel } from '../lib/audio';

interface WaveEdgeProps {
  active: boolean;
}

/**
 * Fluid wave canvas rendered inside the card at the right edge.
 * Hugs the card's right border, contained by its rounded corners.
 * Draws layered wave strokes that respond to audio level.
 */
export function WaveEdge({ active }: WaveEdgeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef(0);
  const timeRef = useRef(0);
  const levelRef = useRef(0);
  const activeRef = useRef(true);

  useEffect(() => {
    activeRef.current = true;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const WIDTH = 50;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const h = parent.offsetHeight;
      canvas.width = WIDTH * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${WIDTH}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    if (canvas.parentElement) observer.observe(canvas.parentElement);

    const animate = () => {
      if (!activeRef.current) return;

      const w = WIDTH;
      const h = canvas.height / dpr;
      if (h === 0) {
        rafRef.current = requestAnimationFrame(animate);
        return;
      }

      // Audio level: amplify raw RMS (speech is typically 0.02–0.15)
      const raw = active ? getAudioLevel() : 0;
      const target = Math.min(raw * 5, 1);
      const speed = target > levelRef.current ? 0.3 : 0.06;
      levelRef.current += (target - levelRef.current) * speed;

      timeRef.current += active ? 0.03 : 0.004;
      const t = timeRef.current;
      const level = levelRef.current;

      ctx.clearRect(0, 0, w, h);

      // Fade out when not active
      if (!active && level < 0.002) {
        rafRef.current = requestAnimationFrame(animate);
        return;
      }

      // Wave displacement at a given y position
      const waveAt = (y: number, freq: number, spd: number, offset: number): number => {
        return (
          Math.sin(y * 0.045 * freq + t * spd * 2.8 + offset) * 0.45 +
          Math.sin(y * 0.028 * freq + t * spd * 2.0 + offset + 1.2) * 0.35 +
          Math.sin(y * 0.065 * freq + t * spd * 3.5 + offset + 2.8) * 0.2
        );
      };

      // Base amplitude (always visible when recording) + audio boost
      const baseAmp = 6;
      const audioAmp = level * 18;
      const totalAmp = baseAmp + audioAmp;

      // Soft glow fill from right edge to wave line
      ctx.beginPath();
      ctx.moveTo(w, 0);
      for (let y = 0; y <= h; y += 1) {
        const wave = waveAt(y, 1.0, 1.0, 0);
        const x = w - 8 - wave * totalAmp * 0.9;
        ctx.lineTo(Math.max(0, Math.min(w, x)), y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();

      const glow = ctx.createLinearGradient(w, 0, w - 30, 0);
      glow.addColorStop(0, 'rgba(255, 255, 255, 0.015)');
      glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glow;
      ctx.fill();

      // Wave stroke layers — drawn from right edge, curving inward
      const layers = [
        { alpha: 0.04, lw: 2.5, ampMul: 1.3, spd: 0.75, freq: 0.85, offset: 3.5 },
        { alpha: 0.08, lw: 1.5, ampMul: 1.0, spd: 1.0, freq: 1.0, offset: 0 },
        { alpha: 0.12, lw: 1.0, ampMul: 0.7, spd: 1.3, freq: 1.15, offset: 1.8 },
      ];

      for (const layer of layers) {
        const amp = totalAmp * layer.ampMul;

        ctx.beginPath();
        for (let y = 0; y <= h; y += 1) {
          const wave = waveAt(y, layer.freq, layer.spd, layer.offset);
          // Waves originate from the right edge and curve inward
          const x = w - 8 - wave * amp;
          const clamped = Math.max(0, Math.min(w, x));

          if (y === 0) ctx.moveTo(clamped, y);
          else ctx.lineTo(clamped, y);
        }
        ctx.strokeStyle = `rgba(255, 255, 255, ${layer.alpha})`;
        ctx.lineWidth = layer.lw;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }

      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);

    return () => {
      activeRef.current = false;
      cancelAnimationFrame(rafRef.current);
      observer.disconnect();
    };
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: 'absolute',
        right: 0,
        top: 0,
        bottom: 0,
        pointerEvents: 'none',
      }}
    />
  );
}
