import { describe, expect, it } from 'vitest';
import {
  buildSetupSteps,
  completedStepsKey,
  finishCardMode,
  isEstablishedClinic,
  isSetupNudgeVisible,
  lastBackupMetaKey,
  parseCompletedSteps,
  servicesPricedSignal,
  setupCompletedOnKey,
  setupDismissedKey,
  summarizeSetup,
  unmatchedLogins,
  type SetupSignals,
} from './setupGuide';

const none: SetupSignals = {
  clinicProfileSet: false,
  servicesPriced: false,
  hasTherapist: false,
  teamInvited: false,
  loginsMatched: false,
  visitLogged: false,
  backedUp: false,
  unmatchedLoginCount: 0,
  catalogEmpty: true,
  upiReady: false,
  registrationReady: false,
  logoAndSignatureReady: false,
  clinicHoursSet: false,
};

const established: SetupSignals = {
  clinicProfileSet: true,
  servicesPriced: true,
  hasTherapist: true,
  teamInvited: true,
  loginsMatched: true,
  visitLogged: true,
  backedUp: true,
  unmatchedLoginCount: 0,
  catalogEmpty: false,
  upiReady: true,
  registrationReady: true,
  logoAndSignatureReady: true,
  clinicHoursSet: true,
};

describe('setup meta keys', () => {
  it('keep the exact strings real devices already store', () => {
    expect(setupDismissedKey('c1')).toBe('firstWeekChecklistDismissed:c1');
    expect(completedStepsKey('c1')).toBe('firstWeekChecklistCompletedSteps:c1');
    expect(lastBackupMetaKey('c1')).toBe('lastBackupExportedAt:c1');
    expect(setupCompletedOnKey('c1')).toBe('setupCompletedOn:c1');
  });

  it('are scoped per clinic and never collide', () => {
    expect(completedStepsKey('a')).not.toBe(completedStepsKey('b'));
    const keys = [
      setupDismissedKey('a'),
      completedStepsKey('a'),
      lastBackupMetaKey('a'),
      setupCompletedOnKey('a'),
    ];
    expect(new Set(keys).size).toBe(4);
  });
});

describe('buildSetupSteps & summarizeSetup (F1)', () => {
  it('orders Finish setting up card items cleanly and puts More you can set up under optional (no wait-synced)', () => {
    const steps = buildSetupSteps(false, true, false, false, {
      isIndia: true,
      chargesPatients: true,
      ownerTreats: true,
      usesTherapistRegistration: true,
      hasTherapist: true,
    });
    const cardIds = steps.filter((s) => s.group !== 'optional').map((s) => s.id);
    expect(cardIds).toEqual([
      'log-visit',
      'clinic-profile',
      'upi',
      'registration',
      'logo-signature',
      'clinic-hours',
      'invite-team',
    ]);
    const moreIds = steps.filter((s) => s.group === 'optional').map((s) => s.id);
    expect(moreIds).toEqual([
      'price-services',
      'clinical-notes',
      'booking',
      'notifications',
      'billing',
      'backup',
    ]);
    expect(steps.find((s) => s.id === 'wait-synced')).toBeUndefined();
  });

  it('gates items by country, billing, plan, owner-treats, joined teammate, and password', () => {
    // Non-India, non-invoicing, solo, "I don't bill", owner doesn't treat and no therapist yet, no password
    const steps = buildSetupSteps(true, false, false, true, {
      isIndia: false,
      chargesPatients: false,
      ownerTreats: false,
      usesTherapistRegistration: true,
      hasTherapist: false,
    });
    const cardIds = steps.filter((s) => s.group !== 'optional').map((s) => s.id);
    expect(cardIds).toEqual([
      'log-visit',
      'clinic-profile',
      'clinic-hours',
      'add-therapist',
      'set-password',
    ]);

    // India Lite (no invoicing, solo, charges patients): UPI IS included, Logo/signature is NOT
    const indiaLite = buildSetupSteps(true, false, false, false, {
      isIndia: true,
      chargesPatients: true,
      ownerTreats: true,
      usesTherapistRegistration: false,
      hasTherapist: true,
    });
    expect(indiaLite.filter((s) => s.group !== 'optional').map((s) => s.id)).toEqual([
      'log-visit',
      'clinic-profile',
      'upi',
      'clinic-hours',
    ]);

    // Team plan once a teammate has joined and a therapist is unlinked
    const withUnlinked = buildSetupSteps(false, true, false, false, {
      isIndia: true,
      chargesPatients: true,
      ownerTreats: true,
      usesTherapistRegistration: true,
      hasTherapist: true,
      hasJoinedTeammate: true,
      hasUnlinkedMember: true,
    });
    expect(withUnlinked.filter((s) => s.group !== 'optional').map((s) => s.id)).toContain('link-therapist');
  });

  it('auto-ticks items from signals and counts only card items in done/total', () => {
    const steps = buildSetupSteps(true, true, false, false, {
      isIndia: true,
      chargesPatients: true,
      ownerTreats: true,
      usesTherapistRegistration: true,
      hasTherapist: true,
    });
    const p0 = summarizeSetup(steps, none, new Set());
    expect(p0.done).toBe(0);
    expect(p0.total).toBe(5);
    expect(p0.next?.id).toBe('log-visit');

    const pDone = summarizeSetup(steps, established, new Set());
    expect(pDone.allDone).toBe(true);
    expect(pDone.done).toBe(5);
    expect(pDone.total).toBe(5);
    expect(pDone.next).toBeNull();

    // clinic-hours follows clinicHoursSet directly (not db.meta manual ticks)
    const pHoursOpen = summarizeSetup(steps, { ...established, clinicHoursSet: false }, new Set());
    expect(pHoursOpen.allDone).toBe(false);
    expect(pHoursOpen.steps.find((s) => s.id === 'clinic-hours')?.status).toBe('next');
  });
});

describe('finishCardMode (F1)', () => {
  it('shows checklist while unfinished, "all-set" for the rest of the completion day, and hidden on later days or when dismissed', () => {
    expect(finishCardMode({ dismissed: false, allDone: false, completedOn: null, today: '2026-12-06' })).toBe('checklist');
    expect(finishCardMode({ dismissed: true, allDone: false, completedOn: null, today: '2026-12-06' })).toBe('hidden');
    expect(finishCardMode({ dismissed: false, allDone: true, completedOn: null, today: '2026-12-06' })).toBe('all-set');
    expect(finishCardMode({ dismissed: false, allDone: true, completedOn: '2026-12-06', today: '2026-12-06' })).toBe('all-set');
    expect(finishCardMode({ dismissed: false, allDone: true, completedOn: '2026-12-06', today: '2026-12-07' })).toBe('hidden');
  });

  it('keeps the card hidden for an established existing clinic (nothing reappears), but keeps it visible for a new clinic that started it', () => {
    expect(isEstablishedClinic(established)).toBe(true);
    expect(isEstablishedClinic(none)).toBe(false);
    // Established clinic that never dismissed and never ticked the new items: card does NOT reappear.
    expect(
      finishCardMode({
        dismissed: false,
        allDone: false,
        completedOn: null,
        today: '2026-12-06',
        established: true,
        activated: false,
      })
    ).toBe('hidden');
    // New clinic that saw the card before its first visit (activated=true) and just logged its first visit: stays visible.
    expect(
      finishCardMode({
        dismissed: false,
        allDone: false,
        completedOn: null,
        today: '2026-12-06',
        established: true,
        activated: true,
      })
    ).toBe('checklist');
  });
});

describe('isSetupNudgeVisible', () => {
  const steps = buildSetupSteps(false, true);

  it('shows for a new clinic missing the basics and respects earlier dismissal', () => {
    expect(isSetupNudgeVisible(none, summarizeSetup(steps, none, new Set()), false)).toBe(true);
    expect(isSetupNudgeVisible(none, summarizeSetup(steps, none, new Set()), true)).toBe(false);
  });

  it('stays hidden for an established clinic', () => {
    expect(isSetupNudgeVisible(established, summarizeSetup(steps, established, new Set(['clinic-hours'])), false)).toBe(false);
  });
});

describe('parseCompletedSteps & unmatchedLogins & servicesPricedSignal', () => {
  it('reads stored ids and tolerates bad values', () => {
    expect(parseCompletedSteps('["a","b",3]')).toEqual(new Set(['a', 'b']));
    expect(parseCompletedSteps('not json')).toEqual(new Set());
    expect(parseCompletedSteps(undefined)).toEqual(new Set());
  });

  it('counts only therapist logins with no therapist, never a therapist without a login', () => {
    const roster = [{ userId: 'me' }, { userId: null }];
    const login = (role: string, userId: string) => ({ role, userId });
    expect(unmatchedLogins([login('admin', 'me'), login('front_desk', 'desk')], roster)).toBe(0);
    expect(unmatchedLogins([login('therapist', 'me')], roster)).toBe(0);
    expect(unmatchedLogins([login('therapist', 'new')], roster)).toBe(1);
    expect(unmatchedLogins(null, roster)).toBe(0);
  });

  it('servicesPricedSignal handles priced services and "I don\'t bill"', () => {
    expect(servicesPricedSignal([{ basePricePaise: 0, active: true }], { chargesPatients: true })).toBe(false);
    expect(servicesPricedSignal([{ basePricePaise: 50000, active: true }], {})).toBe(true);
    expect(servicesPricedSignal([{ basePricePaise: 0, active: true }], { chargesPatients: false })).toBe(true);
  });
});

describe('the steps about this device, and the practice visit', () => {
  const ids = (opts: Parameters<typeof buildSetupSteps>[4]) => buildSetupSteps(false, true, false, false, opts).map((s) => s.id);
  const todo = { device: { install: 'todo', alerts: 'todo' }, practice: true } as const;

  it('come first, and are left out where they do not apply', () => {
    expect(ids(todo).slice(0, 4)).toEqual(['install', 'alerts', 'practice-visit', 'log-visit']);
    expect(ids({ device: {} })[0]).toBe('log-visit');
    expect(ids({})).toEqual(ids({ device: {} }));
  });

  it('tick when the device says so, or when the person did', () => {
    const steps = buildSetupSteps(false, true, false, false, { device: { install: 'done', alerts: 'todo' } });
    const status = (done: string[]) => summarizeSetup(steps, none, new Set(done)).steps.slice(0, 2).map((s) => s.status);
    expect(status([])).toEqual(['done', 'next']);
    expect(status(['alerts'])).toEqual(['done', 'done']);
  });

  it('the practice visit is never counted or asked for next', () => {
    const plain = summarizeSetup(buildSetupSteps(false, true), none, new Set());
    const withPractice = summarizeSetup(buildSetupSteps(false, true, false, false, { practice: true }), none, new Set());
    expect([withPractice.total, withPractice.next?.id]).toEqual([plain.total, plain.next?.id]);
    expect(withPractice.steps[0]).toMatchObject({ id: 'practice-visit', manual: false });
  });
});
