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
  isPhone = false,
}: {
  initial: AssessmentPayloadV14;
  earlier?: Parameters<typeof FmMoVeListCard>[0]['earlier'];
  isPhone?: boolean;
}) {
  const [payload, setPayload] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <FmMoVeListCard
        payload={payload}
        onChange={(u) => setPayload(u)}
        readOnly={false}
        earlier={earlier}
        isPhone={isPhone}
      />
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
    expect(screen.getByRole('columnheader', { name: 'Pain before (0–10)' })).toBeTruthy();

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

  it('editing segment, side, and name preserves plane, pre, and post, and blocks duplicates (C2)', () => {
    const p = emptyPayloadV14();
    p.modules = {
      fm: {
        version: '1.0',
        moVe: [
          { segment: 'GE', side: 'Right', movement: 'Squat', plane: 'Re', pre: 7, post: 3 },
          { segment: 'CX', side: 'Left', movement: 'Lunge', plane: 'An', pre: 4 },
        ],
      },
    };
    render(<Harness initial={p} />);

    // Change segment, side, and movement name on the first row
    fireEvent.change(screen.getByLabelText('GE Squat segment'), { target: { value: 'CX' } });
    fireEvent.change(screen.getByLabelText('CX Squat side'), { target: { value: 'Left' } });
    const nameInput = screen.getByLabelText('CX Squat name') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Deep squat' } });
    fireEvent.blur(nameInput);

    expect(fmOf()?.moVe?.[0]).toEqual({
      segment: 'CX',
      side: 'Left',
      movement: 'Deep squat',
      plane: 'Re',
      pre: 7,
      post: 3,
    });

    // Attempting to rename to collide with CX Left Lunge is blocked and reverts
    const renamed = screen.getByLabelText('CX Deep squat name') as HTMLInputElement;
    fireEvent.change(renamed, { target: { value: 'Lunge' } });
    fireEvent.blur(renamed);
    expect(screen.getByRole('status').textContent).toContain('already in the list');
    expect(fmOf()?.moVe?.[0].movement).toBe('Deep squat');
    expect(renamed.value).toBe('Deep squat');

    // Typing a typo and pressing Escape cancels without saving on the resulting blur
    renamed.focus();
    fireEvent.change(renamed, { target: { value: 'Typo' } });
    fireEvent.keyDown(renamed, { key: 'Escape' });
    expect(fmOf()?.moVe?.[0].movement).toBe('Deep squat');
    expect(renamed.value).toBe('Deep squat');
  });

  it('shows the derived Working hypothesis line under the MoVe table without saving it to FM (C3)', () => {
    const p = emptyPayloadV14();
    p.modules = {
      fm: {
        version: '1.0',
        moVe: [
          { segment: 'SC', side: 'Right', movement: 'Abduction', plane: 'La', pre: 7 },
          { segment: 'HU', side: 'Right', movement: 'Behind back', plane: 'Ir', pre: 4 },
        ],
      },
    };
    render(<Harness initial={p} />);
    const line = screen.getByTestId('fm-move-hypothesis');
    expect(line.className).toContain('max-w-[720px]');
    expect(screen.getByRole('table').className).toContain('table-fixed');
    expect(screen.getByRole('table').parentElement?.className).toContain('max-w-[720px]');
    expect(line.textContent).toContain('Working hypothesis');
    expect(line.textContent).toContain('Lateromotion (R)');
    expect(line.textContent).toContain('Palpate first');
    expect(line.textContent).toContain('La R');
    expect(line.textContent).toContain('Me R');
    expect(line.textContent).toContain('then Ir R');
    // Derived only — never mutates or saves to FM
    expect(fmOf()).toEqual(p.modules.fm);
  });

  it('"+ Add test" focuses the movement field and Enter adds it when non-blank; inline controls carry phone touch sizing', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['knee'], anatomicalRegion: 'Knee', side: 'Right' };
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add test' }));
    const moveInp = screen.getByLabelText('Test movement') as HTMLInputElement;
    expect(document.activeElement).toBe(moveInp);
    expect(moveInp.className).toContain('max-tab:h-10');

    // Blank Enter does nothing
    fireEvent.keyDown(moveInp, { key: 'Enter' });
    expect(fmOf()?.moVe).toBeUndefined();

    // Non-blank Enter adds the row and closes the form
    fireEvent.change(moveInp, { target: { value: 'Step down' } });
    fireEvent.keyDown(moveInp, { key: 'Enter' });
    expect(fmOf()?.moVe).toEqual([{ segment: 'GE', side: 'Right', movement: 'Step down' }]);
    expect(screen.queryByLabelText('Test movement')).toBeNull();
    expect(screen.getByLabelText('GE Step down segment').className).toContain('max-tab:h-10');
    expect(screen.getByLabelText('GE Step down name').className).toContain('max-tab:h-10');
  });

  it('phone layout renders one stacked block per test without a table or duplicate labels (N4)', () => {
    const p = emptyPayloadV14();
    p.modules = {
      fm: {
        version: '1.0',
        moVe: [
          { segment: 'SC', side: 'Right', movement: 'Abduction', pre: 6 },
          { segment: 'HU', side: 'Right', movement: 'Behind back', plane: 'Ir', pre: 3 },
        ],
      },
    };
    render(<Harness initial={p} isPhone />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getAllByTestId('fm-movelist-row')).toHaveLength(2);
    // Suggest chip, editing, duplicate blocking, and Undo all work with the same aria labels
    fireEvent.click(screen.getByRole('button', { name: 'Suggest: La' }));
    expect(fmOf()?.moVe?.[0].plane).toBe('La');
    fireEvent.change(screen.getByLabelText('SC Abduction pre pain'), { target: { value: '7' } });
    expect(fmOf()?.moVe?.[0].pre).toBe(7);
    fireEvent.change(screen.getByLabelText('SC Abduction segment'), { target: { value: 'HU' } });
    const nameInp = screen.getByLabelText('HU Abduction name') as HTMLInputElement;
    fireEvent.change(nameInp, { target: { value: 'Behind back' } });
    fireEvent.blur(nameInp);
    expect(screen.getByRole('status').textContent).toContain('already in the list');
    fireEvent.click(screen.getByRole('button', { name: 'Remove HU Abduction' }));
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
    const ws = screen.getByTestId('fm-workspace');
    expect(ws.className).not.toMatch(/(^|\s)border(\s|$)/);
    expect(ws.className).toContain('desktop:border');
    expect(screen.getByText("Test the movements you'll re-test after treatment — before palpation").className).toContain('hidden');
    expect(screen.getByText("Test the movements you'll re-test after treatment — before palpation").className).toContain('tab:inline');
    const nav = screen.getByRole('navigation', { name: 'Jump to FM card' });
    expect(nav.className).toContain('sticky');
    expect(nav.className).toContain('flex-nowrap');
    expect(nav.className).toContain('overflow-x-auto');
    expect(nav.className).toContain('top-[calc(');
    const links = Array.from(nav.querySelectorAll('a'));
    expect(links.every((a) => a.className.includes('shrink-0'))).toBe(true);
    expect(links.map((a) => a.textContent)).toEqual([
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

  it('shows a Both-sided row as Both and can set it back', () => {
    const p = emptyPayloadV14();
    p.modules = { fm: { version: '1.0', moVe: [{ segment: 'LU', side: 'Bilateral', movement: 'Forward bend' }] } };
    render(<Harness initial={p} />);
    const side = screen.getByLabelText('LU Forward bend side') as HTMLSelectElement;
    expect(side.value).toBe('Bilateral');
    fireEvent.change(side, { target: { value: 'Left' } });
    expect(fmOf()?.moVe?.[0].side).toBe('Left');
    fireEvent.change(screen.getByLabelText('LU Forward bend side'), { target: { value: 'Bilateral' } });
    expect(fmOf()?.moVe?.[0].side).toBe('Bilateral');
  });
});
