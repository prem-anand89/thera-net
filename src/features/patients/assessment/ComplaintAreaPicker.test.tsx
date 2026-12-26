// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useState } from 'react';
import { withAreaSpot } from '@/domain/assessment/areaSpots';
import type { ComplaintSiteV14, Side } from '@/domain/assessment/payload';
import { ComplaintAreaPicker } from './ComplaintAreaPicker';

let latest: ComplaintSiteV14 & { side?: Side };
function Harness({ start = {}, disabled }: { start?: ComplaintSiteV14 & { side?: Side }; disabled?: boolean }) {
  const [site, setSite] = useState(start);
  latest = site;
  return (
    <>
      <ComplaintAreaPicker
        label="Complaint areas"
        sideLabel="Side"
        side={site.side}
        sides={['Left', 'Right', 'Bilateral', 'N/A']}
        areas={site.complaintAreas ?? []}
        areaSpots={site.areaSpots}
        radiatesTo={[]}
        disabled={disabled}
        onSideChange={(side) => setSite((c) => ({ ...c, side }))}
        onAreasChange={(complaintAreas) => setSite((c) => ({ ...c, complaintAreas }))}
        onSpotChange={(a, s) => setSite((c) => withAreaSpot(c, a, s))}
        offChainActions={[]}
      />
      <button type="button">Pain</button>
    </>
  );
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const tick = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }));

describe('ComplaintAreaPicker: side, region, location', () => {
  afterEach(cleanup);

  it('starts with the body parts in view; a region folds them and opens its location; moving on folds that too', () => {
    render(<Harness />);
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    click('Right');
    tab('Lower limb');
    click('Knee');
    expect(screen.queryByRole('tab')).toBeNull();
    tick('Inner side');
    tick('Joint line');
    // Several can be ticked, so the first tick does not close it.
    expect(screen.getByRole('button', { name: 'Location, Knee: Inner side, joint line' })).toHaveAttribute('aria-expanded', 'true');
    click('Pain');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByRole('button', { name: 'Region 1: Knee' })).toBeInTheDocument();
    expect(latest).toEqual({ side: 'Right', complaintAreas: ['knee'], areaSpots: { knee: { faces: ['Me'], spots: ['Joint line'] } } });
  });

  it('keeps one list open at a time', () => {
    render(<Harness start={{ complaintAreas: ['knee'] }} />);
    expect(screen.queryByRole('tab')).toBeNull();
    click('Location, Knee');
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0);
    click('Region 1: Knee');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Lower limb' })).toHaveAttribute('aria-selected', 'true');
  });

  it('a region with no listed spots (SIJ) does not open an empty location; words can still be typed', () => {
    render(<Harness />);
    tab('Spine & trunk');
    click('SIJ');
    expect(screen.queryByRole('textbox')).toBeNull();
    click('Location, SIJ');
    const box = screen.getByRole('textbox', { name: 'SIJ, other location' });
    fireEvent.change(box, { target: { value: 'over ' } });
    expect(box).toHaveValue('over ');
    fireEvent.change(box, { target: { value: '' } });
    expect(latest.areaSpots).toBeUndefined();
  });

  it('changes a lone region in one tap, and says Main only when there are several', () => {
    render(<Harness start={{ complaintAreas: ['knee'] }} />);
    click('Region 1: Knee');
    click('Ankle');
    expect(latest.complaintAreas).toEqual(['ankle']);
    expect(screen.queryByText('Main')).toBeNull();
    click('Add to complaint areas');
    click('Lower leg');
    expect(latest.complaintAreas).toEqual(['ankle', 'lowerLeg']);
    expect(screen.getByRole('button', { name: 'Region 1: Ankle, main' })).toHaveTextContent('Main');
  });

  it('does not let a changed region break the chain', () => {
    render(<Harness start={{ complaintAreas: ['knee', 'thigh'] }} />);
    click('Region 2: Thigh');
    tab('Upper limb');
    click('Elbow');
    expect(screen.getByTestId('area-blocked')).toHaveTextContent('Elbow is not next to Knee');
    expect(latest.complaintAreas).toEqual(['knee', 'thigh']);
  });

  it('in a completed note shows the answers only', () => {
    render(<Harness disabled start={{ side: 'Right', complaintAreas: ['knee'], areaSpots: { knee: { faces: ['Re'] } } }} />);
    expect(screen.getByText('Knee')).toBeInTheDocument();
    expect(screen.getByTestId('area-spots-read')).toHaveTextContent('Location Back');
    expect(screen.getByRole('button', { name: 'Right' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Location|Region|Add/ })).toBeNull();
  });
});
