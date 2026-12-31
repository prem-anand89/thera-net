import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos, bookingService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { useDepartment } from '@/app/DepartmentContext';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { BookSlotSheet, type BookedSlot } from '@/components/BookSlotSheet';
import { BookedStrip } from '@/components/schedule/BookedStrip';
import { AddToWaitlistSheet } from '@/components/schedule/AddToWaitlistSheet';
import { CheckInSheet } from '@/components/schedule/CheckInSheet';
import { EnquiriesList } from '@/components/schedule/EnquiriesList';
import { useEnquiryActions, useReferralSources } from '@/components/schedule/EnquiryActions';
import { usePatientDirectory } from '@/components/usePatientDirectory';
import { Pill, btnPrimary } from '@/components/ui';
import { awaitingMessage, awaitingWants, bookedAppointmentLabel, bookedNoteFor } from '@/domain/awaiting';
import { clinicCountryCode, clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { departmentHours } from '@/domain/departmentHours';
import { countNeedsAttention, enquiryKind } from '@/domain/enquiry';
import { phoneKey } from '@/domain/phoneDigits';
import { requestedSlotTime } from '@/domain/schedule';
import type { AppointmentRequest } from '@/domain/types';

/**
 * Enquiries, the full page: every open enquiry with kind filters and search, plus Booked and Closed history with paging.
 * The Workspace card stays the compact view; its "See all" opens this. Admin, front desk and manager (clinic-wide roles).
 */
export function EnquiriesPage() {
  const clinic = useClinic();
  const scope = useWorkspaceScope();
  const { department } = useDepartment();
  const today = clinicToday(clinic);
  const zone = clinicTimezone(clinic);
  const cc = clinicCountryCode(clinic);
  const allowed = scope.isClinicWideView;

  const requests = useLiveQuery(() => (allowed ? repos.appointmentRequests.listByClinic(clinic.id) : undefined), [allowed, clinic.id]);
  const appointments = useLiveQuery(() => repos.appointments.listByClinic(clinic.id), [clinic.id]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const referralSources = useReferralSources(clinic.id);
  const { patients } = usePatientDirectory(clinic.id);
  const doNotMessagePhones = useMemo(
    () => new Set(patients.filter((p) => p.doNotMessage && p.phone).map((p) => phoneKey(p.phone, cc))),
    [patients, cc]
  );
  const activeTherapists = useMemo(() => (therapists ?? []).filter((t) => t.active !== false), [therapists]);
  const nameById = useMemo(() => new Map((therapists ?? []).map((t) => [t.id, t.name])), [therapists]);

  const [confirming, setConfirming] = useState<AppointmentRequest | null>(null);
  const [booked, setBooked] = useState<BookedSlot | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [checkingIn, setCheckingIn] = useState<AppointmentRequest | null>(null);
  const messageEnquiry = (r: AppointmentRequest) =>
    bookingService.sendText(awaitingMessage({ patientName: r.name, clinicName: clinic.name, kind: enquiryKind(r), missedCall: r.lastContactResult === 'no_reply' }), r.phone);
  const canMessageEnquiry = (r: AppointmentRequest) => !doNotMessagePhones.has(phoneKey(r.phone, cc));
  const actions = useEnquiryActions({ today, zone, therapists: activeTherapists, onBook: setConfirming, onMessage: messageEnquiry, canMessage: canMessageEnquiry, bookedNoteFor: (r) => bookedNoteFor(r, appointments ?? [], new Date(), zone, cc) });

  if (!allowed) {
    return <p className="text-sm text-[var(--muted)]">Enquiries are for the front desk, managers and admins.</p>;
  }
  const all = requests ?? [];
  const pending = all.filter((r) => r.status === 'pending');
  const attention = countNeedsAttention(pending, today);
  const slotMinutes = departmentHours(clinic, department).slotMinutes;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-lg font-semibold text-[var(--ink)]">Enquiries</h1>
          {attention > 0 && <Pill tone="amber">{attention} need attention</Pill>}
        </div>
        <button type="button" className={btnPrimary} onClick={() => setAddOpen(true)}>
          + Enquiry
        </button>
      </header>

      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5">
        <EnquiriesList
          full
          requests={all}
          today={today}
          zone={zone}
          countryCode={cc}
          limit={Number.MAX_SAFE_INTEGER}
          therapistNameFor={(id) => (id ? nameById.get(id) ?? null : null)}
          sourceNameFor={referralSources.nameFor}
          onBook={actions.bookRequest}
          onUpdate={actions.updateRequest}
          onHistory={actions.historyRequest}
          onReopen={actions.reopenRequest}
          onMessage={messageEnquiry}
          canMessage={canMessageEnquiry}
          bookedNoteFor={(r) => bookedNoteFor(r, appointments ?? [], new Date(), zone, cc)}
          appointmentLabelFor={(r) => bookedAppointmentLabel(r, appointments ?? [], zone)}
          onSeeAll={() => {}}
        />
      </div>

      {booked && (
        <BookedStrip
          booked={booked}
          clinicName={clinic.name}
          clinicAddress={clinic.address}
          therapist={therapists?.find((t) => t.id === booked.therapistId)}
          onDismiss={() => setBooked(null)}
        />
      )}
      <BookSlotSheet
        isOpen={confirming !== null}
        onClose={() => setConfirming(null)}
        appointments={appointments ?? []}
        prefilledDate={confirming?.preferredDate && confirming.preferredDate >= today ? confirming.preferredDate : undefined}
        prefilledTherapistId={confirming?.preferredTherapistId ?? undefined}
        prefilledTime={confirming ? requestedSlotTime(confirming, appointments ?? [], today, slotMinutes) ?? undefined : undefined}
        prefilledPatientName={confirming?.name}
        prefilledPatientPhone={confirming?.phone}
        requestId={confirming?.id}
        requestNotes={confirming?.notes ?? undefined}
        requestPreferredTimeText={confirming?.preferredTimeText ?? undefined}
        requestAsked={confirming ? awaitingWants(confirming, today) : undefined}
        onBooked={(result) => setBooked(result)}
      />
      {actions.sheets}
      <AddToWaitlistSheet
        open={addOpen}
        clinicId={clinic.id}
        today={today}
        zone={zone}
        countryCode={cc}
        therapists={activeTherapists}
        pending={pending}
        appointments={appointments ?? []}
        sources={referralSources.active}
        onClose={() => setAddOpen(false)}
        onNext={(enquiry, step) => (step === 'book' ? setConfirming(enquiry) : setCheckingIn(enquiry))}
      />
      <CheckInSheet open={checkingIn !== null} clinicId={clinic.id} therapists={activeTherapists} enquiry={checkingIn} countryCode={cc} onClose={() => setCheckingIn(null)} />
    </div>
  );
}
