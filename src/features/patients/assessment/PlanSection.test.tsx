// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { PORT_DEVIATIONS } from '@/domain/assessment/golden/deviations';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { planSentence } from '@/domain/assessment/sentences/plan';
import { PlanSection } from './PlanSection';

afterEach(cleanup);

function Harness({ initial }: { initial?: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <div>
      <PlanSection
        payload={payload}
        onChange={(updater) => setPayload(updater)}
        readOnly={false}
      />
      <output data-testid="plan-fold">{planSentence(payload, 'fold')}</output>
      <output data-testid="plan-print">{planSentence(payload, 'print')}</output>
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </div>
  );
}

describe('PlanSection (P3 slice 4)', { timeout: 60_000 }, () => {
  it('rebuilds golden Case L Plan through the UI and matches fold and print through PORT_DEVIATIONS', () => {
    const expectedL = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/L-full-record.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-plan-goals': { fold: string; print: string } } } };

    render(<Harness />);

    // Fast goal + expand Goal detail
    fireEvent.change(screen.getByLabelText('What should the patient be able to do?'), {
      target: { value: 'Walk 30 minutes without pain' },
    });
    fireEvent.click(screen.getByRole('button', { name: '+ Goal detail & more goals' }));
    fireEvent.change(screen.getByLabelText('Goal 1 baseline'), { target: { value: 'NPRS 5/10' } });
    fireEvent.change(screen.getByLabelText('Goal 1 target'), { target: { value: 'NPRS 2/10' } });
    fireEvent.change(screen.getByLabelText('Goal 1 target date'), {
      target: { value: '2027-01-15' },
    });

    // Phase: Subacute, Visits 2×/wk for 6 wks, Next review 2026-12-10
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Rehab phase' })).getByRole('button', {
        name: 'Subacute',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: '2×/wk' }));
    fireEvent.click(screen.getByRole('button', { name: '6 wks' }));
    fireEvent.change(screen.getByLabelText('Next review date'), {
      target: { value: '2026-12-10' },
    });

    // HEP: Quad sets 3×10 Daily, cue "Keep knee straight"
    fireEvent.click(screen.getByRole('button', { name: '+ Home exercises' }));
    fireEvent.change(screen.getByLabelText('Exercise 1 name'), { target: { value: 'Quad sets' } });
    fireEvent.change(screen.getByLabelText('Exercise 1 sets'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Exercise 1 reps'), { target: { value: '10' } });
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Exercise 1 frequency' })).getByRole('button', {
        name: 'Daily',
      }),
    );
    fireEvent.change(screen.getByLabelText('Exercise 1 cue'), {
      target: { value: 'Keep knee straight' },
    });

    // Criteria & next steps
    fireEvent.click(screen.getByRole('button', { name: '+ Criteria & next steps' }));
    fireEvent.change(screen.getByLabelText('Criteria & next steps'), {
      target: { value: 'Progress to stairs when walking 30 min with pain <=2/10' },
    });

    // Education: Load progression, HEP
    fireEvent.click(screen.getByRole('button', { name: '+ Education' }));
    const eduGroup = screen.getByRole('group', { name: 'Patient education' });
    fireEvent.click(within(eduGroup).getByRole('button', { name: 'Load progression' }));
    fireEvent.click(within(eduGroup).getByRole('button', { name: 'HEP' }));

    // Next-visit memo
    fireEvent.click(screen.getByRole('button', { name: '+ Next-visit memo' }));
    fireEvent.change(screen.getByLabelText('Next-visit memo'), {
      target: { value: 'Re-check knee flexion ROM and GP feedback' },
    });

    const wantFold =
      PORT_DEVIATIONS['L|sec-plan-goals|fold'] ??
      expectedL.export.sections['sec-plan-goals'].fold;
    const wantPrint =
      PORT_DEVIATIONS['L|sec-plan-goals|print'] ??
      expectedL.export.sections['sec-plan-goals'].print;

    expect(screen.getByTestId('plan-fold').textContent).toBe(wantFold);
    expect(screen.getByTestId('plan-print').textContent).toBe(wantPrint);
  });

  it('rebuilds golden Case A Plan through the UI using the one-line fast goal', () => {
    const expectedA = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/A-knee-pain.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-plan-goals': { fold: string; print: string } } } };

    render(<Harness />);

    fireEvent.change(screen.getByLabelText('What should the patient be able to do?'), {
      target: { value: 'Return to 5 km runs' },
    });

    expect(screen.getByTestId('plan-fold').textContent).toBe(
      expectedA.export.sections['sec-plan-goals'].fold,
    );
    expect(screen.getByTestId('plan-print').textContent).toBe(
      expectedA.export.sections['sec-plan-goals'].print,
    );
  });

  it('rebuilds golden Case M Plan (Discharge with reason + Revised Long-term goal with reason)', () => {
    const expectedM = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/M-alternate-paths.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-plan-goals': { fold: string; print: string } } } };

    render(<Harness />);

    fireEvent.change(screen.getByLabelText('What should the patient be able to do?'), {
      target: { value: 'Reach overhead comfortably' },
    });
    fireEvent.click(screen.getByRole('button', { name: '+ Goal detail & more goals' }));
    fireEvent.change(screen.getByLabelText('Goal 1 term'), { target: { value: 'Long-term' } });
    fireEvent.change(screen.getByLabelText('Goal 1 status'), { target: { value: 'Revised' } });
    fireEvent.change(screen.getByLabelText('Goal 1 reason'), {
      target: { value: 'Target met early; moved to maintenance' },
    });

    // Phase: Discharge reveals Reason for discharge
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Rehab phase' })).getByRole('button', {
        name: 'Discharge',
      }),
    );
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Reason for discharge' })).getByRole('button', {
        name: 'Goals met',
      }),
    );

    expect(screen.getByTestId('plan-fold').textContent).toBe(
      expectedM.export.sections['sec-plan-goals'].fold,
    );
    expect(screen.getByTestId('plan-print').textContent).toBe(
      expectedM.export.sections['sec-plan-goals'].print,
    );
  });

  it('prints empty string when untouched, uses "RTS prep" with a space, and sets review date via +2 wks / +4 wks chips', () => {
    render(<Harness />);

    expect(screen.getByTestId('plan-fold').textContent).toBe('');
    expect(screen.getByTestId('plan-print').textContent).toBe('');

    // "+2 wks" sets an ISO date
    fireEvent.click(screen.getByRole('button', { name: '+2 wks' }));
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.plan.nextReview).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // "RTS prep" stored with a space
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Rehab phase' })).getByRole('button', {
        name: 'RTS prep',
      }),
    );
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.plan.phase).toBe('RTS prep');
  });
});
