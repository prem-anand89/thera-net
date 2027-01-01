import type { TierNumbers } from '@/domain/planNumbers';
import type { PlanTier, UUID } from '@/domain/types';
import { getSupabase } from '@/lib/supabase';

/** normal, free by choice (partners, testers), or a test clinic. */
export type BillingMark = 'normal' | 'free' | 'test';

export type BroadcastKind = 'notice' | 'news';
export interface Audience {
  people: { email: string; name: string | null; clinic: string }[];
  stopped: number;
}
export type AutoEmailKind = 'welcome' | 'alert' | 'start' | 'call' | 'quiet' | 'upgrade';
export interface AutoEmail {
  kind: AutoEmailKind;
  on: boolean;
  subject: string;
  body: string;
  /** In the last 30 days. */
  sent: number;
}
export interface Broadcast {
  id: UUID;
  kind: BroadcastKind;
  subject: string;
  at: string;
  total: number;
  sent: number;
  failing: number;
  notDelivered: number;
}

/** One clinic as `admin_clinics()` gives it: counts, never a patient's details. */
export interface AdminClinic {
  id: UUID;
  name: string;
  phone: string | null;
  countryCode: string | null;
  joinedAt: string | null;
  tier: PlanTier;
  status: string;
  mark: BillingMark;
  visitsThisMonth: number;
  visitsLastMonth: number;
  visitCap: number | null;
  therapists: number;
  maxTherapists: number | null;
  frontDesk: number;
  maxFrontDesk: number | null;
  otherLogins: number;
  maxOtherLogins: number | null;
  /** Logins of admins and managers who do not treat patients. */
  officeLogins: number;
  maxOfficeLogins: number | null;
  therapistsWithoutLogin: number;
  services: number;
  patients: number;
  visits: number;
  /** When the newest visit that is still there was added; an edit does not count. */
  lastVisitSavedAt: string | null;
  lastActiveAt: string | null;
  paidUntil: string | null;
  daysLeft: number | null;
  waitingInvites: number;
  contactName: string | null;
  contactEmail: string | null;
  requests: { id: UUID; tier: PlanTier; billing: 'yearly' | 'monthly' | null; createdAt: string }[];
  planned: { tier: PlanTier; on: string } | null;
  /** From `admin_quiet()`, added by the page; absent for a clinic there is nothing to say about. */
  quiet?: ClinicQuiet;
  /** From `admin_clinic_activity()`, added by the page. */
  activity?: ClinicActivity;
}

/** A clinic nobody uses. The server decides each `can…`; nothing happens by itself. */
export interface ClinicQuiet {
  id: UUID;
  /** Never used for three months: the owner may email a warning. */
  canWarn: boolean;
  warnedAt: string | null;
  warningWaiting: boolean;
  /** The day the warning named (YYYY-MM-DD); null once it has records. */
  deleteFrom: string | null;
  canArchive: boolean;
  /** Hidden from the lists and counts until it is used again. */
  archived: boolean;
}

/** Who uses it now and when it was last contacted, as `admin_clinic_activity()` gives it: light enough to ask every minute. */
export interface ClinicActivity {
  id: UUID;
  /** The newest thing one of its people saved, or the app being opened (stamped once a day). */
  lastUsedAt: string | null;
  visitsToday: number;
  /** The last seven days, today included, and the seven before. */
  visitsWeek: number;
  visitsWeekBefore: number;
  /** Times its admin opened the list of plans in the last 14 days, at most one an hour. */
  planLooks: number;
  planLookedAt: string | null;
  /** When WhatsApp was opened from here; whether it was sent is not known. */
  whatsappAt: string | null;
  email: { at: string; state: string } | null;
  /** The day to come back to it (YYYY-MM-DD). */
  followUpOn: string | null;
  followUpNote: string | null;
  /** When that day was chosen. */
  followUpSetAt: string | null;
  /** Set by itself after a message, not picked by the owner. */
  followUpAuto: boolean;
}

export interface AdminClinicDetail {
  /** Any record at all, not only patients and visits: then only its own admin can delete it. */
  hasRecords: boolean;
  /** What was added in the last 30 days and is still there. */
  used: Partial<Record<string, number>>;
  admins: { userId: UUID; name: string | null; email: string; contact: boolean }[];
  history: { at: string; action: string; from?: PlanTier | null; to?: PlanTier | null; details?: Record<string, unknown>; note?: string | null }[];
}

/** One plan's numbers from a day on. The newest that has started is in force; the ones before it are the history. */
export interface PlanVersion extends TierNumbers {
  tier: PlanTier;
  startsOn: string;
}
export interface PlanTerms {
  /** Last day to join at the yearly launch price; null = no end. */
  launchUntil: string | null;
  extraClinicPercent: number;
}
export interface AdminPrices {
  /** Today in India: a price starts at midnight there. */
  today: string;
  versions: PlanVersion[];
  terms: (PlanTerms & { startsOn: string })[];
  /** The owner's note, by start day. */
  notes: Partial<Record<string, string>>;
  /** Clinics on each plan now. */
  clinics: Partial<Record<PlanTier, number>>;
  /** Clinics with a payment still running. */
  paying: number;
  /** The last time the website was asked to rebuild; null = never. `ok` null = no answer yet. */
  website: { askedAt: string; answeredAt: string | null; ok: boolean | null; message: string | null } | null;
}

export type PayPeriod = 'year' | 'month';
export type PaidTier = Exclude<PlanTier, 'lite'>;
export type PayMethod = 'upi' | 'bank_transfer' | 'card' | 'cash' | 'waived' | 'credit';
/** What the next payment costs, worked out by the server (`platform_admin.quote`). */
export interface PaymentQuote {
  /** Null when nobody knows it: `hold` says why, and the owner types it. */
  pricePaise: number | null;
  hold: 'currency' | 'creator' | 'yearly_ended' | 'no_price' | null;
  why: 'list' | 'request' | 'launch' | 'agreed' | 'notice' | 'cheaper' | 'late' | null;
  launch: boolean;
  creditPaise: number;
  startsOn: string;
  validUntil: string;
  /** Runs on from the present paid time. */
  renewal: boolean;
}
export interface ClinicPayment {
  id: UUID;
  paidOn: string;
  tier: PlanTier;
  period: PayPeriod | null;
  amountPaise: number;
  creditPaise: number;
  method: PayMethod;
  reference: string | null;
  startsOn: string | null;
  validUntil: string;
  note: string | null;
  /** What its unused part became when it ended early; null when it ran, or runs, to its end. */
  creditedPaise: number | null;
  /** Why it was undone; null when it was not. */
  undone: string | null;
  /** The receipt by email; null when none was asked for. */
  receipt: 'sent' | 'waiting' | null;
  /** The clinic says it has paid; nobody has looked in the bank yet. */
  checking: boolean;
  canUndo: boolean;
}
export interface NoticeDue {
  tier: PaidTier;
  period: PayPeriod;
  oldPaise: number;
  newPaise: number;
  /** The first day a renewal can have the new price, when the notice goes out today. */
  from: string;
}
export interface ClinicMoney {
  today: string;
  creditPaise: number;
  /** What this clinic pays each time; null until its first payment. */
  agreed: { tier: PaidTier; period: PayPeriod; pricePaise: number; launch: boolean; since: string } | null;
  renewal: PaymentQuote | null;
  /** Its renewal page is `/pay/<this>`, the same one for good. */
  payLink: UUID | null;
  noticeDue: NoticeDue | null;
  notices: { at: string; emailedAt: string | null; attempts: number; oldPaise: number; newPaise: number; from: string }[];
  payments: ClinicPayment[];
}
export interface NewPayment {
  /** Made once per form, so pressing twice records one payment. */
  id: UUID;
  tier: PaidTier;
  period: PayPeriod;
  pricePaise: number;
  amountPaise: number;
  /** The credit that was shown. */
  creditPaise: number;
  method: PayMethod;
  paidOn: string;
  reference: string;
  note: string;
  /** Email a receipt to the clinic's main contact. */
  receipt: boolean;
}

/** A clinic pressed "I have paid": its plan is on, and the owner looks for the money. */
export interface PaymentCheck {
  id: UUID;
  clinicId: UUID;
  clinic: string;
  tier: PaidTier;
  period: PayPeriod;
  amountPaise: number;
  reference: string;
  at: string;
  renewal: boolean;
}

export interface AdminHome {
  /** Eight times seven days, oldest first; the last one ends now. */
  weeks: { from: string; signUps: number; clinics: number; inUse: number; visits: number }[];
  events: { at: string; kind: 'joined' | 'firstPatient' | 'firstVisit' | 'asked' | 'plan'; clinicId: UUID; clinic: string; tier: PlanTier | null }[];
}

/** Someone who works at a clinic. `role` null: a therapist without a login. */
export interface ClinicPerson {
  id: UUID;
  name: string | null;
  email: string | null;
  role: 'admin' | 'manager' | 'therapist' | 'front_desk' | null;
  sharedDesk: boolean;
  /** Has an active therapist entry, so sees patients. */
  treats: boolean;
  lastActiveAt: string | null;
  neverSignedIn: boolean;
}

export interface PersonWithoutClinic {
  id: UUID;
  email: string;
  name: string | null;
  signedUpAt: string;
  lastSignInAt: string | null;
  invited: boolean;
  confirmed: boolean;
  chosePlan: string | null;
}

/** `code`: the authenticator code is needed (again). `refused`: this login is not the owner's. */
export class AdminAccessError extends Error {
  constructor(readonly need: 'code' | 'refused') {
    super(need === 'code' ? 'Enter your code' : 'Not allowed');
  }
}

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured');
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('You’re offline. This page needs a connection.');
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    if (error.code === '42501') throw new AdminAccessError(error.hint === 'second_step' ? 'code' : 'refused');
    throw new Error(error.message);
  }
  return data as T;
}

/**
 * The owner's page. Every call is checked on the server (owner, and a code given in this sign-in); nothing it returns is
 * kept on the device.
 */
export const platformAdminService = {
  home: () => call<AdminHome>('admin_home'),
  prices: () => call<AdminPrices>('admin_prices'),
  /** Only the plans that change, each with all its numbers. */
  savePrices: (startsOn: string, plans: Partial<Record<PlanTier, TierNumbers>>, terms: PlanTerms | null, note: string) =>
    call<void>('admin_save_prices', { p_starts_on: startsOn, p_plans: plans, p_terms: terms, p_note: note || null }),
  cancelPrices: () => call<void>('admin_cancel_prices'),
  rebuildWebsite: () => call<void>('admin_rebuild_website'),
  clinics: () => call<AdminClinic[]>('admin_clinics'),
  clinic: (id: UUID) => call<AdminClinicDetail>('admin_clinic', { p_clinic: id }),
  activity: () => call<ClinicActivity[]>('admin_clinic_activity'),
  /** Eight times seven days, oldest first; the last one ends today. */
  clinicWeeks: (id: UUID) => call<{ from: string; visits: number }[]>('admin_clinic_weeks', { p_clinic: id }),
  noteWhatsApp: (id: UUID) => call<void>('admin_note_whatsapp', { p_clinic: id }),
  /** `on` null takes the day off. */
  setFollowUp: (id: UUID, on: string | null, note: string | null, auto = false) => call<void>('admin_set_follow_up', { p_clinic: id, p_on: on, p_note: note, p_auto: auto }),
  clinicMoney: (id: UUID) => call<ClinicMoney>('admin_clinic_money', { p_clinic: id }),
  paymentQuote: (id: UUID, tier: PaidTier, period: PayPeriod, paidOn: string) => call<PaymentQuote>('admin_payment_quote', { p_clinic: id, p_tier: tier, p_period: period, p_paid_on: paidOn }),
  recordPayment: (clinic: UUID, p: NewPayment) =>
    call<void>('admin_record_payment', { p_id: p.id, p_clinic: clinic, p_tier: p.tier, p_period: p.period, p_price: p.pricePaise, p_amount: p.amountPaise, p_credit: p.creditPaise, p_method: p.method, p_paid_on: p.paidOn, p_reference: p.reference || null, p_note: p.note || null, p_receipt: p.receipt }),
  undoPayment: (payment: UUID, reason: string) => call<void>('admin_undo_payment', { p_payment: payment, p_reason: reason }),
  paymentChecks: () => call<PaymentCheck[]>('admin_payment_checks'),
  /** Received: the receipt goes out. Not received: the plan goes back to what it was and the clinic is told. */
  answerCheck: (payment: UUID, received: boolean) => call<void>('admin_check_payment', { p_payment: payment, p_received: received }),
  quiet: () => call<ClinicQuiet[]>('admin_quiet'),
  warnEmpty: (id: UUID) => call<void>('admin_warn_empty_clinic', { p_clinic: id }),
  setArchived: (id: UUID, on: boolean) => call<void>('admin_set_archived', { p_clinic: id, p_on: on }),
  /** Sent by the server as TheraNet, to a clinic's main contact or to a login without a clinic. */
  sendMessage: (m: { id: UUID; subject: string; body: string; clinicId: UUID | null; userId: UUID | null }) =>
    call<void>('admin_send_message', { p_id: m.id, p_subject: m.subject, p_body: m.body, p_clinic: m.clinicId, p_user: m.userId }),
  /** Who one email to these clinics would reach: their admins, once each. `stopped`: how many have stopped product news. */
  audience: (clinics: UUID[], kind: BroadcastKind) => call<Audience>('admin_audience', { p_clinics: clinics, p_kind: kind }),
  sendBroadcast: (m: { id: UUID; subject: string; body: string; kind: BroadcastKind; clinics: UUID[] }) =>
    call<number>('admin_send_broadcast', { p_id: m.id, p_subject: m.subject, p_body: m.body, p_kind: m.kind, p_clinics: m.clinics }),
  sendTest: (m: { id: UUID; subject: string; body: string; kind: BroadcastKind }) => call<void>('admin_send_test', { p_id: m.id, p_subject: m.subject, p_body: m.body, p_kind: m.kind }),
  broadcasts: () => call<Broadcast[]>('admin_broadcasts'),
  autoEmails: () => call<AutoEmail[]>('admin_auto_emails'),
  saveAutoEmail: (e: Pick<AutoEmail, 'kind' | 'on' | 'subject' | 'body'>) => call<void>('admin_save_auto_email', { p_kind: e.kind, p_on: e.on, p_subject: e.subject, p_body: e.body }),
  priceNotices: () => call<(NoticeDue & { clinicId: UUID; clinic: string; canEmail: boolean })[]>('admin_price_notices'),
  /** By clinic, the new price that was shown: one that has changed since is refused. */
  sendPriceNotices: (paise: Record<UUID, number>) => call<number>('admin_send_price_notices', { p_paise: paise }),
  /** Reminders before a plan ends. `failing`: waiting after a try that did not go out. */
  reminders: () => call<{ on: boolean; sent: number; failing: number }>('admin_reminders'),
  setReminders: (on: boolean) => call<void>('admin_set_reminders', { p_on: on }),
  clinicPeople: (id: UUID) => call<ClinicPerson[]>('admin_clinic_people', { p_clinic: id }),
  peopleWithoutClinic: () => call<PersonWithoutClinic[]>('admin_people_without_clinic'),
  /** `on` (YYYY-MM-DD) for a later day; null for now. */
  changePlan: (id: UUID, tier: PlanTier, on: string | null, note: string) => call<void>('admin_change_plan', { p_clinic: id, p_tier: tier, p_on: on, p_note: note || null }),
  cancelPlannedChange: (id: UUID) => call<void>('admin_cancel_planned_change', { p_clinic: id }),
  setFlags: (id: UUID, mark: BillingMark, contact: UUID | null) => call<void>('admin_set_clinic_flags', { p_clinic: id, p_mark: mark, p_contact: contact }),
  addNote: (id: UUID, note: string) => call<void>('admin_add_note', { p_clinic: id, p_note: note }),
  /** Only a clinic without records; `name` as typed by the owner. */
  removeEmptyClinic: (id: UUID, name: string) => call<void>('admin_remove_empty_clinic', { p_clinic: id, p_name: name }),
  closeRequest: (requestId: UUID, note: string) => call<void>('admin_close_request', { p_request: requestId, p_note: note || null }),
};
