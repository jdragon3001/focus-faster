import { useEffect, useRef } from 'react';
import { getAudioLevel } from '../lib/audio';

interface SineWaveProps {
  isActive: boolean;
  height?: number;
}

export function SineWave({ isActive, height = 200 }: SineWaveProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const phaseRef = useRef(0);
  const levelRef = useRef(0);
  const rafRef = useRef(0);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const WIDTH = 50;

    const animate = () => {
      if (!svg) return;

      const targetLevel = isActive ? getAudioLevel() : 0;
      // Smooth the audio level with easing for organic feel
      const smoothingFactor = targetLevel > levelRef.current ? 0.18 : 0.08;
      levelRef.current += (targetLevel - levelRef.current) * smoothingFactor;

      // Advance phase — slightly faster when active for liveliness
      phaseRef.current += isActive ? 0.035 : 0.012;

      const level = levelRef.current;
      const phase = phaseRef.current;

      const paths = svg.querySelectorAll('path');

      for (let w = 0; w < 3; w++) {
        const path = paths[w];
        if (!path) continue;

        // Each layer has a distinct frequency and phase offset
        const freq = 0.014 + w * 0.007;
        const phaseOffset = w * 2.1;
        // Base amplitude gives a gentle idle ripple; audio level scales it up
        const baseAmplitude = 5 + w * 3.5;
        const amplitude = baseAmplitude + level * 32 * (1 + w * 0.25);

        let d = `M ${WIDTH} 0`;

        // Draw the wavy left edge flowing vertically
        for (let y = 0; y <= height; y += 2) {
          // Composite of two sine harmonics for organic, non-repetitive shape
          const primary = Math.sin(y * freq + phase + phaseOffset) * 0.55;
          const secondary = Math.sin(y * freq * 1.6 + phase * 0.8 + phaseOffset + 1.2) * 0.3;
          const tertiary = Math.sin(y * freq * 0.5 + phase * 1.3 - phaseOffset * 0.4) * 0.15;

          const x = WIDTH - amplitude * (primary + secondary + tertiary);
          const clampedX = Math.max(0, Math.min(WIDTH, x));
          d += ` L ${clampedX.toFixed(1)} ${y}`;
        }

        // Close the path along the right edge
        d += ` L ${WIDTH} ${height} Z`;

        path.setAttribute('d', d);
      }

      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isActive, height]);

  return (
    <svg
      ref={svgRef}
      width={50}
      height={height}
      style={{
        position: 'absolute',
        right: 0,
        top: 0,
        height: '100%',
        pointerEvents: 'none',
      }}
      viewBox={`0 0 50 ${height}`}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id="sineWaveGrad0" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="rgba(255, 255, 255, 0.04)" />
          <stop offset="100%" stopColor="rgba(255, 255, 255, 0.01)" />
        </linearGradient>
        <linearGradient id="sineWaveGrad1" x1="0" y1="0" x2="1" y2="0.5">
          <stop offset="0%" stopColor="rgba(255, 255, 255, 0.05)" />
          <stop offset="100%" stopColor="rgba(255, 255, 255, 0.015)" />
        </linearGradient>
        <linearGradient id="sineWaveGrad2" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="rgba(255, 255, 255, 0.025)" />
          <stop offset="100%" stopColor="rgba(255, 255, 255, 0.008)" />
        </linearGradient>
      </defs>
      {/* Deepest / widest wave layer */}
      <path fill="url(#sineWaveGrad0)" />
      {/* Middle wave layer */}
      <path fill="url(#sineWaveGrad1)" />
      {/* Front / narrowest wave layer */}
      <path fill="url(#sineWaveGrad2)" />
    </svg>
  );
}
