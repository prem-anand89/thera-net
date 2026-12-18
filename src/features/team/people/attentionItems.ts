import { colorClashes } from '@/components/schedule/scheduleColors';
import type { Therapist } from '@/domain/types';

export type AttentionAction = 'upgrade' | 'unlinked' | 'colours';
export interface AttentionItem {
  key: string;
  text: string;
  action?: AttentionAction;
}

/** Active therapists who show in one schedule colour, one entry per shared colour (`aId` is the first person's id). */
export function findColourClashes(therapists: Therapist[]): { a: string; b: string; aId: string }[] {
  return colorClashes(therapists).map(({ therapists: list }) => ({ a: list[0].name, b: list[1].name, aId: list[0].id }));
}

/** What the Staff tab's Needs-attention box lists, in order: seats, roster limit, unlinked logins, colour clashes. */
export function attentionItems(input: {
  seatCapHit: boolean;
  seatHint: string;
  rosterAtLimit: boolean;
  rosterHint: string;
  unlinkedCount: number;
  colourClashes: { a: string; b: string }[];
}): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (input.seatCapHit) items.push({ key: 'seat', text: input.seatHint, action: 'upgrade' });
  if (input.rosterAtLimit) items.push({ key: 'roster', text: input.rosterHint, action: 'upgrade' });
  if (input.unlinkedCount > 0) {
    const n = input.unlinkedCount;
    items.push({ key: 'unlinked', text: `${n} therapist${n === 1 ? ' is' : 's are'} not linked to a login`, action: 'unlinked' });
  }
  const clash = input.colourClashes[0];
  if (clash) {
    const more = input.colourClashes.length - 1;
    items.push({ key: 'colours', text: `${clash.a} and ${clash.b} share a schedule colour${more > 0 ? ` (and ${more} more)` : ''}`, action: 'colours' });
  }
  return items;
}
