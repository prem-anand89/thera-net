import { readFileSync } from 'node:fs';
import { readPlanNumbers, type PlanNumbers } from '@/domain/planNumbers';

/** The numbers the database starts with (migration 20270120100000), read from the migration itself: tests have no copy of their own. */
export function startingPlanNumbers(): PlanNumbers {
  const sql = readFileSync('supabase/migrations/20270120100000_plan_numbers.sql', 'utf8');
  const n = '\\s*(\\d+|null)\\s*';
  const rows = [...sql.matchAll(new RegExp(`\\('(\\w+)',\\s*'[\\d-]+',${Array(8).fill(n).join(',')}\\)`, 'g'))];
  const num = (v: string) => (v === 'null' ? null : Number(v));
  const plans = Object.fromEntries(
    rows.map(([, tier, ...v]) => {
      const [monthlyPaise, yearlyPerMonthPaise, therapists, frontDesk, otherLogins, visitsPerMonth, exercises, activePrograms] = v.map(num);
      return [tier, { monthlyPaise, yearlyPerMonthPaise, therapists, frontDesk, otherLogins, visitsPerMonth, exercises, activePrograms }];
    })
  );
  const [, launchUntil, percent] = sql.match(/insert into platform_admin\.plan_terms .*values \('[\d-]+', '([\d-]+)', (\d+)\)/)!;
  return readPlanNumbers({ launchUntil, extraClinicPercent: Number(percent), plans })!;
}
