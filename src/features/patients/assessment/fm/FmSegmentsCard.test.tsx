// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { readFm } from '@/domain/fm/fmPayload';
import { AssessmentUndoProvider } from '../AssessmentRefinements';
import { FmTabs, type EditorView } from './FmTabs';
import { FmSegmentsCard } from './FmSegmentsCard';
import { FmWorkspace } from './FmWorkspace';

afterEach(cleanup);

function Harness({ initial }: { initial?: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  const [view, setView] = useState<EditorView>('core');
  const [added, setAdded] = useState(false);
  return (
    <AssessmentUndoProvider>
      <FmTabs
        payload={payload}
        view={view}
        onView={setView}
        fmAdded={added}
        onAdded={setAdded}
        onChange={(u) => setPayload(u)}
        readOnly={false}
      />
      {view === 'fm' && (
        <FmWorkspace payload={payload} onChange={(u) => setPayload(u)} readOnly={false} />
      )}
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}
const read = () =>
  JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;

function ankle(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint = {
    ...p.chiefComplaint,
    complaintAreas: ['ankle', 'knee'],
    anatomicalRegion: 'Ankle / Foot',
    side: 'Right',
    since: '6+ months',
    onset: 'Sudden',
    primaryComplaint: ['Pain'],
    painProfile: { nrs: { current: 6 }, aggravating: ['Stairs ↓'], easing: [] },
    secondaryComplaints: [
      { id: 's1', complaintAreas: ['lowBack'], region: 'Lumbar Spine', side: 'Central' },
    ],
  };
  return p;
}

describe('FM tabs', () => {
  it('"+ FM" adds the tab and opens it; removing an empty FM needs no confirmation', () => {
    render(<Harness />);
    expect(screen.queryByRole('tab', { name: /FM/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ FM' }));
    expect(screen.getByTestId('fm-workspace')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Core' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove FM' }));
    expect(screen.queryByTestId('fm-workspace')).toBeNull();
    expect(screen.getByRole('button', { name: '+ FM' })).toBeTruthy();
  });
  it('a note that already holds FM data always shows the tab; removing it asks first and can be undone', () => {
    const p = ankle();
    p.modules = {
      fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '2' }] },
    };
    render(<Harness initial={p} />);
    expect(screen.getByRole('tab', { name: /FM/ }).textContent).toContain('1');
    fireEvent.click(screen.getByRole('button', { name: 'Remove FM' }));
    expect(screen.getByRole('alert').textContent).toContain('Remove FM and its 1 graded point');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(read().modules).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(readFm(read())?.cells).toHaveLength(1);
  });
});

describe('FM Card 1 — segments', () => {
  const open = (p: AssessmentPayloadV14) => {
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: '+ FM' }));
  };

  it('rows are read from the complaint: Primary then Concurrent, duration, trauma, suggested VRS', () => {
    open(ankle());
    const rows = screen.getAllByTestId('fm-seg-row');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('TA');
    expect(within(rows[0]).getByTestId('fm-duration-band').textContent).toContain('over 6 months'); // an older band-only duration stays visible
    expect((within(rows[0]).getByLabelText('TA trauma and onset') as HTMLSelectElement).value).toBe('Sudden');
    expect((within(rows[0]).getByLabelText('TA VRS') as HTMLInputElement).value).toBe('6');
    expect(rows[2].textContent).toContain('LU');
    expect(screen.getByTestId('fm-group-PaConc')).toBeTruthy();
    // Painful movements live behind one menu, so the row stays compact: nothing is listed until it is opened.
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'TA movements' }));
    // The menu is drawn in a portal (the table scrolls sideways and would clip it), so it is found on the screen.
    const menu = within(screen.getByRole('group', { name: 'TA painful movements' }));
    expect(menu.getByRole('checkbox', { name: 'Stairs ↓' })).toBeTruthy();
    expect(menu.getByText('From the complaint')).toBeTruthy();
  });

  it('side is a quiet dropdown (default from the complaint) that writes to the complaint it came from (primary, concurrent), keeping VRS with the row', () => {
    open(ankle());
    const rows = screen.getAllByTestId('fm-seg-row');
    // VRS typed on GE (Right) first, then the primary side changes: the row and its VRS move together
    fireEvent.change(within(rows[1]).getByLabelText('GE VRS'), { target: { value: '4' } });
    fireEvent.change(within(screen.getAllByTestId('fm-seg-row')[0]).getByLabelText('TA side'), { target: { value: 'Left' } });
    const p = read();
    expect(p.chiefComplaint.side).toBe('Left');
    expect(readFm(p)?.segments).toEqual([{ segment: 'GE', side: 'Left', vrs: 4 }]);
    expect((within(screen.getAllByTestId('fm-seg-row')[0]).getByLabelText('TA side') as HTMLSelectElement).value).toBe('Left');
  });

  it('onset (with trauma) and duration are editable and write to the Chief complaint; a date-derived duration stays read-only', () => {
    open(ankle());
    const row = () => screen.getAllByTestId('fm-seg-row')[0];
    fireEvent.change(within(row()).getByLabelText('TA trauma and onset'), { target: { value: 'Insidious' } });
    expect(read().chiefComplaint.onset).toBe('Insidious');
    fireEvent.change(within(row()).getByLabelText('TA duration'), { target: { value: '8' } });
    fireEvent.change(within(row()).getByLabelText('TA duration unit'), { target: { value: 'months' } });
    expect(read().chiefComplaint.sinceExact).toEqual({ n: 8, unit: 'months' });
    expect(read().chiefComplaint.since).toBe('6+ months');
    fireEvent.change(within(row()).getByLabelText('TA duration'), { target: { value: '' } });
    expect(read().chiefComplaint.sinceExact).toBeUndefined();
  });

  it('a segment added from FM with nothing recorded offers its region\'s common movements, and tapping one keeps it', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['knee'], anatomicalRegion: 'Knee', side: 'Right' };
    open(p);
    const row = screen.getAllByTestId('fm-seg-row')[0];
    fireEvent.click(within(row).getByRole('button', { name: 'GE movements' }));
    const menu = () => within(screen.getByRole('group', { name: 'GE painful movements' }));
    expect(menu().getByText('Common for knee')).toBeTruthy();
    fireEvent.click(menu().getByRole('checkbox', { name: 'Flexion' }));
    expect(readFm(read())?.segments?.[0].painful).toEqual(['Flexion']);
    // The chosen one stays as a chip; unticking it in the menu removes it again.
    fireEvent.click(menu().getByRole('checkbox', { name: 'Flexion' }));
    expect(readFm(read())?.segments).toBeUndefined();
  });

  it('a midline segment has no side toggle', () => {
    open(ankle());
    const lu = screen.getAllByTestId('fm-seg-row')[2];
    expect(within(lu).queryByLabelText('LU side')).toBeNull();
  });

  it('VRS is a plain 0–10 field with a /10 hint: digits only, held to 10', () => {
    open(ankle());
    const row = screen.getAllByTestId('fm-seg-row')[0];
    const field = within(row).getByLabelText('TA VRS') as HTMLInputElement;
    expect(field.type).toBe('text');
    expect(row.textContent).toContain('/10');
    fireEvent.change(field, { target: { value: '7x' } });
    expect(readFm(read())?.segments?.[0]).toMatchObject({ segment: 'TA', vrs: 7 });
    fireEvent.change(field, { target: { value: '99' } });
    expect(readFm(read())?.segments?.[0]).toMatchObject({ vrs: 10 });
  });

  it('typing a VRS and picking painful movements are saved as FM-only data', () => {
    open(ankle());
    const row = screen.getAllByTestId('fm-seg-row')[1];
    fireEvent.change(within(row).getByLabelText('GE VRS'), { target: { value: '4' } });
    fireEvent.click(within(row).getByRole('button', { name: 'GE movements' }));
    const other = screen.getByLabelText('GE other painful movement');
    fireEvent.change(other, { target: { value: 'Kneeling' } });
    fireEvent.keyDown(other, { key: 'Enter' });
    expect(readFm(read())?.segments).toEqual([
      { segment: 'GE', side: 'Right', vrs: 4, painful: ['Kneeling'] },
    ]);
  });

  it('adding a one-area segment under Primary joins the complaint, with an Undo note', () => {
    const p = ankle();
    p.chiefComplaint.complaintAreas = ['ankle'];
    open(p);
    fireEvent.click(
      within(screen.getByTestId('fm-group-SiPa')).getByRole('button', { name: '+ Add segment' })
    );
    fireEvent.click(
      within(screen.getByTestId('fm-seg-picker')).getByRole('button', { name: /GE Knee/ })
    );
    expect(read().chiefComplaint.complaintAreas).toEqual(['ankle', 'knee']);
    expect(screen.getAllByTestId('fm-seg-row')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(read().chiefComplaint.complaintAreas).toEqual(['ankle']);
  });

  it('a segment with several areas asks which area', () => {
    const p = ankle();
    p.chiefComplaint.complaintAreas = ['ankle', 'knee'];
    open(p);
    fireEvent.click(
      within(screen.getByTestId('fm-group-SiPa')).getByRole('button', { name: '+ Add segment' })
    );
    fireEvent.click(
      within(screen.getByTestId('fm-seg-picker')).getByRole('button', { name: /CX Hip/ })
    );
    const which = screen.getByRole('group', { name: 'Which area' });
    expect(which.textContent).toContain('covers several areas');
    fireEvent.click(within(which).getByRole('button', { name: 'Thigh' }));
    expect(read().chiefComplaint.complaintAreas).toEqual(['ankle', 'knee', 'thigh']);
  });

  it('an off-chain segment asks: Add as secondary complaint', () => {
    open(ankle());
    fireEvent.click(
      within(screen.getByTestId('fm-group-SiPa')).getByRole('button', { name: '+ Add segment' })
    );
    const picker = screen.getByTestId('fm-seg-picker');
    fireEvent.click(within(picker).getByRole('button', { name: 'Upper limb' }));
    fireEvent.click(within(picker).getByRole('button', { name: /CA Wrist/ }));
    expect(screen.getByTestId('fm-seg-blocked').textContent).toContain('not next to');
    expect(read().chiefComplaint.complaintAreas).toEqual(['ankle', 'knee']);
    fireEvent.click(screen.getByRole('button', { name: 'Add as secondary complaint' }));
    expect(read().chiefComplaint.secondaryComplaints?.map((s) => s.complaintAreas)).toEqual([
      ['lowBack'],
      ['wrist'],
    ]);
  });

  it('adding under Concurrent creates a secondary complaint', () => {
    open(ankle());
    fireEvent.click(
      within(screen.getByTestId('fm-group-PaConc')).getByRole('button', { name: '+ Add segment' })
    );
    const picker = screen.getByTestId('fm-seg-picker');
    fireEvent.click(within(picker).getByRole('button', { name: 'Upper limb' }));
    fireEvent.click(within(picker).getByRole('button', { name: /DI Hand/ }));
    expect(read().chiefComplaint.secondaryComplaints?.map((s) => s.complaintAreas)).toEqual([
      ['lowBack'],
      ['hand'],
    ]);
  });

  it('removing a row removes its area from the complaint (Undo restores); the joining area is refused', () => {
    const p = ankle();
    p.chiefComplaint.complaintAreas = ['ankle', 'knee', 'hip'];
    open(p);
    fireEvent.click(screen.getByRole('button', { name: 'Remove GE' }));
    expect(screen.getByTestId('fm-seg-note').textContent).toContain('joins the other areas');
    fireEvent.click(screen.getByRole('button', { name: 'Remove CX' }));
    expect(read().chiefComplaint.complaintAreas).toEqual(['ankle', 'knee']);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(read().chiefComplaint.complaintAreas).toEqual(['ankle', 'knee', 'hip']);
  });

  it('FM changing a confirmed carried complaint flips it to "from the last assessment"', () => {
    const p = ankle();
    p.chiefComplaintCarried = { from: '2026-11-01', confirmed: true };
    open(p);
    fireEvent.click(
      within(screen.getByTestId('fm-group-PaConc')).getByRole('button', { name: '+ Add segment' })
    );
    fireEvent.click(
      within(screen.getByTestId('fm-seg-picker')).getByRole('button', { name: /GE Knee/ })
    );
    expect(read().chiefComplaintCarried?.confirmed).toBe(false);
  });

  it('a head complaint offers CP / CP1 / CP2 / CP3 on its row', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      complaintAreas: ['head'],
      anatomicalRegion: 'Head / Face',
    };
    open(p);
    const head = screen.getByRole('group', { name: 'Head segment' });
    fireEvent.click(within(head).getByRole('button', { name: 'CP2' }));
    expect(readFm(read())?.segments).toEqual([{ segment: 'CP2' }]);
    expect(screen.getAllByTestId('fm-seg-row')[0].textContent).toContain('CP2');
  });
});

describe('FM Card 1 — header and phone layout', () => {
  it("the card has Core's header band; on a phone each segment is a block with labelled fields", () => {
    function PhoneHarness() {
      const [payload, setPayload] = useState<AssessmentPayloadV14>(() => ankle());
      return (
        <AssessmentUndoProvider>
          <FmSegmentsCard
            payload={payload}
            onChange={(u) => setPayload(u)}
            readOnly={false}
            isPhone
          />
          <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
        </AssessmentUndoProvider>
      );
    }
    render(<PhoneHarness />);
    expect(screen.getByRole('heading', { name: 'Segments' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    const rows = screen.getAllByTestId('fm-seg-row');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('Duration')).toBeTruthy();
    fireEvent.change(within(rows[1]).getByLabelText('GE VRS'), { target: { value: '3' } });
    expect(readFm(read())?.segments).toEqual([{ segment: 'GE', side: 'Right', vrs: 3 }]);
  });
});
