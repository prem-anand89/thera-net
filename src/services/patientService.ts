import type { Patient, MrnoSource, UUID } from '@/domain/types';
import type { Repos } from '@/repositories/types';
import { getSupabase } from '@/lib/supabase';
import { formatWalkInMrno, maxWalkInSeq } from '@/domain/walkInMrno';
import { toLocalDateStr } from '@/domain/schedule';
import { ageFromDateOfBirth, localDateStr, type AthleteProfile } from '@/domain/athleteProfile';

export interface NewPatientInput {
  clinicId: UUID;
  mrno?: string;
  name: string;
  age?: number | null;
  /** YYYY-MM-DD; when set, `age` is worked out from it. */
  dateOfBirth?: string | null;
  athleteProfile?: AthleteProfile | null;
  sex?: 'M' | 'F' | 'Other' | null;
  phone?: string | null;
  email?: string | null;
  altPhone?: string | null;
  address?: string | null;
  primaryCondition?: string | null;
  referringSourceId?: UUID | null;
  referringSourceDetail?: string | null;
  /** The registered patient who referred this one (word-of-mouth sources). */
  referredByPatientId?: UUID | null;
}

export interface UpdatePatientInput {
  mrno?: string;
  name?: string;
  age?: number | null;
  /** YYYY-MM-DD; null clears; omitted leaves it. */
  dateOfBirth?: string | null;
  /** The whole profile; null clears; omitted leaves it. */
  athleteProfile?: AthleteProfile | null;
  sex?: 'M' | 'F' | 'Other' | null;
  phone?: string | null;
  email?: string | null;
  altPhone?: string | null;
  address?: string | null;
  primaryCondition?: string | null;
  referringSourceId?: UUID | null;
  referringSourceDetail?: string | null;
  /** A patient id links; null clears an existing link; omitted leaves it as is. */
  referredByPatientId?: UUID | null;
}

/**
 * Age and date of birth after an update. A date of birth sets `age` (so screens that read `age` stay right); clearing
 * it keeps the typed age. The date-of-birth key is left off the row unless it is set or being cleared.
 */
function datedAge(
  patient: Patient,
  patch: UpdatePatientInput
): { age: number | null; dateOfBirth?: string | null } {
  const dob = patch.dateOfBirth !== undefined ? patch.dateOfBirth || null : patient.dateOfBirth ?? null;
  const typed = patch.age !== undefined ? patch.age : patient.age;
  const age = ageFromDateOfBirth(dob, localDateStr()) ?? typed;
  if (dob) return { age, dateOfBirth: dob };
  return patient.dateOfBirth ? { age, dateOfBirth: null } : { age };
}

/**
 * MRNO policy (confirmed with user): normally the hospital issues the MRNO
 * and it is typed in; walk-ins without a hospital registration get an
 * app-generated one, visibly prefixed so the two never collide. The prefix
 * itself is a per-clinic Setup preference (defaults to 'W').
 *
 * Format: {prefix}{YY}-{seq}, e.g. W26-0001 — sequential per clinic per
 * calendar year, not the effectively-unguessable date+random suffix this
 * used to be. Reset each January (new YY means the pattern below no longer
 * matches last year's rows, so the scan starts back at 1); the sequence is
 * zero-padded to 4 digits and auto-widens past 9999 for a clinic large
 * enough to need it — padStart is a no-op once the number is already
 * longer than the pad width, so no separate "large clinic" setting exists
 * or is needed for that.
 */

/** Asks the server for the next walk-in ID. Null when offline or the call fails (the caller mints locally). */
async function reserveWalkInMrno(clinicId: UUID, prefix: string, yy: string): Promise<string | null> {
  try {
    const supabase = getSupabase();
    if (!supabase || typeof navigator === 'undefined' || !navigator.onLine) return null;
    const { data, error } = await supabase.rpc('reserve_walk_in_mrno', { p_clinic_id: clinicId, p_prefix: prefix, p_yy: yy });
    if (error || typeof data !== 'string') return null;
    return data;
  } catch {
    return null;
  }
}

export function createPatientService(repos: Repos) {
  return {
    async create(input: NewPatientInput): Promise<Patient> {
      const manual = input.mrno?.trim();
      let mrno: string;
      let mrnoSource: MrnoSource;
      if (manual) {
        const existing = await repos.patients.getByMrno(input.clinicId, manual);
        if (existing) throw new Error(`Patient ID ${manual} already exists (${existing.name}).`);
        mrno = manual;
        mrnoSource = 'hospital';
      } else {
        const clinic = await repos.clinics.get(input.clinicId);
        const prefix = clinic?.walkInMrnoPrefix?.trim() || 'W';
        const yy = String(new Date().getFullYear()).slice(2);
        // Online: the server hands out the number (a persistent per-clinic
        // counter), so two devices cannot mint the same one. Offline or on any
        // failure: mint from the local list as before; if two offline devices
        // collide, the sync engine re-issues the later one on push.
        const reserved = await reserveWalkInMrno(input.clinicId, prefix, yy);
        if (reserved && !(await repos.patients.getByMrno(input.clinicId, reserved))) {
          mrno = reserved;
        } else {
          // Includes hidden patients (repos.patients.list does) so a hidden
          // duplicate never frees up its number for reuse.
          const existingMrnos = (await repos.patients.list(input.clinicId)).map((p) => p.mrno);
          let seq = maxWalkInSeq(existingMrnos, prefix, yy) + 1;
          do {
            mrno = formatWalkInMrno(prefix, yy, seq);
            seq += 1;
          } while (await repos.patients.getByMrno(input.clinicId, mrno));
        }
        mrnoSource = 'auto';
      }

      const patient: Patient = {
        id: crypto.randomUUID(),
        clinicId: input.clinicId,
        mrno,
        mrnoSource,
        name: input.name.trim(),
        age: ageFromDateOfBirth(input.dateOfBirth, localDateStr()) ?? input.age ?? null,
        // Left off the row when unset (as referredByPatientId below).
        ...(input.dateOfBirth ? { dateOfBirth: input.dateOfBirth } : {}),
        ...(input.athleteProfile ? { athleteProfile: input.athleteProfile } : {}),
        sex: input.sex ?? null,
        phone: input.phone?.trim() || null,
        email: input.email?.trim() || null,
        altPhone: input.altPhone?.trim() || null,
        address: input.address?.trim() || null,
        primaryCondition: input.primaryCondition?.trim() || null,
        referringSourceId: input.referringSourceId ?? null,
        referringSourceDetail: input.referringSourceDetail?.trim() || null,
        // Left off the row when unset: a write that names the column before a database has it is rejected.
        ...(input.referredByPatientId ? { referredByPatientId: input.referredByPatientId } : {}),
        deletedAt: null,
        updatedAt: new Date().toISOString(),
      };
      await repos.patients.put(patient);
      return patient;
    },

    /**
     * Correct details entered wrong or left blank on a rushed first visit.
     * Read-merge-put like hide/restore, so it works fully offline. MRNO
     * uniqueness is re-checked (excluding this patient) if it's changing;
     * mrnoSource is left untouched — it records how the patient was
     * originally registered, not what the MRNO reads today.
     */
    async update(id: UUID, patch: UpdatePatientInput): Promise<Patient> {
      const patient = await repos.patients.get(id);
      if (!patient) throw new Error('Patient not found');

      let mrno = patient.mrno;
      if (patch.mrno !== undefined) {
        const trimmed = patch.mrno.trim();
        if (!trimmed) throw new Error('Patient ID cannot be empty.');
        if (trimmed !== patient.mrno) {
          const existing = await repos.patients.getByMrno(patient.clinicId, trimmed);
          if (existing && existing.id !== id) {
            throw new Error(`Patient ID ${trimmed} already exists (${existing.name}).`);
          }
          mrno = trimmed;
        }
      }

      // Referrer link: a patient id links, null clears, omitted leaves it. Never the patient themselves; a referrer
      // from another clinic is refused here as well as by the database trigger. One not on this device yet is allowed.
      let referredByPatientId = patient.referredByPatientId ?? null;
      if (patch.referredByPatientId !== undefined) {
        const next = patch.referredByPatientId || null;
        if (next === id) throw new Error('A patient cannot be their own referrer.');
        if (next) {
          const referrer = await repos.patients.get(next);
          if (referrer && referrer.clinicId !== patient.clinicId) {
            throw new Error('The referring patient must belong to this clinic.');
          }
        }
        referredByPatientId = next;
      }

      const { referredByPatientId: _previousLink, ...patientRest } = patient;
      void _previousLink;
      const updated: Patient = {
        ...patientRest,
        // On the row only when linked, or null when an earlier link is being cleared (so the clear reaches the server).
        ...(referredByPatientId
          ? { referredByPatientId }
          : patient.referredByPatientId
            ? { referredByPatientId: null }
            : {}),
        mrno,
        name: patch.name !== undefined ? patch.name.trim() : patient.name,
        ...datedAge(patient, patch),
        ...(patch.athleteProfile !== undefined
          ? patch.athleteProfile || patient.athleteProfile
            ? { athleteProfile: patch.athleteProfile ?? null }
            : {}
          : {}),
        sex: patch.sex !== undefined ? patch.sex : patient.sex,
        phone: patch.phone !== undefined ? patch.phone?.trim() || null : patient.phone,
        email: patch.email !== undefined ? patch.email?.trim() || null : patient.email ?? null,
        altPhone: patch.altPhone !== undefined ? patch.altPhone?.trim() || null : patient.altPhone ?? null,
        address: patch.address !== undefined ? patch.address?.trim() || null : patient.address ?? null,
        primaryCondition:
          patch.primaryCondition !== undefined
            ? patch.primaryCondition?.trim() || null
            : patient.primaryCondition,
        referringSourceId:
          patch.referringSourceId !== undefined ? patch.referringSourceId : patient.referringSourceId,
        referringSourceDetail:
          patch.referringSourceDetail !== undefined
            ? patch.referringSourceDetail?.trim() || null
            : patient.referringSourceDetail,
        updatedAt: new Date().toISOString(),
      };
      await repos.patients.put(updated);
      return updated;
    },

    /**
     * Sets, changes or (with null) dismisses the patient's follow-up review. A target date, not a held slot; one
     * per patient. Allowed for any clinic member and on any patient, and never touches billing. `setOn` (today) is
     * what a later visit or appointment is measured against to know it was fulfilled (domain/followUp.ts).
     */
    async setFollowUp(
      id: UUID,
      input: { on: string; note?: string | null; therapistId?: UUID | null } | null,
      today: string = toLocalDateStr(new Date())
    ): Promise<Patient> {
      const patient = await repos.patients.get(id);
      if (!patient) throw new Error('Patient not found');
      let fields: Pick<Patient, 'followUpOn' | 'followUpNote' | 'followUpTherapistId' | 'followUpSetOn'>;
      if (!input) {
        fields = { followUpOn: null, followUpNote: null, followUpTherapistId: null, followUpSetOn: null };
      } else {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.on)) throw new Error('Pick a date for the follow-up.');
        if (input.on < today) throw new Error('Pick today or a later date for the follow-up.');
        const note = input.note?.trim() || null;
        if (note && note.length > 200) throw new Error('Keep the follow-up note under 200 characters.');
        fields = {
          followUpOn: input.on,
          followUpNote: note,
          followUpTherapistId: input.therapistId ?? null,
          followUpSetOn: today,
        };
      }
      const updated: Patient = { ...patient, ...fields, updatedAt: new Date().toISOString() };
      await repos.patients.put(updated);
      return updated;
    },

    /**
     * Hide (soft delete): the default remediation for duplicates/mistakes.
     * A normal outboxed update, so it propagates to every device — unlike a
     * hard delete, which the sync engine cannot propagate. Visits keep
     * resolving the patient's name; only search/pickers stop showing them.
     */
    async hide(id: UUID): Promise<void> {
      const patient = await repos.patients.get(id);
      if (!patient) throw new Error('Patient not found');
      await repos.patients.put({
        ...patient,
        deletedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    },

    async restore(id: UUID): Promise<void> {
      const patient = await repos.patients.get(id);
      if (!patient) throw new Error('Patient not found');
      await repos.patients.put({
        ...patient,
        deletedAt: null,
        updatedAt: new Date().toISOString(),
      });
    },

    /**
     * Permanent delete, zero-visit patients only — enforced server-side by
     * the hard_delete_patient RPC. Online-only because deletes don't travel
     * through the offline outbox.
     */
    async hardDelete(id: UUID): Promise<void> {
      const supabase = getSupabase();
      if (!supabase) throw new Error('Supabase is not configured');
      if (!navigator.onLine) {
        throw new Error('Deleting permanently needs a connection — try again when online.');
      }
      const { error } = await supabase.rpc('hard_delete_patient', { p_patient_id: id });
      if (error) throw new Error(error.message);
      await repos.patients.removeLocal(id);
    },

    /**
     * Moves a visit logged on the wrong person to the right one. The server (`move_visit_to_patient`) refuses a visit that
     * is on an invoice (void it first), part of a package or an inpatient stay, paid from an advance, or with a note
     * attached. Online-only.
     */
    async moveVisit(visitId: UUID, toPatientId: UUID): Promise<void> {
      const supabase = getSupabase();
      if (!supabase) throw new Error('Supabase is not configured');
      if (!navigator.onLine) throw new Error('Moving a visit needs a connection — try again when online.');
      const { error } = await supabase.rpc('move_visit_to_patient', { p_visit_id: visitId, p_patient_id: toPatientId });
      if (error) throw new Error(error.message);
      await repos.patients.moveVisitLocal(visitId, toPatientId);
    },

    /**
     * Deletes a patient made by mistake together with their visits (admin only, server-enforced by
     * `delete_patient_with_visits`: refused while a visit is on an invoice, or while notes or appointments still refer to
     * the patient). Returns how many visits and payments went with them. Online-only.
     */
    async deleteWithVisits(id: UUID): Promise<{ visits: number; payments: number }> {
      const supabase = getSupabase();
      if (!supabase) throw new Error('Supabase is not configured');
      if (!navigator.onLine) throw new Error('Deleting a patient needs a connection — try again when online.');
      const { data, error } = await supabase.rpc('delete_patient_with_visits', { p_patient_id: id });
      if (error) throw new Error(error.message);
      await repos.patients.removeLocalWithVisits(id);
      const r = (data ?? {}) as { visits?: number; payments?: number };
      return { visits: r.visits ?? 0, payments: r.payments ?? 0 };
    },
  };
}
