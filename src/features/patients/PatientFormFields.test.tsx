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
  { id: 'rs1', clinicId: 'c1', name: 'Word of mouth', detailLabel: 'Referred by', isPatientReferral: true, active: true, updatedAt: '' },
  { id: 'rs2', clinicId: 'c1', name: 'Online', detailLabel: 'Online channel', isPatientReferral: false, active: true, updatedAt: '' },
];

const blankValue: PatientFormValue = {
  name: '',
  phone: '',
  age: '',
  sex: '',
  primaryCondition: '',
  referringSourceId: '',
  referringSourceDetail: '',
  referredByPatientId: '',
  email: '',
  altPhone: '',
  address: '',
  mrno: '',
  dateOfBirth: '',
  sport: '',
  sportLevel: '',
  sportPosition: '',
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

describe('Referring patient (R1)', () => {
  const mkP = (id: string, name: string, mrno: string, extra: Partial<Patient> = {}) =>
    ({ id, clinicId: 'c1', mrno, mrnoSource: 'hospital', name, age: null, sex: null, phone: null, primaryCondition: null, deletedAt: null, updatedAt: '', ...extra }) as Patient;
  const pick = () => screen.getByLabelText('Referral source');

  const box = () => screen.getByLabelText('Referred by');

  it('offers registered patients only for a patient-referral source, and stores the picked id only', () => {
    data.patients = [mkP('a1', 'Anita Rao', 'M-1'), mkP('b1', 'Bala Rao', 'M-2')];
    render(<FieldsHarness mode="add" />);
    expect(screen.queryByLabelText('Referred by')).toBeNull();
    fireEvent.change(pick(), { target: { value: 'rs2' } });
    fireEvent.change(screen.getByLabelText('Online channel'), { target: { value: 'anit' } });
    expect(screen.queryByRole('button', { name: /Anita Rao/ })).toBeNull();
    fireEvent.change(pick(), { target: { value: 'rs1' } });
    fireEvent.change(box(), { target: { value: 'anit' } });
    fireEvent.click(screen.getByRole('button', { name: /Anita Rao/ }));
    expect(screen.getByTestId('referrer-chip')).toHaveTextContent('Anita Rao');
  });

  it('never offers the patient being edited', () => {
    data.patients = [mkP('p1', 'Aaron', 'M-9'), mkP('a1', 'Aaron Two', 'M-3')];
    render(<FieldsHarness mode="edit" initial={{ ...blankValue, referringSourceId: 'rs1' }} />);
    cleanup();
    render(
      <PatientFormFields value={{ ...blankValue, referringSourceId: 'rs1', referringSourceDetail: 'aaron' }} onChange={() => {}} clinic={clinic} referringSources={sources} mode="edit" editingPatientId="p1" />
    );
    fireEvent.focus(box());
    expect(screen.queryByRole('button', { name: /M-9/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Aaron Two/ })).toBeTruthy();
  });

  it('keeps a new name as typed, and offers the right one for a misspelling', () => {
    data.patients = [mkP('a1', 'Anita Rao', 'M-1')];
    render(<FieldsHarness mode="add" initial={{ ...blankValue, referringSourceId: 'rs1' }} />);
    fireEvent.change(box(), { target: { value: 'Zzzz' } });
    expect(box()).toHaveValue('Zzzz');
    expect(screen.getByText(/New name/)).toBeTruthy();
    fireEvent.change(box(), { target: { value: 'Antia' } });
    const suggestion = screen.getByRole('button', { name: /^Anita Rao/ });
    // The tap must not take focus from the box, or Safari closes the list first.
    expect(fireEvent.mouseDown(suggestion)).toBe(false);
    fireEvent.click(suggestion);
    expect(screen.getByTestId('referrer-chip')).toHaveTextContent('Anita Rao');
  });

  it('switching the source clears the picked referrer (no dangling link)', () => {
    data.patients = [mkP('a1', 'Anita Rao', 'M-1')];
    render(<FieldsHarness mode="add" initial={{ ...blankValue, referringSourceId: 'rs1', referredByPatientId: 'a1' }} />);
    expect(screen.getByTestId('referrer-chip')).toHaveTextContent('Anita Rao');
    fireEvent.change(pick(), { target: { value: 'rs2' } });
    expect(screen.queryByTestId('referrer-chip')).toBeNull();
    fireEvent.change(pick(), { target: { value: 'rs1' } });
    expect(screen.queryByTestId('referrer-chip')).toBeNull();
  });

  it('suggests names already saved for the chosen source only, merging spellings', () => {
    data.patients = [
      mkP('d1', 'D1', 'M-1', { referringSourceId: 'rs2', referringSourceDetail: 'Google' }),
      mkP('d2', 'D2', 'M-2', { referringSourceId: 'rs2', referringSourceDetail: 'google' }),
      mkP('d4', 'D4', 'M-4', { referringSourceId: 'rs2', referringSourceDetail: 'Google' }),
      mkP('d3', 'D3', 'M-3', { referringSourceId: 'rs1', referringSourceDetail: 'a friend' }),
    ];
    render(<FieldsHarness mode="add" initial={{ ...blankValue, referringSourceId: 'rs2' }} />);
    fireEvent.focus(screen.getByLabelText('Online channel'));
    const list = screen.getByRole('list', { name: 'Most used' });
    expect(list).toHaveTextContent('Google3 patients');
    expect(list).not.toHaveTextContent('a friend');
  });

  it('shows an archived or missing referrer honestly', () => {
    data.patients = [mkP('a1', 'Anita Rao', 'M-1', { deletedAt: '2026-11-01T00:00:00Z' })];
    const { unmount } = render(<FieldsHarness mode="edit" initial={{ ...blankValue, referringSourceId: 'rs1', referredByPatientId: 'a1' }} />);
    expect(screen.getByTestId('referrer-chip')).toHaveTextContent('Anita Rao (archived)');
    unmount();
    render(<FieldsHarness mode="edit" initial={{ ...blankValue, referringSourceId: 'rs1', referredByPatientId: 'gone' }} />);
    expect(screen.getByTestId('referrer-chip')).toHaveTextContent('Referred by a patient (not found)');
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

describe('Date of birth and Plays sport (sports Step 0)', () => {
  const athlete = {
    id: 'p2',
    clinicId: 'c1',
    mrno: 'A-1',
    mrnoSource: 'manual',
    name: 'Kiran',
    age: 15,
    sex: 'M',
    phone: null,
    primaryCondition: null,
    dateOfBirth: null,
    athleteProfile: { sport: 'Football', level: 'state', position: 'Winger', legDominance: 'right' },
    updatedAt: '',
  } as unknown as Patient;

  it('always shows day / month / year boxes; typing moves on and age follows, read-only', () => {
    render(<FieldsHarness mode="add" />);
    expect(screen.queryByRole('button', { name: '+ Date of birth' })).toBeNull();
    const day = screen.getByLabelText('Day');
    const month = screen.getByLabelText('Month');
    const year = screen.getByLabelText('Year');
    fireEvent.change(day, { target: { value: '14' } });
    expect(month).toHaveFocus();
    fireEvent.change(month, { target: { value: '03' } });
    expect(year).toHaveFocus();
    fireEvent.change(year, { target: { value: '1998' } });
    const age = screen.getByLabelText('Age (from date of birth)');
    expect(Number((age as HTMLInputElement).value)).toBeGreaterThanOrEqual(27);
    expect(age).toHaveAttribute('readonly');
    expect(screen.getByText(/^Age \d+$/)).toBeInTheDocument();
  });

  it('refuses impossible and future dates with a message, and keeps no date of birth', () => {
    render(<FieldsHarness mode="add" />);
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '31' } });
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '02' } });
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2000' } });
    expect(screen.getByRole('alert')).toHaveTextContent('not a valid date');
    expect(screen.getByLabelText('Age')).not.toHaveAttribute('readonly');
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2999' } });
    expect(screen.getByRole('alert')).toHaveTextContent("hasn't happened yet");
  });

  it('Sport & training shows sport, level and position; a sport with no level shows Recreational', () => {
    render(<FieldsHarness mode="add" />);
    expect(screen.getByRole('heading', { name: 'Sport & training' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Plays sport' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Recreational' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.change(screen.getByLabelText('Position (optional)'), { target: { value: 'Winger' } });
    expect(screen.getByText('Add the sport to save these details.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Sport'), { target: { value: 'Cricket' } });
    expect(screen.queryByText('Add the sport to save these details.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Recreational' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Club' }));
    expect(screen.getByRole('button', { name: 'Club' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Recreational' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('edit saves the date of birth and the profile, keeping the physio fields', async () => {
    render(<EditPatientModal patient={athlete} open onClose={vi.fn()} />);
    expect(screen.getByLabelText('Sport')).toHaveValue('Football');
    expect(screen.getByRole('button', { name: 'State' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'National' }));
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2008' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(updateMock).toHaveBeenCalledWith(
        'p2',
        expect.objectContaining({
          dateOfBirth: '2008-12-10',
          athleteProfile: { sport: 'Football', level: 'national', position: 'Winger', legDominance: 'right' },
        })
      )
    );
  });

  it('edit with the sport cleared removes the profile', async () => {
    render(<EditPatientModal patient={athlete} open onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Sport'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith('p2', expect.objectContaining({ athleteProfile: null })));
  });
});
