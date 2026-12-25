import { describe, expect, it } from 'vitest';
import { attentionItems, findColourClashes } from './attentionItems';

const none = { seatCapHit: false, seatHint: '', therapistsOver: false, therapistsHint: '', unlinkedCount: 0, colourClashes: [] };

describe('attentionItems', () => {
  it('is empty when nothing needs doing', () => {
    expect(attentionItems(none)).toEqual([]);
  });

  it('lists seat, unlinked, colours in that order, with the clash worded by name', () => {
    const items = attentionItems({ ...none, seatCapHit: true, seatHint: 'Your plan is full.', unlinkedCount: 2, colourClashes: [{ colour: '#112233', people: [{ id: '1', name: 'Asha' }, { id: '2', name: 'Ravi' }] }] });
    expect(items.map((i) => i.key)).toEqual(['seat', 'unlinked', 'colours-#112233']);
    expect(items.map((i) => i.action)).toEqual([undefined, 'unlinked', undefined]);
    expect(items.map((i) => i.limit)).toEqual(['otherLogins', undefined, undefined]);
    expect(items[0].text).toBe('Your plan is full.');
    expect(items[1].text).toBe('2 therapists are not linked to a login');
    expect(items[2].text).toBe('Asha and Ravi share a schedule colour');
  });

  it('puts the roster limit between seats and unlinked, and says one therapist in the singular', () => {
    const items = attentionItems({ ...none, therapistsOver: true, therapistsHint: 'Roster full.', unlinkedCount: 1 });
    expect(items.map((i) => i.key)).toEqual(['therapists', 'unlinked']);
    expect(items[1].text).toBe('1 therapist is not linked to a login');
  });
});

describe('colour clash lines', () => {
  it('names all three therapists sharing one colour, and gives each colour its own line', () => {
    const people = [{ id: '1', name: 'Asha' }, { id: '2', name: 'Ravi' }, { id: '3', name: 'Meena' }];
    const items = attentionItems({ ...none, colourClashes: [{ colour: '#112233', people }, { colour: '#445566', people: people.slice(0, 2) }] });
    expect(items.map((i) => i.text)).toEqual(['Asha, Ravi and Meena share a schedule colour', 'Asha and Ravi share a schedule colour']);
    expect(items[0].people).toEqual(people);
  });
});

describe('findColourClashes', () => {
  const t = (id: string, name: string, color: string, active = true) => ({ id, name, color, active }) as never;
  it('returns one entry per colour with everyone on it, ignoring inactive therapists', () => {
    expect(findColourClashes([t('1', 'Asha', '#112233'), t('2', 'Ravi', '#112233'), t('4', 'Meena', '#112233'), t('3', 'Mina', '#445566')])).toEqual([
      { colour: '#112233', people: [{ id: '1', name: 'Asha' }, { id: '4', name: 'Meena' }, { id: '2', name: 'Ravi' }] },
    ]);
    expect(findColourClashes([t('1', 'Asha', '#112233'), t('2', 'Ravi', '#112233', false)])).toEqual([]);
  });
});
