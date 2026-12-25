import { colorClashes } from '@/components/schedule/scheduleColors';
import type { PeopleLimit } from '@/domain/plans';
import type { Therapist } from '@/domain/types';

export interface AttentionItem {
  key: string;
  text: string;
  action?: 'unlinked';
  /** The plan limit it is about: gets an Upgrade pill when a bigger plan has more. */
  limit?: PeopleLimit;
  /** A colour clash: everyone on the colour; each after the first gets a "Give <name> a new colour" pill. */
  people?: { id: string; name: string }[];
}
export interface ColourClash {
  colour: string;
  people: { id: string; name: string }[];
}

/** Active therapists who show in one schedule colour, one entry per shared colour naming everyone on it. */
export function findColourClashes(therapists: Therapist[]): ColourClash[] {
  return colorClashes(therapists).map(({ color, therapists: list }) => ({ colour: color, people: list.map((t) => ({ id: t.id, name: t.name })) }));
}

function joinNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** What the Staff tab's Needs-attention box lists, in order: logins, too many therapists for the plan, unlinked logins, colour clashes. */
export function attentionItems(input: {
  seatCapHit: boolean;
  seatHint: string;
  therapistsOver: boolean;
  therapistsHint: string;
  unlinkedCount: number;
  colourClashes: ColourClash[];
}): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (input.seatCapHit) items.push({ key: 'seat', text: input.seatHint, limit: 'otherLogins' });
  if (input.therapistsOver) items.push({ key: 'therapists', text: input.therapistsHint, limit: 'therapists' });
  if (input.unlinkedCount > 0) {
    const n = input.unlinkedCount;
    items.push({ key: 'unlinked', text: `${n} therapist${n === 1 ? ' is' : 's are'} not linked to a login`, action: 'unlinked' });
  }
  for (const clash of input.colourClashes) {
    items.push({ key: `colours-${clash.colour}`, text: `${joinNames(clash.people.map((p) => p.name))} share a schedule colour`, people: clash.people });
  }
  return items;
}
