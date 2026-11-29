// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import type { Clinic, Patient, ReferringSourceItem } from '@/domain/types';

const data = vi.hoisted(() => ({ patients: [] as Patient[], sources: [] as ReferringSourceItem[] }));
const updateMock = vi.hoisted(() => vi.fn());
const askConfirmMock = vi.hoisted(() => vi.fn());

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => ({ id: 'c1', name: 'Clinic', offers_home_visits: true, careLocations: ['clinic', 'home'] }),
}));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (q: () => unknown) => q() }));
vi.mock('@/lib/unsavedWork', () => ({ useUnsavedWorkProbe: () => {} }));
vi.mock('@/lib/notify', () => ({
  askConfirm: (...a: unknown[]) => askConfirmMock(...a),
  notify: { error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/services', () => ({
  repos: {
    referringSourceCatalog: { list: () => data.sources },
    patients: { list: () => data.patients },
  },
  patientService: { update: (...a: unknown[]) => updateMock(...a) },
}));

import { PatientFormFields, type PatientFormValue } from './PatientFormFields';
import { EditPatientModal } from './EditPatientModal';

const clinic = { id: 'c1', name: 'Clinic', careLocations: ['clinic', 'home'] } as unknown as Clinic;
const sources: ReferringSourceItem[] = [
  { id: 'rs1', clinicId: 'c1', name: 'Word of mouth', detailLabel: 'Referred by', active: true, updatedAt: '' },
];

const blankValue: PatientFormValue = {
  name: '',
  phone: '',
  age: '',
  sex: '',
  primaryCondition: '',
  referringSourceId: '',
  referringSourceDetail: '',
  email: '',
  altPhone: '',
  address: '',
  mrno: '',
};

function FieldsHarness({ mode = 'add' as 'add' | 'edit', initial = blankValue }) {
  const [val, setVal] = useState(initial);
  return (
    <PatientFormFields
      value={val}
      onChange={setVal}
      clinic={clinic}
      referringSources={sources}
      mode={mode}
    />
  );
}

beforeEach(() => {
  data.patients = [];
  data.sources = sources;
  updateMock.mockReset().mockResolvedValue({});
  askConfirmMock.mockReset().mockResolvedValue(true);
});

afterEach(cleanup);

describe('PatientFormFields', () => {
  it('links every label to its input and lets Sex chips select and toggle', () => {
    render(<FieldsHarness mode="add" />);
    expect(screen.getByLabelText('Name *')).toBeInTheDocument();
    expect(screen.getByLabelText('Age')).toBeInTheDocument();
    expect(screen.getByLabelText('Current condition')).toBeInTheDocument();
    expect(screen.getByLabelText('Referral source')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Patient ID')).toBeInTheDocument();
    expect(screen.getByText('Set automatically. Change only to override.')).toBeInTheDocument();

    const male = screen.getByRole('button', { name: 'M' });
    const female = screen.getByRole('button', { name: 'F' });
    expect(male).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(male);
    expect(male).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(female);
    expect(male).toHaveAttribute('aria-pressed', 'false');
    expect(female).toHaveAttribute('aria-pressed', 'true');
    // Clicking active chip clears sex
    fireEvent.click(female);
    expect(female).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('EditPatientModal', () => {
  const patient: Patient = {
    id: 'p1',
    clinicId: 'c1',
    mrno: '2345',
    mrnoSource: 'manual',
    name: 'Aaron',
    age: 25,
    sex: 'M',
    phone: '+91 9876543210',
    primaryCondition: 'Shoulder Pain',
    referringSourceId: 'rs1',
    referringSourceDetail: 'Swarnendu',
    email: null,
    altPhone: null,
    address: null,
    deleted: false,
    updatedAt: '2026-11-29T00:00:00Z',
  } as unknown as Patient;

  it('saves and clears Current condition via patientService.update, and Enter submits', async () => {
    const onClose = vi.fn();
    const { unmount } = render(<EditPatientModal patient={patient} open onClose={onClose} />);
    const cond = screen.getByLabelText('Current condition');
    expect(cond).toHaveValue('Shoulder Pain');

    fireEvent.change(cond, { target: { value: 'Knee stiffness' } });
    fireEvent.keyDown(cond, { key: 'Enter' });
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith('p1', expect.objectContaining({ primaryCondition: 'Knee stiffness' })));
    expect(onClose).toHaveBeenCalled();

    unmount();
    updateMock.mockClear();
    render(<EditPatientModal patient={patient} open onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Current condition'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith('p1', expect.objectContaining({ primaryCondition: null })));
  });

  it('asks before discarding unsaved edits', async () => {
    const onClose = vi.fn();
    render(<EditPatientModal patient={patient} open onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: 'Aaron K' } });
    askConfirmMock.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(askConfirmMock).toHaveBeenCalledWith(expect.objectContaining({ title: 'Discard these changes?' })));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('warns when the typed phone matches another patient, but still allows saving', async () => {
    data.patients = [
      patient,
      { ...patient, id: 'p2', name: 'Other Patient', mrno: '9999', phone: '+91 9000011111' } as unknown as Patient,
    ];
    const onClose = vi.fn();
    render(<EditPatientModal patient={patient} open onClose={onClose} />);
    const phoneInput = screen.getByLabelText('Phone');
    fireEvent.change(phoneInput, { target: { value: '9000011111' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Other Patient (ID 9999)');

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalled();
  });
});
