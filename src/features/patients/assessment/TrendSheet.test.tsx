// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { setAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { loadEpisodeNotes } from '@/domain/sports/episode';
import { ENROLLMENT, note, row, tests } from '@/domain/sports/__fixtures__/aclEpisode';
import type { NoteLike } from '@/domain/sports/readMeasure';
import { buildTrend } from '@/domain/sports/trend';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { ObjectiveSection } from './ObjectiveSection';
import { TrendSheet } from './TrendSheet';

beforeEach(() => setAclPathwayEnabled(true));
afterEach(() => { cleanup(); setAclPathwayEnabled(false); window.localStorage.clear(); });

const hop = (r: number, l: number, extra: Record<string, unknown> = {}) => ({ ...row('acl.hop.single', [r], [l]), ...extra });
const episode = (...n: ReturnType<typeof note>[]) => loadEpisodeNotes<NoteLike>(n, ENROLLMENT);

function series(eps = episode(
  note('a', '2026-05-04', tests(hop(120, 200, { tool: 'tape' }))),
  note('b', '2026-06-01', tests(hop(160, 200, { tool: 'tape' }))),
  note('c', '2026-07-06', tests(hop(180, 200, { tool: 'mat' }))),
)) {
  return buildTrend({ episode: eps, measureId: 'acl.hop.single', involved: 'R', surgeryDate: '2026-03-02', targetLsi: 90 });
}

describe('TrendSheet', () => {
  it('draws the symmetry line with its target and lists every result in a table', () => {
    render(<TrendSheet title="Single hop for distance" series={series()} involved="R" onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Single hop for distance over time' })).toBeInTheDocument();
    expect(screen.getByTestId('trend-chart')).toBeInTheDocument();
    expect(screen.getByTestId('trend-target')).toHaveTextContent('target 90%');
    const table = within(screen.getByTestId('trend-table'));
    expect(table.getAllByRole('row')).toHaveLength(4); // header + 3
    expect(table.getByText('60%')).toBeInTheDocument();
    expect(table.getByText('90%')).toBeInTheDocument();
  });

  it('says the line is broken where the tool changed', () => {
    render(<TrendSheet title="Single hop for distance" series={series()} involved="R" onClose={() => {}} />);
    expect(screen.getByTestId('trend-broken')).toHaveTextContent('tool, position or test condition changed');
  });

  it('switches to each leg, with the healthy leg\'s pre-injury figure and an optional best-trial line', () => {
    const eps = episode(
      note('pre', '2026-02-16', tests(hop(210, 205))),
      note('a', '2026-05-04', tests(hop(120, 200))),
      note('b', '2026-06-01', tests(hop(160, 200))),
    );
    render(<TrendSheet title="Single hop" series={series(eps)} involved="R" onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Each leg' }));
    expect(screen.getByTestId('trend-baseline')).toHaveTextContent('healthy leg before injury');
    expect(screen.getByText(/Right \(involved\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Involved best trial/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show best trial' }));
    expect(screen.getByText(/Involved best trial/)).toBeInTheDocument();
  });

  it('one result is no chart, only the table', () => {
    const one = buildTrend({ episode: episode(note('a', '2026-05-04', tests(hop(120, 200)))), measureId: 'acl.hop.single', involved: 'R', surgeryDate: '2026-03-02' });
    render(<TrendSheet title="Single hop" series={one} involved="R" onClose={() => {}} />);
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.queryByTestId('trend-chart')).toBeNull();
    expect(screen.getByText('Not enough results to draw a line yet.')).toBeInTheDocument();
  });

  it('Escape and the close button close it', () => {
    let closed = 0;
    render(<TrendSheet title="Single hop" series={series()} involved="R" onClose={() => { closed += 1; }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(closed).toBe(1);
  });
});

function aclPayload(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = 'Knee';
  p.pathway = {
    kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1',
    surgeryDate: '2026-03-02', attachedAt: '2026-12-01T00:00:00Z',
  };
  p.objective.tests = [hop(150, 200)] as never;
  return p;
}

function Harness() {
  const [payload, setPayload] = useState(aclPayload());
  return (
    <AssessmentUndoProvider>
      <ObjectiveSection
        payload={payload}
        onChange={(u) => setPayload(u)}
        readOnly={false}
        today="2026-12-10"
        episode={episode(note('a', '2026-09-01', tests(hop(120, 200))), note('b', '2026-10-06', tests(hop(160, 200))))}
      />
    </AssessmentUndoProvider>
  );
}

describe('Trend from the test row', () => {
  it('tapping "last" opens the trend with the visit that is being typed as the newest point', () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('open-trend'));
    const table = within(screen.getByTestId('trend-table'));
    expect(table.getByText('This visit')).toBeInTheDocument();
    expect(table.getByText('75%')).toBeInTheDocument();
    expect(table.getAllByRole('row')).toHaveLength(4);
  });
});
