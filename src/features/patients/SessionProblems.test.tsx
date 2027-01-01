// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Problem } from '@/domain/problems';
import type { RecordedArea } from '@/domain/recordedAreas';
import type { SessionProblem } from '@/domain/sessionNote';
import { PatientProblems } from './PatientProblems';
import { SessionProblems, type SinceLastNote } from './SessionProblems';

// A date of another year is shown with its year, so these run on a day of the year their notes are from.
beforeAll(() => void vi.useFakeTimers({ now: new Date('2026-12-30T06:00:00Z'), toFake: ['Date'] }));
afterAll(() => void vi.useRealTimers());

afterEach(cleanup);

const LIST: Problem[] = [
  { key: 'knee:Right', label: 'Right knee', status: 'active', main: true, lastOn: '2026-12-14', lastFrom: 'session', pain: [{ date: '2026-12-01', value: 7 }, { date: '2026-12-14', value: 4 }] },
  { key: 'lowBack', label: 'Low back', status: 'active', main: false, lastOn: '2026-12-14', lastFrom: 'session', pain: [], linkedTo: { key: 'knee:Right', label: 'Right knee' } },
  { key: 'shoulder:Left', label: 'Left shoulder', status: 'settled', main: false, lastOn: '2026-08-20', lastFrom: 'session', pain: [] },
];

let value: SessionProblem[] = [];
function Host({ start = [], list = LIST, since = null, readOnly = false, recorded = [], onFile }: { start?: SessionProblem[]; list?: Problem[]; since?: SinceLastNote | null; readOnly?: boolean; recorded?: RecordedArea[]; onFile?: string }) {
  const [v, set] = useState(start);
  value = v;
  return <SessionProblems list={list} value={v} recorded={recorded} conditionOnFile={onFile} sinceLastNote={since} readOnly={readOnly} onChange={set} />;
}
const btn = (name: string | RegExp) => screen.getByRole('button', { name });

describe('SessionProblems', () => {
  it('scores each problem on its own', () => {
    render(<Host start={[{ key: 'knee:Right', label: 'Right knee' }]} />);
    fireEvent.click(btn('Low back'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Right knee pain today' })).getByRole('button', { name: '3' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Low back pain today' })).getByRole('button', { name: '6' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Low back since last session' })).getByRole('button', { name: 'Worse' }));
    expect(value).toMatchObject([{ key: 'knee:Right', painNrs: 3 }, { key: 'lowBack', painNrs: 6, change: 'worse' }]);
    expect(screen.getByText(/Last pain 4\/10/)).toBeTruthy();
  });

  it('adds a new area with its side and a short start, leaving the others alone', () => {
    render(<Host start={[{ key: 'knee:Right', label: 'Right knee' }]} />);
    fireEvent.click(btn('+ New area'));
    fireEvent.click(btn('Upper limb'));
    fireEvent.click(btn('Elbow'));
    fireEvent.click(btn('Left'));
    fireEvent.click(btn('Injury'));
    expect(value).toMatchObject([{ key: 'knee:Right' }, { key: 'elbow:Left', label: 'Left elbow', onset: 'Injury' }]);
    expect(screen.getByText(/usually needs its own assessment/)).toBeTruthy();
    expect(screen.queryByTestId('new-area')).toBeNull();
  });

  it('the spine needs no side', () => {
    render(<Host list={[]} />);
    fireEvent.click(btn('+ New area'));
    fireEvent.click(btn('Low back'));
    expect(value).toEqual([{ key: 'lowBack', label: 'Low back' }]);
  });

  it('makes another problem the main one, and removes an earlier link', () => {
    render(<Host start={[{ key: 'lowBack', label: 'Low back' }]} />);
    fireEvent.click(btn('More'));
    fireEvent.click(btn('Main problem'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Low back linked to' })).getByRole('button', { name: 'Right knee' }));
    expect(value[0]).toMatchObject({ main: true, linkedTo: null });
  });

  it('says how old the last note is, and how long the patient was away', () => {
    const { rerender } = render(<Host since={{ noteOn: '2026-12-14', seenOn: '2026-12-21', daysAgo: 3, visits: 2, treatments: ['Exercise'] }} />);
    expect(screen.getByTestId('since-last-note').textContent).toBe('Last note 14/12, 2 visits since: Exercise.');
    rerender(<Host since={{ noteOn: '2026-07-14', seenOn: '2026-07-14', daysAgo: 163, visits: 0, treatments: [] }} />);
    expect(screen.getByTestId('since-last-note').textContent).toContain('Last seen 14/07, 163 days ago.');
  });

  it('offers areas known from earlier visits in one tap, as ongoing and never preselected', () => {
    render(<Host list={[]} onFile="ORIF rt shoulder" recorded={[{ area: 'shoulder', side: 'Right', key: 'shoulder:Right', label: 'Right shoulder', earlier: true }]} />);
    expect(screen.getByTestId('condition-on-file')).toHaveTextContent('ORIF rt shoulder');
    expect(value).toEqual([]);
    fireEvent.click(btn('Right shoulder'));
    expect(value).toEqual([{ key: 'shoulder:Right', label: 'Right shoulder' }]);
    expect(screen.getByRole('group', { name: 'Right shoulder since last session' })).toBeInTheDocument();
    expect(screen.queryByText('New')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Right shoulder' })).toHaveLength(1);
  });

  it('asks the side when the visits do not say it', () => {
    render(<Host list={[]} recorded={[{ area: 'shoulder', key: 'shoulder', label: 'Shoulder', earlier: true }]} />);
    fireEvent.click(btn('Shoulder'));
    expect(value).toEqual([]);
    fireEvent.click(within(screen.getByRole('group', { name: 'Side' })).getByRole('button', { name: 'Left' }));
    expect(value).toEqual([{ key: 'shoulder:Left', label: 'Left shoulder' }]);
    expect(screen.getByRole('group', { name: 'Left shoulder since last session' })).toBeInTheDocument();
  });

  it('a locked note shows only what was treated; one without problems shows nothing', () => {
    const { unmount } = render(<Host readOnly start={[{ key: 'lowBack', label: 'Low back', painNrs: 5 }]} />);
    expect(screen.queryByText('Right knee')).toBeNull();
    expect(screen.queryByRole('button', { name: '+ New area' })).toBeNull();
    unmount();
    render(<Host readOnly />);
    expect(screen.queryByTestId('session-problems')).toBeNull();
  });
});

describe('a question in one problem’s row', () => {
  it('shows only in the row it belongs to', () => {
    render(
      <SessionProblems
        list={LIST}
        value={[{ key: 'knee:Right', label: 'Right knee' }, { key: 'lowBack', label: 'Low back' }]}
        sinceLastNote={null}
        readOnly={false}
        inRow={(key) => (key === 'knee:Right' ? <p>The morning after</p> : null)}
        onChange={() => undefined}
      />
    );
    expect(screen.getAllByText('The morning after')).toHaveLength(1);
    expect(within(screen.getByRole('group', { name: 'Right knee' })).getByText('The morning after')).toBeInTheDocument();
  });
});

describe('PatientProblems', () => {
  it('lists active problems with their own trend, and settled ones on request', () => {
    render(<PatientProblems problems={LIST} />);
    expect(screen.getAllByTestId('patient-problem')).toHaveLength(2);
    expect(screen.getByText(/Main problem · Last treated 14\/12 · Pain\s7\s→\s4/)).toBeTruthy();
    expect(screen.getByText(/Linked to Right knee/)).toBeTruthy();
    fireEvent.click(btn('Settled (1)'));
    expect(screen.getAllByTestId('patient-problem')).toHaveLength(3);
    fireEvent.click(btn('Right knee details'));
    expect(within(screen.getByRole('list', { name: 'Right knee pain scores' })).getAllByRole('listitem')).toHaveLength(2);
  });
});
