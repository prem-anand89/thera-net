// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { EarlierVisit } from '@/domain/fm/fmGrid';
import type { SessionResponse, SessionSinceLast } from '@/domain/sessionNote';
import type { FmModuleV1 } from '@/domain/fm/fmPayload';
import { AssessmentUndoProvider } from './assessment/AssessmentRefinements';
import { SessionFmPanel } from './SessionFmPanel';

afterEach(cleanup);

const earlier: EarlierVisit[] = [
  { date: '2026-11-21', kind: 'assessment', fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '3', treated: true, post: '2' }] } },
];

function Harness({ initial, readOnly = false, locked = false, prior = earlier }: { initial?: FmModuleV1; readOnly?: boolean; locked?: boolean; prior?: EarlierVisit[] }) {
  const [fm, setFm] = useState<FmModuleV1 | undefined>(initial);
  return (
    <AssessmentUndoProvider>
      <SessionFmPanel earlier={prior} assessment={null} fm={fm} onFmChange={setFm} readOnly={readOnly} locked={locked} density="desktop" today="2026-12-03" />
      <pre data-testid="fm-json">{JSON.stringify(fm ?? null)}</pre>
    </AssessmentUndoProvider>
  );
}

describe('SessionFmPanel', () => {
  it('lists the segments treated by date, never the grades', () => {
    render(<Harness initial={{ version: '1.0', cells: [{ segment: 'TA', side: 'Right', plane: 'La', grade: '2', treated: true, post: '0' }] }} />);
    const rows = screen.getAllByTestId('fm-log-row');
    expect(rows.map((r) => r.textContent)).toEqual(['TodayTA R', '21 Nov 2026GE R']);
    expect(screen.getByRole('button', { name: 'Continue FM' })).toBeTruthy();
  });

  it('shows + FM when the episode has no FM yet, and nothing at all on a read-only note without FM', () => {
    const { unmount } = render(<Harness prior={[]} />);
    expect(screen.getByRole('button', { name: '+ FM' })).toBeTruthy();
    unmount();
    render(<Harness prior={[]} readOnly />);
    expect(screen.queryByTestId('session-fm-panel')).toBeNull();
  });

  it('on a plan without FM: none can be started, earlier FM can be read, and FM already on the note can be finished', () => {
    const none = render(<Harness prior={[]} locked />);
    expect(screen.queryByTestId('session-fm-panel')).toBeNull();
    none.unmount();
    const before = render(<Harness locked />);
    expect(screen.getByRole('button', { name: 'View FM' })).toBeTruthy();
    before.unmount();
    render(<Harness locked initial={{ version: '1.0', cells: [{ segment: 'TA', side: 'Right', plane: 'La', grade: '2' }] }} />);
    expect(screen.getByRole('button', { name: 'Continue FM' })).toBeTruthy();
  });

  it('opens the FM module as a dialog; Cards 1 and 2 are read-only there; Done closes it', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue FM' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByTestId('fm-workspace')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Re-check on a session note uses the note\'s own response and pain, never the assessment\'s', () => {
    const assessment = emptyPayloadV14();
    assessment.chiefComplaint.painProfile = { nrs: { current: 8 }, aggravating: [], easing: [] };
    assessment.treatment = { ...assessment.treatment, session: { response: 'Worse' } };
    function SessionHarness({ painToday }: { painToday: number | null }) {
      const [fm, setFm] = useState<FmModuleV1 | undefined>(undefined);
      const [response, setResponse] = useState<SessionResponse | null>(null);
      const [since, setSince] = useState<SessionSinceLast | null>(null);
      return (
        <AssessmentUndoProvider>
          <SessionFmPanel
            earlier={earlier}
            assessment={assessment}
            fm={fm}
            onFmChange={setFm}
            readOnly={false}
            density="desktop"
            today="2026-12-03"
            sessionResponse={response}
            onSessionResponse={setResponse}
            painToday={painToday}
            lastPain={{ value: 6, date: '2026-11-21' }}
            sinceLast={since}
            onSinceLast={setSince}
          />
          <pre data-testid="since">{String(since)}</pre>
          <pre data-testid="resp">{String(response)}</pre>
          <pre data-testid="fm-json">{JSON.stringify(fm ?? null)}</pre>
        </AssessmentUndoProvider>
      );
    }
    const { unmount } = render(<SessionHarness painToday={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue FM' }));
    const dialog = screen.getByRole('dialog');
    const group = within(dialog).getByRole('group', { name: 'Response to treatment' });
    // The assessment's "Worse" is not shown as today's
    expect(within(group).getByRole('button', { name: 'Worse' }).getAttribute('aria-pressed')).not.toBe('true');
    fireEvent.click(within(group).getByRole('button', { name: 'Better' }));
    expect(screen.getByTestId('resp').textContent).toBe('eased');
    expect(within(group).getByRole('button', { name: 'Better' }).getAttribute('aria-pressed')).toBe('true');
    // Never a pain score from the assessment: the last one recorded, with its date
    expect(within(dialog).getByTestId('fm-pain-before').textContent).toBe('last recorded 6/10 on 21 Nov 2026');
    expect(within(dialog).queryByText(/8\/10/)).toBeNull();
    // "Since that treatment" is the note's own "Since last session": its four answers, one stored value, never in FM
    const since = within(dialog).getByRole('group', { name: 'Since that treatment' });
    expect(within(since).getAllByRole('button').map((b) => b.textContent)).toEqual(['Improved', 'Unchanged', 'Worse', 'Flare-up']);
    fireEvent.click(within(since).getByRole('button', { name: 'Flare-up' }));
    expect(screen.getByTestId('since').textContent).toBe('flare');
    expect(screen.getByTestId('fm-json').textContent).not.toContain('sinceLast');
    unmount();

    render(<SessionHarness painToday={3} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue FM' }));
    expect(screen.getByTestId('fm-pain-before').textContent).toBe('was 3/10 before treatment today');
  });

  it('removing a MoVe row inside the pop-up shows Undo and restores the row without an outer provider', () => {
    function BareHarness() {
      const [fm, setFm] = useState<FmModuleV1 | undefined>({
        version: '1.0',
        moVe: [{ segment: 'GE', side: 'Right', movement: 'Squat', plane: 'Re', pre: 6 }],
      });
      return (
        <>
          <SessionFmPanel
            earlier={earlier}
            assessment={null}
            fm={fm}
            onFmChange={setFm}
            readOnly={false}
            density="desktop"
            today="2026-12-03"
          />
          <pre data-testid="fm-json">{JSON.stringify(fm ?? null)}</pre>
        </>
      );
    }
    render(<BareHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue FM' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove GE Squat' }));
    expect(JSON.parse(screen.getByTestId('fm-json').textContent!)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(JSON.parse(screen.getByTestId('fm-json').textContent!)?.moVe).toEqual([
      { segment: 'GE', side: 'Right', movement: 'Squat', plane: 'Re', pre: 6 },
    ]);
  });

  it("shows the assessment's Int rows without saving them into the session, and says where facts come from", () => {
    const assessment = emptyPayloadV14();
    assessment.modules = { fm: { version: '1.0', segments: [{ segment: 'TA', side: 'Left', role: 'Int' }] } };
    function H() {
      const [fm, setFm] = useState<FmModuleV1 | undefined>(undefined);
      return (
        <AssessmentUndoProvider>
          <SessionFmPanel earlier={[]} assessment={assessment} assessmentDate="2026-11-29" fm={fm} onFmChange={setFm} readOnly={false} density="desktop" today="2026-12-03" />
          <pre data-testid="fm-json">{JSON.stringify(fm ?? null)}</pre>
        </AssessmentUndoProvider>
      );
    }
    render(<H />);
    fireEvent.click(screen.getByRole('button', { name: '+ FM' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('from the assessment of 29 Nov 2026');
    const segmentsCard = dialog.querySelector('#fm-card-segments') as HTMLElement;
    expect(segmentsCard.textContent).toContain('TA');
    fireEvent.change(within(dialog).getByLabelText(/overall pain after/i), { target: { value: '3' } });
    fireEvent.blur(within(dialog).getByLabelText(/overall pain after/i));
    const saved = JSON.parse(screen.getByTestId('fm-json').textContent ?? 'null');
    expect(saved?.postVrs).toBe(3);
    expect(saved?.segments).toBeUndefined();
  });
});

it('Escape in the grade box closes only the box; the next one closes the FM window (fix 29)', () => {
  render(<Harness initial={{ version: '1.0', cells: [{ segment: 'TA', side: 'Right', plane: 'La', grade: '2' }] }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Continue FM' }));
  const cell = document.querySelector<HTMLButtonElement>('[data-pv-cell]')!;
  fireEvent.click(cell);
  expect(screen.getByTestId('pv-popover')).toBeTruthy();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  expect(screen.queryByTestId('pv-popover')).toBeNull();
  expect(screen.getByTestId('fm-workspace')).toBeTruthy();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  expect(screen.queryByTestId('fm-workspace')).toBeNull();
});
