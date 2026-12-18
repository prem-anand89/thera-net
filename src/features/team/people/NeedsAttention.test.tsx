// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { NeedsAttention } from './NeedsAttention';

describe('NeedsAttention', () => {
  it('renders nothing when there are no items', () => {
    const { container } = render(<NeedsAttention items={[]} upgradeHref="" onAction={() => {}} onGiveColour={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows each item with its pill and reports the tapped action', () => {
    const onAction = vi.fn();
    const onGive = vi.fn();
    render(
      <NeedsAttention
        upgradeHref="mailto:x@example.com"
        onAction={onAction}
        onGiveColour={onGive}
        items={[
          { key: 'seat', text: 'Logins full', action: 'upgrade' },
          { key: 'unlinked', text: '2 therapists are not linked to a login', action: 'unlinked' },
          { key: 'colours-x', text: 'Asha, Ravi and Meena share a schedule colour', people: [{ id: '1', name: 'Asha Rao' }, { id: '2', name: 'Ravi K' }, { id: '3', name: 'Meena' }] },
        ]}
      />,
    );
    expect(screen.getByRole('link', { name: 'Upgrade' }).getAttribute('href')).toBe('mailto:x@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Show unlinked' }));
    expect(screen.queryByRole('button', { name: 'Give Asha a new colour' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Give Ravi a new colour' }));
    fireEvent.click(screen.getByRole('button', { name: 'Give Meena a new colour' }));
    expect(onAction.mock.calls).toEqual([['unlinked']]);
    expect(onGive.mock.calls).toEqual([['2'], ['3']]);
  });
});
