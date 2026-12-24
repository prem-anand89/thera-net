import { clinicDepartments } from '@/domain/departments';
import { monthDateRange, type FyMonth } from '@/domain/fiscalYear';
import type { Paise } from '@/domain/money';
import { deliveredVisitCounts, payBaseByTherapistAndPlace } from '@/domain/payBase';
import { payTotals, type AdjustmentLine, type LockLineInput, type LossDay, type MyPayMonth, type PayAdjustment, type PayAdjustmentKind, type PayMonthLine, type PayMonthStatus } from '@/domain/payAdjustments';
import {
  fixedPartsProblem,
  isMonthStart,
  ruleText,
  ruleInForce,
  therapistEarnings,
  type FixedPart,
  type PayComponent,
  type TherapistEarnings,
  type TherapistPayRule,
} from '@/domain/therapistPay';
import type { PayMethod, TherapistPayPayment, UUID } from '@/domain/types';
import type { Repos } from '@/repositories/types';
import { loadPayBaseInput } from './reportService';

export interface RuleInput {
  clinicId: UUID;
  therapistId: UUID;
  effectiveFrom: string;
  monthlySalaryPaise: Paise | null;
  fixedParts?: FixedPart[] | null;
  components: TherapistPayRule['components'];
  defaultPtPaise?: Paise | null;
  defaultTdsPct?: number | null;
}

/** `totalPaise` is net pay (earnings lines + bonuses − deductions); `duePaise` is net pay less payments. */
export interface TherapistPayRow extends TherapistEarnings {
  name: string;
  paidPaise: Paise;
  duePaise: Paise;
  adjustments: AdjustmentLine[];
  deductionsPaise: Paise;
  /** Delivered visits and net revenue behind the figures (null when a locked snapshot predates them). */
  visits: number | null;
  netRevenuePaise: number | null;
  /** One-line pay plan summary (the saved one on a locked month; null when there is no plan). */
  planText?: string | null;
  /** The therapist's title as saved at the lock (kept in the snapshot's visit counts), shown on the payslip. */
  designation?: string | null;
  /** True when the figures come from the month's locked snapshot. */
  locked: boolean;
}

export interface LockDiff {
  therapistId: UUID;
  name: string;
  /** Live net pay minus the saved net pay: above 0 means the therapist would now be paid more. */
  deltaPaise: number;
}

function validateComponent(c: PayComponent): string | null {
  if (c.kind === 'percent') {
    if (!Number.isFinite(c.pct) || c.pct <= 0 || c.pct > 100) return 'A percentage must be more than 0 and at most 100.';
  } else if (c.kind === 'per_visit') {
    if (!Number.isFinite(c.amountPaise) || c.amountPaise <= 0) return 'A per-visit amount must be more than 0.';
  }
  return null;
}

export function createTherapistPayService(repos: Repos) {
  return {
    async listRules(clinicId: UUID): Promise<TherapistPayRule[]> {
      const rules = await repos.therapistPayRules.list(clinicId);
      return rules.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    },

    /** Adds a rule, or replaces the live one the therapist already has for that start month. */
    async saveRule(input: RuleInput): Promise<TherapistPayRule> {
      if (!isMonthStart(input.effectiveFrom)) throw new Error('A pay rule starts on the 1st of a month.');
      if (input.monthlySalaryPaise !== null && input.monthlySalaryPaise < 0) throw new Error('The salary cannot be negative.');
      const partsProblem = fixedPartsProblem(input.fixedParts, input.monthlySalaryPaise);
      if (partsProblem) throw new Error(partsProblem);
      if (input.defaultPtPaise != null && input.defaultPtPaise < 0) throw new Error('Professional tax cannot be negative.');
      if (input.defaultTdsPct != null && (!Number.isFinite(input.defaultTdsPct) || input.defaultTdsPct < 0 || input.defaultTdsPct > 100)) {
        throw new Error('Tax withheld percentage must be between 0 and 100.');
      }
      for (const c of Object.values(input.components)) {
        const problem = validateComponent(c);
        if (problem) throw new Error(problem);
      }
      const existing = (await repos.therapistPayRules.list(input.clinicId)).find(
        (r) => r.therapistId === input.therapistId && r.effectiveFrom === input.effectiveFrom
      );
      const rule: TherapistPayRule = {
        id: existing?.id ?? crypto.randomUUID(),
        clinicId: input.clinicId,
        therapistId: input.therapistId,
        effectiveFrom: input.effectiveFrom,
        monthlySalaryPaise: input.monthlySalaryPaise,
        fixedParts: input.fixedParts?.length ? input.fixedParts : null,
        components: input.components,
        defaultPtPaise: input.defaultPtPaise && input.defaultPtPaise > 0 ? input.defaultPtPaise : null,
        defaultTdsPct: input.defaultTdsPct && input.defaultTdsPct > 0 ? input.defaultTdsPct : null,
        deleted: false,
        updatedAt: new Date().toISOString(),
      };
      await repos.therapistPayRules.put(rule);
      return rule;
    },

    async removeRule(rule: TherapistPayRule): Promise<void> {
      await repos.therapistPayRules.put({ ...rule, deleted: true, updatedAt: new Date().toISOString() });
    },

    listPayments(clinicId: UUID, year: number, month: number): Promise<TherapistPayPayment[]> {
      return repos.therapistPayPayments.listByPeriod(clinicId, year, month);
    },

    async addPayment(
      clinicId: UUID,
      therapistId: UUID,
      year: number,
      month: number,
      input: { amountPaise: Paise; paidDate: string | null; notes: string | null; method?: PayMethod | null; reference?: string | null }
    ): Promise<TherapistPayPayment> {
      if (!(input.amountPaise > 0)) throw new Error('Enter an amount above 0.');
      const payment: TherapistPayPayment = {
        id: crypto.randomUUID(),
        clinicId,
        therapistId,
        year,
        month,
        amountPaise: input.amountPaise,
        paidDate: input.paidDate,
        notes: input.notes,
        method: input.method ?? null,
        reference: input.reference?.trim() || null,
        deleted: false,
        updatedAt: new Date().toISOString(),
      };
      await repos.therapistPayPayments.put(payment);
      return payment;
    },

    /** Corrects a payment in place (amount, date, method, reference). */
    async editPayment(
      payment: TherapistPayPayment,
      input: { amountPaise: Paise; paidDate: string | null; method: PayMethod | null; reference: string | null }
    ): Promise<void> {
      if (!(input.amountPaise > 0)) throw new Error('Enter an amount above 0.');
      await repos.therapistPayPayments.put({
        ...payment,
        amountPaise: input.amountPaise,
        paidDate: input.paidDate,
        method: input.method,
        reference: input.reference?.trim() || null,
        updatedAt: new Date().toISOString(),
      });
    },

    async removePayment(payment: TherapistPayPayment): Promise<void> {
      await repos.therapistPayPayments.put({ ...payment, deleted: true, updatedAt: new Date().toISOString() });
    },

    /** Adjustments of one month (a locked month's are frozen by the server). */
    listAdjustments(clinicId: UUID, year: number, month: number): Promise<PayAdjustment[]> {
      return repos.payMonths.listAdjustments(clinicId, year, month);
    },

    /** Live loss-of-pay deductions of every month, with the days each stands for. */
    listLossOfPay(clinicId: UUID): Promise<PayAdjustment[]> {
      return repos.payMonths.listLossOfPay(clinicId);
    },

    async addAdjustment(
      clinicId: UUID,
      therapistId: UUID,
      year: number,
      month: number,
      input: { kind: PayAdjustmentKind; amountPaise: Paise; note: string | null; days?: LossDay[] | null }
    ): Promise<PayAdjustment> {
      if (!(input.amountPaise > 0)) throw new Error('Enter an amount above 0.');
      const adjustment: PayAdjustment = {
        id: crypto.randomUUID(),
        clinicId,
        therapistId,
        year,
        month,
        kind: input.kind,
        amountPaise: input.amountPaise,
        note: input.note?.trim() || null,
        ...(input.days?.length ? { days: input.days } : {}),
        deleted: false,
        updatedAt: new Date().toISOString(),
      };
      await repos.payMonths.putAdjustment(adjustment);
      return adjustment;
    },

    async removeAdjustment(a: PayAdjustment): Promise<void> {
      await repos.payMonths.putAdjustment({ ...a, deleted: true, updatedAt: new Date().toISOString() });
    },

    monthStatus(clinicId: UUID, year: number, month: number): Promise<PayMonthStatus | null> {
      return repos.payMonths.getMonth(clinicId, year, month);
    },

    /** The first month after `after` that is not locked (where a correction to a locked month can go). */
    async nextOpenMonth(clinicId: UUID, after: FyMonth): Promise<FyMonth> {
      let { year, month } = after;
      for (;;) {
        [year, month] = month === 12 ? [year + 1, 1] : [year, month + 1];
        if ((await repos.payMonths.getMonth(clinicId, year, month))?.status !== 'locked') return { year, month };
      }
    },

    /**
     * Every therapist's pay for a month. A locked month reads its saved snapshot (the lock is the record); an open
     * one is worked out from the pay plans and this device's visits. Payments are always read live.
     */
    async earnings(clinicId: UUID, year: number, month: number): Promise<TherapistPayRow[]> {
      const status = await repos.payMonths.getMonth(clinicId, year, month);
      if (status?.status === 'locked') return lockedRows(clinicId, year, month);
      return (await computeLive(clinicId, year, month)).rows;
    },

    /** Locks the month with the figures worked out now; the server adds the adjustments and the totals. */
    /** The signed-in therapist's own locked months, newest first, shaped like the admin's rows so one payslip draws both. */
    async myPay(clinicId: UUID): Promise<{ year: number; month: number; planText: string | null; row: TherapistPayRow; payments: MyPayMonth['payments'] }[]> {
      const months = await repos.payMonths.myPay(clinicId);
      return months.map((m) => {
        const l = m.line;
        const paidPaise = m.payments.reduce((n, p) => n + p.amountPaise, 0) as Paise;
        return {
          year: m.year,
          month: m.month,
          payments: m.payments,
          planText: l.planText,
          row: {
            therapistId: l.therapistId,
            name: l.therapistName,
            hasRule: true,
            lines: l.earnings,
            adjustments: l.adjustments,
            deductionsPaise: l.totalDeductionsPaise,
            visits: typeof l.visitCounts?.visits === 'number' ? l.visitCounts.visits : null,
            netRevenuePaise: typeof l.visitCounts?.netRevenuePaise === 'number' ? l.visitCounts.netRevenuePaise : null,
            designation: typeof l.visitCounts?.designation === 'string' ? l.visitCounts.designation : null,
            totalPaise: l.netPayPaise,
            paidPaise,
            duePaise: (l.netPayPaise - paidPaise) as Paise,
            locked: true,
          },
        };
      });
    },

    /** The signed-in therapist's locked months with where each payslip request stands. */
    myPayslips: (clinicId: UUID) => repos.payMonths.myPayslips(clinicId),
    requestPayslip: (clinicId: UUID, year: number, month: number) => repos.payMonths.requestPayslip(clinicId, year, month),
    /** Admin inbox of pending requests. */
    payslipRequests: (clinicId: UUID) => repos.payMonths.listPayslipRequests(clinicId),
    decidePayslipRequest: (requestId: UUID, issue: boolean, note?: string) => repos.payMonths.decidePayslipRequest(requestId, issue, note),

    async lockMonth(clinicId: UUID, year: number, month: number): Promise<void> {
      const { rows, extras } = await computeLive(clinicId, year, month);
      const lines: LockLineInput[] = rows
        .filter((r) => r.lines.length > 0 || r.adjustments.length > 0)
        .map((r) => ({
          therapistId: r.therapistId,
          name: r.name,
          planText: extras.get(r.therapistId)?.planText ?? null,
          visitCounts: extras.get(r.therapistId)?.visitCounts ?? {},
          earnings: r.lines,
        }));
      await repos.payMonths.lock(clinicId, year, month, lines);
    },

    async unlockMonth(clinicId: UUID, year: number, month: number, reason: string): Promise<void> {
      if (!reason.trim()) throw new Error('Give a reason for unlocking this month.');
      await repos.payMonths.unlock(clinicId, year, month, reason.trim());
    },

    /**
     * Net pay now (worked out live) against the last saved snapshot, per therapist, only where they differ. For a
     * locked month this says "visits changed since the lock"; before a re-lock it is the diff the admin confirms.
     */
    async diffAgainstSnapshot(clinicId: UUID, year: number, month: number): Promise<LockDiff[]> {
      const [{ rows }, saved] = await Promise.all([computeLive(clinicId, year, month), repos.payMonths.lines(clinicId, year, month)]);
      if (saved.length === 0) return [];
      const live = new Map(rows.map((r) => [r.therapistId, r]));
      const out: LockDiff[] = [];
      for (const s of saved) {
        const now = live.get(s.therapistId)?.totalPaise ?? 0;
        if (now !== s.netPayPaise) out.push({ therapistId: s.therapistId, name: s.therapistName, deltaPaise: now - s.netPayPaise });
      }
      for (const r of rows) {
        if (!saved.some((s) => s.therapistId === r.therapistId) && r.totalPaise !== 0) out.push({ therapistId: r.therapistId, name: r.name, deltaPaise: r.totalPaise });
      }
      return out.sort((a, b) => a.name.localeCompare(b.name));
    },
  };

  async function lockedRows(clinicId: UUID, year: number, month: number): Promise<TherapistPayRow[]> {
    const [lines, payments] = await Promise.all([repos.payMonths.lines(clinicId, year, month), repos.therapistPayPayments.listByPeriod(clinicId, year, month)]);
    const paid = new Map<UUID, Paise>();
    for (const p of payments) paid.set(p.therapistId, ((paid.get(p.therapistId) ?? 0) + p.amountPaise) as Paise);
    const rows = lines.map((l: PayMonthLine): TherapistPayRow => {
      const paidPaise = (paid.get(l.therapistId) ?? 0) as Paise;
      return {
        therapistId: l.therapistId,
        name: l.therapistName,
        hasRule: true,
        lines: l.earnings,
        adjustments: l.adjustments,
        deductionsPaise: l.totalDeductionsPaise,
        visits: typeof l.visitCounts?.visits === 'number' ? l.visitCounts.visits : null,
        netRevenuePaise: typeof l.visitCounts?.netRevenuePaise === 'number' ? l.visitCounts.netRevenuePaise : null,
        planText: l.planText,
        designation: typeof l.visitCounts?.designation === 'string' ? l.visitCounts.designation : null,
        totalPaise: l.netPayPaise,
        paidPaise,
        duePaise: (l.netPayPaise - paidPaise) as Paise,
        locked: true,
      };
    });
    // A payment to someone with no saved line still has to show.
    for (const [id, paidPaise] of paid) {
      if (!lines.some((l) => l.therapistId === id)) {
        rows.push({ therapistId: id, name: 'Unknown', hasRule: false, lines: [], adjustments: [], deductionsPaise: 0 as Paise, visits: null, netRevenuePaise: null, totalPaise: 0, paidPaise, duePaise: (0 - paidPaise) as Paise, locked: true });
      }
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * The month worked out from the pay plans, this device's visits and the month's adjustments: the rule in force for
   * the month applied to the pay base by place (from `domain/payBase`, the figures the Monthly statement uses).
   * A therapist with a plan, a visit, an adjustment or a payment gets a row.
   */
  async function computeLive(clinicId: UUID, year: number, month: number) {
    const { from, to } = monthDateRange({ year, month });
    const [visits, therapists, rules, payments, adjustments, clinicRow] = await Promise.all([
      repos.visits.list({ clinicId, from, to }),
      repos.therapists.list(clinicId, true),
      repos.therapistPayRules.list(clinicId),
      repos.therapistPayPayments.listByPeriod(clinicId, year, month),
      repos.payMonths.listAdjustments(clinicId, year, month),
      repos.clinics.get(clinicId),
    ]);
    // The plan line names only the places this clinic has (no "at IP" where Inpatient is off).
    const planPlaces = clinicDepartments(clinicRow ?? null);
    const input = await loadPayBaseInput(clinicId, visits, from, to, repos);
    const places = payBaseByTherapistAndPlace(input);
    const delivered = deliveredVisitCounts(input);
    const paid = new Map<UUID, Paise>();
    for (const p of payments) paid.set(p.therapistId, ((paid.get(p.therapistId) ?? 0) + p.amountPaise) as Paise);
    const adjBy = new Map<UUID, AdjustmentLine[]>();
    for (const a of adjustments) adjBy.set(a.therapistId, [...(adjBy.get(a.therapistId) ?? []), { id: a.id, kind: a.kind, amountPaise: a.amountPaise, note: a.note }]);
    const names = new Map(therapists.map((t) => [t.id, t.name]));
    const designations = new Map(therapists.map((t) => [t.id, t.designation?.trim() || null]));
    const ids = new Set<UUID>([
      ...rules.filter((r) => !r.deleted).map((r) => r.therapistId),
      ...places.keys(),
      ...delivered.keys(),
      ...paid.keys(),
      ...adjBy.keys(),
    ]);
    const extras = new Map<UUID, { planText: string | null; visitCounts: Record<string, unknown> }>();
    const rows = [...ids]
      .map((id): TherapistPayRow => {
        const rule = ruleInForce(rules, id, from);
        const e = therapistEarnings(id, rule, places.get(id), delivered.get(id));
        const adj = adjBy.get(id) ?? [];
        const t = payTotals(e.lines, adj);
        const paidPaise = (paid.get(id) ?? 0) as Paise;
        const byPlace = (delivered.get(id) ?? {}) as Record<string, { count?: number }>;
        const visitTotal = Object.values(byPlace).reduce((n, d) => n + (d?.count ?? 0), 0);
        const netRevenue = Object.values(places.get(id) ?? {}).reduce((n, b) => n + (b?.clinicSharePaise ?? 0), 0);
        // Kept in the snapshot so a locked row can show the same summary line.
        const planText = rule ? ruleText(rule, planPlaces) : null;
        extras.set(id, { planText, visitCounts: { ...byPlace, visits: visitTotal, netRevenuePaise: netRevenue, designation: designations.get(id) ?? null } });
        return { ...e, visits: visitTotal, netRevenuePaise: netRevenue, planText, designation: designations.get(id) ?? null, totalPaise: t.netPaise, name: names.get(id) ?? 'Unknown', paidPaise, duePaise: (t.netPaise - paidPaise) as Paise, adjustments: adj, deductionsPaise: t.deductionsPaise, locked: false };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    return { rows, extras };
  }
}
