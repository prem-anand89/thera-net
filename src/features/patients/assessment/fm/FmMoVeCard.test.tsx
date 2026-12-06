// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { recheckOrder } from '@/domain/fm/fmGrid';
import { readFm, withFm } from '@/domain/fm/fmPayload';
import { fmPrintBlock } from '@/domain/fm/fmPrint';
import { AssessmentUndoProvider } from '../AssessmentRefinements';
import { FmMoVeCard } from './FmMoVeCard';

afterEach(cleanup);

function Harness({
  initial,
  readOnly = false,
  isPhone = false,
}: {
  initial: AssessmentPayloadV14;
  readOnly?: boolean;
  isPhone?: boolean;
}) {
  const [payload, setPayload] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <FmMoVeCard payload={payload} onChange={(u) => setPayload(u)} readOnly={readOnly} isPhone={isPhone} />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}

const payloadOf = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;

describe('FM Card 6 — Re-check', () => {
  it('recheckOrder puts sequence points first, then remaining treated points in grid order', () => {
    const ordered = recheckOrder({
      version: '1.0',
      sequence: [
        { segment: 'TA', side: 'Right', plane: 'La' },
        { segment: 'GE', side: 'Right', plane: 'La' },
      ],
      cells: [
        { segment: 'GE', side: 'Right', plane: 'La', grade: '2', treated: true },
        { segment: 'TA', side: 'Right', plane: 'La', grade: '3', treated: true },
        { segment: 'CX', side: 'Right', plane: 'La', grade: '2', treated: true },
      ],
    });
    expect(ordered.map((c) => c.segment)).toEqual(['TA', 'GE', 'CX']);
  });

  it('fmPrintBlock returns a block when only notes or reasoning exist', () => {
    expect(fmPrintBlock({ version: '1.0', notes: 'Ice' })).not.toBeNull();
    expect(fmPrintBlock({ version: '1.0', reasoning: { tags: ['Density chain'] } })).not.toBeNull();
    expect(fmPrintBlock({ version: '1.0', postVrs: 2, sinceLast: 'Better' }, 4)).toMatchObject({
      overallPain: '4 → 2',
      sinceLast: 'Better',
    });
    expect(fmPrintBlock({ version: '1.0', postVrs: 2 })).toMatchObject({
      overallPain: '2/10 after',
    });
  });

  it('renders Palpatory re-check before MoVe re-test, calculates Change, omits Intervention hint, and saves Overall pain & notes', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.painProfile = { nrs: { current: 5 }, aggravating: [], easing: [] };
    p.modules = {
      fm: {
        version: '1.0',
        sequence: [
          { segment: 'TA', side: 'Right', plane: 'La' },
          { segment: 'GE', side: 'Right', plane: 'La' },
        ],
        cells: [
          { segment: 'GE', side: 'Right', plane: 'La', grade: '2', treated: true },
          { segment: 'TA', side: 'Right', plane: 'La', grade: '3', treated: true },
        ],
        moVe: [{ segment: 'GE', side: 'Right', movement: 'Knee flexion', plane: 'Re', pre: 6 }],
      },
    };
    render(<Harness initial={p} />);

    // DOM order: Palpatory re-check comes before MoVe re-test
    const palpHeading = screen.getByText('Palpatory re-check');
    const moveHeading = screen.getByText('MoVe re-test');
    expect(Boolean(palpHeading.compareDocumentPosition(moveHeading) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);

    // Palpatory re-check items follow Card 5 sequence order: TA then GE
    const items = screen.getAllByTestId('fm-recheck-item');
    expect(items[0].textContent).toContain('TA');
    expect(items[1].textContent).toContain('GE');

    // Tapping after-grade writes cell.post and buttons carry phone touch sizing
    const afterBtn = within(items[0]).getByRole('button', { name: 'After 1' });
    expect(afterBtn.className).toContain('max-tab:h-10');
    expect(afterBtn.className).toContain('max-tab:w-10');
    fireEvent.click(afterBtn);
    expect(readFm(payloadOf())?.cells?.find((c) => c.segment === 'TA')?.post).toBe('1');

    // Typing Post 2 on Pre 6 shows −4, and desktop table uses fixed widths capped at 720px (N5)
    expect(screen.getByRole('table').className).toContain('table-fixed');
    expect(screen.getByRole('table').parentElement?.className).toContain('max-w-[720px]');
    fireEvent.change(screen.getByLabelText('GE Knee flexion post-treatment pain'), { target: { value: '2' } });
    expect(screen.getByTestId('fm-move-change').textContent).toBe('−4');

    // No internal plumbing hint
    expect(screen.queryByText(/same field as in Intervention/i)).toBeNull();

    // Response + Overall pain after sit together on the aligned footer row
    const footer = within(screen.getByTestId('fm-recheck-footer'));
    fireEvent.click(footer.getByRole('button', { name: 'Better' }));
    expect(payloadOf().treatment.session?.response).toBe('Better');
    fireEvent.change(footer.getByLabelText('Overall pain after'), { target: { value: '2' } });
    expect(readFm(payloadOf())?.postVrs).toBe(2);
    // The after score is read against today's pain, named, with no arrow
    expect(footer.getByTestId('fm-pain-before').textContent).toBe('was 5/10 before treatment today');

    // Notes behind quiet toggle on the same footer row
    expect(screen.queryByLabelText('FM notes')).toBeNull();
    fireEvent.click(footer.getByRole('button', { name: '+ Add aftercare / next-visit note' }));
    fireEvent.change(screen.getByLabelText('FM notes'), { target: { value: 'Hydrate well' } });
    expect(readFm(payloadOf())?.notes).toBe('Hydrate well');
  });

  it('phone layout renders stacked MoVe re-test blocks without a table or duplicate labels (N4)', () => {
    const p = emptyPayloadV14();
    p.modules = {
      fm: {
        version: '1.0',
        moVe: [{ segment: 'GE', side: 'Right', movement: 'Knee flexion', plane: 'Re', pre: 6 }],
      },
    };
    render(<Harness initial={p} isPhone />);
    expect(screen.queryByRole('table')).toBeNull();
    const row = screen.getByTestId('fm-move-row');
    expect(row.textContent).toContain('GE R · Re');
    expect(row.textContent).toContain('Knee flexion');
    expect(row.textContent).toContain('6 →');
    fireEvent.change(screen.getByLabelText('GE Knee flexion post-treatment pain'), { target: { value: '2' } });
    expect(screen.getByTestId('fm-move-change').textContent).toBe('−4');
  });

  it('offers symptom tests only when an Int row is present, suggested from testable triggers (C10)', () => {
    const base = emptyPayloadV14();
    base.chiefComplaint.painProfile = {
      nrs: { current: 5 },
      aggravating: [],
      easing: [],
      aggravatingNonMechanical: ['Deep breathing', 'After meals'],
    };

    // Without an Int row: no symptom tests block
    const { unmount } = render(<Harness initial={base} />);
    expect(screen.queryByTestId('fm-symptom-tests')).toBeNull();
    unmount();

    // With an Int row: offers testable trigger + quick picks, not non-testable triggers
    const withInt = withFm(base, {
      version: '1.0',
      segments: [{ segment: 'TH', role: 'Int' }],
    });
    render(<Harness initial={withInt} />);
    expect(screen.getByTestId('fm-symptom-tests')).toBeTruthy();
    expect(screen.getByRole('button', { name: '+ Deep breathing' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '+ After meals' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '+ Deep breathing' }));
    fireEvent.change(screen.getByLabelText('Deep breathing before'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('Deep breathing after'), { target: { value: '3' } });
    expect(screen.getByTestId('fm-symptom-test-change').textContent).toBe('−3');
  });

  it('shows palpation change summary once a treated point is re-graded (C10)', () => {
    const p = withFm(emptyPayloadV14(), {
      version: '1.0',
      cells: [
        { segment: 'GE', side: 'Right', plane: 'La', grade: '3', treated: true, post: '1' },
        { segment: 'CX', side: 'Right', plane: 'La', grade: '2', treated: true },
      ],
    });
    render(<Harness initial={p} />);
    expect(screen.getByTestId('fm-recheck-summary').textContent).toBe('1 of 2 re-graded · 1 eased');
  });
});
