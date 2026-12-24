// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SectionCard } from './ui';

function stubPhone(isPhone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: isPhone, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
}

describe('SectionCard collapse', () => {
  beforeEach(() => {
    window.localStorage.clear();
    stubPhone(false);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('is unchanged when not collapsible: no chevron, body always shown', () => {
    render(<SectionCard title="Plain">body</SectionCard>);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('body')).toBeInTheDocument();
  });

  it('collapses to the header, keeps the badge and action, and remembers the choice per device', () => {
    const { unmount } = render(
      <SectionCard title="Enquiries" badge={<span>4 open</span>} action={<button type="button">+ Enquiry</button>} collapsible storageKey="k">
        body
      </SectionCard>
    );
    const toggle = screen.getByRole('button', { name: 'Collapse Enquiries' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(screen.queryByText('body')).toBeNull();
    expect(screen.getByText('4 open')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Enquiry' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expand Enquiries' })).toHaveAttribute('aria-expanded', 'false');
    expect(window.localStorage.getItem('k')).toBe('collapsed');
    unmount();
    render(<SectionCard title="Enquiries" collapsible storageKey="k">body</SectionCard>);
    expect(screen.queryByText('body')).toBeNull();
  });

  it('starts collapsed on a phone when nothing is stored, and a stored choice wins', () => {
    stubPhone(true);
    const { unmount } = render(<SectionCard title="T" collapsible storageKey="p">body</SectionCard>);
    expect(screen.queryByText('body')).toBeNull();
    unmount();
    window.localStorage.setItem('p', 'open');
    render(<SectionCard title="T" collapsible storageKey="p">body</SectionCard>);
    expect(screen.getByText('body')).toBeInTheDocument();
  });

  it('can start collapsed at every width, until opened', () => {
    const { unmount } = render(<SectionCard title="T" collapsible startCollapsed storageKey="r">body</SectionCard>);
    fireEvent.click(screen.getByRole('button', { name: 'Expand T' }));
    expect(screen.getByText('body')).toBeInTheDocument();
    unmount();
    render(<SectionCard title="T" collapsible startCollapsed storageKey="r">body</SectionCard>);
    expect(screen.getByText('body')).toBeInTheDocument();
  });

  it('expands when the outside signal changes', () => {
    window.localStorage.setItem('s', 'collapsed');
    const { rerender } = render(<SectionCard title="T" collapsible storageKey="s" expandSignal={0}>body</SectionCard>);
    expect(screen.queryByText('body')).toBeNull();
    rerender(<SectionCard title="T" collapsible storageKey="s" expandSignal={1}>body</SectionCard>);
    expect(screen.getByText('body')).toBeInTheDocument();
  });
});
