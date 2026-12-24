import { describe, expect, it } from 'vitest';
import {
  SETTINGS_CARDS,
  SETTINGS_TAB_META,
  hasCustomShifts,
  matchSettingsCards,
  parseSettingsSearch,
  shouldShowWorkingHours,
} from './sections';

describe('parseSettingsSearch', () => {
  it('accepts the seven current tabs', () => {
    for (const tab of ['general', 'modules', 'notes', 'services', 'booking', 'billing', 'account']) {
      expect(parseSettingsSearch({ tab })).toEqual({ tab });
    }
  });

  it('maps every old tab to its new home', () => {
    expect(parseSettingsSearch({ tab: 'profile' })).toEqual({ tab: 'general' });
    expect(parseSettingsSearch({ tab: 'patientComms' })).toEqual({ tab: 'booking' });
    expect(parseSettingsSearch({ tab: 'partner' })).toEqual({ tab: 'billing' });
    expect(parseSettingsSearch({ tab: 'catalog' })).toEqual({ tab: 'services' });
    expect(parseSettingsSearch({ tab: 'plan' })).toEqual({ tab: 'account' });
    expect(parseSettingsSearch({ tab: 'data' })).toEqual({ tab: 'account' });
  });

  it('keeps the two catalog views on the services tab, including the pre-merge treatments name', () => {
    expect(parseSettingsSearch({ tab: 'catalog', catalogView: 'treatments' })).toEqual({
      tab: 'services',
      catalogView: 'treatments',
    });
    expect(parseSettingsSearch({ tab: 'treatments' })).toEqual({ tab: 'services', catalogView: 'treatments' });
    expect(parseSettingsSearch({ tab: 'services' })).toEqual({ tab: 'services' });
  });

  it('sends every old referral-sources link to the Notes & referrals tab, at the card', () => {
    const landing = { tab: 'notes', card: 'referrals' };
    expect(parseSettingsSearch({ tab: 'catalog', catalogView: 'referrals' })).toEqual(landing);
    expect(parseSettingsSearch({ tab: 'services', catalogView: 'referrals' })).toEqual(landing);
    expect(parseSettingsSearch({ tab: 'referrals' })).toEqual(landing);
    expect(parseSettingsSearch({ catalogView: 'referrals' })).toEqual(landing);
    expect(parseSettingsSearch({ tab: 'general', card: 'referrals' })).toEqual(landing);
    expect(parseSettingsSearch({ tab: 'services', catalogView: 'referrals', fromSetup: true })).toEqual({ ...landing, fromSetup: true });
  });

  it('sends card=after-visit to the Notes & referrals tab, at the after-visit card', () => {
    const landing = { tab: 'notes', card: 'after-visit' };
    expect(parseSettingsSearch({ card: 'after-visit' })).toEqual(landing);
    expect(parseSettingsSearch({ tab: 'general', card: 'after-visit' })).toEqual(landing);
    expect(parseSettingsSearch({ tab: 'general', card: 'after-visit', fromSetup: true })).toEqual({ ...landing, fromSetup: true });
  });

  it('turns an old ?tab=team link into the Team page tab it became (the route redirects)', () => {
    expect(parseSettingsSearch({ tab: 'team', teamView: 'shifts' })).toEqual({ team: 'hours' });
    expect(parseSettingsSearch({ tab: 'team', teamView: 'members' })).toEqual({ team: 'people' });
    expect(parseSettingsSearch({ tab: 'team', teamView: 'nope' })).toEqual({ team: 'people' });
    expect(parseSettingsSearch({ tab: 'team' })).toEqual({ team: 'people' });
    expect(parseSettingsSearch({ tab: 'billing', teamView: 'shifts' })).toEqual({ tab: 'billing' });
  });

  it('search sends shift cards to the Team page Hours tab and invites to People', () => {
    expect(matchSettingsCards('shift')[0]).toMatchObject({ tab: 'team', teamTab: 'hours' });
    expect(matchSettingsCards('invite')[0]).toMatchObject({ tab: 'team', teamTab: 'people' });
  });

  it('drops unknown tabs and catalog views on other tabs', () => {
    expect(parseSettingsSearch({ tab: 'nope' })).toEqual({});
    expect(parseSettingsSearch({ tab: 'billing', catalogView: 'packages' })).toEqual({ tab: 'billing' });
    expect(parseSettingsSearch({})).toEqual({});
  });
});

describe('Hours & booking tab', () => {
  it('holds the clinic hours, daily agenda email, online booking page and department hours', () => {
    const owner = (id: string) => SETTINGS_CARDS.find((c) => c.id === id)?.tab;
    expect(owner('settings-card-booking-hours')).toBe('booking');
    expect(owner('settings-card-daily-agenda')).toBe('booking');
    expect(owner('settings-card-booking-online')).toBe('booking');
    expect(owner('settings-card-department-hours')).toBe('booking');
    // Payments moved to the Billing tab, which is never hidden, so every plan still reaches it
    expect(owner('settings-card-payments')).toBe('billing');
    expect(SETTINGS_TAB_META.booking.label).toBe('Hours & booking');
    expect(SETTINGS_TAB_META.billing.label).toBe('Payments & billing');
    expect(SETTINGS_TAB_META.notes.label).toBe('Notes & referrals');
  });

  it('finds the hours card by what people type', () => {
    expect(matchSettingsCards('holiday').map((c) => c.id)).toContain('settings-card-booking-hours');
    expect(matchSettingsCards('appointment duration').map((c) => c.tab)).toEqual(['booking']);
  });
});

describe('matchSettingsCards', () => {
  it('finds the exact card that owns a setting', () => {
    expect(matchSettingsCards('gst').map((c) => c.id)).toEqual(['settings-card-billing-invoicing']);
    expect(matchSettingsCards('upi').map((c) => c.id)).toEqual(['settings-card-payments']);
    expect(matchSettingsCards('upi').map((c) => c.tab)).toEqual(['billing']);
    expect(matchSettingsCards('vpa').map((c) => c.id)).toEqual(['settings-card-payments']);
    expect(matchSettingsCards('clinical notes').map((c) => c.id)).toEqual(['settings-card-after-visit']);
    expect(matchSettingsCards('feedback').map((c) => c.id)).toEqual(['settings-card-after-visit']);
    expect(matchSettingsCards('google review').map((c) => c.id)).toEqual(['settings-card-after-visit']);
    expect(matchSettingsCards('booking link').map((c) => c.id)).toEqual(['settings-card-booking-online']);
    expect(matchSettingsCards('whatsapp').map((c) => c.id)).toEqual(['settings-card-booking-online']);
    expect(matchSettingsCards('backup').map((c) => c.id)).toEqual(['settings-card-account-backup']);
  });

  it('finds every setting people search for, in the card that holds it now', () => {
    const first = (q: string) => matchSettingsCards(q)[0]?.id;
    expect(first('timezone')).toBe('settings-card-region');
    expect(first('time zone')).toBe('settings-card-region');
    expect(first('agenda')).toBe('settings-card-daily-agenda');
    expect(first('financial year')).toBe('settings-card-region');
    expect(first('shift')).toBe('settings-card-team-shifts');
    expect(matchSettingsCards('signature').map((c) => c.id)).toEqual(['settings-card-general-profile']);
    expect(matchSettingsCards('clinic code').map((c) => c.id)).toEqual(['settings-card-general-profile']);
    expect(matchSettingsCards('partner').map((c) => c.id)).toEqual(['settings-card-billing-partner']);
    expect(matchSettingsCards('lunch').map((c) => c.id)).toEqual(['settings-card-booking-hours']);
    expect(matchSettingsCards('opening hours').map((c) => c.id)).toEqual(['settings-card-booking-hours']);
    expect(matchSettingsCards('open days').map((c) => c.id)).toEqual(['settings-card-booking-hours']);
    expect(matchSettingsCards('staff can book outside').map((c) => c.id)).toEqual(['settings-card-booking-hours']);
  });

  it('finds a module by its row, and one with its own card by that card', () => {
    const ids = (q: string) => matchSettingsCards(q).map((c) => c.id);
    expect(ids('acl')).toEqual(['settings-module-sports']);
    expect(ids('home program')).toEqual(['settings-module-exercises']);
    expect(ids('expenses')).toEqual(['settings-module-hr']);
    expect(ids('admit')).toEqual(['settings-module-inpatient']);
    expect(ids('online booking')).toEqual(['settings-card-booking-online']);
    expect(ids('partner')).toEqual(['settings-card-billing-partner']);
    expect(ids('preset wards')).toEqual(['settings-card-inpatient']);
  });

  it('finds the leave and attendance rules on the Team page', () => {
    expect(matchSettingsCards('comp-off')).toEqual([expect.objectContaining({ id: 'team-card-attendance-rules', tab: 'team', teamTab: 'attendance', module: 'hr' })]);
    expect(matchSettingsCards('minimum therapists').map((c) => c.id)).toEqual(['team-card-attendance-rules']);
  });

  it('no longer offers words for settings that are gone', () => {
    expect(matchSettingsCards('weekly closed')).toEqual([]);
    expect(matchSettingsCards('buffer')).toEqual([]);
    expect(matchSettingsCards('slot')).toEqual([]);
  });

  it('lists cards in the order they appear on the page', () => {
    const tabsInOrder = SETTINGS_CARDS.map((c) => c.tab).filter((t, i, all) => all.indexOf(t) === i);
    expect(tabsInOrder).toEqual(['general', 'modules', 'notes', 'team', 'services', 'booking', 'billing', 'account']);
    const booking = SETTINGS_CARDS.filter((c) => c.tab === 'booking').map((c) => c.id);
    expect(booking).toEqual([
      'settings-card-booking-hours',
      'settings-card-daily-agenda',
      'settings-card-booking-online',
      'settings-card-department-hours',
    ]);
    const account = SETTINGS_CARDS.filter((c) => c.tab === 'account').map((c) => c.id);
    expect(account.indexOf('settings-card-account-backup')).toBeLessThan(
      account.indexOf('settings-card-account-historical')
    );
  });

  it('names the tab "Services & treatments" and keeps Referral sources on Notes & referrals', () => {
    expect(SETTINGS_TAB_META.services.label).toBe('Services & treatments');
    const card = SETTINGS_CARDS.find((c) => c.id === 'settings-card-general-referrals');
    expect(card).toMatchObject({ title: 'Referral sources', tab: 'notes' });
    expect(matchSettingsCards('referral').map((c) => c.id)).toContain('settings-card-general-referrals');
    expect(matchSettingsCards('referral sources').map((c) => c.id)).toEqual(['settings-card-general-referrals']);
    expect(matchSettingsCards('referred by').map((c) => c.tab)).toEqual(['notes']);
  });

  it('finds the services and treatments cards by the words people use', () => {
    expect(matchSettingsCards('prices').map((c) => c.id)).toContain('settings-card-services-packages');
    expect(matchSettingsCards('price list').map((c) => c.id)).toEqual(['settings-card-services-packages']);
    expect(matchSettingsCards('treatments').map((c) => c.id)).toContain('settings-card-services-treatments');
    expect(matchSettingsCards('quick picks').map((c) => c.id)).toEqual(['settings-card-services-treatments']);
  });

  it('returns nothing for an empty or unknown query', () => {
    expect(matchSettingsCards('')).toEqual([]);
    expect(matchSettingsCards('zzzz')).toEqual([]);
  });

  it('gives every card an id that exists on the page', () => {
    const ids = new Set<string>();
    for (const card of SETTINGS_CARDS) {
      expect(ids.has(card.id)).toBe(false);
      ids.add(card.id);
    }
  });
});

describe('Working hours visibility (T2)', () => {
  it('hides Team → Working hours for a solo clinic without custom shifts', () => {
    const custom = hasCustomShifts({
      therapists: [{ active: true, workingHours: null }],
      shiftAssignments: [],
      shiftTemplates: [],
    });
    expect(custom).toBe(false);
    expect(shouldShowWorkingHours(1, custom)).toBe(false);
  });

  it('keeps Team → Working hours visible for a solo clinic that already has custom shifts or own hours', () => {
    expect(
      shouldShowWorkingHours(
        1,
        hasCustomShifts({ therapists: [{ active: true, workingHours: { mon: [{ start: 9, end: 17 }] } }] })
      )
    ).toBe(true);
    expect(
      shouldShowWorkingHours(
        1,
        hasCustomShifts({ shiftAssignments: [{ status: 'approved' }] })
      )
    ).toBe(true);
    expect(
      shouldShowWorkingHours(
        1,
        hasCustomShifts({ shiftTemplates: [{ active: true }] })
      )
    ).toBe(true);
  });

  it('always shows Team → Working hours when there are 2+ active therapists', () => {
    expect(shouldShowWorkingHours(2, false)).toBe(true);
  });
});
