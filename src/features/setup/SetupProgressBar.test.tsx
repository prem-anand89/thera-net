// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { buildSetupSteps, summarizeSetup, type SetupSignals } from '@/domain/setupGuide';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, className }: { children: React.ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

const hide = vi.fn();
vi.mock('./useSetupProgress', () => ({
  useSetupProgress: () => {
    const [hidden, setHidden] = useState(false);
    const signals: SetupSignals = {
      clinicProfileSet: false,
      servicesPriced: false,
      hasTherapist: true,
      teamInvited: false,
      therapistsLinked: true,
      visitLogged: false,
      backedUp: false,
      unlinkedTherapistCount: 0,
      catalogEmpty: false,
    };
    return {
      ...summarizeSetup(buildSetupSteps(false, true), signals, new Set()),
      signals,
      nudgeVisible: !hidden,
      cardMode: hidden ? 'hidden' : 'checklist',
      dismissed: hidden,
      canHide: true,
      hide: async () => {
        hide();
        setHidden(true);
      },
      reopen: vi.fn(),
      setManualDone: vi.fn(),
    };
  },
}));

import { SetupProgressBar } from './SetupProgressBar';

afterEach(() => {
  cleanup();
  hide.mockClear();
});

describe('SetupProgressBar', () => {
  it('shows "N of M done" count (not Step N of M), calls hide(), and renders nothing after', async () => {
    const { container } = render(<SetupProgressBar clinicId="c1" />);
    expect(screen.getByText(/0 of 7 done:/)).toBeInTheDocument();
    expect(screen.queryByText(/Step 1 of/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(hide).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });
});
