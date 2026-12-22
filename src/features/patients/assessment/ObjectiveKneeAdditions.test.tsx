// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { readMeasure } from '@/domain/sports/readMeasure';
import { ObjectiveSection } from './ObjectiveSection';
import { AssessmentUndoProvider } from './AssessmentRefinements';

afterEach(cleanup);

function kneePayload(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = 'Knee';
  p.chiefComplaint.side = 'Right';
  return p;
}

function Harness({ initial }: { initial?: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? kneePayload());
  return (
    <AssessmentUndoProvider>
      <ObjectiveSection payload={payload} onChange={(u) => setPayload(u)} readOnly={false} />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}

function payloadOut(): AssessmentPayloadV14 {
  return JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
}

function noteOf(p: AssessmentPayloadV14) {
  return {
    id: 'n1',
    assessmentPayload: p as unknown as Record<string, unknown>,
    updatedAt: '2026-12-01T00:00:00Z',
  };
}

function press(label: string, name: string) {
  fireEvent.click(within(screen.getByRole('group', { name: label })).getByRole('button', { name }));
}

describe('Knee additions: special test grades', () => {
  it("Lachman's takes a graded result that also sets the binary result and reads as the grade", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: "+ Lachman's" }));
    press("Lachman's R grade", '2+');
    let p = payloadOut();
    expect(p.objective.specialTests).toEqual([
      { test: "Lachman's", side: 'R', result: 'Positive', grade: '2+', region: 'Knee' },
    ]);
    expect(readMeasure(noteOf(p), 'knee.lachman')!.grades).toEqual({ right: '2+' });
    press("Lachman's R grade", '0');
    p = payloadOut();
    expect(p.objective.specialTests?.[0]).toMatchObject({ result: 'Negative', grade: '0' });
    press("Lachman's R grade", '0');
    p = payloadOut();
    expect(p.objective.specialTests?.[0]?.grade).toBeUndefined();
    expect(p.objective.specialTests?.[0]?.result).toBe('Negative');
  });

  it('changing the binary result drops a stale grade; old binary-only rows still show and read', () => {
    const initial = kneePayload();
    initial.objective.specialTests = [{ test: "Lachman's", side: 'R', result: 'Positive' }];
    render(<Harness initial={initial} />);
    expect(
      within(screen.getByRole('group', { name: "Lachman's R grade" })).getByRole('button', { name: '1+' })
    ).toHaveAttribute('aria-pressed', 'false');
    expect(readMeasure(noteOf(initial), 'knee.lachman')!.grades).toEqual({ right: 'Positive' });
    press("Lachman's R grade", '3+');
    press("Lachman's R result", 'Equivocal');
    expect(payloadOut().objective.specialTests).toEqual([
      { test: "Lachman's", side: 'R', result: 'Equivocal', region: 'Knee' },
    ]);
  });

  it('pivot shift is an optional Knee special test with Glide / Clunk / Gross grades', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '+ Pivot shift' }));
    press('Pivot shift L grade', 'Clunk');
    const p = payloadOut();
    expect(p.objective.specialTests).toEqual([
      { test: 'Pivot shift', side: 'L', result: 'Positive', grade: 'Clunk', region: 'Knee' },
    ]);
    expect(readMeasure(noteOf(p), 'knee.pivotshift')!.grades).toEqual({ left: 'Clunk' });
  });

  it('other special tests have no grade group', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: "+ McMurray's" }));
    expect(screen.queryByRole('group', { name: "McMurray's R grade" })).toBeNull();
  });
});

describe('Knee additions: ROM card', () => {
  it('prone hang takes cm for both legs, has no Full / Passive controls and reads as cm', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '+ Prone hang (heel height)' }));
    expect(screen.queryByRole('button', { name: /Prone hang \(heel height\) R Full/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Prone hang \(heel height\) R Passive/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Prone hang (heel height) R heel height cm'), {
      target: { value: '3' },
    });
    fireEvent.change(screen.getByLabelText('Prone hang (heel height) L heel height cm'), {
      target: { value: '0.5' },
    });
    const p = payloadOut();
    expect(p.objective.rom).toEqual([
      expect.objectContaining({ movement: 'Prone hang (heel height)', side: 'R', active: 3, unit: 'cm' }),
      expect.objectContaining({ movement: 'Prone hang (heel height)', side: 'L', active: 0.5, unit: 'cm' }),
    ]);
    const r = readMeasure(noteOf(p), 'knee.ext.pronehang')!;
    expect(r.right?.value).toBe(3);
    expect(r.left?.value).toBe(0.5);
    expect(r.unit).toBe('cm');
    expect(readMeasure(noteOf(p), 'knee.ext.rom')).toBeNull();
  });

  it('extensor lag keeps degree entry and maps to the quad lag measure', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '+ Extensor lag' }));
    fireEvent.change(screen.getByLabelText('Extensor lag R active degrees'), { target: { value: '10' } });
    const p = payloadOut();
    expect(p.objective.rom?.[0]).toMatchObject({ movement: 'Extensor lag', side: 'R', active: 10, unit: 'deg' });
    expect(readMeasure(noteOf(p), 'knee.quadlag')!.right?.value).toBe(10);
  });
});

describe('Knee additions: effusion in the knee form', () => {
  it('a Knee form has an Effusion chip that opens the swelling block and writes swellingIncision.sweepTest', () => {
    render(<Harness />);
    expect(screen.queryByTestId('objective-block-swelling')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Effusion (sweep test)' }));
    const block = screen.getByTestId('objective-block-swelling');
    const group = within(block).getByRole('group', { name: 'Sweep test effusion grade' });
    for (const g of ['0', 'Trace', '1+', '2+', '3+']) {
      expect(within(group).getByRole('button', { name: g })).toBeTruthy();
    }
    fireEvent.click(within(group).getByRole('button', { name: 'Trace' }));
    const p = payloadOut();
    expect(p.objective.swellingIncision).toEqual({ sweepTest: 'Trace' });
    const r = readMeasure(noteOf(p), 'knee.effusion')!;
    expect(r.grade).toBe('Trace');
    expect(r.value).toBe(1);
  });

  it('a non-knee form has no Effusion chip', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Shoulder';
    render(<Harness initial={p} />);
    expect(screen.queryByRole('button', { name: 'Effusion (sweep test)' })).toBeNull();
  });
});
