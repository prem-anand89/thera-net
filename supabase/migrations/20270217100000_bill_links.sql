-- A private link to one bill, so "Send on WhatsApp" opens the patient's own chat (a WhatsApp link can carry text, not a file).
--
-- bill_links: one row per bill, holding what the bill printed when it was sent, its token (256 random bits, the only key to
-- it) and the day the link ends. Nobody reads or writes the table directly; the two functions below are the only way in.
--   * create_bill_link(): a member of the bill's clinic. Sending a bill again refreshes what it shows and its 30 days, and
--     keeps the link already sent. Refused for a voided or replaced bill.
--   * get_shared_bill(): anyone holding the token, for 30 days. A bill voided or replaced since is no longer shown.
-- A row goes with its bill, its patient or its clinic, and expired rows are cleared as new links are made.
--
-- No existing row is changed. Safe to run again.

create table if not exists public.bill_links (
  invoice_id uuid primary key references public.invoices (id) on delete cascade,
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  patient_id uuid references public.patients (id) on delete cascade,
  token text not null unique default public.generate_url_safe_token(),
  bill jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  sent_by uuid default auth.uid()
);
create index if not exists bill_links_clinic_idx on public.bill_links (clinic_id);
create index if not exists bill_links_patient_idx on public.bill_links (patient_id);
create index if not exists bill_links_expires_idx on public.bill_links (expires_at);
alter table public.bill_links enable row level security;
revoke all on public.bill_links from public, anon, authenticated;

-- Voided, or replaced by an amended bill: no longer the patient's current bill.
create or replace function public.bill_is_withdrawn(p_invoice_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from invoice_payments where invoice_id = p_invoice_id and status = 'void')
      or exists (select 1 from invoices where supersedes_invoice_id = p_invoice_id);
$$;
revoke all on function public.bill_is_withdrawn(uuid) from public, anon, authenticated;

create or replace function public.create_bill_link(p_invoice_id uuid, p_bill jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_inv record;
  v_link record;
begin
  select id, clinic_id, invoice_no, total_paise into v_inv from invoices where id = p_invoice_id;
  if not found or not is_clinic_member(v_inv.clinic_id) then
    raise exception 'Bill not found.';
  end if;
  if bill_is_withdrawn(p_invoice_id) then
    raise exception 'This bill was voided or replaced. Send the current bill.';
  end if;
  -- What the link shows must be this bill.
  if jsonb_typeof(p_bill) is distinct from 'object'
     or p_bill ->> 'invoiceNo' is distinct from v_inv.invoice_no
     or p_bill ->> 'totalPaise' is distinct from v_inv.total_paise::text
     or length(p_bill::text) > 200000 then
    raise exception 'The bill could not be prepared. Refresh the page and try again.';
  end if;

  delete from bill_links where expires_at < now();
  insert into bill_links (invoice_id, clinic_id, patient_id, bill, expires_at)
  values (p_invoice_id, v_inv.clinic_id,
          (select patient_id from visits where invoice_id = p_invoice_id and patient_id is not null limit 1),
          p_bill, now() + interval '30 days')
  on conflict (invoice_id) do update
    set bill = excluded.bill, expires_at = excluded.expires_at, sent_by = excluded.sent_by
  returning token, expires_at into v_link;
  return jsonb_build_object('token', v_link.token, 'expiresAt', v_link.expires_at);
end $$;
revoke all on function public.create_bill_link(uuid, jsonb) from public, anon;
grant execute on function public.create_bill_link(uuid, jsonb) to authenticated;

create or replace function public.get_shared_bill(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v record;
begin
  perform check_public_rpc_rate_limit('get_shared_bill', 30, 60);
  select l.invoice_id, l.bill, l.expires_at, c.name, c.phone into v
    from bill_links l join clinics c on c.id = l.clinic_id
   where l.token = p_token and l.expires_at > now();
  if not found then
    return jsonb_build_object('state', 'ended');
  end if;
  if bill_is_withdrawn(v.invoice_id) then
    return jsonb_build_object('state', 'withdrawn', 'clinicName', v.name, 'clinicPhone', v.phone);
  end if;
  return jsonb_build_object('state', 'open', 'bill', v.bill, 'expiresAt', v.expires_at);
end $$;
revoke all on function public.get_shared_bill(text) from public;
grant execute on function public.get_shared_bill(text) to anon, authenticated;
