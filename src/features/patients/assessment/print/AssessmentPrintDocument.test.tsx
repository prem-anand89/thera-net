// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { GOLDEN_CASES } from '@/domain/assessment/golden/cases';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { assessmentPrintModel } from '@/domain/assessment/printModel';
import type { Clinic, ConsultationNote, Patient, Therapist } from '@/domain/types';

vi.mock('@/lib/supabase', () => ({
  getSupabase: () => null,
  publicLogoUrl: (path: string | null | undefined) => (path ? `https://cdn.test/${path}` : null),
}));

import { AssessmentPrintDocument } from './AssessmentPrintDocument';

afterEach(cleanup);

const baseClinic: Clinic = {
  id: 'c1',
  name: 'Sample Physiotherapy Clinic',
  tagline: 'Orthopaedic, sports and neuro rehabilitation',
  address: '12, 4th Cross, Indiranagar\nBengaluru 560038',
  phone: '+91 98450 00000',
  email: 'care@sampleclinic.example',
  gstNo: '29ABCDE1234F1Z5',
  signaturePath: 'c1/clinic-sig.png',
  signatoryName: 'Clinic Director',
  invoicePrefix: 'SP',
  walkInMrnoPrefix: 'SP',
  fyStartMonth: 4,
  bookingStartHour: 9,
  bookingEndHour: 18,
  closedWeekdays: [0],
  slotDurationMinutes: 30,
  clinicType: 'individual',
  hasPartner: false,
} as Clinic;

const basePatient: Patient = {
  id: 'p1',
  clinicId: 'c1',
  mrno: '12314',
  mrnoSource: 'auto',
  name: 'Priya Raman',
  age: 38,
  sex: 'F',
  phone: '+91 9876543210',
  primaryCondition: 'Knee pain',
  updatedAt: '2026-11-25T10:00:00Z',
};

const baseTherapist: Therapist = {
  id: 't1',
  clinicId: 'c1',
  name: 'Dheeraj Davis',
  active: true,
  qualification: 'MPT (Ortho)',
  designation: 'Senior Physiotherapist',
  registrationNo: 'TNPC/2019/4471',
  updatedAt: '2026-11-25T10:00:00Z',
};

function makeNote(overrides: Partial<ConsultationNote> = {}): ConsultationNote {
  return {
    id: '3f9a2c11-0000-4000-8000-000000000000',
    clinicId: 'c1',
    patientId: 'p1',
    therapistId: 't1',
    noteMode: 'initial',
    status: 'completed',
    createdAt: '2026-11-25T10:00:00Z',
    updatedAt: '2026-11-25T10:00:00Z',
    ...overrides,
  } as ConsultationNote;
}

describe('AssessmentPrintDocument', () => {
  it('renders every golden case (A–N) without crashing and shows every non-empty model section', () => {
    for (const [id, fixture] of Object.entries(GOLDEN_CASES)) {
      const note = makeNote({ id: `note-${id}-123456` });
      const model = assessmentPrintModel(fixture.payload, { noteId: note.id });
      const { unmount } = render(
        <AssessmentPrintDocument
          clinic={baseClinic}
          patient={basePatient}
          note={note}
          payload={fixture.payload}
          therapist={baseTherapist}
        />
      );

      for (const sec of model.sections) {
        expect(screen.getByRole('heading', { level: 3, name: sec.title })).toBeInTheDocument();
      }
      unmount();
    }
  });

  it('prints Case A chief complaint lead + rows, and replaces them with narrativeOverrides when edited', () => {
    const note = makeNote();
    const { rerender } = render(
      <AssessmentPrintDocument
        clinic={baseClinic}
        patient={basePatient}
        note={note}
        payload={GOLDEN_CASES.A.payload}
        therapist={baseTherapist}
      />
    );

    const ccSection = document.querySelector(
      '[data-print-section="chief-complaint"]'
    ) as HTMLElement;
    expect(ccSection).toBeTruthy();
    expect(ccSection.textContent).toContain('Right knee pain on stairs');
    expect(within(ccSection).getByText('Pain')).toBeInTheDocument();
    expect(within(ccSection).getByText('Aggravating / easing')).toBeInTheDocument();
    expect(within(ccSection).getByText('Most limited activity')).toBeInTheDocument();

    const edited: AssessmentPayloadV14 = {
      ...GOLDEN_CASES.A.payload,
      narrativeOverrides: {
        'sec-chief-complaint': { text: 'Therapist edited chief complaint wording.', base: 'orig' },
      },
    };
    rerender(
      <AssessmentPrintDocument
        clinic={baseClinic}
        patient={basePatient}
        note={note}
        payload={edited}
        therapist={baseTherapist}
      />
    );

    const updatedCc = document.querySelector(
      '[data-print-section="chief-complaint"]'
    ) as HTMLElement;
    expect(updatedCc.textContent).toContain('Therapist edited chief complaint wording.');
    expect(updatedCc.textContent).not.toContain('Right knee pain on stairs');
    expect(within(updatedCc).queryByText('Most limited activity')).toBeNull();
  });

  it('renders exam table region bars in order, marks painful values with *, and spans midline single rows across R and L', () => {
    const note = makeNote();
    const { rerender } = render(
      <AssessmentPrintDocument
        clinic={baseClinic}
        patient={basePatient}
        note={note}
        payload={GOLDEN_CASES.A.payload}
        therapist={baseTherapist}
      />
    );

    const modelA = assessmentPrintModel(GOLDEN_CASES.A.payload, { noteId: note.id });
    const expectedRegions =
      modelA.sections.find((s) => s.id === 'objective')?.examTable?.map((g) => g.region) ?? [];
    const regionCells = Array.from(document.querySelectorAll('tr.ap-reg td')).map((el) =>
      el.textContent?.trim()
    );
    expect(regionCells).toEqual(expectedRegions);
    expect(screen.getAllByLabelText('painful').length).toBeGreaterThan(0);

    // Midline spine exam row (single value spanning R and L)
    const spinePayload: AssessmentPayloadV14 = {
      ...emptyPayloadV14(),
      objective: {
        ...emptyPayloadV14().objective,
        rom: [
          {
            region: 'Lumbar Spine',
            movement: 'Flexion',
            side: 'Value',
            active: 45,
            unit: 'deg',
            painful: true,
          },
        ],
      },
    };
    rerender(
      <AssessmentPrintDocument
        clinic={baseClinic}
        patient={basePatient}
        note={note}
        payload={spinePayload}
        therapist={baseTherapist}
      />
    );
    const spannedCell = document.querySelector('tbody td[colspan="2"]');
    expect(spannedCell).toBeTruthy();
    expect(spannedCell?.textContent).toContain('45°');
    expect(spannedCell?.textContent).toContain('*');
  });

  it('shows allergy in both summary and History & safety, renders positive red flag callout without "No red flags", and never prints GSTIN', () => {
    const payload: AssessmentPayloadV14 = {
      ...GOLDEN_CASES.A.payload,
      history: {
        ...GOLDEN_CASES.A.payload.history,
        allergies: 'Adhesive tape',
        allergiesNone: false,
      },
      screening: {
        ...GOLDEN_CASES.A.payload.screening,
        redFlagBulkNegative: false,
        redFlags: {
          ...GOLDEN_CASES.A.payload.screening.redFlags,
          dvt: 'Yes',
        },
        disposition: {
          action: 'Urgent referral',
          rationale: 'GP review before treatment continues',
          advice: 'Seek urgent care if swelling worsens',
        },
      },
    };

    const { container } = render(
      <AssessmentPrintDocument
        clinic={baseClinic}
        patient={basePatient}
        note={makeNote()}
        payload={payload}
        therapist={baseTherapist}
      />
    );

    const summaryCard = screen.getByTestId('print-summary-card');
    const historySec = document.querySelector(
      '[data-print-section="history-safety"]'
    ) as HTMLElement;
    expect(summaryCard.textContent).toMatch(/Adhesive tape/i);
    expect(historySec.textContent).toMatch(/Adhesive tape/i);

    const callout = screen.getByTestId('print-red-flag-callout');
    expect(callout.textContent).toMatch(/^Red flag:/);
    expect(callout.textContent).toContain('Urgent referral');
    expect(historySec.textContent).not.toContain('No red flags');

    // GSTIN must never print on clinical reports even when clinic.gstNo is populated
    expect(container.textContent).not.toContain('GSTIN');
    expect(container.textContent).not.toContain(baseClinic.gstNo!);
  });

  it('prints therapist identity, registration modes (therapist / clinic / both), and never uses clinic signature', () => {
    const note = makeNote();

    // 1. Default ('therapist'): qualification + default designation ("Physiotherapist") + therapist reg no;
    // clinic.signaturePath is set, therapist.signaturePath is absent → NO signature <img>.
    const therapistNoDesigNoSig: Therapist = {
      ...baseTherapist,
      designation: null,
      signaturePath: null,
    };
    const { rerender } = render(
      <AssessmentPrintDocument
        clinic={{ ...baseClinic, registrationPrint: 'therapist', registrationNo: 'CLINIC-999' }}
        patient={basePatient}
        note={note}
        payload={GOLDEN_CASES.A.payload}
        therapist={therapistNoDesigNoSig}
      />
    );

    const sigBlock = screen.getByTestId('print-signature-block');
    expect(sigBlock.textContent).toContain('Dheeraj Davis, MPT (Ortho)');
    expect(sigBlock.textContent).toContain('Physiotherapist · Reg. No. TNPC/2019/4471');
    expect(within(sigBlock).queryByRole('img')).toBeNull();

    // The clinic sees why the line is empty; paper and PDF never carry it.
    expect(within(sigBlock).getByTestId('no-signature-hint').className).toContain('print:hidden');

    // 2. registrationPrint = 'clinic' → clinic registration number in signature block
    rerender(
      <AssessmentPrintDocument
        clinic={{
          ...baseClinic,
          registrationPrint: 'clinic',
          registrationNo: 'KPME/BLR/2021/1042',
        }}
        patient={basePatient}
        note={note}
        payload={GOLDEN_CASES.A.payload}
        therapist={baseTherapist}
      />
    );
    expect(screen.getByTestId('print-signature-block').textContent).toContain('KPME/BLR/2021/1042');

    // 3. registrationPrint = 'both' + therapist has own signature image →
    // clinic reg no in letterhead, therapist reg no + image in signature block
    rerender(
      <AssessmentPrintDocument
        clinic={{ ...baseClinic, registrationPrint: 'both', registrationNo: 'KPME/BLR/2021/1042' }}
        patient={basePatient}
        note={note}
        payload={GOLDEN_CASES.A.payload}
        therapist={{ ...baseTherapist, signaturePath: 'c1/t1-sig.png' }}
      />
    );
    const header = document.querySelector('header') as HTMLElement;
    expect(header.textContent).toContain('KPME/BLR/2021/1042');
    const updatedSig = screen.getByTestId('print-signature-block');
    expect(within(updatedSig).queryByTestId('no-signature-hint')).toBeNull();
    expect(updatedSig.textContent).toContain('Senior Physiotherapist · Reg. No. TNPC/2019/4471');
    const sigImg = within(updatedSig).getByRole('img');
    expect(sigImg).toHaveAttribute('src', 'https://cdn.test/c1/t1-sig.png');
  });

  it('shows DRAFT badge only for draft notes, and omits the body map when nothing is drawn', () => {
    const { rerender } = render(
      <AssessmentPrintDocument
        clinic={baseClinic}
        patient={basePatient}
        note={makeNote({ status: 'draft' })}
        payload={emptyPayloadV14()}
        therapist={baseTherapist}
      />
    );

    expect(screen.getByText('DRAFT')).toBeInTheDocument();
    expect(screen.queryByTestId('print-body-map')).toBeNull();

    rerender(
      <AssessmentPrintDocument
        clinic={baseClinic}
        patient={basePatient}
        note={makeNote({ status: 'completed' })}
        payload={GOLDEN_CASES.A.payload}
        therapist={baseTherapist}
      />
    );

    expect(screen.queryByText('DRAFT')).toBeNull();
    expect(screen.getByTestId('print-body-map')).toBeInTheDocument();
  });

  it('prints movement faults cleanly via printModel without leaking UI chips', () => {
    const payload: AssessmentPayloadV14 = {
      ...emptyPayloadV14(),
      objective: {
        ...emptyPayloadV14().objective,
        functionalScreen: [
          {
            name: 'Step-down',
            faults: [{ fault: 'Dynamic knee valgus', side: 'R' }, { fault: 'Trunk lean' }],
          },
        ],
      },
    };
    render(
      <AssessmentPrintDocument
        clinic={baseClinic}
        patient={basePatient}
        note={makeNote()}
        payload={payload}
        therapist={baseTherapist}
      />
    );
    const objectiveSec = document.querySelector('[data-print-section="objective"]') as HTMLElement;
    expect(objectiveSec.textContent).toContain('Movement faults');
    expect(objectiveSec.textContent).toContain('Step-down: R dynamic knee valgus, trunk lean');
  });
});
