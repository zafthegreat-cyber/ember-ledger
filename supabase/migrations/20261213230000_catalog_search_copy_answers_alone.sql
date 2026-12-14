-- Catalog searches count and sort from the search copy alone, and barcodes and item ids are looked up by
-- index (Dec 13 2026).
--
-- Why: the first search for a word was slow, and over 3 s (the signed-out limit) it fails. Measured live on
-- Dec 13, signed out, the app's whole request, first try / again: "gengar" across all games 3,459 / 66 ms,
-- "pikachu" 2,956 / 94, "lucario" 1,289 / 99, "snorlax" 839 / 71. catalog_search_all_games joined
-- master_catalog_items (542 MB) and master_market_summaries to every match before it sorted or counted, so a
-- word with 400 matches read up to 400 scattered pages from disk, twice. The join decided nothing: the copy
-- (catalog_private.catalog_search_keys, 153 MB) already leaves out archived items and duplicates. With the
-- two tables read by subquery, for the rows returned only, the same live test gave (as a temporary view):
-- first tries 278 to 356 ms against 417 to 1,289 ms, about half the disk reads, and the same times again.
--
-- Two filters had no index at all and read the whole catalog:
--   * a barcode or ID search ("barcode = x or upc = x or sku = x ..."): 8,322 / 3,119 ms. In the live app a
--     signed-out barcode search took 3,130 ms, at the edge of failing;
--   * one item by its id (catalog_item_details, catalog_search_lightweight ... id in (...)): 1,258 ms.
--
-- What changes:
--   1. The copy gets six more columns: item_id (the id the app uses), rarity, barcode, sku,
--      external_product_id and tcgplayer_product_id, worked out exactly as the view worked them out
--      (catalog_private.catalog_item_codes), and indexes on item_id and the four codes.
--      It is built next to the old one and swapped in, so it is compact and searches go on meanwhile.
--   2. The trigger on master_catalog_items fills them too, and a new one on master_catalog_identifiers keeps
--      the codes when an identifier is added, changed or removed (card numbers and set codes are ignored).
--   3. catalog_search_all_games reads the copy only, and looks up the other fields for the rows it returns.
--
-- Rules:
--   * Same rows, same columns, same types, same values for every caller, through this view and the ones built
--     on it. duplicate_of is always empty, as it was (a duplicate is not in the view).
--   * Who can read what does not change. The join also applied master_catalog_items' row rules; those are the
--     same for every row (everyone reads all rows, and shoreline_full_access_guard turns a signed-in account
--     without access away entirely), so "exists (select 1 from master_catalog_items)" asks them once per
--     query. If a rule that differs from row to row is ever added there, this view must join again.
--   * Writes to the two catalog tables wait while the copy is built (12 s in a rehearsal with 195,000 items;
--     allow a minute); searches go on. It refuses to start while the daily price job runs (21:00 UTC, about
--     3.5 hours), and stops after 5 s if it cannot get a lock.
--   * Applies only to the view as 20261212230000_catalog_search_sort_columns.sql left it, or as this leaves
--     it. Running it again changes nothing.
--   * Undo: run the view in 20261212230000 again (its DO block first checks for the older view: skip it),
--     drop triggers catalog_search_codes_on_insert, _on_update and _on_delete on master_catalog_identifiers.
--     The extra columns can stay.
--
-- Check (expect no master_catalog_items or master_market_summaries under the Sort, and neither in the count):
--   explain select * from public.catalog_search_all_games where name ilike '%gengar%'
--   order by sort_last_verified desc nulls last, name limit 30;
--   explain select 1 from public.catalog_search_all_games where name ilike '%gengar%' limit 1000;

set local lock_timeout = '5s';

do $do$
declare
  plain text := regexp_replace(pg_get_viewdef('public.catalog_search_all_games'::regclass, true), '\m(public|catalog_private)\.', '', 'g');
begin
  if plain ~ '\mitem_id AS id,' then
    raise notice 'catalog_search_all_games reads the copy alone already';
  elsif md5(plain) <> '745149375b3d34f21ef99ebf0da4a025' then
    raise exception 'catalog_search_all_games is not as 20261212230000_catalog_search_sort_columns.sql left it (md5 %): review the change and update this migration', md5(plain);
  elsif exists (select 1 from public.catalog_price_refresh_runs where finished_at is null and started_at > now() - interval '6 hours') then
    raise exception 'the daily price job is running: try again when it has finished';
  end if;
end
$do$;

-- Reads go on; writes to the catalog wait until the new copy is in place.
lock table public.master_catalog_items, public.master_catalog_identifiers in share row exclusive mode;

-- An item's barcode, SKU and outside ids, as catalog_search_all_games has shown them since Nov 29 2026:
-- the item's own field, else the first identifier of the right kind.
create or replace function catalog_private.catalog_item_codes(p_item uuid)
returns table (barcode text, sku text, external_product_id text, tcgplayer_product_id text)
language plpgsql -- its plan is kept for the session; a sql function would be planned again on every call
stable
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query select
    coalesce(nullif(m.upc, ''), (select i.identifier_value from public.master_catalog_identifiers i
      where i.catalog_item_id = m.id and i.identifier_type in ('UPC', 'EAN', 'GTIN') and i.status <> 'rejected'
      order by case i.identifier_type when 'UPC' then 1 when 'EAN' then 2 else 3 end, i.created_at limit 1)),
    coalesce(nullif(m.sku, ''), (select i.identifier_value from public.master_catalog_identifiers i
      where i.catalog_item_id = m.id and i.identifier_type in ('SKU', 'RETAILER_SKU', 'BEST_BUY_SKU', 'TARGET_TCIN',
        'WALMART_ITEM_ID', 'WALMART_SKU', 'GAMESTOP_SKU', 'POKEMON_CENTER_SKU') and i.status <> 'rejected'
      order by i.created_at limit 1)),
    coalesce((select i.identifier_value from public.master_catalog_identifiers i
      where i.catalog_item_id = m.id and i.identifier_type in ('OTHER', 'BEST_BUY_SKU', 'TARGET_TCIN', 'WALMART_ITEM_ID',
        'GAMESTOP_SKU', 'POKEMON_CENTER_ID', 'PRICECHARTING_ID') and i.status <> 'rejected'
      order by i.created_at limit 1), m.external_links ->> 'external_product_id'),
    coalesce(m.tcgplayer_product_id, (select i.identifier_value from public.master_catalog_identifiers i
      where i.catalog_item_id = m.id and i.identifier_type = 'TCGPLAYER_PRODUCT_ID' and i.status <> 'rejected'
      order by i.created_at limit 1))
  from public.master_catalog_items m
  where m.id = p_item;
end
$$;
revoke all on function catalog_private.catalog_item_codes(uuid) from public, anon, authenticated;

-- 1. The new copy, next to the old one.
do $do$
declare
  r record;
begin
  if exists (select 1 from pg_attribute where attrelid = 'catalog_private.catalog_search_keys'::regclass and attname = 'item_id' and not attisdropped) then
    return;
  end if;
  create table catalog_private.catalog_search_keys_next (
    id uuid not null,
    item_id uuid not null,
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
    rarity text,
    barcode text,
    sku text,
    external_product_id text,
    tcgplayer_product_id text,
    release_date date,
    last_verified_at timestamptz
  );
  insert into catalog_private.catalog_search_keys_next
    (id, item_id, game, language, name, product_name, set_name, series, product_line, product_type, catalog_item_type,
     set_code, card_number, rarity, barcode, sku, external_product_id, tcgplayer_product_id, release_date, last_verified_at)
  select m.id, coalesce(m.legacy_product_catalog_id, m.id), m.game, m.language, m.name, m.product_name, m.set_name, m.series,
    m.product_line, m.product_type, m.catalog_item_type, m.set_code, m.card_number, m.rarity,
    c.barcode, c.sku, c.external_product_id, c.tcgplayer_product_id, m.release_date, m.last_verified_at
  from public.master_catalog_items m
  cross join lateral catalog_private.catalog_item_codes(m.id) c
  where m.archived_at is null and m.duplicate_of is null
  order by m.game, m.set_name, m.card_number, m.name;

  -- The old copy's indexes, under the new table's name until the swap.
  for r in select indexdef from pg_indexes where schemaname = 'catalog_private' and tablename = 'catalog_search_keys' order by indexname loop
    execute replace(r.indexdef, 'catalog_search_keys', 'catalog_search_keys_next');
  end loop;
  alter table catalog_private.catalog_search_keys_next
    add constraint catalog_search_keys_next_pkey primary key using index catalog_search_keys_next_pkey,
    add constraint catalog_search_keys_next_id_fkey foreign key (id) references public.master_catalog_items (id) on update cascade on delete cascade;
  create index catalog_search_keys_next_item_id_idx on catalog_private.catalog_search_keys_next (item_id);
  create index catalog_search_keys_next_tcgplayer_idx on catalog_private.catalog_search_keys_next (tcgplayer_product_id);
  create index catalog_search_keys_next_barcode_idx on catalog_private.catalog_search_keys_next (barcode) where barcode is not null;
  create index catalog_search_keys_next_sku_idx on catalog_private.catalog_search_keys_next (sku) where sku is not null;
  create index catalog_search_keys_next_external_idx on catalog_private.catalog_search_keys_next (external_product_id) where external_product_id is not null;

  -- The planner's samples, as 20261212230000 set them.
  alter table catalog_private.catalog_search_keys_next
    alter column name set statistics 1000,
    alter column set_name set statistics 1000,
    alter column product_line set statistics 1000,
    alter column product_type set statistics 1000,
    alter column catalog_item_type set statistics 1000,
    alter column set_code set statistics 1000,
    alter column card_number set statistics 1000;
  alter index catalog_private.catalog_search_keys_next_product_name_search_trgm_idx alter column 1 set statistics 1000;
  alter index catalog_private.catalog_search_keys_next_series_search_trgm_idx alter column 1 set statistics 1000;

  revoke all on catalog_private.catalog_search_keys_next from public, anon, authenticated;
  grant select on catalog_private.catalog_search_keys_next to anon, authenticated;
  grant all on catalog_private.catalog_search_keys_next to service_role;
end
$do$;

-- 2. The view (and the Sets tab's) on the new copy, then the swap.
do $do$
begin
  if to_regclass('catalog_private.catalog_search_keys_next') is null then
    return;
  end if;
  analyze catalog_private.catalog_search_keys_next;
  execute $view$
create or replace view public.catalog_search_all_games with (security_invoker = true) as
SELECT k.item_id AS id,
    k.id AS master_catalog_item_id,
        CASE
            WHEN k.game = 'pokemon'::text THEN 'Pokemon'::text
            ELSE COALESCE(NULLIF(k.series, ''::text), k.game)
        END AS category,
    k.catalog_item_type,
    k.catalog_item_type AS catalog_type,
    k.name,
    COALESCE(NULLIF(k.product_name, ''::text), k.name) AS product_name,
    k.set_name,
    COALESCE(NULLIF(k.series, ''::text), NULLIF(k.product_line, ''::text), k.set_name) AS series,
    k.product_type,
    k.barcode AS barcode,
    k.barcode AS upc,
    k.sku,
    k.external_product_id,
    k.tcgplayer_product_id,
    (SELECT s.source_url FROM public.master_market_price_sources s WHERE s.catalog_item_id = k.id
          ORDER BY s.confidence_score DESC, s.last_updated_at DESC NULLS LAST, s.created_at DESC LIMIT 1) AS market_url,
    (SELECT m.image_url FROM public.master_catalog_items m WHERE m.id = k.id) AS image_url,
    (SELECT p.recommended_market_value FROM public.master_market_summaries p WHERE p.catalog_item_id = k.id) AS market_price,
    (SELECT s.low_price FROM public.master_market_price_sources s WHERE s.catalog_item_id = k.id
          ORDER BY s.confidence_score DESC, s.last_updated_at DESC NULLS LAST, s.created_at DESC LIMIT 1) AS low_price,
    (SELECT s.mid_price FROM public.master_market_price_sources s WHERE s.catalog_item_id = k.id
          ORDER BY s.confidence_score DESC, s.last_updated_at DESC NULLS LAST, s.created_at DESC LIMIT 1) AS mid_price,
    (SELECT s.high_price FROM public.master_market_price_sources s WHERE s.catalog_item_id = k.id
          ORDER BY s.confidence_score DESC, s.last_updated_at DESC NULLS LAST, s.created_at DESC LIMIT 1) AS high_price,
    COALESCE((SELECT p.last_updated_at FROM public.master_market_summaries p WHERE p.catalog_item_id = k.id), (SELECT s.last_updated_at FROM public.master_market_price_sources s WHERE s.catalog_item_id = k.id
          ORDER BY s.confidence_score DESC, s.last_updated_at DESC NULLS LAST, s.created_at DESC LIMIT 1), k.last_verified_at) AS last_price_checked,
    COALESCE((SELECT m.msrp FROM public.master_catalog_items m WHERE m.id = k.id), (SELECT p.msrp FROM public.master_market_summaries p WHERE p.catalog_item_id = k.id)) AS msrp_price,
    k.set_code,
    k.release_date,
    k.set_name AS expansion,
    k.product_line,
    NULL::numeric AS pack_count,
    NULL::integer AS source_group_id,
    NULL::text AS source_group_name,
    (SELECT s.price_type FROM public.master_market_price_sources s WHERE s.catalog_item_id = k.id
          ORDER BY s.confidence_score DESC, s.last_updated_at DESC NULLS LAST, s.created_at DESC LIMIT 1) AS price_subtype,
    k.catalog_item_type = 'sealed'::text AS is_sealed,
        CASE
            WHEN (SELECT m.retailer_skus FROM public.master_catalog_items m WHERE m.id = k.id) <> '{}'::jsonb THEN (SELECT m.retailer_skus FROM public.master_catalog_items m WHERE m.id = k.id)
            ELSE COALESCE((SELECT jsonb_object_agg(COALESCE(NULLIF(i.retailer, ''::text), i.identifier_type), i.identifier_value) FROM public.master_catalog_identifiers i
                  WHERE i.catalog_item_id = k.id AND (i.identifier_type = ANY (ARRAY['SKU'::text, 'RETAILER_SKU'::text, 'BEST_BUY_SKU'::text, 'TARGET_TCIN'::text, 'WALMART_ITEM_ID'::text, 'WALMART_SKU'::text, 'GAMESTOP_SKU'::text, 'POKEMON_CENTER_SKU'::text])) AND i.status <> 'rejected'::text), '{}'::jsonb)
        END AS retailer_skus,
    concat_ws(' '::text, (SELECT m.retailer_skus FROM public.master_catalog_items m WHERE m.id = k.id)::text, (SELECT string_agg((COALESCE(i.retailer, i.identifier_type) || ':'::text) || i.identifier_value, ' '::text ORDER BY i.identifier_type, i.identifier_value) FROM public.master_catalog_identifiers i
          WHERE i.catalog_item_id = k.id AND (i.identifier_type = ANY (ARRAY['SKU'::text, 'RETAILER_SKU'::text, 'BEST_BUY_SKU'::text, 'TARGET_TCIN'::text, 'WALMART_ITEM_ID'::text, 'WALMART_SKU'::text, 'GAMESTOP_SKU'::text, 'POKEMON_CENTER_SKU'::text])) AND i.status <> 'rejected'::text)) AS retailer_skus_search,
    (SELECT m.contents FROM public.master_catalog_items m WHERE m.id = k.id) AS contents,
    (SELECT m.related_cards FROM public.master_catalog_items m WHERE m.id = k.id) AS related_cards,
    k.card_number,
    k.rarity,
    NULL::text AS card_number_prefix,
    CASE WHEN NULLIF(regexp_replace(COALESCE(k.card_number, ''::text), '[^0-9]'::text, ''::text, 'g'::text), ''::text)::numeric > 2147483647::numeric THEN 2147483647 ELSE NULLIF(regexp_replace(COALESCE(k.card_number, ''::text), '[^0-9]'::text, ''::text, 'g'::text), ''::text)::integer END AS card_number_sort,
    NULL::text AS card_number_suffix,
    NULL::integer AS printed_total,
        CASE
            WHEN k.catalog_item_type = 'sealed'::text THEN 'Sealed'::text
            WHEN k.catalog_item_type = 'card'::text THEN 'Cards'::text
            WHEN k.catalog_item_type = 'slab'::text THEN 'Slabs'::text
            ELSE 'Other'::text
        END AS catalog_group,
        CASE
            WHEN k.catalog_item_type = 'sealed'::text THEN 1
            WHEN k.catalog_item_type = 'card'::text THEN 2
            WHEN k.catalog_item_type = 'slab'::text THEN 3
            ELSE 4
        END AS catalog_group_sort,
    COALESCE(NULLIF(k.set_name, ''::text), 'Unknown Set'::text) AS set_sort_name,
    ''::text AS card_prefix_sort,
    COALESCE(CASE WHEN NULLIF(regexp_replace(COALESCE(k.card_number, ''::text), '[^0-9]'::text, ''::text, 'g'::text), ''::text)::numeric > 2147483647::numeric THEN 2147483647 ELSE NULLIF(regexp_replace(COALESCE(k.card_number, ''::text), '[^0-9]'::text, ''::text, 'g'::text), ''::text)::integer END, 999999) AS card_number_sort_safe,
        CASE
            WHEN NULLIF(TRIM(BOTH FROM COALESCE(k.card_number, ''::text)), ''::text) IS NULL THEN 1
            ELSE 0
        END AS card_number_missing_sort,
    (SELECT string_agg((i.identifier_type || ':'::text) || i.identifier_value, ' '::text ORDER BY i.identifier_type, i.identifier_value) FROM public.master_catalog_identifiers i
          WHERE i.catalog_item_id = k.id AND i.status <> 'rejected'::text) AS identifier_search,
    (SELECT count(*)::integer FROM public.master_catalog_variants v WHERE v.catalog_item_id = k.id) AS variant_count,
    (SELECT string_agg(v.variant_name, ', '::text ORDER BY v.is_default DESC, v.display_order, v.variant_name) FROM public.master_catalog_variants v WHERE v.catalog_item_id = k.id) AS variant_names,
    (SELECT (array_agg(v.id ORDER BY v.is_default DESC, v.display_order, v.variant_name))[1] FROM public.master_catalog_variants v WHERE v.catalog_item_id = k.id) AS default_variant_id,
    (SELECT m.source FROM public.master_catalog_items m WHERE m.id = k.id) AS source,
    (SELECT m.source_url FROM public.master_catalog_items m WHERE m.id = k.id) AS source_url,
    (SELECT m.admin_review_status FROM public.master_catalog_items m WHERE m.id = k.id) AS admin_review_status,
    (SELECT m.is_verified FROM public.master_catalog_items m WHERE m.id = k.id) AS is_verified,
    NULL::uuid AS duplicate_of,
    (SELECT p.price_confidence FROM public.master_market_summaries p WHERE p.catalog_item_id = k.id) AS price_confidence,
    (SELECT p.source_count FROM public.master_market_summaries p WHERE p.catalog_item_id = k.id) AS market_source_count,
    (SELECT m.data_confidence_score FROM public.master_catalog_items m WHERE m.id = k.id) AS data_confidence_score,
    k.last_verified_at,
    (SELECT m.created_at FROM public.master_catalog_items m WHERE m.id = k.id) AS created_at,
    (SELECT m.updated_at FROM public.master_catalog_items m WHERE m.id = k.id) AS updated_at,
    k.language,
    k.game,
    k.last_verified_at + '00:00:00'::interval AS sort_last_verified,
    k.name || ''::text AS sort_name,
    k.set_name || ''::text AS sort_set_name
   FROM catalog_private.catalog_search_keys_next k
  WHERE EXISTS (SELECT 1 FROM public.master_catalog_items)
  $view$;
  execute $view$
create or replace view public.catalog_game_sets with (security_invoker = true) as
select
  k.game,
  coalesce(max(nullif(k.series, '')), k.game) as game_name,
  k.set_name,
  max(nullif(k.set_code, '')) as set_code,
  min(k.release_date) as release_date,
  (count(*) filter (where k.catalog_item_type = 'card'))::integer as card_count,
  (count(*) filter (where k.catalog_item_type = 'sealed'))::integer as sealed_count
from catalog_private.catalog_search_keys_next k
where k.game <> 'pokemon'
  and nullif(btrim(coalesce(k.set_name, '')), '') is not null
group by k.game, k.set_name
  $view$;
end
$do$;

do $do$
declare
  r record;
begin
  if to_regclass('catalog_private.catalog_search_keys_next') is null then
    return;
  end if;
  drop table catalog_private.catalog_search_keys;
  alter table catalog_private.catalog_search_keys_next rename to catalog_search_keys;
  alter table catalog_private.catalog_search_keys rename constraint catalog_search_keys_next_id_fkey to catalog_search_keys_id_fkey;
  for r in select indexname from pg_indexes where schemaname = 'catalog_private' and tablename = 'catalog_search_keys' loop
    execute format('alter index catalog_private.%I rename to %I', r.indexname, replace(r.indexname, 'catalog_search_keys_next', 'catalog_search_keys'));
  end loop;
end
$do$;

comment on table catalog_private.catalog_search_keys is
  'What catalog searches filter, sort and count on, one row per live item of master_catalog_items, with its ids and codes, kept by triggers on master_catalog_items and master_catalog_identifiers (20261130010000, 20261213230000). No row security, outside the API, so the planner can read its statistics (20261130030000).';
comment on view public.catalog_search_all_games is
  'Catalog search, every game and language (language, then game, are the last columns before the sort columns). App builds from Nov 29 2026 read this. Filters, sorts and counts from catalog_private.catalog_search_keys alone, then looks up the other fields for the rows returned only (20261213230000). sort_last_verified, sort_name and sort_set_name repeat last_verified_at, name and set_name for a sort that collects the matches first (20261212230000).';

-- 3. The triggers. They write the copy in the same transaction as the change.
create or replace function public.catalog_search_keys_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.archived_at is not null or new.duplicate_of is not null then
    delete from catalog_private.catalog_search_keys where id = new.id;
    return null;
  end if;
  -- Nothing its codes come from changed: they stay as they are.
  if tg_op = 'UPDATE' then
    if (new.id, new.upc, new.sku, new.tcgplayer_product_id, new.external_links ->> 'external_product_id')
      is not distinct from (old.id, old.upc, old.sku, old.tcgplayer_product_id, old.external_links ->> 'external_product_id') then
      update catalog_private.catalog_search_keys set
        item_id = coalesce(new.legacy_product_catalog_id, new.id), game = new.game, language = new.language, name = new.name,
        product_name = new.product_name, set_name = new.set_name, series = new.series, product_line = new.product_line,
        product_type = new.product_type, catalog_item_type = new.catalog_item_type, set_code = new.set_code,
        card_number = new.card_number, rarity = new.rarity, release_date = new.release_date, last_verified_at = new.last_verified_at
      where id = new.id;
      if found then
        return null;
      end if;
    end if;
  end if;
  insert into catalog_private.catalog_search_keys as k
    (id, item_id, game, language, name, product_name, set_name, series, product_line, product_type, catalog_item_type,
     set_code, card_number, rarity, barcode, sku, external_product_id, tcgplayer_product_id, release_date, last_verified_at)
  select new.id, coalesce(new.legacy_product_catalog_id, new.id), new.game, new.language, new.name, new.product_name, new.set_name,
    new.series, new.product_line, new.product_type, new.catalog_item_type, new.set_code, new.card_number, new.rarity,
    c.barcode, c.sku, c.external_product_id, c.tcgplayer_product_id, new.release_date, new.last_verified_at
  from catalog_private.catalog_item_codes(new.id) c
  on conflict (id) do update set
    item_id = excluded.item_id, game = excluded.game, language = excluded.language, name = excluded.name,
    product_name = excluded.product_name, set_name = excluded.set_name, series = excluded.series,
    product_line = excluded.product_line, product_type = excluded.product_type,
    catalog_item_type = excluded.catalog_item_type, set_code = excluded.set_code, card_number = excluded.card_number,
    rarity = excluded.rarity, barcode = excluded.barcode, sku = excluded.sku,
    external_product_id = excluded.external_product_id, tcgplayer_product_id = excluded.tcgplayer_product_id,
    release_date = excluded.release_date, last_verified_at = excluded.last_verified_at;
  return null;
end
$$;
revoke all on function public.catalog_search_keys_sync() from public, anon, authenticated;

create or replace trigger catalog_search_keys_on_update
after update on public.master_catalog_items
for each row
when (old.id is distinct from new.id or old.legacy_product_catalog_id is distinct from new.legacy_product_catalog_id
  or old.game is distinct from new.game or old.language is distinct from new.language or old.name is distinct from new.name
  or old.product_name is distinct from new.product_name or old.set_name is distinct from new.set_name
  or old.series is distinct from new.series or old.product_line is distinct from new.product_line
  or old.product_type is distinct from new.product_type or old.catalog_item_type is distinct from new.catalog_item_type
  or old.set_code is distinct from new.set_code or old.card_number is distinct from new.card_number
  or old.rarity is distinct from new.rarity or old.upc is distinct from new.upc or old.sku is distinct from new.sku
  or old.tcgplayer_product_id is distinct from new.tcgplayer_product_id
  or (old.external_links ->> 'external_product_id') is distinct from (new.external_links ->> 'external_product_id')
  or old.release_date is distinct from new.release_date or old.last_verified_at is distinct from new.last_verified_at
  or old.archived_at is distinct from new.archived_at or old.duplicate_of is distinct from new.duplicate_of)
execute function public.catalog_search_keys_sync();

-- An identifier added, changed or removed: the item's codes again (written only when one differs).
create or replace function catalog_private.catalog_search_codes_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_items uuid[] := '{}';
begin
  if tg_op <> 'INSERT' then v_items := v_items || old.catalog_item_id; end if;
  if tg_op <> 'DELETE' then v_items := v_items || new.catalog_item_id; end if;
  update catalog_private.catalog_search_keys k
    set barcode = c.barcode, sku = c.sku, external_product_id = c.external_product_id, tcgplayer_product_id = c.tcgplayer_product_id
    from (select distinct u.id from unnest(v_items) u(id)) i
    cross join lateral catalog_private.catalog_item_codes(i.id) c
    where k.id = i.id
      and (k.barcode, k.sku, k.external_product_id, k.tcgplayer_product_id)
        is distinct from (c.barcode, c.sku, c.external_product_id, c.tcgplayer_product_id);
  return null;
end
$$;
revoke all on function catalog_private.catalog_search_codes_sync() from public, anon, authenticated;

create or replace trigger catalog_search_codes_on_insert
after insert on public.master_catalog_identifiers
for each row when (new.identifier_type not in ('CARD_NUMBER', 'SET_CODE'))
execute function catalog_private.catalog_search_codes_sync();
create or replace trigger catalog_search_codes_on_update
after update on public.master_catalog_identifiers
for each row when ((old.catalog_item_id, old.identifier_type, old.identifier_value, old.status, old.created_at)
  is distinct from (new.catalog_item_id, new.identifier_type, new.identifier_value, new.status, new.created_at))
execute function catalog_private.catalog_search_codes_sync();
create or replace trigger catalog_search_codes_on_delete
after delete on public.master_catalog_identifiers
for each row when (old.identifier_type not in ('CARD_NUMBER', 'SET_CODE'))
execute function catalog_private.catalog_search_codes_sync();
