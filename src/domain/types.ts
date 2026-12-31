import type { Paise } from './money';
import type { PlaceSplits, TdsBasis } from './split';
import type { AthleteProfile } from './athleteProfile';

export type UUID = string;

export type InvoicePolicy = 'on_request' | 'always' | 'never_nag';

export interface Clinic {
  id: UUID;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  gstNo: string | null;
  /** Optional one line under the clinic's name on its letterhead (max 60 characters). */
  tagline?: string | null;
  logoPath: string | null;
  partnerHospitalName: string | null;
  partnerHospitalLogoPath: string | null;
  invoicePrefix: string;
  /** Optional prefix for inpatient (IP) bills (e.g. 'BMIP'). Null/blank defaults to `${invoicePrefix}IP`. */
  ipInvoicePrefix?: string | null;
  clinicSplitPct: number;
  taxPct: number;
  tdsBasis: TdsBasis;
  /** Home / Inpatient rules that differ from the clinic split above (`clinics.place_splits`). Absent = same everywhere. */
  placeSplits?: PlaceSplits | null;
  fyStartMonth: number;
  /** Abbreviation for the clinic's own share, shown on reports/invoices
   *  (falls back to "Clinic" if unset — see `clinicShareLabels()`). */
  ownShareLabel?: string | null;
  /** Abbreviation for the partner's share (falls back to "Partner" if unset). */
  partnerShareLabel?: string | null;
  /**
   * 'individual' = single therapist clinic;
   * 'multiple' = clinic with multiple therapists.
   * Optional so older cached rows default to 'multiple' (original behavior).
   */
  clinicType?: 'individual' | 'multiple';
  /** Whether the clinic has an external partner (hospital, organization, etc.). Defaults to false. */
  hasPartner?: boolean;
  /**
   * Legacy field, no longer read by any app code (`clinicBillingConfig()`
   * used to fall back to this when `clinicType` was undefined — which was
   * always, since `clinic_type` didn't exist as a live column until the
   * migration that retired this fallback; see that function's own doc
   * comment). Column stays for old rows that still have it set; nothing
   * writes or reads it anymore.
   */
  billingMode?: 'simple' | 'hospital_split';
  /** Whether the internal therapist revenue-split feature is available. */
  enableTherapistSplit?: boolean;
  /** Retired: payslips are now issued on request (payslip_requests). The column clinics.therapists_see_own_pay is kept but no longer read. */
  therapistsSeeOwnPay?: boolean;
  /** When a field feeding clinicBillingConfig()/computeVisitSplit() (hasPartner,
   *  clinicSplitPct, taxPct, tdsBasis) was last changed — lets
   *  Workspace tell a therapist "your split changed on X" instead of their
   *  Net figure silently moving with no explanation. Null until the first
   *  such change after this field shipped. */
  lastSplitChangeAt?: string | null;
  /**
   * Legacy: clinic-wide Visits-table column show/hide. Superseded by
   * per-user prefs (useVisitColumnPrefs, stored in Dexie) — this was never
   * actually read by any table, since none existed yet when it was added.
   * Kept on the type for older cached/server rows; no UI reads or writes it.
   */
  visitColumnPrefs?: Partial<Record<VisitColumnKey, boolean>> | null;
  /**
   * Client-side "this clinic uses clinical documentation" feature flag.
   * Purely a display/visibility switch — it is NOT what permits a note to
   * be written. That's a separate, always-on server-side gate:
   * `can_use_module(clinic_id, 'consultation_notes')` on
   * `consultation_notes`' insert/update RLS policies, seeded enabled for
   * every clinic with no UI to turn it off (see FEATURES_AND_SCHEMA.md).
   * The two never conflict — they act at different layers.
   *
   * Four surfaces read this flag:
   *  - `visitService.ts` — auto-flags a new visit `clinicalStatus:'pending'`
   *  - `NewVisitPage.tsx` — the "Add clinical note" CTA after saving a visit
   *  - `LedgerPage.tsx` — the "Needs a note" filter checkbox
   *  - `ReportsOverviewPage.tsx` — the modality-usage chart
   *
   * One surface deliberately does NOT: Patient Profile's
   * `ConsultationNotePanel` is gated on role (`canViewClinicalNotes`) only,
   * so "New note" there stays available even with this off. Confirmed
   * intentional (not an oversight) — every therapist always has notes
   * access, full stop; this flag is an opt-in reminder/reporting layer on
   * top of that baseline, not an access gate. See FEATURES_AND_SCHEMA.md
   * for the full rule before adding a new notes entry point.
   */
  clinicalDocsEnabled?: boolean;
  /**
   * Which visits the app reminds therapists to write a note for, while `clinicalDocsEnabled` is on
   * (`clinics.note_reminders`; the rule is `domain/noteReminders.ts`). Absent on older cached rows = 'key'.
   */
  noteReminders?: 'key' | 'every';
  /** Opt-in HR & Expenses module (Practice Pro only; `clinics.hr_enabled`). Optional so older cached rows default to false. */
  hrEnabled?: boolean;
  /** Attendance: minutes either side of a shift in which the desk may sign in (`clinics.attendance_buffer_min`). */
  attendanceBufferMin?: number;
  /** Attendance: minutes before the shift end at which the last-chance prompt shows. */
  attendanceLastChanceMin?: number;
  /** Attendance: minutes of grace after the shift start before a sign-in counts as late. */
  attendanceLateGraceMin?: number;
  /** Comp-off: days a credit lasts after the day worked (`clinics.comp_off_expiry_days`, 1 to 365, default 90). */
  compOffExpiryDays?: number;
  /** Leave calendar: warn when approving leave leaves fewer treating therapists in than this (`clinics.min_therapists_in`, 1 to 50, null = no warning). */
  minTherapistsIn?: number | null;
  /** Sees features still being tested (`clinics.early_access`, `domain/earlyAccess.ts`). Set only by SQL; the app never sends it. */
  earlyAccess?: boolean;
  /** Sports (ACL pathway, sport tests) is turned on in this clinic. Read it through `sportsOnForClinic`. */
  sportsEnabled?: boolean | null;
  /** Legacy "Billing module" switch: no longer read or offered — billing is always on. Column kept (all rows true). */
  billingEnabled?: boolean;
  /** The partner (e.g. a hospital) collects patients' payments at its own counter and settles with the clinic. Only meaningful with `hasPartner`. */
  partnerCollects?: boolean;
  /** Legacy, no longer read or edited: payment screens start from `partnerCollects`, else the method this device used last, else UPI. Column kept for old rows. */
  defaultPaymentMethod?: PaymentMethod | null;
  /**
   * Who may issue invoices when billing is on. 'everyone' = any clinical
   * member (original behavior). 'billing_staff' = admin + front_desk only.
   * Optional so older cached rows default to 'everyone'.
   */
  invoicingAccess?: 'everyone' | 'billing_staff';
  /**
   * Legacy, no longer read or edited anywhere: every clinic behaves as 'on_request' (a Give bill button after each
   * visit, the Needs receipt list kept). The "Bills after a visit" setting was removed; the column stays for old rows.
   */
  invoicePolicy?: InvoicePolicy;
  /**
   * Legacy, no longer read: the therapist comparison now shows by one rule
   * (`showsTherapistComparison`: admin, plan with the revenue split, 2+ active
   * therapists). The column stays for old rows.
   */
  showTherapistComparison?: boolean;
  /**
   * Prefix for auto-generated walk-in MRNOs (format `{prefix}-YYMMDD-XXX`).
   * Optional so older cached rows default to 'W' (original behavior).
   */
  walkInMrnoPrefix?: string | null;
  /**
   * Clinic UPI ID (VPA) used to generate a per-visit QR. Optional so older
   * cached rows stay valid; unset means no dynamic QR.
   */
  upiVpa?: string | null;
  /** Name shown in the patient's UPI app. Falls back to clinic name when blank. */
  upiPayeeName?: string | null;
  /** Path into `clinic-assets` for a static QR image (bank/app screenshot). */
  upiQrPath?: string | null;
  /** Off by default — Show UPI QR only appears at collection when this is on. */
  upiQrEnabled?: boolean;
  /**
   * Path into `clinic-assets` (same pattern as logoPath) for a one-time
   * "Authorised signature" line. Not a cryptographic e-signature.
   */
  signaturePath?: string | null;
  /** Name printed under the signature: the clinic's authorised signatory (not the treating therapist, who prints as "Therapist"). */
  signatoryName?: string | null;
  /** The clinic's own (establishment) registration number. Printed per `registrationPrint`. */
  registrationNo?: string | null;
  /**
   * Which registration number prints on every document (see `documentIdentity.ts`): 'therapist' (each therapist's own,
   * the default), 'clinic' (the clinic number in place of the therapist's), 'both' (clinic number under the letterhead,
   * therapist's in the signature block). Absent on rows synced before 20261126100000 = 'therapist'.
   */
  registrationPrint?: 'therapist' | 'clinic' | 'both';
  /**
   * Who signs bills and receipts: 'clinic' (the authorised signatory above, default) or 'partners' (a bill whose
   * therapist is an admin with their own signature carries that partner's signature; every other bill keeps the
   * clinic's). Separate from `invoicingAccess`, which decides who may issue a bill.
   */
  invoiceSignatory?: 'clinic' | 'partners';
  /** The refund line bills print (`refundLine()` in `refundPolicy.ts`). Absent = 'none', the original line. */
  refundPolicy?: 'none' | 'allowed' | 'no_line';
  /** True (default) = patients verify a 4-digit PIN to open HEP links; false = link opens directly without PIN. */
  hepRequirePin?: boolean;
  /** Platform-managed flag allowing staff at this clinic to curate shared Starter Library exercises. */
  starterCurator?: boolean;
  slotDurationMinutes: number;
  /** Staff start times come every this many minutes (15 or 30). Absent/null = every slotDurationMinutes. Public booking ignores it. */
  startStepMinutes?: number | null;
  /** IANA zone (e.g. Asia/Kolkata) every server-sent time uses. Absent = India. */
  timezone?: string;
  /** Default country code for new phone numbers (e.g. +91). Absent = India. */
  defaultCountryCode?: string;
  /** The clinic's currency (`clinics.currency_code`). Stored only: nothing reads it yet, so every screen shows rupees. Read through `clinicCurrencyCode`. */
  currencyCode?: string;
  /** The clinic's tax regime (`clinics.tax_regime`). Stored only, like `currencyCode`. Read through `clinicTaxRegime`. */
  taxRegime?: string;
  /** The clinic sends each therapist tomorrow's agenda by email each evening. Absent = on. */
  agendaEnabled?: boolean;
  /** Clinic-local hour (0-23) the agenda email goes out. Absent = 20 (8 pm). */
  agendaHour?: number;
  /**
   * "Ask patients for feedback": feedback requests and Google review nudges, nothing else. Off by default. The
   * column keeps its old name; it no longer controls bookings, the Appointments card or staff WhatsApp messages.
   * Optional so older cached rows default to false.
   */
  enablePatientComms?: boolean;
  /** The public booking page (`/book/:slug`) is open. Off by default; the public booking RPCs check it. */
  onlineBookingEnabled?: boolean;
  /** Where this clinic sees patients (`clinics.care_locations`). Read through `clinicCareLocations`; older rows lack it and read as clinic only. */
  careLocations?: CareLocation[];
  /** Where "Leave a Google review" / "Ask for a Google review" point to —
   *  unset means neither ever shows, even for a 5* response (Slice 3 of
   *  the same doc). Plain URL, not validated beyond what the Settings
   *  input itself enforces. */
  googleReviewUrl?: string | null;
  /** Public `/book/$bookingSlug` URL segment (Patient Communications,
   *  Slice 5) — unique, nullable; unset means the public booking form was
   *  never advertised for this clinic. Lowercase alphanumeric + hyphens,
   *  validated client-side in Settings; the DB only enforces uniqueness. */
  bookingSlug?: string | null;
  bookingStartHour?: number;
  bookingEndHour?: number;
  /** The clinic's real open intervals per weekday when it closes in the middle of the day (a lunch break). null / absent =
   *  one block from bookingStartHour to bookingEndHour. The start / end hours above are the outer envelope derived from this. */
  operatingHours?: WorkingHours | null;
  staffBookingBufferHours?: number;
  closedWeekdays?: number[];
  /** Home care / IP booking hours that differ from OP's (see `departmentHours`). null / absent = both follow OP. */
  departmentHours?: Partial<Record<'home' | 'ward', DepartmentHoursOverride>> | null;
  /** Preset ward or rehab unit names for Inpatient admissions (`clinics.wards`). null / absent = default presets. */
  wards?: string[] | null;
  /**
   * True when the hospital / partner bills inpatients and therapists only document sessions and rates (`clinics.ip_billed_by_partner`).
   * False when the clinic / rehab centre bills inpatient stays itself (at discharge or interim stay bill).
   * Null / absent falls back to `Boolean(hasPartner && partnerCollects)`.
   */
  ipBilledByPartner?: boolean | null;
  /** Set when the owner confirms or saves clinic hours in Settings or the setup sheet (`clinics.hours_confirmed_at`). */
  hoursConfirmedAt?: string | null;
  /** Set when the admin finishes the post–create-clinic setup wizard (team + catalog). */
  onboardingCompletedAt?: string | null;
  /** "Do your patients pay you?" from onboarding. False = the hospital bills them or the service is free (services at 0). Absent = true. */
  chargesPatients?: boolean;
  updatedAt: string;
}

/** Optional (toggleable) Visits-table columns — the essentials (patient, bill, status) aren't listed. */
export type VisitColumnKey = 'condition' | 'treatments' | 'therapist' | 'service';

export const VISIT_COLUMN_LABELS: Record<VisitColumnKey, string> = {
  service: 'Service',
  therapist: 'Therapist',
  condition: 'Condition',
  // One combined column: catalog picks from treatment_catalog plus any
  // free-text add-on for something not in the list — a single cell, not
  // two separate "Treatment" (notes) and "Treatments" (catalog) columns.
  treatments: 'Treatments',
};

/** Column order for visit tables and card detail rows — who → context → notes → service. */
export const VISIT_OPTIONAL_COLUMN_ORDER: VisitColumnKey[] = [
  'therapist',
  'condition',
  'treatments',
  'service',
];

export const DEFAULT_VISIT_COLUMN_PREFS: Record<VisitColumnKey, boolean> = {
  condition: true,
  treatments: true,
  therapist: true,
  service: true,
};

export type VisitColumnRole = 'front_desk' | 'clinical';

export const DEFAULT_VISIT_COLUMNS_BY_ROLE: Record<VisitColumnRole, Record<VisitColumnKey, boolean>> = {
  front_desk: {
    condition: false,
    treatments: false,
    therapist: false,
    service: true,
  },
  clinical: {
    condition: false,
    treatments: true,
    therapist: true,
    service: false,
  },
};

/** Resolve a clinic's share-label abbreviations, defaulting to clinic-neutral labels. */
export function clinicShareLabels(clinic: Pick<Clinic, 'ownShareLabel' | 'partnerShareLabel'>): {
  own: string;
  partner: string;
} {
  return {
    own: clinic.ownShareLabel?.trim() || 'Clinic',
    partner: clinic.partnerShareLabel?.trim() || 'Partner',
  };
}

/**
 * Which billing surfaces a clinic shows. `partnerSplit` (hospital/partner
 * settlement card, TDS footnote, Post-Tax column) depends only on
 * `hasPartner` — whether an external org bills/settles with this clinic at
 * all. It used to also require `clinicType === 'multiple'`, conflating two
 * orthogonal things: "do we have a billing partner" and "do we have more
 * than one therapist." That second concern is `clinicType`'s own job
 * (it still independently gates the "Track therapist splits" toggle in
 * Settings) and has nothing to do with whether settlement UI applies.
 *
 * The old code also had a dead fallback branch keyed on `clinicType !==
 * undefined` to fall back to the legacy `billingMode` field otherwise —
 * `clinicType` never actually existed as a live DB column until the
 * migration that added it alongside this fix, so every clinic took that
 * fallback, and `billingMode` defaults to `'hospital_split'` with nothing
 * in the app ever writing it — meaning `partnerSplit` was `true` for every
 * clinic in production, including clinics with `hasPartner: false`. See
 * `src/features/reports/MonthlyStatementPage.tsx`'s `SettlementCard` gate.
 */
export function clinicBillingConfig(
  clinic: Pick<Clinic, 'hasPartner' | 'enableTherapistSplit'>
): { partnerSplit: boolean; therapistSplit: boolean } {
  return {
    partnerSplit: clinic.hasPartner ?? false,
    therapistSplit: clinic.enableTherapistSplit ?? true,
  };
}

export interface Therapist {
  id: UUID;
  clinicId: UUID;
  name: string;
  active: boolean;
  /** Linked Supabase auth user, if this therapist also logs in themselves. */
  userId?: UUID | null;
  /** Path into the `clinic-assets` bucket (same pattern as Clinic.logoPath),
   *  not the image itself. Optional: most existing rows predate this field. */
  photoPath?: string | null;
  /** Registration/license number with the state physiotherapy council or
   *  equivalent body. Printed on invoices — the field TPAs check to confirm
   *  the treating therapist is a registered practitioner. */
  registrationNo?: string | null;
  /** Printed after the name in a signature block, e.g. "MPT (Ortho)". */
  qualification?: string | null;
  /** Printed before the registration number, e.g. "Senior Physiotherapist". Blank prints as "Physiotherapist". */
  designation?: string | null;
  /**
   * The therapist's own signature image (path into `clinic-assets`). Set only through therapistSignatureService —
   * never through a synced row write (the sync engine leaves it out of therapist upserts).
   */
  signaturePath?: string | null;
  /** Used to send therapist notifications/confirmations via the WhatsApp
   *  Business API when configured; falls back to the share sheet when
   *  absent (see bookingService.shareTherapistNotify). */
  phone?: string | null;
  /** Set when the linked login completes roster profile onboarding (invoice name, etc.). */
  profileConfirmedAt?: string | null;
  /** The departments this person works in (clinic = OP, home = Home care, ward = IP), so Book and New Visit offer them only there. Null or absent = every department. */
  careLocations?: CareLocation[] | null;
  /** Weekly working hours (weekday "0"–"6" -> [start, end] minutes after
   *  midnight; gaps are breaks, a missing day is a day off). Null/absent =
   *  the clinic's booking hours. Written only via set_therapist_working_hours. */
  workingHours?: WorkingHours | null;
  /** Whether the linked login gets the confirmation/reschedule/cancellation
   *  email from `notify-therapist`. Absent or true = on (the column default);
   *  the therapist switches it from their own Notifications settings. */
  emailAppointmentUpdates?: boolean;
  /** Whether the linked login gets tomorrow's agenda by email each evening (clinic time, 8 pm by default). Absent or true = on. */
  emailDailyAgenda?: boolean;
  /** Whether this therapist is offered on the public online-booking page.
   *  Independent of `active` (internal roster/schedule). Absent or true = shown;
   *  only clinic admins can change it (enforced by guard_therapists_self_update). */
  publicBookable?: boolean;
  /** Custom assigned hex color for the therapist's schedule column. */
  color?: string | null;
  /** Optional ISO date (YYYY-MM-DD) the therapist joined the clinic (onboarding, leave proration, utilisation). */
  joinedDate?: string | null;
  updatedAt: string;
}

export type WorkingHours = Partial<Record<'0' | '1' | '2' | '3' | '4' | '5' | '6', [number, number][]>>;

export interface ShiftTemplate {
  id: UUID;
  clinicId: UUID;
  name: string;
  startMinute: number;
  endMinute: number;
  breakDurationMinutes: number;
  defaultBreakStartMinute: number | null;
  active: boolean;
  removedAt?: string | null;
  updatedAt: string;
}

export type ShiftAssignmentStatus = 'pending' | 'approved' | 'declined' | 'superseded';

/** Weekday to the shift type that day is on, with its lunch where it was moved (null = the type's own). */
export type DayShifts = Record<string, { templateId: UUID; breakStartMinute: number | null }>;

/**
 * A therapist's shift (or custom-hours) assignment/request. Exactly one
 * of shiftTemplateId / customHours is set. Writes are RPC-only (assign/
 * request/approve/decline/set_break_placement) — mirrors AppointmentRequest's
 * "no client INSERT policy exists" convention, see that type's own doc
 * comment. Read-only sync, same as AppointmentRequest.
 */
export interface TherapistShiftAssignment {
  id: UUID;
  clinicId: UUID;
  therapistId: UUID;
  shiftTemplateId: UUID | null;
  customHours: WorkingHours | null;
  /**
   * Custom rows: which weekdays ("0" = Sunday) are on which shift type, so those days follow it. Null or missing on a row
   * saved before this was kept: times only.
   */
  dayShifts?: DayShifts | null;
  weekdays: number[] | null;
  breakStartMinute: number | null;
  status: ShiftAssignmentStatus;
  note: string | null;
  decisionNote: string | null;
  requestedBy: UUID | null;
  decidedBy: UUID | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * One person's switch for one kind of push alert in one clinic. Everyone is ON by default,
 * so a row only exists once someone has chosen. The send-push edge function reads the
 * "off" rows before sending. Client-writable (outbox); deterministic id, see `pushPreferenceId`.
 */
export interface UserPushPreference {
  id: string;
  userId: UUID;
  clinicId: UUID;
  category: import('./pushPreferences').PushCategory;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Which "have I looked at this yet?" signal a seen marker carries. */
export type SeenMarkerKey = 'feedback' | 'therapist_appointments';

/**
 * "This user has looked at <marker> up to <seenAt>" — one row per (user, clinic,
 * marker). Replaces the per-device `db.meta` last-viewed timestamps so a new
 * phone or browser doesn't show everything as new. The id is deterministic
 * (see `seenMarkerId`) so two devices write the same row instead of two
 * competing ones. Client-writable (outbox) and only ever moves forward.
 */
export interface UserSeenMarker {
  id: string;
  userId: UUID;
  clinicId: UUID;
  markerKey: SeenMarkerKey;
  seenAt: string;
  createdAt: string;
  updatedAt: string;
}

/** Where a patient is seen. Screen words are in `CARE_LOCATION_LABELS`. */
export type CareLocation = 'clinic' | 'home' | 'ward';

export interface CatalogItem {
  id: UUID;
  clinicId: UUID;
  category: string;
  name: string;
  sessionCount: number;
  basePricePaise: Paise;
  /** Price at a home visit (single-session services only). Null / absent = the OP price; 0 = free at home. Read through `priceAt`. */
  homePricePaise?: Paise | null;
  /** Price on the ward (inpatient), same rules as `homePricePaise`. */
  wardPricePaise?: Paise | null;
  active: boolean;
  /** How long one session takes, 1–480 min (per session for a package). Optional/null = not set;
   *  older cached rows lack the key. Snapshotted onto a visit's service line when it's entered. */
  durationMinutes?: number | null;
  /** Package only: "Valid for (days)", 1–730. Optional/null = no expiry. Copied onto each session when it's logged. */
  validityDays?: number | null;
  /** Where this service usually happens, the starting location when it is booked or logged. Older rows lack it. */
  defaultLocation?: CareLocation;
  /** Departments where this service is offered (`null` or absent = every department). */
  departments?: CareLocation[] | null;
  updatedAt: string;
}

/** Derived on display, never stored (spec §6.2). */
export function effectivePricePerSession(
  item: Pick<CatalogItem, 'basePricePaise' | 'sessionCount'>
): Paise {
  return Math.round(item.basePricePaise / item.sessionCount);
}

/**
 * A clinic's own list of "why this patient hasn't come back" reasons —
 * same editable-list shape as CatalogItem (add/deactivate, never delete so
 * a patient already tagged with one keeps resolving) but without the
 * pricing fields, since a reason has no session count or price.
 *
 * isClosed marks whether this reason means "no longer an active lead"
 * (e.g. Resolved, Relocated) vs. one worth still following up on (e.g.
 * Plans to return, Lost contact) — a per-item flag rather than hardcoding
 * specific reason names, since the list itself is clinic-editable and a
 * name match would silently break the moment a clinic renames or removes
 * the item the code was checking for.
 */
export interface NoReturnReasonItem {
  id: UUID;
  clinicId: UUID;
  name: string;
  isClosed: boolean;
  active: boolean;
  updatedAt: string;
}

export type MrnoSource = 'hospital' | 'auto';

/**
 * Clinic-editable referral-source list — same shape as
 * NoReturnReasonItem/CatalogItem (add / deactivate-not-delete / rename from
 * Settings). Seeded with the 6 legacy ReferringSource labels below as
 * defaults for every clinic, so nothing changes on day one; clinics can
 * rename, deactivate, or add their own from there. detailLabel drives the
 * optional free-text "who/where" field next to the picker — null means this
 * source needs no detail (e.g. "Walk-in"); a per-item flag rather than
 * hardcoding specific source names, for the same reason NoReturnReasonItem's
 * isClosed is per-item rather than name-matched.
 */
export interface ReferringSourceItem {
  id: UUID;
  clinicId: UUID;
  name: string;
  detailLabel: string | null;
  /** True for the "Word of mouth" kind of source: the form then offers a registered-patient picker. A per-row flag, not
   *  a name match, because an admin can rename the item. Optional: rows cached before the column existed lack it. */
  isPatientReferral?: boolean;
  active: boolean;
  updatedAt: string;
}

/**
 * Clinic-editable list of treatment types (Exercise, Manual Therapy, Kinesio
 * Taping, ...) — same shape as NoReturnReasonItem/CatalogItem (add /
 * deactivate-not-delete / rename from Settings). Independent of the
 * billing-side service_catalog: one visit can be billed under one service
 * package while performing several treatment types, tracked via
 * Visit.treatmentIds. Also independent of Core Assessment/clinical docs, so
 * it works for every clinic regardless of clinicalDocsEnabled.
 */
export interface TreatmentItem {
  id: UUID;
  clinicId: UUID;
  name: string;
  active: boolean;
  updatedAt: string;
}

export type ReferringSource =
  'hospital_referral' | 'doctor_referral' | 'walk_in' | 'word_of_mouth' | 'online' | 'other';

export const REFERRING_SOURCE_LABELS: Record<ReferringSource, string> = {
  hospital_referral: 'Hospital referral',
  doctor_referral: 'Doctor referral',
  walk_in: 'Walk-in',
  word_of_mouth: 'Word of mouth',
  online: 'Online',
  other: 'Other',
};

/** Values an older Edit Patient form stored locally — they fail the
 *  patients_referring_source_check constraint on sync. */
const LEGACY_REFERRING_SOURCE: Record<string, ReferringSource> = {
  hospital: 'hospital_referral',
  doctor: 'doctor_referral',
  physiotherapist: 'other',
  patient_referred: 'word_of_mouth',
  self: 'walk_in',
};

export function coerceReferringSource(value: string | null | undefined): ReferringSource | null {
  if (!value) return null;
  if (value in REFERRING_SOURCE_LABELS) return value as ReferringSource;
  return LEGACY_REFERRING_SOURCE[value] ?? null;
}

/** Label for the free-text detail field, or null if that source needs no detail. */
export function referringSourceDetailLabel(
  source: ReferringSource | '' | null | undefined
): string | null {
  switch (source) {
    case 'hospital_referral':
    case 'doctor_referral':
      return 'Referring doctor';
    case 'word_of_mouth':
      return 'Referred by (patient name)';
    case 'online':
      return 'Online channel (e.g. Google, Instagram)';
    case 'other':
      return 'Details';
    default:
      return null;
  }
}

export interface Patient {
  id: UUID;
  /** One optional free-text address, for home visits. */
  address?: string | null;
  clinicId: UUID;
  mrno: string;
  mrnoSource: MrnoSource;
  name: string;
  age: number | null;
  /** Optional date of birth (YYYY-MM-DD). When set, age is shown from it (`patientAge`) and `age` is kept in step on save. */
  dateOfBirth?: string | null;
  /** Sport, level, position and the physio's athlete fields (`domain/athleteProfile.ts`); null when not an athlete. */
  athleteProfile?: AthleteProfile | null;
  sex: 'M' | 'F' | 'Other' | null;
  phone: string | null;
  /** Optional contact details (Patients form → More details). */
  email?: string | null;
  altPhone?: string | null;
  primaryCondition: string | null;
  /** How the patient found the clinic, from the clinic's own editable
   *  ReferringSourceItem list — the current source of truth going forward.
   *  Optional: older cached rows and patients created before this catalog
   *  existed lack the key; those fall back to the legacy referringSource
   *  enum below for display. */
  referringSourceId?: UUID | null;
  /** Legacy fixed-enum value — no longer written by new patient saves, kept
   *  only so patients created before the catalog existed still display a
   *  referral source. Optional: older cached rows lack the key. */
  referringSource?: ReferringSource | null;
  /** Free text alongside referringSourceId/referringSource — which doctor,
   *  who referred them, which online channel. */
  referringSourceDetail?: string | null;
  /** The registered patient who referred this one (a "word of mouth" source flagged `isPatientReferral`). Same clinic only
   *  (database trigger). Absent, not null, when unset, so a write never names a column an older database lacks. When set,
   *  `referringSourceDetail` is left empty so a rename never leaves a stale name. Optional: older cached rows lack the key. */
  referredByPatientId?: UUID | null;
  /** Why a single-visit patient hasn't come back — set from the Trends
   *  dashboard once known. References NoReturnReasonItem, the clinic's own
   *  editable list. Optional: older cached rows lack the key. */
  noReturnReasonId?: UUID | null;
  /** Set = hidden from search/pickers; visits keep resolving. Optional: older cached rows lack the key. */
  deletedAt?: string | null;
  /** Patient comms opt-out — honored on every send path (feedback links,
   *  booking confirmations, reminders). Optional: older cached rows lack the
   *  key and default to false (messaging allowed). */
  doNotMessage?: boolean;
  /** A review the patient was asked to come back for: a target date, not a held slot. One active follow-up per
   *  patient; clearing the four fields dismisses it. Whether it was fulfilled is derived (`domain/followUp.ts`),
   *  never stored. Optional: older cached rows lack the keys. */
  followUpOn?: string | null;
  followUpNote?: string | null;
  /** Who should see them again; defaults to the therapist of the latest visit. */
  followUpTherapistId?: UUID | null;
  /** The day it was set: a visit or appointment strictly after this day fulfils it. */
  followUpSetOn?: string | null;
  updatedAt: string;
}

export interface Visit {
  id: UUID;
  clinicId: UUID;
  patientId: UUID;
  therapistId: UUID;
  /** ISO date yyyy-mm-dd; day-of-week is derived, never stored */
  visitDate: string;
  condition: string | null;
  treatmentNotes: string | null;
  /** Which TreatmentItem catalog entries were performed this visit. Optional: older cached rows predate treatment tracking. */
  treatmentIds?: UUID[];
  serviceCatalogId: UUID;
  /** Catalog price snapshot at time of billing — discounts never touch the catalog */
  catalogPricePaise: Paise;
  actualBillPaise: Paise;
  /** actual − catalog; negative = discount, positive = top-up */
  adjustmentPaise: Paise;
  adjustmentReason: string | null;
  sessionIndex: number | null;
  packageTotal: number | null;
  /** Groups the sessions of one package; therapist may change mid-package */
  packageGroupId: UUID | null;
  /** The package's validity, copied onto every session; null/absent = never expires. See `packageExpiresOn`. */
  packageValidityDays?: number | null;
  /**
   * Optional internal split: a share of this visit's billed amount is
   * credited to an assisting therapist in reporting only. Never changes the
   * billed amount or the primary therapist (the hospital reconciles those).
   * Optional so existing Visit rows/construction sites are unaffected.
   */
  sharedTherapistId?: UUID | null;
  sharedPct?: number | null;
  /** Rate snapshots — historical reports stay correct if clinic rates change */
  clinicSplitPct: number;
  taxPct: number;
  tdsBasis: TdsBasis;
  clinicSharePaise: Paise;
  postTaxPaise: Paise;
  tdsPaise: Paise;
  partnerSharePaise: Paise;
  invoiceId: UUID | null;
  /**
   * Set when the bill was explicitly marked "collect later" at logging time
   * (as opposed to simply having no Payment row yet). Optional free-text
   * reason ("insurance claim in process"); absence of a Payment row is what
   * actually drives outstanding calculations — this is just context for the
   * pending-work list. Optional so existing Visit rows are unaffected.
   */
  pendingPaymentNote?: string | null;
  deleted: boolean;
  /**
   * Clinical documentation fields — retrospective record of what happened,
   * kept deliberately outside protect_invoiced_visit()'s frozen-field list.
   * A therapist can finish documentation after the visit is billed.
   * Optional: older cached rows predate the clinical docs module.
   */
  patientConsentConfirmed?: boolean;
  patientSignatureUrl?: string | null;
  clinicalStatus?: 'pending' | 'documented' | 'reviewed';
  consultationNoteId?: UUID | null;
  reauthorizationRequired?: boolean;
  /**
   * Where the visit happened. Domiciliary (homecare) billing generally
   * needs this recorded explicitly and separately justified — a TPA wants
   * to see why the visit couldn't have been an in-clinic OP visit instead.
   * Optional: older cached rows predate this and default to 'clinic'. 'ward' is an inpatient round: it is set only
   * by logging a session against an admission, never chosen on the New Visit toggle.
   */
  location?: CareLocation;
  /** The inpatient stay this visit belongs to (`admissions.id`); null or absent for an ordinary visit. */
  admissionId?: UUID | null;
  /**
   * How the visit's revenue shares (VisitCredit rows) are kept: 'auto' = recomputed from the service
   * lines whenever they change; 'manual' = someone edited the shares by hand, so line changes leave them
   * alone. Absent (older cached rows) = 'auto'.
   */
  creditsMode?: 'auto' | 'manual';
  /**
   * How many live service lines (VisitItem rows) the visit was saved with — set whenever its lines are
   * written. The invoice builder refuses a visit with fewer live lines on this device than this: its lines
   * were pushed after the visit and haven't been pulled here yet. Null/absent = an older visit (no check).
   */
  serviceLinesCount?: number | null;
  updatedAt: string;
  /** Auth user who created/last touched this row. Optional: older cached rows lack the key. */
  createdBy?: UUID | null;
  updatedBy?: UUID | null;
}

/**
 * One service on a visit (`visit_items`). A visit with no rows here is read as one implicit line built
 * from its own columns (older visits). The line's deliverer is `assistingTherapistId ?? visit.therapistId`:
 * null means the visit's primary delivered it, so changing the primary needs no line updates.
 * Frozen once the visit is on an invoice (server trigger). Soft-deleted via `deleted`, like visits.
 */
export interface VisitItem {
  id: UUID;
  clinicId: UUID;
  visitId: UUID;
  /** Display order; the first line is the visit's main service (= visit.serviceCatalogId). */
  position: number;
  serviceCatalogId: UUID;
  /** Snapshots at entry, like the visit's own catalog snapshot. */
  serviceName: string;
  catalogPricePaise: Paise;
  /** The line's price before the visit-level adjustment (the catalog price at entry; ₹0 for a package continuation). */
  pricePaise: Paise;
  /** null = the visit's primary therapist; set = an assistant tagged on this service (never the primary). */
  assistingTherapistId: UUID | null;
  /** Snapshot of the service's duration at entry; null when the service has none. */
  durationMinutes: number | null;
  /** At most one per visit: the package purchase or session the visit's package columns describe. */
  isPackageLine: boolean;
  /**
   * Package line only: a colleague who helped with this session and gets `sessionSharePct`% of the session's
   * package share (the runner, i.e. the line's deliverer, keeps the rest). Both set or both null; never the
   * runner. Moves money only through package attribution, never through the visit's revenue shares.
   */
  sessionShareTherapistId?: UUID | null;
  sessionSharePct?: number | null;
  deleted: boolean;
  createdBy?: UUID | null;
  updatedBy?: UUID | null;
  updatedAt: string;
}

/**
 * One therapist's share of a visit's bill (`visit_credits`). A visit's live rows sum exactly to
 * `actualBillPaise`, and the primary therapist always has one. Editable by an admin, front desk or the
 * visit's own therapist, also after invoicing (shares are internal, not on the invoice).
 */
export interface VisitCredit {
  id: UUID;
  clinicId: UUID;
  visitId: UUID;
  therapistId: UUID;
  amountPaise: Paise;
  deleted: boolean;
  /** Who last changed this share (shown on the visit). */
  updatedBy?: UUID | null;
  updatedAt: string;
}

export type PaymentMode = 'Cash' | 'Card' | 'UPI' | 'Insurance';

export interface InvoicePatientSnapshot {
  mrno: string;
  name: string;
  age: number | null;
  sex: string | null;
  phone?: string | null;
  /** The patient's permanent id, which the server checks: the Patient ID above can be edited later. Absent on older invoices. */
  patientId?: UUID;
}

/**
 * `sessionCount`'s meaning is unchanged from before v2 —
 * `authorizedSessionCount ?? billedSessionCount` — because it's still read
 * raw with no fraction handling by legacy invoices and by
 * `InsurerPacketPage.tsx`'s older reads. All v2 fields are optional, so an
 * old jsonb-snapshotted invoice (immutable, never migrated/backfilled)
 * still satisfies this type with zero data changes — presence of
 * `lineItemVersion: 2` is what marks the new shape; see `invoiceLine.ts`'s
 * `isV2Line`/`lineRatePerSessionPaise`/`sessionCountLabel`/`lineReconciles`
 * for how build- and print-side code reads either shape without drifting.
 */
export interface InvoiceLineItem {
  serviceName: string;
  sessionCount: number;
  /** Every session date in the package, including ₹0 continuations */
  sessionDates: string[];
  /** v2: SUM of every visit's own snapshot in the merged group (not one
   *  visit's) — see `invoiceLine.ts`'s `buildLineItems` for why. */
  catalogPricePaise: Paise;
  adjustmentPaise: Paise;
  /** v2: joined from `adjustmentReasons` when a merged group spans more
   *  than one original adjustment reason. */
  adjustmentReason: string | null;
  totalPaise: Paise;
  /** Presence (not truthiness) of this field is the v2 marker. */
  lineItemVersion?: 2;
  billedSessionCount?: number;
  /** null = not a package (`normalizeAuthorizedCount` in `invoiceLine.ts`
   *  is the only correct way to derive this from a raw `packageTotal`,
   *  since `packageTotal: 0` is storable and is not "no package"). */
  authorizedSessionCount?: number | null;
  /** Snapshotted at issue time — never re-derived from live catalog
   *  prices on read. */
  ratePerSessionPaise?: Paise;
  rateBasis?: 'package_upfront' | 'per_session';
  adjustmentReasons?: string[];
  therapistIds?: UUID[];
  /** Where these sessions were, when all of them were in one place. Older bills lack it and read as clinic. */
  location?: CareLocation;
}

/**
 * Pre-fills onto the bill from the patient's most recent completed note at
 * issue time, editable by the biller before issuing — not re-read from the
 * note afterward (H3: invoices are immutable snapshots). `sourceNoteId` is
 * provenance only, not a live reference.
 */
export interface InvoiceAdmissionBlock {
  ipdNo: string | null;
  wardBed: string | null;
  admittingDoctor: string | null;
  /** ISO dates yyyy-mm-dd; `dischargedOn` is null when the bill was issued before the patient left. */
  admittedOn: string;
  dischargedOn: string | null;
}

export interface InvoiceClinicalSnapshot {
  diagnosis: string | null;
  diagnosisIcdCode?: string | null;
  referringPhysician: string | null;
  physicianRegistrationNo: string | null;
  /** `mixed` when the visits on the invoice were in more than one place (`locations` then names them). Older invoices have only clinic or home. */
  placeOfService: 'clinic' | 'home' | 'ward' | 'mixed' | null;
  /** Every place the billed visits were at, in the order clinic, home, ward. Absent on older invoices. */
  locations?: CareLocation[];
  treatmentPerformed: string | null;
  /** The inpatient stay the billed sessions belong to, copied at issue so editing the stay later never changes an issued bill. */
  admission?: InvoiceAdmissionBlock | null;
  sourceNoteId?: UUID | null;
  /** True when the biller changed a value away from its pre-filled
   *  default before issuing — lets the print/audit trail distinguish
   *  "matches the note" from "corrected at billing time". */
  editedByBiller?: boolean;
}

export interface Invoice {
  id: UUID;
  clinicId: UUID;
  invoiceNo: string;
  fyLabel: string;
  seq: number;
  issuedAt: string;
  patientSnapshot: InvoicePatientSnapshot;
  lineItems: InvoiceLineItem[];
  totalPaise: Paise;
  paymentMode: PaymentMode;
  therapistId: UUID | null;
  /** Set when this invoice is a correction that replaces an earlier one
   *  (e.g. a TPA asked for added visit dates) — points at the original.
   *  One-directional: the original invoice is never updated to point
   *  forward, since issued invoices are immutable. */
  supersedesInvoiceId: UUID | null;
  /** Optional — old invoices predate this field. Present only when set at
   *  issue/amend time via `IssueInvoiceDialog`'s clinical pre-fill. */
  clinicalSnapshot?: InvoiceClinicalSnapshot | null;
  updatedAt: string;
}

/** 'void' is set only by the server's void_invoice() (see invoiceService.voidInvoice). */
export type PaymentStatus = 'paid' | 'outstanding' | 'void';

/**
 * Lives apart from Invoice — invoices are immutable once issued, so payment
 * status can't be a column there. Absence of a row for an invoice means
 * "paid" (every invoice issued before this feature shipped implied
 * immediate payment; see paymentService).
 */
export interface InvoicePayment {
  id: UUID;
  clinicId: UUID;
  invoiceId: UUID;
  status: PaymentStatus;
  paidAt: string | null;
  /** Why the invoice was voided — only on a void row. */
  voidReason?: string | null;
  voidedAt?: string | null;
  updatedAt: string;
}

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque' | 'partner';

/**
 * A payment received toward one visit's bill — cash/UPI/etc, always keyed
 * by `visitId`, whether or not that visit is invoiced. There's no
 * `invoiceId` column here: an invoice has no amount-paid field of its own
 * (invoice_payments is a paid/outstanding flag only, since invoices are
 * immutable), so a payment toward an invoiced visit's bill is still logged
 * here exactly like a direct (uninvoiced) one — see
 * paymentService.recordInvoicePayment, which allocates one entered amount
 * across a multi-visit invoice's constituent Payment rows when needed.
 */
export interface Payment {
  id: UUID;
  clinicId: UUID;
  visitId: UUID;
  amountPaise: Paise;
  method: PaymentMethod;
  /** ISO date YYYY-MM-DD when payment was received */
  receivedDate: string;
  notes: string | null;
  /** Set when this payment was drawn down from a patient's advance balance
   *  (Billing & Notes Rebuild Phase 1, 1.6) rather than collected fresh —
   *  see `advanceService.applyAdvance`. Optional: pre-existing payments and
   *  every non-advance payment lack it. */
  advanceId?: UUID | null;
  /** Set on a refund: the payment it gives back. Its amount is negative, so every sum of payments is right by itself. */
  refundOf?: UUID | null;
  updatedAt: string;
}

/**
 * One inpatient stay (ward rounds, discharge bill). At most one is open per patient (`dischargedOn` null and not
 * deleted); the server's partial unique index holds that line when two devices admit offline. Only clinics on a plan
 * with the `inpatient` feature can write these. `wardBed` is one free-text field ("Ortho ward, bed 12"); changing it
 * edits the row in place, so a bed move is not kept as history. Soft-deleted only while the stay has no visits.
 */
export interface Admission {
  id: UUID;
  clinicId: UUID;
  patientId: UUID;
  ipdNo: string | null;
  wardBed: string | null;
  admittingDoctor: string | null;
  /** ISO date yyyy-mm-dd. */
  admittedOn: string;
  /** ISO date; null while the patient is still admitted. */
  dischargedOn: string | null;
  notes: string | null;
  deleted: boolean;
  updatedAt: string;
}

export type PatientAdvanceStatus = 'open' | 'exhausted' | 'refunded' | 'void';

/**
 * Money received ahead of treatment, not yet tied to any visit — draws
 * down via `Payment.advanceId`-linked rows rather than a separate
 * allocation table (see `advanceService.ts`). `method` uses the
 * `PaymentMethod` vocabulary (`'cash'|'upi'|…`), not the older
 * `PaymentMode` used by `Invoice.paymentMode` — easy to confuse.
 */
export interface PatientAdvance {
  id: UUID;
  clinicId: UUID;
  patientId: UUID;
  amountPaise: Paise;
  method: PaymentMethod;
  receivedDate: string;
  receiptNo: string | null;
  notes: string | null;
  status: PatientAdvanceStatus;
  /** Department where the advance was collected ('clinic' = OP, 'home' = Home care, 'ward' = IP). Null/omitted defaults to 'clinic'. */
  department?: CareLocation;
  /** Set on a refund: the advance it gives back. Its amount is negative and its status `refunded`. */
  refundOf?: UUID | null;
  deleted: boolean;
  updatedAt: string;
}

/** One entry in the record of what was changed on a payment or an advance (`payment_changes`): read only, server written. */
export interface PaymentChange {
  id: UUID;
  paymentId: UUID | null;
  advanceId: UUID | null;
  visitId: UUID | null;
  kind: 'corrected' | 'moved' | 'removed' | 'refunded';
  before: PaymentSnapshot;
  after: PaymentSnapshot | null;
  reason: string;
  byName: string | null;
  at: string;
  requestId: UUID;
}

export interface PaymentSnapshot {
  amountPaise: Paise;
  method: PaymentMethod;
  receivedDate: string;
  notes: string | null;
  visitId?: UUID;
  visitDate?: string;
  refund?: boolean;
  advance?: boolean;
}

export type FeedbackRequestStatus = 'pending' | 'responded' | 'expired';

/**
 * Staff-triggered "ask this patient for feedback" action (Patient
 * Communications, Slice 1) — one row per visit that's been asked, feeding
 * the public `/f/$token` form. `therapistId` is denormalized from the
 * visit (not just reachable via a join) so client-side display gating can
 * mirror the `feedback_requests_insert`/`_update` RLS policy
 * (admin/front_desk/own-therapist) without an extra query, the same
 * reasoning the RLS policy itself is built on server-side.
 *
 * `token` is optional in the type only because a row read back mid-sync
 * from a different session could in principle lack it — the client itself
 * never creates one without a token. Both creating and resending go
 * through small online-only RPCs (`create_feedback_request`,
 * `rotate_feedback_request_token`) rather than the normal Dexie/outbox
 * path, so the server-generated token comes back in the same round trip
 * and can be shared immediately, instead of waiting on the next sync pull
 * — same reasoning `issue_invoice()` is an RPC rather than outbox-synced.
 */
export interface FeedbackRequest {
  id: UUID;
  clinicId: UUID;
  visitId: UUID;
  patientId: UUID;
  therapistId: UUID;
  token?: string;
  status: FeedbackRequestStatus;
  expiresAt: string;
  updatedAt: string;
  createdBy?: UUID | null;
  updatedBy?: UUID | null;
}

/**
 * A patient's submission against one `FeedbackRequest` (Patient
 * Communications, Slice 2) — written only by `submit_feedback_response()`,
 * a SECURITY DEFINER RPC with no client INSERT policy; the client never
 * creates or edits these, only reads them (admin-only, per
 * `feedback_responses`' own RLS). `updatedAt` is a permanent alias for
 * `createdAt` — the row is immutable, but the sync engine hardcodes
 * `updated_at` as the delta column for every synced table, so the column
 * exists purely for that, not because responses are ever modified.
 */
export interface FeedbackResponse {
  id: UUID;
  requestId: UUID;
  clinicId: UUID;
  rating: number;
  comment: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AppointmentRequestStatus = 'pending' | 'confirmed' | 'declined';

export type EnquiryMode = 'walk_in' | 'phone' | 'whatsapp' | 'social';

/**
 * A patient's raw public booking submission (Patient Communications,
 * Slice 5) — written only by `submit_appointment_request()`, an anonymous
 * SECURITY DEFINER RPC; no client INSERT policy exists. `name`/`phone` are
 * the patient's own typed values, not resolved against any existing
 * `patients` row — identity resolution only ever happens later, at
 * arrival (see `Appointment`'s own doc comment), never here. Read-only
 * sync, same shape as `FeedbackResponse` — nothing client-side writes
 * this table directly, every mutation (confirm/decline) goes through an
 * RPC.
 */
export interface AppointmentRequest {
  id: UUID;
  clinicId: UUID;
  name: string;
  phone: string;
  email: string | null;
  preferredTherapistId: UUID | null;
  /** Free text — reason for visit, symptoms, anything else the patient
   *  wants front desk to know. Distinct from `preferredTimeText`, which
   *  is purely about scheduling. */
  notes: string | null;
  /** Real calendar date, informational only at submission time — not
   *  checked against any therapist's actual availability then. Matched
   *  against newly-freed slots later, see `domain/waitlistMatch.ts`. */
  preferredDate: string | null;
  preferredTimeText: string | null;
  /** Structured time-of-day preference, for waitlist matching — distinct
   *  from the free-text `preferredTimeText` above, which stays for notes
   *  a patient adds in their own words. Optional: older rows lack it. */
  preferredTimeOfDay?: 'morning' | 'afternoon' | 'evening' | 'any' | null;
  /** Set when the patient joined specifically because their preferred day
   *  was full (`BookingFormPage`'s "Join the waitlist" path) rather than a
   *  plain request — cosmetic (copy, filtering), not a different lifecycle:
   *  matching and auto-resolve treat every pending request the same way,
   *  see `domain/waitlistMatch.ts`. Optional: older rows lack it. */
  isWaitlist?: boolean;
  /** Where it came from: the public booking page, or staff adding someone (`add_waitlist_entry`). Optional: older rows and
   *  databases without the column lack it. */
  source?: 'online' | 'staff';
  /** How they got in touch, on entries staff add. Empty on online and older rows. */
  contactMode?: EnquiryMode | null;
  status: AppointmentRequestStatus;
  appointmentId: UUID | null;
  createdAt: string;
  updatedAt: string;
  createdBy?: UUID | null;
  updatedBy?: UUID | null;
  /** Enquiries (see `domain/enquiry.ts`). All optional: older rows and older app versions lack them.
   *  `kind`: an appointment request (wants a slot) or a general enquiry (a question). Absent = appointment. */
  kind?: EnquiryKind;
  /** The clinic's Referral source (`referring_source_catalog`), shown as "Source". NOT the same as `source` above,
   *  which is the origin (online page or staff). */
  referringSourceId?: UUID | null;
  /** General enquiries only. */
  topic?: EnquiryTopic | null;
  firstContactAt?: string | null;
  lastContactResult?: EnquiryContactResult | null;
  lastContactAt?: string | null;
  lastContactBy?: UUID | null;
  lastContactNote?: string | null;
  /** Date (YYYY-MM-DD) staff chose to follow up on. */
  followUpOn?: string | null;
  /** Why a closed (`declined`) row was closed; null on rows closed before reasons existed ("Not recorded"). */
  closedReason?: EnquiryCloseReason | null;
  closedNote?: string | null;
  closedAt?: string | null;
  closedBy?: UUID | null;
}

export type EnquiryKind = 'appointment' | 'general';
export type EnquiryTopic = 'fees' | 'condition_or_service' | 'availability' | 'other';
export type EnquiryContactResult = 'spoke' | 'no_reply';
/** `lapsed` is set by the server only. */
export type EnquiryCloseReason =
  | 'chose_another_provider'
  | 'cost'
  | 'timing_or_location'
  | 'not_suitable'
  | 'unable_to_contact'
  | 'information_only'
  | 'duplicate'
  | 'other'
  | 'lapsed';

export type AppointmentStatus = 'confirmed' | 'rescheduled' | 'no_show' | 'cancelled' | 'arrived';

/**
 * A confirmed expected attendance (Patient Communications, Slice 5) — not
 * a billed visit, and not the same thing as one. `patientId` is null from
 * the moment staff confirm the originating `AppointmentRequest` until
 * whichever of the two "arrived" paths resolves it (New Visit's typeahead
 * from this row, or the standalone manual toggle) — `patientName`/
 * `patientPhone` carry the raw submitted values throughout, even after
 * `patientId` resolves, so the row always has something to display.
 * `visitId` is set only once arrival creates the actual `visits` row.
 * Read-only sync, same reasoning as `AppointmentRequest` — every mutation
 * (confirm/decline/reschedule/no-show/cancel/mark-arrived/link-visit) is
 * an online-only RPC, never a direct client write.
 */
export interface Appointment {
  id: UUID;
  /** Where it happens. Older cached rows lack it: read through `locationOf`. */
  location?: CareLocation;
  /** The stay a ward round belongs to; set exactly when location is 'ward'. */
  admissionId?: UUID | null;
  clinicId: UUID;
  patientId: UUID | null;
  patientName: string;
  patientPhone: string;
  therapistId: UUID | null;
  scheduledAt: string;
  /** Length in minutes. Optional only because rows cached before the
   *  column existed lack it — read via `appointmentMinutes()`. */
  durationMinutes?: number;
  /** Shared by the sessions of one repeat booking; null for single bookings. */
  seriesId?: UUID | null;
  /** 'walk_in' = started at the desk (Start note / walk-in), not booked ahead. */
  source?: 'booking' | 'walk_in';
  status: AppointmentStatus;
  requestId: UUID | null;
  visitId: UUID | null;
  rescheduleCount: number;
  previousScheduledAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy?: UUID | null;
  updatedBy?: UUID | null;
}

/** One approved leave day of a treating therapist (date-only: no type, no reason). Pull-only: written by the leave RPCs. */
export interface TherapistLeaveDay {
  id: UUID;
  clinicId: UUID;
  therapistId: UUID;
  requestId: UUID | null;
  /** YYYY-MM-DD */
  leaveDate: string;
  halfDay: 'full' | 'am' | 'pm';
  /** Soft delete: shortened, cancelled or withdrawn leave. */
  deleted: boolean;
  updatedAt: string;
}

/** One closed calendar day (holiday / one-off closure). Written only via the
 *  `set_clinic_closed_dates` / `remove_clinic_closed_dates` RPCs; `removedAt`
 *  is a soft delete because the sync pull only ever sees upserts. */
export interface ClinicClosedDate {
  id: UUID;
  clinicId: UUID;
  closedDate: string; // YYYY-MM-DD
  label: string | null;
  /** Departments the closure applies to. null / absent = every department. */
  departments?: CareLocation[] | null;
  removedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What the partner actually paid the clinic (or the clinic paid the partner) for one fiscal month. */
export interface Settlement {
  id: UUID;
  clinicId: UUID;
  year: number;
  month: number;
  amountReceivedPaise: Paise;
  receivedDate: string | null;
  notes: string | null;
  updatedAt: string;
  /** Auth user who created/last touched this row. Optional: older cached rows lack the key. */
  createdBy?: UUID | null;
  updatedBy?: UUID | null;
}

/**
 * One partner-hospital payment received toward a month's settlement.
 * `Settlement` above holds a single amount/date/notes per month, which
 * doesn't match how hospitals actually pay in practice — an advance plus a
 * final tranche, or a deduction explained only in a note on that specific
 * payment. Several `SettlementPayment` rows can exist for the same
 * `[clinicId, year, month]`; the month's total received is their sum
 * (`settlementService.totalReceived`), not a single stored figure.
 */
export interface SettlementPayment {
  id: UUID;
  clinicId: UUID;
  year: number;
  month: number;
  amountReceivedPaise: Paise;
  receivedDate: string | null;
  notes: string | null;
  updatedAt: string;
  /** Auth user who created/last touched this row. Optional: older cached rows lack the key. */
  createdBy?: UUID | null;
  updatedBy?: UUID | null;
}

/** How a payment was made. UPI is India-only (FEATURES_AND_SCHEMA §0e). */
export type PayMethod = 'cash' | 'bank' | 'upi' | 'cheque' | 'other';

/** One payment made to a therapist against a month's earnings (plan 2026-12-10, part 3). Soft-deleted. */
export interface TherapistPayPayment {
  id: UUID;
  clinicId: UUID;
  therapistId: UUID;
  year: number;
  month: number;
  amountPaise: Paise;
  paidDate: string | null;
  notes: string | null;
  /** Optional (older payments have neither). */
  method?: PayMethod | null;
  reference?: string | null;
  deleted: boolean;
  updatedAt: string;
  createdBy?: UUID | null;
  updatedBy?: UUID | null;
}

export type EnrollmentStatus = 'active' | 'completed' | 'discharged';

/**
 * Episode-of-care tracking for a patient's participation in a given module.
 * Core Assessment's Initial/Follow-up note-mode split depends on this: the
 * first consultation note under an active enrollment is Initial, every
 * later one in the same enrollment is Follow-up. `moduleType` matches the
 * live `patient_module_enrollments.module_type` column name and its CHECK
 * constraint's allowed values (see docs/CORE-ASSESSMENT-PORT-PLAN.md §3) —
 * not an FK to a modules table. Only 'consultation_notes' is written by any
 * client code today; the other five values are schema-permitted but unused.
 */
export type EpisodeCareSetting = 'clinic' | 'home' | 'rehab';

export type ProgressReviewCadence = { visits: number | null; days: number | null } | 'off';

export const DEFAULT_PROGRESS_CADENCE: { visits: number; days: number } = {
  visits: 6,
  days: 14,
};

export interface PatientModuleEnrollment {
  id: UUID;
  clinicId: UUID;
  patientId: UUID;
  moduleType:
    | 'gut_screening'
    | 'return_to_sport'
    | 'scoliosis_screening'
    | 'face_scale'
    | 'facial_palsy'
    | 'consultation_notes';
  status: EnrollmentStatus;
  enrolledAt: string;
  updatedAt: string;
  createdBy?: UUID | null;
  updatedBy?: UUID | null;
  /** Episode care setting (default 'clinic' when null/absent). */
  careSetting?: EpisodeCareSetting | null;
  /** Progress-review cadence ({visits, days} or 'off'; null/absent = default 6 sessions / 14 days). */
  progressEvery?: ProgressReviewCadence | null;
}

export type PlanTier = 'lite' | 'solo' | 'clinic' | 'clinic_plus';
export type PlanStatus = 'active' | 'past_due' | 'read_only';

/**
 * Mirrors the `clinic_plans` table (tier-based subscriptions plan, Phase 0):
 * one row per clinic, keyed by `clinicId` (not `id` — there is no surrogate
 * id column). Written only by `service_role`; the client never writes this,
 * so it isn't part of `CLIENT_WRITABLE_TABLES`/`ALL_SYNCED_TABLES` — see
 * `useEntitlements()` for how it's read.
 */
export interface ClinicPlan {
  clinicId: UUID;
  planTier: PlanTier;
  status: PlanStatus;
  /** Logins that are not front desk (admin, therapist, manager). */
  maxMembers: number;
  /** null = unlimited */
  visitCapPerMonth: number | null;
  /** Active therapists, with or without a login. Missing on a plan cached before the column existed: no client limit
   *  then (the server is the authority). */
  maxTherapists?: number | null;
  /** Front desk logins; null = unlimited. Missing on an older cached plan, read the same way. */
  maxFrontDesk?: number | null;
  updatedAt: string;
}

export type ConsultationNoteStatus = 'draft' | 'completed' | 'archived';
/**
 * 'initial'/'followup' are the heavy Core Assessment editor's two episode
 * stages (see domain/coreAssessment.ts); 'session' is the light per-visit
 * SOAP note (domain/sessionNote.ts). This field does double duty — episode
 * stage AND payload shape collapse onto one column. That's lossless today
 * (each value maps to exactly one shape and one stage), but would stop
 * being lossless if a future light-note variant needed a different stage
 * semantic. Anywhere this is read off a stored row, treat `null` (legacy
 * rows predate this field) as
 * 'initial'/'followup' territory, never as 'session' — see
 * NoteEditorPage.tsx's `?? 'initial'` default.
 */
export type NoteMode = 'initial' | 'followup' | 'session';

/**
 * Structured clinical note, distinct from a visit's free-text treatment
 * notes. Carries sign-off status and an authorized session count so a
 * course of treatment can be tracked independent of billing. One note
 * documents one visit (visitId nullable only until a visit is picked).
 *
 * `assessmentPayload` carries the Core Assessment handoff v1.3 structured
 * JSON (see `domain/coreAssessment.ts`) when this note is a Core Assessment;
 * null for a plain free-text note. The four scalar fields alongside it are a
 * derived, queryable projection of that payload — written by the same save
 * that writes the payload, never authored independently — so outcome-
 * tracking trend queries are an indexed query instead of loading every note
 * and JSON.parsing each one.
 */
export interface ConsultationNote {
  id: UUID;
  clinicId: UUID;
  patientId: UUID;
  therapistId: UUID;
  visitId: UUID | null;
  /** Appointment / walk-in the note was started from before a visit existed. */
  appointmentId?: UUID | null;
  enrollmentId: UUID | null;
  authorizedSessionCount: number | null;
  notesText: string | null;
  assessmentPayload: Record<string, unknown> | null;
  noteMode: NoteMode | null;
  nrsScore: number | null;
  psfsMean: number | null;
  redFlagCount: number;
  status: ConsultationNoteStatus;
  /** Set while a completed note is reopened for editing; null/omitted means locked. */
  reopenedAt?: string | null;
  /** Server-stamped when content of a completed note is changed after completion. */
  editedAfterCompletionAt?: string | null;
  updatedAt: string;
  /** Auth user who created/last touched this row. Optional: older cached rows lack the key. */
  createdBy?: UUID | null;
  updatedBy?: UUID | null;
  /** The therapist's edits to the patient's Visit Summary (see `PatientSummaryEdits`). Kept apart from the clinical
   *  record so it stays editable after the note is completed. Sent to the server only when set. */
  patientSummary?: Record<string, unknown> | null;
}

/** One department's booking hours; any field left out follows OP. Stored in `clinics.department_hours`. */
export interface DepartmentHoursOverride {
  startHour?: number;
  endHour?: number;
  /** Real open intervals per weekday (lunch break), same shape as a therapist's working hours. */
  operating?: WorkingHours | null;
  closedWeekdays?: number[];
  slotMinutes?: number;
  startStepMinutes?: number | null;
}
