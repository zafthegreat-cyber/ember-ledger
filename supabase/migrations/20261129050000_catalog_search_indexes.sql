-- A search index for every field the catalog search looks in (Nov 29 2026).
--
-- Why: the app's name search asks catalog_search_all_languages (Pokémon) and catalog_search_all_games (every
-- game) for rows where any of ten fields contains the words: name, product_name, set_name, series, expansion,
-- product_line, product_type, catalog_item_type, set_code, card_number. Six of them had no trigram index, so
-- Postgres read the whole master_catalog_items table on every search: 1.3 s for "pikachu" live on Nov 29, with
-- the table (264 MB) larger than the server's memory cache, and each other game's rows made Pokémon search slower.
-- With an index for each field, written as the views write it, the planner combines the ten lookups (BitmapOr)
-- and reads only the matching rows. Older app builds search the same views, so they get faster too.
--
-- Rules:
--   * Indexes only: no row, view or function changes. Each one is "if not exists", so running this again
--     changes nothing.
--   * The expressions match the views' columns exactly (product_name and series are expressions there), or the
--     planner cannot use them for those fields.
--   * name, set_name and product_type have had indexes since 20260510190000_master_catalog_market_foundation.sql;
--     they are repeated (same names) so this file covers all ten fields on its own.
--   * Undo: drop the six new indexes by name; nothing else depends on them.
--
-- Check (expect a BitmapOr over master_catalog_items and no Seq Scan on it):
--   explain select id from public.catalog_search_all_languages
--   where name ilike '%pikachu%' or product_name ilike '%pikachu%' or set_name ilike '%pikachu%'
--      or series ilike '%pikachu%' or expansion ilike '%pikachu%' or product_line ilike '%pikachu%'
--      or product_type ilike '%pikachu%' or catalog_item_type ilike '%pikachu%' or set_code ilike '%pikachu%'
--      or card_number ilike '%pikachu%'
--   order by last_verified_at desc nulls last, name limit 30;

-- Already live since May 2026 (repeated so the ten fields are covered here).
create index if not exists master_catalog_items_name_trgm_idx
  on public.master_catalog_items using gin (name extensions.gin_trgm_ops);
create index if not exists master_catalog_items_set_name_trgm_idx
  on public.master_catalog_items using gin (set_name extensions.gin_trgm_ops);
create index if not exists master_catalog_items_product_type_trgm_idx
  on public.master_catalog_items using gin (product_type extensions.gin_trgm_ops);

-- New. product_name in the views is coalesce(nullif(product_name, ''), name).
create index if not exists master_catalog_items_product_name_search_trgm_idx
  on public.master_catalog_items using gin ((coalesce(nullif(product_name, ''), name)) extensions.gin_trgm_ops);
-- series in the views is coalesce(nullif(series, ''), nullif(product_line, ''), set_name).
create index if not exists master_catalog_items_series_search_trgm_idx
  on public.master_catalog_items using gin ((coalesce(nullif(series, ''), nullif(product_line, ''), set_name)) extensions.gin_trgm_ops);
create index if not exists master_catalog_items_product_line_trgm_idx
  on public.master_catalog_items using gin (product_line extensions.gin_trgm_ops);
create index if not exists master_catalog_items_catalog_item_type_trgm_idx
  on public.master_catalog_items using gin (catalog_item_type extensions.gin_trgm_ops);
create index if not exists master_catalog_items_set_code_trgm_idx
  on public.master_catalog_items using gin (set_code extensions.gin_trgm_ops);
create index if not exists master_catalog_items_card_number_trgm_idx
  on public.master_catalog_items using gin (card_number extensions.gin_trgm_ops);
