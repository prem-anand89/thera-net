-- Checks for Google and Social media among the referral sources (migration 20270214100000). Rolled back: nothing is kept.
-- For a LOCAL throwaway database that does not have that migration yet; run from the repository root (\ir reads it).
-- The last statement raises on purpose, so the results come back as the error text.
begin;
create temp table res (n serial, name text, ok boolean, got text);
create temp table ids (k text primary key, id uuid not null default gen_random_uuid());
insert into ids (k) values ('plain'), ('hidden'), ('own'), ('new');
create function pg_temp.i(p text) returns uuid language sql as $$ select id from ids where k = p $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into res (name, ok, got) values (p_name, p_got is not distinct from p_want, coalesce(p_got, 'null')) $$;
create function pg_temp.names(p text) returns text language sql as $$
  select string_agg(name || case when active then '' else ' (hidden)' end, ', ' order by lower(name)) from referring_source_catalog where clinic_id = pg_temp.i(p) $$;

insert into clinics (id, name) select id, k from ids where k <> 'new';
insert into referring_source_catalog (clinic_id, name) values (pg_temp.i('plain'), 'Online'), (pg_temp.i('own'), 'google '), (pg_temp.i('own'), 'Friends');
insert into referring_source_catalog (clinic_id, name, active) values (pg_temp.i('hidden'), 'Google', false);
create temp table was as select * from referring_source_catalog;

\ir ../migrations/20270214100000_google_and_social_media_sources.sql

select pg_temp.is('both are added beside what a clinic has', pg_temp.names('plain'), 'Google, Online, Social media');
select pg_temp.is('one that a clinic hid stays hidden', pg_temp.names('hidden'), 'Google (hidden), Social media');
select pg_temp.is('one spelled another way is not doubled', pg_temp.names('own'), 'Friends, google , Social media');
select pg_temp.is('Social media asks which one', (select detail_label from referring_source_catalog where clinic_id = pg_temp.i('plain') and name = 'Social media'), 'Which one (e.g. Instagram, Facebook)');
select pg_temp.is('nothing that was there has changed', (select count(*)::text from was w join referring_source_catalog r using (id) where row(w.*)::text = row(r.*)::text), (select count(*)::text from was));
create temp table n as select count(*) c from referring_source_catalog;
\ir ../migrations/20270214100000_google_and_social_media_sources.sql
select pg_temp.is('a second run adds nothing', (select count(*)::text from referring_source_catalog), (select c::text from n));
insert into clinics (id, name) values (pg_temp.i('new'), 'new');
select pg_temp.is('a new clinic starts with both', pg_temp.names('new'), 'Google, Social media');

do $$ begin raise exception E'% of % passed\n%', (select count(*) from res where ok), (select count(*) from res),
  (select coalesce(string_agg(name || ': ' || got, E'\n'), '') from res where not ok); end $$;
