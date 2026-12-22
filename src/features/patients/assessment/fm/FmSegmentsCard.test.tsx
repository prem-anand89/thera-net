// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { readFm } from '@/domain/fm/fmPayload';
import { AssessmentUndoProvider } from '../AssessmentRefinements';
import { FmSegmentsCard } from './FmSegmentsCard';
import { FmWorkspace } from './FmWorkspace';

afterEach(cleanup);

function Harness({ initial }: { initial?: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <AssessmentUndoProvider>
      <FmWorkspace payload={payload} onChange={(u) => setPayload(u)} readOnly={false} />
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

describe('FM Card 1 — segments', () => {
  const open = (p: AssessmentPayloadV14) => {
    render(<Harness initial={p} />);
  };

  const pri = () => within(screen.getByTestId('fm-group-SiPa'));

  it('one row per complaint: the segment codes on one line, the facts once (owner, 2026-12-03)', () => {
    open(ankle());
    const codes = screen.getAllByTestId('fm-seg-row');
    expect(codes.map((c) => c.textContent?.replace('✕', ''))).toEqual(['TA', 'GE', 'LU']);
    expect(pri().getAllByTestId('fm-seg-row')).toHaveLength(2); // TA and GE share the primary row
    expect(pri().queryByText(/Chief complaint/)).toBeNull(); // no "↳ Chief complaint" under each segment
    expect(pri().queryByRole('button', { name: '+ Segment' })).toBeNull();
    const vrsHeads = screen.getAllByRole('columnheader', { name: 'VRS (n-M)' });
    expect(vrsHeads).toHaveLength(2);
    expect(vrsHeads[0].className).toContain('normal-case');
    expect(vrsHeads[0].className).not.toContain('uppercase');
    expect(screen.queryAllByRole('columnheader', { name: 'Severity' })).toHaveLength(0);
    expect(pri().getByRole('button', { name: 'Remove TA' }).className).toContain('min-h-7');
    expect(pri().getByRole('button', { name: 'Remove TA' }).className).toContain('min-w-6');
    expect(pri().queryByTestId('fm-duration-band')).toBeNull();
    // Closed Since cell shows the legacy band greyed; clicking opens the portalled popover.
    expect(pri().getByRole('button', { name: 'TA since' }).textContent).toContain('over 6 months');
    expect((pri().getByLabelText('TA trauma and onset') as HTMLSelectElement).value).toBe('Sudden');
    expect((pri().getByLabelText('TA pain now') as HTMLInputElement).value).toBe('6');
    expect(pri().queryByLabelText('GE pain now')).toBeNull(); // one pain for the complaint
    const con = within(screen.getByTestId('fm-group-PaConc'));
    expect(con.getByLabelText('LU pain now')).toBeTruthy();
    expect(con.getByLabelText('LU pain max')).toBeTruthy();
    // Painful movements: one line that opens a menu; nothing is listed until it is opened.
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(pri().getByRole('button', { name: 'TA movements' }).textContent).toContain('Stairs ↓');
    fireEvent.click(pri().getByRole('button', { name: 'TA movements' }));
    // The menu is drawn in a portal (the table scrolls sideways and would clip it), so it is found on the screen.
    const menu = within(screen.getByRole('group', { name: 'TA painful movements' }));
    expect((menu.getByRole('checkbox', { name: 'Stairs ↓' }) as HTMLInputElement).checked).toBe(true);
    expect(menu.getByText('Common for ankle / foot')).toBeTruthy();
  });

  it('side is a quiet dropdown that writes to the complaint it came from', () => {
    open(ankle());
    fireEvent.change(pri().getByLabelText('TA side'), { target: { value: 'Left' } });
    expect(read().chiefComplaint.side).toBe('Left');
    expect((pri().getByLabelText('TA side') as HTMLSelectElement).value).toBe('Left');
  });

  it('onset (with trauma) and duration are editable via the Since popover and write to the Chief complaint', () => {
    open(ankle());
    fireEvent.change(pri().getByLabelText('TA trauma and onset'), { target: { value: 'Insidious' } });
    expect(read().chiefComplaint.onset).toBe('Insidious');
    const sinceBtn = pri().getByRole('button', { name: 'TA since' });
    fireEvent.click(sinceBtn);
    const pop = within(screen.getByRole('group', { name: 'TA duration' }));
    expect(document.activeElement).toBe(pop.getByLabelText('TA duration number'));
    expect(pop.queryByRole('button', { name: '+ to' })).toBeNull();
    expect(pop.queryByRole('button', { name: 'Done' })).toBeNull();
    fireEvent.change(pop.getByLabelText('TA duration number'), { target: { value: '8' } });
    fireEvent.change(pop.getByLabelText('TA duration unit'), { target: { value: 'months' } });
    expect(read().chiefComplaint.sinceExact).toEqual({ n: 8, unit: 'months' });
    expect(read().chiefComplaint.since).toBe('6+ months');
    fireEvent.change(pop.getByLabelText('TA first started number'), { target: { value: '3' } });
    expect(read().chiefComplaint.firstEpisode).toEqual({ n: 3, unit: 'years' });
    // Resizing while focused in "First started" does not steal focus back to the Since number field.
    const firstInput = pop.getByLabelText('TA first started number');
    firstInput.focus();
    fireEvent(window, new Event('resize'));
    expect(document.activeElement).toBe(firstInput);
    // Enter closes the popover, returns focus to the cell, and shows "first 3 years ago" underneath.
    fireEvent.keyDown(pop.getByLabelText('TA first started number'), { key: 'Enter' });
    expect(screen.queryByRole('group', { name: 'TA duration' })).toBeNull();
    expect(document.activeElement).toBe(sinceBtn);
    expect(sinceBtn.textContent).toContain('8 months');
    expect(sinceBtn.textContent).toContain('first 3 years ago');
    fireEvent.click(sinceBtn);
    fireEvent.change(screen.getByLabelText('TA duration number'), { target: { value: '' } });
    expect(read().chiefComplaint.sinceExact).toBeUndefined();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'TA duration' })).toBeNull();
    expect(document.activeElement).toBe(sinceBtn);
    fireEvent.change(pri().getByLabelText('TA Rec/Con'), { target: { value: 'Con' } });
    expect(read().chiefComplaint.painProfile?.pattern).toBe('Constant');
  });

  it('Since popover hides First started for First episodes and preserves saved ranges and legacy units when opened and closed', () => {
    const p = ankle();
    p.chiefComplaint.sinceExact = { n: 15, unit: 'years', to: 20 };
    p.chiefComplaint.firstEpisode = { n: 2, unit: 'weeks' };
    open(p);
    expect(pri().getByRole('button', { name: 'TA since' }).textContent).toContain('15–20 years');
    expect(pri().getByRole('button', { name: 'TA since' }).textContent).toContain('first 2 weeks ago');
    fireEvent.click(pri().getByRole('button', { name: 'TA since' }));
    expect((screen.getByLabelText('TA first started unit') as HTMLSelectElement).value).toBe('weeks');
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('group', { name: 'TA duration' })).toBeNull();
    expect(read().chiefComplaint.sinceExact).toEqual({ n: 15, unit: 'years', to: 20 });
    expect(read().chiefComplaint.firstEpisode).toEqual({ n: 2, unit: 'weeks' });

    // Empty secondary complaint shows "Add duration"
    const con = within(screen.getByTestId('fm-group-PaConc'));
    expect(con.getByRole('button', { name: 'LU since' }).textContent).toBe('Add duration');

    // Primary with episodePattern === 'First' hides First started
    cleanup();
    const first = ankle();
    first.chiefComplaint.episodePattern = 'First';
    open(first);
    fireEvent.click(pri().getByRole('button', { name: 'TA since' }));
    expect(screen.queryByLabelText('TA first started number')).toBeNull();

    // Derived-from-date duration stays read-only, while First started can still be added/edited in the popover
    cleanup();
    const derived = ankle();
    derived.chiefComplaint.sinceDerivedFrom = 'injuryDate';
    derived.chiefComplaint.episodePattern = 'Recurrent';
    open(derived);
    fireEvent.click(pri().getByRole('button', { name: 'TA since' }));
    expect(screen.queryByLabelText('TA duration number')).toBeNull();
    const firstInp = screen.getByLabelText('TA first started number');
    expect(document.activeElement).toBe(firstInp);
    fireEvent.change(firstInp, { target: { value: '4' } });
    expect(read().chiefComplaint.firstEpisode).toEqual({ n: 4, unit: 'years' });
  });

  it('pain and painful movements are the complaint\'s own: typed here, they change the Chief complaint', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['knee'], anatomicalRegion: 'Knee', side: 'Right' };
    open(p);
    const field = pri().getByLabelText('GE pain now') as HTMLInputElement;
    expect(field.type).toBe('text');
    fireEvent.change(field, { target: { value: '7x' } });
    expect(read().chiefComplaint.painProfile?.nrs.current).toBe(7);
    fireEvent.change(field, { target: { value: '99' } });
    expect(read().chiefComplaint.painProfile?.nrs.current).toBe(10);
    fireEvent.change(pri().getByLabelText('GE pain max'), { target: { value: '9' } });
    expect(read().chiefComplaint.painProfile?.nrs.worst).toBe(9);
    fireEvent.click(pri().getByRole('button', { name: 'GE movements' }));
    const menu = () => within(screen.getByRole('group', { name: 'GE painful movements' }));
    expect(menu().getByText('Common for knee')).toBeTruthy();
    fireEvent.click(menu().getByRole('checkbox', { name: 'Flexion' }));
    const other = screen.getByLabelText('GE other painful movement');
    fireEvent.change(other, { target: { value: 'Kneeling' } });
    fireEvent.keyDown(other, { key: 'Enter' });
    expect(read().chiefComplaint.painProfile?.aggravating).toEqual(['Flexion', 'Kneeling']);
    expect(readFm(read())?.segments).toBeUndefined(); // nothing FM-only
    fireEvent.click(menu().getByRole('checkbox', { name: 'Flexion' }));
    expect(read().chiefComplaint.painProfile?.aggravating).toEqual(['Kneeling']);
  });

  it('a concurrent complaint\'s pain is 0–10 NRS shared with Core both ways, while legacy severity stays readable (C11)', () => {
    const p = ankle();
    p.chiefComplaint.secondaryComplaints![0].severity = 'Moderate';
    open(p);
    const con = within(screen.getByTestId('fm-group-PaConc'));
    expect(con.getByText('Moderate')).toBeTruthy();
    fireEvent.change(con.getByLabelText('LU pain now'), { target: { value: '4' } });
    fireEvent.change(con.getByLabelText('LU pain max'), { target: { value: '7' } });
    expect(read().chiefComplaint.secondaryComplaints?.[0].nrs).toEqual({ current: 4, worst: 7 });
  });

  it('a complaint whose segments are all midline has no side', () => {
    open(ankle());
    expect(within(screen.getByTestId('fm-group-PaConc')).queryByLabelText('LU side')).toBeNull();
  });

  it('adding a one-area segment under Primary joins the complaint, with an Undo note', () => {
    const p = ankle();
    p.chiefComplaint.complaintAreas = ['ankle'];
    open(p);
    fireEvent.click(screen.getByRole('button', { name: '+ Primary segment' }));
    fireEvent.click(
      within(screen.getByTestId('fm-seg-picker')).getByRole('button', { name: /GE Knee/ })
    );
    expect(read().chiefComplaint.complaintAreas).toEqual(['ankle', 'knee']);
    expect(pri().getAllByTestId('fm-seg-row')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(read().chiefComplaint.complaintAreas).toEqual(['ankle']);
  });

  it('a segment with several areas asks which area', () => {
    const p = ankle();
    p.chiefComplaint.complaintAreas = ['ankle', 'knee'];
    open(p);
    fireEvent.click(screen.getByRole('button', { name: '+ Primary segment' }));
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
    fireEvent.click(screen.getByRole('button', { name: '+ Primary segment' }));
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
    fireEvent.click(screen.getByRole('button', { name: '+ Concurrent complaint' }));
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
    fireEvent.click(screen.getByRole('button', { name: '+ Concurrent complaint' }));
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
  it("the card has Core's header band; on a phone each complaint is a block with labelled fields", () => {
    function PhoneHarness() {
      const [payload, setPayload] = useState<AssessmentPayloadV14>(() => ankle());
      return (
        <AssessmentUndoProvider>
          <FmSegmentsCard payload={payload} onChange={(u) => setPayload(u)} readOnly={false} isPhone />
          <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
        </AssessmentUndoProvider>
      );
    }
    render(<PhoneHarness />);
    expect(screen.getByRole('heading', { name: 'Segments' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getAllByTestId('fm-seg-row')).toHaveLength(3);
    const group = within(screen.getByTestId('fm-group-SiPa'));
    expect(group.getByText('Since')).toBeTruthy();
    fireEvent.change(group.getByLabelText('TA pain now'), { target: { value: '3' } });
    expect(read().chiefComplaint.painProfile?.nrs.current).toBe(3);
  });
});

describe('FM Card 1 — portalled popovers on scroll and resize (F1)', () => {
  const mockRect = (el: Element, top: number, bottom: number) => {
    Object.defineProperty(el, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        top,
        bottom,
        left: 40,
        right: 160,
        width: 120,
        height: bottom - top,
        x: 40,
        y: top,
        toJSON: () => ({}),
      }),
    });
  };

  it('Since popover stays open on small scroll and resize, and closes when scrolled above the sticky header or inside a pop-up container', () => {
    function Wrapped() {
      const [payload, setPayload] = useState<AssessmentPayloadV14>(() => ankle());
      return (
        <div
          data-testid="scroll-host"
          style={{ ['--assess-bar-h' as string]: '80px' }}
        >
          <AssessmentUndoProvider>
            <FmWorkspace payload={payload} onChange={(u) => setPayload(u)} readOnly={false} />
          </AssessmentUndoProvider>
        </div>
      );
    }
    document.documentElement.style.setProperty('--app-header-h', '56px');
    try {
      render(<Wrapped />);
      const sinceBtn = screen.getByRole('button', { name: 'TA since' });
      mockRect(sinceBtn, 220, 252);
      fireEvent.click(sinceBtn);
      expect(screen.getByRole('group', { name: 'TA duration' })).toBeTruthy();

      // Small scroll keeping button visible below 136px pinned header: stays open.
      mockRect(sinceBtn, 160, 192);
      fireEvent(window, new Event('scroll'));
      expect(screen.getByRole('group', { name: 'TA duration' })).toBeTruthy();

      // Resize (e.g. soft keyboard opening): never closes.
      fireEvent(window, new Event('resize'));
      expect(screen.getByRole('group', { name: 'TA duration' })).toBeTruthy();

      // Button scrolls above the sticky header (bottom 120 < 136): closes.
      mockRect(sinceBtn, 88, 120);
      fireEvent(window, new Event('scroll'));
      expect(screen.queryByRole('group', { name: 'TA duration' })).toBeNull();

      // Inside a nested scrolling container (session FM pop-up): closes when button leaves the container band.
      const host = screen.getByTestId('scroll-host');
      mockRect(host, 100, 500);
      mockRect(sinceBtn, 200, 232);
      fireEvent.click(sinceBtn);
      expect(screen.getByRole('group', { name: 'TA duration' })).toBeTruthy();
      mockRect(sinceBtn, 50, 82);
      fireEvent.scroll(host);
      expect(screen.queryByRole('group', { name: 'TA duration' })).toBeNull();
    } finally {
      document.documentElement.style.removeProperty('--app-header-h');
    }
  });

  it('PainfulMovementsCell ignores scrolls inside its list, stays open on resize/small scroll, and closes when scrolled away', () => {
    render(<Harness initial={ankle()} />);
    const btn = screen.getByRole('button', { name: 'TA movements' });
    mockRect(btn, 220, 252);
    fireEvent.click(btn);
    const menu = screen.getByRole('group', { name: 'TA painful movements' });

    // Scrolling inside the menu list itself must not close it even if anchor rect were near edge.
    fireEvent.scroll(menu);
    expect(screen.getByRole('group', { name: 'TA painful movements' })).toBeTruthy();

    // Small scroll keeping button in view: stays open.
    mockRect(btn, 180, 212);
    fireEvent(window, new Event('scroll'));
    expect(screen.getByRole('group', { name: 'TA painful movements' })).toBeTruthy();

    // Resize: stays open.
    fireEvent(window, new Event('resize'));
    expect(screen.getByRole('group', { name: 'TA painful movements' })).toBeTruthy();

    // Scrolled above viewport: closes.
    mockRect(btn, -50, -18);
    fireEvent(window, new Event('scroll'));
    expect(screen.queryByRole('group', { name: 'TA painful movements' })).toBeNull();
  });
});

describe('FM Card 1 — + Int row action (C9)', () => {
  it('offers + Int regardless of lens and adds an FM-only Internal row with Undo', () => {
    const p = ankle(); // MSK-only (no Internal lens)
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Int' }));
    const picker = screen.getByTestId('fm-seg-picker');
    expect(picker.textContent).toContain('Add to internal:');
    fireEvent.click(within(picker).getByRole('button', { name: 'Spine & trunk' }));
    fireEvent.click(within(picker).getByRole('button', { name: /LU Lumbar Spine/ }));
    expect(readFm(read())?.segments).toEqual([{ segment: 'LU', role: 'Int' }]);
    const intGroup = screen.getByTestId('fm-group-Int');
    expect(within(intGroup).getAllByTestId('fm-seg-row')).toHaveLength(1);
    // Chief complaint is untouched
    expect(read().chiefComplaint.complaintAreas).toEqual(['ankle', 'knee']);
    // Undo removes the added Int row
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(readFm(read())?.segments).toBeUndefined();
  });
});
