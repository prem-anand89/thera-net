import { formatAmount, type Paise } from '@/domain/money';
import type { UUID } from '@/domain/types';
import type { AttributionEntry } from '@/services/attributionAuditService';
import { MECHANISM_LABEL, basisText, myRows, summarize } from '@/features/reports/attributionAuditView';
import { clinicTotals, colleagueTotals, creditLines, creditsSummary } from './creditsView';

/**
 * The one "Ledger → Credits" page (Credits tab + Reports → Attribution audit merged, 2026-11-30). Both old screens
 * already read the same `attributionAuditService.monthly` entries and the same post-tax amounts, so this model only
 * joins their wording; it adds no money logic and every total comes from the functions they already used
 * (`summarize`, `myRows`, `creditsSummary`, `colleagueTotals`, `clinicTotals`).
 *
 * Privacy rule: bill amounts, gross amounts and package prices exist only in `bill`, and `bill` is only filled when
 * `showBill` is true. A therapist's own statement is always built with `showBill: false`; only an admin with revenue
 * split can switch it on.
 */

export interface CreditRow {
  key: string;
  visitId: UUID;
  patientId: UUID;
  date: string;
  /** Post-tax amount that moved, always positive; `direction` says which way for the subject. */
  amountPaise: Paise;
  fromTherapistId: UUID;
  toTherapistId: UUID;
  /** Subject view only: 'from' = money came to the subject, 'to' = it went to a colleague. Whole clinic: null. */
  direction: 'from' | 'to' | null;
  /** Subject view only: the colleague on the other side. */
  colleagueId: UUID | null;
  /** The reason, short ("Package session 3 of 7", "40% share", "Share of the visit"). */
  reason: string;
  /** One quiet line (date, who did the work, package billed, "set by hand"). */
  detail: string;
  /** Admin "Show bill amounts" only. */
  bill?: {
    mechanismLabel: string;
    basis: string;
    visitBillPaise: Paise | null;
    grossPaise: Paise | null;
    packageTotalPaise: Paise | null;
    /** The visit's stored shares were not valid, so the entry comes from shares recomputed from its lines. */
    repaired: boolean;
    manual: boolean;
  };
}

export interface CreditsPageOptions {
  /** The therapist whose statement this is; omitted = the whole clinic. */
  subjectId?: UUID;
  /** The viewer is the subject ("done by you"). */
  isSelf: boolean;
  nameOf: (id: UUID) => string;
  /** Admin with revenue split only. */
  showBill: boolean;
}

/** The rows of the page, newest first, in the same wording the Credits tab used (plus the audit's detail when asked). */
export function creditRows(entries: AttributionEntry[], opts: CreditsPageOptions): CreditRow[] {
  const sortNewest = <T extends { date: string }>(a: T[]) => [...a].sort((x, y) => y.date.localeCompare(x.date));
  const withBill = (e: AttributionEntry) =>
    opts.showBill
      ? {
          bill: {
            mechanismLabel: MECHANISM_LABEL[e.mechanism],
            basis: basisText(e, opts.nameOf),
            visitBillPaise: e.visitBillPaise,
            grossPaise: e.grossPaise,
            packageTotalPaise: e.packageTotalPaise,
            repaired: e.repaired,
            manual: e.mechanism === 'manual_split',
          },
        }
      : {};

  if (opts.subjectId) {
    const mine = myRows(entries, opts.subjectId);
    const lines = creditLines(mine, { subjectId: opts.subjectId, isSelf: opts.isSelf, nameOf: opts.nameOf });
    return mine.map((r, i) => ({
      key: lines[i].key,
      visitId: r.entry.visitId,
      patientId: r.entry.patientId,
      date: r.entry.visitDate,
      amountPaise: Math.abs(r.signedPaise),
      fromTherapistId: r.entry.fromTherapistId,
      toTherapistId: r.entry.toTherapistId,
      direction: lines[i].direction,
      colleagueId: r.withTherapistId,
      reason: lines[i].reason,
      detail: lines[i].detail,
      ...withBill(r.entry),
    }));
  }

  return sortNewest(
    entries.map((e, i) => {
      // Reuse the statement wording by viewing the entry from the receiver's side.
      const line = creditLines(myRows([e], e.toTherapistId), { subjectId: e.toTherapistId, isSelf: false, nameOf: opts.nameOf })[0];
      return {
        key: `${e.visitId}-${e.mechanism}-${i}`,
        visitId: e.visitId,
        patientId: e.patientId,
        date: e.visitDate,
        amountPaise: e.postTaxPaise,
        fromTherapistId: e.fromTherapistId,
        toTherapistId: e.toTherapistId,
        direction: null,
        colleagueId: null,
        reason: line.reason,
        detail: line.detail,
        ...withBill(e),
      } satisfies CreditRow;
    })
  );
}

export interface CreditsTotals {
  /** Money that came to the subject / went to colleagues / the difference. Whole clinic: gave = received = moved. */
  received: Paise;
  gave: Paise;
  net: Paise;
}

/** The footer figures. For one therapist they are exactly `summarize()`'s given / received, i.e. Credits received / given. `net` equals the change in the Monthly statement's Net (post-tax Net minus the therapist's own visits' post-tax). It does NOT match the statement's Shared column, which is gross and bill-level. */
export function creditsTotals(entries: AttributionEntry[], subjectId?: UUID): CreditsTotals {
  if (subjectId) {
    const s = creditsSummary(myRows(entries, subjectId));
    return { received: s.credits, gave: s.debits, net: s.net };
  }
  const moved = clinicTotals(entries).movedPaise;
  return { received: moved, gave: moved, net: 0 };
}

export { clinicTotals, colleagueTotals, summarize };

/** "Credit ₹1,800" / "Debit ₹1,800" wording for an amount, so no screen re-invents it. */
export function creditAmountText(direction: 'from' | 'to' | null, paise: Paise): string {
  if (direction === 'to') return `Debit ${formatAmount(paise)}`;
  return `Credit ${formatAmount(paise)}`;
}
