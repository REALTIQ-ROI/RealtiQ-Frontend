import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError, retryAfterDelayMs } from '../lib/axios';

export function useTitleUploadCooldown() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const record = useCallback((error: unknown) => {
    if (!(error instanceof ApiRequestError) || error.status !== 429) return;
    const delay = retryAfterDelayMs(error.retryAfter);
    if (delay && delay > 0) { const time = Date.now(); setNow(time); setUntil(time + delay); }
  }, []);
  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = window.setInterval(() => { const time = Date.now(); setNow(time); if (time >= until) window.clearInterval(timer); }, 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  return { seconds: Math.max(0, Math.ceil((until - now) / 1000)), record };
}
