import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLAN_TIER_LABELS, VISIT_CAP_GRACE, tierIncludes, type PlanFeature } from './plans';

const TIERS = ['lite', 'solo', 'clinic', 'clinic_plus'] as const;

/** The names: `plan_tier_label()` and PLAN_TIER_LABELS. The numbers have one home, the database, so there is nothing to compare. */
describe('plan_tier_label gives the name the app shows', () => {
  const sql = readFileSync('supabase/migrations/20270109100000_plan_limits_by_therapist.sql', 'utf8');
  for (const tier of TIERS) it(tier, () => expect(sql).toContain(`when '${tier}' then '${PLAN_TIER_LABELS[tier]}'`));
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

it('the server allows as many visits past the cap as the app says', () => {
  const sql = readFileSync('supabase/migrations/20261028210000_fix_upsert_race_guards.sql', 'utf8');
  expect(sql).toContain(`v_buffer int := ${VISIT_CAP_GRACE};`);
});
