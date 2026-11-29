-- Every trading card game reaches the catalog through the same daily job; older app builds stay Pokémon-only.
--
-- Why (owner, Nov 28/29 2026: "add one piece", "add magic", "add all of them"): the catalog held
-- Pokémon only. Every game the app lists (src/utils/collectibleGames.mjs) gets search, prices and
-- set checklists from TCGplayer's catalog through TCGCSV, the same source the Pokémon catalog uses.
-- Each game is its own TCGCSV category (Lorcana 71, One Piece 68, Magic 1, ...), in the same file
-- shape as Pokémon's category 3.
--
-- What changes:
--   * catalog_tcgcsv_categories: the TCGCSV categories the daily job reads, each with its game, the
--     game's name and its language, and whether it is on. Pokémon's two (3 English, 85 Japanese)
--     and Lorcana and One Piece are on; the other ten games are listed and off. Turning a game on
--     is one line:
--       update public.catalog_tcgcsv_categories set enabled = true where game = 'magic';
--     Its sets, products and prices then load with the next run (21:00 UTC), or now with
--       select public.catalog_price_refresh(0, false, true);
--   * master_catalog_items.game: the game of every catalog item ('pokemon' unless a feed says
--     otherwise), with the same ids the app uses ('lorcana', 'one-piece', 'magic', ...).
--   * The job files a category's products with its game: product_catalog.category, series and
--     product_line say the game's name instead of "Pokemon", master_catalog_items.game says its id.
--     Pokémon products come out exactly as before.
--   * Sealed products of other games get a pack count only when their name gives one, or when they
--     are a single booster pack. The Pokémon defaults (a booster box holds 36 packs) stay Pokémon's:
--     a Lorcana box holds 24, Magic boxes vary.
--   * catalog_search_all_games: the search view with every game and language (game is its last
--     column, and category is the game's name). New app builds read it.
--   * catalog_search_all_languages (app builds from Nov 27 2026) and catalog_search_lightweight
--     (older builds, English only) show Pokémon items only, exactly the rows they show today. Older
--     app builds in people's hands keep searching and scanning Pokémon only, and everything else
--     that reads the old view (pokemon_catalog_browse, search_catalog_fast, the price-drop alerts)
--     stays Pokémon.
--   * catalog_item_details (a card's page, looked up by id) works for every game and says which.
--   * catalog_game_sets: each game's sets, for the Sets tab (Pokémon's set list ships with the app).
--
-- Rules:
--   * Additive: a new table, a column with a constant default (no table rewrite), new views, the
--     old views narrowed to the game every row has today. No row is changed.
--   * The job's functions are edited in place, one line at a time (as 20261127211000 does); each
--     edit must find its line exactly once, or nothing changes.
--   * Same rules for every feed: one row per TCGplayer product id, a price is never overwritten
--     with nothing.
--   * Row security is unchanged: the views run as the caller (security_invoker), and the new table
--     is read only by the job's own functions.
--
-- Checks:
--   select count(*) from public.catalog_search_lightweight;    -- the same count as before
--   select count(*) from public.catalog_search_all_languages;  -- the same count as before
--   select game, count(*) from public.catalog_search_all_games group by 1;
--   select * from public.catalog_tcgcsv_categories order by enabled desc, game;

begin;

do $$
begin
  if to_regclass('public.catalog_search_all_languages') is null
     or to_regprocedure('public.catalog_tcgcsv_language(integer)') is null then
    raise exception 'apply 20261127210000_catalog_language.sql and 20261127211000_catalog_japanese_cards.sql first';
  end if;
end
$$;

-- ---- The categories the daily job reads. ----
create table if not exists public.catalog_tcgcsv_categories (
  category_id integer primary key,
  game text not null check (game ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  game_name text not null,
  language text not null default 'English',
  enabled boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.catalog_tcgcsv_categories enable row level security;
revoke all on public.catalog_tcgcsv_categories from anon, authenticated;

comment on table public.catalog_tcgcsv_categories is
  'TCGCSV categories the daily catalog job reads (enabled), each with its game id (as in the app), the game''s name and language. Turn a game on: update public.catalog_tcgcsv_categories set enabled = true where game = ''magic'';';

-- Ids from https://tcgcsv.com/tcgplayer/categories (read Nov 29 2026). Names as the app shows them.
insert into public.catalog_tcgcsv_categories (category_id, game, game_name, language, enabled) values
  (3, 'pokemon', 'Pokemon', 'English', true),
  (85, 'pokemon', 'Pokemon', 'Japanese', true),
  (71, 'lorcana', 'Disney Lorcana', 'English', true),
  (68, 'one-piece', 'One Piece', 'English', true),
  (79, 'star-wars-unlimited', 'Star Wars: Unlimited', 'English', false),
  (63, 'digimon', 'Digimon', 'English', false),
  (81, 'union-arena', 'Union Arena', 'English', false),
  (27, 'dragon-ball-masters', 'Dragon Ball Super: Masters', 'English', false),
  (80, 'dragon-ball-fusion-world', 'Dragon Ball Super: Fusion World', 'English', false),
  (62, 'flesh-and-blood', 'Flesh and Blood', 'English', false),
  (86, 'gundam', 'Gundam Card Game', 'English', false),
  (89, 'riftbound', 'Riftbound', 'English', false),
  (2, 'yugioh', 'Yu-Gi-Oh!', 'English', false),
  (1, 'magic', 'Magic: The Gathering', 'English', false)
on conflict (category_id) do nothing;

-- A category's language, game id and game name (Pokémon when the category is not listed).
create or replace function public.catalog_tcgcsv_language(p_category integer)
returns text
language sql
stable
set search_path = public
as $$
  select coalesce(
    (select c.language from public.catalog_tcgcsv_categories c where c.category_id = p_category),
    case p_category when 85 then 'Japanese' else 'English' end);
$$;

create or replace function public.catalog_tcgcsv_game(p_category integer)
returns text
language sql
stable
set search_path = public
as $$
  select coalesce((select c.game from public.catalog_tcgcsv_categories c where c.category_id = p_category), 'pokemon');
$$;

create or replace function public.catalog_tcgcsv_game_name(p_category integer)
returns text
language sql
stable
set search_path = public
as $$
  select coalesce((select c.game_name from public.catalog_tcgcsv_categories c where c.category_id = p_category), 'Pokemon');
$$;

revoke all on function public.catalog_tcgcsv_language(integer) from public, anon, authenticated;
revoke all on function public.catalog_tcgcsv_game(integer) from public, anon, authenticated;
revoke all on function public.catalog_tcgcsv_game_name(integer) from public, anon, authenticated;

-- ---- Every catalog item's game. ----
alter table public.master_catalog_items
  add column if not exists game text not null default 'pokemon';

-- A game's items, by set (most rows are Pokémon, so only the rest is indexed).
create index if not exists master_catalog_items_game_set_idx
  on public.master_catalog_items (game, set_name)
  where game <> 'pokemon';

-- ---- The daily job: every category that is on, each product filed with its game. ----
create or replace function pg_temp.catalog_edit(p_function regprocedure, p_edits text[][])
returns void
language plpgsql
as $$
declare
  d text := pg_get_functiondef(p_function);
  i integer;
  v_old text;
begin
  for i in 1 .. array_length(p_edits, 1) loop
    v_old := p_edits[i][1];
    if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then
      raise exception '%: line not found exactly once: %', p_function, v_old;
    end if;
    d := replace(d, v_old, p_edits[i][2]);
  end loop;
  execute d;
end
$$;

do $do$
begin
  if position('catalog_tcgcsv_game' in pg_get_functiondef('public.catalog_products_apply_group(integer, jsonb)'::regprocedure)) > 0 then
    raise notice 'the catalog job already files products by game: nothing to do';
    return;
  end if;

  -- The set list of every category that is on (group_id holds the TCGCSV category for this source).
  perform pg_temp.catalog_edit('public.catalog_price_refresh(integer, boolean, boolean)'::regprocedure, array[
    [$a$values (v_run, 'tcgcsv-groups', 3), (v_run, 'tcgcsv-groups', 85);$a$,
     $b$select v_run, 'tcgcsv-groups', c.category_id from public.catalog_tcgcsv_categories c where c.enabled;$b$]
  ]);

  perform pg_temp.catalog_edit('public.catalog_products_apply_group(integer, jsonb)'::regprocedure, array[
    -- Pack counts: Pokémon's defaults for Pokémon; other games only a single pack, or what the name says.
    [$a$public.catalog_tcgcsv_pack_count(b.name, s.sealed_type)$a$,
     $b$public.catalog_tcgcsv_pack_count(b.name, case
      when s.sealed_type is null then null
      when public.catalog_tcgcsv_game(g.category_id) = 'pokemon' or s.sealed_type in ('booster_pack', 'sleeved_booster_pack') then s.sealed_type
      else 'other' end)$b$],
    -- product_catalog: category and product line say the game.
    [$a$select v_owner, p.name, 'Pokemon', g.name, case when p.is_card then 'Card' else 'Sealed Product' end,$a$,
     $b$select v_owner, p.name, public.catalog_tcgcsv_game_name(g.category_id), g.name, case when p.is_card then 'Card' else 'Sealed Product' end,$b$],
    [$a$coalesce(v_code, ''), g.name, 'Pokemon', coalesce(p.pack_count, 0), p_group, g.name,$a$,
     $b$coalesce(v_code, ''), g.name, public.catalog_tcgcsv_game_name(g.category_id), coalesce(p.pack_count, 0), p_group, g.name,$b$],
    -- master_catalog_items: series says the game's name, game its id. Other games' items also keep
    -- their set's release date (Pokémon items get theirs elsewhere, as before).
    [$a$nullif(pc.set_code, ''), 'Pokemon',$a$,
     $b$nullif(pc.set_code, ''), public.catalog_tcgcsv_game_name(g.category_id),$b$],
    [$a$external_links, last_verified_at, data_confidence_score, source, raw_source, language)$a$,
     $b$external_links, last_verified_at, data_confidence_score, source, raw_source, language, game, release_date)$b$],
    [$a$pc.last_price_checked, 0.70, 'TCGCSV', coalesce(pc.raw_source, '{}'::jsonb), pc.language$a$,
     $b$pc.last_price_checked, 0.70, 'TCGCSV', coalesce(pc.raw_source, '{}'::jsonb), pc.language,
      public.catalog_tcgcsv_game(g.category_id),
      case when public.catalog_tcgcsv_game(g.category_id) <> 'pokemon' then g.published_on end$b$]
  ]);
end
$do$;

-- ---- Search views. ----
-- catalog_search_all_games: catalog_search_all_languages as it is live, with the category taken from
-- the game and the game as the last column. Then catalog_search_all_languages becomes that view's
-- Pokémon rows, with exactly its columns (catalog_search_lightweight reads it, so it narrows too).
do $do$
declare
  d text;
  v_columns text;
  category_column constant text := $r$'Pokemon'::text AS category$r$;
  last_column constant text := 'mci\.language(\s+)FROM master_catalog_items mci';
begin
  if to_regclass('public.catalog_search_all_games') is not null then
    raise notice 'catalog_search_all_games exists already: nothing to do';
    return;
  end if;
  d := pg_get_viewdef('public.catalog_search_all_languages'::regclass, true);
  if regexp_count(d, category_column) <> 1 then
    raise exception 'catalog_search_all_languages: "%" not found exactly once', category_column;
  end if;
  if regexp_count(d, last_column) <> 1 then
    raise exception 'catalog_search_all_languages: language is not its last column';
  end if;
  d := regexp_replace(d, category_column,
    $r$CASE WHEN mci.game = 'pokemon'::text THEN 'Pokemon'::text ELSE COALESCE(NULLIF(mci.series, ''::text), mci.game) END AS category$r$);
  d := regexp_replace(d, last_column, 'mci.language, mci.game\1FROM master_catalog_items mci');
  execute 'create view public.catalog_search_all_games with (security_invoker = true) as ' || d;

  select string_agg(format('%I', c.column_name), ', ' order by c.ordinal_position) into v_columns
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = 'catalog_search_all_languages';
  execute format(
    'create or replace view public.catalog_search_all_languages with (security_invoker = true) as select %s from public.catalog_search_all_games where game = %L',
    v_columns, 'pokemon');
end
$do$;

grant select on public.catalog_search_all_games to anon, authenticated, service_role;

-- A card's page reads every game and says which (the new last column).
do $do$
declare
  d text;
  from_line constant text := 'FROM catalog_search_all_languages csl';
  last_column constant text := 'csl.language';
begin
  if to_regclass('public.catalog_item_details') is null then
    raise notice 'catalog_item_details does not exist here: nothing to do';
    return;
  end if;
  d := pg_get_viewdef('public.catalog_item_details'::regclass, true);
  if position('catalog_search_all_games' in d) > 0 then
    raise notice 'catalog_item_details already reads every game: nothing to do';
    return;
  end if;
  if (length(d) - length(replace(d, from_line, ''))) / length(from_line) <> 1 then
    raise exception 'catalog_item_details: "%" not found exactly once', from_line;
  end if;
  if (length(d) - length(replace(d, last_column, ''))) / length(last_column) <> 1 then
    raise exception 'catalog_item_details: "%" not found exactly once', last_column;
  end if;
  d := replace(d, from_line, 'FROM catalog_search_all_games csl');
  d := replace(d, last_column, last_column || ', csl.game');
  execute 'create or replace view public.catalog_item_details with (security_invoker = true) as ' || d;
end
$do$;

-- Each game's sets, for the Sets tab: one row per game and set name, with how many cards and
-- sealed products the catalog has. Pokémon's set list ships with the app, so it is left out.
create or replace view public.catalog_game_sets with (security_invoker = true) as
select
  mci.game,
  coalesce(max(nullif(mci.series, '')), mci.game) as game_name,
  mci.set_name,
  max(nullif(mci.set_code, '')) as set_code,
  min(mci.release_date) as release_date,
  (count(*) filter (where mci.catalog_item_type = 'card'))::integer as card_count,
  (count(*) filter (where mci.catalog_item_type = 'sealed'))::integer as sealed_count
from public.master_catalog_items mci
where mci.game <> 'pokemon'
  and mci.archived_at is null
  and mci.duplicate_of is null
  and nullif(btrim(coalesce(mci.set_name, '')), '') is not null
group by mci.game, mci.set_name;

grant select on public.catalog_game_sets to anon, authenticated, service_role;

comment on view public.catalog_search_all_games is
  'Catalog search, every game and language (language, then game, are the last columns). App builds from Nov 29 2026 read this.';
comment on view public.catalog_search_all_languages is
  'Catalog search, Pokémon items in every language, for app builds from Nov 27 2026. See catalog_search_all_games.';
comment on view public.catalog_search_lightweight is
  'Catalog search, English Pokémon items only, for app builds from before Nov 27 2026. See catalog_search_all_games.';
comment on view public.catalog_game_sets is
  'Sets of every game but Pokémon, with card and sealed counts, for the Sets tab (Nov 29 2026).';

commit;
