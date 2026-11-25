-- ---------------------------------------------------------------------------
-- Who a printed document names and who signs it (P5 print, owner 2026-11-26).
--
-- therapists.qualification / designation  — printed in the signature block
--   ("Dheeraj Davis, MPT (Ortho)" / "Senior Physiotherapist · Reg. No. …").
--   Blank designation prints as "Physiotherapist".
-- therapists.signature_path — the therapist's own signature image, a path into
--   the existing `clinic-assets` bucket (same pattern as photo_path; the
--   bucket's policies already scope writes by clinic). Printed on the clinical
--   documents they write, and on their own bills when the clinic lets partners
--   sign. Only the therapist may set it; an admin may only clear it.
-- clinics.registration_no — the clinic's own (establishment) registration.
-- clinics.registration_print — which number prints on every document:
--   'therapist' (each therapist's own, default), 'clinic' (the clinic number
--   in place of the therapist's), 'both' (clinic number under the letterhead,
--   therapist's in the signature block).
-- clinics.invoice_signatory — 'clinic' (the authorised signatory, default) or
--   'partners' (a bill whose therapist is an admin with a signature carries
--   that partner's signature; every other bill keeps the clinic signatory).
-- ---------------------------------------------------------------------------

alter table public.therapists
  add column if not exists qualification text,
  add column if not exists designation text,
  add column if not exists signature_path text;

alter table public.clinics
  add column if not exists registration_no text,
  add column if not exists registration_print text not null default 'therapist',
  add column if not exists invoice_signatory text not null default 'clinic';

alter table public.clinics
  drop constraint if exists clinics_registration_print_check,
  add constraint clinics_registration_print_check
    check (registration_print in ('therapist', 'clinic', 'both'));

alter table public.clinics
  drop constraint if exists clinics_invoice_signatory_check,
  add constraint clinics_invoice_signatory_check
    check (invoice_signatory in ('clinic', 'partners'));

-- Same body as 20261011122000 plus the signature rule, which runs first so it
-- binds admins too: nobody can put a signature on someone else's row.
create or replace function public.guard_therapists_self_update()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if tg_op = 'UPDATE'
     and new.signature_path is not null
     and new.signature_path is distinct from old.signature_path
     and old.user_id is distinct from auth.uid() then
    raise exception 'only the therapist can set their own signature';
  end if;

  if is_clinic_admin(new.clinic_id) then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.user_id = auth.uid() then
    new.id := old.id;
    new.clinic_id := old.clinic_id;
    new.user_id := old.user_id;
    new.active := old.active;
    new.public_bookable := old.public_bookable;
    new.created_by := old.created_by;
  end if;

  return new;
end;
$function$;
