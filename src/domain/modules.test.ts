import { describe, expect, it } from 'vitest';
import { CLINIC_MODULES, canTurnOff, moduleState, moduleSwitchPatch, planAllows, type ModuleKey } from './modules';
import { tierIncludes, type PlanFeature } from './plans';
import type { Clinic, PlanTier } from './types';

const clinic = (over: Partial<Clinic> = {}) => ({ id: 'c1', name: 'Clinic', earlyAccess: true, ...over }) as Clinic;
const mod = (key: ModuleKey) => CLINIC_MODULES.find((m) => m.key === key)!;
const on = (tier: PlanTier) => (f: PlanFeature) => tierIncludes(tier, f);
const state = (key: ModuleKey, c: Clinic, tier: PlanTier) => moduleState(mod(key), c, on(tier));

describe('the module list', () => {
  it('is grouped as Clinical, then Running the clinic', () => {
    expect(CLINIC_MODULES.filter((m) => m.group === 'clinical').map((m) => m.key)).toEqual(['fascial', 'sports', 'exercises', 'inpatient']);
    expect(CLINIC_MODULES.filter((m) => m.group === 'running').map((m) => m.key)).toEqual(['booking', 'hr', 'partner']);
  });
});

describe('moduleState', () => {
  it('reads on and off from the clinic', () => {
    expect(state('sports', clinic(), 'solo')).toBe('off');
    expect(state('sports', clinic({ sportsEnabled: true }), 'solo')).toBe('on');
    expect(state('inpatient', clinic(), 'clinic')).toBe('off');
    expect(state('inpatient', clinic({ careLocations: ['clinic', 'ward'] }), 'clinic')).toBe('on');
    expect(state('booking', clinic({ onlineBookingEnabled: true }), 'solo')).toBe('on');
    expect(state('hr', clinic({ hrEnabled: true }), 'clinic_plus')).toBe('on');
    expect(state('partner', clinic({ hasPartner: true }), 'solo')).toBe('on');
  });

  it('soon wins over plan', () => {
    const later = clinic({ earlyAccess: false });
    expect(state('sports', later, 'lite')).toBe('soon');
    expect(state('inpatient', later, 'lite')).toBe('soon');
    expect(state('exercises', later, 'clinic_plus')).toBe('soon');
    // Sports saved as on does nothing without early access, so it is not shown as on.
    expect(state('sports', clinic({ earlyAccess: false, sportsEnabled: true }), 'clinic_plus')).toBe('soon');
  });

  it('exercises are on for every plan once open to the clinic', () => {
    expect(state('exercises', clinic(), 'lite')).toBe('on');
  });

  it('a module the plan does not have reads plan', () => {
    expect(state('fascial', clinic(), 'lite')).toBe('plan');
    expect(state('fascial', clinic({ earlyAccess: false }), 'solo')).toBe('on');
    expect(state('sports', clinic(), 'lite')).toBe('plan');
    expect(state('inpatient', clinic(), 'solo')).toBe('plan');
    expect(state('hr', clinic(), 'clinic')).toBe('plan');
    expect(state('partner', clinic(), 'lite')).toBe('plan');
  });

  it('one that is on but no longer in the plan still reads on', () => {
    expect(state('hr', clinic({ hrEnabled: true }), 'clinic')).toBe('on');
    expect(planAllows(mod('hr'), on('clinic'))).toBe(false);
    expect(state('inpatient', clinic({ earlyAccess: false, careLocations: ['clinic', 'ward'] }), 'solo')).toBe('on');
    expect(state('partner', clinic({ hasPartner: true }), 'lite')).toBe('on');
  });

  it('online booking outside the plan reads plan, because the server closes the page', () => {
    expect(state('booking', clinic({ onlineBookingEnabled: true }), 'lite')).toBe('plan');
  });
});

describe('turning a module on and off', () => {
  it('refuses to turn Inpatient off when it is the only place', () => {
    expect(canTurnOff(mod('inpatient'), clinic({ careLocations: ['ward'] }))).toEqual({ ok: false, reason: 'Turn on Clinic or Home visit first.' });
    expect(canTurnOff(mod('inpatient'), clinic({ careLocations: ['home', 'ward'] }))).toEqual({ ok: true });
    expect(canTurnOff(mod('hr'), clinic({ hrEnabled: true }))).toEqual({ ok: true });
  });

  it('changes only its own fields, and keeps the other places', () => {
    expect(moduleSwitchPatch('sports', clinic(), true)).toEqual({ sportsEnabled: true });
    expect(moduleSwitchPatch('hr', clinic({ hrEnabled: true }), false)).toEqual({ hrEnabled: false });
    expect(moduleSwitchPatch('inpatient', clinic({ careLocations: ['home'] }), true)).toEqual({ careLocations: ['home', 'ward'] });
    expect(moduleSwitchPatch('inpatient', clinic({ careLocations: ['clinic', 'home', 'ward'] }), false)).toEqual({ careLocations: ['clinic', 'home'] });
  });
});
