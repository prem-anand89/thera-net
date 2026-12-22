// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Visit, VisitCredit, VisitItem } from '@/domain/types';
import { assistedVisitsFor } from './assistedVisits';
import { AssistedVisitRow, AssistedVisitTableRow, assistedShareText } from './AssistedVisitList';
import { DEFAULT_VISIT_COLUMN_PREFS } from '@/domain/types';
import { loadLedgerPrefs, saveLedgerPrefs } from './ledgerPrefs';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className }: { children: React.ReactNode; className?: string }) => <a className={className}>{children}</a>,
}));

afterEach(cleanup);

const nameOf = (id: string) => ({ prem: 'Dr Prem', ravi: 'Dr Ravi' })[id] ?? 'Therapist';
const visit = (id: string, therapistId: string, over: Partial<Visit> = {}): Visit =>
  ({ id, clinicId: 'c1', patientId: 'p1', therapistId, visitDate: '2026-06-10', actualBillPaise: 130000, deleted: false, ...over }) as Visit;
const line = (
  id: string,
  visitId: string,
  name: string,
  position: number,
  assistingTherapistId: string | null,
  deleted = false,
  share?: { therapistId: string; pct: number }
): VisitItem =>
  ({
    id,
    visitId,
    serviceName: name,
    position,
    assistingTherapistId,
    deleted,
    ...(share ? { sessionShareTherapistId: share.therapistId, sessionSharePct: share.pct } : {}),
  }) as VisitItem;
const credit = (visitId: string, therapistId: string, amountPaise: number): VisitCredit =>
  ({ id: `${visitId}-${therapistId}`, visitId, therapistId, amountPaise, deleted: false }) as VisitCredit;

const visits = [visit('v1', 'prem'), visit('v2', 'ravi'), visit('v3', 'prem')];
const items = [
  line('l1', 'v1', 'Assessment', 0, null),
  line('l2', 'v1', 'Dry needling', 1, 'ravi'),
  line('l3', 'v2', 'Own visit', 0, null),
  line('l4', 'v3', 'Taping', 0, 'ravi', true), // deleted line: not assisted
];
const credits = [credit('v1', 'prem', 86700), credit('v1', 'ravi', 43300)];

describe('assistedVisitsFor', () => {
  it('assisted row shows only the assistant\'s share', () => {
    const rows = assistedVisitsFor('ravi', visits, items, credits, nameOf, true);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      visitId: 'v1',
      services: ['Dry needling'],
      primaryName: 'Dr Prem',
      sharePaise: 43300,
    });
    // The whole bill and the primary's share are not part of what the assistant is given.
    expect(JSON.stringify(rows[0])).not.toContain('130000');
    expect(JSON.stringify(rows[0])).not.toContain('86700');
  });

  it('split off shows revenue not shared', () => {
    const rows = assistedVisitsFor('ravi', visits, items, credits, nameOf, false);
    expect(rows[0].sharePaise).toBeNull();
    expect(assistedShareText(rows[0].sharePaise)).toBe('revenue not shared');
  });

  it('a visit with no share row for the assistant shows revenue not shared; the primary never sees their own visit as assisted', () => {
    expect(assistedVisitsFor('ravi', visits, items, [], nameOf, true)[0].sharePaise).toBeNull();
    expect(assistedVisitsFor('prem', visits, items, credits, nameOf, true)).toEqual([]);
  });

  it('an assisted row carries no bill, so nothing in it can feed dues or totals', () => {
    const assisted = assistedVisitsFor('ravi', visits, items, credits, nameOf, true);
    expect(assisted.map((a) => a.visitId)).not.toContain('v2');
    expect(Object.keys(assisted[0])).not.toContain('billPaise');
  });
});

describe('AssistedVisitRow & AssistedVisitTableRow (Brief B)', () => {
  it('renders a services row with Assisted · <service>, ShareRing, with <primary>, Credit ₹N, and no pronouns or actions', () => {
    const rows = assistedVisitsFor('ravi', visits, items, credits, nameOf, true);
    render(<AssistedVisitRow visit={rows[0]!} patientName="Asha" ringColor="#2563eb" />);
    expect(screen.getByText('Asha')).toBeInTheDocument();
    expect(screen.getByText('Assisted')).toBeInTheDocument();
    expect(screen.getByText('Assisted · Dry needling')).toBeInTheDocument();
    expect(screen.getByText('with Dr Prem')).toBeInTheDocument();
    expect(screen.getByText('Credit ₹433')).toBeInTheDocument();
    expect(screen.getByTestId('assisted-row-v1').querySelectorAll('svg circle')).toHaveLength(2);
    // No pronouns, no schedule note, no Collect/note/edit buttons.
    expect(screen.queryByText(/Your share/i)).toBeNull();
    expect(screen.queryByText(/Dr Ravi's share/i)).toBeNull();
    expect(screen.queryByText(/Not on your schedule/i)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/collect/i)).toBeNull();
  });

  it('renders a helped row with service name + Assisted · pct% and fills ShareRing to pct', () => {
    const v = [visit('v1', 'prem')];
    const li = [line('a', 'v1', 'Exercise Therapy', 0, null, false, { therapistId: 'ravi', pct: 30 })];
    const c = [credit('v1', 'ravi', 30000)];
    const rows = assistedVisitsFor('ravi', v, li, c, nameOf, true);
    render(<AssistedVisitRow visit={rows[0]!} patientName="Aaron" ringColor="#0f766e" />);
    expect(screen.getByText('Exercise Therapy · Assisted · 30%')).toBeInTheDocument();
    expect(screen.getByText('with Dr Prem')).toBeInTheDocument();
    expect(screen.getByText('Credit ₹300')).toBeInTheDocument();
  });

  it('renders AssistedVisitTableRow with Bill —, Status Assisted, and no buttons', () => {
    const rows = assistedVisitsFor('ravi', visits, items, credits, nameOf, true);
    render(
      <table>
        <tbody>
          <AssistedVisitTableRow
            visit={rows[0]!}
            patientName="Asha"
            ringColor="#2563eb"
            showDate
            showPatient
            columnPrefs={DEFAULT_VISIT_COLUMN_PREFS}
            hasSelection={false}
            showActionsColumn
          />
        </tbody>
      </table>
    );
    const tr = screen.getByTestId('assisted-table-row-v1');
    const cells = Array.from(tr.querySelectorAll('td')).map((c) => c.textContent?.trim());
    // Bill column is — and Status column is Assisted.
    expect(cells).toContain('—');
    expect(cells).toContain('Assisted');
    expect(tr.textContent).toContain('Assisted · Dry needling');
    expect(tr.textContent).toContain('Credit ₹433');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('ledgerPrefs remembers showAssisted preference', () => {
    saveLedgerPrefs('c-test', { showAssisted: false });
    expect(loadLedgerPrefs('c-test').showAssisted).toBe(false);
    saveLedgerPrefs('c-test', { showAssisted: true });
    expect(loadLedgerPrefs('c-test').showAssisted).toBe(true);
  });
});

describe('assistedVisitsFor: percentage helpers (the one Share control)', () => {
  const v = [visit('v1', 'prem'), visit('v2', 'prem'), visit('v3', 'ravi')];
  const li = [
    line('a', 'v1', 'Exercise Therapy', 0, null, false, { therapistId: 'ravi', pct: 30 }),
    line('b', 'v2', 'Dry needling', 0, 'ravi'),
    line('c', 'v3', 'Own visit', 0, null, false, { therapistId: 'prem', pct: 20 }),
  ];

  it('a colleague who holds a percentage of a line someone else delivered gets an assisted row marked "helped"', () => {
    const rows = assistedVisitsFor('ravi', v, li, [], nameOf, true);
    const v1 = rows.find((r) => r.visitId === 'v1')!;
    expect(v1.services).toEqual([]);
    expect(v1.helped).toEqual([{ service: 'Exercise Therapy', pct: 30 }]);
    expect(v1.primaryName).toBe('Dr Prem');
  });

  it('a colleague who did a line is "did", with nothing in helped', () => {
    const row = assistedVisitsFor('ravi', v, li, [], nameOf, true).find((r) => r.visitId === 'v2')!;
    expect(row.services).toEqual(['Dry needling']);
    expect(row.helped).toEqual([]);
  });

  it('the percentage holder on someone else\'s visit shows there; the visit\'s own therapist never sees it as assisted', () => {
    expect(assistedVisitsFor('prem', v, li, [], nameOf, true).map((r) => r.visitId)).toEqual(['v3']);
    expect(assistedVisitsFor('ravi', v, li, [], nameOf, true).map((r) => r.visitId).sort()).toEqual(['v1', 'v2']);
  });

  it('a deleted line does not make an assisted row, and no bill amount is carried', () => {
    const rows = assistedVisitsFor('ravi', v, [line('a', 'v1', 'Exercise Therapy', 0, null, true, { therapistId: 'ravi', pct: 30 })], [], nameOf, true);
    expect(rows).toEqual([]);
    expect(JSON.stringify(assistedVisitsFor('ravi', v, li, [], nameOf, true))).not.toContain('130000');
  });
});
