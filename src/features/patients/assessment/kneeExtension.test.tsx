// @vitest-environment jsdom
/** Knee extension is typed the same way in the goals list and on the Range of motion card (ACL review, item 5). */
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14, RomRowV14 } from '@/domain/assessment/payload';
import { setClinicSports } from '@/domain/sports/aclSwitch';
import { ConditionCard } from './ConditionCard';
import { ObjectiveRomCard } from './ObjectiveRomCard';

beforeEach(() => setClinicSports(true));
afterEach(() => { cleanup(); window.localStorage.clear(); });

function Both({ rom = [] }: { rom?: RomRowV14[] }) {
  const [p, setP] = useState<AssessmentPayloadV14>(() => {
    const x = emptyPayloadV14();
    x.objective.rom = rom;
    x.pathway = { kind: 'aclr', status: 'active', side: 'R', phase: 1, templateVersion: 'aclTemplate@1', surgeryDate: '2026-11-26', attachedAt: '2026-12-01T00:00:00Z', milestones: [], events: [] };
    return x;
  });
  return (
    <>
      <ConditionCard payload={p} onChange={setP} readOnly={false} today="2026-12-10" by="AK" />
      <ObjectiveRomCard region="Knee" rows={p.objective.rom ?? []} onChangeRows={(rows) => setP((x) => ({ ...x, objective: { ...x.objective, rom: rows } }))} readOnly={false} />
      <pre data-testid="rom">{JSON.stringify(p.objective.rom ?? [])}</pre>
    </>
  );
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const box = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const goal = () => screen.getByTestId('goal-extension').getAttribute('data-state');
const rom = () => JSON.parse(screen.getByTestId('rom').textContent!) as RomRowV14[];
const stored = (side: 'R' | 'L') => { const r = rom().find((x) => x.side === side && x.movement === 'Extension'); return r?.passive ?? r?.active; };

describe('knee extension', () => {
  it.each(['5', '-5'])('typing %s on the card for a knee 5 short is 5 short, not Met, and the goals list shows the same 5', (typed) => {
    render(<Both />);
    fireEvent.click(screen.getByRole('button', { name: '+ Extension' }));
    type('Extension L active degrees', '0');
    type('Extension R active degrees', typed);
    expect(stored('R')).toBe(-5);
    expect(goal()).toBe('not_yet');
    expect(box('Extension R active degrees')).toBe('5');
    expect(box('Full knee extension, injured leg')).toBe('5');
  });

  it('typing the goals list first shows the same figure on the card', () => {
    render(<Both />);
    type('Full knee extension, healthy leg', '0');
    type('Full knee extension, injured leg', '5');
    expect(goal()).toBe('not_yet');
    expect(box('Extension R passive degrees')).toBe('5');
    expect(screen.getByRole('button', { name: 'Extension R passive: short of straight. Change to past straight' })).toBeInTheDocument();
  });

  it('past straight is said, not signed, in both places', () => {
    render(<Both />);
    fireEvent.click(screen.getByRole('button', { name: '+ Extension' }));
    type('Extension L active degrees', '4');
    fireEvent.click(screen.getByRole('button', { name: 'Extension L active: short of straight. Change to past straight' }));
    expect(stored('L')).toBe(4);
    expect(box('Extension L active degrees')).toBe('4');
    expect(screen.getByRole('button', { name: 'Healthy leg: past straight. Change to short of straight' })).toBeInTheDocument();
    type('Extension R active degrees', '0');
    expect(goal()).toBe('not_yet'); // 4 degrees behind the other knee
  });

  it('older notes keep their meaning: -5 opens as 5 short, 5 as 5 past straight', () => {
    render(<Both rom={[
      { region: 'Knee', movement: 'Extension', side: 'R', unit: 'deg', active: -5 },
      { region: 'Knee', movement: 'Extension', side: 'L', unit: 'deg', active: 5 },
    ]} />);
    expect(box('Extension R active degrees')).toBe('5');
    expect(screen.getByRole('button', { name: 'Extension R active: short of straight. Change to past straight' })).toBeInTheDocument();
    expect(box('Extension L active degrees')).toBe('5');
    expect(screen.getByRole('button', { name: 'Extension L active: past straight. Change to short of straight' })).toBeInTheDocument();
    expect(rom().map((r) => r.active)).toEqual([-5, 5]);
  });

  it('other joints and movements keep their sign', () => {
    render(<Both rom={[{ region: 'Elbow', movement: 'Elbow — Extension', side: 'R', unit: 'deg', active: -10 }]} />);
    expect(box('Extension R active degrees')).toBe('-10');
    expect(screen.queryByRole('button', { name: /Extension R active: / })).toBeNull();
  });
});

describe('a bend past the limit in force', () => {
  it('is said under that figure on the card', () => {
    const past = (side: string, angle: number) => (side === 'R' && angle > 90 ? `${angle}° is past the limit` : null);
    render(<ObjectiveRomCard region="Knee" readOnly={false} onChangeRows={() => {}} pastFlexionLimit={past} rows={[
      { region: 'Knee', movement: 'Flexion', side: 'R', unit: 'deg', active: 85, passive: 100 },
      { region: 'Knee', movement: 'Flexion', side: 'L', unit: 'deg', active: 140 },
      { region: 'Knee', movement: 'Extension', side: 'R', unit: 'deg', active: 0 },
    ]} />);
    expect(screen.getByTestId('rom-past-limit-R')).toHaveTextContent('100° is past the limit');
    expect(screen.queryByTestId('rom-past-limit-L')).toBeNull();
  });
});
