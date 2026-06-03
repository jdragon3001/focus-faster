import { useEffect, useState, type RefObject } from 'react';

export function useScrollProgress(ref: RefObject<HTMLElement | null>): number {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    function handleScroll() {
      const el = ref.current;
      if (!el) return;

      const rect = el.getBoundingClientRect();
      const elementTop = window.scrollY + rect.top;
      const elementHeight = rect.height;
      const viewportHeight = window.innerHeight;
      const scrollRange = elementHeight - viewportHeight;

      if (scrollRange <= 0) {
        setProgress(0);
        return;
      }

      const raw = (window.scrollY - elementTop) / scrollRange;
      const clamped = Math.min(1, Math.max(0, raw));
      setProgress(clamped);
    }

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, [ref]);

  return progress;
}
