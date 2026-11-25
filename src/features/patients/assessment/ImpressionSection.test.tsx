// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { chartLayers } from '@/domain/assessment/chartLayers';
import { PORT_DEVIATIONS } from '@/domain/assessment/golden/deviations';
import { keyFindings } from '@/domain/assessment/keyFindings';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { impressionSentence } from '@/domain/assessment/sentences/impression';
import { ImpressionSection } from './ImpressionSection';

afterEach(cleanup);

function Harness({
  initial,
  onJump,
}: {
  initial?: AssessmentPayloadV14;
  onJump?: (key: string) => void;
}) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <div>
      <ImpressionSection
        payload={payload}
        onChange={(updater) => setPayload(updater)}
        readOnly={false}
        onJump={onJump}
      />
      <output data-testid="imp-fold">{impressionSentence(payload, 'fold')}</output>
      <output data-testid="imp-print">{impressionSentence(payload, 'print')}</output>
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </div>
  );
}

describe('ImpressionSection (P3 slice 4)', { timeout: 60_000 }, () => {
  it('rebuilds golden Case L Impression through the UI and matches fold and print through PORT_DEVIATIONS', () => {
    const expectedL = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/L-full-record.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-clinical-impression': { fold: string; print: string } } } };

    render(<Harness />);

    fireEvent.change(screen.getByLabelText('Working diagnosis'), {
      target: { value: 'Medial compartment knee osteoarthritis' },
    });

    const irrGroup = screen.getByRole('group', { name: 'Irritability' });
    fireEvent.click(within(irrGroup).getByRole('button', { name: 'Moderate' }));

    const progGroup = screen.getByRole('group', { name: 'Prognosis' });
    fireEvent.click(within(progGroup).getByRole('button', { name: 'Favorable' }));

    fireEvent.click(screen.getByRole('button', { name: '+ Precautions' }));
    fireEvent.change(screen.getByLabelText(/Precautions \/ contraindications/), {
      target: { value: 'Avoid deep loaded flexion' },
    });

    fireEvent.click(screen.getByRole('button', { name: '+ Reasoning & differential' }));
    fireEvent.change(screen.getByLabelText('Reasoning & differential'), {
      target: {
        value: 'Joint-line tenderness and morning stiffness favour OA; night pain warrants GP review',
      },
    });

    const wantFold =
      PORT_DEVIATIONS['L|sec-clinical-impression|fold'] ??
      expectedL.export.sections['sec-clinical-impression'].fold;
    const wantPrint =
      PORT_DEVIATIONS['L|sec-clinical-impression|print'] ??
      expectedL.export.sections['sec-clinical-impression'].print;

    expect(screen.getByTestId('imp-fold').textContent).toBe(wantFold);
    expect(screen.getByTestId('imp-print').textContent).toBe(wantPrint);
  });

  it('rebuilds golden Case A Impression through the UI and matches fold and print', () => {
    const expectedA = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/A-knee-pain.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-clinical-impression': { fold: string; print: string } } } };

    render(<Harness />);

    fireEvent.change(screen.getByLabelText('Working diagnosis'), {
      target: { value: 'Patellofemoral pain' },
    });

    expect(screen.getByTestId('imp-fold').textContent).toBe(
      expectedA.export.sections['sec-clinical-impression'].fold,
    );
    expect(screen.getByTestId('imp-print').textContent).toBe(
      expectedA.export.sections['sec-clinical-impression'].print,
    );
  });

  it('prints empty string when untouched and displays read-only template badge when a template is set', () => {
    const { unmount } = render(<Harness />);
    expect(screen.getByTestId('imp-fold').textContent).toBe('');
    expect(screen.getByTestId('imp-print').textContent).toBe('');
    expect(screen.queryByTestId('impression-template-badge')).toBeNull();
    unmount();

    const withTpl = emptyPayloadV14();
    withTpl.template = { id: 'postop-tkr', version: 'mvp-1', source: 'auto' };
    render(<Harness initial={withTpl} />);

    expect(screen.getByTestId('impression-template-badge').textContent).toBe(
      'Post-op Total Knee Replacement (TKR)',
    );
    expect(screen.getByTestId('imp-print').textContent).toBe('');
  });

  it('shows the read-only Observed line only when posture items or movement faults exist, jumps to Objective on click, and excludes them from keyFindings and chartLayers (P3 slice 7)', () => {
    // Only non-posture observation -> Observed line stays hidden
    const onlyTissue = emptyPayloadV14();
    onlyTissue.objective.observation = [
      { finding: 'Joint effusion', grade: 'Moderate' },
      { finding: 'Bruising' },
    ];
    const { unmount } = render(<Harness initial={onlyTissue} />);
    expect(screen.queryByTestId('impression-observed')).toBeNull();
    unmount();

    // Posture + movement faults -> Observed line appears, jumps to objective, not in keyFindings or body chart
    const withObserved = emptyPayloadV14();
    withObserved.chiefComplaint.anatomicalRegion = 'Knee';
    withObserved.chiefComplaint.side = 'Right';
    withObserved.objective.observation = [{ finding: 'Left rib flare' }];
    withObserved.objective.functionalScreen = [
      {
        name: 'Single-leg squat',
        faults: [{ fault: 'Dynamic knee valgus', side: 'R' }, { fault: 'Trunk lean' }],
      },
      { name: 'Gait', faults: [{ fault: 'Antalgic' }] },
    ];
    const onJump = vi.fn();
    render(<Harness initial={withObserved} onJump={onJump} />);

    const observed = screen.getByTestId('impression-observed');
    expect(observed.textContent).toContain('Observed');
    expect(observed.textContent).toContain('Left rib flare');
    expect(observed.textContent).toContain(
      'single-leg squat: R dynamic knee valgus, trunk lean; gait: antalgic',
    );
    fireEvent.click(observed);
    expect(onJump).toHaveBeenCalledWith('objective');

    // Not added to key findings or body chart badges
    const kf = keyFindings(withObserved).filter((f) => f.kind !== 'subj');
    expect(kf).toEqual([]);
    const layers = chartLayers(withObserved, '2026-11-25');
    expect(layers.get('GE|Right')?.findings ?? []).toEqual([]);
  });
});
