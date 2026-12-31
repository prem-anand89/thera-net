// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { inferRegionFromFindingName } from '@/domain/assessment/keyFindings';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { assessmentPrintModel } from '@/domain/assessment/printModel';
import { GLIDES_BY_JOINT, glideJoint, withGlide } from '@/domain/assessment/glides';
import { regionExam } from '@/domain/assessment/regionExam';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { JOINT_MOBILITY_BY_REGION } from './objectiveCatalogs';
import { ObjectiveSection } from './ObjectiveSection';
import { QuickViewContext } from './QuickView';

afterEach(cleanup);
let latest: AssessmentPayloadV14;
function Harness({ initial, quick }: { initial: AssessmentPayloadV14; quick: boolean }) {
  const [p, setP] = useState(initial);
  latest = p;
  return <QuickViewContext.Provider value={quick}><AssessmentUndoProvider><ObjectiveSection payload={p} onChange={setP} readOnly={false} /></AssessmentUndoProvider></QuickViewContext.Provider>;
}
const at = (region: AssessmentPayloadV14['chiefComplaint']['anatomicalRegion'], objective: Partial<AssessmentPayloadV14['objective']> = {}) => {
  const p = emptyPayloadV14();
  p.chiefComplaint = { ...p.chiefComplaint, anatomicalRegion: region, side: 'Right' };
  p.objective = { ...p.objective, ...objective };
  return p;
};
const show = (p: AssessmentPayloadV14, quick = true) => render(<Harness initial={p} quick={quick} />);
const card = (id: string) => within(screen.getByTestId(`objective-block-${id}`));
const print = () => JSON.stringify(assessmentPrintModel(latest, { noteId: 'n', noteDate: '2026-12-31' } as never));
const hipEr = { rom: [{ region: 'Hip' as const, movement: 'External rotation', side: 'R' as const, active: 30, unit: 'deg' as const }] };

describe('Rest normal', () => {
  it('range: waits for a finding, lists what it marks, and writes only what stays ticked', () => {
    show(at('Hip'));
    expect(card('rom').queryByRole('button', { name: 'Rest normal' })).toBeNull();
    cleanup();
    show(at('Hip', hipEr));
    fireEvent.click(card('rom').getByRole('button', { name: 'Rest normal' }));
    const panel = within(screen.getByTestId('rest-normal'));
    expect(panel.queryByRole('button', { name: 'External rotation' })).toBeNull();
    expect(latest.objective.rom).toHaveLength(1);
    fireEvent.click(panel.getByRole('button', { name: 'Adduction' }));
    fireEvent.click(panel.getByRole('button', { name: 'Mark 4 as full' }));
    expect(latest.objective.rom).toHaveLength(9);
    expect(latest.objective.rom).toContainEqual({ region: 'Hip', movement: 'Flexion', side: 'L', unit: 'deg', full: true });
    expect(latest.objective.rom!.some((r) => r.movement === 'Adduction')).toBe(false);
    expect(latest.objective.rom![0]).toEqual(hipEr.rom[0]);
    // One line, not four more rows; Change opens them.
    expect(screen.getByTestId('normal-line')).toHaveTextContent('Flexion, Extension, Abduction, Internal rotation');
    expect(screen.queryByTestId('rom-row-Flexion')).toBeNull();
    fireEvent.click(within(screen.getByTestId('normal-line')).getByRole('button', { name: 'Change' }));
    expect(screen.getByTestId('rom-row-Flexion')).toBeInTheDocument();
    expect(latest.objective.rom).toHaveLength(9);
  });

  it('strength: 5/5, and Clear takes back only those', () => {
    show(at('Hip', { strength: [{ region: 'Hip', muscle: 'Hip abductors', side: 'R', grade: '4' }] }));
    fireEvent.click(card('strength').getByRole('button', { name: 'Rest normal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark 3 as 5/5' }));
    expect(latest.objective.strength).toHaveLength(7);
    expect(latest.objective.strength).toContainEqual({ region: 'Hip', muscle: 'Hip flexors', side: 'R', grade: '5' });
    fireEvent.click(within(screen.getByTestId('normal-line')).getByRole('button', { name: 'Clear' }));
    expect(latest.objective.strength).toEqual([{ region: 'Hip', muscle: 'Hip abductors', side: 'R', grade: '4' }]);
  });

  it('leaves out what has no "full", and a row filled by hand never folds away', () => {
    show(at('Knee', { rom: [{ region: 'Knee', movement: 'Extension', side: 'R', passive: 0, unit: 'deg' }] }));
    fireEvent.click(card('rom').getByRole('button', { name: 'Rest normal' }));
    expect(within(screen.getByTestId('rest-normal')).getByRole('button', { name: 'Mark 1 as full' })).toBeInTheDocument();
    cleanup();
    show(at('Hip'));
    for (const m of ['Flexion', 'Extension']) {
      fireEvent.click(card('rom').getByRole('button', { name: `+ ${m}` }));
      for (const s of ['R', 'L']) fireEvent.click(card('rom').getByRole('button', { name: `${m} ${s} Full` }));
    }
    expect(screen.queryByTestId('normal-line')).toBeNull();
    expect(screen.getByTestId('rom-row-Flexion')).toBeInTheDocument();
  });

  it('Expand all shows every row', () => {
    const full = ['Flexion', 'Extension'].flatMap((movement) => (['R', 'L'] as const).map((side) => ({ region: 'Hip' as const, movement, side, full: true, unit: 'deg' as const })));
    show(at('Hip', { rom: full }));
    expect(screen.getByTestId('normal-line')).toBeInTheDocument();
    cleanup();
    show(at('Hip', { rom: full }), false);
    expect(screen.queryByTestId('normal-line')).toBeNull();
    expect(screen.getByTestId('rom-row-Flexion')).toBeInTheDocument();
  });
});

describe('another region, glides and hand behind back', () => {
  it('another region is added right above range', () => {
    show(at('Shoulder'));
    const strip = screen.getByTestId('objective-entering-region');
    expect(strip.compareDocumentPosition(screen.getByTestId('objective-block-rom')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(strip).getByRole('button', { name: '+ Another region' }));
    fireEvent.change(within(strip).getByLabelText('Add another area'), { target: { value: 'neck' } });
    expect(within(strip).getByRole('button', { name: /^Remove / })).toBeInTheDocument();
    expect(card('rom').getByRole('button', { name: '+ Lateral flexion (L)' })).toBeInTheDocument();
  });

  it('each glide has its own grade, and prints with its direction', () => {
    show(at('Shoulder'));
    fireEvent.click(screen.getByRole('button', { name: '+ More exams' }));
    fireEvent.click(screen.getByRole('button', { name: /Joint mobility/ }));
    const jm = card('joint-mobility');
    fireEvent.click(jm.getByRole('button', { name: '+ Glenohumeral' }));
    const grade = (name: string, g: string) => fireEvent.click(within(jm.getByRole('group', { name: `Joint mobility ${name} R` })).getByRole('button', { name: g }));
    fireEvent.click(jm.getByRole('button', { name: 'Glenohumeral, posterior glide' }));
    grade('Glenohumeral, posterior glide', '2');
    fireEvent.click(jm.getByRole('button', { name: 'Glenohumeral, inferior glide' }));
    grade('Glenohumeral, inferior glide', '1');
    expect(latest.objective.jointMobility).toEqual([
      { name: 'Glenohumeral, posterior glide', side: 'R', value: '2' }, { name: 'Glenohumeral, inferior glide', side: 'R', value: '1' },
    ]);
    expect(print()).toContain('Glenohumeral, posterior glide');
    expect(jm.getByRole('button', { name: '✓ Glenohumeral' })).toBeDisabled();
  });

  it('every joint with directions is on a list, and leaves with its own region only', () => {
    const joints = Object.values(JOINT_MOBILITY_BY_REGION).flat();
    for (const j of Object.keys(GLIDES_BY_JOINT)) expect(joints).toContain(j);
    expect(glideJoint(withGlide('Talocrural', 'posterior glide'))).toBe('Talocrural');
    expect(glideJoint('Typed, by hand')).toBe('Typed, by hand');
    const p = at('Hip', { jointMobility: [{ name: 'Hip joint (femoroacetabular), posterior glide', side: 'R', value: '2' }] });
    expect(regionExam(p, 'Hip', new Set(JOINT_MOBILITY_BY_REGION.Hip)).count).toBe(0);
    expect(regionExam(p, 'Hip').count).toBe(1);
  });

  it('hand behind back is a level, compared and printed as one', () => {
    show(at('Shoulder'));
    fireEvent.click(card('rom').getByRole('button', { name: /^\+ \d+ more$/ }));
    fireEvent.click(card('rom').getByRole('button', { name: '+ Hand behind back' }));
    fireEvent.change(screen.getByLabelText('Hand behind back R level'), { target: { value: 'L3' } });
    fireEvent.change(screen.getByLabelText('Hand behind back L level'), { target: { value: 'T7' } });
    expect(latest.objective.rom).toEqual([
      { movement: 'Hand behind back', side: 'R', unit: 'deg', region: 'Shoulder', level: 'L3' }, { movement: 'Hand behind back', side: 'L', unit: 'deg', region: 'Shoulder', level: 'T7' },
    ]);
    expect(screen.getByTestId('rom-diff-Hand behind back')).toHaveTextContent('R 8 levels lower');
    expect(print()).toMatch(/"L3".*"T7"/);
  });

  it('resisted wrist extension is an elbow test', () => {
    expect(inferRegionFromFindingName('Resisted wrist extension')).toBe('Elbow');
    expect(inferRegionFromFindingName('Wrist extensors')).toBe('Wrist / Hand');
  });
});
