import { db } from '@/lib/db';
import { getSupabase } from '@/lib/supabase';
import type { Therapist } from '@/domain/types';

/**
 * A therapist's own signature image (owner, 2026-11-26). Printed on the clinical documents they write, and on their own
 * bills when the clinic lets partners sign (see `documentIdentity.ts`).
 *
 * Written straight to the server, never through the synced row: therapist rows sync as whole-row upserts, and an
 * admin's stale local copy would otherwise write an old signature back (the sync engine drops `signature_path` from
 * therapist upserts for that reason, as it does `working_hours`). The database only lets the therapist set their own
 * signature; an admin can only clear one (`guard_therapists_self_update`, migration 20261126100000).
 */

export class SignatureError extends Error {}

/** Uploads the file to `clinic-assets` and points the therapist's row at it. Needs a connection. */
export async function uploadTherapistSignature(therapist: Therapist, file: File): Promise<string> {
  const supabase = getSupabase();
  if (!supabase || !navigator.onLine) throw new SignatureError('Signature upload needs a connection.');
  if (!/^image\/(png|jpeg)$/.test(file.type)) throw new SignatureError('Use a PNG or JPG image.');
  const ext = file.type === 'image/png' ? 'png' : 'jpg';
  const path = `${therapist.clinicId}/therapist-signature-${therapist.id}-${Date.now()}.${ext}`;
  const { error: uploadError } = await supabase.storage.from('clinic-assets').upload(path, file, { contentType: file.type });
  if (uploadError) throw new SignatureError(`Upload failed: ${uploadError.message}`);
  await writeSignaturePath(therapist, path);
  return path;
}

/** Clears the signature (the therapist themselves, or an admin). The file stays in storage, as old photos do. */
export async function clearTherapistSignature(therapist: Therapist): Promise<void> {
  const supabase = getSupabase();
  if (!supabase || !navigator.onLine) throw new SignatureError('Removing a signature needs a connection.');
  await writeSignaturePath(therapist, null);
}

async function writeSignaturePath(therapist: Therapist, path: string | null): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) throw new SignatureError('Not connected.');
  const { data, error } = await supabase
    .from('therapists')
    .update({ signature_path: path })
    .eq('id', therapist.id)
    .select('updated_at')
    .single();
  if (error) {
    throw new SignatureError(
      /own signature/.test(error.message) ? 'Only the therapist can add their own signature.' : error.message
    );
  }
  // Local copy only — not queued for sync, so it can't race the server write above.
  const updatedAt = (data as { updated_at?: string } | null)?.updated_at ?? new Date().toISOString();
  await db.therapists.update(therapist.id, { signaturePath: path, updatedAt });
}
