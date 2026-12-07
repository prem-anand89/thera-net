// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { buildPatientSummary, type SummaryLibraryExercise } from '@/domain/assessment/patientSummary';
import type { Clinic, Patient, Therapist } from '@/domain/types';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#">{children}</a>,
  useParams: () => ({}),
  useSearch: () => ({}),
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canPrintNotes: true }) }));
vi.mock('@/services', () => ({ repos: {} }));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => undefined }));
vi.mock('@/services/hepService', () => ({ hepService: {} }));
vi.mock('@/services/hepMediaService', () => ({ hepMediaService: {} }));
vi.mock('@/features/hep/useHepData', () => ({ clinicToday: () => '2026-12-07' }));

import { SummaryDocument, summaryPictureKeys } from './PatientSummaryPrintPage';

const clinic = { id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata', phone: '+91 99999 00000' } as unknown as Clinic;
const patient = { id: 'p1', clinicId: 'c1', name: 'Meera Iyer', mrno: '001' } as unknown as Patient;
const therapist = { id: 'th-1', clinicId: 'c1', name: 'Dr First', active: true } as Therapist;

const lib: SummaryLibraryExercise[] = [
  { id: 'a', title: 'Straight leg raise', otherNames: [], mediaType: 'stills', mediaKeys: ['k1', 'k2'], mediaCaptions: ['Start', 'End'], thumbKey: null },
];

function summary() {
  const p = emptyPayloadV14('enr-1');
  p.impression = { workingDiagnosis: 'Knee irritation from stairs.', precautions: 'No deep squats' };
  p.plan = { education: ['Ice after exercise'], frequencyPerWeek: 3, durationWeeks: 4, goals: [{ description: 'Climb stairs', term: 'Short-term', status: 'Active' }] };
  p.treatment.interventionDosage = [
    {
      category: 'Therapeutic exercise',
      type: 'Strengthening (general)',
      exercises: [
        { name: 'Straight leg raise', sets: 3, reps: 10, home: {} },
        { name: 'Clamshell', sets: 2, reps: 15, home: {} },
      ],
    },
  ];
  return buildPatientSummary(p, { phone: clinic.phone }, lib);
}

function renderDoc(over: { pictureUrls?: Record<string, string>; failed?: Set<string>; s?: ReturnType<typeof summary> } = {}) {
  return render(
    <SummaryDocument
      summary={over.s ?? summary()}
      clinic={clinic}
      patient={patient}
      therapist={therapist}
      dateLabel="07/12/26"
      logoUrl={null}
      partnerLogoUrl={null}
      pictureUrls={over.pictureUrls ?? {}}
      failed={over.failed ?? new Set()}
      onPictureError={vi.fn()}
    />,
  );
}

afterEach(cleanup);

describe('SummaryDocument', () => {
  it('prints the professional headings and the patient, not the clinical wording', () => {
    renderDoc();
    expect(screen.getByText('Visit Summary')).toBeInTheDocument();
    for (const h of ['Findings', 'Goals', 'Exercises', "Do's and Don'ts", 'Treatment Plan', 'When to Contact the Clinic']) {
      expect(screen.getByRole('heading', { name: h })).toBeInTheDocument();
    }
    expect(screen.queryByText(/^Your /)).toBeNull();
    expect(screen.getByText('Meera Iyer')).toBeInTheDocument();
    expect(screen.getByText('3 visits a week for 4 weeks')).toBeInTheDocument();
    expect(screen.getByText(/does not replace advice/)).toBeInTheDocument();
  });

  it('groups Do\'s and Don\'ts under one heading with two lists', () => {
    renderDoc();
    const group = screen.getByTestId('summary-dos-donts');
    expect(group).toHaveTextContent("Do's");
    expect(group).toHaveTextContent('Ice after exercise');
    expect(group).toHaveTextContent("Don'ts");
    expect(group).toHaveTextContent('No deep squats');
  });

  it('shows the library picture for a matched exercise and plain text for the other', () => {
    const s = summary();
    expect(summaryPictureKeys(s)).toEqual(['k2']);
    renderDoc({ s, pictureUrls: { k2: 'https://pics.example/k2.jpg' } });
    expect(screen.getByAltText('Straight leg raise')).toHaveAttribute('src', 'https://pics.example/k2.jpg');
    expect(screen.queryByAltText('Clamshell')).toBeNull();
    expect(screen.getByText('Clamshell')).toBeInTheDocument();
    expect(screen.getByText('2 × 15')).toBeInTheDocument();
  });

  it('falls back to text when a picture failed or is not available offline', () => {
    renderDoc({ pictureUrls: { k2: 'https://pics.example/k2.jpg' }, failed: new Set(['k2']) });
    expect(screen.queryByAltText('Straight leg raise')).toBeNull();
    expect(screen.getByText('Straight leg raise')).toBeInTheDocument();
    cleanup();
    renderDoc({ pictureUrls: {} });
    expect(screen.queryByRole('img', { name: 'Straight leg raise' })).toBeNull();
    expect(screen.getByText('3 × 10')).toBeInTheDocument();
  });

  it('leaves out a block the therapist hid and one with nothing in it', () => {
    const p = emptyPayloadV14('enr-1');
    p.plan = { education: ['Ice after exercise'] };
    const s = buildPatientSummary(p, {}, [], { blocks: { dos: { hidden: true } } });
    renderDoc({ s });
    expect(screen.queryByRole('heading', { name: 'Goals' })).toBeNull();
    expect(screen.queryByTestId('summary-dos-donts')).toBeNull();
    expect(screen.getByRole('heading', { name: 'When to Contact the Clinic' })).toBeInTheDocument();
    fireEvent.click(document.body);
  });
});
