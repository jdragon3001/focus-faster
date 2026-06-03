import { useEffect, lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './stores/auth';
import { useSettingsStore } from './stores/settings';
import { AuthGuard } from './components/AuthGuard';
import { AppShell } from './components/AppShell';
import { ToastContainer } from './components/Toast';
import { Login } from './pages/Login';
import { Register } from './pages/Register';

const Landing = lazy(() => import('./pages/Landing').then(m => ({ default: m.Landing })));
const Dashboard = lazy(() => import('./pages/Dashboard').then(m => ({ default: m.Dashboard })));
const Reports = lazy(() => import('./pages/Reports').then(m => ({ default: m.Reports })));
const Settings = lazy(() => import('./pages/Settings').then(m => ({ default: m.Settings })));

function applyTheme(theme: string) {
  if (theme === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
}

export function App() {
  const { isAuthenticated, initialize } = useAuthStore();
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

  return (
    <>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={isAuthenticated ? <Navigate to="/app" replace /> : <Login />} />
          <Route path="/register" element={isAuthenticated ? <Navigate to="/app" replace /> : <Register />} />
          <Route path="/app" element={<AuthGuard><AppShell><Dashboard /></AppShell></AuthGuard>} />
          <Route path="/app/settings" element={<AuthGuard><AppShell><Settings /></AppShell></AuthGuard>} />
          <Route path="/app/reports" element={<AuthGuard><AppShell><Reports /></AppShell></AuthGuard>} />
        </Routes>
      </Suspense>
      <ToastContainer />
    </>
  );
}
