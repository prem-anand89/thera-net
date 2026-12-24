import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { featureOpenToClinic, type EarlyAccessClinic } from './earlyAccess';
import { hepAvailableForClinic } from './hep';
import { sportsAvailableForClinic, sportsOnForClinic } from './sports/aclSwitch';

const gates = { sports: sportsAvailableForClinic, exercises: hepAvailableForClinic, inpatient: (clinic: EarlyAccessClinic) => featureOpenToClinic('inpatient', clinic) };

describe.each(Object.entries(gates))('early access: %s', (_name, open) => {
  it('follows the mark on the clinic, never its name', () => {
    expect(open({ earlyAccess: true })).toBe(true);
    expect(open({ earlyAccess: false })).toBe(false);
    expect(open({ name: 'Physio Clinic' } as { earlyAccess?: boolean })).toBe(false);
    expect(open(null)).toBe(false);
  });
});

describe('sportsOnForClinic', () => {
  it('needs both the mark and the clinic switch', () => {
    expect(sportsOnForClinic({ earlyAccess: true, sportsEnabled: true })).toBe(true);
    expect(sportsOnForClinic({ earlyAccess: true, sportsEnabled: false })).toBe(false);
    expect(sportsOnForClinic({ earlyAccess: false, sportsEnabled: true })).toBe(false);
    expect(sportsOnForClinic({ sportsEnabled: true })).toBe(false);
  });
});

describe('early access migration', () => {
  const sql = readFileSync(resolve(process.cwd(), 'supabase/migrations/20270108100000_clinic_early_access.sql'), 'utf8');
  it('keeps the stored value instead of refusing the save, so an older app version can still save clinic settings', () => {
    expect(sql).toContain('new.early_access := old.early_access;');
    const fn = sql.slice(sql.indexOf('create or replace function'), sql.indexOf('drop trigger'));
    expect(fn).not.toMatch(/raise/);
  });
  it('is off by default and locked on inserts and updates', () => {
    expect(sql).toMatch(/before insert or update on public\.clinics/);
    expect(sql).toContain('default false');
  });
});
