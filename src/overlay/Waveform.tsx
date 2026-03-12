import { useEffect, useRef } from 'react';
import { getAudioLevel } from '../lib/audio';

interface WaveformProps {
  isActive: boolean;
}

const BAR_COUNT = 28;
const BAR_GAP = 2;
const BAR_WIDTH = 4;
const BAR_MIN_HEIGHT = 3;
const BAR_MAX_HEIGHT = 32;

export function Waveform({ isActive }: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barsRef = useRef<number[]>(new Array(BAR_COUNT).fill(BAR_MIN_HEIGHT));
  const rafRef = useRef<number>(0);

  useEffect(() => {
    if (!isActive) {
      barsRef.current = new Array(BAR_COUNT).fill(BAR_MIN_HEIGHT);
      const canvas = canvasRef.current;
      if (canvas) {
        drawBars(canvas, barsRef.current);
      }
      return;
    }

    const animate = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const level = getAudioLevel();
      const scaledLevel = Math.pow(level, 0.6) * 2.5;

      const bars = barsRef.current;
      for (let i = 0; i < BAR_COUNT; i++) {
        const distance = Math.abs(i - BAR_COUNT / 2) / (BAR_COUNT / 2);
        const variance = 0.3 + Math.random() * 0.7;
        const target =
          BAR_MIN_HEIGHT +
          (BAR_MAX_HEIGHT - BAR_MIN_HEIGHT) *
            scaledLevel *
            (1 - distance * 0.5) *
            variance;

        bars[i] = bars[i] + (target - bars[i]) * 0.3;
        bars[i] = Math.max(BAR_MIN_HEIGHT, Math.min(BAR_MAX_HEIGHT, bars[i]));
      }

      drawBars(canvas, bars);
      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);

    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [isActive]);

  const totalWidth = BAR_COUNT * (BAR_WIDTH + BAR_GAP) - BAR_GAP;

  return (
    <canvas
      ref={canvasRef}
      width={totalWidth}
      height={BAR_MAX_HEIGHT}
      className="w-full"
      style={{ height: `${BAR_MAX_HEIGHT}px`, imageRendering: 'pixelated' }}
    />
  );
}

function drawBars(canvas: HTMLCanvasElement, bars: number[]) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = window.devicePixelRatio || 1;
  const displayWidth = canvas.clientWidth;
  const displayHeight = BAR_MAX_HEIGHT;

  canvas.width = displayWidth * dpr;
  canvas.height = displayHeight * dpr;
  ctx.scale(dpr, dpr);

  ctx.clearRect(0, 0, displayWidth, displayHeight);

  const totalBarsWidth = BAR_COUNT * (BAR_WIDTH + BAR_GAP) - BAR_GAP;
  const offsetX = (displayWidth - totalBarsWidth) / 2;

  for (let i = 0; i < bars.length; i++) {
    const x = offsetX + i * (BAR_WIDTH + BAR_GAP);
    const height = bars[i];
    const y = (displayHeight - height) / 2;

    ctx.beginPath();
    ctx.roundRect(x, y, BAR_WIDTH, height, 2);
    ctx.fillStyle = '#7dd3fc';
    ctx.fill();
  }
}
