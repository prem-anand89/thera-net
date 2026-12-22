// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AdvancedFold } from './settingsShared';

afterEach(cleanup);

describe('AdvancedFold (T1)', () => {
  it('starts closed by default and toggles on click', () => {
    render(
      <AdvancedFold title="Advanced" summary="Partner revenue share">
        <p>Inner content</p>
      </AdvancedFold>
    );
    expect(screen.queryByText('Inner content')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Advanced/i }));
    expect(screen.getByText('Inner content')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Advanced/i }));
    expect(screen.queryByText('Inner content')).toBeNull();
  });

  it('opens on its own when defaultOpen is true (holding a non-default value) or when forceOpen is set', () => {
    const { rerender } = render(
      <AdvancedFold title="Advanced" defaultOpen>
        <p>Partner settings</p>
      </AdvancedFold>
    );
    expect(screen.getByText('Partner settings')).toBeInTheDocument();

    rerender(
      <AdvancedFold title="Advanced" defaultOpen={false} forceOpen>
        <p>Partner settings</p>
      </AdvancedFold>
    );
    expect(screen.getByText('Partner settings')).toBeInTheDocument();
  });
});
