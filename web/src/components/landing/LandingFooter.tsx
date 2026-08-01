import { Link } from 'react-router-dom';

export function LandingFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="flex items-center justify-between border-t border-slate-200 px-6 py-6 md:px-[5vw]">
      <span className="flex items-center text-sm font-semibold text-slate-400">
        <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Focus Faster
      </span>

      <div className="flex items-center gap-5 text-[13px] text-slate-400">
        <Link to="/privacy" className="hover:text-slate-600 transition-colors">
          Privacy
        </Link>
        <Link to="/terms" className="hover:text-slate-600 transition-colors">
          Terms
        </Link>
        <span className="text-slate-300">&copy; {year}</span>
      </div>
    </footer>
  );
}
