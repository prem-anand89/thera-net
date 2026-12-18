// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { NeedsAttention } from './NeedsAttention';

describe('NeedsAttention', () => {
  it('renders nothing when there are no items', () => {
    const { container } = render(<NeedsAttention items={[]} upgradeHref="" onAction={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows each item with its pill and reports the tapped action', () => {
    const onAction = vi.fn();
    render(
      <NeedsAttention
        upgradeHref="mailto:x@example.com"
        onAction={onAction}
        items={[
          { key: 'seat', text: 'Logins full', action: 'upgrade' },
          { key: 'unlinked', text: '2 therapists are not linked to a login', action: 'unlinked' },
          { key: 'colours', text: 'Asha and Ravi share a schedule colour', action: 'colours' },
        ]}
      />,
    );
    expect(screen.getByRole('link', { name: 'Upgrade' }).getAttribute('href')).toBe('mailto:x@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Show unlinked' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fix colours' }));
    expect(onAction.mock.calls).toEqual([['unlinked'], ['colours']]);
  });
});
