-- The search copy's words stay in the database's memory (Dec 13 2026).
--
-- Why: the database keeps 256 MB of pages in memory (shared_buffers). The daily price job and other work push
-- the search copy's pages out, so the next search for a word reads them from disk again: about 1,400 pages and
-- 133 ms for "mewtwo" across all games on Dec 13, and more when the disk is busy. With
-- 20261213230000_catalog_search_copy_answers_alone.sql a search finds, counts and sorts from this copy alone,
-- so these pages are what its speed rests on.
--
-- What changes: every 5 minutes pg_cron reads the copy and its word (trigram) indexes into memory with
-- pg_prewarm, about 100 MB. Pages already there cost nothing to speak of (a few hundredths of a second in all).
-- It also brings them back after the daily job and after a restart.
--
-- Rules:
--   * It does nothing while the daily price job is running (a run started in the last 6 hours and not
--     finished), so the job keeps the memory and its time limit.
--   * It only reads. Nobody but the database's owner can call it.
--   * Magic would add about 60% to the copy: measure again before loading it.
--   * Undo: select cron.unschedule('catalog-search-preload');
--     drop function catalog_private.catalog_search_preload();
--
-- Check: select catalog_private.catalog_search_preload();  -- pages read (0 while the daily job runs)

create extension if not exists pg_prewarm with schema extensions;

create or replace function catalog_private.catalog_search_preload()
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_pages bigint := 0;
  r record;
begin
  if exists (select 1 from public.catalog_price_refresh_runs
    where finished_at is null and started_at > now() - interval '6 hours') then
    return 0;
  end if;
  for r in
    select 'catalog_private.catalog_search_keys'::regclass as rel
    union all
    select i.indexrelid::regclass from pg_catalog.pg_index i
      join pg_catalog.pg_class c on c.oid = i.indexrelid
      join pg_catalog.pg_am a on a.oid = c.relam
      where i.indrelid = 'catalog_private.catalog_search_keys'::regclass and a.amname = 'gin'
  loop
    v_pages := v_pages + extensions.pg_prewarm(r.rel);
  end loop;
  return v_pages;
end
$$;
revoke all on function catalog_private.catalog_search_preload() from public, anon, authenticated;

comment on function catalog_private.catalog_search_preload() is
  'Reads the search copy and its word indexes into memory; pg_cron runs it every 5 minutes, and it does nothing while the daily price job runs (20261213233000).';

do $do$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('catalog-search-preload', '2-59/5 * * * *', 'select catalog_private.catalog_search_preload()');
  else
    raise notice 'pg_cron is not here: nothing is scheduled';
  end if;
end
$do$;
