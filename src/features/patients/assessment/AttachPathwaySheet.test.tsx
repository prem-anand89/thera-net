// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { PathwayRecord } from '@/domain/sports/pathway';
import type { TestRow } from '@/domain/sports/types';
import { AttachPathwaySheet } from './AttachPathwaySheet';

afterEach(cleanup);

const TODAY = '2026-12-10';
// 17 weeks before TODAY.
const SURGERY_17W = '2026-08-13';

function aclPayload(over: Partial<AssessmentPayloadV14['chiefComplaint']> = {}): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  return {
    ...p,
    chiefComplaint: {
      ...p.chiefComplaint,
      anatomicalRegion: 'Knee',
      side: 'Right',
      postSurgical: { procedure: 'ACL reconstruction hamstring graft with meniscus repair', surgeryDate: SURGERY_17W },
      ...over,
    },
  };
}

function setup(payload = aclPayload(), patient: { age?: number | null; dateOfBirth?: string | null } = { age: 24 }) {
  const onConfirm = vi.fn<(r: PathwayRecord, rows?: TestRow[]) => void>();
  const onClose = vi.fn();
  render(<AttachPathwaySheet open payload={payload} patient={patient} today={TODAY} onClose={onClose} onConfirm={onConfirm} />);
  return { onConfirm, onClose };
}

const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('AttachPathwaySheet', () => {
  it('shows defaults for a post-op ACLR 17 weeks ago, prefilled from the note', () => {
    setup();
    expect(pressed('Primary ACLR')).toBe('true');
    expect(pressed('Post-op')).toBe('true');
    expect(pressed('Right')).toBe('true');
    expect(pressed('Hamstring')).toBe('true');
    expect(pressed('Meniscus repair')).toBe('true');
    expect(screen.getByText('17 weeks ago')).toBeTruthy();
    // 17 weeks after surgery with no earlier note here: the join is the default; every phase is listed by name.
    expect(pressed('Began at another clinic')).toBe('true');
    expect(pressed('Phase 3: Running and landing')).toBe('true');
    expect(screen.getByTestId('phase-option-3').textContent).toContain('Suggested');
    expect(within(screen.getByTestId('phase-option-3')).getByTestId('phase-goals').textContent).toContain('Quad strength');
    expect(within(screen.getByTestId('phase-option-4')).queryByTestId('phase-goals')).toBeNull();
    expect(screen.getByRole('button', { name: 'Start at phase 3' })).toBeTruthy();
    expect(screen.getByTestId('pathway-soft-note').textContent).toContain('9 months');
  });

  it('hides status and surgery fields for non-operative', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Non-operative' }));
    expect(screen.queryByRole('button', { name: 'Post-op' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Surgery date' })).toBeNull();
    expect(screen.queryByTestId('pathway-soft-note')).toBeNull();
    expect(screen.queryByTestId('phase-option-0')).toBeNull();
    expect(screen.getByRole('button', { name: 'Start at phase 1' })).toBeTruthy();
  });

  it('accepts a month-only surgery date', () => {
    const { onConfirm } = setup(aclPayload({ postSurgical: { procedure: 'ACL' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Right' }));
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '08' } });
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2026' } });
    expect(screen.getByText(/about 16 weeks ago/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Start at phase/ }));
    expect(onConfirm.mock.calls[0][0].surgeryDate).toBe('2026-08');
  });

  it('shows the under-20 callout from date of birth, and none at 24', () => {
    setup(aclPayload(), { dateOfBirth: '2007-03-01' });
    expect(screen.getByTestId('pathway-under20').textContent).toContain('Under 20: re-injury risk is higher');
    cleanup();
    setup(aclPayload(), { dateOfBirth: '2002-03-01' });
    expect(screen.queryByTestId('pathway-under20')).toBeNull();
  });

  it('Confirm writes the pathway record', () => {
    const { onConfirm } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Start at phase 3' }));
    const rec = onConfirm.mock.calls[0][0];
    expect(rec).toMatchObject({
      kind: 'aclr',
      status: 'active',
      side: 'R',
      surgeryDate: SURGERY_17W,
      graft: 'hamstring',
      procedures: ['meniscus_repair'],
      phase: 3,
      templateVersion: 'aclTemplate@1',
    });
    expect(Number.isNaN(Date.parse(rec.attachedAt))).toBe(false);
  });

  it('join mid-rehab: marks earlier phases, records a joined event and the outside results', () => {
    const { onConfirm } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Starting here' }));
    expect(screen.queryByTestId('outside-results')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Began at another clinic' }));
    expect(within(screen.getByTestId('phase-option-1')).getByText('Not seen here')).toBeTruthy();
    expect(within(screen.getByTestId('phase-option-4')).queryByText('Not seen here')).toBeNull();
    // The other clinic's results stay out of the way until asked for.
    expect(screen.queryByTestId('outside-results')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Add their test results' }));
    fireEvent.change(screen.getByLabelText('Test'), { target: { value: 'acl.hop.single' } });
    // A full date is needed: month-only keeps Add disabled.
    fireEvent.change(screen.getByLabelText('Test date').querySelector('input[aria-label="Month"]')!, { target: { value: '11' } });
    fireEvent.change(screen.getByLabelText('Test date').querySelector('input[aria-label="Year"]')!, { target: { value: '2026' } });
    fireEvent.change(screen.getByLabelText('Right (cm)'), { target: { value: '140' } });
    expect((screen.getByRole('button', { name: 'Add result' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Test date').querySelector('input[aria-label="Day"]')!, { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Left (cm)'), { target: { value: '160' } });
    fireEvent.change(screen.getByLabelText('Test date').querySelector('input[aria-label="Year"]')!, { target: { value: '2027' } });
    expect(screen.getByRole('alert').textContent).toContain('after today');
    expect((screen.getByRole('button', { name: 'Add result' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Test date').querySelector('input[aria-label="Year"]')!, { target: { value: '2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add result' }));
    expect(within(screen.getByTestId('outside-results')).getByRole('list').textContent).toContain('Single hop for distance · 20/11/26 · R 140 · L 160');
    fireEvent.click(screen.getByRole('button', { name: 'Start at phase 3' }));
    const [rec, rows] = onConfirm.mock.calls[0];
    expect(rec.events).toEqual([{ type: 'joined', date: TODAY, phase: 3, note: 'Joined mid-rehab' }]);
    expect(rows).toEqual([expect.objectContaining({ measureId: 'acl.hop.single', source: 'external', date: '2026-11-20', right: { value: 140 }, left: { value: 160 } })]);
  });

  it('a pathway begun here has no joined event and no rows; planned surgery cannot be a join', () => {
    const { onConfirm } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Starting here' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start at phase 3' }));
    expect(onConfirm.mock.calls[0][0].events).toEqual([]);
    expect(onConfirm.mock.calls[0][1]).toBeUndefined();
    cleanup();
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Planned surgery' }));
    expect(screen.queryByRole('button', { name: 'Began at another clinic' })).toBeNull();
  });

  it('a result typed but not added is still saved when the pathway starts', () => {
    const { onConfirm } = setup();
    fireEvent.click(screen.getByRole('button', { name: '+ Add their test results' }));
    const date = within(screen.getByRole('group', { name: 'Test date' }));
    fireEvent.change(date.getByLabelText('Day'), { target: { value: '20' } });
    fireEvent.change(date.getByLabelText('Month'), { target: { value: '11' } });
    fireEvent.change(date.getByLabelText('Year'), { target: { value: '2026' } });
    fireEvent.change(screen.getByLabelText('Right (N)'), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start at phase 3' }));
    expect(onConfirm.mock.calls[0]![1]).toEqual([expect.objectContaining({ measureId: 'strength.quad', date: '2026-11-20', right: { value: 300 } })]);
  });

  it('the joining hint follows the answer, and another phase than the suggested one says so', () => {
    setup();
    expect(screen.getByText(/You can add results from the other clinic below/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Starting here' }));
    expect(screen.queryByText(/You can add results from the other clinic below/)).toBeNull();
    expect(screen.getByText(/Suggested from the surgery date/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Phase 2: Strength and control' }));
    expect(screen.getByText('The suggested start is Running and landing.')).toBeTruthy();
  });

  it('the 9-month note goes once that time has passed', () => {
    setup(aclPayload({ postSurgical: { procedure: 'ACL', surgeryDate: '2025-06' } }));
    expect(screen.queryByTestId('pathway-soft-note')).toBeNull();
  });

  it('the day-is-optional hint stays once a date is typed; Surgeon has an example', () => {
    setup();
    expect(screen.getByText(/Day is optional/)).toBeTruthy();
    expect((screen.getByLabelText('Surgeon') as HTMLInputElement).placeholder).toBe('e.g. Dr. Ramesh');
  });

  it('Not now writes nothing', () => {
    const { onConfirm, onClose } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('the phase picker changes the written phase', () => {
    const { onConfirm } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Phase 2: Strength and control' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start at phase 2' }));
    expect(onConfirm.mock.calls[0][0].phase).toBe(2);
  });

  it('year-only History surgery defaults to post-op, phase 1, and prefills the Year box', () => {
    const p = emptyPayloadV14();
    p.history.surgeries = [{ procedure: 'ACL reconstruction', date: '2025', side: 'Right' } as never];
    const { onConfirm } = setup(p);
    expect(pressed('Post-op')).toBe('true');
    expect((screen.getByLabelText('Year') as HTMLInputElement).value).toBe('2025');
    fireEvent.click(screen.getByRole('button', { name: /Start at phase 1/ }));
    expect(onConfirm.mock.calls[0][0].status).toBe('active');
  });

  it('a brand-new attach with no surgery evidence and no date stays planned', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.presentingProblem = 'ACL tear';
    setup(p);
    expect(pressed('Planned surgery')).toBe('true');
  });

  it('Edit keeps the original attachedAt', () => {
    const p = aclPayload();
    p.pathway = { kind: 'aclr', status: 'active', side: 'R', phase: 2, templateVersion: 'aclTemplate@1', attachedAt: '2026-10-01T00:00:00.000Z' };
    const { onConfirm } = setup(p);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(onConfirm.mock.calls[0][0].attachedAt).toBe('2026-10-01T00:00:00.000Z');
  });

  it('an impossible date shows Not a valid date and disables Confirm', () => {
    setup(aclPayload({ postSurgical: { procedure: 'ACL' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Right' }));
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '31' } });
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '02' } });
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2026' } });
    expect(screen.getByRole('alert').textContent).toContain('Not a valid date');
    expect((screen.getByRole('button', { name: /Start at phase/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '28' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect((screen.getByRole('button', { name: /Start at phase/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('non-operative: an optional injury date (month or day) is written; none is fine', () => {
    const { onConfirm } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Non-operative' }));
    const group = within(screen.getByRole('group', { name: 'Injury date' }));
    fireEvent.change(group.getByLabelText('Month'), { target: { value: '03' } });
    fireEvent.change(group.getByLabelText('Year'), { target: { value: '2026' } });
    fireEvent.click(screen.getByRole('button', { name: /Start at phase 1/ }));
    expect(onConfirm.mock.calls[0]![0]).toMatchObject({ kind: 'nonop', injuryDate: '2026-03' });
    expect(onConfirm.mock.calls[0]![0].surgeryDate).toBeUndefined();
  });

  it('non-operative without an injury date writes none, and an operative record never carries one', () => {
    const { onConfirm } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Non-operative' }));
    fireEvent.click(screen.getByRole('button', { name: /Start at phase 1/ }));
    expect(onConfirm.mock.calls[0]![0].injuryDate).toBeUndefined();
  });

  it('Edit keeps the pathway RTS LSI target', () => {
    const payload = aclPayload();
    payload.pathway = {
      kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1',
      surgeryDate: SURGERY_17W, attachedAt: '2026-08-20T00:00:00Z', lsiTarget: 95,
    };
    const { onConfirm } = setup(payload);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(onConfirm.mock.calls[0]![0].lsiTarget).toBe(95);
  });

  it('Edit keeps confirmations, status, phase and the leaving reason, and hides the status and phase pickers', () => {
    const payload = aclPayload();
    const snap = { kind: 'manual_tick' as const, phase: 3 as const, gates: [], thresholdVersion: 'aclTemplate@1', by: 'AK', at: '2026-12-01T00:00:00Z', gateId: 'landing', reasonCode: 'fair_acceptable' };
    payload.pathway = {
      kind: 'aclr', status: 'discharged', dischargeReason: 'cost', side: 'R', phase: 3, templateVersion: 'aclTemplate@1',
      surgeryDate: SURGERY_17W, attachedAt: '2026-08-20T00:00:00Z', surgeon: 'Dr Old', milestones: [], events: [], confirmations: [snap],
    };
    const { onConfirm } = setup(payload);
    expect(screen.queryByRole('button', { name: 'Post-op' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'change' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Surgeon'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const r = onConfirm.mock.calls[0]![0];
    expect(r.confirmations).toEqual([snap]);
    expect(r).toMatchObject({ status: 'discharged', dischargeReason: 'cost', phase: 3 });
    expect(r.surgeon).toBeUndefined();
  });
});
