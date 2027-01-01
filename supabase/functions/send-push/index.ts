import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.0';
import { encryptPayload, vapidAuthHeader } from '../_shared/webPush.ts';
import { buildAppointmentPayload, buildBookingRequestPayload, buildClockOutReminderPayload, buildDeskPinLockedPayload, buildHepPainPayload, buildOvernightRequestsPayload, buildPayload, buildLeavePayload, buildPayslipPayload, buildSetupReminderPayload, type AttendancePushKind, type DeskPushKind, type PushKind, type PushPayload, type SetupPushKind } from './templates.ts';
import { PUSH_CATEGORY_BY_KIND, withoutOptedOut, type PushCategory } from './preferences.ts';
import { subscriptionsToRemove } from './delivery.ts';
import { hookAllowed } from '../_shared/hookAuth.ts';
import { DEFAULT_CLINIC_TIMEZONE, inQuietHours, localDate, zonedMidnight } from '../_shared/zoned.ts';

/** Quiet hours in the clinic's own time: nothing is pushed from 11 pm to 6 am, except changes to today's appointments. */
const QUIET_FROM_HOUR = 23;
const QUIET_TO_HOUR = 6;
/** New bookings for one therapist inside this window collapse into one "N new appointments" notification. */
const BURST_WINDOW_MS = 5 * 60 * 1000;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

interface SendRequest {
  kind: PushKind | DeskPushKind | AttendancePushKind | SetupPushKind;
  clinic_id: string;
  row_id: string;
  previous_therapist_id?: string | null;
}

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } }
);

interface Resolved {
  userIds: string[];
  /** Builds the notification for one recipient, with or without the patient's name. */
  build: ((hideName: boolean) => PushPayload) | null;
  /** True for a change to an appointment that is today (clinic time): it still goes out in quiet hours. */
  sameDay: boolean;
}

const NOTHING: Resolved = { userIds: [], build: null, sameDay: false };

async function clinicTimezone(clinicId: string): Promise<string> {
  const { data } = await admin.from('clinics').select('timezone').eq('id', clinicId).maybeSingle();
  return data?.timezone || DEFAULT_CLINIC_TIMEZONE;
}

/** Resolves recipients from the source row. The caller supplies only ids; the payload is built from the row. */
async function resolveRecipients(req: SendRequest, tz: string, now: Date): Promise<Resolved> {
  if (req.kind.startsWith('appointment_')) {
    const { data: appt } = await admin
      .from('appointments').select('scheduled_at, therapist_id, patient_name')
      .eq('id', req.row_id).eq('clinic_id', req.clinic_id).maybeSingle();
    if (!appt) return NOTHING;
    // A reassignment tells the PREVIOUS therapist; every other change tells the current one.
    const therapistId = req.kind === 'appointment_reassigned' ? req.previous_therapist_id : appt.therapist_id;
    if (!therapistId) return NOTHING;
    const { data: therapist } = await admin
      .from('therapists').select('user_id').eq('id', therapistId).eq('clinic_id', req.clinic_id).maybeSingle();
    if (!therapist?.user_id) return NOTHING;

    let recentNewCount = 1;
    if (req.kind === 'appointment_confirmed') {
      const since = new Date(now.getTime() - BURST_WINDOW_MS).toISOString();
      const { count } = await admin
        .from('appointments').select('id', { count: 'exact', head: true })
        .eq('clinic_id', req.clinic_id).eq('therapist_id', therapistId).eq('status', 'confirmed').gte('created_at', since);
      recentNewCount = Math.max(count ?? 1, 1);
    }
    const apptDate = localDate(new Date(appt.scheduled_at), tz);
    const today = localDate(now, tz);
    return {
      userIds: [therapist.user_id],
      sameDay: apptDate === today,
      build: (hideName) =>
        buildAppointmentPayload({
          kind: req.kind as Parameters<typeof buildAppointmentPayload>[0]['kind'],
          appointmentId: req.row_id,
          therapistId,
          patientName: hideName ? null : appt.patient_name,
          startsAt: appt.scheduled_at,
          localDate: apptDate,
          today,
          timeZone: tz,
          recentNewCount,
        }),
    };
  }

  if (req.kind === 'overnight_requests') {
    // Requests still pending that arrived since quiet hours began last evening (they were never pushed).
    const since = new Date(zonedMidnight(localDate(now, tz), tz).getTime() - (24 - QUIET_FROM_HOUR) * 3600_000);
    const { count } = await admin
      .from('appointment_requests').select('id', { count: 'exact', head: true })
      .eq('clinic_id', req.clinic_id).eq('status', 'pending').eq('kind', 'appointment').gte('created_at', since.toISOString());
    // Still pending after more than a day (older than 24 h, so never also counted as overnight). Only appointment
    // requests: a general enquiry has no booking to wait for.
    const dayAgo = new Date(now.getTime() - 24 * 3600_000);
    const { count: overADay } = await admin
      .from('appointment_requests').select('id', { count: 'exact', head: true })
      .eq('clinic_id', req.clinic_id).eq('status', 'pending').eq('kind', 'appointment').lt('created_at', dayAgo.toISOString());
    if (!count && !overADay) return NOTHING;
    const { data: members } = await admin
      .from('clinic_members').select('user_id')
      .eq('clinic_id', req.clinic_id).in('role', ['admin', 'front_desk']);
    return { userIds: (members ?? []).map((m) => m.user_id), sameDay: false, build: () => buildOvernightRequestsPayload(count ?? 0, overADay ?? 0) };
  }

  if (req.kind === 'booking_request') {
    const { data: reqRow } = await admin
      .from('appointment_requests').select('name, preferred_date, preferred_time_text')
      .eq('id', req.row_id).eq('clinic_id', req.clinic_id).maybeSingle();
    if (!reqRow) return NOTHING;
    const { data: members } = await admin
      .from('clinic_members').select('user_id')
      .eq('clinic_id', req.clinic_id).in('role', ['admin', 'front_desk']);
    return {
      userIds: (members ?? []).map((m) => m.user_id),
      sameDay: false,
      build: (hideName) =>
        buildBookingRequestPayload({ patientName: reqRow.name, date: reqRow.preferred_date, timeLabel: reqRow.preferred_time_text }, tz, hideName),
    };
  }

  if (req.kind === 'hep_high_pain') {
    // HEP session check (program_session_feedback). Recipient: the prescribing therapist's login, else the admins.
    const { data: fb } = await admin
      .from('program_session_feedback').select('program_id, pain_score, pain_item_ids, log_date')
      .eq('id', req.row_id).maybeSingle();
    if (!fb || fb.pain_score == null || fb.pain_score < 7) return NOTHING;
    const { data: prog } = await admin
      .from('programs').select('id, clinic_id, patient_id, therapist_id')
      .eq('id', fb.program_id).eq('clinic_id', req.clinic_id).maybeSingle();
    if (!prog) return NOTHING;
    let userIds: string[] = [];
    if (prog.therapist_id) {
      const { data: t } = await admin
        .from('therapists').select('user_id').eq('id', prog.therapist_id).eq('clinic_id', req.clinic_id).maybeSingle();
      if (t?.user_id) userIds = [t.user_id];
    }
    if (!userIds.length) {
      const { data: admins } = await admin
        .from('clinic_members').select('user_id').eq('clinic_id', req.clinic_id).eq('role', 'admin');
      userIds = (admins ?? []).map((m) => m.user_id);
    }
    const { data: patient } = await admin.from('patients').select('name').eq('id', prog.patient_id).maybeSingle();
    let exerciseTitle: string | null = null;
    const firstItem = (fb.pain_item_ids as string[] | null)?.[0];
    if (firstItem) {
      const { data: item } = await admin
        .from('program_items').select('title, body_region').eq('id', firstItem).eq('program_id', prog.id).maybeSingle();
      // Pelvic floor exercise names never go on a lock screen.
      if (item && !String(item.body_region ?? '').startsWith('Pelvic floor')) exerciseTitle = item.title;
    }
    const firstName = String(patient?.name ?? '').trim().split(/\s+/)[0] || null;
    return {
      userIds,
      sameDay: false,
      build: (hideName) =>
        buildHepPainPayload(
          { patientFirstName: firstName, painScore: fb.pain_score, exerciseTitle, programId: prog.id, patientId: prog.patient_id, logDate: fb.log_date },
          hideName,
        ),
    };
  }

  if (req.kind === 'payslip_request' || req.kind === 'payslip_decision') {
    const { data: r } = await admin
      .from('payslip_requests').select('id, therapist_id, year, month, status')
      .eq('id', req.row_id).eq('clinic_id', req.clinic_id).maybeSingle();
    if (!r) return NOTHING;
    const { data: t } = await admin
      .from('therapists').select('name, user_id').eq('id', r.therapist_id).eq('clinic_id', req.clinic_id).maybeSingle();
    if (!t) return NOTHING;
    const details = { therapistName: t.name as string, year: r.year as number, month: r.month as number, requestId: r.id as string };
    if (req.kind === 'payslip_request') {
      if (r.status !== 'pending') return NOTHING;
      const { data: admins } = await admin
        .from('clinic_members').select('user_id').eq('clinic_id', req.clinic_id).eq('role', 'admin');
      return { userIds: (admins ?? []).map((m) => m.user_id), sameDay: false, build: () => buildPayslipPayload({ kind: 'payslip_request', ...details }) };
    }
    if (r.status === 'pending' || !t.user_id) return NOTHING;
    return { userIds: [t.user_id], sameDay: false, build: () => buildPayslipPayload({ kind: 'payslip_decision', issued: r.status === 'issued', ...details }) };
  }

  if (req.kind === 'leave_request' || req.kind === 'leave_decision') {
    const { data: r } = await admin
      .from('leave_requests')
      .select('id, therapist_id, staff_id, start_date, end_date, status, requested_by, decided_by')
      .eq('id', req.row_id).eq('clinic_id', req.clinic_id).maybeSingle();
    if (!r) return NOTHING;
    let personName: string | null = null;
    let personUserId: string | null = null;
    if (r.therapist_id) {
      const { data: t } = await admin.from('therapists').select('name, user_id').eq('id', r.therapist_id).eq('clinic_id', req.clinic_id).maybeSingle();
      personName = (t?.name as string | undefined) ?? null;
      personUserId = (t?.user_id as string | null | undefined) ?? null;
    } else if (r.staff_id) {
      const { data: st } = await admin.from('clinic_staff').select('name, user_id').eq('id', r.staff_id).eq('clinic_id', req.clinic_id).maybeSingle();
      personName = (st?.name as string | undefined) ?? null;
      personUserId = (st?.user_id as string | null | undefined) ?? null;
    }
    if (!personName) return NOTHING;
    const details = { personName, startDate: r.start_date as string, endDate: r.end_date as string, requestId: r.id as string };
    if (req.kind === 'leave_request') {
      // 'withdrawn' reaches here only for leave that had been approved (`end_leave` says so): it was already planned around.
      if (r.status !== 'pending' && r.status !== 'withdrawn') return NOTHING;
      // Admins and managers decide; the person who asked never gets their own request pushed back to them.
      const { data: deciders } = await admin
        .from('clinic_members').select('user_id').eq('clinic_id', req.clinic_id).in('role', ['admin', 'manager']);
      const userIds = (deciders ?? []).map((m) => m.user_id as string).filter((id) => id !== r.requested_by);
      return { userIds, sameDay: false, build: () => buildLeavePayload({ kind: 'leave_request', withdrawn: r.status === 'withdrawn', ...details }) };
    }
    const outcome = r.status === 'approved' || r.status === 'rejected' || r.status === 'cancelled' ? (r.status as 'approved' | 'rejected' | 'cancelled') : null;
    // No login, still pending, or the person made the change themselves: nothing to send.
    if (!outcome || !personUserId || personUserId === r.decided_by) return NOTHING;
    return { userIds: [personUserId], sameDay: false, build: () => buildLeavePayload({ kind: 'leave_decision', outcome, ...details }) };
  }

  if (req.kind === 'clock_out_reminder') {
    // row_id is the attendance session; only an open session reaches its own person's login.
    const { data: a } = await admin
      .from('attendance_sessions').select('id, therapist_id, staff_id, user_id, ended_at')
      .eq('id', req.row_id).eq('clinic_id', req.clinic_id).maybeSingle();
    if (!a || a.ended_at) return NOTHING;
    let name: string | null = null;
    let userId = (a.user_id as string | null) ?? null;
    if (a.therapist_id) {
      const { data: t } = await admin.from('therapists').select('name, user_id').eq('id', a.therapist_id).eq('clinic_id', req.clinic_id).maybeSingle();
      name = (t?.name as string | undefined) ?? null;
      userId = userId ?? ((t?.user_id as string | null | undefined) ?? null);
    } else if (a.staff_id) {
      const { data: st } = await admin.from('clinic_staff').select('name, user_id').eq('id', a.staff_id).eq('clinic_id', req.clinic_id).maybeSingle();
      name = (st?.name as string | undefined) ?? null;
      userId = userId ?? ((st?.user_id as string | null | undefined) ?? null);
    }
    if (!name || !userId) return NOTHING;
    const firstName = name.replace(/^dr\.?\s+/i, '').split(/\s+/)[0] || name;
    // Not sameDay: skipped during quiet hours like other pushes (the cron still closes the session).
    return { userIds: [userId], sameDay: false, build: () => buildClockOutReminderPayload({ firstName, sessionId: a.id as string }) };
  }

  if (req.kind === 'setup_reminder') {
    // The database decides when; a visit logged since then means there is nothing to remind of.
    const { data: visit } = await admin.from('visits').select('id').eq('clinic_id', req.clinic_id).eq('deleted', false).limit(1);
    if (!visit || visit.length > 0) return NOTHING;
    const { data: admins } = await admin.from('clinic_members').select('user_id').eq('clinic_id', req.clinic_id).eq('role', 'admin');
    return { userIds: (admins ?? []).map((m) => m.user_id as string), sameDay: false, build: () => buildSetupReminderPayload() };
  }
  if (req.kind === 'desk_pin_locked') {
    // row_id is the desk_pins row; the person is a therapist or a support-staff member.
    const { data: pin } = await admin
      .from('desk_pins').select('id, therapist_id, staff_id')
      .eq('id', req.row_id).eq('clinic_id', req.clinic_id).maybeSingle();
    if (!pin) return NOTHING;
    let personName: string | null = null;
    if (pin.therapist_id) {
      const { data: t } = await admin.from('therapists').select('name').eq('id', pin.therapist_id).eq('clinic_id', req.clinic_id).maybeSingle();
      personName = (t?.name as string | undefined) ?? null;
    } else if (pin.staff_id) {
      const { data: st } = await admin.from('clinic_staff').select('name').eq('id', pin.staff_id).eq('clinic_id', req.clinic_id).maybeSingle();
      personName = (st?.name as string | undefined) ?? null;
    }
    if (!personName) return NOTHING;
    const { data: admins } = await admin
      .from('clinic_members').select('user_id').eq('clinic_id', req.clinic_id).eq('role', 'admin');
    return {
      userIds: (admins ?? []).map((m) => m.user_id as string),
      sameDay: true,
      build: () => buildDeskPinLockedPayload({ personName: personName as string, pinId: pin.id as string }),
    };
  }

  const feedbackKind = req.kind;
  const { data: fb } = await admin
    .from('feedback_responses').select('rating')
    .eq('id', req.row_id).eq('clinic_id', req.clinic_id).maybeSingle();
  if (!fb || fb.rating > 2) return NOTHING;
  const { data: admins } = await admin
    .from('clinic_members').select('user_id').eq('clinic_id', req.clinic_id).eq('role', 'admin');
  return { userIds: (admins ?? []).map((m) => m.user_id), sameDay: false, build: () => buildPayload(feedbackKind, null, tz) };
}

/**
 * Drops recipients who switched this alert off in Settings (user_push_preferences). Everyone
 * is on by default, so only explicit "off" rows matter. Fails OPEN: if the lookup errors, the
 * alert is sent rather than silently lost.
 */
async function withoutSwitchedOff(userIds: string[], req: SendRequest): Promise<string[]> {
  const category = (PUSH_CATEGORY_BY_KIND as Record<string, PushCategory | undefined>)[req.kind];
  if (!category) return userIds;
  const { data, error } = await admin
    .from('user_push_preferences').select('user_id')
    .eq('clinic_id', req.clinic_id).eq('category', category).eq('enabled', false).in('user_id', userIds);
  if (error) {
    console.error('push preference lookup failed, sending anyway:', error.message);
    return userIds;
  }
  return withoutOptedOut(userIds, (data ?? []).map((r) => r.user_id as string));
}

/** People who chose to keep patient names off their notifications (an explicit "on" row; everyone else shows names). */
async function usersHidingNames(userIds: string[], clinicId: string): Promise<Set<string>> {
  const { data, error } = await admin
    .from('user_push_preferences').select('user_id')
    .eq('clinic_id', clinicId).eq('category', 'hide_patient_names').eq('enabled', true).in('user_id', userIds);
  if (error) {
    // Fail CLOSED here: when unsure, hide the name rather than show it on someone's lock screen.
    console.error('hide-names lookup failed, hiding names:', error.message);
    return new Set(userIds);
  }
  return new Set((data ?? []).map((r) => r.user_id as string));
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (!hookAllowed(request)) return json({ error: 'forbidden' }, 403);

  const body = (await request.json()) as SendRequest;
  const now = new Date();
  const tz = await clinicTimezone(body.clinic_id);
  const { userIds: resolved, build, sameDay } = await resolveRecipients(body, tz, now);
  if (resolved.length === 0 || !build) return json({ sent: 0, removed: 0 }, 200);
  // Quiet hours: late-night pushes wait for the morning, except changes to today's appointments.
  if (inQuietHours(now, tz, QUIET_FROM_HOUR, QUIET_TO_HOUR) && !sameDay) return json({ sent: 0, removed: 0, quiet: true }, 200);
  const userIds = await withoutSwitchedOff(resolved, body);
  if (userIds.length === 0) return json({ sent: 0, removed: 0 }, 200);

  const [{ data: subs }, hidingNames] = await Promise.all([
    admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', userIds),
    usersHidingNames(userIds, body.clinic_id),
  ]);
  if (!subs?.length) return json({ sent: 0, removed: 0 }, 200);

  // Two payloads at most: with the patient's name, and without it for people who asked to hide names.
  const withName = JSON.stringify(build(false));
  const withoutName = JSON.stringify(build(true));
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')!;
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')!;
  const subject = Deno.env.get('VAPID_SUBJECT')!;

  const results = await Promise.allSettled(
    subs.map(async (s) => {
      const [bodyBytes, authHeader] = await Promise.all([
        encryptPayload(hidingNames.has(s.user_id) ? withoutName : withName, s.p256dh, s.auth),
        vapidAuthHeader(s.endpoint, subject, publicKey, privateKey),
      ]);
      const res = await fetch(s.endpoint, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: '86400',
          Urgency: 'high',
        },
        body: new Uint8Array(bodyBytes),
      });
      const detail = res.status === 201 ? '' : (await res.text()).slice(0, 200);
      return { id: s.id, status: res.status, detail };
    })
  );

  const failures: { status: number; detail: string }[] = [];
  let sent = 0;
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    if (r.value.status === 201) sent++;
    else failures.push({ status: r.value.status, detail: r.value.detail });
  }
  const gone = subscriptionsToRemove(results.flatMap((r) => (r.status === 'fulfilled' ? [{ id: r.value.id, status: r.value.status }] : [])));
  if (gone.length) await admin.from('push_subscriptions').delete().in('id', gone);

  if (results.some((r) => r.status === 'rejected')) {
    failures.push({ status: 0, detail: String((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).slice(0, 200) });
  }

  return json({ sent, removed: gone.length, failures }, 200);
});
