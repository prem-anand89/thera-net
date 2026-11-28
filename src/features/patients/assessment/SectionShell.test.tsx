// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SectionShell } from './AssessmentControls';

afterEach(cleanup);

describe('SectionShell (Batch 2 density — P2.2, P2.3, Q6)', () => {
  it('(a) folded + empty renders ${id}-empty inside the header button with emptyText and no ${id}-folded block', () => {
    render(
      <SectionShell
        id="sec-history"
        number={2}
        title="History"
        folded={true}
        summary=""
        emptyText="Tap to add history"
        onToggleFold={() => {}}
      >
        <div>Body</div>
      </SectionShell>,
    );

    const headerBtn = screen.getByRole('button', { name: 'Expand History' });
    const emptyEl = within(headerBtn).getByTestId('sec-history-empty');
    expect(emptyEl).toHaveTextContent('Tap to add history');
    expect(emptyEl.className).toContain('truncate');
    expect(screen.queryByTestId('sec-history-folded')).toBeNull();
  });

  it('(b) folded + summary renders ${id}-folded with summary and no ${id}-empty', () => {
    render(
      <SectionShell
        id="sec-history"
        number={2}
        title="History"
        folded={true}
        summary="Past surgery: Appendectomy (2023)."
        emptyText="Tap to add history"
        onToggleFold={() => {}}
      >
        <div>Body</div>
      </SectionShell>,
    );

    const foldedEl = screen.getByTestId('sec-history-folded');
    expect(foldedEl).toHaveTextContent('Past surgery: Appendectomy (2023).');
    expect(screen.queryByTestId('sec-history-empty')).toBeNull();
  });

  it('(c) header button maintains the >= 44px touch target floor (min-h-11)', () => {
    render(
      <SectionShell
        id="sec-safety"
        number={3}
        title="Safety"
        folded={false}
        summary=""
        emptyText="Tap to screen"
        onToggleFold={() => {}}
      >
        <div>Body</div>
      </SectionShell>,
    );

    const headerBtn = screen.getByRole('button', { name: 'Collapse Safety' });
    expect(headerBtn.className).toContain('min-h-11');
  });

  it('(d) open section with nextLabel/onNext renders a borderless Next button that calls onNext', () => {
    const onNext = vi.fn();
    const { container } = render(
      <SectionShell
        id="sec-history"
        number={2}
        title="History"
        folded={false}
        summary=""
        emptyText="Tap to add history"
        onToggleFold={() => {}}
        nextLabel="Safety"
        onNext={onNext}
      >
        <div>Body</div>
      </SectionShell>,
    );

    const nextBtn = screen.getByRole('button', { name: 'Next: Safety →' });
    expect(nextBtn).toHaveAttribute('type', 'button');
    fireEvent.click(nextBtn);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[class*="border-dashed"]')).toBeNull();
  });

  it('(e) clicking the header toggles via onToggleFold', () => {
    const onToggleFold = vi.fn();
    render(
      <SectionShell
        id="sec-objective"
        number={4}
        title="Objective"
        folded={true}
        summary=""
        emptyText="Tap to record exam"
        onToggleFold={onToggleFold}
      >
        <div>Body</div>
      </SectionShell>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Expand Objective' }));
    expect(onToggleFold).toHaveBeenCalledTimes(1);
  });
});
