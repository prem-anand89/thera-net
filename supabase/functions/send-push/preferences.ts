// Which push alerts a person can switch off, and which push kinds belong to which switch.
// Dependency-free on purpose: the send-push edge function and the app's settings screen
// both import this one file, so the mapping cannot drift between them.

export type PushCategory = 'booking_request' | 'appointment_changes' | 'low_rating_feedback' | 'hep_high_pain' | 'payslip' | 'leave' | 'attendance' | 'hide_patient_names';

export const PUSH_CATEGORIES: readonly PushCategory[] = [
  'booking_request',
  'appointment_changes',
  'low_rating_feedback',
  'hep_high_pain',
  'payslip',
  'leave',
  'attendance',
  'hide_patient_names',
];

/** What a person gets with no stored choice. Alerts are on by default; hiding names is off. */
export const PUSH_CATEGORY_DEFAULT: Record<PushCategory, boolean> = {
  booking_request: true,
  appointment_changes: true,
  low_rating_feedback: true,
  hep_high_pain: true,
  payslip: true,
  leave: true,
  attendance: true,
  hide_patient_names: false,
};

/** Every push kind send-push can send, and the switch that controls it. Keep in step with PushKind (templates.ts). */
export const PUSH_CATEGORY_BY_KIND = {
  appointment_confirmed: 'appointment_changes',
  appointment_rescheduled: 'appointment_changes',
  appointment_cancelled: 'appointment_changes',
  appointment_reassigned: 'appointment_changes',
  booking_request: 'booking_request',
  overnight_requests: 'booking_request',
  low_rating_feedback: 'low_rating_feedback',
  hep_high_pain: 'hep_high_pain',
  payslip_request: 'payslip',
  payslip_decision: 'payslip',
  leave_request: 'leave',
  leave_decision: 'leave',
  clock_out_reminder: 'attendance',
} as const satisfies Record<string, PushCategory>;

export const PUSH_CATEGORY_COPY: Record<PushCategory, { label: string; description: string }> = {
  booking_request: {
    label: 'New booking requests',
    description: 'When a patient asks for an appointment through your booking page.',
  },
  appointment_changes: {
    label: 'Changes to my appointments',
    description: 'When one of your appointments is confirmed, rescheduled, cancelled or moved to someone else.',
  },
  low_rating_feedback: {
    label: 'Low-rated feedback',
    description: 'When a patient rates their visit 2 stars or lower.',
  },
  hep_high_pain: {
    label: 'Patient exercise alerts',
    description: 'When a patient reports pain of 7 or more after their home exercises.',
  },
  payslip: {
    label: 'Payslip requests and replies',
    description: 'Admins: when a therapist asks for a payslip. Therapists: when their request is issued or declined.',
  },
  leave: {
    label: 'Leave requests and replies',
    description: 'Admins and managers: when someone asks for leave. Everyone else: when their leave is approved, not approved or cancelled.',
  },
  attendance: {
    label: 'Clock-out reminders',
    description: 'When your shift has ended and you are still clocked in.',
  },
  hide_patient_names: {
    label: 'Hide patient names in notifications',
    description: 'Notifications show the time but not the patient name, so nothing shows on a locked screen.',
  },
};

/** The switches that apply to a person. Everyone linked to a therapist profile gets appointment alerts, whatever their role. */
export function pushCategoriesFor(role: string, hasTherapistProfile: boolean): PushCategory[] {
  const out: PushCategory[] = [];
  if (role === 'admin' || role === 'front_desk') out.push('booking_request');
  if (hasTherapistProfile) out.push('appointment_changes');
  if (role === 'admin') out.push('low_rating_feedback');
  // HEP pain alerts go to the prescribing therapist (found through their linked therapist profile), or to the admins
  // when there is none. So admins and linked therapists get the switch; front desk never does (HEP is clinical only).
  if (role === 'admin' || (role === 'therapist' && hasTherapistProfile)) out.push('hep_high_pain');
  // Payslip requests go to admins; the reply goes to the linked therapist.
  if (role === 'admin' || hasTherapistProfile) out.push('payslip');
  // Leave requests go to admins and managers; the outcome goes to the person it belongs to (a linked therapist).
  if (role === 'admin' || role === 'manager' || hasTherapistProfile) out.push('leave');
  // Anyone who receives an alert naming a patient can choose to keep the name off their lock screen.
  const namesPatients = out.length > 0;
  // The clock-out reminder goes to whoever is still clocked in, so every login has the switch (it names no patient),
  // except a therapist login with no linked profile: it has no team record to clock in with.
  if (role !== 'therapist' || hasTherapistProfile) out.push('attendance');
  if (namesPatients) out.push('hide_patient_names');
  return out;
}

/** Drops anyone who switched this alert off. Everyone is on by default, so only explicit "off" rows are passed in. */
export function withoutOptedOut(userIds: readonly string[], optedOutUserIds: readonly string[]): string[] {
  const off = new Set(optedOutUserIds);
  return userIds.filter((id) => !off.has(id));
}
