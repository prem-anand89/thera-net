import { describe, expect, it } from 'vitest';
import { attentionItems, findColourClashes } from './attentionItems';

const none = { seatCapHit: false, seatHint: '', rosterAtLimit: false, rosterHint: '', unlinkedCount: 0, colourClashes: [] };

describe('attentionItems', () => {
  it('is empty when nothing needs doing', () => {
    expect(attentionItems(none)).toEqual([]);
  });

  it('lists seat, unlinked, colours in that order, with the clash worded by name', () => {
    const items = attentionItems({ ...none, seatCapHit: true, seatHint: 'Your plan is full.', unlinkedCount: 2, colourClashes: [{ a: 'Asha', b: 'Ravi' }] });
    expect(items.map((i) => i.key)).toEqual(['seat', 'unlinked', 'colours']);
    expect(items.map((i) => i.action)).toEqual(['upgrade', 'unlinked', 'colours']);
    expect(items[0].text).toBe('Your plan is full.');
    expect(items[1].text).toBe('2 therapists are not linked to a login');
    expect(items[2].text).toBe('Asha and Ravi share a schedule colour');
  });

  it('puts the roster limit between seats and unlinked, and says one therapist in the singular', () => {
    const items = attentionItems({ ...none, rosterAtLimit: true, rosterHint: 'Roster full.', unlinkedCount: 1 });
    expect(items.map((i) => i.key)).toEqual(['roster', 'unlinked']);
    expect(items[1].text).toBe('1 therapist is not linked to a login');
  });
});

describe('findColourClashes', () => {
  const t = (id: string, name: string, color: string, active = true) => ({ id, name, color, active }) as never;
  it('names two therapists sharing a colour, ignoring inactive ones', () => {
    expect(findColourClashes([t('1', 'Asha', '#112233'), t('2', 'Ravi', '#112233'), t('3', 'Mina', '#445566')])).toEqual([{ a: 'Asha', b: 'Ravi', aId: '1' }]);
    expect(findColourClashes([t('1', 'Asha', '#112233'), t('2', 'Ravi', '#112233', false)])).toEqual([]);
  });
});
