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

let visitLogged = false;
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
      visitLogged,
      backedUp: false,
      unlinkedTherapistCount: 0,
      catalogEmpty: false,
    };
    return {
      ...summarizeSetup(buildSetupSteps(false, true), signals, new Set()),
      signals,
      nudgeVisible: !hidden,
      canHide: true,
      hide: async () => {
        hide();
        setHidden(true);
      },
      setManualDone: vi.fn(),
    };
  },
}));

import { SetupProgressBar } from './SetupProgressBar';

afterEach(() => {
  cleanup();
  hide.mockClear();
  visitLogged = false;
});

describe('SetupProgressBar', () => {
  it('shows Hide even before the first visit (Settings), calls hide(), and renders nothing after', async () => {
    const { container } = render(<SetupProgressBar clinicId="c1" />);
    expect(screen.getByText(/Step 1 of/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(hide).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it('stays hidden on Workspace (hideUntilFirstVisit) until the first visit is logged, so only FirstRunCards shows', () => {
    const { container, rerender } = render(<SetupProgressBar clinicId="c1" hideUntilFirstVisit />);
    expect(container).toBeEmptyDOMElement();

    visitLogged = true;
    rerender(<SetupProgressBar clinicId="c1" hideUntilFirstVisit />);
    expect(screen.getByText(/Step 1 of/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide' })).toBeInTheDocument();
  });
});
