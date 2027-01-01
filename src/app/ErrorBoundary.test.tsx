// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ auth: { getSession: async () => ({ data: { session: {} } }) }, functions: { invoke } }),
}));

import { ErrorBoundary, RouterErrorFallback } from './ErrorBoundary';

const stale = new Error('Failed to fetch dynamically imported module: https://x/assets/NewVisitPage-abc.js');
const reload = vi.fn();
let clock = Date.now();
const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('an error on screen', () => {
  beforeEach(() => {
    // Each test later than the last: one mail per five minutes, and the wait for a reload, both go by the clock.
    clock += 3_600_000;
    vi.useFakeTimers({ now: clock });
    sessionStorage.clear();
    reload.mockReset();
    invoke.mockClear();
    vi.stubGlobal('location', { ...window.location, pathname: '/visits/new', reload });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(async () => {
    cleanup();
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('a screen of the old version: says Updating, reloads, mails nobody', async () => {
    render(<RouterErrorFallback error={stale} />);
    await settle(50);
    expect(screen.getByRole('status')).toHaveTextContent('Updating TheraNet');
    expect(screen.queryByText('Something went wrong.')).toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('still here after the wait: the error screen, and one mail with the real message', async () => {
    render(<RouterErrorFallback error={stale} />);
    await settle(10_200);
    expect(screen.getByText('Something went wrong.')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('brevo-mailer', { body: expect.objectContaining({ context: 'router-error', message: expect.stringContaining('Failed to fetch dynamically imported module') }) });
  });

  it('any other error is shown and mailed at once', async () => {
    const Broken = () => {
      throw new Error('a real fault');
    };
    render(<ErrorBoundary><Broken /></ErrorBoundary>);
    await settle(50);
    expect(screen.getByText('Something went wrong.')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledWith('brevo-mailer', { body: expect.objectContaining({ context: 'react-render', message: 'a real fault' }) });
  });
});
