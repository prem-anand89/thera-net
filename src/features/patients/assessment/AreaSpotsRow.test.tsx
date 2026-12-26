// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useState } from 'react';
import { withAreaSpot } from '@/domain/assessment/areaSpots';
import type { ComplaintSiteV14 } from '@/domain/assessment/payload';
import { AreaSpotsRow } from './AreaSpotsRow';

let latest: ComplaintSiteV14;
function Harness({ start, disabled }: { start: ComplaintSiteV14; disabled?: boolean }) {
  const [site, setSite] = useState(start);
  latest = site;
  return (
    <AreaSpotsRow label="Where exactly" areas={site.complaintAreas ?? []} areaSpots={site.areaSpots} disabled={disabled} onChange={(a, s) => setSite((cur) => withAreaSpot(cur, a, s))} />
  );
}

describe('AreaSpotsRow', () => {
  afterEach(cleanup);

  it('picks several places with one tap each, and unpicks them', () => {
    render(<Harness start={{ complaintAreas: ['knee'] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Inner side' }));
    fireEvent.click(screen.getByRole('button', { name: 'Exact spot in the knee' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Joint line' }));
    expect(screen.getByRole('button', { name: 'Exact spot in the knee: Joint line' })).toHaveTextContent('Joint line');
    expect(latest.areaSpots).toEqual({ knee: { faces: ['Me'], spots: ['Joint line'] } });
    fireEvent.click(screen.getByRole('button', { name: 'Inner side' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Joint line' }));
    expect(latest.areaSpots).toBeUndefined();
  });

  it('takes typed words with spaces, and clearing them removes the answer', () => {
    render(<Harness start={{ complaintAreas: ['sij'] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Exact spot in the SIJ' }));
    const box = screen.getByRole('textbox', { name: 'Where exactly, SIJ, other' });
    fireEvent.change(box, { target: { value: 'over ' } });
    expect(box).toHaveValue('over ');
    fireEvent.change(box, { target: { value: '' } });
    expect(latest.areaSpots).toBeUndefined();
  });

  it('asks about each area by name when there are several', () => {
    render(<Harness start={{ complaintAreas: ['knee', 'thigh'] }} />);
    expect(screen.getByRole('group', { name: 'Where exactly, Knee' })).toHaveTextContent('Where in the knee?');
    expect(screen.getByRole('group', { name: 'Where exactly, Thigh' })).toBeInTheDocument();
  });

  it('in a completed note shows the answer only, and nothing when there is none', () => {
    const { rerender } = render(<Harness disabled start={{ complaintAreas: ['knee'], areaSpots: { knee: { faces: ['Re'] } } }} />);
    expect(screen.getByTestId('area-spots-read')).toHaveTextContent('Knee: back');
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<Harness key="2" disabled start={{ complaintAreas: ['knee'] }} />);
    expect(screen.queryByTestId('area-spots-read')).toBeNull();
  });
});
