import type { Paise } from './money';
import { formatAmount, roundToRupeeHalfUp } from './money';
import { splitPhone } from './countryCodes';
import { DEPARTMENT_LABELS } from './departments';
import type { UUID } from './types';
import type { DeliveredCount, PayPlace, PlaceBase } from './payBase';
import { PAY_PLACES } from './payBase';

/**
 * Therapist pay (plan 2026-12-10, part 3). NOT payroll: no deductions, payslips or tax. A rule says, per place,
 * how the therapist is paid for visits there: the salary covers it, a % of the clinic share or of the money after
 * tax, or a flat amount per delivered visit. The gross bill is never a basis.
 */
export type PayComponent =
  | { kind: 'covered' }
  | { kind: 'percent'; basis: 'clinic_share' | 'post_tax'; pct: number }
  | { kind: 'per_visit'; amountPaise: Paise };

export interface TherapistPayRule {
  id: UUID;
  clinicId: UUID;
  therapistId: UUID;
  /** Always the 1st of a month (YYYY-MM-01): a change applies from then, never part-way through a month. */
  effectiveFrom: string;
  monthlySalaryPaise: Paise | null;
  components: Record<PayPlace, PayComponent>;
  /** Optional default monthly professional tax (paise) — India only (`isGstIndia` + `+91`). */
  defaultPtPaise?: Paise | null;
  /** Optional default TDS / tax withheld percentage (0–100) applied to gross monthly earnings. */
  defaultTdsPct?: number | null;
  deleted: boolean;
  updatedAt: string;
  createdBy?: UUID | null;
  updatedBy?: UUID | null;
}

export const DEFAULT_COMPONENT: PayComponent = { kind: 'covered' };

export function isMonthStart(date: string): boolean {
  return /^\d{4}-\d{2}-01$/.test(date);
}

/** The rule in force for a month (`YYYY-MM-01`): the latest live one that took effect on or before it. */
export function ruleInForce(rules: TherapistPayRule[], therapistId: UUID, monthStart: string): TherapistPayRule | null {
  let best: TherapistPayRule | null = null;
  for (const r of rules) {
    if (r.deleted || r.therapistId !== therapistId || r.effectiveFrom > monthStart) continue;
    if (!best || r.effectiveFrom > best.effectiveFrom) best = r;
  }
  return best;
}

export type EarningsLineKind = 'salary' | 'percent' | 'per_visit' | 'package_adjustment';

export interface EarningsLine {
  kind: EarningsLineKind;
  place?: PayPlace;
  /** Base the % was taken of (percent and adjustment lines). */
  basePaise?: Paise;
  pct?: number;
  basis?: 'clinic_share' | 'post_tax';
  /** Flat lines: visits counted, and how many of them were package sessions / complimentary. */
  count?: number;
  packageSessions?: number;
  complimentary?: number;
  unitPaise?: Paise;
  amountPaise: Paise;
}

export interface TherapistEarnings {
  therapistId: UUID;
  hasRule: boolean;
  lines: EarningsLine[];
  totalPaise: Paise;
}

const baseOf = (b: PlaceBase, basis: 'clinic_share' | 'post_tax') => (basis === 'clinic_share' ? b.clinicSharePaise : b.postTaxPaise);
const pkgOf = (b: PlaceBase, basis: 'clinic_share' | 'post_tax') => (basis === 'clinic_share' ? b.packageClinicSharePaise : b.packagePostTaxPaise);

/**
 * One therapist's earnings for a month. A % place is paid on its base WITHOUT package attribution, and the package
 * part gets its own line (negative when colleagues ran sessions this therapist billed earlier; never floored to ₹0,
 * which would pay the session twice). A flat place pays per delivered visit, package sessions included.
 */
export function therapistEarnings(
  therapistId: UUID,
  rule: TherapistPayRule | null,
  places: Record<PayPlace, PlaceBase> | undefined,
  delivered: Record<PayPlace, DeliveredCount> | undefined
): TherapistEarnings {
  const lines: EarningsLine[] = [];
  if (!rule) return { therapistId, hasRule: false, lines, totalPaise: 0 };
  if (rule.monthlySalaryPaise && rule.monthlySalaryPaise > 0) {
    lines.push({ kind: 'salary', amountPaise: rule.monthlySalaryPaise });
  }
  for (const place of PAY_PLACES) {
    const c = rule.components[place] ?? DEFAULT_COMPONENT;
    if (c.kind === 'percent') {
      const b = places?.[place];
      if (!b) continue;
      const pkg = pkgOf(b, c.basis);
      const own = baseOf(b, c.basis) - pkg;
      if (own !== 0) {
        lines.push({ kind: 'percent', place, basis: c.basis, pct: c.pct, basePaise: own, amountPaise: roundToRupeeHalfUp((own * c.pct) / 100) });
      }
      if (pkg !== 0) {
        lines.push({ kind: 'package_adjustment', place, basis: c.basis, pct: c.pct, basePaise: pkg, amountPaise: roundToRupeeHalfUp((pkg * c.pct) / 100) });
      }
    } else if (c.kind === 'per_visit') {
      const d = delivered?.[place];
      if (!d || d.count <= 0) continue;
      lines.push({
        kind: 'per_visit',
        place,
        count: d.count,
        packageSessions: d.packageSessions,
        complimentary: d.complimentary,
        unitPaise: c.amountPaise,
        amountPaise: roundToRupeeHalfUp(d.count * c.amountPaise),
      });
    }
  }
  return { therapistId, hasRule: true, lines, totalPaise: lines.reduce((s, l) => s + l.amountPaise, 0) };
}

/** A place's pay in a few words: "Included in fixed pay", "35% of net revenue", "₹300 per visit". */
export function componentText(c: PayComponent): string {
  if (c.kind === 'percent') return `${c.pct || 0}% of net revenue${c.basis === 'post_tax' ? ' after tax' : ''}`;
  if (c.kind === 'per_visit') return `${formatAmount(c.amountPaise)} per visit`;
  return 'Included in fixed pay';
}

/** A whole pay plan in one line, kept on a payslip: "₹30,000 fixed pay + 35% of net revenue at Home". */
export function ruleText(rule: TherapistPayRule, places: PayPlace[]): string {
  const parts: string[] = [];
  if (rule.monthlySalaryPaise && rule.monthlySalaryPaise > 0) parts.push(`${formatAmount(rule.monthlySalaryPaise)} fixed pay`);
  const variable = places.map((p) => ({ p, c: rule.components[p] ?? DEFAULT_COMPONENT })).filter((x) => x.c.kind !== 'covered');
  // The same pay at every place reads as one phrase, not "… at OP + … at Home + … at Ward".
  if (variable.length > 0 && variable.length === places.length && variable.every((x) => componentText(x.c) === componentText(variable[0].c))) {
    parts.push(componentText(variable[0].c));
  } else {
    for (const x of variable) parts.push(`${componentText(x.c)} at ${DEPARTMENT_LABELS[x.p]}`);
  }
  return parts.length ? parts.join(' + ') : 'No pay';
}

export interface PendingStatutoryAdjustment {
  kind: 'professional_tax' | 'tds';
  amountPaise: Paise;
  note: string;
}

/**
 * Computes statutory deductions configured on the therapist's pay plan that haven't been added
 * to the month's adjustments yet. PT is strictly gated on `allowPt` (`isGstIndia && +91`).
 */
export function pendingStatutoryAdjustments(opts: {
  rule: TherapistPayRule | null;
  grossEarningsPaise: Paise;
  existingAdjustments: readonly { kind: string }[];
  allowPt: boolean;
}): PendingStatutoryAdjustment[] {
  const { rule, grossEarningsPaise, existingAdjustments, allowPt } = opts;
  if (!rule) return [];
  const existing = new Set(existingAdjustments.map((a) => a.kind));
  const out: PendingStatutoryAdjustment[] = [];
  if (allowPt && rule.defaultPtPaise && rule.defaultPtPaise > 0 && !existing.has('professional_tax')) {
    out.push({
      kind: 'professional_tax',
      amountPaise: rule.defaultPtPaise,
      note: 'From pay plan',
    });
  }
  if (rule.defaultTdsPct && rule.defaultTdsPct > 0 && grossEarningsPaise > 0 && !existing.has('tds')) {
    const tdsPaise = roundToRupeeHalfUp((grossEarningsPaise * rule.defaultTdsPct) / 100);
    if (tdsPaise > 0) {
      out.push({
        kind: 'tds',
        amountPaise: tdsPaise,
        note: `From pay plan (${rule.defaultTdsPct}%)`,
      });
    }
  }
  return out;
}

/**
 * Builds a targeted `https://wa.me/<digits>?text=...` payslip summary link for a locked month.
 * Privacy guard: returns `null` when phone is missing or invalid — never returns bare `wa.me/?text=`.
 */
export function buildPayslipWhatsAppUrl(opts: {
  clinicName: string;
  monthLabel: string;
  therapistName: string;
  phone: string | null | undefined;
  defaultCountryCode: string;
  visitCount: number | null;
  earningsPaise: Paise;
  deductionsPaise: Paise;
  netPayPaise: Paise;
  paidPaise: Paise;
  duePaise: Paise;
}): string | null {
  const raw = opts.phone?.trim() ?? '';
  if (!raw) return null;
  const compact = raw.replace(/[\s\-()]/g, '');
  if (!/\d/.test(compact)) return null;
  const { code, national } = splitPhone(compact.replace(/^00/, '+'), opts.defaultCountryCode);
  if (!national.replace(/\D/g, '')) return null;
  const digits = `${code}${national}`.replace(/\D/g, '');
  if (!digits) return null;

  const lines = [
    `${opts.clinicName} — Payslip summary (${opts.monthLabel})`,
    `Hi ${opts.therapistName},`,
    ...(opts.visitCount !== null ? [`Visits: ${Math.round(opts.visitCount * 100) / 100}`] : []),
    `Gross earnings: ${formatAmount(opts.earningsPaise)}`,
    ...(opts.deductionsPaise > 0 ? [`Deductions: −${formatAmount(opts.deductionsPaise)}`] : []),
    `Net pay: ${formatAmount(opts.netPayPaise)}`,
    `Paid: ${formatAmount(opts.paidPaise)}`,
    opts.duePaise > 0
      ? `Balance due: ${formatAmount(opts.duePaise)}`
      : opts.duePaise < 0
        ? `Overpaid by ${formatAmount(-opts.duePaise as Paise)}`
        : 'Status: Paid in full',
  ];
  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}
