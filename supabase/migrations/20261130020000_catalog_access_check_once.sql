-- The catalog's access check runs once per query, not once per row (Nov 30 2026).
--
-- Why: the catalog tables the search views read carry the restrictive policy
-- "shoreline_full_access_guard" (20260516120000_shoreline_access_gate.sql) for signed-in users:
-- has_full_app_access() or is_admin_or_moderator(). Neither reads the row, but written as plain calls
-- Postgres runs them for every row it looks at, and each call checks the user's session and profile
-- (several lookups). Measured live on Nov 30 as a signed-in user:
--   * the app's start-up list (App.jsx loadCatalog, catalog_search_lightweight, newest 50): 946 calls,
--     922 ms on average, 7.7 s at worst (the signed-in statement_timeout is 8 s);
--   * a search for "gengar": 11.9 s, the check run for each of 33,263 rows (so it fails in the app).
-- Written as (select ...), each function is run once per query and its answer reused, which is what
-- Supabase advises for policies that call functions.
--
-- Rules:
--   * Same rule, same answer: who may read or write what does not change. Only how often the check
--     runs changes.
--   * Only the guard on the five catalog tables the search views read. The guard on other tables is
--     left as it is.
--   * Changing a policy waits for queries on that table to finish (lock_timeout stops it after 5 s
--     instead of holding up new queries; run it again later). Running this again changes nothing.
--   * Undo: the same statements with the (select ...) wrappers removed:
--     using (public.has_full_app_access() or public.is_admin_or_moderator())
--     with check (public.has_full_app_access() or public.is_admin_or_moderator())
--
-- Check: select pg_get_expr(polqual, polrelid) from pg_policy
--   where polname = 'shoreline_full_access_guard' and polrelid = 'public.master_catalog_items'::regclass;
--   expect (( SELECT has_full_app_access() AS has_full_app_access) OR ( SELECT is_admin_or_moderator() ...)).

set local lock_timeout = '5s';

do $do$
declare
  t text;
begin
  foreach t in array array['master_catalog_items', 'master_catalog_identifiers', 'master_catalog_variants',
                           'master_market_price_sources', 'master_market_summaries'] loop
    if not exists (select 1 from pg_policy p
                   where p.polrelid = format('public.%I', t)::regclass and p.polname = 'shoreline_full_access_guard') then
      raise notice '%: no shoreline_full_access_guard policy, nothing to do', t;
      continue;
    end if;
    execute format(
      'alter policy "shoreline_full_access_guard" on public.%I '
      'using ((select public.has_full_app_access()) or (select public.is_admin_or_moderator())) '
      'with check ((select public.has_full_app_access()) or (select public.is_admin_or_moderator()))', t);
  end loop;
end
$do$;
