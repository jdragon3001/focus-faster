import { useEffect, useRef } from 'react';
import { getAudioLevel } from '../lib/audio';

interface SineWaveProps {
  isActive: boolean;
}

export function SineWave({ isActive }: SineWaveProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const phaseRef = useRef(0);
  const levelRef = useRef(0);
  const rafRef = useRef(0);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const WIDTH = 30;
    const HEIGHT = 300;

    const animate = () => {
      if (!svg) return;

      const targetLevel = isActive ? getAudioLevel() : 0;
      const smoothingFactor = targetLevel > levelRef.current ? 0.18 : 0.08;
      levelRef.current += (targetLevel - levelRef.current) * smoothingFactor;

      phaseRef.current += isActive ? 0.035 : 0.012;

      const level = levelRef.current;
      const phase = phaseRef.current;

      const paths = svg.querySelectorAll('path');

      for (let w = 0; w < 3; w++) {
        const path = paths[w];
        if (!path) continue;

        const freq = 0.014 + w * 0.007;
        const phaseOffset = w * 2.1;
        const baseAmplitude = 3 + w * 2;
        const amplitude = baseAmplitude + level * 22 * (1 + w * 0.25);

        // Start from the left edge (0) and wave outward to the right
        let d = `M 0 0`;

        for (let y = 0; y <= HEIGHT; y += 2) {
          const primary = Math.sin(y * freq + phase + phaseOffset) * 0.55;
          const secondary = Math.sin(y * freq * 1.6 + phase * 0.8 + phaseOffset + 1.2) * 0.3;
          const tertiary = Math.sin(y * freq * 0.5 + phase * 1.3 - phaseOffset * 0.4) * 0.15;

          const x = amplitude * (primary + secondary + tertiary);
          const clampedX = Math.max(0, Math.min(WIDTH, x));
          d += ` L ${clampedX.toFixed(1)} ${y}`;
        }

        d += ` L 0 ${HEIGHT} Z`;
        path.setAttribute('d', d);
      }

      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isActive]);

  return (
    <svg
      ref={svgRef}
      width={30}
      height="100%"
      style={{
        position: 'absolute',
        right: 0,
        top: 0,
        height: '100%',
        pointerEvents: 'none',
        overflow: 'visible',
      }}
      viewBox="0 0 30 300"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id="sineWaveGrad0" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="rgba(255, 255, 255, 0.06)" />
          <stop offset="100%" stopColor="rgba(255, 255, 255, 0.02)" />
        </linearGradient>
        <linearGradient id="sineWaveGrad1" x1="0" y1="0" x2="1" y2="0.5">
          <stop offset="0%" stopColor="rgba(255, 255, 255, 0.08)" />
          <stop offset="100%" stopColor="rgba(255, 255, 255, 0.025)" />
        </linearGradient>
        <linearGradient id="sineWaveGrad2" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="rgba(255, 255, 255, 0.04)" />
          <stop offset="100%" stopColor="rgba(255, 255, 255, 0.012)" />
        </linearGradient>
      </defs>
      <path fill="url(#sineWaveGrad0)" />
      <path fill="url(#sineWaveGrad1)" />
      <path fill="url(#sineWaveGrad2)" />
    </svg>
  );
}
