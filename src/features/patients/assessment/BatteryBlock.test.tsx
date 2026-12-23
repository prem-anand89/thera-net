// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { setAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { loadEpisodeNotes } from '@/domain/sports/episode';
import { readMeasure } from '@/domain/sports/readMeasure';
import { ObjectiveSection } from './ObjectiveSection';
import { AssessmentUndoProvider } from './AssessmentRefinements';

beforeEach(() => setAclPathwayEnabled(true));
afterEach(() => {
  cleanup();
  setAclPathwayEnabled(false);
  window.localStorage.clear();
});

function aclPayload(phase: 0 | 1 | 2 | 3 | 4 | 5 = 3): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = 'Knee';
  p.pathway = {
    kind: 'aclr', status: 'active', side: 'R', phase, templateVersion: 'aclTemplate@1',
    surgeryDate: '2026-03-01', attachedAt: '2026-12-01T00:00:00Z',
  };
  return p;
}

function Harness({ initial, patient, episode }: { initial: AssessmentPayloadV14; patient?: { athleteProfile?: { sport: string; level?: never } | null }; episode?: ReturnType<typeof loadEpisodeNotes> }) {
  const [payload, setPayload] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <ObjectiveSection
        payload={payload}
        onChange={(u) => setPayload(u)}
        readOnly={false}
        today="2026-12-10"
        patient={patient as never}
        episode={episode}
      />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}
const out = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
const type = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });

describe('Battery block visibility', () => {
  it('is hidden with the switch off', () => {
    setAclPathwayEnabled(false);
    render(<Harness initial={aclPayload()} />);
    expect(screen.queryByTestId('objective-block-battery')).toBeNull();
  });
  it('is hidden without a pathway or sport pack', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    render(<Harness initial={p} />);
    expect(screen.queryByTestId('objective-block-battery')).toBeNull();
  });
  it('shows with a sport pack and no pathway', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    render(<Harness initial={p} patient={{ athleteProfile: { sport: 'Football' } }} />);
    expect(screen.getByTestId('objective-block-battery')).toBeInTheDocument();
  });
  it('shows the phase 3 battery for an ACLR and links the strength card', () => {
    render(<Harness initial={aclPayload(3)} />);
    const list = screen.getByTestId('battery-phase-list');
    expect(within(list).getByRole('button', { name: /Single hop for distance/ })).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: /Single-leg bridge/ })).toBeInTheDocument();
    expect(screen.getByTestId('linked-strength.quad')).toHaveTextContent('from the Strength card');
    expect(screen.queryByTestId('test-row-strength.quad')).toBeNull();
  });
});

describe('Outside results (join mid-rehab)', () => {
  it('stay in the test list for the gates but never open a battery row, and survive editing', () => {
    const p = aclPayload();
    p.objective.tests = [{ measureId: 'acl.hop.single', unit: 'cm', source: 'external', date: '2026-11-20', right: { value: 140 }, left: { value: 160 } }];
    render(<Harness initial={p} />);
    expect(screen.queryByTestId('test-row-acl.hop.single')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /\+ Single hop for distance/ }));
    type('Single hop for distance Right trial 1', '150');
    const tests = out().objective.tests!;
    expect(tests).toHaveLength(2);
    expect(tests.find((r) => r.source === 'external')).toMatchObject({ date: '2026-11-20', right: { value: 140 } });
    expect(tests.find((r) => !r.source)?.right?.trials).toEqual([150]);
  });
});

describe('Test row', () => {
  it('adding a test opens a row and stores nothing until a result is typed', () => {
    render(<Harness initial={aclPayload()} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add test' }));
    fireEvent.change(screen.getByLabelText('Search tests'), { target: { value: 'triple hop' } });
    fireEvent.click(within(screen.getByLabelText('Search tests').parentElement!).getByRole('button', { name: /Triple hop for distance/ }));
    expect(screen.getByTestId('test-row-acl.hop.triple')).toBeInTheDocument();
    expect(screen.getByTestId('state-not-tested')).toBeInTheDocument();
    expect(out().objective.tests).toBeUndefined();
    type('Triple hop for distance Right trial 1', '300');
    expect(out().objective.tests).toHaveLength(1);
  });

  it('writes R and L trials, shows mean vs peak, LSI with text and the target', () => {
    render(<Harness initial={aclPayload()} />);
    fireEvent.click(screen.getByRole('button', { name: /\+ Single hop for distance/ }));
    ['160', '170', '168'].forEach((v, i) => type(`Single hop for distance Left trial ${i + 1}`, v));
    ['140', '150', '145'].forEach((v, i) => type(`Single hop for distance Right trial ${i + 1}`, v));
    const row = out().objective.tests![0]!;
    expect(row.measureId).toBe('acl.hop.single');
    expect(row.right?.trials).toEqual([140, 150, 145]);
    expect(row.left?.trials).toEqual([160, 170, 168]);
    expect(screen.getByTestId('mean-R')).toHaveTextContent('mean 145 · peak 150 cm');
    expect(screen.getByTestId('mean-L')).toHaveTextContent('mean 166 · peak 170 cm');
    // 145 / 166 = 87.3%: amber, with text, against a 90 target
    expect(screen.getByTestId('lsi-line')).toHaveTextContent('LSI 87.3% Borderline');
    expect(screen.getByTestId('target-line')).toHaveTextContent('target ≥ 90%');
    expect(screen.getByTestId('target-state')).toHaveTextContent('Target not met');
    expect(screen.queryByTestId('state-not-tested')).toBeNull();
    expect(readMeasure({ id: 'x', updatedAt: '2026-12-10', assessmentPayload: out() as never }, 'acl.hop.single')?.right?.value).toBe(145);
  });

  it('shows red below 80, green from 90 and the high note above 110', () => {
    const { rerender } = render(<Harness initial={aclPayload()} />);
    fireEvent.click(screen.getByRole('button', { name: /\+ Single hop for distance/ }));
    type('Single hop for distance Left trial 1', '100');
    type('Single hop for distance Right trial 1', '70');
    expect(screen.getByTestId('lsi-line')).toHaveTextContent('Low');
    type('Single hop for distance Right trial 1', '95');
    expect(screen.getByTestId('lsi-line')).toHaveTextContent('Good');
    type('Single hop for distance Right trial 1', '120');
    expect(screen.getByTestId('lsi-line')).toHaveTextContent('above 110%');
    rerender(<Harness initial={aclPayload()} />);
  });

  it('stores landing quality and faults per leg, fatigued flag and protocol', () => {
    render(<Harness initial={aclPayload()} />);
    fireEvent.click(screen.getByRole('button', { name: /\+ Single hop for distance/ }));
    type('Single hop for distance Right trial 1', '140');
    fireEvent.click(within(screen.getByRole('group', { name: 'Single hop for distance Right landing' })).getByRole('button', { name: 'Good' }));
    const left = within(screen.getByRole('group', { name: 'Single hop for distance Left landing' }));
    fireEvent.click(left.getByRole('button', { name: 'Fair' }));
    fireEvent.click(left.getByRole('button', { name: 'Knee collapse' }));
    fireEvent.click(screen.getByRole('button', { name: 'Single hop for distance fatigued' }));
    fireEvent.click(screen.getByRole('button', { name: '2-minute block' }));
    const row = out().objective.tests![0]!;
    expect(row.landing).toEqual({ R: { quality: 'good' }, L: { quality: 'fair', faults: ['knee_collapse'] } });
    expect(row.fatigued).toBe(true);
    expect(row.fatigueProtocol).toBe('two_min_block');
    expect(row.right?.trials).toEqual([140]);
  });

  it('pain and who measured alone are not stored', () => {
    render(<Harness initial={aclPayload()} />);
    fireEvent.click(screen.getByRole('button', { name: /\+ Single hop for distance/ }));
    type('Single hop for distance pain during test', '3');
    type('Single hop for distance measured by', 'AK');
    expect(out().objective.tests).toBeUndefined();
    type('Single hop for distance Right trial 1', '140');
    const row = out().objective.tests![0]!;
    expect(row.pain).toBe(3);
    expect(row.measuredBy).toBe('AK');
  });

  it('removing the only result removes the stored row', () => {
    render(<Harness initial={aclPayload()} />);
    fireEvent.click(screen.getByRole('button', { name: /\+ Single hop for distance/ }));
    type('Single hop for distance Right trial 1', '140');
    type('Single hop for distance Right trial 1', '');
    expect(out().objective.tests).toBeUndefined();
  });

  it('shows the healthy baseline and the last value from the episode', () => {
    const earlier = (id: string, date: string, r: number, l: number) => ({
      id, enrollmentId: 'e1', status: 'completed' as const, updatedAt: `${date}T10:00:00Z`,
      assessmentPayload: { clinicalDate: date, objective: { tests: [{ measureId: 'acl.hop.single', unit: 'cm', right: { trials: [r] }, left: { trials: [l] } }] } },
    });
    const episode = loadEpisodeNotes([earlier('a', '2026-02-01', 160, 170), earlier('b', '2026-11-20', 120, 150)], 'e1');
    render(<Harness initial={aclPayload()} episode={episode} />);
    fireEvent.click(screen.getByRole('button', { name: /\+ Single hop for distance/ }));
    type('Single hop for distance Left trial 1', '170');
    type('Single hop for distance Right trial 1', '153');
    // baseline = uninvolved (left) 170 before surgery on 2026-03-01; 153 / 170 = 90%
    expect(screen.getByTestId('vs-base')).toHaveTextContent('vs base 90%');
    expect(screen.getByTestId('lsi-line').parentElement).toHaveTextContent('last 80%');
  });
});

describe('Review fixes', () => {
  it('Remove is undoable: Undo brings the stored row back with its numbers', () => {
    render(<Harness initial={aclPayload()} />);
    fireEvent.click(screen.getByRole('button', { name: /\+ Single hop for distance/ }));
    type('Single hop for distance Right trial 1', '140');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Single hop for distance' }));
    expect(out().objective.tests).toBeUndefined();
    fireEvent.click(within(screen.getByTestId('undo-toast')).getByRole('button', { name: 'Undo' }));
    expect(out().objective.tests).toEqual([
      expect.objectContaining({ measureId: 'acl.hop.single', right: { trials: [140] } }),
    ]);
    expect(screen.getByLabelText('Single hop for distance Right trial 1')).toHaveValue(140);
  });

  it('a linked deficit measure (prone hang) shows R and L, never an LSI', () => {
    const p = aclPayload();
    p.objective.rom = [
      { movement: 'Knee prone hang', side: 'R', passive: 3, unit: 'cm' },
      { movement: 'Knee prone hang', side: 'L', passive: 1, unit: 'cm' },
    ] as never;
    p.pathway!.phase = 1;
    render(<Harness initial={p} />);
    const line = screen.getByTestId('linked-knee.ext.pronehang');
    expect(line).toHaveTextContent('R 3 · L 1 cm');
    expect(line.textContent).not.toMatch(/LSI/);
  });
});

describe('Old notes', () => {
  it('a note without tests is unchanged by rendering', () => {
    const p = aclPayload();
    render(<Harness initial={p} />);
    expect(out().objective.tests).toBeUndefined();
    expect(JSON.stringify(out())).toBe(JSON.stringify(p));
  });
});

describe('Phase summary line', () => {
  it('shows for a pathway, with not tested counted apart from not met', () => {
    render(<Harness initial={aclPayload()} />);
    const line = screen.getByTestId('battery-phase-summary');
    expect(line).toHaveTextContent('Phase 3: 0 of 3 gates met');
    expect(line).toHaveTextContent('3 not tested');
    expect(line).not.toHaveTextContent('not met');
    // A tested-and-missed hop moves one gate from "not tested" to "not met".
    fireEvent.click(screen.getByRole('button', { name: /\+ Single hop for distance/ }));
    ['160', '170', '168'].forEach((v, i) => type(`Single hop for distance Left trial ${i + 1}`, v));
    ['140', '150', '145'].forEach((v, i) => type(`Single hop for distance Right trial ${i + 1}`, v));
    expect(screen.getByTestId('battery-phase-summary')).toHaveTextContent('1 not met');
    expect(screen.getByTestId('battery-phase-summary')).toHaveTextContent('next: Single hop for distance 87.3%');
  });
  it('is absent without a pathway', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    render(<Harness initial={p} patient={{ athleteProfile: { sport: 'Football' } }} />);
    expect(screen.getByTestId('objective-block-battery')).toBeInTheDocument();
    expect(screen.queryByTestId('battery-phase-summary')).toBeNull();
  });
});

describe('Open all phase tests', () => {
  it('opens every suggested row in one tap and stores nothing', () => {
    render(<Harness initial={aclPayload()} />);
    const before = within(screen.getByTestId('battery-phase-list')).getAllByRole('button').length - 1;
    expect(before).toBeGreaterThan(2);
    fireEvent.click(screen.getByTestId('battery-open-all'));
    expect(screen.getAllByTestId(/^test-row-/)).toHaveLength(before);
    expect(screen.queryByTestId('battery-phase-list')).toBeNull();
    expect(out().objective.tests).toBeUndefined();
  });
});

describe('Linked lines jump to their card', () => {
  it('scrolls to the Strength card', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<Harness initial={aclPayload()} />);
    fireEvent.click(screen.getByRole('button', { name: 'from the Strength card' }));
    return new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => {
      expect(scroll).toHaveBeenCalled();
      expect((scroll.mock.contexts[0] as HTMLElement).dataset.testid).toBe('objective-block-strength');
      resolve();
    })));
  });
  it('opens the collapsed Swelling card', () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<Harness initial={aclPayload()} />);
    expect(screen.queryByTestId('objective-block-swelling')).toBeNull();
    fireEvent.click(within(screen.getByTestId('linked-knee.effusion')).getByRole('button', { name: 'from the Swelling card' }));
    expect(screen.getByTestId('objective-block-swelling')).toBeInTheDocument();
  });
});

describe('Saved involved side', () => {
  it('is written to the payload, and toggling it off removes the key', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.pathway = {
      kind: 'nonop', status: 'active', phase: 3, templateVersion: 'aclTemplate@1', attachedAt: '2026-12-01T00:00:00Z',
    } as never;
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: 'Right' }));
    expect(out().objective.testsInvolvedSide).toBe('R');
    expect(screen.getByRole('button', { name: 'Right' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('battery-phase-summary')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Right' }));
    expect('testsInvolvedSide' in out().objective).toBe(false);
  });
  it('is remembered when the note is reopened', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.objective.testsInvolvedSide = 'L';
    render(<Harness initial={p} patient={{ athleteProfile: { sport: 'Football' } }} />);
    expect(screen.getByRole('button', { name: 'Left' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('Battery sport fitness tests', () => {
  it('the physio chooses Pass or Fail; the before-the-injury figure is optional and only compares', () => {
    const p = aclPayload(4);
    p.objective.tests = [{ measureId: 'speed.505', unit: 's', value: 2.6 }];
    render(<Harness initial={p} />);
    const row = within(screen.getByTestId('test-row-speed.505'));
    fireEvent.click(row.getByRole('button', { name: 'Pass' }));
    expect(out().objective.tests![0]).toMatchObject({ value: 2.6, grade: 'Pass' });
    fireEvent.change(row.getByLabelText('5-0-5 agility before the injury'), { target: { value: '2.5' } });
    expect(out().objective.tests![0]).toMatchObject({ value: 2.6, grade: 'Pass', preInjury: 2.5 });
    expect(row.getByTestId('vs-pre-injury')).toHaveTextContent('104% of the 2.5 s before the injury');
    fireEvent.click(row.getByRole('button', { name: 'Pass' }));
    expect(out().objective.tests![0]!.grade).toBeUndefined();
  });
});
