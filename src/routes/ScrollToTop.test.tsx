import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter, useNavigate, type NavigateFunction } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ScrollToTop from './ScrollToTop';

let navigate: NavigateFunction;
const Harness = ({ section }: { section?: string }) => {
  navigate = useNavigate();
  return <><ScrollToTop /><div data-page-scroll data-testid="page-scroll" />{section && <section id={section}>Section content</section>}</>;
};

const open = (entry: string | { pathname: string; hash?: string; state: unknown }, section?: string) =>
  render(<MemoryRouter initialEntries={[entry]}><Harness section={section} /></MemoryRouter>);

describe('Page navigation scrolling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
    window.history.scrollRestoration = 'auto';
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('starts new pages and repeated navigation to the same page at the top', () => {
    open('/first');
    expect(window.history.scrollRestoration).toBe('manual');
    vi.mocked(window.scrollTo).mockClear();
    act(() => { void navigate('/second'); });
    expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 0, left: 0, behavior: 'instant' });
    act(() => { void navigate('/second'); });
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
    cleanup();
    expect(window.history.scrollRestoration).toBe('auto');
  });

  it('gives an explicit section priority over a saved scroll position', () => {
    open({ pathname: '/settings', hash: '#account%20security', state: { restoreScrollY: 500 } }, 'account security');
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' });
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('handles section navigation within the same page', () => {
    open('/settings', 'security');
    act(() => { void navigate('/settings#security'); });
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('waits for a section that appears after the page loads', async () => {
    const view = open('/settings#security');
    expect(HTMLElement.prototype.scrollIntoView).not.toHaveBeenCalled();
    await act(async () => {
      view.rerender(<MemoryRouter initialEntries={['/settings#security']}><Harness section="security" /></MemoryRouter>);
    });
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels a pending section jump after navigating away', async () => {
    const view = open('/first#old-section');
    act(() => { void navigate('/second'); });
    await act(async () => {
      view.rerender(<MemoryRouter><Harness section="old-section" /></MemoryRouter>);
    });
    expect(HTMLElement.prototype.scrollIntoView).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the explicit return-to-results position', () => {
    open({ pathname: '/properties', state: { restoreScrollY: 640 } });
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 640, left: 0, behavior: 'instant' });
  });

  it('resets the page content scroller on navigation', () => {
    const view = open('/first');
    const container = view.getByTestId('page-scroll');
    container.scrollTop = 400;
    act(() => { void navigate('/second'); });
    expect(container.scrollTop).toBe(0);
  });
});
