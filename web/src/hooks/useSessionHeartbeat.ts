import { useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';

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
      const now = new Date().toISOString();
      const { error } = await supabase
        .from('sessions')
        .update({ last_heartbeat_at: now })
        .eq('id', sessionId)
        .is('ended_at', null);

      if (cancelled) return;
      if (error) {
        onEndedRef.current?.();
      }
    };

    const start = () => {
      if (intervalId != null) return;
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

    handleVisibility();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);
    window.addEventListener('blur', handleVisibility);

    const handleBeforeUnload = () => {
      const now = new Date().toISOString();
      navigator.sendBeacon?.(
        `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/sessions?id=eq.${sessionId}`,
        JSON.stringify({ ended_at: now })
      );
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
