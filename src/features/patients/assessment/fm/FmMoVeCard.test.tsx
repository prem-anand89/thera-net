// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { readFm } from '@/domain/fm/fmPayload';
import { AssessmentUndoProvider } from '../AssessmentRefinements';
import { FmMoVeCard } from './FmMoVeCard';

afterEach(cleanup);

function Harness({ initial, readOnly = false }: { initial: AssessmentPayloadV14; readOnly?: boolean }) {
  const [payload, setPayload] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <FmMoVeCard payload={payload} onChange={(u) => setPayload(u)} readOnly={readOnly} />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}
const read = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;

function ankle(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['ankle'], anatomicalRegion: 'Ankle / Foot', side: 'Right', primaryComplaint: ['Pain'], painProfile: { nrs: { current: 6 }, aggravating: [], easing: [] } };
  p.modules = {
    fm: {
      version: '1.0',
      segments: [{ segment: 'TA', side: 'Right', painful: ['Single-leg hop', 'Inversion'] }],
      cells: [{ segment: 'TA', side: 'Right', plane: 'La', grade: '3+', treated: true }, { segment: 'GE', side: 'Right', plane: 'La', grade: '2' }],
    },
  };
  return p;
}

describe('FM Card 5 — Mo/Ve & re-check', () => {
  it('Mo/Ve rows follow Card 1\'s painful movements with Pre = the VRS; typing Post shows the change', () => {
    render(<Harness initial={ankle()} />);
    const rows = screen.getAllByTestId('fm-move-row');
    expect(rows).toHaveLength(2);
    expect((within(rows[0]).getByLabelText('TA Single-leg hop pre-treatment pain') as HTMLInputElement).value).toBe('6');
    fireEvent.change(within(rows[0]).getByLabelText('TA Single-leg hop post-treatment pain'), { target: { value: '3' } });
    expect(within(screen.getAllByTestId('fm-move-row')[0]).getByTestId('fm-move-change').textContent).toBe('−3');
    expect(readFm(read())?.moVe).toEqual([{ segment: 'TA', side: 'Right', movement: 'Single-leg hop', pre: 6, post: 3 }]);
  });

  it('a movement of one\'s own can be added and removed with Undo', () => {
    render(<Harness initial={ankle()} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add movement' }));
    fireEvent.change(screen.getByLabelText('Movement'), { target: { value: 'Calf raise' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getAllByTestId('fm-move-row')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Remove TA Calf raise' }));
    expect(screen.getAllByTestId('fm-move-row')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getAllByTestId('fm-move-row')).toHaveLength(3);
  });

  it('re-check lists the treated points; an after-grade is set on the grid cell itself and can be toggled off', () => {
    render(<Harness initial={ankle()} />);
    expect(screen.getByTestId('fm-recheck-count').textContent).toBe('1 point treated');
    const item = screen.getByTestId('fm-recheck-item');
    fireEvent.click(within(item).getByRole('button', { name: 'After 2' }));
    expect(readFm(read())?.cells?.find((c) => c.segment === 'TA')).toMatchObject({ grade: '3+', treated: true, post: '2' });
    fireEvent.click(within(screen.getByTestId('fm-recheck-item')).getByRole('button', { name: 'After 2' }));
    expect(readFm(read())?.cells?.find((c) => c.segment === 'TA')?.post).toBeUndefined();
  });

  it('response to treatment is Intervention\'s own whole-visit field', () => {
    render(<Harness initial={ankle()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Better' }));
    expect(read().treatment.session?.response).toBe('Better');
    fireEvent.click(screen.getByRole('button', { name: 'Better' }));
    expect(read().treatment.session).toBeUndefined();
  });

  it('empty states; read-only disables the inputs and hides the add control', () => {
    const { unmount } = render(<Harness initial={emptyPayloadV14()} />);
    expect(screen.getByTestId('fm-move-empty')).toBeTruthy();
    expect(screen.getByTestId('fm-recheck-empty')).toBeTruthy();
    unmount();
    render(<Harness initial={ankle()} readOnly />);
    expect(screen.queryByRole('button', { name: '+ Add movement' })).toBeNull();
    expect((screen.getByLabelText('TA Inversion post-treatment pain') as HTMLInputElement).disabled).toBe(true);
  });

  it('optional FM notes are saved and cleared with the text', () => {
    render(<Harness initial={ankle()} />);
    fireEvent.change(screen.getByLabelText('FM notes'), { target: { value: 'Ice if sore' } });
    expect(readFm(read())?.notes).toBe('Ice if sore');
    fireEvent.change(screen.getByLabelText('FM notes'), { target: { value: '' } });
    expect(readFm(read())?.notes).toBeUndefined();
  });

  it('groups Mo/Ve by plane pair and stores the pair on the row', () => {
    render(<Harness initial={ankle()} />);
    fireEvent.change(screen.getByLabelText('TA Inversion plane pair'), { target: { value: 'Re-La' } });
    expect(readFm(read())?.moVe).toEqual([{ segment: 'TA', side: 'Right', movement: 'Inversion', pair: 'Re-La' }]);
    const heads = screen.getAllByTestId('fm-move-pair-head').map((h) => h.textContent);
    expect(heads).toEqual(['Re-La', 'No plane pair']);
    expect(screen.getAllByTestId('fm-move-row')[0].textContent).toContain('Inversion');
  });
});
