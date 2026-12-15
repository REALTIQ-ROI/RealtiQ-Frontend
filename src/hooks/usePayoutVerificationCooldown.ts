import { useEffect, useState } from 'react';
import { retryAfterDelayMs } from '../lib/axios';

export const usePayoutVerificationCooldown = () => {
  const [retryUntil, setRetryUntil] = useState(0);
  useEffect(() => {
    if (!retryUntil) return;
    const timer = window.setTimeout(() => setRetryUntil(0), Math.max(0, retryUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [retryUntil]);
  return {
    coolingDown: retryUntil > Date.now(),
    applyRetryAfter: (retryAfter?: string) => {
      const delay = retryAfterDelayMs(retryAfter);
      if (delay && delay > 0) setRetryUntil(Date.now() + delay);
    },
  };
};
