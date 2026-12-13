-- The search copy leaves the API schema and its row security, so the planner can read its statistics
-- (Dec 6 2026).
--
-- Why: catalog_search_keys (20261130010000_catalog_search_keys.sql) had row security with one policy
-- that lets everyone read every row. Row security, even a policy like that, hides a table's column
-- statistics from the planner for any operator that is not leakproof, and ilike is not. So for every
-- signed-out and signed-in search the planner guessed how many items a word matches from the word's
-- length alone: any 4-letter word 14,083 items, any 6-letter word 583, any longer word 182. Believing a
-- rare word matches thousands, it walked the newest-first index through the whole copy, checking ten
-- fields on each of 184,000 rows (about 10 microseconds a row live). Measured live on Dec 6, signed out,
-- the app's whole request (the page and its capped count):
--   * "zzqx" (no match) across all games: over 3 s, so it failed; "stitch": 3.6 s (failed);
--   * "luffy" in other games: 2.7 s; "zzqx" in Lorcana: 0.7 s.
-- With the statistics readable (measured as a role that skips row security), the planner sees that
-- a rare word matches few items, finds them with the trigram indexes and sorts them: "zzqx" 8 ms,
-- "stitch" 17 ms, "ancient mew" 8 ms. Together with 20261130040000_catalog_search_lookups_after_sort.sql.
--
-- Rules:
--   * Who can read what does not change. The copy holds only fields every caller already reads through
--     the search views (its policy let everyone read every row). Callers keep SELECT on it, so the
--     views (security_invoker) still read it, but without USAGE on catalog_private they cannot name it,
--     and the API (PostgREST) does not serve that schema, so it is not readable on its own.
--   * The views and the Sets tab keep reading it: a view refers to a table by its identity, not its name.
--   * Writing it: only the trigger, which now names it catalog_private.catalog_search_keys.
--   * Moving a table takes a brief exclusive lock on it (lock_timeout stops this after 5 s instead of
--     holding up searches; run it again later). Running it again changes nothing.
--   * Do not run 20261130010000 again after this (it would make a second copy in public). To repair the
--     copy, run its insert ... on conflict and delete statements against catalog_private.catalog_search_keys.
--   * Undo: alter table catalog_private.catalog_search_keys set schema public;
--     alter table public.catalog_search_keys enable row level security;
--     create policy "Public read catalog search keys" on public.catalog_search_keys for select using (true);
--     then the catalog_search_keys_sync function from 20261130010000.
--
-- Check (expect no rows): select 1 from pg_class where oid = to_regclass('public.catalog_search_keys');
-- and (expect f): select relrowsecurity from pg_class where oid = 'catalog_private.catalog_search_keys'::regclass;

set local lock_timeout = '5s';

create schema if not exists catalog_private;
comment on schema catalog_private is
  'Tables the app reads only through views; not served by the API (20261130030000_catalog_search_keys_private.sql).';
revoke all on schema catalog_private from public;
grant usage on schema catalog_private to service_role;

do $do$
begin
  if to_regclass('public.catalog_search_keys') is not null then
    if to_regclass('catalog_private.catalog_search_keys') is not null then
      raise exception 'catalog_search_keys is in both public and catalog_private: check which one the views read before going on';
    end if;
    alter table public.catalog_search_keys set schema catalog_private;
  end if;
end
$do$;

drop policy if exists "Public read catalog search keys" on catalog_private.catalog_search_keys;
alter table catalog_private.catalog_search_keys disable row level security;
revoke all on catalog_private.catalog_search_keys from anon, authenticated;
grant select on catalog_private.catalog_search_keys to anon, authenticated;
grant all on catalog_private.catalog_search_keys to service_role;

create or replace function public.catalog_search_keys_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.archived_at is not null or new.duplicate_of is not null then
    delete from catalog_private.catalog_search_keys where id = new.id;
  else
    insert into catalog_private.catalog_search_keys as k
      (id, game, language, name, product_name, set_name, series, product_line, product_type, catalog_item_type,
       set_code, card_number, release_date, last_verified_at)
    values (new.id, new.game, new.language, new.name, new.product_name, new.set_name, new.series, new.product_line,
      new.product_type, new.catalog_item_type, new.set_code, new.card_number, new.release_date, new.last_verified_at)
    on conflict (id) do update set
      game = excluded.game, language = excluded.language, name = excluded.name, product_name = excluded.product_name,
      set_name = excluded.set_name, series = excluded.series, product_line = excluded.product_line,
      product_type = excluded.product_type, catalog_item_type = excluded.catalog_item_type,
      set_code = excluded.set_code, card_number = excluded.card_number, release_date = excluded.release_date,
      last_verified_at = excluded.last_verified_at;
  end if;
  return null;
end
$$;

revoke all on function public.catalog_search_keys_sync() from public, anon, authenticated;

comment on table catalog_private.catalog_search_keys is
  'The fields catalog searches filter and sort on, one row per live item of master_catalog_items, kept by trigger (20261130010000_catalog_search_keys.sql). No row security, outside the API, so the planner can read its statistics (20261130030000).';
