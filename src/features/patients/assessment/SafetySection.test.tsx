// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { PORT_DEVIATIONS } from '@/domain/assessment/golden/deviations';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { SafetyHistory } from '@/domain/assessment/safetyHistory';
import { safetySentence } from '@/domain/assessment/sentences/safety';
import { SafetySection } from './SafetySection';

afterEach(cleanup);

function Harness({
  initial,
  patientSex,
  last,
  readOnly = false,
}: {
  readOnly?: boolean;
  initial?: AssessmentPayloadV14;
  patientSex?: 'M' | 'F' | 'Other' | null;
  last?: SafetyHistory;
}) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <div>
      <SafetySection
        payload={payload}
        onChange={(updater) => setPayload(updater)}
        readOnly={readOnly}
        patientSex={patientSex}
        last={last}
        consentDefaults={{ on: '2026-12-28', today: '2026-12-30', by: 'Dr First' }}
      />
      <output data-testid="sf-fold">{safetySentence(payload, 'fold')}</output>
      <output data-testid="sf-print">{safetySentence(payload, 'print')}</output>
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </div>
  );
}

// These tests drive the whole section through a golden case: slow by design, so a longer limit than the default 15 s.
describe('SafetySection (P3 slice 2)', { timeout: 60_000 }, () => {
  it('rebuilds golden Case L Safety through the UI and matches fold and print through PORT_DEVIATIONS', () => {
    const expectedL = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/L-full-record.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-safety-checkpoint': { fold: string; print: string } } } };

    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.chiefComplaint.side = 'Right';

    render(<Harness initial={initial} />);

    // Flag Constant or night pain -> Yes, then Mark the rest as No
    fireEvent.click(screen.getByRole('button', { name: 'Constant or night pain' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark the rest as No' }));

    // Disposition fields (optional, open automatically when a flag is Yes)
    const actionGroup = screen.getByRole('group', { name: 'Action taken' });
    fireEvent.click(within(actionGroup).getByRole('button', { name: 'GP / specialist' }));
    fireEvent.change(screen.getByLabelText(/What was found and done/), {
      target: { value: 'Night pain waking patient; GP notified and gentle ROM proceeded' },
    });
    fireEvent.change(screen.getByLabelText(/Patient advice/), {
      target: { value: 'Seek urgent review if fever or swelling develops' },
    });

    // Blood thinner Yes + details; Implants Yes + details
    const btGroup = screen.getByRole('group', { name: 'On blood thinner' });
    fireEvent.click(within(btGroup).getByRole('button', { name: 'Yes' }));
    fireEvent.change(screen.getByLabelText('Blood thinner details'), {
      target: { value: 'Aspirin 75 mg' },
    });

    const impGroup = screen.getByRole('group', { name: 'Implants or pacemaker' });
    fireEvent.click(within(impGroup).getByRole('button', { name: 'Yes' }));
    fireEvent.change(screen.getByLabelText('Implant or pacemaker details'), {
      target: { value: 'Dental implant' },
    });

    const wantFold =
      PORT_DEVIATIONS['L|sec-safety-checkpoint|fold'] ??
      expectedL.export.sections['sec-safety-checkpoint'].fold;
    const wantPrint =
      PORT_DEVIATIONS['L|sec-safety-checkpoint|print'] ??
      expectedL.export.sections['sec-safety-checkpoint'].print;

    expect(screen.getByTestId('sf-fold').textContent).toBe(wantFold);
    expect(screen.getByTestId('sf-print').textContent).toBe(wantPrint);
  });

  it('shows DVT and hides myelopathy for Knee; adds the five Headache pills for Head / Face Headache', () => {
    const knee = emptyPayloadV14();
    knee.chiefComplaint.anatomicalRegion = 'Knee';
    const { unmount } = render(<Harness initial={knee} />);

    expect(screen.getByRole('button', { name: 'Calf swelling (DVT)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clumsy hands / unsteady walking' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Thunderclap onset' })).toBeNull();
    unmount();

    const headache = emptyPayloadV14();
    headache.chiefComplaint.anatomicalRegion = 'Head / Face';
    headache.chiefComplaint.headFaceProblems = ['Headache'];
    render(<Harness initial={headache} />);

    expect(screen.getByRole('button', { name: 'Thunderclap onset' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New headache over 50' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fever / stiff neck / rash' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Vision loss / weakness / confusion' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Worse lying down / coughing / wakes me' }),
    ).toBeTruthy();
  });

  it('leaves screening.redFlags absent and prints empty string when untouched; gate toggles cleanly', () => {
    const knee = emptyPayloadV14();
    knee.chiefComplaint.anatomicalRegion = 'Knee';
    render(<Harness initial={knee} />);

    // Untouched: absent redFlags, empty sentence
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.screening.redFlags).toBeUndefined();
    expect(screen.getByTestId('sf-fold').textContent).toBe('');
    expect(screen.getByTestId('sf-print').textContent).toBe('');

    // Clicking the gate marks all 6 active Knee red flags No
    const gate = screen.getByRole('button', { name: /No red flags — reviewed with patient/ });
    fireEvent.click(gate);
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.screening.redFlagBulkNegative).toBe(true);
    expect(p.statements?.noRedFlagsReviewed).toBe(true);
    expect(Object.keys(p.screening.redFlags ?? {})).toHaveLength(6);
    expect(screen.getByTestId('sf-fold').textContent).toBe('No red flags, reviewed with patient.');

    // Clicking the gate again resets back to untouched/absent
    fireEvent.click(gate);
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.screening.redFlags).toBeUndefined();
    expect(p.screening.redFlagBulkNegative).toBeUndefined();
    expect(p.statements?.noRedFlagsReviewed).toBeUndefined();
    expect(screen.getByTestId('sf-fold').textContent).toBe('');
  });

  it('removes "+ Full Yes / No list", folds pills after the gate, and hides Pregnancy for male patients', () => {
    const knee = emptyPayloadV14();
    knee.chiefComplaint.anatomicalRegion = 'Knee';
    const { unmount } = render(<Harness initial={knee} patientSex="M" />);

    // "+ Full Yes / No list" is removed
    expect(screen.queryByRole('button', { name: /Full Yes \/ No list/i })).toBeNull();

    // Pregnancy is hidden when patientSex is 'M'
    const precRow = screen.getByTestId('safety-precautions-row');
    expect(within(precRow).getByRole('group', { name: 'On blood thinner' })).toBeTruthy();
    expect(within(precRow).getByRole('group', { name: 'Implants or pacemaker' })).toBeTruthy();
    expect(within(precRow).queryByRole('group', { name: 'Pregnancy status' })).toBeNull();

    // Clicking the gate folds the red-flag pills to one line; "Show red-flag pills" reopens them
    expect(screen.getByRole('group', { name: 'Red flags' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /No red flags — reviewed with patient/ }));
    expect(screen.queryByRole('group', { name: 'Red flags' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show red-flag pills' }));
    expect(screen.getByRole('group', { name: 'Red flags' })).toBeTruthy();
    unmount();

    // Female patient sees Pregnancy in the compact precautions row
    render(<Harness initial={knee} patientSex="F" />);
    expect(screen.getByRole('group', { name: 'Pregnancy status' })).toBeTruthy();
  });

  it('uses concern tone for Yes red flags, neutral for unanswered, clear for gate strip, and caution for precaution Yes', () => {
    const knee = emptyPayloadV14();
    knee.chiefComplaint.anatomicalRegion = 'Knee';
    render(<Harness initial={knee} patientSex="F" />);

    const nightPain = screen.getByRole('button', { name: 'Constant or night pain' });
    // Unanswered pill stays neutral (never red)
    expect(nightPain.getAttribute('data-tone')).toBeNull();
    expect(nightPain.className).not.toContain('--rust');

    // Flagging Yes applies concern tone
    fireEvent.click(nightPain);
    expect(nightPain.getAttribute('data-tone')).toBe('concern');
    expect(nightPain.className).toContain('--rust');

    // Unflagging and confirming gate applies clear tone on folded strip
    fireEvent.click(nightPain);
    fireEvent.click(screen.getByRole('button', { name: /No red flags — reviewed with patient/ }));
    expect(screen.getByTestId('safety-gate-bar').getAttribute('data-tone')).toBe('clear');
    expect(screen.getByTestId('safety-gate-bar').className).toContain('--moss');

    // Precaution Yes uses caution, No uses quiet
    const btGroup = screen.getByRole('group', { name: 'On blood thinner' });
    const btYes = within(btGroup).getByRole('button', { name: 'Yes' });
    fireEvent.click(btYes);
    expect(btYes.getAttribute('data-tone')).toBe('caution');
    expect(btYes.className).toContain('--amber');

    const impNo = within(screen.getByRole('group', { name: 'Implants or pacemaker' })).getByRole(
      'button',
      { name: 'No' },
    );
    fireEvent.click(impNo);
    expect(impNo.getAttribute('data-tone')).toBe('quiet');
  });

  it('renders Red flags and Precautions Blocks in order with no inner cards or paper panels (P3 slice 14)', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.chiefComplaint.systemicSymptoms = ['Fever'];
    const { container } = render(<Harness initial={initial} patientSex="F" />);

    // Open disposition by flagging a red flag
    fireEvent.click(screen.getByRole('button', { name: 'Constant or night pain' }));

    const blockTitles = Array.from(container.querySelectorAll('h3')).map((h) =>
      h.textContent?.trim(),
    );
    expect(blockTitles).toEqual(['Red flags', 'Precautions', 'Consent']);
    expect(container.querySelectorAll('[class*="rounded-xl border"]').length).toBe(0);
    const hasPaperPanel = Array.from(container.querySelectorAll('[class*="bg-[var(--paper)]"]')).some(
      (el) =>
        el.tagName !== 'BUTTON' &&
        el.className.split(/\s+/).some((cls) => cls.startsWith('bg-[var(--paper)]')),
    );
    expect(hasPaperPanel).toBe(false);
  });

  it('renders Action taken as wrapping ChipButton pills with deselect (Slice 2 R1)', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    render(<Harness initial={initial} patientSex="M" />);

    fireEvent.click(screen.getByRole('button', { name: 'Constant or night pain' }));
    const actionGroup = screen.getByRole('group', { name: 'Action taken' });
    expect(actionGroup.className).toContain('flex-wrap');
    expect(actionGroup.className).not.toContain('overflow-hidden rounded-lg border');

    const gpBtn = within(actionGroup).getByRole('button', { name: 'GP / specialist' });
    expect(gpBtn.className).toContain('rounded-full');
    fireEvent.click(gpBtn);
    expect(gpBtn.getAttribute('aria-pressed')).toBe('true');
    // Tapping again deselects
    fireEvent.click(gpBtn);
    expect(gpBtn.getAttribute('aria-pressed')).toBe('false');
  });

  it('combines Red-flag gate + pills in one flow without a separate Flags row and wraps Precautions inside a "Medical" FieldRow (Batch 2.6)', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    const { unmount } = render(<Harness initial={initial} patientSex="F" />);

    // No separate "Flags" FieldRow label; gate bar and red-flag pills share the same parent container
    expect(screen.queryByText('Flags')).toBeNull();
    const gateBar = screen.getByTestId('safety-gate-bar');
    const redFlagGroup = screen.getByRole('group', { name: 'Red flags' });
    expect(gateBar.parentElement).toBe(redFlagGroup.parentElement);

    // Precautions sit inside a "Medical" FieldRow with flex-wrap
    const precBlock = screen.getByTestId('safety-block-precautions');
    expect(within(precBlock).getByText('Medical')).toBeTruthy();
    const precRowF = screen.getByTestId('safety-precautions-row');
    expect(precRowF.className).toContain('tab:flex-wrap');
    expect(within(precRowF).getByRole('group', { name: 'Pregnancy status' })).toBeTruthy();
    unmount();

    // Pregnancy hidden for male patients
    render(<Harness initial={initial} patientSex="M" />);
    const precRowM = screen.getByTestId('safety-precautions-row');
    expect(within(precRowM).queryByRole('group', { name: 'Pregnancy status' })).toBeNull();
  });

  it('implements precautions one-tap gate, neutral-teal untouched gate styling, and first-Yes disposition reveal (Batch 2.6)', () => {
    // 1. Untouched gates use neutral teal tint (not moss); active uses moss
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    const { unmount } = render(<Harness initial={initial} patientSex="F" />);

    const rfGate = screen.getByRole('button', { name: /No red flags — reviewed with patient/ });
    const precGate = screen.getByRole('button', { name: /None apply — asked/ });
    expect(rfGate.className).toContain('--teal');
    expect(rfGate.className).not.toContain('--moss');
    expect(precGate.className).toContain('--teal');
    expect(precGate.className).not.toContain('--moss');

    // Pre-answer Implants = No, then click precautions gate
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Implants or pacemaker' })).getByRole('button', {
        name: 'No',
      })
    );
    fireEvent.click(precGate);
    expect(precGate.getAttribute('aria-pressed')).toBe('true');
    expect(precGate.className).toContain('--moss');

    let saved = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(saved.statements?.noPrecautionsReviewed).toBe(true);
    expect(saved.screening.bloodThinner).toEqual({ yes: false });
    expect(saved.screening.implants).toEqual({ yes: false });
    expect(saved.screening.pregnancy).toBe('No');

    // Un-toggling clears marker and resets all items currently No (including Implants answered before gate)
    fireEvent.click(precGate);
    expect(precGate.getAttribute('aria-pressed')).toBe('false');
    saved = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(saved.statements?.noPrecautionsReviewed).toBeUndefined();
    expect(saved.screening.bloodThinner).toBeUndefined();
    expect(saved.screening.implants).toBeUndefined();
    expect(saved.screening.pregnancy).toBeUndefined();

    // Setting Blood thinner = Yes disables the gate and clears marker
    fireEvent.click(precGate);
    fireEvent.click(
      within(screen.getByRole('group', { name: 'On blood thinner' })).getByRole('button', {
        name: 'Yes',
      })
    );
    expect((precGate as HTMLButtonElement).disabled).toBe(true);
    saved = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(saved.statements?.noPrecautionsReviewed).toBeUndefined();
    unmount();

    // 2. Male patient -> pregnancy omitted and not set by gate
    const malePayload = emptyPayloadV14();
    malePayload.chiefComplaint.anatomicalRegion = 'Knee';
    const { unmount: unmountMale } = render(<Harness initial={malePayload} patientSex="M" />);
    fireEvent.click(screen.getByRole('button', { name: /None apply — asked/ }));
    saved = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(saved.screening.bloodThinner).toEqual({ yes: false });
    expect(saved.screening.implants).toEqual({ yes: false });
    expect(saved.screening.pregnancy).toBeUndefined();
    expect(saved.statements?.noPrecautionsReviewed).toBe(true);
    unmountMale();

    // 3. Disposition reveal fires once on first Yes and not on second Yes
    const origRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    };
    const scrollMock = vi.fn();
    Element.prototype.scrollIntoView = scrollMock;

    try {
      const rfPayload = emptyPayloadV14();
      rfPayload.chiefComplaint.anatomicalRegion = 'Knee';
      render(<Harness initial={rfPayload} patientSex="F" />);
      const rfGroup = screen.getByRole('group', { name: 'Red flags' });
      const rfButtons = within(rfGroup).getAllByRole('button');

      fireEvent.click(rfButtons[0]);
      expect(screen.getByTestId('safety-disposition')).toBeTruthy();
      expect(scrollMock).toHaveBeenCalledTimes(1);

      fireEvent.click(rfButtons[1]);
      expect(scrollMock).toHaveBeenCalledTimes(1);
    } finally {
      window.requestAnimationFrame = origRaf;
    }
  });
});

describe('every complaint, and last time\'s answers', () => {
  const json = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;

  it('a low back added after "No red flags" asks cauda equina and says it is not asked yet', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.chiefComplaint.secondaryComplaints = [{ id: 's1', region: 'Lumbar Spine' }];
    p.screening = { ...p.screening, redFlagBulkNegative: true, redFlags: { 'cancer-weight': 'No', 'fever-infection': 'No', 'constant-night-pain': 'No', 'fracture-risk': 'No', 'worsening-neuro': 'No', dvt: 'No' } };
    p.statements = { noRedFlagsReviewed: true };
    render(<Harness initial={p} />);
    expect(screen.getByRole('button', { name: /No red flags/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('safety-not-asked')).toHaveTextContent('Not asked yet: Saddle numbness / bladder or bowel change');
    fireEvent.click(screen.getByRole('button', { name: /No red flags/ }));
    expect(json().screening.redFlags!['cauda-equina']).toBe('No');
    expect(screen.queryByTestId('safety-not-asked')).toBeNull();
  });

  it('a blood thinner from last time waits for a confirmation; pregnancy is only shown beside', () => {
    const p = emptyPayloadV14();
    p.screening = { ...p.screening, bloodThinner: { yes: true, details: 'Warfarin' }, unconfirmed: { bloodThinner: '2026-03-12' } };
    render(<Harness initial={p} patientSex="F" last={{ pregnancy: { answer: 'Yes', on: '2026-03-12' }, implants: { answer: 'No', on: '2026-03-12' } }} />);
    expect(screen.getByTestId('precaution-unconfirmed')).toHaveTextContent('From 12/03/26, not confirmed yet');
    expect(screen.getByTestId('sf-print')).toHaveTextContent('recorded 12/03/26, not confirmed again');
    expect(screen.getAllByTestId('precaution-last').map((x) => x.textContent)).toEqual(['last: No, 12/03/26', 'last: Yes, 12/03/26']);
    expect(json().screening.pregnancy).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Blood thinner: still the same' }));
    expect(json().screening).toMatchObject({ bloodThinner: { yes: true, details: 'Warfarin' } });
    expect(json().screening.unconfirmed).toBeUndefined();
    expect(screen.getByTestId('sf-print')).not.toHaveTextContent('not confirmed');
  });

  it('pregnancy N/A counts as answered for "None apply"', () => {
    const p = emptyPayloadV14();
    p.screening = { ...p.screening, pregnancy: 'N/A' };
    render(<Harness initial={p} patientSex="F" />);
    fireEvent.click(screen.getByRole('button', { name: /None apply/ }));
    expect(screen.getByRole('button', { name: /None apply/ })).toHaveAttribute('aria-pressed', 'true');
    expect(json().screening.pregnancy).toBe('N/A');
  });
});

describe('the consent line (fix 8)', () => {
  const read = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
  it('is optional; a tick keeps the day and who ticked it, the day can be corrected, and unticking clears it', () => {
    render(<Harness />);
    expect(read().consent).toBeUndefined();
    const tick = screen.getByRole('checkbox', { name: /explained to me/ });
    fireEvent.click(tick);
    expect(read().consent).toEqual({ on: '2026-12-28', by: 'Dr First' });
    expect(screen.getByTestId('consent-record')).toHaveTextContent('recorded by Dr First');
    const day = screen.getByLabelText('Agreed on');
    fireEvent.change(day, { target: { value: '2026-12-31' } });
    expect(read().consent?.on).toBe('2026-12-28'); // never a day that has not come
    fireEvent.change(day, { target: { value: '2026-12-27' } });
    expect(read().consent).toEqual({ on: '2026-12-27', by: 'Dr First' });
    fireEvent.click(tick);
    expect(read()).not.toHaveProperty('consent');
  });
  it('a completed note shows it and cannot change it', () => {
    const p = emptyPayloadV14();
    p.consent = { on: '2026-12-27', by: 'Dr First' };
    render(<Harness initial={p} readOnly />);
    expect(screen.getByRole('checkbox', { name: /explained to me/ })).toBeDisabled();
    expect(screen.getByTestId('consent-record')).toHaveTextContent('Agreed on 27');
  });
});
