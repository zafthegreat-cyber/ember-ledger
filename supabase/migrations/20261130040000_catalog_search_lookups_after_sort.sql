-- Catalog searches look up prices, identifiers and printings only for the rows they return (Dec 6 2026).
--
-- Why: catalog_search_all_games joined eight per-item lookups (the best price source, four identifier
-- picks, the identifier and retailer-SKU summaries, the printings) with LEFT JOIN LATERAL. Postgres
-- runs joins before it sorts, so when a search collected its matches first and sorted them afterwards,
-- every lookup ran for every match (23,312 for "dragon" across all games: 13 s), and the app's capped
-- count (PostgREST count=estimated: up to 1,000 matching rows) ran four of them for each row it counted
-- (1.7 s of a 1.8 s "dragon" request). Written as subqueries in the select list, they are not needed to
-- filter or sort, so Postgres sorts first and runs them only for the rows the page returns, and never
-- for the count. Measured live on Dec 6 with this view as a temporary view, signed out, the app's whole
-- request (page and count), first try / again:
--   * "dragon" across all games 1,848 ms -> 426 / 33 ms; "pikachu" 1,107 / 41 ms; "charizard" 519 / 36 ms;
--     "gengar" in Pokémon 263 / 18 ms.
-- With 20261130030000_catalog_search_keys_private.sql as well (the planner reads the copy's statistics):
--   * every shape measured 8 to 172 ms first try, 7 to 108 ms again (rare and missing words included),
--     except two words the planner expects to match hundreds of items whose matches sit late in the
--     newest-first order: "pikachu" across all games 1.6 s, "luffy" in other games 1.3 s.
--
-- Rules:
--   * Same rows, same columns, same types: checked live on Dec 6 against the view as it was, for 3,053
--     items (a 1% sample plus items with barcodes, other identifiers, several printings, retailer SKUs,
--     and a UPC only in the identifiers): identical. The views built on it (catalog_search_all_languages,
--     catalog_search_lightweight, catalog_item_details) keep their definitions.
--   * A column that needs a lookup costs one lookup per row returned; the price source columns are five
--     lookups instead of one join. Lists that return every row (no limit) pay that; searches do not.
--   * Applies only to the view as 20261130010000_catalog_search_keys.sql left it; if it has changed since,
--     this stops and changes nothing. Running it again changes nothing.
--   * Undo: the view as 20261129030000_catalog_games.sql defines it, with 20261130010000's rewrite (its
--     DO block) applied, and catalog_private.catalog_search_keys in place of public.catalog_search_keys.
--
-- Check (expect "SubPlan" only above the Sort, never under it):
--   explain select * from public.catalog_search_all_games where name ilike '%gengar%'
--   order by release_date desc nulls last limit 30;

do $do$
declare
  d text := pg_get_viewdef('public.catalog_search_all_games'::regclass, true);
  plain text := regexp_replace(pg_get_viewdef('public.catalog_search_all_games'::regclass, true), '\m(public|catalog_private)\.', '', 'g');
begin
  if position('LEFT JOIN LATERAL' in d) = 0 and position('ORDER BY s.confidence_score DESC' in d) > 0 then
    raise notice 'catalog_search_all_games looks up after the sort already: replacing it with the same definition';
  elsif md5(plain) <> '6b6b62e0cde0e24d05320038719c426b' then
    raise exception 'catalog_search_all_games is not as 20261130010000_catalog_search_keys.sql left it (md5 %): review the change and update this migration', md5(plain);
  end if;
end
$do$;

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
    NULLIF(regexp_replace(COALESCE(k.card_number, ''::text), '[^0-9]'::text, ''::text, 'g'::text), ''::text)::integer AS card_number_sort,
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
    COALESCE(NULLIF(regexp_replace(COALESCE(k.card_number, ''::text), '[^0-9]'::text, ''::text, 'g'::text), ''::text)::integer, 999999) AS card_number_sort_safe,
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
    k.game
   FROM catalog_private.catalog_search_keys k
     JOIN public.master_catalog_items mci ON mci.id = k.id
     LEFT JOIN public.master_market_summaries ms ON ms.catalog_item_id = mci.id
  WHERE mci.archived_at IS NULL AND mci.duplicate_of IS NULL;

comment on view public.catalog_search_all_games is
  'Catalog search, every game and language (language, then game, are the last columns). App builds from Nov 29 2026 read this. Filters and sorts catalog_private.catalog_search_keys, then reads master_catalog_items for the matches and the price, identifier and printing lookups for the rows returned only (20261130010000, 20261130040000).';
