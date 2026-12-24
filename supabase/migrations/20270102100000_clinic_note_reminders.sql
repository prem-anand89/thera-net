-- Settings > After a visit: which visits the app reminds therapists to write a note for.
-- 'key' (default) = first visit, return after 90 days, a new condition, a progress review due. 'every' = every visit.
-- Read only by the app (src/domain/noteReminders.ts); visits keep clinical_status = 'pending' either way.

alter table public.clinics
  add column if not exists note_reminders text not null default 'key'
    check (note_reminders in ('key', 'every'));
comment on column public.clinics.note_reminders is
  'Which visits therapists are reminded to write a note for: key (first, return, new condition, review due) or every.';
