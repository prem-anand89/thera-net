// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { PhaseReport } from '@/domain/sports/report';
import type { Clinic, Patient } from '@/domain/types';
import { SportsReportDocument } from './SportsReportPrintPage';

vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: unknown }) => <a>{children as never}</a> }));
afterEach(cleanup);

const clinic = { name: 'Clinic', tagline: '', address: '', phone: '', email: '', gstNo: '', hasPartner: false, partnerHospitalName: '' } as unknown as Clinic;
const patient = { id: 'p1', name: 'Asha Rao', mrno: 'TN-001' } as unknown as Patient;

const base: PhaseReport = {
  summaryLine: 'Phase 3 of 5 · 1 of 2 criteria met · Return to sport: cleared with limits',
  impression: { workingDiagnosis: 'ACL reconstruction, week 47', prognosis: 'Favorable', reasoning: 'Strength is catching up.' },
  title: 'Phase 3 report', phase: 3, phaseName: 'Running and landing',
  header: { side: 'Right', sideCode: 'R', surgeryDate: '2026-01-12', surgeryApproximate: false, weeks: 47, graft: 'Hamstring', kindLabel: 'ACL reconstruction', noteDate: '2026-12-10', injuryDate: '2025-03', mechanism: 'Pivoting in football', lsiTarget: 90, steps: [{ phase: 1, name: 'Recovery', state: 'done' }, { phase: 2, name: 'Strength and control', state: 'done' }, { phase: 3, name: 'Running and landing', state: 'current' }, { phase: 4, name: 'Return to sport', state: 'upcoming' }, { phase: 5, name: 'Prevention', state: 'upcoming' }] },
  gates: [{ label: 'Quad LSI 70 to 80%', status: 'met', value: '83%' }, { label: 'Single hop', status: 'not_met', value: '85%' }],
  tests: [{ measureId: 'strength.quad', name: 'Quadriceps strength', unit: 'N', sides: 'bilateral', involved: 250, uninvolved: 300, trend: [76, 80, 83.3], lsi: 83.3, vsBaseline: 90, fatigued: false, date: '2026-12-10' }],
  questionnaires: [{ name: 'ACL-RSI', reference: 'low below 56 · moderate 56–75 · good above 75', score: 68, max: 100, band: 'moderate confidence', last: 54, change: 14 }],
  limits: 'No cutting until phase 4',
  clearance: { outcome: 'cleared_with_limits', level: 'sport', limits: 'no pivoting', goalsOpen: 11, reasonCode: 'surgeon_agreed', date: '2026-12-10', by: 'Dr AK', at: '2026-12-10T09:00:00Z' },
  milestones: [{ kind: 'return_to_running', date: '2026-05-04', week: 16 }],
  next: ['Next phase check around 07/01/27'],
};
const doc = (r: PhaseReport) => render(<SportsReportDocument report={r} clinic={clinic} patient={patient} therapist={undefined} logoUrl={null} partnerLogoUrl={null} />);

describe('SportsReportDocument', () => {
  it('one clinical report: the operated side is named, criteria have their own result and status columns', () => {
    doc(base);
    expect(screen.getByTestId('report-header')).toHaveTextContent('Right knee (R) · ACL reconstruction · Hamstring graft');
    expect(screen.getByTestId('report-header')).toHaveTextContent('47 weeks since surgery');
    const gates = screen.getByTestId('report-gates');
    const hop = within(gates).getByText('Single hop').closest('tr')!;
    expect(within(hop).getByText('85%')).toBeInTheDocument();
    expect(within(hop).getByText('✗ Not met')).toBeInTheDocument();
    expect(within(gates).getByText('✓ Met')).toBeInTheDocument();
    const table = screen.getByTestId('report-tests');
    expect(table).toHaveTextContent('Operated (R)');
    expect(table).toHaveTextContent('Other (L)');
    expect(table).toHaveTextContent('Quadriceps strength');
    expect(table).toHaveTextContent('250 N');
    expect(table).toHaveTextContent('83.3% ▼');
    expect(table).toHaveTextContent('90%');
    expect(screen.getByTestId('report-summary-line')).toHaveTextContent('Phase 3 of 5 · 1 of 2 criteria met');
    expect(screen.getByTestId('report-injury')).toHaveTextContent('Injury Mar 2025 · Pivoting in football');
    expect(screen.getByTestId('report-impression')).toHaveTextContent('Working diagnosis: ACL reconstruction, week 47 · Prognosis: Favorable');
    expect(screen.getByTestId('report-trend')).toHaveTextContent('76 → 80 → 83');
    const q = screen.getByTestId('report-questionnaires');
    expect(q).toHaveTextContent('68 / 100');
    expect(q).toHaveTextContent('moderate confidence');
    expect(q).toHaveTextContent('+14');
    expect(screen.getByTestId('report-clearance')).toHaveTextContent('Return to sport: Cleared with limits');
    expect(screen.getByTestId('report-clearance')).toHaveTextContent('11 goals not met (surgeon agreed)');
    expect(screen.getByTestId('report-clearance')).toHaveTextContent('confirmed by Dr AK');
    expect(screen.getByTestId('report-milestones')).toHaveTextContent('Return to running');
    expect(screen.getByTestId('report-next')).toHaveTextContent('Next phase check');
    expect(screen.getByTestId('report-clearance').compareDocumentPosition(screen.getByTestId('report-gates')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('leaves out sections with nothing in them', () => {
    doc({ ...base, impression: undefined, gates: [], tests: [], questionnaires: [], limits: null, clearance: undefined, milestones: [], next: [] });
    for (const id of ['report-impression', 'report-gates', 'report-test-section', 'report-questionnaires', 'report-clearance', 'report-next']) expect(screen.queryByTestId(id)).toBeNull();
  });

  it('says "Injured", never "Operated", when there was no surgery', () => {
    const { surgeryDate: _s, graft: _g, ...header } = base.header;
    void _s;
    void _g;
    doc({ ...base, header: { ...header, weeks: null, kindLabel: 'Non-operative ACL', nonOperative: true } });
    expect(screen.getByTestId('report-tests')).toHaveTextContent('Injured (R)');
    expect(screen.getByTestId('report-basis')).toHaveTextContent('Symmetry is injured ÷ other');
    expect(screen.getByTestId('sports-report-page')).not.toHaveTextContent(/operated/i);
    expect(screen.getByTestId('report-header')).toHaveTextContent('No surgery');
  });
});
