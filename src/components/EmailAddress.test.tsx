// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { EmailAddress } from './EmailAddress';

afterEach(cleanup);
const show = (address: string, after?: string) => render(<EmailAddress address={address} after={after} />).container.firstElementChild!;

describe('EmailAddress', () => {
  it('can only break after the @, and keeps the full stop with the address', () => {
    const el = show('premchintu321+test@gmail.com', '.');
    expect([...el.children].map((c) => c.textContent)).toEqual(['premchintu321+test@', 'gmail.com.']);
    for (const part of el.children) expect(part).toHaveClass('inline-block');
    // Nothing in between that would be copied with the address.
    expect(el.textContent).toBe('premchintu321+test@gmail.com.');
  });

  it('sets a long address smaller', () => {
    expect(show('a@b.co')).not.toHaveClass('text-xs');
    expect(show('front.desk@lakshmi-physiotherapy-and-rehab.example')).toHaveClass('text-xs');
  });
});
