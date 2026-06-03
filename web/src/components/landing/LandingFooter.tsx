export function LandingFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="flex items-center justify-between border-t border-slate-200 px-6 py-6 md:px-[5vw]">
      <span className="flex items-center text-sm font-semibold text-slate-400">
        <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Focus Faster
      </span>

      <span className="text-[13px] text-slate-300">
        &copy; {year}
      </span>
    </footer>
  );
}
