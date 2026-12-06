// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const put = vi.fn(async (_row: unknown) => undefined);
const mockClinic = vi.hoisted(() => ({
  value: { id: 'c1', name: 'Physio Clinic', address: '1 Main Road', clinicType: 'individual', hasPartner: false, invoicePrefix: 'PC', walkInMrnoPrefix: 'PC', fyStartMonth: 4 } as Record<string, unknown>,
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => mockClinic.value }));
vi.mock('@/services', () => ({ repos: { clinics: { get: async () => mockClinic.value, put: (row: unknown) => put(row) } } }));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => null, publicLogoUrl: (p: string | null | undefined) => (p ? `https://example.com/${p}` : null) }));

import { ClinicProfileSection } from './ClinicSections';

vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

describe('ClinicProfileSection', () => {
  afterEach(cleanup);

  it('shows the form straight away, with no Single / Multiple Therapists setting', () => {
    render(<ClinicProfileSection onDirtyChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Edit clinic profile/i })).toBeNull();
    expect(screen.getByDisplayValue('Physio Clinic')).toBeEnabled();
    expect(screen.queryByText('Therapist Setup')).toBeNull();
    expect(screen.queryByText(/Single Therapist|Multiple Therapists/)).toBeNull();
  });

  it('a complete profile opens as a summary with Edit, and Edit shows the form', () => {
    const before = mockClinic.value;
    mockClinic.value = { ...before, phone: '+91 9876543210' };
    try {
      render(<ClinicProfileSection onDirtyChange={vi.fn()} />);
      expect(screen.getAllByText('1 Main Road').length).toBeGreaterThan(0);
      expect(screen.queryByRole('textbox', { name: /Clinic code/ })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
      expect(screen.getByRole('textbox', { name: /Clinic code/ })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
      expect(screen.queryByRole('textbox', { name: /Clinic code/ })).toBeNull();
    } finally {
      mockClinic.value = before;
    }
  });

  it('has one Clinic code field for patient IDs and invoices, and no separate prefix fields', () => {
    render(<ClinicProfileSection onDirtyChange={vi.fn()} />);
    expect(screen.getByRole('textbox', { name: /Clinic code/ })).toBeInTheDocument();
    expect(screen.queryByText('Patient ID Prefix')).toBeNull();
    expect(screen.queryByText('Invoice prefix')).toBeNull();
  });

  it('keeps the tall invoice preview folded on phones until asked for', () => {
    render(<ClinicProfileSection onDirtyChange={vi.fn()} />);
    const toggle = screen.getByRole('button', { name: 'Show invoice preview' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Hide invoice preview' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('the name, structured address fields, phone and email boxes are labelled with no free-text toggle or textarea (S3)', () => {
    render(<ClinicProfileSection onDirtyChange={vi.fn()} />);
    for (const name of ['Clinic name', 'Street / Building', 'City', 'State', 'PIN', 'Email']) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: 'Edit as free text' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use structured fields' })).toBeNull();
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('the email box gives a phone the email keyboard, with no auto-capital or spell-check', () => {
    render(<ClinicProfileSection onDirtyChange={vi.fn()} />);
    const email = screen.getByLabelText('Email');
    expect(email).toHaveAttribute('type', 'email');
    expect(email).toHaveAttribute('inputmode', 'email');
    expect(email).toHaveAttribute('autocomplete', 'email');
    expect(email).toHaveAttribute('autocapitalize', 'none');
    expect(email).toHaveAttribute('spellcheck', 'false');
    expect(screen.getByLabelText('Street / Building')).toHaveAttribute('autocomplete', 'street-address');
  });

  it('an email that cannot be an address is called out and cannot be saved; a good one (or none) can', () => {
    render(<ClinicProfileSection onDirtyChange={vi.fn()} />);
    const email = screen.getByLabelText('Email');
    fireEvent.change(email, { target: { value: 'not-an-email' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email address');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(email, { target: { value: ' clinic@example.com ' } });
    expect(email).toHaveValue('clinic@example.com');
    expect(screen.queryByText(/Enter a valid email address/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled();
    fireEvent.change(email, { target: { value: '' } });
    expect(screen.queryByText(/Enter a valid email address/)).toBeNull();
  }, 30000);

  it('blocks saving "One clinic number" or "Both" while Clinic registration no. is blank', () => {
    render(<ClinicProfileSection onDirtyChange={vi.fn()} />);

    // Default: "Each therapist's own" — no clinic registration no. input shown
    expect(screen.getByRole('radio', { name: "Each therapist's own" })).toBeChecked();
    expect(screen.queryByLabelText('Clinic registration no.')).toBeNull();

    // Selecting "One clinic number" reveals input, shows alert, disables Save
    fireEvent.click(screen.getByRole('radio', { name: 'One clinic number' }));
    const regInput = screen.getByLabelText('Clinic registration no.');
    expect(regInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent(/Enter the clinic registration number/i);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    // Same for "Both"
    fireEvent.click(screen.getByRole('radio', { name: 'Both' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    // Filling it clears the alert and enables Save
    fireEvent.change(regInput, { target: { value: 'KPME/BLR/2021/1042' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled();
  });

  it('offers "Who signs invoices" with Clinic signatory default and partner signatory help text', () => {
    render(<ClinicProfileSection onDirtyChange={vi.fn()} />);
    expect(screen.getByRole('radio', { name: 'Clinic signatory' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Partners sign their own bills' }));
    expect(screen.getByRole('radio', { name: 'Partners sign their own bills' })).toBeChecked();
    expect(screen.getByText(/Other therapists' bills and shared bills use the clinic signatory\./)).toBeInTheDocument();
  });

  it('opens a one-line comma address in Street with the neat-printing hint (S3)', () => {
    const before = mockClinic.value;
    mockClinic.value = { ...before, address: '12 Gandhi Road, Erode, Tamil Nadu 638001' };
    try {
      render(<ClinicProfileSection onDirtyChange={vi.fn()} />);
      expect(screen.getByLabelText('Street / Building')).toHaveValue('12 Gandhi Road, Erode, Tamil Nadu 638001');
      expect(screen.getByText('Move the city, state and PIN into their own boxes so they print neatly.')).toBeInTheDocument();
    } finally {
      mockClinic.value = before;
    }
  });

  it('opens a 3-line address best-effort split with the note, leaves saved address untouched until Save, and Cancel restores it (S3)', async () => {
    const before = mockClinic.value;
    const raw3Line = '2nd Floor, Vidyal Complex\nPerundurai Road\nErode, TN 638001';
    mockClinic.value = { ...before, address: raw3Line };
    put.mockClear();
    try {
      render(<ClinicProfileSection onDirtyChange={vi.fn()} />);
      expect(screen.getByLabelText('Street / Building')).toHaveValue('2nd Floor, Vidyal Complex, Perundurai Road');
      expect(screen.getByLabelText('City')).toHaveValue('Erode');
      expect(screen.getByLabelText('State')).toHaveValue('TN');
      expect(screen.getByLabelText('PIN')).toHaveValue('638001');
      expect(screen.getByText('We moved your address into these boxes. Check it, then Save.')).toBeInTheDocument();
      expect(put).not.toHaveBeenCalled();

      // Editing Street then clicking Cancel restores the split saved address without saving
      fireEvent.change(screen.getByLabelText('Street / Building'), { target: { value: 'Changed Street' } });
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.getByLabelText('Street / Building')).toHaveValue('2nd Floor, Vidyal Complex, Perundurai Road');
      expect(put).not.toHaveBeenCalled();
    } finally {
      mockClinic.value = before;
    }
  });

  it('uses neutral region labels and placeholders outside India (+44)', () => {
    const before = mockClinic.value;
    mockClinic.value = { ...before, defaultCountryCode: '+44' };
    try {
      render(<ClinicProfileSection onDirtyChange={vi.fn()} />);
      expect(screen.getByLabelText('State / Region')).toBeInTheDocument();
      expect(screen.getByLabelText('Postal code')).toBeInTheDocument();
      expect(screen.queryByLabelText('PIN')).toBeNull();
    } finally {
      mockClinic.value = before;
    }
  });

  it('asks for confirmation before removing an uploaded logo or signature', async () => {
    const before = mockClinic.value;
    mockClinic.value = { ...before, logoPath: 'c1/logo.png', signaturePath: 'c1/sig.png' };
    put.mockClear();
    try {
      render(<ClinicProfileSection onDirtyChange={vi.fn()} />);
      const removeBtns = screen.getAllByRole('button', { name: 'Remove' });
      expect(removeBtns).toHaveLength(2);

      // Click Remove logo -> confirm dialog appears, Cancel does nothing
      fireEvent.click(removeBtns[0]);
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent(/Remove clinic logo/i);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(put).not.toHaveBeenCalled();

      // Confirm removes logoPath
      fireEvent.click(removeBtns[0]);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
      expect(put.mock.calls[0][0]).toMatchObject({ logoPath: null });
    } finally {
      mockClinic.value = before;
    }
  });
});

