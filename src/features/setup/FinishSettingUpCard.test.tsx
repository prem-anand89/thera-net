// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { buildSetupSteps, summarizeSetup, type FinishCardMode, type SetupSignals } from '@/domain/setupGuide';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, className }: { children: React.ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

const hide = vi.fn();
let mockCardMode: FinishCardMode = 'checklist';
let mockSignals: SetupSignals = {
  clinicProfileSet: true,
  servicesPriced: true,
  hasTherapist: true,
  teamInvited: false,
  therapistsLinked: true,
  visitLogged: false,
  backedUp: false,
  unlinkedTherapistCount: 0,
  catalogEmpty: false,
  upiReady: false,
  registrationReady: false,
  logoAndSignatureReady: false,
};

vi.mock('./useSetupProgress', () => ({
  useSetupProgress: () => ({
    ...summarizeSetup(buildSetupSteps(true, true), mockSignals, new Set()),
    signals: mockSignals,
    nudgeVisible: mockCardMode === 'checklist',
    cardMode: mockCardMode,
    dismissed: mockCardMode === 'hidden',
    canHide: true,
    hide,
    reopen: vi.fn(),
    setManualDone: vi.fn(),
  }),
}));

import { FinishSettingUpCard } from './FinishSettingUpCard';

afterEach(() => {
  cleanup();
  hide.mockClear();
  mockCardMode = 'checklist';
  mockSignals = {
    clinicProfileSet: true,
    servicesPriced: true,
    hasTherapist: true,
    teamInvited: false,
    therapistsLinked: true,
    visitLogged: false,
    backedUp: false,
    unlinkedTherapistCount: 0,
    catalogEmpty: false,
    upiReady: false,
    registrationReady: false,
    logoAndSignatureReady: false,
  };
});

describe('FinishSettingUpCard (F1)', () => {
  it('renders only for admins with "N of M done" count (never "Step N of M") and Hide button', () => {
    const { container, rerender } = render(<FinishSettingUpCard clinicId="c1" isAdmin={false} />);
    expect(container).toBeEmptyDOMElement();

    rerender(<FinishSettingUpCard clinicId="c1" isAdmin />);
    expect(screen.getByTestId('finish-setting-up-card')).toBeInTheDocument();
    expect(screen.getByTestId('finish-setting-up-count')).toHaveTextContent('1 of 6 done');
    expect(screen.queryByText(/Step \d+ of/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('shows "You\'re all set" when cardMode is all-set and nothing when hidden', () => {
    mockCardMode = 'all-set';
    const { container, rerender } = render(<FinishSettingUpCard clinicId="c1" isAdmin />);
    expect(screen.getByTestId('finish-setting-up-all-set')).toBeInTheDocument();
    expect(screen.getByText("You're all set")).toBeInTheDocument();

    mockCardMode = 'hidden';
    rerender(<FinishSettingUpCard clinicId="c1" isAdmin />);
    expect(container).toBeEmptyDOMElement();
  });

  it('calls onOpenSheet for items with focused sheets when provided', () => {
    const onOpenSheet = vi.fn();
    render(<FinishSettingUpCard clinicId="c1" isAdmin onOpenSheet={onOpenSheet} />);
    fireEvent.click(screen.getByRole('button', { name: 'Check hours' }));
    expect(onOpenSheet).toHaveBeenCalledWith('hours');
  });

  it('shows clinic-hours done with no Check hours button when clinicHoursSet is true, and open when false', () => {
    mockSignals = { ...mockSignals, clinicHoursSet: true };
    const { rerender } = render(<FinishSettingUpCard clinicId="c1" isAdmin />);
    expect(screen.queryByRole('button', { name: 'Check hours' })).toBeNull();

    mockSignals = { ...mockSignals, clinicHoursSet: false };
    rerender(<FinishSettingUpCard clinicId="c1" isAdmin />);
    expect(screen.getByRole('button', { name: 'Check hours' })).toBeInTheDocument();
  });
});
