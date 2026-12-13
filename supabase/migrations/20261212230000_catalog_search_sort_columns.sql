-- Searches of every game, of other games and of one game can ask for their page by sorting the matches,
-- and the planner guesses match counts closely (Dec 12 2026).
--
-- Why: a page sorted newest-first can be found two ways. Postgres can read the copy's newest-first index
-- (catalog_search_keys_verified_name_idx) until 30 items match, or collect the matches through the
-- trigram indexes and sort them. It reads the index whenever it guesses more than about 125 matches,
-- and it assumes the matches are spread evenly through that order. They are not. The other games all
-- arrived on Nov 29, so most of them share one timestamp and sit in name order, ahead of most Pokémon
-- items. A Pokémon word read the index past 125,894 other items before it found 30 Pikachus. Measured
-- live on Dec 12, signed out, the app's whole request, first try / again:
--   * "pikachu" in every game: reading the index 3,752 / 1,548 ms; collecting and sorting 2,620 / 122 ms.
--   * "luffy" in other games 1,820 / 1,334 ms. The capped count (count=estimated: up to 1,000 matching rows)
--     read the whole copy, because the planner guessed 4,918 matches for 484. With 100 samples per field
--     its guesses for these words were 2 to 57 times off ("elsa": 1,954 for 34). With 1,000 samples they
--     were 1.3 to 2.7 times the real count ("luffy" 1,032 for 489, "pikachu" 3,417 for 1,282).
--   * Words found all through the order need the index. "card" matches 186,443 of 192,422 items, "pokemon"
--     71,737, "dragon" 23,551 and "booster" 6,968. Reading the index finds 30 at once ("booster": 14 ms).
--     Collecting and sorting reads every match's item first: "booster" 145 ms, 6.3 s when its items were
--     not in memory; "card" did not finish in 25 s.
--   * Pokémon's own search reads its English Pokémon index (catalog_search_keys_english_pokemon_verified_name_idx),
--     where the timestamps vary: 12 to 90 ms for every word tried, either way. It is unchanged.
-- So the app chooses. It asks for the planner's guess first (count=planned, a plan without a run). For
-- fewer than 4,000 expected matches (every Pokémon name; "booster", "energy" and "box" are guessed at
-- 5,700 to 12,500) it sorts by the new columns below, which Postgres cannot read in order from an index,
-- so it collects the matches and sorts them. Otherwise it keeps the old order.
--
-- What changes:
--   1. The copy's searched fields keep 1,000 samples each for the planner (default_statistics_target is
--      100). Autovacuum's analyze keeps that setting; this migration analyzes the copy once (a few seconds).
--   2. catalog_search_all_games ends with three columns holding the same values as last_verified_at, name
--      and set_name: sort_last_verified, sort_name and sort_set_name. Ordering by them gives the same rows
--      in the same order. Nothing reads them in order from an index.
--   3. card_number_sort and card_number_sort_safe no longer fail on a number with more digits than an
--      integer holds. Before, a card listed as two numbers ("099/102 & 100/102": 9 items, in Pokémon, Star
--      Wars Unlimited and Flesh and Blood) made every read of those columns that met it fail. Such a number
--      now gives 2,147,483,647. Every other value is unchanged.
--
-- Rules:
--   * The same rows and the same columns in front: the views built on this one (catalog_search_all_languages,
--     catalog_search_lightweight, catalog_item_details) keep their definitions and do not get the new columns.
--     Older app builds never ask for them.
--   * Applies only to the view as 20261130040000_catalog_search_lookups_after_sort.sql left it, or as this
--     leaves it; anything else stops here and changes nothing. Running it again changes nothing.
--   * Undo: set each field's statistics back with "set statistics -1" and analyze. The three columns stay
--     (create or replace view cannot remove columns): they cost nothing unless asked for. The card number
--     columns can go back to "::integer" if wanted.
--
-- Check:
--   explain select id from public.catalog_search_all_games where name ilike '%pikachu%'
--   order by sort_last_verified desc nulls last, name limit 30;   -- a Sort over a Bitmap Heap Scan

set local lock_timeout = '5s';

do $do$
declare
  d text := pg_get_viewdef('public.catalog_search_all_games'::regclass, true);
  plain text := regexp_replace(pg_get_viewdef('public.catalog_search_all_games'::regclass, true), '\m(public|catalog_private)\.', '', 'g');
begin
  if position('AS sort_last_verified' in d) > 0 then
    raise notice 'catalog_search_all_games has its sort columns already: replacing it with the same definition';
  elsif md5(plain) <> 'ed2ca18b1a767e6b14bf0f89e9f42f36' then
    raise exception 'catalog_search_all_games is not as 20261130040000_catalog_search_lookups_after_sort.sql left it (md5 %): review the change and update this migration', md5(plain);
  end if;
end
$do$;

alter table catalog_private.catalog_search_keys
  alter column name set statistics 1000,
  alter column set_name set statistics 1000,
  alter column product_line set statistics 1000,
  alter column product_type set statistics 1000,
  alter column catalog_item_type set statistics 1000,
  alter column set_code set statistics 1000,
  alter column card_number set statistics 1000;
-- The two fields the views write as expressions: their statistics belong to the expression indexes.
alter index catalog_private.catalog_search_keys_product_name_search_trgm_idx alter column 1 set statistics 1000;
alter index catalog_private.catalog_search_keys_series_search_trgm_idx alter column 1 set statistics 1000;

create or replace view public.catalog_search_all_games with (security_invoker = true) as
SELECT COALESCE(mci.legacy_product_catalog_id, mci.id) AS id,
    mci.id AS master_catalog_item_id,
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
    COALESCE(NULLIF(mci.upc, ''::text), (SELECT i.identifier_value FROM public.master_catalog_identifiers i
          WHERE i.catalog_item_id = mci.id AND (i.identifier_type = ANY (ARRAY['UPC'::text, 'EAN'::text, 'GTIN'::text])) AND i.status <> 'rejected'::text
          ORDER BY (CASE i.identifier_type WHEN 'UPC'::text THEN 1 WHEN 'EAN'::text THEN 2 ELSE 3 END), i.created_at LIMIT 1)) AS barcode,
    COALESCE(NULLIF(mci.upc, ''::text), (SELECT i.identifier_value FROM public.master_catalog_identifiers i
          WHERE i.catalog_item_id = mci.id AND (i.identifier_type = ANY (ARRAY['UPC'::text, 'EAN'::text, 'GTIN'::text])) AND i.status <> 'rejected'::text
          ORDER BY (CASE i.identifier_type WHEN 'UPC'::text THEN 1 WHEN 'EAN'::text THEN 2 ELSE 3 END), i.created_at LIMIT 1)) AS upc,
    COALESCE(NULLIF(mci.sku, ''::text), (SELECT i.identifier_value FROM public.master_catalog_identifiers i
          WHERE i.catalog_item_id = mci.id AND (i.identifier_type = ANY (ARRAY['SKU'::text, 'RETAILER_SKU'::text, 'BEST_BUY_SKU'::text, 'TARGET_TCIN'::text, 'WALMART_ITEM_ID'::text, 'WALMART_SKU'::text, 'GAMESTOP_SKU'::text, 'POKEMON_CENTER_SKU'::text])) AND i.status <> 'rejected'::text
          ORDER BY i.created_at LIMIT 1)) AS sku,
    COALESCE((SELECT i.identifier_value FROM public.master_catalog_identifiers i
          WHERE i.catalog_item_id = mci.id AND (i.identifier_type = ANY (ARRAY['OTHER'::text, 'BEST_BUY_SKU'::text, 'TARGET_TCIN'::text, 'WALMART_ITEM_ID'::text, 'GAMESTOP_SKU'::text, 'POKEMON_CENTER_ID'::text, 'PRICECHARTING_ID'::text])) AND i.status <> 'rejected'::text
          ORDER BY i.created_at LIMIT 1), mci.external_links ->> 'external_product_id'::text) AS external_product_id,
    COALESCE(mci.tcgplayer_product_id, (SELECT i.identifier_value FROM public.master_catalog_identifiers i
          WHERE i.catalog_item_id = mci.id AND i.identifier_type = 'TCGPLAYER_PRODUCT_ID'::text AND i.status <> 'rejected'::text
          ORDER BY i.created_at LIMIT 1)) AS tcgplayer_product_id,
    (SELECT s.source_url FROM public.master_market_price_sources s WHERE s.catalog_item_id = mci.id
          ORDER BY s.confidence_score DESC, s.last_updated_at DESC NULLS LAST, s.created_at DESC LIMIT 1) AS market_url,
    mci.image_url,
    ms.recommended_market_value AS market_price,
    (SELECT s.low_price FROM public.master_market_price_sources s WHERE s.catalog_item_id = mci.id
          ORDER BY s.confidence_score DESC, s.last_updated_at DESC NULLS LAST, s.created_at DESC LIMIT 1) AS low_price,
    (SELECT s.mid_price FROM public.master_market_price_sources s WHERE s.catalog_item_id = mci.id
          ORDER BY s.confidence_score DESC, s.last_updated_at DESC NULLS LAST, s.created_at DESC LIMIT 1) AS mid_price,
    (SELECT s.high_price FROM public.master_market_price_sources s WHERE s.catalog_item_id = mci.id
          ORDER BY s.confidence_score DESC, s.last_updated_at DESC NULLS LAST, s.created_at DESC LIMIT 1) AS high_price,
    COALESCE(ms.last_updated_at, (SELECT s.last_updated_at FROM public.master_market_price_sources s WHERE s.catalog_item_id = mci.id
          ORDER BY s.confidence_score DESC, s.last_updated_at DESC NULLS LAST, s.created_at DESC LIMIT 1), k.last_verified_at) AS last_price_checked,
    COALESCE(mci.msrp, ms.msrp) AS msrp_price,
    k.set_code,
    k.release_date,
    k.set_name AS expansion,
    k.product_line,
    NULL::numeric AS pack_count,
    NULL::integer AS source_group_id,
    NULL::text AS source_group_name,
    (SELECT s.price_type FROM public.master_market_price_sources s WHERE s.catalog_item_id = mci.id
          ORDER BY s.confidence_score DESC, s.last_updated_at DESC NULLS LAST, s.created_at DESC LIMIT 1) AS price_subtype,
    k.catalog_item_type = 'sealed'::text AS is_sealed,
        CASE
            WHEN mci.retailer_skus <> '{}'::jsonb THEN mci.retailer_skus
            ELSE COALESCE((SELECT jsonb_object_agg(COALESCE(NULLIF(i.retailer, ''::text), i.identifier_type), i.identifier_value) FROM public.master_catalog_identifiers i
                  WHERE i.catalog_item_id = mci.id AND (i.identifier_type = ANY (ARRAY['SKU'::text, 'RETAILER_SKU'::text, 'BEST_BUY_SKU'::text, 'TARGET_TCIN'::text, 'WALMART_ITEM_ID'::text, 'WALMART_SKU'::text, 'GAMESTOP_SKU'::text, 'POKEMON_CENTER_SKU'::text])) AND i.status <> 'rejected'::text), '{}'::jsonb)
        END AS retailer_skus,
    concat_ws(' '::text, mci.retailer_skus::text, (SELECT string_agg((COALESCE(i.retailer, i.identifier_type) || ':'::text) || i.identifier_value, ' '::text ORDER BY i.identifier_type, i.identifier_value) FROM public.master_catalog_identifiers i
          WHERE i.catalog_item_id = mci.id AND (i.identifier_type = ANY (ARRAY['SKU'::text, 'RETAILER_SKU'::text, 'BEST_BUY_SKU'::text, 'TARGET_TCIN'::text, 'WALMART_ITEM_ID'::text, 'WALMART_SKU'::text, 'GAMESTOP_SKU'::text, 'POKEMON_CENTER_SKU'::text])) AND i.status <> 'rejected'::text)) AS retailer_skus_search,
    mci.contents,
    mci.related_cards,
    k.card_number,
    mci.rarity,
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
          WHERE i.catalog_item_id = mci.id AND i.status <> 'rejected'::text) AS identifier_search,
    (SELECT count(*)::integer FROM public.master_catalog_variants v WHERE v.catalog_item_id = mci.id) AS variant_count,
    (SELECT string_agg(v.variant_name, ', '::text ORDER BY v.is_default DESC, v.display_order, v.variant_name) FROM public.master_catalog_variants v WHERE v.catalog_item_id = mci.id) AS variant_names,
    (SELECT (array_agg(v.id ORDER BY v.is_default DESC, v.display_order, v.variant_name))[1] FROM public.master_catalog_variants v WHERE v.catalog_item_id = mci.id) AS default_variant_id,
    mci.source,
    mci.source_url,
    mci.admin_review_status,
    mci.is_verified,
    mci.duplicate_of,
    ms.price_confidence,
    ms.source_count AS market_source_count,
    mci.data_confidence_score,
    k.last_verified_at,
    mci.created_at,
    mci.updated_at,
    k.language,
    k.game,
    k.last_verified_at + '00:00:00'::interval AS sort_last_verified,
    k.name || ''::text AS sort_name,
    k.set_name || ''::text AS sort_set_name
   FROM catalog_private.catalog_search_keys k
     JOIN public.master_catalog_items mci ON mci.id = k.id
     LEFT JOIN public.master_market_summaries ms ON ms.catalog_item_id = mci.id
  WHERE mci.archived_at IS NULL AND mci.duplicate_of IS NULL;

comment on view public.catalog_search_all_games is
  'Catalog search, every game and language (language, then game, are the last columns). App builds from Nov 29 2026 read this. Filters and sorts catalog_private.catalog_search_keys, then reads master_catalog_items for the matches and the price, identifier and printing lookups for the rows returned only (20261130010000, 20261130040000). sort_last_verified, sort_name and sort_set_name repeat last_verified_at, name and set_name for a sort that collects the matches first (20261212230000).';

analyze catalog_private.catalog_search_keys;
