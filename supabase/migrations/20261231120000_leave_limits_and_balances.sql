-- Yearly leave limits and balances. Calendar year. Casual / sick / earned have a yearly number per clinic (0 = not
-- tracked); a person who joined mid-year gets a prorated share (rounded to half a day). Comp-off and unpaid are not capped.
-- A request for more than is left is refused (own request, desk request, edit); an admin or manager logging leave is not.

create table public.clinic_leave_limits (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  casual numeric(5,1) not null default 12 check (casual between 0 and 366),
  sick numeric(5,1) not null default 6 check (sick between 0 and 366),
  earned numeric(5,1) not null default 0 check (earned between 0 and 366),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
alter table public.clinic_leave_limits enable row level security;
-- No policies: read and written only through the functions below.

-- The core: one row per person and tracked type, for a calendar year. `used` is approved days, `pending` is waiting days.
create or replace function public.leave_balance_rows(p_clinic uuid, p_year int, p_therapist uuid, p_staff uuid, p_exclude uuid default null)
returns table (therapist_id uuid, staff_id uuid, leave_type text, entitled numeric, used numeric, pending numeric)
language sql
stable
security definer
set search_path to 'public'
as $$
  with lim as (
    select coalesce(l.casual, 12) as casual, coalesce(l.sick, 6) as sick, coalesce(l.earned, 0) as earned
      from (select 1) x left join public.clinic_leave_limits l on l.clinic_id = p_clinic
  ),
  people as (
    select t.id as th, null::uuid as st, t.joined_date as jd
      from public.therapists t
     where t.clinic_id = p_clinic and t.active and ((p_therapist is null and p_staff is null) or t.id = p_therapist)
    union all
    select null::uuid, s.id, s.joined_date
      from public.clinic_staff s
     where s.clinic_id = p_clinic and s.active and not s.deleted and ((p_therapist is null and p_staff is null) or s.id = p_staff)
  ),
  types as (
    select 'casual'::text as lt, lim.casual as cap from lim
    union all select 'sick', lim.sick from lim
    union all select 'earned', lim.earned from lim
  ),
  base as (
    select p.th, p.st, ty.lt,
           round(ty.cap * (case when p.jd is null or p.jd < make_date(p_year, 1, 1) then 1.0
                                when p.jd > make_date(p_year, 12, 31) then 0.0
                                else (13 - extract(month from p.jd)) / 12.0 end) * 2) / 2 as ent
      from people p cross join types ty
     where ty.cap > 0
  )
  select b.th, b.st, b.lt, b.ent,
         coalesce((select sum(case when e->>'part' = 'full' then 1 else 0.5 end)
                     from public.leave_requests lr, jsonb_array_elements(lr.day_list) e
                    where lr.clinic_id = p_clinic and lr.status = 'approved' and lr.leave_type = b.lt
                      and lr.therapist_id is not distinct from b.th and lr.staff_id is not distinct from b.st
                      and (p_exclude is null or lr.id <> p_exclude)
                      and extract(year from (e->>'date')::date) = p_year), 0),
         coalesce((select sum(case when e->>'part' = 'full' then 1 else 0.5 end)
                     from public.leave_requests lr, jsonb_array_elements(lr.day_list) e
                    where lr.clinic_id = p_clinic and lr.status = 'pending' and lr.leave_type = b.lt
                      and lr.therapist_id is not distinct from b.th and lr.staff_id is not distinct from b.st
                      and (p_exclude is null or lr.id <> p_exclude)
                      and extract(year from (e->>'date')::date) = p_year), 0)
    from base b
$$;
revoke all on function public.leave_balance_rows(uuid, int, uuid, uuid, uuid) from public, anon, authenticated;

-- Refuses a request for more days of a tracked type than are left in any calendar year it touches.
create or replace function public.leave_enforce_balance(p_clinic uuid, p_therapist uuid, p_staff uuid, p_type text, p_days jsonb, p_exclude uuid)
returns void
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_year int; v_need numeric; r record; v_left numeric;
begin
  if p_type not in ('casual', 'sick', 'earned') then return; end if;
  for v_year, v_need in
    select extract(year from (e->>'date')::date)::int, sum(case when e->>'part' = 'full' then 1 else 0.5 end)
      from jsonb_array_elements(p_days) e group by 1
  loop
    select b.entitled, b.used, b.pending into r
      from public.leave_balance_rows(p_clinic, v_year, p_therapist, p_staff, p_exclude) b
     where b.leave_type = p_type limit 1;
    if found then
      v_left := greatest(r.entitled - r.used - r.pending, 0);
      if v_need > v_left then
        raise exception 'Only % day(s) of % leave left in %, and this asks for %. Ask for the rest as Unpaid leave.',
          trim_scale(v_left), case p_type when 'casual' then 'casual' when 'sick' then 'sick' else 'earned' end, v_year, trim_scale(v_need);
      end if;
    end if;
  end loop;
end $function$;
revoke all on function public.leave_enforce_balance(uuid, uuid, uuid, text, jsonb, uuid) from public, anon, authenticated;

-- The clinic's yearly numbers: anyone on the team when HR is on.
create or replace function public.leave_limits_get(p_clinic uuid)
returns table (casual numeric, sick numeric, earned numeric)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic)
     or not exists (select 1 from public.clinic_members m where m.clinic_id = p_clinic and m.user_id = auth.uid()) then
    raise exception 'Not authorized.';
  end if;
  return query
    select coalesce(l.casual, 12), coalesce(l.sick, 6), coalesce(l.earned, 0)
      from (select 1) x left join public.clinic_leave_limits l on l.clinic_id = p_clinic;
end $function$;
revoke all on function public.leave_limits_get(uuid) from public, anon;
grant execute on function public.leave_limits_get(uuid) to authenticated;

create or replace function public.set_leave_limits(p_clinic uuid, p_casual numeric, p_sick numeric, p_earned numeric)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_clinic_admin(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if p_casual is null or p_sick is null or p_earned is null
     or least(p_casual, p_sick, p_earned) < 0 or greatest(p_casual, p_sick, p_earned) > 366 then
    raise exception 'Enter a number of days from 0 to 366.';
  end if;
  insert into public.clinic_leave_limits (clinic_id, casual, sick, earned, updated_by)
  values (p_clinic, round(p_casual * 2) / 2, round(p_sick * 2) / 2, round(p_earned * 2) / 2, auth.uid())
  on conflict (clinic_id) do update
    set casual = excluded.casual, sick = excluded.sick, earned = excluded.earned, updated_at = now(), updated_by = auth.uid();
end $function$;
revoke all on function public.set_leave_limits(uuid, numeric, numeric, numeric) from public, anon;
grant execute on function public.set_leave_limits(uuid, numeric, numeric, numeric) to authenticated;

-- Balances: an admin or manager sees everyone; anyone else sees only their own.
create or replace function public.leave_balances(p_clinic uuid, p_year int default null)
returns table (therapist_id uuid, staff_id uuid, leave_type text, entitled numeric, used numeric, pending numeric)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_year int; v_tz text; v_th uuid; v_st uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) then raise exception 'Not authorized.'; end if;
  select c.timezone into v_tz from public.clinics c where c.id = p_clinic;
  v_year := coalesce(p_year, extract(year from (now() at time zone coalesce(v_tz, 'UTC')))::int);
  if public.hr_can_manage(p_clinic) then
    return query select * from public.leave_balance_rows(p_clinic, v_year, null, null, null);
    return;
  end if;
  select t.id into v_th from public.therapists t where t.clinic_id = p_clinic and t.user_id = auth.uid() and t.active limit 1;
  if v_th is null then
    select s.id into v_st from public.clinic_staff s where s.clinic_id = p_clinic and s.user_id = auth.uid() and s.active and not s.deleted limit 1;
  end if;
  if v_th is null and v_st is null then return; end if;
  return query select * from public.leave_balance_rows(p_clinic, v_year, v_th, v_st, null);
end $function$;
revoke all on function public.leave_balances(uuid, int) from public, anon;
grant execute on function public.leave_balances(uuid, int) to authenticated;

-- Enforce on the three paths a person (or the desk) uses to ask: request_leave, request_leave_for, edit_leave.
do $$
declare
  r record;
  def text;
begin
  for r in
    select p.oid, p.proname,
           case p.proname
             when 'request_leave' then 'perform public.leave_enforce_balance(p_clinic, v_th, v_st, p_type, p_days, null);'
             when 'request_leave_for' then 'perform public.leave_enforce_balance(p_clinic, p_therapist, p_staff, p_type, p_days, null);'
             when 'edit_leave' then 'perform public.leave_enforce_balance(r.clinic_id, r.therapist_id, r.staff_id, p_type, p_days, r.id);'
           end as call
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname in ('request_leave', 'request_leave_for', 'edit_leave')
  loop
    def := pg_get_functiondef(r.oid);
    if position('leave_enforce_balance' in def) = 0 then
      def := regexp_replace(def, '(perform public\.leave_check_overlap\()', r.call || E'\n  \\1');
      execute def;
    end if;
  end loop;
end $$;
