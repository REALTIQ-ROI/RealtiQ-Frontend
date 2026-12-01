import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminSettings from './AdminSettings';

const access = vi.hoisted(() => ({ tours: true }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({
  user: { name: 'Admin User', email: 'admin@example.com', role: 'admin', isVerified: true },
  adminAccess: {},
}) }));
vi.mock('../../../services/adminAccessService', () => ({ hasAdminCapability: () => access.tours }));
vi.mock('../../../components/layout/AdminLayout', () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('../../../components/profile/AccountSecuritySettings', () => ({ default: () => <section><div id="authenticator-enrollment">Authenticator controls</div></section> }));
vi.mock('../../../components/virtualTour/AdminVirtualTourSettings', () => ({ default: () => <section>Tour controls</section> }));

let offsets: Record<string, number>;
let notifyResize: () => void;
const scrollTo = (position: number) => {
  vi.stubGlobal('scrollY', position);
  fireEvent.scroll(window);
  act(() => vi.advanceTimersByTime(20));
};
const expectCurrent = (name: string) => {
  expect(screen.getByRole('link', { name: new RegExp('^' + name) })).toHaveAttribute('aria-current', 'location');
  expect(document.querySelectorAll('[aria-current="location"]')).toHaveLength(1);
};

describe('Admin settings section navigation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    access.tours = true;
    offsets = { 'settings-account': 200, 'settings-security': 700, 'authenticator-enrollment': 1500, 'settings-tours': 2200 };
    vi.stubGlobal('scrollY', 0);
    vi.stubGlobal('innerHeight', 800);
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(2600);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { top: (offsets[this.id] ?? 0) - window.scrollY } as DOMRect;
    });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 16));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { notifyResize = callback; }
      observe() {}
      disconnect() {}
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('tracks scrolling in both directions and distinguishes the nested authenticator section', () => {
    render(<AdminSettings />);
    expectCurrent('Account overview');
    scrollTo(650);
    expectCurrent('Identity & security');
    scrollTo(1400);
    expectCurrent('Authenticator');
    scrollTo(900);
    expectCurrent('Identity & security');
    scrollTo(0);
    expectCurrent('Account overview');
  });

  it('highlights a short final section when the page reaches the bottom', () => {
    render(<AdminSettings />);
    scrollTo(1800);
    expectCurrent('Virtual tours');
  });

  it('recalculates when asynchronous content changes section positions', () => {
    render(<AdminSettings />);
    scrollTo(1400);
    expectCurrent('Authenticator');
    offsets['authenticator-enrollment'] = 1800;
    act(() => { notifyResize(); vi.advanceTimersByTime(20); });
    expectCurrent('Identity & security');
  });

  it('uses the last available section when virtual-tour access is absent', () => {
    access.tours = false;
    render(<AdminSettings />);
    expect(screen.queryByRole('link', { name: /Virtual tours/ })).not.toBeInTheDocument();
    scrollTo(1800);
    expectCurrent('Authenticator');
  });
});
