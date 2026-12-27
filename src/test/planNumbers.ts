import { readFileSync } from 'node:fs';
import { readPlanNumbers, type PlanNumbers } from '@/domain/planNumbers';

/**
 * The first prices (migration 20270120100000) with the limits of today (20270125100000 changed Starter and Solo), read from the
 * migrations themselves: tests have no copy of their own. Prices set later are data, so no test depends on them.
 */
export function startingPlanNumbers(): PlanNumbers {
  const sql = readFileSync('supabase/migrations/20270120100000_plan_numbers.sql', 'utf8');
  const n = '\\s*(\\d+|null)\\s*';
  const limitsSql = readFileSync('supabase/migrations/20270125100000_office_logins.sql', 'utf8');
  const rowsOf = (text: string) => [...text.matchAll(new RegExp(`\\('(\\w+)',\\s*'[\\d-]+',${Array(8).fill(n).join(',')}\\)`, 'g'))];
  const num = (v: string) => (v === 'null' ? null : Number(v));
  const read = (text: string) => Object.fromEntries(
    rowsOf(text).map(([, tier, ...v]) => {
      const [monthlyPaise, yearlyPerMonthPaise, therapists, frontDesk, otherLogins, visitsPerMonth, exercises, activePrograms] = v.map(num);
      return [tier, { monthlyPaise, yearlyPerMonthPaise, therapists, frontDesk, otherLogins, visitsPerMonth, exercises, activePrograms }];
    })
  );
  const plans = read(sql);
  for (const [tier, now] of Object.entries(read(limitsSql))) {
    plans[tier] = { ...now, monthlyPaise: plans[tier].monthlyPaise, yearlyPerMonthPaise: plans[tier].yearlyPerMonthPaise };
  }
  const [, launchUntil, percent] = sql.match(/insert into platform_admin\.plan_terms .*values \('[\d-]+', '([\d-]+)', (\d+)\)/)!;
  return readPlanNumbers({ launchUntil, extraClinicPercent: Number(percent), plans })!;
}
