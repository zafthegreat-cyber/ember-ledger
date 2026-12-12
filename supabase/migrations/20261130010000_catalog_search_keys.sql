-- Catalog searches filter and sort a compact copy of the searched fields (Nov 30 2026).
--
-- Why: every catalog search and list (catalog_search_all_games and the two views built on it, and
-- catalog_game_sets) filtered and sorted master_catalog_items itself. Its rows are wide (about 1.7 KB:
-- raw source, links, contents) and the table is 347 MB on a server with 256 MB of shared buffers, so a
-- search that matches many items reads many pages from disk only to check ten short fields. Measured
-- live on Nov 30, after eleven games were loaded:
--   * "dragon" across all games (23,270 matches: every Dragon Ball row matches by product line) read
--     about 400 index pages and 8,300 item pages (65 MB): 9.2 s first, 4.7 s again on a busy disk,
--     264 ms when everything was in memory. Anon's statement_timeout is 3 s, so it failed in the app.
--   * Card number lookups (card_number ilike ..., category = 'Pokemon', newest first): 1.2 s on
--     average, 2.9 s at worst.
--   * catalog_game_sets (the other games' Sets tab) counts every non-Pokémon row on each call: it hit
--     the statement timeout 15 times on Nov 29.
--
-- So catalog_search_keys holds, for each live item (not archived, not a duplicate), only the fields
-- those views filter, sort or count on, exactly as master_catalog_items has them. Rehearsed with
-- 200,000 items it is 33 MB plus about 80 MB of indexes, small enough to stay in memory. The views
-- filter and sort it, then fetch the wide row and the price and identifier lookups only for the rows
-- they return. Rehearsed on a private Postgres with 200,000 items, live-sized rows and the live
-- policies (128 MB of shared buffers), every app search shape, signed out and signed in, took under
-- 240 ms (before: up to 1.8 s signed out, over 20 s signed in), with
-- 20261130020000_catalog_access_check_once.sql. Adding items costs about 15% more.
--
-- Rules:
--   * The views return the same rows and columns as before. Only which table a value is read from
--     changes; every expression is the same, so no app release is needed and older builds benefit.
--   * The copy follows the items table through triggers in the same transaction: an added, changed,
--     archived or deleted item is searched as it is at once. Deleting an item deletes its copy (the
--     foreign key cascades).
--   * Reading it: anyone may (as anyone may read live items: the "Public read" policy on
--     master_catalog_items). The views still join master_catalog_items, whose policies decide what
--     each caller sees, so what a view shows a signed-in user without app access is unchanged
--     (nothing). Writing it: only the trigger.
--   * Running this again repairs the copy (re-copies rows that differ, removes rows that are no longer
--     live) and changes nothing else.
--   * Item writes wait while this runs (share row exclusive lock, so the copy and the trigger see the
--     same rows); reads go on. Expect one to two minutes.
--   * Undo: run the view definitions from 20261129030000_catalog_games.sql again (catalog_game_sets
--     and the catalog_search_all_games rewrite: replace "k." with "mci." for the copied fields and
--     the FROM line with "FROM master_catalog_items mci"), then
--     drop table public.catalog_search_keys cascade; drop function public.catalog_search_keys_sync();
--
-- Check (expect catalog_search_keys read by one of its indexes, either a *_trgm_idx or
-- catalog_search_keys_verified_name_idx, and master_catalog_items read only by its primary key):
--   explain select id from public.catalog_search_all_games where name ilike '%dragon%'
--   order by last_verified_at desc nulls last, name limit 30;

set local statement_timeout = '15min';
set local lock_timeout = '10s';

lock table public.master_catalog_items in share row exclusive mode;

create table if not exists public.catalog_search_keys (
  id uuid primary key references public.master_catalog_items(id) on delete cascade on update cascade,
  game text not null,
  language text not null,
  name text not null,
  product_name text,
  set_name text,
  series text,
  product_line text,
  product_type text,
  catalog_item_type text not null,
  set_code text,
  card_number text,
  release_date date,
  last_verified_at timestamptz
);

comment on table public.catalog_search_keys is
  'The fields catalog searches filter and sort on, one row per live item of master_catalog_items, kept by trigger (20261130010000_catalog_search_keys.sql).';

-- The copy: new and changed rows, then rows that are no longer live.
insert into public.catalog_search_keys as k
  (id, game, language, name, product_name, set_name, series, product_line, product_type, catalog_item_type,
   set_code, card_number, release_date, last_verified_at)
select m.id, m.game, m.language, m.name, m.product_name, m.set_name, m.series, m.product_line, m.product_type,
  m.catalog_item_type, m.set_code, m.card_number, m.release_date, m.last_verified_at
from public.master_catalog_items m
where m.archived_at is null and m.duplicate_of is null
on conflict (id) do update set
  game = excluded.game, language = excluded.language, name = excluded.name, product_name = excluded.product_name,
  set_name = excluded.set_name, series = excluded.series, product_line = excluded.product_line,
  product_type = excluded.product_type, catalog_item_type = excluded.catalog_item_type, set_code = excluded.set_code,
  card_number = excluded.card_number, release_date = excluded.release_date, last_verified_at = excluded.last_verified_at
where (k.game, k.language, k.name, k.product_name, k.set_name, k.series, k.product_line, k.product_type,
       k.catalog_item_type, k.set_code, k.card_number, k.release_date, k.last_verified_at)
  is distinct from
      (excluded.game, excluded.language, excluded.name, excluded.product_name, excluded.set_name, excluded.series,
       excluded.product_line, excluded.product_type, excluded.catalog_item_type, excluded.set_code,
       excluded.card_number, excluded.release_date, excluded.last_verified_at);

delete from public.catalog_search_keys k
using public.master_catalog_items m
where m.id = k.id and (m.archived_at is not null or m.duplicate_of is not null);

-- The same indexes master_catalog_items has for these fields, in the same form.
create index if not exists catalog_search_keys_name_trgm_idx
  on public.catalog_search_keys using gin (name extensions.gin_trgm_ops);
create index if not exists catalog_search_keys_product_name_search_trgm_idx
  on public.catalog_search_keys using gin ((coalesce(nullif(product_name, ''), name)) extensions.gin_trgm_ops);
create index if not exists catalog_search_keys_set_name_trgm_idx
  on public.catalog_search_keys using gin (set_name extensions.gin_trgm_ops);
create index if not exists catalog_search_keys_series_search_trgm_idx
  on public.catalog_search_keys using gin ((coalesce(nullif(series, ''), nullif(product_line, ''), set_name)) extensions.gin_trgm_ops);
create index if not exists catalog_search_keys_product_line_trgm_idx
  on public.catalog_search_keys using gin (product_line extensions.gin_trgm_ops);
create index if not exists catalog_search_keys_product_type_trgm_idx
  on public.catalog_search_keys using gin (product_type extensions.gin_trgm_ops);
create index if not exists catalog_search_keys_catalog_item_type_trgm_idx
  on public.catalog_search_keys using gin (catalog_item_type extensions.gin_trgm_ops);
create index if not exists catalog_search_keys_set_code_trgm_idx
  on public.catalog_search_keys using gin (set_code extensions.gin_trgm_ops);
create index if not exists catalog_search_keys_card_number_trgm_idx
  on public.catalog_search_keys using gin (card_number extensions.gin_trgm_ops);
create index if not exists catalog_search_keys_card_number_idx
  on public.catalog_search_keys (card_number) where card_number is not null and card_number <> '';
create index if not exists catalog_search_keys_card_number_prefix_idx
  on public.catalog_search_keys (card_number text_pattern_ops);
create index if not exists catalog_search_keys_type_idx
  on public.catalog_search_keys (catalog_item_type);
create index if not exists catalog_search_keys_game_set_idx
  on public.catalog_search_keys (game, set_name);
create index if not exists catalog_search_keys_language_idx
  on public.catalog_search_keys (language) where language <> 'English';
-- The app's start-up list (App.jsx loadCatalog): English Pokémon, newest first. Only those rows, for the
-- reason given in 20261129070000_catalog_search_order_index.sql.
create index if not exists catalog_search_keys_english_pokemon_verified_name_idx
  on public.catalog_search_keys (last_verified_at desc nulls last, name)
  where game = 'pokemon' and language = 'English';
-- The app's sort orders over every row (pokemonCatalogSearch.js: best match = newest first, then name;
-- A-Z; by set and number). Signed-in reads cannot use parallel workers (has_full_app_access(),
-- is_admin_or_moderator() and auth.uid() are not parallel safe), and without them Postgres can sort the
-- matches before fetching their wide rows only by reading an index in that order. Rehearsed with
-- 200,000 items, signed in, "dragon" across all games: 5.4 s without these (every one of 42,140 matches
-- joined to its item, price and identifier rows, then sorted), 7 ms with them. Walking one past rows a
-- search does not want (why 20261129070000 dropped the items table's index in this order) reads only
-- this compact copy: at worst all of it, 230 ms rehearsed for a term that matches nothing.
create index if not exists catalog_search_keys_verified_name_idx
  on public.catalog_search_keys (last_verified_at desc nulls last, name);
create index if not exists catalog_search_keys_name_order_idx
  on public.catalog_search_keys (name);
create index if not exists catalog_search_keys_set_order_idx
  on public.catalog_search_keys (set_name, card_number, name);

analyze public.catalog_search_keys;

-- Keeping the copy: every insert, and every update that touches a copied field or whether the item is live.
create or replace function public.catalog_search_keys_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.archived_at is not null or new.duplicate_of is not null then
    delete from public.catalog_search_keys where id = new.id;
  else
    insert into public.catalog_search_keys as k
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

drop trigger if exists catalog_search_keys_on_insert on public.master_catalog_items;
create trigger catalog_search_keys_on_insert
  after insert on public.master_catalog_items
  for each row execute function public.catalog_search_keys_sync();

drop trigger if exists catalog_search_keys_on_update on public.master_catalog_items;
create trigger catalog_search_keys_on_update
  after update on public.master_catalog_items
  for each row
  when (old.id is distinct from new.id
     or old.game is distinct from new.game or old.language is distinct from new.language
     or old.name is distinct from new.name or old.product_name is distinct from new.product_name
     or old.set_name is distinct from new.set_name or old.series is distinct from new.series
     or old.product_line is distinct from new.product_line or old.product_type is distinct from new.product_type
     or old.catalog_item_type is distinct from new.catalog_item_type or old.set_code is distinct from new.set_code
     or old.card_number is distinct from new.card_number or old.release_date is distinct from new.release_date
     or old.last_verified_at is distinct from new.last_verified_at
     or old.archived_at is distinct from new.archived_at or old.duplicate_of is distinct from new.duplicate_of)
  execute function public.catalog_search_keys_sync();

alter table public.catalog_search_keys enable row level security;
drop policy if exists "Public read catalog search keys" on public.catalog_search_keys;
create policy "Public read catalog search keys" on public.catalog_search_keys for select using (true);
revoke all on public.catalog_search_keys from anon, authenticated;
grant select on public.catalog_search_keys to anon, authenticated;
grant all on public.catalog_search_keys to service_role;

-- ---- The views read the copy. ----
-- catalog_search_all_games as it is live, with each copied field read from the copy (k) instead of the
-- item (mci). catalog_search_all_languages, catalog_search_lightweight and catalog_item_details are
-- built on it and keep their definitions.
do $do$
declare
  d text;
  from_line constant text := 'FROM master_catalog_items mci';
  copied constant text := 'mci\.(game|language|name|product_name|set_name|series|product_line|product_type|catalog_item_type|set_code|card_number|release_date|last_verified_at)\M';
begin
  d := pg_get_viewdef('public.catalog_search_all_games'::regclass, true);
  if position('catalog_search_keys' in d) > 0 then
    raise notice 'catalog_search_all_games reads catalog_search_keys already: nothing to do';
    return;
  end if;
  if (length(d) - length(replace(d, from_line, ''))) / length(from_line) <> 1 then
    raise exception 'catalog_search_all_games: "%" not found exactly once', from_line;
  end if;
  d := regexp_replace(d, copied, 'k.\1', 'g');
  d := replace(d, from_line, 'FROM public.catalog_search_keys k JOIN master_catalog_items mci ON mci.id = k.id');
  execute 'create or replace view public.catalog_search_all_games with (security_invoker = true) as ' || d;
end
$do$;

-- Each game's sets, for the Sets tab: as in 20261129030000_catalog_games.sql, counted from the copy.
create or replace view public.catalog_game_sets with (security_invoker = true) as
select
  k.game,
  coalesce(max(nullif(k.series, '')), k.game) as game_name,
  k.set_name,
  max(nullif(k.set_code, '')) as set_code,
  min(k.release_date) as release_date,
  (count(*) filter (where k.catalog_item_type = 'card'))::integer as card_count,
  (count(*) filter (where k.catalog_item_type = 'sealed'))::integer as sealed_count
from public.catalog_search_keys k
where k.game <> 'pokemon'
  and nullif(btrim(coalesce(k.set_name, '')), '') is not null
group by k.game, k.set_name;

comment on view public.catalog_search_all_games is
  'Catalog search, every game and language (language, then game, are the last columns). App builds from Nov 29 2026 read this. Filters and sorts catalog_search_keys, then reads master_catalog_items for the rows shown (20261130010000).';
comment on view public.catalog_game_sets is
  'Sets of every game but Pokémon, with card and sealed counts, for the Sets tab (Nov 29 2026). Counted from catalog_search_keys (20261130010000).';
