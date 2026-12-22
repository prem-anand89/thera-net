-- Review fix for 20261211110000_pay_month_lock.sql: Supabase grants EXECUTE on new public functions to anon by
-- default privileges, which "revoke ... from public" does not remove. Both functions already refuse a caller with no
-- auth.uid(), so this is hygiene: only signed-in users may call them at all.
revoke execute on function public.lock_pay_month(uuid, int, int, jsonb) from anon;
revoke execute on function public.unlock_pay_month(uuid, int, int, text) from anon;
