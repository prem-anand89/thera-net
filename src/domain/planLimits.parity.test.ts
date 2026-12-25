import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLAN_TIER_LABELS, TIER_LIMITS, VISIT_CAP_GRACE, tierIncludes, type PlanFeature } from './plans';

const TIERS = ['lite', 'solo', 'clinic', 'clinic_plus'] as const;
const num = (v: string) => (v.startsWith('null') ? null : Number(v));

/**
 * `plan_tier_defaults()` in the migration and `TIER_LIMITS` in plans.ts are two copies of the same numbers (SQL for the
 * server, TypeScript for the wording). If one is edited alone, the Settings page would promise something the server does
 * not enforce. This reads the migration's VALUES table and compares it with the app's.
 */
describe('plan_tier_defaults matches TIER_LIMITS', () => {
  const sql = readFileSync('supabase/migrations/20270109100000_plan_limits_by_therapist.sql', 'utf8');
  const n = '(\\d+|null(?:::int)?)';
  const rows = [...sql.matchAll(new RegExp(`\\(\\s*'(lite|solo|clinic|clinic_plus)'\\s*,\\s*${n}\\s*,\\s*${n}\\s*,\\s*${n}\\s*,\\s*${n}\\s*\\)`, 'g'))];

  it('lists every tier once', () => {
    expect(rows.map((r) => r[1]).sort()).toEqual(['clinic', 'clinic_plus', 'lite', 'solo']);
  });

  for (const tier of TIERS) {
    it(`${tier}: other logins, monthly visits, therapists and front desk logins are the same`, () => {
      const row = rows.find((r) => r[1] === tier)!;
      const { otherLogins, visitsPerMonth, therapists, frontDesk } = TIER_LIMITS[tier];
      expect(row.slice(2, 6).map(num)).toEqual([otherLogins, visitsPerMonth, therapists, frontDesk]);
    });

    it(`${tier}: plan_tier_label gives the name the app shows`, () => {
      expect(sql).toContain(`when '${tier}' then '${PLAN_TIER_LABELS[tier]}'`);
    });
  }
});

/** What a plan switches on: `tier_has_feature()` and TIER_FEATURES. */
describe('tier_has_feature matches TIER_FEATURES', () => {
  const sql = readFileSync('supabase/migrations/20270109110000_plan_features.sql', 'utf8');
  const rows = [...sql.matchAll(/\('(lite|solo|clinic|clinic_plus)',\s*'(\w+)',\s*(true|false)\)/g)];
  // Written out by the type, so a feature added to the app without a row in SQL fails here. `fascial` is checked only by
  // the app: the server saves a note whatever it holds.
  const features = Object.keys({
    invoicing: 1, notePrinting: 1, booking: 1, sports: 1, revenueSplit: 1, inpatient: 1, teamPay: 1, hr: 1,
  } satisfies Record<Exclude<PlanFeature, 'fascial'>, 1>) as PlanFeature[];

  it('has one row for every plan and feature', () => {
    expect(rows.map((r) => `${r[1]} ${r[2]}`).sort()).toEqual(TIERS.flatMap((t) => features.map((f) => `${t} ${f}`)).sort());
  });

  it('has the same ticks', () => {
    for (const [, tier, feature, has] of rows) {
      expect(`${tier} ${feature} ${has}`).toBe(`${tier} ${feature} ${tierIncludes(tier as (typeof TIERS)[number], feature as PlanFeature)}`);
    }
  });
});

/** The HEP caps: `hep_tier_limits()` in the HEP migration and TIER_LIMITS.exercises / activePrograms. */
describe('hep_tier_limits matches TIER_LIMITS', () => {
  const sql = readFileSync('supabase/migrations/20261113200000_hep_module.sql', 'utf8');
  const fn = sql.slice(sql.indexOf('function public.hep_tier_limits'));
  const rows = [...fn.matchAll(/\(\s*'(lite|solo|clinic|clinic_plus)'\s*,\s*(\d+|null(?:::int)?)\s*,\s*(\d+|null(?:::int)?)\s*\)/g)];

  it('lists every tier once', () => {
    expect(rows.map((r) => r[1]).sort()).toEqual(['clinic', 'clinic_plus', 'lite', 'solo']);
  });

  for (const tier of TIERS) {
    it(`${tier}: exercises and active programs are the same`, () => {
      const row = rows.find((r) => r[1] === tier)!;
      expect({ exercises: num(row[2]), activePrograms: num(row[3]) }).toEqual({
        exercises: TIER_LIMITS[tier].exercises,
        activePrograms: TIER_LIMITS[tier].activePrograms,
      });
    });
  }
});

it('the server allows as many visits past the cap as the app says', () => {
  const sql = readFileSync('supabase/migrations/20261028210000_fix_upsert_race_guards.sql', 'utf8');
  expect(sql).toContain(`v_buffer int := ${VISIT_CAP_GRACE};`);
});
