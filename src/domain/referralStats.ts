import { cameBackState } from './cameBack';
import type { DateRange } from './enquiryStats';
import type { Paise } from './money';
import { normalizeReferrerName, referrerLabel, referrerState } from './patientReferral';
import { addDays } from './schedule';
import { REFERRING_SOURCE_LABELS, referringSourceDetailLabel, type Patient, type ReferringSourceItem, type Visit } from './types';

export const NOT_RECORDED = 'Not recorded';
/** Someone who has sent 2 or more patients, but none for this long, is marked as gone quiet. */
const QUIET_DAYS = 60;

export interface ReferralPatient {
  id: string;
  name: string;
}

export interface ReferralSourceRow {
  label: string;
  newPatients: number;
  /** The same count in the earlier period; null when there is none to compare with. */
  before: number | null;
  /** New patients it is fair to judge (see `cameBackState`). */
  eligible: number;
  cameBack: number;
  billedPaise: Paise;
  patients: ReferralPatient[];
}

export interface ReferrerRow {
  key: string;
  name: string;
  /** "Your patient" for a linked patient, else the source's name. */
  kind: string;
  newPatients: number;
  before: number | null;
  /** First visit of the latest patient they sent, in any period. */
  lastReferral: string;
  quiet: boolean;
  billedPaise: Paise;
}

export interface ReferralStats {
  total: number;
  previousTotal: number | null;
  sources: ReferralSourceRow[];
  notRecorded: ReferralPatient[];
  people: ReferrerRow[];
  /** New patients per month, one count per entry of `months`; sources first, "Not recorded" last. */
  monthly: { label: string; counts: number[] }[];
  monthlyTotals: number[];
}

/**
 * Where new patients came from (Numbers › Trends). Pure. A patient is new on the date of their first visit among
 * `visits` (the same rule as the New patients tile, so pass visits already limited to the department shown). Billed is
 * everything billed to those patients so far.
 */
export function referralStats(args: {
  visits: readonly Visit[];
  patients: readonly Patient[];
  sources: readonly ReferringSourceItem[];
  range: DateRange;
  previous: DateRange | null;
  months: readonly DateRange[];
  today: string;
}): ReferralStats {
  const { range, previous, months, today } = args;
  const patientById = new Map(args.patients.map((p) => [p.id, p]));
  const sourceById = new Map(args.sources.map((s) => [s.id, s]));
  const visitsByPatient = new Map<string, Visit[]>();
  for (const v of args.visits) {
    if (v.deleted) continue;
    const list = visitsByPatient.get(v.patientId);
    if (list) list.push(v);
    else visitsByPatient.set(v.patientId, [v]);
  }

  /** The clinic's own list first; patients from before it existed fall back to the old fixed names. */
  const sourceOf = (p: Patient | undefined): { label: string; detailLabel: string | null } => {
    const item = p?.referringSourceId ? sourceById.get(p.referringSourceId) : undefined;
    if (item) return { label: item.name, detailLabel: item.detailLabel };
    if (p?.referringSource) {
      return { label: REFERRING_SOURCE_LABELS[p.referringSource], detailLabel: referringSourceDetailLabel(p.referringSource) };
    }
    return { label: NOT_RECORDED, detailLabel: null };
  };
  const inside = (day: string, r: DateRange | null) => r != null && day >= r.from && day <= r.to;

  const sources = new Map<string, ReferralSourceRow>();
  const notRecorded: ReferralPatient[] = [];
  const people = new Map<string, ReferrerRow & { spellings: Map<string, number>; everSent: number }>();
  const monthly = new Map<string, number[]>();
  const monthlyTotals = months.map(() => 0);
  let total = 0;
  let previousTotal = 0;

  for (const [patientId, visits] of visitsByPatient) {
    const patient = patientById.get(patientId);
    const firstDay = visits.reduce((min, v) => (v.visitDate < min ? v.visitDate : min), visits[0].visitDate);
    const billed = visits.reduce((sum, v) => sum + v.actualBillPaise, 0);
    const { label, detailLabel } = sourceOf(patient);
    const isNew = inside(firstDay, range);
    const wasNew = inside(firstDay, previous);
    if (isNew) total += 1;
    if (wasNew) previousTotal += 1;

    const monthIndex = months.findIndex((m) => inside(firstDay, m));
    if (monthIndex >= 0) {
      const counts = monthly.get(label) ?? months.map(() => 0);
      counts[monthIndex] += 1;
      monthly.set(label, counts);
      monthlyTotals[monthIndex] += 1;
    }

    const listed = { id: patientId, name: patient?.name ?? 'Unknown' };
    if (label === NOT_RECORDED) {
      if (isNew) notRecorded.push(listed);
    } else if (isNew || wasNew) {
      const row: ReferralSourceRow = sources.get(label) ?? {
        label, newPatients: 0, before: previous ? 0 : null, eligible: 0, cameBack: 0, billedPaise: 0, patients: [],
      };
      if (wasNew) row.before = (row.before ?? 0) + 1;
      if (isNew) {
        const state = cameBackState(visits, firstDay, today);
        row.newPatients += 1;
        if (state !== 'too_soon') row.eligible += 1;
        if (state === 'back') row.cameBack += 1;
        row.billedPaise += billed;
        row.patients.push(listed);
      }
      sources.set(label, row);
    }

    // Who sent them: a linked patient, or the name typed for the source. An online channel is not a person.
    const linked = patient?.referredByPatientId;
    const typed = patient?.referringSourceDetail?.trim() ?? '';
    // Only a question that asks for a name makes a person: not an online channel, and not "Other"'s free-text Details.
    const typedKey = detailLabel && !/channel|website|^details?$/i.test(detailLabel.trim()) ? normalizeReferrerName(typed) : '';
    if (!linked && !typedKey) continue;
    const key = linked ? `patient:${linked}` : `${label}:${typedKey}`;
    const name = linked ? (referrerLabel(referrerState(linked, (id) => patientById.get(id))) ?? typed) : typed;
    const person = people.get(key) ?? {
      key, name, kind: linked ? 'Your patient' : label, newPatients: 0, before: previous ? 0 : null,
      lastReferral: firstDay, quiet: false, billedPaise: 0, spellings: new Map<string, number>(), everSent: 0,
    };
    person.spellings.set(name, (person.spellings.get(name) ?? 0) + 1);
    person.everSent += 1;
    if (firstDay > person.lastReferral) person.lastReferral = firstDay;
    if (wasNew) person.before = (person.before ?? 0) + 1;
    if (isNew) {
      person.newPatients += 1;
      person.billedPaise += billed;
    }
    people.set(key, person);
  }

  const quietBefore = addDays(today, -QUIET_DAYS);
  const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0);
  return {
    total,
    previousTotal: previous ? previousTotal : null,
    sources: [...sources.values()]
      .map((r) => ({ ...r, patients: r.patients.sort((a, b) => a.name.localeCompare(b.name)) }))
      .sort((a, b) => b.newPatients - a.newPatients || a.label.localeCompare(b.label)),
    notRecorded: notRecorded.sort((a, b) => a.name.localeCompare(b.name)),
    people: [...people.values()]
      .map(({ spellings, everSent, ...p }) => ({
        ...p,
        name: [...spellings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
        quiet: everSent >= 2 && p.lastReferral < quietBefore,
      }))
      .sort((a, b) => b.newPatients - a.newPatients || b.lastReferral.localeCompare(a.lastReferral) || a.name.localeCompare(b.name)),
    monthly: [...monthly]
      .map(([label, counts]) => ({ label, counts }))
      .sort(
        (a, b) =>
          Number(a.label === NOT_RECORDED) - Number(b.label === NOT_RECORDED) ||
          sum(b.counts) - sum(a.counts) ||
          a.label.localeCompare(b.label)
      ),
    monthlyTotals,
  };
}
