import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../stores/auth';

const SCROLL_THRESHOLD = 100;

export function LandingNav() {
  const [scrolled, setScrolled] = useState(false);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  useEffect(() => {
    function handleScroll() {
      setScrolled(window.scrollY > SCROLL_THRESHOLD);
    }

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <nav
      aria-label="Main navigation"
      className={`fixed top-0 left-0 right-0 z-50 h-14 flex items-center justify-between px-6 md:px-[5vw] transition-all duration-300 ${
        scrolled
          ? 'bg-white/80 backdrop-blur-xl border-b border-slate-200/50'
          : 'bg-transparent border-b border-transparent'
      }`}
    >
      <Link to="/" className="flex items-center">
        <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 mr-2" />
        <span className="text-lg font-semibold text-slate-900">Focus Faster</span>
      </Link>

      <div>
        {isAuthenticated ? (
          <Link
            to="/app"
            className="text-[13px] text-slate-500 hover:text-slate-700 transition-colors"
          >
            Go to app
          </Link>
        ) : (
          <Link
            to="/login"
            className="text-[13px] text-slate-500 hover:text-slate-700 transition-colors"
          >
            Sign in
          </Link>
        )}
      </div>
    </nav>
  );
}
