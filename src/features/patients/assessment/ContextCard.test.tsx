// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { setAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { ChiefComplaintSection } from './ChiefComplaintSection';
import { ContextCard } from './ContextCard';

beforeEach(() => setAclPathwayEnabled(true));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const footballer = { athleteProfile: { sport: 'Football', level: 'state' as const, position: 'Winger', legDominance: 'right' as const } };

function withKnee(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  return { ...p, chiefComplaint: { ...p.chiefComplaint, anatomicalRegion: 'Knee', presentingProblem: 'Knee pain on running' } };
}

function Harness({
  initial,
  patient,
  onAttach,
}: {
  initial: AssessmentPayloadV14;
  patient?: Parameters<typeof ContextCard>[0]['patient'];
  onAttach?: () => void;
}) {
  const [payload, setPayload] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <ContextCard payload={payload} patient={patient} onChange={(u) => setPayload(u)} readOnly={false} onAttachPathway={onAttach} />
      <pre data-testid="dismissed">{JSON.stringify(payload.packsDismissed ?? [])}</pre>
      <pre data-testid="pathway-json">{JSON.stringify(payload.pathway ?? null)}</pre>
    </AssessmentUndoProvider>
  );
}

describe('ContextCard', () => {
  it('renders nothing for a plain patient', () => {
    render(<Harness initial={emptyPayloadV14()} patient={{}} />);
    expect(screen.queryByTestId('context-card')).toBeNull();
  });

  it('shows the why line, the region chip and the athlete chip', () => {
    render(<Harness initial={withKnee()} patient={footballer} />);
    expect(screen.getByText(/Knee pain on running/)).toBeTruthy();
    expect(screen.getByTestId('context-chip-region:Knee')).toBeTruthy();
    expect(screen.getByTestId('context-chip-sport').textContent).toContain('Football · State · Winger · R leg');
  });

  it('removes a chip into packsDismissed and Undo restores it', () => {
    render(<Harness initial={withKnee()} patient={footballer} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Knee' }));
    expect(screen.getByTestId('dismissed').textContent).toBe('["region:Knee"]');
    expect(screen.queryByTestId('context-chip-region:Knee')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /undo/i }));
    expect(screen.getByTestId('dismissed').textContent).toBe('[]');
    expect(screen.getByTestId('context-chip-region:Knee')).toBeTruthy();
  });

  it('a suggested pathway chip calls onAttachPathway', () => {
    const onAttach = vi.fn();
    const p = withKnee();
    p.chiefComplaint = { ...p.chiefComplaint, presentingProblem: 'ACL reconstruction 6 months ago' };
    render(<Harness initial={p} patient={{}} onAttach={onAttach} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use ACL pathway' }));
    expect(onAttach).toHaveBeenCalledTimes(1);
  });
});

describe('Check-up choice and niggles', () => {
  function CcHarness() {
    const [payload, setPayload] = useState(emptyPayloadV14());
    return (
      <div>
        <ChiefComplaintSection payload={payload} onChange={(u) => setPayload(u)} readOnly={false} />
        <pre data-testid="json">{JSON.stringify(payload)}</pre>
      </div>
    );
  }
  const json = () => JSON.parse(screen.getByTestId('json').textContent ?? '{}');

  it('sets checkup, saves niggle rows and turns off again', () => {
    render(<CcHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'No problem: check-up' }));
    expect(json().checkup).toBe(true);
    expect(screen.getByText('Check-up: no problem today')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(json().niggles).toEqual([{ region: 'Head / Face' }]);
    fireEvent.change(screen.getByLabelText('Niggle region'), { target: { value: 'Knee' } });
    fireEvent.click(screen.getByRole('button', { name: 'Right' }));
    fireEvent.click(screen.getByRole('button', { name: 'Niggle pain 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes', pressed: false }));
    expect(json().niggles).toEqual([{ region: 'Knee', side: 'Right', nrs: 3, affectsTraining: true }]);

    fireEvent.click(screen.getByRole('button', { name: 'There is a problem' }));
    expect(json().checkup).toBeUndefined();
  });
});

describe('ContextCard pathway edit', () => {
  it('offers Edit on an attached pathway chip', () => {
    const onAttach = vi.fn();
    const attached = {
      ...withKnee(),
      pathway: { kind: 'aclr' as const, status: 'active' as const, side: 'R' as const, phase: 2 as const, templateVersion: 'aclTemplate@1', attachedAt: '2026-12-01T00:00:00Z' },
    };
    render(<Harness initial={attached} patient={{}} onAttach={onAttach} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit the pathway' }));
    expect(onAttach).toHaveBeenCalled();
  });

  it('an attached pathway chip has no remove cross', () => {
    const attached = {
      ...withKnee(),
      pathway: { kind: 'aclr' as const, status: 'active' as const, side: 'R' as const, phase: 2 as const, templateVersion: 'aclTemplate@1', attachedAt: '2026-12-01T00:00:00Z' },
    };
    render(<Harness initial={attached} patient={{}} />);
    expect(screen.queryByRole('button', { name: 'Remove ACL pathway' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove Knee' })).toBeTruthy();
  });
});

describe('Sports beta switch off', () => {
  it('Context card renders nothing and the check-up chip is hidden', () => {
    setAclPathwayEnabled(false);
    render(<Harness initial={withKnee()} patient={footballer} />);
    expect(screen.queryByTestId('context-card')).toBeNull();
    cleanup();
    function Cc({ initial }: { initial: AssessmentPayloadV14 }) {
      const [payload, setPayload] = useState(initial);
      return <ChiefComplaintSection payload={payload} onChange={(u) => setPayload(u)} readOnly={false} />;
    }
    render(<Cc initial={emptyPayloadV14()} />);
    expect(screen.queryByRole('button', { name: 'No problem: check-up' })).toBeNull();
    cleanup();
    render(<Cc initial={{ ...emptyPayloadV14(), checkup: true }} />);
    expect(screen.getByTestId('checkup-card')).toBeTruthy();
  });

  it('the check-up chip has no remove cross', () => {
    render(<Harness initial={{ ...emptyPayloadV14(), checkup: true }} patient={{}} />);
    expect(screen.getByTestId('context-chip-checkup')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove Check-up' })).toBeNull();
  });

  it('one tap sets the pathway RTS target to 95% and back to 90%', () => {
    const p = withKnee();
    p.pathway = {
      kind: 'aclr', status: 'active', side: 'R', phase: 4, templateVersion: 'aclTemplate@1',
      surgeryDate: '2026-03-01', attachedAt: '2026-12-01T00:00:00Z',
    };
    render(<Harness initial={p} patient={{}} onAttach={() => {}} />);
    const chip = screen.getByRole('button', { name: 'Return-to-sport LSI target 95%' });
    expect(chip.textContent).toBe('RTS target 90% · 95% for pivoting/competitive');
    fireEvent.click(chip);
    expect(JSON.parse(screen.getByTestId('pathway-json').textContent!).lsiTarget).toBe(95);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(chip.textContent).toBe('RTS target 95%');
    fireEvent.click(chip);
    expect(JSON.parse(screen.getByTestId('pathway-json').textContent!).lsiTarget).toBe(90);
  });
});
