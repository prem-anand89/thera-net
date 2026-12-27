-- The owner's admin page asks for the authenticator code once per sign-in on a device, not again after 12 hours (owner,
-- 27 Dec 2026). `aal2` belongs to the sign-in: another device, or signing out and in again, starts without it.
create or replace function platform_admin.assert_owner() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from platform_admin.owners where user_id = auth.uid()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'Enter your code' using errcode = '42501', hint = 'second_step';
  end if;
end $$;
