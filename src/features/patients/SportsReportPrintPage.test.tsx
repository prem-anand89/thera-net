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
  audience: 'athlete', title: 'Phase 3 report', phase: 3, phaseName: 'Running and landing',
  header: { side: 'Right', surgeryDate: '2026-01-12', surgeryApproximate: false, weeks: 47, graft: 'Hamstring', kindLabel: 'ACL reconstruction', noteDate: '2026-12-10', lsiTarget: 90, steps: [{ phase: 1, name: 'Recovery', state: 'done' }, { phase: 2, name: 'Strength and control', state: 'done' }, { phase: 3, name: 'Running and landing', state: 'current' }, { phase: 4, name: 'Return to sport', state: 'upcoming' }, { phase: 5, name: 'Prevention', state: 'upcoming' }] },
  gates: [{ label: 'Quad LSI 70 to 80%', status: 'met', value: '83%' }, { label: 'Single hop', status: 'not_met', value: '85%' }],
  tests: [{ measureId: 'strength.quad', name: 'Quadriceps strength', unit: 'N', sides: 'bilateral', involved: 250, uninvolved: 300, lsi: 83.3, vsBaseline: 90, fatigued: false, date: '2026-12-10' }],
  questionnaires: [{ name: 'ACL-RSI', plainName: 'Confidence returning to sport (ACL-RSI)', score: 68, max: 100, band: 'moderate confidence', last: 54, change: 14 }],
  limits: 'No cutting until phase 4',
  clearance: { outcome: 'cleared_with_limits', level: 'sport', limits: 'no pivoting', date: '2026-12-10', by: 'Dr AK', at: '2026-12-10T09:00:00Z' },
  milestones: [{ kind: 'return_to_running', date: '2026-05-04', week: 16 }],
  next: ['Next phase check around 07/01/27'],
};
const doc = (r: PhaseReport) => render(<SportsReportDocument report={r} clinic={clinic} patient={patient} therapist={undefined} logoUrl={null} partnerLogoUrl={null} />);

describe('SportsReportDocument', () => {
  it('athlete: plain words, done and not yet, no table, no physio-only sections', () => {
    doc(base);
    expect(screen.getByTestId('report-header')).toHaveTextContent('Right knee · ACL reconstruction · Hamstring graft');
    expect(screen.getByTestId('report-header')).toHaveTextContent('47 weeks since surgery');
    const gates = screen.getByTestId('report-gates');
    expect(within(gates).getByText('Not yet')).toBeInTheDocument();
    expect(gates).toHaveTextContent('Single hop (now 85%)');
    expect(screen.queryByTestId('report-tests')).toBeNull();
    expect(screen.getByTestId('report-test-section')).toHaveTextContent('83%');
    expect(screen.getByTestId('report-questionnaires')).toHaveTextContent('Confidence returning to sport (ACL-RSI): 68 / 100 · moderate confidence · last 54 (+14)');
    expect(screen.getByTestId('report-clearance')).toHaveTextContent('Return to sport: Cleared with limits');
    expect(screen.getByTestId('report-clearance')).not.toHaveTextContent('confirmed by');
    expect(screen.queryByTestId('report-milestones')).toBeNull();
    expect(screen.getByTestId('report-next')).toHaveTextContent('Next phase check');
  });

  it('clinical: criteria list, results table with symmetry and baseline, who confirmed, milestones', () => {
    doc({ ...base, audience: 'clinical' });
    expect(screen.getByTestId('report-gates')).toHaveTextContent('Single hop');
    expect(screen.getByTestId('report-gates')).toHaveTextContent('Not met · 85%');
    const table = screen.getByTestId('report-tests');
    expect(table).toHaveTextContent('Quadriceps strength');
    expect(table).toHaveTextContent('250 N');
    expect(table).toHaveTextContent('83.3%');
    expect(table).toHaveTextContent('90%');
    expect(screen.getByTestId('report-clearance')).toHaveTextContent('confirmed by Dr AK');
    expect(screen.getByTestId('report-milestones')).toHaveTextContent('Return to running');
  });

  it('leaves out sections with nothing in them', () => {
    doc({ ...base, gates: [], tests: [], questionnaires: [], limits: null, clearance: undefined, milestones: [], next: [] });
    for (const id of ['report-gates', 'report-test-section', 'report-questionnaires', 'report-clearance', 'report-next']) expect(screen.queryByTestId(id)).toBeNull();
  });
});
