import { Link } from '@tanstack/react-router';
import { leaveConflictMessage } from '@/domain/bookingMessages';
import type { Appointment } from '@/domain/types';
import { openPatientWhatsAppChat } from '@/lib/pdfShare';
import { pillSmAccent, pillSmNeutral } from '@/components/ui';
import { wallDate } from '@/features/team/attendance/attendanceTime';

/** The booked appointments on an approved therapist leave: move them (Schedule) or message the patient. */
export function LeaveMoveList({ hits, name, clinicName, zone }: { hits: Appointment[]; name: string; clinicName: string; zone: string }) {
  return (
    <div className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
      <p className="mb-1 text-xs text-[var(--muted)]">These stay booked until you move them. Nothing is cancelled for you.</p>
      <ul className="divide-y divide-[var(--border)]">
        {hits.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="text-sm text-[var(--ink)]">
              {a.patientName} · {new Date(a.scheduledAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: zone })}
            </span>
            <span className="flex gap-2">
              <Link to="/schedule" search={{ date: wallDate(a.scheduledAt, zone), appointment: a.id }} className={pillSmAccent}>
                Move
              </Link>
              {a.patientPhone && (
                <button
                  type="button"
                  className={pillSmNeutral}
                  onClick={() => openPatientWhatsAppChat(leaveConflictMessage({ patientName: a.patientName, clinicName, scheduledAt: a.scheduledAt, therapistName: name }), a.patientPhone)}
                >
                  Message
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
