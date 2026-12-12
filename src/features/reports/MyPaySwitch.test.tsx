// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

let clinic: { id: string; therapistsSeeOwnPay?: boolean } = { id: 'c1' };
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
const put = vi.fn(async (_c: unknown) => undefined);
vi.mock('@/services', () => ({ repos: { clinics: { get: async () => ({ id: 'c1', name: 'X' }), put: (c: unknown) => put(c) } } }));

import { MyPaySwitch } from './MyPaySwitch';

afterEach(() => { cleanup(); put.mockClear(); clinic = { id: 'c1' }; });

describe('MyPaySwitch', () => {
  it('is on by default and saves false when turned off', async () => {
    render(<MyPaySwitch />);
    const sw = screen.getByRole('switch', { name: 'Therapists can see their own pay' });
    expect(sw).toBeChecked();
    fireEvent.click(sw);
    await waitFor(() => expect(put).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1', therapistsSeeOwnPay: false })));
  });
  it('reads off when the clinic has turned it off', () => {
    clinic = { id: 'c1', therapistsSeeOwnPay: false };
    render(<MyPaySwitch />);
    expect(screen.getByRole('switch', { name: 'Therapists can see their own pay' })).not.toBeChecked();
  });
});
