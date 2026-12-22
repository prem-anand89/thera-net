-- ---------------------------------------------------------------------------
-- Sports Step 0: optional date of birth and the athlete profile on the patient
-- (docs/superpowers/plans/2026-12-09-sports-acl-spec.md §5).
--
-- * patients.date_of_birth: optional. The app shows age from it when recorded,
--   else the typed `age` (kept for patients without one, and still written on
--   every save so older screens and invoice snapshots stay right).
-- * patients.athlete_profile: one typed object per patient, shared by every
--   episode. Keys are camelCase (jsonb keys are not case-converted by the app).
--   The check function below is the type: sport (1-60 chars) and level are
--   required; every other key is optional and range-checked; unknown keys are
--   refused so the object cannot drift into loose jsonb.
-- * Any clinic member may already write patients (patients_all), so the front
--   desk can set sport / level / position with no policy change.
-- Idempotent.
-- ---------------------------------------------------------------------------

alter table public.patients
  add column if not exists date_of_birth date,
  add column if not exists athlete_profile jsonb;

alter table public.patients drop constraint if exists patients_date_of_birth_range;
alter table public.patients
  add constraint patients_date_of_birth_range
  check (date_of_birth is null or date_of_birth >= date '1875-01-01');

create or replace function public.athlete_profile_is_valid(p jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  -- coalesce: a missing key makes the expression NULL, and a CHECK treats NULL as a pass.
  select p is null or coalesce((
    jsonb_typeof(p) = 'object'
    and pg_column_size(p) <= 2048
    -- only known keys
    and not exists (
      select 1 from jsonb_object_keys(p) k
      where k not in ('sport', 'level', 'position', 'seasonPhase', 'legDominance', 'targetEvent',
                      'shankLengthCm', 'sessionsPerWeek', 'hoursPerWeek', 'matchesPerMonth')
    )
    -- required
    and jsonb_typeof(p -> 'sport') = 'string'
    and char_length(btrim(p ->> 'sport')) between 1 and 60
    and (p ->> 'level') in ('recreational', 'club', 'state', 'national', 'professional')
    -- optional
    and (not p ? 'position'
         or (jsonb_typeof(p -> 'position') = 'string' and char_length(p ->> 'position') <= 60))
    and (not p ? 'seasonPhase'
         or (p ->> 'seasonPhase') in ('off_season', 'pre_season', 'in_season', 'post_season'))
    and (not p ? 'legDominance' or (p ->> 'legDominance') in ('right', 'left', 'both'))
    and (not p ? 'targetEvent'
         or (jsonb_typeof(p -> 'targetEvent') = 'object'
             and jsonb_typeof(p -> 'targetEvent' -> 'name') = 'string'
             and char_length(p -> 'targetEvent' ->> 'name') between 1 and 80
             and (not (p -> 'targetEvent') ? 'date'
                  or (p -> 'targetEvent' ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$')))
    and (not p ? 'shankLengthCm'
         or (jsonb_typeof(p -> 'shankLengthCm') = 'number'
             and (p ->> 'shankLengthCm')::numeric between 15 and 80))
    and (not p ? 'sessionsPerWeek'
         or (jsonb_typeof(p -> 'sessionsPerWeek') = 'number'
             and (p ->> 'sessionsPerWeek')::numeric between 0 and 28))
    and (not p ? 'hoursPerWeek'
         or (jsonb_typeof(p -> 'hoursPerWeek') = 'number'
             and (p ->> 'hoursPerWeek')::numeric between 0 and 80))
    and (not p ? 'matchesPerMonth'
         or (jsonb_typeof(p -> 'matchesPerMonth') = 'number'
             and (p ->> 'matchesPerMonth')::numeric between 0 and 60))
  ), false);
$$;

alter table public.patients drop constraint if exists patients_athlete_profile_valid;
alter table public.patients
  add constraint patients_athlete_profile_valid
  check (public.athlete_profile_is_valid(athlete_profile));
