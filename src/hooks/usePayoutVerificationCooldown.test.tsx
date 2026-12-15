import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePayoutVerificationCooldown } from './usePayoutVerificationCooldown';

describe('usePayoutVerificationCooldown', () => {
  afterEach(() => vi.useRealTimers());

  it('disables verification for the server retry window', () => {
    vi.useFakeTimers();
    const { result } = renderHook(usePayoutVerificationCooldown);
    act(() => result.current.applyRetryAfter('3'));
    expect(result.current.coolingDown).toBe(true);
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current.coolingDown).toBe(false);
  });

  it('does not invent a retry window when the server gives none', () => {
    const { result } = renderHook(usePayoutVerificationCooldown);
    act(() => result.current.applyRetryAfter(undefined));
    expect(result.current.coolingDown).toBe(false);
  });
});
