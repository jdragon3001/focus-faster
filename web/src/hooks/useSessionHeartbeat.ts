import { useEffect, useRef } from 'react';
import { api } from '../lib/api';

/**
 * Presence-based session heartbeat.
 *
 * While the tab is visible AND focused, pings POST /sessions/:id/heartbeat
 * every HEARTBEAT_INTERVAL_MS. When the tab is hidden or blurred, the pings
 * stop — the server sweeper will auto-close the session after its idle
 * cutoff. This keeps session duration honest: it only accumulates while the
 * user is actually looking at the app.
 *
 * On unmount or page unload, we attempt a best-effort end-session call.
 */

const HEARTBEAT_INTERVAL_MS = 15_000;

function isPresent(): boolean {
  if (typeof document === 'undefined') return false;
  return document.visibilityState === 'visible' && document.hasFocus();
}

export function useSessionHeartbeat(
  sessionId: string | null,
  options: { onEnded?: () => void } = {},
): void {
  const { onEnded } = options;
  const onEndedRef = useRef(onEnded);
  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  useEffect(() => {
    if (!sessionId) return;

    let cancelled = false;
    let intervalId: number | null = null;

    const sendBeat = async () => {
      if (!isPresent()) return;
      const res = await api.post<{ last_heartbeat_at: string }>(`/sessions/${sessionId}/heartbeat`);
      if (cancelled) return;
      // Server returns 410 if the session is already ended (likely swept).
      // api.request always returns a normalized object, so we infer from success.
      if (!res.success && res.error === 'session_ended') {
        onEndedRef.current?.();
      }
    };

    const start = () => {
      if (intervalId != null) return;
      // Fire one immediately so the server knows we're here, then interval.
      void sendBeat();
      intervalId = window.setInterval(() => { void sendBeat(); }, HEARTBEAT_INTERVAL_MS);
    };

    const stop = () => {
      if (intervalId != null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const handleVisibility = () => {
      if (isPresent()) start();
      else stop();
    };

    // Initial state
    handleVisibility();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);
    window.addEventListener('blur', handleVisibility);

    // On tab close, try to end the session cleanly. Uses the centralized
    // api.keepalivePost so base-URL config stays in one place (sendBeacon
    // can't set Authorization headers, hence keepalive fetch instead).
    const handleBeforeUnload = () => {
      api.keepalivePost(`/sessions/${sessionId}/end`);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);

    return () => {
      cancelled = true;
      stop();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
      window.removeEventListener('blur', handleVisibility);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
    };
  }, [sessionId]);
}
