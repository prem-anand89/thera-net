// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AlreadyLoggedBanner } from './AlreadyLoggedBanner';

afterEach(cleanup);

describe('AlreadyLoggedBanner', () => {
  it('renders nothing with no visits', () => {
    const { container } = render(
      <AlreadyLoggedBanner patientName="Asha" visits={[]} when="today" onOpen={() => {}} onSecondVisit={() => {}} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('names who logged it, with no clock time, and offers both actions', () => {
    const onOpen = vi.fn();
    const onSecondVisit = vi.fn();
    render(
      <AlreadyLoggedBanner
        patientName="Asha"
        visits={[{ id: 'v1', therapistName: 'Dr Rao' }]}
        when="today"
        onOpen={onOpen}
        onSecondVisit={onSecondVisit}
      />
    );
    expect(screen.getByText('Asha already has a visit logged today by Dr Rao.')).toBeInTheDocument();
    expect(screen.queryByText(/\d:\d\d/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open that visit' }));
    expect(onOpen).toHaveBeenCalledWith('v1');
    fireEvent.click(screen.getByRole('button', { name: 'This is a second visit' }));
    expect(onSecondVisit).toHaveBeenCalled();
  });
});
