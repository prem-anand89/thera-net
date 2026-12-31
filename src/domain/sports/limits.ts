/**
 * What the athlete may not do yet, kept on the pathway so every visit sees it: what, until when, and who set it. A limit
 * never lifts itself: on its end date the card asks, and the therapist extends or lifts it. Limits are shown, never
 * enforced. Every change adds an event, so the copy that holds it is the one `latestPathwayNote` finds. Pure.
 */
import { formatDateDMY } from '../fiscalYear';
import type { PathwayRecord } from './pathway';
import { addDays, parseSurgeryDate, weeksSinceSurgery } from './time';
import type { LimitKind, LimitSetBy, PathwayLimit } from './types';

export const LIMIT_KINDS: readonly { kind: LimitKind; label: string; placeholder: string }[] = [
  { kind: 'weight_bearing', label: 'Weight-bearing', placeholder: 'e.g. Partial, two crutches' },
  { kind: 'flexion', label: 'Knee flexion', placeholder: 'e.g. Up to 90°' },
  { kind: 'brace', label: 'Brace', placeholder: 'e.g. Locked at 0° when walking' },
  { kind: 'exercise', label: 'Avoid an exercise', placeholder: 'e.g. Deep squats' },
  { kind: 'other', label: 'Other', placeholder: 'What to avoid or keep to' },
];

export const SET_BY_LABEL: Record<LimitSetBy, string> = { surgeon: 'Surgeon', clinic: 'Clinic', protocol: 'Usual protocol, not confirmed' };

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** "Knee flexion up to 90°", "Avoid deep squats", "Brace: locked at 0° when walking". */
export function limitName(l: Pick<PathwayLimit, 'kind' | 'text'>): string {
  const text = l.text.trim();
  switch (l.kind) {
    case 'flexion': return /^up to\b/i.test(text) ? `Knee flexion ${lowerFirst(text)}` : `Knee flexion: ${lowerFirst(text)}`;
    case 'weight_bearing': return `Weight-bearing: ${lowerFirst(text)}`;
    case 'brace': return `Brace: ${lowerFirst(text)}`;
    case 'exercise': return /^(no|avoid)\b/i.test(text) ? text : `Avoid ${lowerFirst(text)}`;
    case 'other': return text;
  }
}

export const isEnded = (l: PathwayLimit, onDate: string): boolean => Boolean(l.until && l.until <= onDate);

/** Limits still in force or waiting for a decision (ended by date but not lifted), the soonest end first. */
export function openLimits(p: Pick<PathwayRecord, 'limits'> | null | undefined): PathwayLimit[] {
  return (p?.limits ?? []).filter((l) => !l.liftedOn).sort((a, b) => (a.until ?? '9999').localeCompare(b.until ?? '9999'));
}

/** "until 21/01/27" / "until surgeon review". `fmt` lets the printed report use its own date style. */
export function untilText(l: PathwayLimit, fmt: (iso: string) => string = formatDateDMY): string {
  return l.until ? `until ${fmt(l.until)}` : 'until surgeon review';
}

/** One line for alerts, print and the athlete card; a limit past its date says so instead of looking current. */
export function limitLine(l: PathwayLimit, onDate?: string, fmt: (iso: string) => string = formatDateDMY): string {
  return `${limitName(l)}, ${onDate && isEnded(l, onDate) ? `ended ${fmt(l.until!)}, to review` : untilText(l, fmt)}${l.setBy === 'protocol' ? ' (usual protocol, not confirmed)' : ''}`;
}

export interface UntilOption { label: string; until: string }

/** End dates to offer: weeks 4, 6, 8 and 12 after surgery while they are ahead, else a few weeks from today. */
export function untilOptions(p: Pick<PathwayRecord, 'surgeryDate'>, today: string): UntilOption[] {
  const surgery = parseSurgeryDate(p.surgeryDate)?.date;
  const weeks = surgery ? [4, 6, 8, 12].map((w) => ({ label: `Week ${w}`, until: addDays(surgery, w * 7) })).filter((o) => o.until > today) : [];
  return weeks.length ? weeks : [2, 4, 6].map((w) => ({ label: `${w} weeks from today`, until: addDays(today, w * 7) }));
}

export interface NewLimit { kind: LimitKind; text: string; until?: string; setBy: LimitSetBy }
export type LimitResult = { ok: true; pathway: PathwayRecord } | { ok: false; error: string };

const withEvent = (p: PathwayRecord, limits: PathwayLimit[], onDate: string, note: string): LimitResult => ({
  ok: true,
  pathway: { ...p, limits, events: [...(p.events ?? []), { type: 'limit', date: onDate, phase: p.phase, note }] },
});

export function addLimit(p: PathwayRecord, n: NewLimit, onDate: string, id: string): LimitResult {
  const text = n.text.trim();
  if (!text) return { ok: false, error: 'Say what the limit is' };
  if (n.until && n.until <= onDate) return { ok: false, error: 'Pick a date that is still ahead' };
  const limit: PathwayLimit = { id, kind: n.kind, text, ...(n.until ? { until: n.until } : {}), setBy: n.setBy, setOn: onDate };
  return withEvent(p, [...(p.limits ?? []), limit], onDate, `Limit: ${limitName(limit)}, ${untilText(limit)} (${SET_BY_LABEL[n.setBy].toLowerCase()})`);
}

export const EXTEND_DAYS = 14;

function change(p: PathwayRecord, id: string, onDate: string, apply: (l: PathwayLimit) => PathwayLimit, note: (l: PathwayLimit) => string): LimitResult {
  const old = p.limits?.find((l) => l.id === id && !l.liftedOn);
  if (!old) return { ok: false, error: 'That limit has already been lifted' };
  const next = apply(old);
  return withEvent(p, p.limits!.map((l) => (l === old ? next : l)), onDate, note(next));
}

/** Two more weeks from the end date, or from today when that date has long passed. */
export function extendLimit(p: PathwayRecord, id: string, onDate: string): LimitResult {
  return change(
    p, id, onDate,
    (l) => ({ ...l, until: addDays(l.until && l.until > onDate ? l.until : onDate, EXTEND_DAYS) }),
    (l) => `Limit extended: ${limitName(l)}, ${untilText(l)}`,
  );
}

/** The surgeon has agreed to a limit that was only the usual protocol. */
export function confirmLimit(p: PathwayRecord, id: string, onDate: string): LimitResult {
  return change(p, id, onDate, (l) => ({ ...l, setBy: 'surgeon' }), (l) => `Limit confirmed by the surgeon: ${limitName(l)}`);
}

export function liftLimit(p: PathwayRecord, id: string, onDate: string): LimitResult {
  return change(p, id, onDate, (l) => ({ ...l, liftedOn: onDate }), (l) => `Limit lifted: ${limitName(l)}`);
}

/** A limit lifted by mistake at this visit goes back as it was. */
export function restoreLimit(p: PathwayRecord, id: string, onDate: string): LimitResult {
  const old = p.limits?.find((l) => l.id === id && l.liftedOn === onDate);
  if (!old) return { ok: false, error: 'That limit was not lifted today' };
  const { liftedOn: _gone, ...open } = old;
  void _gone;
  return withEvent(p, p.limits!.map((l) => (l === old ? open : l)), onDate, `Limit kept: ${limitName(open)}, ${untilText(open)}`);
}

const repaired = (p: PathwayRecord) => Boolean(p.procedures?.includes('meniscus_repair'));

/** Common limits after this surgery (owner, 2026-12-24 and 25), offered with a usual end week the therapist can change; never set on their own. */
const COMMON: readonly { when: (p: PathwayRecord) => boolean; kind: LimitKind; text: string; week: number; same: (l: PathwayLimit) => boolean }[] = [
  { when: repaired, kind: 'flexion', text: 'Up to 90°', week: 6, same: (l) => l.kind === 'flexion' },
  // The hamstrings pull on the back of the meniscus, so a repair asks for the same rest as the graft's donor site.
  { when: (p) => p.graft === 'hamstring' || repaired(p), kind: 'exercise', text: 'No resisted hamstring work', week: 6, same: (l) => /hamstring/i.test(l.text) },
  { when: repaired, kind: 'exercise', text: 'No loaded bending past 90°', week: 12, same: (l) => /bending|deep/i.test(l.text) },
  { when: () => true, kind: 'other', text: 'Loaded knee extension only from 90 to 45°', week: 12, same: (l) => /extension|open.chain/i.test(l.text) },
];

/** The kind of tear is not recorded, and some repairs are protected for longer. */
export function repairNote(p: PathwayRecord, today: string): string | null {
  const since = weeksSinceSurgery(p.surgeryDate, today)?.weeks;
  if (!repaired(p) || !takesLimits(p) || since === undefined || since < 0 || since >= 12) return null;
  return 'Root, radial and bucket-handle repairs often have stricter limits: check with the surgeon.';
}

export interface LimitSuggestion { label: string; limit: NewLimit }

export function suggestedLimits(p: PathwayRecord, today: string): LimitSuggestion[] {
  const surgery = parseSurgeryDate(p.surgeryDate)?.date;
  const since = weeksSinceSurgery(p.surgeryDate, today)?.weeks;
  if (!surgery || since === undefined || since < 0 || p.kind === 'nonop' || !takesLimits(p)) return [];
  return COMMON.flatMap((c) => {
    const until = addDays(surgery, c.week * 7);
    // Already set, or set earlier and lifted: not offered again.
    if (until <= today || !c.when(p) || p.limits?.some(c.same)) return [];
    const limit: NewLimit = { kind: c.kind, text: c.text, until, setBy: 'protocol' };
    return [{ label: `${limitName(limit)}, to week ${c.week}`, limit }];
  });
}

/** Limits are set during rehab; a decision to return to sport records its own (`clearance.limits`). */
export const takesLimits = (p: Pick<PathwayRecord, 'status'>): boolean => p.status === 'active' || p.status === 'paused' || p.status === 'planned_surgery';

/** The flexion limit in force today, to show beside the Knee flexion goal. */
export function flexionLimit(p: Pick<PathwayRecord, 'limits'>, onDate: string): PathwayLimit | undefined {
  return openLimits(p).find((l) => l.kind === 'flexion' && !isEnded(l, onDate));
}

/** The most bend a flexion limit allows, from its words ("Up to 90°", "0 to 60 deg"); null when it gives no angle. */
export function flexionMax(text: string): number | null {
  const angles = [...text.matchAll(/(\d{1,3})\s*(?:°|deg)/gi)].map((m) => Number(m[1]));
  const all = angles.length ? angles : [...text.matchAll(/\d{1,3}/g)].map((m) => Number(m[0])).filter((n) => n >= 20);
  const max = Math.max(...all, -1);
  return max >= 0 && max <= 160 ? max : null;
}

/** "100° is past the limit: knee flexion up to 90°, until 07/01/27": said beside the result, never enforced. */
export function pastFlexionLimit(p: Pick<PathwayRecord, 'limits'>, angle: number | undefined, onDate: string): string | null {
  const l = flexionLimit(p, onDate);
  const max = l && flexionMax(l.text);
  if (!l || max === null || max === undefined || angle === undefined || angle <= max) return null;
  return `${angle}° is past the limit: ${lowerFirst(limitName(l))}, ${untilText(l)}`;
}

/** Knee tests that load a healing repair. */
const STRESSES_REPAIR = /mcmurray|valgus stress|thessaly/i;

/** Tests not to suggest in the first 12 weeks after a meniscus repair. They can still be added by name. */
export function testsHeldAfterRepair(p: PathwayRecord | null | undefined, tests: readonly string[], onDate: string): string[] {
  if (!p || !repaired(p)) return [];
  const weeks = weeksSinceSurgery(p.surgeryDate, onDate)?.weeks;
  return weeks !== undefined && weeks >= 0 && weeks < 12 ? tests.filter((t) => STRESSES_REPAIR.test(t)) : [];
}
