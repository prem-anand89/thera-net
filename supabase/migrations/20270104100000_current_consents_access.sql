-- current_consents ran with its owner's rights, so it skipped the clinic rule on public.consents and anyone, signed in or
-- not, could read every clinic's rows (it was empty when this was found, 2026-12-24). It now follows the reader's own
-- access (consents_select: clinic members only), and only signed-in users may read it.
alter view public.current_consents set (security_invoker = true);
revoke all on public.current_consents from public, anon, authenticated;
grant select on public.current_consents to authenticated;
