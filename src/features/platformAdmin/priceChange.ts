import { formatDateDMY } from '@/domain/fiscalYear';
import { formatAmount } from '@/domain/money';
import { officeLogins, type TierNumbers } from '@/domain/planNumbers';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import type { PlanTier } from '@/domain/types';
import type { AdminPrices, PlanTerms } from '@/services/platformAdminService';

export const TIERS = Object.keys(PLAN_TIER_LABELS) as PlanTier[];
export type PlanNumbersByTier = Record<PlanTier, TierNumbers>;
export interface PriceList {
  plans: PlanNumbersByTier;
  terms: PlanTerms;
}

/** The whole list as it is on a day: the newest of each that has started by then. */
export function listOn(p: Pick<AdminPrices, 'versions' | 'terms'>, day: string): PriceList {
  const newest = <T extends { startsOn: string }>(rows: T[]): T => rows.filter((r) => r.startsOn <= day).sort((a, b) => b.startsOn.localeCompare(a.startsOn))[0];
  const on = (t: PlanTier): TierNumbers => newest(p.versions.filter((v) => v.tier === t));
  return { plans: { lite: on('lite'), solo: on('solo'), clinic: on('clinic'), clinic_plus: on('clinic_plus') }, terms: newest(p.terms) };
}

/** The days on which something changed, newest first. */
export const changeDays = (p: Pick<AdminPrices, 'versions' | 'terms'>): string[] => [...new Set([...p.versions, ...p.terms].map((r) => r.startsOn))].sort().reverse();

// ---------- the form ----------

/** What is typed, as text. An empty limit is "no limit"; an empty launch date is "no end date". */
export const FIELDS = [
  { key: 'monthly', label: 'Monthly price' },
  { key: 'yearly', label: 'Yearly price, per month' },
  { key: 'therapists', label: 'Therapists' },
  { key: 'office', label: 'Office logins' },
  { key: 'frontDesk', label: 'Front desk logins' },
  { key: 'visits', label: 'Visits a month' },
  { key: 'exercises', label: 'Exercises' },
  { key: 'programs', label: 'Active home programs' },
] as const;
export type FieldKey = (typeof FIELDS)[number]['key'];
export type PlanForm = Record<FieldKey, string>;
export interface PriceForm {
  plans: Record<PlanTier, PlanForm>;
  launchUntil: string;
  extraClinicPercent: string;
}
const isPrice = (k: FieldKey) => k === 'monthly' || k === 'yearly';
/** Starter is free, so it has no prices to type. */
export const hasField = (tier: PlanTier, key: FieldKey) => tier !== 'lite' || !isPrice(key);

const text = (n: number | null) => (n === null ? '' : String(n));
const rupees = (paise: number | null) => (paise === null ? '' : String(paise / 100));
export function toForm(list: PriceList): PriceForm {
  const plan = (n: TierNumbers): PlanForm => ({
    monthly: rupees(n.monthlyPaise), yearly: rupees(n.yearlyPerMonthPaise), therapists: text(n.therapists), office: text(officeLogins(n)),
    frontDesk: text(n.frontDesk), visits: text(n.visitsPerMonth), exercises: text(n.exercises), programs: text(n.activePrograms),
  });
  return {
    plans: Object.fromEntries(TIERS.map((t) => [t, plan(list.plans[t])])) as Record<PlanTier, PlanForm>,
    launchUntil: list.terms.launchUntil ?? '',
    extraClinicPercent: String(list.terms.extraClinicPercent),
  };
}

/** The numbers typed, or what is wrong with them, in words. The server checks the same again. */
export function readForm(form: PriceForm): PriceList | { problem: string } {
  const plans = {} as PlanNumbersByTier;
  for (const t of TIERS) {
    const f = form.plans[t];
    const name = PLAN_TIER_LABELS[t];
    for (const { key, label } of FIELDS) {
      if (hasField(t, key) && f[key].trim() !== '' && !/^\d{1,7}$/.test(f[key].trim())) return { problem: `${name}: ${label} must be a whole number.` };
    }
    const n = (k: FieldKey) => (f[k].trim() === '' ? null : Number(f[k]));
    const [monthly, yearly, therapists, office] = [n('monthly'), n('yearly'), n('therapists'), n('office')];
    if (t !== 'lite' && !monthly) return { problem: `${name} needs a monthly price.` };
    if (yearly === 0) return { problem: `${name}: leave the yearly price empty if there is none.` };
    if (monthly !== null && yearly !== null && yearly > monthly) return { problem: `${name}: the yearly price per month cannot be more than the monthly price.` };
    if (!therapists) return { problem: `${name} needs at least 1 therapist.` };
    if (office === null) return { problem: `${name} needs a number of office logins. It can be 0.` };
    if (n('visits') === 0) return { problem: `${name}: leave visits empty for no limit.` };
    plans[t] = {
      monthlyPaise: t === 'lite' || monthly === null ? null : monthly * 100, yearlyPerMonthPaise: t === 'lite' || yearly === null ? null : yearly * 100,
      therapists, otherLogins: therapists + office, frontDesk: n('frontDesk'), visitsPerMonth: n('visits'), exercises: n('exercises'), activePrograms: n('programs'),
    };
  }
  const percent = Number(form.extraClinicPercent);
  if (!Number.isInteger(percent) || percent < 1 || percent > 100) return { problem: 'The share for an extra clinic must be from 1 to 100%.' };
  return { plans, terms: { launchUntil: form.launchUntil || null, extraClinicPercent: percent } };
}

// ---------- what changes ----------

export interface Change {
  /** A plan's name, or "Offers". */
  group: string;
  label: string;
  from: string;
  to: string;
  kind: 'price' | 'limit' | 'offer';
  up: boolean;
  tier: PlanTier | null;
}
const limitText = (n: number | null) => (n === null ? 'No limit' : String(n));
const dateText = (d: string | null) => (d === null ? 'No end date' : formatDateDMY(d));

export function changesBetween(from: PriceList, to: PriceList): Change[] {
  const out: Change[] = [];
  for (const tier of TIERS) {
    const [a, b] = [from.plans[tier], to.plans[tier]];
    const add = (label: string, x: number | null, y: number | null, kind: 'price' | 'limit') => {
      if (x === y) return;
      const show = kind === 'price' ? (n: number | null) => (n === null ? 'None' : formatAmount(n)) : limitText;
      out.push({ group: PLAN_TIER_LABELS[tier], label, from: show(x), to: show(y), kind, up: kind === 'price' ? (y ?? 0) > (x ?? 0) : (y ?? Infinity) > (x ?? Infinity), tier });
    };
    add('Monthly price', a.monthlyPaise, b.monthlyPaise, 'price');
    add('Yearly price, per month', a.yearlyPerMonthPaise, b.yearlyPerMonthPaise, 'price');
    add('Therapists', a.therapists, b.therapists, 'limit');
    add('Office logins', officeLogins(a), officeLogins(b), 'limit');
    add('Front desk logins', a.frontDesk, b.frontDesk, 'limit');
    add('Visits a month', a.visitsPerMonth, b.visitsPerMonth, 'limit');
    add('Exercises', a.exercises, b.exercises, 'limit');
    add('Active home programs', a.activePrograms, b.activePrograms, 'limit');
  }
  const [s, t] = [from.terms, to.terms];
  if (s.launchUntil !== t.launchUntil) out.push({ group: 'Offers', label: 'Launch price for clinics joining by', from: dateText(s.launchUntil), to: dateText(t.launchUntil), kind: 'offer', up: (t.launchUntil ?? '9') > (s.launchUntil ?? '9'), tier: null });
  if (s.extraClinicPercent !== t.extraClinicPercent) out.push({ group: 'Offers', label: 'An extra clinic pays', from: `${s.extraClinicPercent}%`, to: `${t.extraClinicPercent}%`, kind: 'offer', up: t.extraClinicPercent > s.extraClinicPercent, tier: null });
  return out;
}

/** Only the plans that differ, as the server wants them. */
export const changedPlans = (from: PriceList, to: PriceList): Partial<PlanNumbersByTier> =>
  Object.fromEntries([...new Set(changesBetween(from, to).flatMap((c) => c.tier ?? []))].map((t) => [t, to.plans[t]]));

/** What the owner should know before confirming. */
export function changeNotes(changes: Change[], p: Pick<AdminPrices, 'clinics' | 'paying' | 'today'>, startsOn: string): string[] {
  const onPlans = (list: Change[]) => [...new Set(list.map((c) => c.tier!))].reduce((n, t) => n + (p.clinics[t] ?? 0), 0);
  const clinics = (n: number) => `${n} ${n === 1 ? 'clinic' : 'clinics'}`;
  const limits = changes.filter((c) => c.kind === 'limit');
  const [more, fewer] = [limits.filter((c) => c.up), limits.filter((c) => !c.up)];
  const hep = fewer.some((c) => c.label === 'Exercises' || c.label === 'Active home programs');
  return [
    startsOn === p.today ? 'This starts right away and cannot be undone. To go back, set new prices from tomorrow.' : 'You can remove this change until the day it starts.',
    changes.some((c) => c.kind !== 'limit') && 'Plan requests made before that day keep the price they were given.',
    p.paying > 0 && changes.some((c) => c.kind === 'price' && c.up) && `${clinics(p.paying)} ${p.paying === 1 ? 'has' : 'have'} paid and ${p.paying === 1 ? 'keeps its' : 'keep their'} agreed price. Clinics on the launch price keep it while they renew on time. For the others, send 30 days’ notice from this page after you confirm.`,
    more.length > 0 && onPlans(more) > 0 && `Higher limits also apply to clinics already on ${new Set(more.map((c) => c.tier)).size === 1 ? 'that plan' : 'those plans'} (${onPlans(more)}), except where you set a limit by hand.`,
    fewer.length > 0 && 'Lower limits apply to clinics that choose the plan from then on. Clinics on it now keep what they have.',
    hep && 'Lower exercise and home program limits are the exception: they apply to every clinic on the plan at once.',
  ].filter((x): x is string => Boolean(x));
}
