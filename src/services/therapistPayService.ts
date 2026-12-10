import { monthDateRange } from '@/domain/fiscalYear';
import type { Paise } from '@/domain/money';
import { deliveredVisitCounts, payBaseByTherapistAndPlace } from '@/domain/payBase';
import {
  isMonthStart,
  ruleInForce,
  therapistEarnings,
  type PayComponent,
  type TherapistEarnings,
  type TherapistPayRule,
} from '@/domain/therapistPay';
import type { TherapistPayPayment, UUID } from '@/domain/types';
import type { Repos } from '@/repositories/types';
import { loadPayBaseInput } from './reportService';

export interface RuleInput {
  clinicId: UUID;
  therapistId: UUID;
  effectiveFrom: string;
  monthlySalaryPaise: Paise | null;
  components: TherapistPayRule['components'];
}

export interface TherapistPayRow extends TherapistEarnings {
  name: string;
  paidPaise: Paise;
  duePaise: Paise;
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
        components: input.components,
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
      input: { amountPaise: Paise; paidDate: string | null; notes: string | null }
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
        deleted: false,
        updatedAt: new Date().toISOString(),
      };
      await repos.therapistPayPayments.put(payment);
      return payment;
    },

    async removePayment(payment: TherapistPayPayment): Promise<void> {
      await repos.therapistPayPayments.put({ ...payment, deleted: true, updatedAt: new Date().toISOString() });
    },

    /**
     * Every therapist's earnings for a month: the rule in force for that month applied to the pay base by place
     * and the delivered-visit counts (both from `domain/payBase`, the same figures the Monthly statement uses),
     * less what has been paid. A therapist with a rule, a visit or a payment gets a row.
     */
    async earnings(clinicId: UUID, year: number, month: number): Promise<TherapistPayRow[]> {
      const { from, to } = monthDateRange({ year, month });
      const [visits, therapists, rules, payments] = await Promise.all([
        repos.visits.list({ clinicId, from, to }),
        repos.therapists.list(clinicId, true),
        repos.therapistPayRules.list(clinicId),
        repos.therapistPayPayments.listByPeriod(clinicId, year, month),
      ]);
      const input = await loadPayBaseInput(clinicId, visits, from, to, repos);
      const places = payBaseByTherapistAndPlace(input);
      const delivered = deliveredVisitCounts(input);
      const paid = new Map<UUID, Paise>();
      for (const p of payments) paid.set(p.therapistId, ((paid.get(p.therapistId) ?? 0) + p.amountPaise) as Paise);
      const names = new Map(therapists.map((t) => [t.id, t.name]));
      const ids = new Set<UUID>([
        ...rules.filter((r) => !r.deleted).map((r) => r.therapistId),
        ...places.keys(),
        ...delivered.keys(),
        ...paid.keys(),
      ]);
      return [...ids]
        .map((id) => {
          const e = therapistEarnings(id, ruleInForce(rules, id, from), places.get(id), delivered.get(id));
          const paidPaise = (paid.get(id) ?? 0) as Paise;
          return { ...e, name: names.get(id) ?? 'Unknown', paidPaise, duePaise: (e.totalPaise - paidPaise) as Paise };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  };
}
