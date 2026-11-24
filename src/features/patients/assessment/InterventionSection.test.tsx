// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { PORT_DEVIATIONS } from '@/domain/assessment/golden/deviations';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { interventionSentence } from '@/domain/assessment/sentences/intervention';
import { InterventionSection } from './InterventionSection';

afterEach(cleanup);

function Harness({ initial }: { initial?: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <div>
      <InterventionSection
        payload={payload}
        onChange={(updater) => setPayload(updater)}
        readOnly={false}
      />
      <output data-testid="tx-fold">{interventionSentence(payload, 'fold')}</output>
      <output data-testid="tx-print">{interventionSentence(payload, 'print')}</output>
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </div>
  );
}

describe('InterventionSection (P3 slice 4)', { timeout: 60_000 }, () => {
  it('rebuilds golden Case L Intervention through the UI and matches fold and print through PORT_DEVIATIONS', () => {
    const expectedL = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/L-full-record.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-intervention': { fold: string; print: string } } } };

    // Case L carries allergies, blood thinner, and implant from History & Safety
    const initial = emptyPayloadV14();
    initial.history.allergies = 'Adhesive / Tape, Penicillin';
    initial.screening.bloodThinner = { yes: true, details: 'Aspirin 75 mg' };
    initial.screening.implants = { yes: true, details: 'Dental implant' };

    render(<Harness initial={initial} />);

    // Risk line appears automatically, while untouched section still prints ''
    expect(screen.getByTestId('intervention-risk-line').textContent).toContain('Adhesive / Tape');
    expect(screen.getByTestId('tx-fold').textContent).toBe('');
    expect(screen.getByTestId('tx-print').textContent).toBe('');

    // Select Joint mobilisation + open "+ dose" -> Grade III, 5 mins, Better
    fireEvent.click(screen.getByRole('button', { name: 'Joint mobilisation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Joint mobilisation' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Joint mobilisation grade' })).getByRole('button', {
        name: 'III',
      }),
    );
    fireEvent.change(screen.getByLabelText('Joint mobilisation duration'), {
      target: { value: '5 mins' },
    });
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Joint mobilisation response' })).getByRole(
        'button',
        { name: 'Better' },
      ),
    );

    // Select Strengthening (general) without dose
    fireEvent.click(screen.getByRole('button', { name: 'Strengthening (general)' }));

    // Session-level response: Better
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Response to treatment' })).getByRole('button', {
        name: 'Better',
      }),
    );

    // Load management: WBAT + ROM limit 0–110° pain-free
    fireEvent.click(screen.getByRole('button', { name: '+ Load management' }));
    fireEvent.click(screen.getByRole('button', { name: 'WBAT' }));
    fireEvent.change(screen.getByLabelText('ROM limit'), {
      target: { value: '0–110° pain-free' },
    });

    const wantFold =
      PORT_DEVIATIONS['L|sec-intervention|fold'] ??
      expectedL.export.sections['sec-intervention'].fold;
    const wantPrint =
      PORT_DEVIATIONS['L|sec-intervention|print'] ??
      expectedL.export.sections['sec-intervention'].print;

    expect(screen.getByTestId('tx-fold').textContent).toBe(wantFold);
    expect(screen.getByTestId('tx-print').textContent).toBe(wantPrint);
  });

  it('rebuilds golden Case A Intervention through the UI and matches fold and print', () => {
    const expectedA = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/A-knee-pain.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-intervention': { fold: string; print: string } } } };

    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Strengthening (general)' }));

    expect(screen.getByTestId('tx-fold').textContent).toBe(
      expectedA.export.sections['sec-intervention'].fold,
    );
    expect(screen.getByTestId('tx-print').textContent).toBe(
      expectedA.export.sections['sec-intervention'].print,
    );
  });

  it('opens Load management automatically for post-op templates without auto-filling data, and prints empty when untouched', () => {
    const postOp = emptyPayloadV14();
    postOp.template = { id: 'postop-tkr', version: 'mvp-1', source: 'auto' };
    postOp.chiefComplaint.anatomicalRegion = 'Knee';

    render(<Harness initial={postOp} />);

    expect(screen.getByTestId('load-management-panel')).toBeTruthy();
    expect(screen.getByTestId('tx-fold').textContent).toBe('');
    expect(screen.getByTestId('tx-print').textContent).toBe('');

    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment).toEqual({});
  });
});
