import type { Patient } from '@/domain/types';
import { formatAgeSex, resolveReferredBy } from './patientLine';

/** The five patient details under the title of every clinical print. */
export function PatientStrip({ patient, referredBy, therapistName }: { patient: Patient; referredBy?: string | null; therapistName?: string }) {
  return (
    <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-y border-[var(--border)] bg-[var(--paper)] px-3.5 py-2.5 text-[11px] sm:grid-cols-5 print:grid-cols-5">
      <div>
        <dt className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
          Patient
        </dt>
        <dd className="mt-0.5 font-semibold text-[var(--ink)]">{patient.name}</dd>
      </div>
      <div>
        <dt className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
          Age / sex
        </dt>
        <dd className="mt-0.5 font-semibold text-[var(--ink)]">{formatAgeSex(patient)}</dd>
      </div>
      <div>
        <dt className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
          Patient ID
        </dt>
        <dd className="mt-0.5 font-semibold tabular-nums text-[var(--ink)]">{patient.mrno}</dd>
      </div>
      <div>
        <dt className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
          Referred by
        </dt>
        <dd className="mt-0.5 font-semibold text-[var(--ink)]">{resolveReferredBy(patient, referredBy)}</dd>
      </div>
      <div>
        <dt className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
          Therapist
        </dt>
        <dd className="mt-0.5 font-semibold text-[var(--ink)]">{therapistName ?? '—'}</dd>
      </div>
    </dl>
  );
}
