import { readFileSync } from 'node:fs';
// @vitest-environment jsdom
import { buildSetupReminderPayload } from '../../supabase/functions/send-push/templates';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { repos } from '@/repositories/local';
import type { PushKind } from '../../supabase/functions/send-push/templates';
import {
  PUSH_CATEGORIES,
  PUSH_CATEGORY_BY_KIND,
  PUSH_CATEGORY_COPY,
  PUSH_CATEGORY_DEFAULT,
  pushCategoriesFor,
  pushPreferenceId,
  withoutOptedOut,
  type PushCategory,
} from './pushPreferences';

// Compile-time guard: every kind send-push can send must have a switch. Adding a PushKind
// without mapping it here fails typecheck.
const _everyKindHasASwitch: Record<PushKind, PushCategory> = PUSH_CATEGORY_BY_KIND;
void _everyKindHasASwitch;

describe('push alert switches', () => {
  it('maps every push kind to a known switch with its own copy', () => {
    for (const category of Object.values(PUSH_CATEGORY_BY_KIND)) {
      expect(PUSH_CATEGORIES).toContain(category);
    }
    for (const category of PUSH_CATEGORIES) {
      expect(PUSH_CATEGORY_COPY[category].label.length).toBeGreaterThan(0);
      expect(PUSH_CATEGORY_COPY[category].description.length).toBeGreaterThan(0);
    }
  });

  it('offers each role only the alerts it can receive', () => {
    expect(pushCategoriesFor('front_desk', false)).toEqual(['booking_request', 'attendance', 'hide_patient_names']);
    expect(pushCategoriesFor('manager', false)).toEqual(['leave', 'attendance', 'hide_patient_names']);
    expect(pushCategoriesFor('admin', false)).toEqual(['booking_request', 'low_rating_feedback', 'hep_high_pain', 'payslip', 'leave', 'attendance', 'hide_patient_names']);
    expect(pushCategoriesFor('therapist', true)).toEqual(['appointment_changes', 'hep_high_pain', 'payslip', 'leave', 'attendance', 'hide_patient_names']);
    // A therapist login with no linked profile can't be the prescriber, so it gets no patient alerts; it can still be clocked in.
    expect(pushCategoriesFor('therapist', false)).toEqual([]);
    // Front desk never gets HEP alerts, even if linked to a therapist profile.
    expect(pushCategoriesFor('front_desk', true)).not.toContain('hep_high_pain');
    // Anyone linked to a therapist profile also gets appointment alerts.
    expect(pushCategoriesFor('admin', true)).toEqual(['booking_request', 'appointment_changes', 'low_rating_feedback', 'hep_high_pain', 'payslip', 'leave', 'attendance', 'hide_patient_names']);
    expect(PUSH_CATEGORY_DEFAULT.hep_high_pain).toBe(true);
    // The clock-out reminder goes to whoever is clocked in, so every role has the switch.
    for (const role of ['admin', 'manager', 'front_desk']) expect(pushCategoriesFor(role, false)).toContain('attendance');
    expect(pushCategoriesFor('therapist', true)).toContain('attendance');
    // Hiding names is the one switch that is off until chosen.
    expect(PUSH_CATEGORY_DEFAULT.hide_patient_names).toBe(false);
    expect(PUSH_CATEGORY_DEFAULT.booking_request).toBe(true);
  });

  it('removes only the people who switched the alert off', () => {
    expect(withoutOptedOut(['a', 'b', 'c'], ['b'])).toEqual(['a', 'c']);
    expect(withoutOptedOut(['a', 'b'], [])).toEqual(['a', 'b']);
    expect(withoutOptedOut(['a'], ['a'])).toEqual([]);
    expect(withoutOptedOut(['a'], ['zzz'])).toEqual(['a']);
  });

  it('uses the same deterministic id on every device', () => {
    expect(pushPreferenceId('u1', 'c1', 'booking_request')).toBe('u1:c1:booking_request');
    expect(pushPreferenceId('u1', 'c1', 'booking_request')).not.toBe(pushPreferenceId('u1', 'c2', 'booking_request'));
  });
});

describe('repos.userPushPreferences', () => {
  beforeEach(async () => {
    await db.user_push_preferences.clear();
    await db.outbox.clear();
  });

  it('stores one row per alert, queues it for sync, and flips it back by writing enabled again', async () => {
    await repos.userPushPreferences.setEnabled('u1', 'c1', 'booking_request', false);
    expect((await repos.userPushPreferences.listForUser('u1', 'c1')).map((p) => [p.category, p.enabled])).toEqual([['booking_request', false]]);
    expect(await db.outbox.count()).toBe(1);

    await repos.userPushPreferences.setEnabled('u1', 'c1', 'booking_request', false); // unchanged: no extra write
    expect(await db.outbox.count()).toBe(1);

    await repos.userPushPreferences.setEnabled('u1', 'c1', 'booking_request', true);
    const rows = await repos.userPushPreferences.listForUser('u1', 'c1');
    expect(rows).toHaveLength(1);
    expect(rows[0].enabled).toBe(true);
  });

  it('keeps users and clinics separate', async () => {
    await repos.userPushPreferences.setEnabled('u1', 'c1', 'booking_request', false);
    await repos.userPushPreferences.setEnabled('u2', 'c1', 'booking_request', false);
    await repos.userPushPreferences.setEnabled('u1', 'c2', 'booking_request', false);
    expect(await repos.userPushPreferences.listForUser('u1', 'c1')).toHaveLength(1);
    expect(await db.user_push_preferences.count()).toBe(3);
  });
});

it('the setup alert says what the owner reads in the admin panel', () => {
  const { title, body } = buildSetupReminderPayload();
  expect(readFileSync('supabase/migrations/20270224100000_setup_reminders.sql', 'utf8')).toContain(`('alert', '${title}', '${body}')`);
});
