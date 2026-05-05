import { useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './stores/auth';
import { useSettingsStore } from './stores/settings';
import { sseClient } from './lib/sse';
import { refreshIfNeeded } from './lib/api';
import { AuthGuard } from './components/AuthGuard';
import { ToastContainer } from './components/Toast';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { Dashboard } from './pages/Dashboard';
import { Reports } from './pages/Reports';
import { Settings } from './pages/Settings';

function applyTheme(theme: string) {
  if (theme === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
}

export function App() {
  const { isAuthenticated, isLoading, checkAuth } = useAuthStore();
  const theme = useSettingsStore((s) => s.settings.theme as string) || 'dark';

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  // Connect/disconnect SSE based on auth state
  useEffect(() => {
    if (isAuthenticated) {
      sseClient.connect(
        () => localStorage.getItem('focus_access_token'),
        refreshIfNeeded,
      );
    } else {
      sseClient.disconnect();
    }
    return () => sseClient.disconnect();
  }, [isAuthenticated]);

  // Apply theme from settings (or localStorage fallback before settings load)
  useEffect(() => {
    const cached = localStorage.getItem('focus_theme');
    applyTheme(cached || 'dark');
  }, []);

  useEffect(() => {
    applyTheme(theme);
    localStorage.setItem('focus_theme', theme);
  }, [theme]);

  if (isLoading) {
    return (
      <div className="h-screen flex items-center justify-center">
        <div className="text-text-muted text-sm">Loading...</div>
      </div>
    );
  }

  return (
    <>
      <Routes>
        <Route path="/login" element={isAuthenticated ? <Navigate to="/" replace /> : <Login />} />
        <Route path="/register" element={isAuthenticated ? <Navigate to="/" replace /> : <Register />} />
        <Route path="/settings" element={<AuthGuard><Settings /></AuthGuard>} />
        <Route path="/reports" element={<AuthGuard><Reports /></AuthGuard>} />
        <Route path="/" element={<AuthGuard><Dashboard /></AuthGuard>} />
      </Routes>
      <ToastContainer />
    </>
  );
}
