import { useEffect, lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './stores/auth';
import { useSettingsStore } from './stores/settings';
import { AuthGuard } from './components/AuthGuard';
import { AppShell } from './components/AppShell';
import { ToastContainer } from './components/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Login } from './pages/Login';
import { Register } from './pages/Register';

function RouteFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center" role="status" aria-label="Loading">
      <div className="w-5 h-5 rounded-full border-2 border-slate-400/40 border-t-slate-400 animate-spin" />
    </div>
  );
}

const Landing = lazy(() => import('./pages/Landing').then(m => ({ default: m.Landing })));
const Dashboard = lazy(() => import('./pages/Dashboard').then(m => ({ default: m.Dashboard })));
const Reports = lazy(() => import('./pages/Reports').then(m => ({ default: m.Reports })));
const Settings = lazy(() => import('./pages/Settings').then(m => ({ default: m.Settings })));
const Privacy = lazy(() => import('./pages/Privacy').then(m => ({ default: m.Privacy })));
const Terms = lazy(() => import('./pages/Terms').then(m => ({ default: m.Terms })));

function applyTheme(theme: string) {
  if (theme === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
}

export function App() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isLoading = useAuthStore((s) => s.isLoading);
  const initialize = useAuthStore((s) => s.initialize);
  const theme = useSettingsStore((s) => s.settings.theme as string) || 'dark';

  useEffect(() => {
    const unsubscribe = initialize();
    return unsubscribe;
  }, [initialize]);

  useEffect(() => {
    const cached = localStorage.getItem('focus_theme');
    applyTheme(cached || 'dark');
  }, []);

  useEffect(() => {
    applyTheme(theme);
    localStorage.setItem('focus_theme', theme);
  }, [theme]);

  // Until the persisted session resolves, isAuthenticated is still false, so
  // rendering the auth pages here would flash the login form at a signed-in
  // user before yanking them to /app.
  const authRoute = (element: React.ReactNode) => {
    if (isLoading) return <RouteFallback />;
    return isAuthenticated ? <Navigate to="/app" replace /> : element;
  };

  return (
    <ErrorBoundary>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/login" element={authRoute(<Login />)} />
          <Route path="/register" element={authRoute(<Register />)} />
          <Route path="/app" element={<AuthGuard><AppShell><Dashboard /></AppShell></AuthGuard>} />
          <Route path="/app/settings" element={<AuthGuard><AppShell><Settings /></AppShell></AuthGuard>} />
          <Route path="/app/reports" element={<AuthGuard><AppShell><Reports /></AppShell></AuthGuard>} />
        </Routes>
      </Suspense>
      <ToastContainer />
    </ErrorBoundary>
  );
}
