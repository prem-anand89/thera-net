// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { readFm } from '@/domain/fm/fmPayload';
import { AssessmentUndoProvider } from '../AssessmentRefinements';
import { FmMoVeListCard } from './FmMoVeListCard';
import { FmWorkspace } from './FmWorkspace';

afterEach(cleanup);

function Harness({
  initial,
  earlier,
}: {
  initial: AssessmentPayloadV14;
  earlier?: Parameters<typeof FmMoVeListCard>[0]['earlier'];
}) {
  const [payload, setPayload] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <FmMoVeListCard payload={payload} onChange={(u) => setPayload(u)} readOnly={false} earlier={earlier} />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}

const fmOf = () =>
  readFm(JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14);

describe('FM Card 3 — MoVe list before the grid', () => {
  it('shows Objective chip, adds row with empty Pre, and Suggest: Re sets plane to Re', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      complaintAreas: ['knee'],
      anatomicalRegion: 'Knee',
      side: 'Right',
      painProfile: { nrs: { current: 6 }, aggravating: [], easing: [] },
    };
    p.objective.rom = [{ movement: 'Knee flexion', region: 'Knee', side: 'R', painful: true, unit: 'deg' }];

    render(<Harness initial={p} />);
    expect(screen.getByText('From Objective:')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '+ Knee flexion R' }));

    const pre = screen.getByLabelText('GE Knee flexion pre pain') as HTMLInputElement;
    expect(pre.value).toBe(''); // Pre starts empty, never pre-filled from VRS

    fireEvent.click(screen.getByRole('button', { name: 'Suggest: Re' }));
    expect(fmOf()?.moVe?.[0]).toEqual({
      segment: 'GE',
      side: 'Right',
      movement: 'Knee flexion',
      plane: 'Re',
    });

    fireEvent.change(pre, { target: { value: '6' } });
    expect(fmOf()?.moVe?.[0].pre).toBe(6);
  });

  it('offers "+ Add all N" from last visit and removes with Undo', () => {
    const p = emptyPayloadV14();
    const earlier = [
      {
        date: '2026-11-20',
        kind: 'assessment' as const,
        fm: {
          version: '1.0' as const,
          moVe: [
            { segment: 'GE' as const, side: 'Right' as const, movement: 'Squat' },
            { segment: 'GE' as const, side: 'Right' as const, movement: 'Stairs' },
          ],
        },
      },
    ];
    render(<Harness initial={p} earlier={earlier} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add all 2' }));
    expect(fmOf()?.moVe).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove GE Squat' }));
    expect(fmOf()?.moVe).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(fmOf()?.moVe).toHaveLength(2);
  });

  it('FmWorkspace jump bar lists "3 MoVe" in the 6-card order and sticks to the top', () => {
    const { unmount } = render(
      <AssessmentUndoProvider>
        <FmWorkspace payload={emptyPayloadV14()} onChange={() => {}} readOnly={false} visitKind="assessment" />
      </AssessmentUndoProvider>,
    );
    const nav = screen.getByRole('navigation', { name: 'Jump to FM card' });
    expect(nav.className).toContain('sticky');
    expect(nav.className).toContain('top-[calc(');
    expect(Array.from(nav.querySelectorAll('a')).map((a) => a.textContent)).toEqual([
      '1 Segments',
      '2 History',
      '3 MoVe',
      '4 Grid',
      '5 Sequence',
      '6 Re-check',
    ]);
    unmount();

    render(
      <AssessmentUndoProvider>
        <FmWorkspace payload={emptyPayloadV14()} onChange={() => {}} readOnly={false} visitKind="session" />
      </AssessmentUndoProvider>,
    );
    const sessionNav = screen.getByRole('navigation', { name: 'Jump to FM card' });
    expect(sessionNav.className).toContain('sticky');
    expect(sessionNav.className).toContain('top-0');
  });
});
