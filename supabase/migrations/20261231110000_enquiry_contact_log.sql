-- Enquiry contact log: every call or message is kept, not just the latest. The enquiry row still holds the latest
-- (last_contact_*) for the list; this table is the history behind it. Read through list_enquiry_contacts().

create table public.enquiry_contacts (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.appointment_requests(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  result text not null check (result in ('spoke', 'no_reply')),
  note text check (note is null or char_length(note) <= 2000),
  contacted_at timestamptz not null default now(),
  contacted_by uuid references auth.users(id)
);
create index enquiry_contacts_request_idx on public.enquiry_contacts (request_id, contacted_at desc);

alter table public.enquiry_contacts enable row level security;
create policy enquiry_contacts_select on public.enquiry_contacts for select to authenticated
  using (is_clinic_admin(clinic_id) or is_front_desk(clinic_id) or is_manager(clinic_id));

-- The contacts already recorded: one row per enquiry from its latest contact.
insert into public.enquiry_contacts (request_id, clinic_id, result, note, contacted_at, contacted_by)
select id, clinic_id, last_contact_result, last_contact_note, coalesce(last_contact_at, now()), last_contact_by
from public.appointment_requests where last_contact_result is not null;

create or replace function public.log_enquiry_contact(p_request_id uuid, p_result text, p_note text default null::text, p_follow_up_on date default null::date)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_req record;
  v_today date;
begin
  select r.id, r.clinic_id, r.status, c.timezone into v_req
    from appointment_requests r join clinics c on c.id = r.clinic_id
    where r.id = p_request_id for update of r;
  if not found then
    raise exception 'Enquiry not found.';
  end if;
  if not (is_clinic_admin(v_req.clinic_id) or is_front_desk(v_req.clinic_id) or is_manager(v_req.clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This enquiry is no longer open.';
  end if;
  if p_result is null or p_result not in ('spoke', 'no_reply') then
    raise exception 'Choose how the contact went.';
  end if;
  v_today := (now() at time zone v_req.timezone)::date;
  if p_follow_up_on is not null and p_follow_up_on < v_today then
    raise exception 'The follow-up date cannot be in the past.';
  end if;

  update appointment_requests set
    first_contact_at = coalesce(first_contact_at, now()),
    last_contact_result = p_result,
    last_contact_at = now(),
    last_contact_by = auth.uid(),
    last_contact_note = nullif(trim(p_note), ''),
    follow_up_on = p_follow_up_on
  where id = v_req.id;

  insert into enquiry_contacts (request_id, clinic_id, result, note, contacted_by)
  values (v_req.id, v_req.clinic_id, p_result, left(nullif(trim(p_note), ''), 2000), auth.uid());
end $function$;

create or replace function public.list_enquiry_contacts(p_request_id uuid)
returns table (id uuid, result text, note text, contacted_at timestamptz, contacted_by uuid)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_clinic uuid;
begin
  select clinic_id into v_clinic from appointment_requests where appointment_requests.id = p_request_id;
  if v_clinic is null then
    return;
  end if;
  if not (is_clinic_admin(v_clinic) or is_front_desk(v_clinic) or is_manager(v_clinic)) then
    raise exception 'Not authorized.';
  end if;
  return query
    select c.id, c.result, c.note, c.contacted_at, c.contacted_by
      from enquiry_contacts c where c.request_id = p_request_id order by c.contacted_at desc;
end $function$;

revoke all on function public.list_enquiry_contacts(uuid) from public, anon;
grant execute on function public.list_enquiry_contacts(uuid) to authenticated;
