// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { ObjectiveSection } from './ObjectiveSection';

afterEach(cleanup);

function Harness({ initial, readOnly = false }: { initial: AssessmentPayloadV14; readOnly?: boolean }) {
  const [payload, setPayload] = useState(initial);
  return (
    <div>
      <ObjectiveSection payload={payload} onChange={(u) => setPayload(u)} readOnly={readOnly} />
      <pre data-testid="payload-json">{JSON.stringify(payload.objective)}</pre>
    </div>
  );
}

const objective = () =>
  JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14['objective'];

function btn(container: HTMLElement, text: string) {
  const b = Array.from(container.querySelectorAll('button')).find((x) => x.textContent?.trim() === text);
  if (!b) throw new Error(`Button "${text}" not found`);
  return b;
}
function click(container: HTMLElement, text: string) {
  fireEvent.click(btn(container, text));
}
function group(container: HTMLElement, label: string, text: string) {
  const g = container.querySelector(`[role="group"][aria-label="${label}"]`);
  if (!g) throw new Error(`Group "${label}" not found`);
  const b = Array.from(g.querySelectorAll('button')).find((x) => x.textContent?.trim() === text);
  if (!b) throw new Error(`"${text}" not in "${label}"`);
  fireEvent.click(b);
}

/** A wrist injury (primary) with the shoulder and neck also examined. */
function wristNote(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = 'Wrist / Hand';
  p.chiefComplaint.side = 'Right';
  p.chiefComplaint.complaintAreas = ['wrist', 'shoulder', 'neck'];
  return p;
}

describe('Located Observation and Palpation findings', () => {
  it('adds muscles from two regions under one Atrophy heading, with the side from the complaint', () => {
    const { container } = render(<Harness initial={wristNote()} />);

    click(container, 'Muscle bulk');
    // Region and side start from the complaint (R wrist): one tap on the muscle
    group(container, 'Muscle bulk grade', 'Marked atrophy');
    click(container, 'Thenar eminence');
    // Same finding in another region: pick the region, then the muscle
    group(container, 'Region', 'Shoulder / Scapula');
    group(container, 'Muscle bulk grade', 'Mild atrophy');
    click(container, 'Deltoid');

    const obs = objective().observation!;
    expect(obs).toHaveLength(2);
    expect(obs[0]).toMatchObject({
      finding: 'Muscle bulk',
      grade: 'Marked atrophy',
      where: { region: 'Wrist / Hand', side: 'R', site: 'thenar eminence' },
    });
    expect(obs[1]).toMatchObject({ where: { region: 'Shoulder', side: 'R', site: 'deltoid' } });

    const groupEl = screen.getByTestId('located-group-atrophy');
    expect(groupEl.textContent).toContain('R thenar eminence · marked');
    expect(groupEl.textContent).toContain('R deltoid · mild');
    // One heading, not one per muscle
    expect(screen.getAllByTestId('located-group-atrophy')).toHaveLength(1);
    // The wasting is outside the wrist complaint region only if shoulder is not a complaint region; it is, so no hint
    expect(screen.queryByTestId('wasting-neuro-hint')).toBeNull();
  });

  it('removes a single entry with its ✕ and tapping a chosen muscle again turns it off', () => {
    const { container } = render(<Harness initial={wristNote()} />);
    click(container, 'Muscle bulk');
    click(container, 'Thenar eminence');
    click(container, 'Hypothenar eminence');
    expect(objective().observation).toHaveLength(2);
    click(container, 'Hypothenar eminence');
    expect(objective().observation).toHaveLength(1);
    fireEvent.click(container.querySelector('button[aria-label="Remove Atrophy R thenar eminence · mild"]')!);
    expect(objective().observation).toBeUndefined();
  });

  it('records diffuse tenderness with no site and a graded site with its severity', () => {
    const { container } = render(<Harness initial={wristNote()} />);
    click(container, 'Tenderness');
    click(container, 'Diffuse (no one site)');
    group(container, 'Tenderness grade', 'II');
    click(container, 'Anatomical snuffbox');
    const palp = objective().palpation!;
    expect(palp[0]).toMatchObject({ finding: 'Tenderness', grade: 'Diffuse' });
    expect(palp[1]).toMatchObject({
      finding: 'Tenderness',
      severity: 'II',
      where: { region: 'Wrist / Hand', side: 'R', site: 'anatomical snuffbox' },
    });
  });

  it('adds a typed Other… finding that is not read as posture', () => {
    const { container } = render(<Harness initial={wristNote()} />);
    click(container, '+ Other…');
    fireEvent.change(screen.getByLabelText('Other finding'), { target: { value: 'Skin looks shiny' } });
    fireEvent.keyDown(screen.getByLabelText('Other finding'), { key: 'Enter' });
    expect(objective().observation).toEqual([
      { finding: 'Skin looks shiny', other: true, where: { side: 'R' } },
    ]);
    expect(screen.getByTestId('located-group-other').textContent).toContain('Skin looks shiny');
    // Posture is its own row now, so the typed finding is not mistaken for it
    expect(objective().posture).toBeUndefined();
  });

  it('shows the neuro-screen hint for wasting outside the complaint region and opens the Neuro screen', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Wrist / Hand';
    p.objective.observation = [
      {
        finding: 'Muscle bulk',
        grade: 'Mild atrophy',
        where: { region: 'Cervical Spine', side: 'R', site: 'upper trapezius' },
      },
    ];
    const { container } = render(<Harness initial={p} />);
    expect(screen.getByTestId('wasting-neuro-hint').textContent).toContain('Wasting outside the complaint region');
    click(container, 'Open neuro screen');
    expect(container.textContent).toContain('Neuro screen');
  });

  it('offers a girth link on a limb muscle that opens the Swelling & incision block', () => {
    const p = wristNote();
    p.objective.observation = [
      { finding: 'Muscle bulk', grade: 'Mild atrophy', where: { region: 'Shoulder', side: 'R', site: 'deltoid' } },
    ];
    const { container } = render(<Harness initial={p} />);
    click(container, 'Measure girth');
    expect(container.textContent).toContain('Girth');
  });

  it('shows and removes an older entry that has no location, and keeps its stored shape', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.objective.observation = [{ finding: 'Joint effusion', grade: 'Mild' }, { finding: 'Bruising' }];
    p.objective.palpation = [{ finding: 'Tenderness', grade: 'Localised', site: ['Joint line'] }];
    const { container } = render(<Harness initial={p} />);
    expect(screen.getByTestId('located-group-effusion').textContent).toContain('mild');
    expect(screen.getByTestId('located-group-bruising')).toBeTruthy();
    expect(screen.getByTestId('located-group-tender').textContent).toContain('Joint line');
    fireEvent.click(container.querySelector('button[aria-label="Remove Bruising noted"]')!);
    expect(objective().observation).toEqual([{ finding: 'Joint effusion', grade: 'Mild' }]);
  });

  it('shows tokens only, with no chips, picker or remove buttons, on a locked note', () => {
    const p = wristNote();
    p.objective.observation = [
      { finding: 'Muscle bulk', grade: 'Marked atrophy', where: { region: 'Wrist / Hand', side: 'R', site: 'thenar eminence' } },
    ];
    const { container } = render(<Harness initial={p} readOnly />);
    expect(screen.getByTestId('located-group-atrophy').textContent).toContain('thenar eminence');
    expect(container.querySelector('button[aria-label^="Remove Atrophy"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Muscle bulk"]')!.hasAttribute('disabled')).toBe(true);
    expect(screen.queryByTestId('located-picker-observation')).toBeNull();
  });

  it('records a hand deformity as fixed or correctable and offers region-specific deformities', () => {
    const { container } = render(<Harness initial={wristNote()} />);
    click(container, 'Deformity');
    group(container, 'Deformity grade', 'Fixed');
    click(container, 'Swan neck');
    expect(objective().observation![0]).toMatchObject({
      finding: 'Deformity',
      grade: 'Fixed',
      where: { region: 'Wrist / Hand', side: 'R', site: 'Swan neck' },
    });
    expect(screen.getByTestId('located-group-deformity').textContent).toContain('fixed');
    group(container, 'Region', 'Shoulder / Scapula');
    expect(Array.from(container.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Popeye sign')).toBe(true);
  });

  it('names the finger on a hand deformity and prints it', () => {
    const { container } = render(<Harness initial={wristNote()} />);
    click(container, 'Deformity');
    group(container, 'Digit', 'Index finger');
    click(container, 'Swan neck');
    expect(objective().observation![0]).toMatchObject({
      where: { region: 'Wrist / Hand', side: 'R', site: 'Swan neck', digit: 'Index finger' },
    });
    expect(screen.getByTestId('located-group-deformity').textContent).toContain('index finger');
  });

  it('stores degrees on a fixed flexion deformity at the knee', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.chiefComplaint.side = 'Left';
    const { container } = render(<Harness initial={p} />);
    click(container, 'Deformity');
    fireEvent.change(screen.getByLabelText('Degrees'), { target: { value: '12' } });
    click(container, 'Fixed flexion deformity');
    expect(objective().observation![0]).toMatchObject({
      where: { region: 'Knee', side: 'L', site: 'Fixed flexion deformity', degrees: 12 },
    });
    expect(screen.getByTestId('located-group-deformity').textContent).toContain('12°');
  });

  it('edits a token in place: side, grade and digit, without adding a second entry', () => {
    const p = wristNote();
    p.objective.observation = [
      { finding: 'Deformity', where: { region: 'Wrist / Hand', side: 'R', site: 'Swan neck' } },
    ];
    const { container } = render(<Harness initial={p} />);
    fireEvent.click(container.querySelector('button[aria-label^="Edit Deformity"]')!);
    const editor = screen.getByTestId('located-edit-observation');
    expect(editor).toBeTruthy();
    group(container, 'Edit side', 'L');
    group(container, 'Edit Deformity grade', 'Fixed');
    group(container, 'Edit digit', 'Ring finger');
    expect(objective().observation).toEqual([
      {
        finding: 'Deformity',
        grade: 'Fixed',
        where: { region: 'Wrist / Hand', side: 'L', site: 'Swan neck', digit: 'Ring finger' },
      },
    ]);
  });

  it('does not offer editing on an older entry with no location', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.objective.observation = [{ finding: 'Joint effusion', grade: 'Mild' }];
    const { container } = render(<Harness initial={p} />);
    expect(container.querySelector('button[aria-label^="Edit Effusion"]')).toBeNull();
  });
});
