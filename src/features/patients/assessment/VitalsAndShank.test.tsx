// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { assessmentPrintModel } from '@/domain/assessment/printModel';
import { setAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { ObjectiveSection } from './ObjectiveSection';

const D = '2026-12-10';
beforeEach(() => setAclPathwayEnabled(true));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function Harness({
  initial, patient, readOnly = false, onSaveShankLength,
}: {
  initial?: AssessmentPayloadV14;
  patient?: { athleteProfile?: { sport: string; level: 'state'; shankLengthCm?: number } | null } | null;
  readOnly?: boolean;
  onSaveShankLength?: (cm: number | undefined) => void;
}) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <AssessmentUndoProvider>
      <ObjectiveSection
        payload={payload}
        onChange={(u) => setPayload(u)}
        readOnly={readOnly}
        patient={patient}
        today={D}
        onSaveShankLength={onSaveShankLength}
      />
      <pre data-testid="out">{JSON.stringify(payload.generalHealth ?? null)}</pre>
    </AssessmentUndoProvider>
  );
}
const gh = () => JSON.parse(screen.getByTestId('out').textContent!) as Record<string, unknown> | null;

describe('Vitals & body block', () => {
  it('is closed with a reveal chip by default, and opens on tap', () => {
    render(<Harness />);
    expect(screen.queryByTestId('vitals-body-block')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Vitals & body' }));
    expect(screen.getByTestId('vitals-body-block')).toBeInTheDocument();
  });

  it('is open by default for an athlete (Sport pack) and for a check-up', () => {
    const { unmount } = render(<Harness patient={{ athleteProfile: { sport: 'Football', level: 'state' } }} />);
    expect(screen.getByTestId('vitals-body-block')).toBeInTheDocument();
    unmount();
    const p = emptyPayloadV14();
    p.checkup = true;
    render(<Harness initial={p} />);
    expect(screen.getByTestId('vitals-body-block')).toBeInTheDocument();
  });

  it('is open when data exists (an old note with legacy generalHealth) and shows it', () => {
    const p = emptyPayloadV14();
    p.generalHealth = { weightKg: 80, heightCm: 180, bmi: 24.7, vitals: [{ date: D, bpSystolic: 130, bpDiastolic: 85 }] };
    render(<Harness initial={p} />);
    expect((screen.getByLabelText('Weight (kg)') as HTMLInputElement).value).toBe('80');
    expect((screen.getByLabelText('Blood pressure systolic') as HTMLInputElement).value).toBe('130');
    expect(screen.getByTestId('vitals-bmi').textContent).toBe('24.7');
  });

  it('writes numbers, derives BMI, puts vitals in the day entry, and removes emptied keys', () => {
    render(<Harness patient={{ athleteProfile: { sport: 'Football', level: 'state' } }} />);
    fireEvent.change(screen.getByLabelText('Weight (kg)'), { target: { value: '72' } });
    fireEvent.change(screen.getByLabelText('Height (cm)'), { target: { value: '178' } });
    fireEvent.change(screen.getByLabelText('Resting heart rate (bpm)'), { target: { value: '64' } });
    fireEvent.change(screen.getByLabelText('Blood pressure systolic'), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText('Blood pressure diastolic'), { target: { value: '80' } });
    expect(gh()).toEqual({ weightKg: 72, heightCm: 178, vitals: [{ date: D, heartRate: 64, bpSystolic: 120, bpDiastolic: 80 }] });
    expect(screen.getByTestId('vitals-bmi').textContent).toBe('22.7');
    fireEvent.change(screen.getByLabelText('Weight (kg)'), { target: { value: '' } });
    expect(gh()).not.toHaveProperty('weightKg');
    expect(screen.getByTestId('vitals-bmi').textContent).toBe('—');
  });

  it('refuses an implausible figure with a message and does not store it', () => {
    render(<Harness patient={{ athleteProfile: { sport: 'Football', level: 'state' } }} />);
    fireEvent.change(screen.getByLabelText('Weight (kg)'), { target: { value: '720' } });
    expect(screen.getByRole('alert').textContent).toContain('between 2 and 300');
    expect(gh()).toBeNull();
  });

  it('prints one Vitals & body line in Objective', () => {
    const p = emptyPayloadV14();
    p.generalHealth = { weightKg: 72, heightCm: 178, vitals: [{ date: D, bpSystolic: 120, bpDiastolic: 80, heartRate: 64 }] };
    const model = assessmentPrintModel(p, { noteId: 'n1' });
    const row = model.sections.find((s) => s.id === 'objective')!.rows.find((r) => r.label === 'Vitals & body')!;
    expect(JSON.stringify(row.lines)).toContain('Weight 72 kg · Height 178 cm · BMI 22.7 · BP 120/80 · HR 64');
  });
});

describe('Strength card: shank length and per-kg', () => {
  function kneeWithQuad(weightKg?: number): AssessmentPayloadV14 {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.chiefComplaint.side = 'Right';
    p.objective.strength = [
      { muscle: 'Quadriceps', side: 'R', peak: 210, unit: 'N' },
      { muscle: 'Quadriceps', side: 'L', peak: 280, unit: 'N' },
    ];
    if (weightKg) p.generalHealth = { weightKg };
    return p;
  }
  const athlete = { sport: 'Football', level: 'state' as const };

  it('offers the shank field when the patient has an athlete profile and saves it through the callback', () => {
    const save = vi.fn();
    render(<Harness initial={kneeWithQuad()} patient={{ athleteProfile: athlete }} onSaveShankLength={save} />);
    const box = screen.getByLabelText(/Shank length \(cm\)/);
    fireEvent.change(box, { target: { value: '40' } });
    fireEvent.blur(box);
    expect(save).toHaveBeenCalledWith(40);
  });

  it('does not offer it without an athlete profile', () => {
    render(<Harness initial={kneeWithQuad(70)} patient={{ athleteProfile: null }} onSaveShankLength={vi.fn()} />);
    expect(screen.queryByLabelText(/Shank length/)).toBeNull();
  });

  it('shows N/kg and Nm/kg when weight and shank length are known', () => {
    render(
      <Harness initial={kneeWithQuad(70)} patient={{ athleteProfile: { ...athlete, shankLengthCm: 40 } }} onSaveShankLength={vi.fn()} />,
    );
    const line = screen.getByTestId('strength-perkg-Quadriceps').textContent!;
    expect(line).toContain('R 3 N/kg · 1.2 Nm/kg');
    expect(line).toContain('L 4 N/kg · 1.6 Nm/kg');
  });

  it('shows N/kg only (no Nm/kg) without a shank length', () => {
    render(<Harness initial={kneeWithQuad(70)} patient={{ athleteProfile: athlete }} onSaveShankLength={vi.fn()} />);
    const line = screen.getByTestId('strength-perkg-Quadriceps').textContent!;
    expect(line).toContain('R 3 N/kg');
    expect(line.replace('for Nm/kg', '')).not.toContain('Nm/kg');
  });
});
