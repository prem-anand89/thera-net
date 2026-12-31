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
  header: { side: 'Right', sideCode: 'R', surgeryDate: '2026-01-12', surgeryApproximate: false, weeks: 47, months: 10.9, graft: 'Hamstring', kindLabel: 'ACL reconstruction', noteDate: '2026-12-10', injuryDate: '2025-03', mechanism: 'Pivoting in football', lsiTarget: 90, steps: [{ phase: 1, name: 'Recovery', state: 'done' }, { phase: 2, name: 'Strength and control', state: 'done' }, { phase: 3, name: 'Running and landing', state: 'current' }, { phase: 4, name: 'Return to sport', state: 'upcoming' }, { phase: 5, name: 'Prevention', state: 'upcoming' }] },
  gates: [{ label: 'Quad LSI 70 to 80%', status: 'met', value: '83%' }, { label: 'Single hop', status: 'not_met', value: '85%' }],
  tests: [{ measureId: 'strength.quad', name: 'Quadriceps strength', unit: 'N', sides: 'bilateral', involved: 250, uninvolved: 300, trend: [76, 80, 83.3], lsi: 83.3, vsBaseline: 90, fatigued: false, date: '2026-12-10' }],
  earlier: ['Knee flexion range: 148 / 150 deg, 20 Jul 2026'],
  questionnaires: [{ name: 'ACL-RSI', reference: 'low below 56 · moderate 56–75 · good above 75', score: 68, max: 100, band: 'moderate confidence', last: 54, change: 14 }],
  limits: 'No cutting until phase 4',
  clearance: { outcome: 'cleared_with_limits', level: 'sport', limits: 'no pivoting', goalsOpen: 11, reasonCode: 'surgeon_agreed', date: '2026-12-10', by: 'Dr AK', at: '2026-12-10T09:00:00Z' },
  milestones: [{ kind: 'return_to_running', date: '2026-05-04', week: 16 }],
  next: ['Next phase check around 07/01/27'],
};
const doc = (r: PhaseReport, details = false) => render(<SportsReportDocument report={r} details={details} sport="Football · State" targetEvent="State league, 5 Dec 2026" clinic={clinic} patient={{ ...patient, sex: 'F', age: 21 } as Patient} therapist={undefined} logoUrl={null} partnerLogoUrl={null} />);

describe('SportsReportDocument', () => {
  it('one page in plain words: decision, surgery, results against the target, opinion, plan', () => {
    doc(base);
    const page = screen.getByTestId('sports-report-page');
    for (const x of ['Asha Rao', '21 · F', 'TN-001']) expect(page).toHaveTextContent(x);
    const top = screen.getByTestId('report-clearance');
    for (const x of ['Cleared with limits', 'No cutting until phase 4', '1 of 2 met, 11 goals not met (surgeon agreed)', 'Confirmed by Dr AK, 10 Dec 2026']) expect(top).toHaveTextContent(x);
    const history = screen.getByTestId('report-header');
    for (const x of ['ACL reconstruction, right knee, hamstring graft', '12 Jan 2026 · 47 weeks ago', 'Mar 2025 · Pivoting in football', 'Football · State · target: State league, 5 Dec 2026', 'Phase 3 of 5, running and landing']) expect(history).toHaveTextContent(x);
    const table = within(screen.getByTestId('report-results'));
    expect(table.getByText('Operated (R)')).toBeInTheDocument();
    expect(table.getByText('Quadriceps strength').closest('tr')!).toHaveTextContent('Quadriceps strength250 N300 N83.3%90% or moreBelow target');
    expect(table.getByText('Confidence to return (ACL-RSI)').closest('tr')!).toHaveTextContent('68 / 100Above 75Moderate confidence');
    expect(screen.getByTestId('report-impression')).toHaveTextContent('Strength is catching up.Prognosis: favorable');
    expect(screen.getByTestId('report-next')).toHaveTextContent('Still to meet: Single hop (now 85%)Next phase check');
    expect(screen.queryByTestId('report-details')).toBeNull();
    expect(page).not.toHaveTextContent('76 → 80');
  });

  it('every figure is still there with the details ticked', () => {
    doc(base, true);
    const more = within(screen.getByTestId('report-details'));
    expect(within(more.getByTestId('report-gates')).getByText('Single hop').closest('tr')!).toHaveTextContent('85%✗ Not met');
    for (const x of ['symmetry over time 76 → 80 → 83', '90% of the healthy baseline', '10 Dec 2026']) expect(more.getByTestId('report-tests')).toHaveTextContent(x);
    expect(more.getByTestId('report-earlier')).toHaveTextContent('Knee flexion range: 148 / 150 deg');
    for (const x of ['68 / 100', 'last 54', 'change +14', 'low below 56']) expect(more.getByTestId('report-questionnaires')).toHaveTextContent(x);
    expect(more.getByTestId('report-milestones')).toHaveTextContent('Return to running4 May 2026 (week 16)');
  });

  it('leaves out sections with nothing in them, and says the phase when nothing is decided', () => {
    doc({ ...base, impression: undefined, gates: [], tests: [], earlier: [], questionnaires: [], limits: null, clearance: undefined, milestones: [], next: [] }, true);
    for (const id of ['report-impression', 'report-gates', 'report-main', 'report-test-section', 'report-questionnaires', 'report-milestones', 'report-next']) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.getByTestId('report-clearance')).toHaveTextContent('Phase 3 of 5: Running and landing');
  });

  it('says "Injured", never "Operated", when there was no surgery', () => {
    const { surgeryDate: _s, graft: _g, ...header } = base.header;
    void _s;
    void _g;
    doc({ ...base, header: { ...header, weeks: null, kindLabel: 'Non-operative ACL', nonOperative: true } }, true);
    expect(screen.getByTestId('report-results')).toHaveTextContent('Injured (R)');
    expect(screen.getByTestId('report-basis')).toHaveTextContent('Symmetry is injured ÷ other');
    expect(screen.getByTestId('sports-report-page')).not.toHaveTextContent(/operated/i);
    expect(screen.getByTestId('report-header')).toHaveTextContent('No surgery');
  });
});
