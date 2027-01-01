import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.0';
import QRCode from 'npm:qrcode@1.5.4';
import { applyCors, corsHeaders } from '../_shared/cors.ts';
import { emptyWarningEmail, type EmptyWarningRow } from '../_shared/emptyWarning.ts';
import { hookAllowed } from '../_shared/hookAuth.ts';
import { checkOutcomes } from '../_shared/mailOutcome.ts';
import { ownerMessageEmail, type OwnerMessageRow } from '../_shared/ownerMessage.ts';
import { checkMail, type CheckMailRow } from '../_shared/paymentCheck.ts';
import { receiptEmail, type ReceiptRow } from '../_shared/planReceipt.ts';
import { priceNoticeEmail, type PriceNoticeRow } from '../_shared/priceNotice.ts';
import { reminderEmail, type ReminderRow } from '../_shared/renewalReminder.ts';
import { APP_ORIGIN, sendDue, sendDuePlanRequests, sendSupportEmail, type MailerDeps } from '../_shared/sendSupportEmail.ts';
import { errorEmail, feedbackEmail, isOldPlanRequestMessage, type PlanRequestRow } from '../_shared/supportEmails.ts';

/**
 * Mail to TheraNet's support inbox, and the payment details to a customer who asks for a plan. Two callers:
 * - the database (`x-hook-secret`), when a plan request, a payment's receipt, a notice of a higher price, an "I have paid" or an
 *   email the owner wrote is saved, and every 10 minutes while one of these or a renewal reminder is still unsent;
 *   It then also asks Brevo what became of the owner's emails;
 * - a signed-in person's browser: Help & feedback, and app errors.
 */

// Longest text accepted per field, so nobody can send oversized emails through this function.
const MAX_MESSAGE = 8000;
const MAX_STACK = 16000;
const MAX_SHORT = 500;
const cut = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

function mailer(): MailerDeps {
  const apiKey = Deno.env.get('BREVO_API_KEY');
  const supportEmail = Deno.env.get('SUPPORT_EMAIL');
  if (!apiKey || !supportEmail) throw new Error('BREVO_API_KEY or SUPPORT_EMAIL is not set in environment variables');
  const id = Deno.env.get('PAYMENT_UPI_ID');
  const name = Deno.env.get('PAYMENT_UPI_NAME');
  return {
    apiKey,
    supportEmail,
    fetch,
    payee: id && name ? { id, name } : null,
    appOrigin: Deno.env.get('APP_ORIGIN') || undefined,
    qrPng: async (text) => (await QRCode.toDataURL(text, { width: 480, margin: 2 })).split(',')[1],
  };
}

serve(async (req) => applyCors(req, await handle(req)));

async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    return req.headers.has('x-hook-secret') ? await planRequests(req) : await fromBrowser(req);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('brevo-mailer:', message);
    return json({ error: message }, 500);
  }
}

async function planRequests(req: Request): Promise<Response> {
  if (!hookAllowed(req)) return json({ error: 'Forbidden' }, 403);
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) throw new Error('Server is not configured.');
  // Before anything is claimed: a missing setting must not use up a try.
  const deps = mailer();
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const summary = await sendDuePlanRequests(
    {
      claim: async () => {
        const { data, error } = await admin.rpc('claim_plan_request_emails');
        if (error) throw new Error(`claim_plan_request_emails: ${error.message}`);
        return (data ?? []) as PlanRequestRow[];
      },
      markSent: async (requestId) => {
        const { error } = await admin.rpc('mark_plan_request_emailed', { p_request: requestId });
        if (error) throw new Error(`mark_plan_request_emailed: ${error.message}`);
      },
      markPaymentSent: async (requestId) => {
        const { error } = await admin.rpc('mark_plan_payment_emailed', { p_request: requestId });
        if (error) throw new Error(`mark_plan_payment_emailed: ${error.message}`);
      },
    },
    deps
  );
  // Both functions in the database are named alike: claim_…s() gives the rows, mark_…_emailed(id) says one went out.
  const store = <T>(claim: string, mark: string, param: string) => ({
    claim: async () => {
      const { data, error } = await admin.rpc(claim);
      if (error) throw new Error(`${claim}: ${error.message}`);
      return (data ?? []) as T[];
    },
    markSent: async (id: string) => {
      const { error } = await admin.rpc(mark, { [param]: id });
      if (error) throw new Error(`${mark}: ${error.message}`);
    },
  });
  const receipts = await sendDue(
    { name: 'payment receipt', id: (r: ReceiptRow) => r.payment_id, mail: (r) => receiptEmail(r, deps.supportEmail) },
    store<ReceiptRow>('claim_payment_receipts', 'mark_payment_receipt_emailed', 'p_payment'),
    deps
  );
  const notices = await sendDue(
    { name: 'price notice', id: (r: PriceNoticeRow) => r.notice_id, mail: (r) => priceNoticeEmail(r, deps.supportEmail) },
    store<PriceNoticeRow>('claim_price_notices', 'mark_price_notice_emailed', 'p_notice'),
    deps
  );
  const reminders = await sendDue(
    { name: 'renewal reminder', id: (r: ReminderRow) => r.reminder_id, mail: (r) => reminderEmail(r, deps.supportEmail, deps.appOrigin ?? APP_ORIGIN) },
    store<ReminderRow>('claim_renewal_reminders', 'mark_renewal_reminder_emailed', 'p_reminder'),
    deps
  );
  const checks = await sendDue(
    { name: 'payment check', id: (r: CheckMailRow) => r.mail_id, mail: (r) => checkMail(r, deps.supportEmail, deps.appOrigin ?? APP_ORIGIN) },
    store<CheckMailRow>('claim_payment_check_mails', 'mark_payment_check_mail_emailed', 'p_mail'),
    deps
  );
  const warnings = await sendDue(
    { name: 'empty clinic warning', id: (r: EmptyWarningRow) => r.clinic_id, mail: (r) => emptyWarningEmail(r, deps.supportEmail, deps.appOrigin ?? APP_ORIGIN) },
    store<EmptyWarningRow>('claim_empty_warnings', 'mark_empty_warning_emailed', 'p_clinic'),
    deps
  );
  const messages = await sendDue(
    { name: 'owner message', id: (r: OwnerMessageRow) => r.message_id, mail: (r) => ownerMessageEmail(r, deps.supportEmail, deps.appOrigin ?? APP_ORIGIN) },
    {
      claim: store<OwnerMessageRow>('claim_owner_messages', 'mark_owner_message_emailed', 'p_message').claim,
      markSent: async (id, brevoId) => {
        const { error } = await admin.rpc('mark_owner_message_emailed', { p_message: id, p_brevo_id: brevoId });
        if (error) throw new Error(`mark_owner_message_emailed: ${error.message}`);
      },
    },
    deps
  );
  // Only for the owner to see, so it never makes the sending above fail.
  const outcomes = await checkOutcomes(
    {
      claim: async () => {
        const { data, error } = await admin.rpc('claim_message_checks');
        if (error) throw new Error(`claim_message_checks: ${error.message}`);
        return (data ?? []) as { message_id: string; brevo_id: string }[];
      },
      save: async (id, outcome, reason) => {
        const { error } = await admin.rpc('save_message_outcome', { p_message: id, p_outcome: outcome, p_reason: reason });
        if (error) throw new Error(`save_message_outcome: ${error.message}`);
      },
    },
    deps
  ).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    return 0;
  });
  return json({ ...summary, receipts, notices, reminders, checks, warnings, messages, outcomes });
}

async function fromBrowser(req: Request): Promise<Response> {
  // Only signed-in users may send: the function mails the support inbox and spends Brevo quota.
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return json({ error: 'Sign in to send this.' }, 401);
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anonKey) throw new Error('Server is not configured.');
  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: { user: caller }, error: authError } = await userClient.auth.getUser(authHeader.slice(7));
  if (authError || !caller) return json({ error: 'Sign in to send this.' }, 401);

  const raw = (await req.json()) as Record<string, unknown>;
  const message = cut(raw.message, MAX_MESSAGE) ?? '';

  if (raw.type === 'error') {
    await sendSupportEmail(
      errorEmail({
        context: cut(raw.context, MAX_SHORT),
        message,
        stack: cut(raw.stack, MAX_STACK),
        url: cut(raw.url, MAX_SHORT),
        userAgent: cut(raw.userAgent, MAX_SHORT),
        time: cut(raw.time, MAX_SHORT),
      }),
      mailer()
    );
    return json({ success: true });
  }

  if (raw.type !== 'feedback') return json({ error: 'Invalid payload type' }, 400);
  if (isOldPlanRequestMessage(message)) return json({ success: true });

  // Who sent it comes from the verified login, never from what the browser says. The clinic is read as that person, so a
  // clinic they do not belong to stays unnamed.
  const clinicId = cut(raw.clinicId, 36);
  const { data: clinic } = clinicId ? await userClient.from('clinics').select('name, phone').eq('id', clinicId).maybeSingle() : { data: null };
  await sendSupportEmail(
    feedbackEmail({
      category: raw.category === 'bug' || raw.category === 'feature' || raw.category === 'support' ? raw.category : undefined,
      message,
      userId: caller.id,
      userName: cut(caller.user_metadata?.display_name, MAX_SHORT) ?? null,
      userEmail: caller.email && caller.email_confirmed_at ? caller.email : null,
      clinicId,
      clinicName: clinic?.name,
      clinicPhone: clinic?.phone,
    }),
    mailer()
  );
  return json({ success: true });
}
