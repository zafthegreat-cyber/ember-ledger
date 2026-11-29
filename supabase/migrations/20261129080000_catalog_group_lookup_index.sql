-- An index for looking up a set's rows in product_catalog (Nov 29 2026).
--
-- Why: the daily job's apply functions find a TCGCSV set's rows by source_group_id, four times per set file:
-- catalog_products_apply_group (three statements: the set code follows a changed abbreviation in
-- master_catalog_items, master_catalog_identifiers and product_catalog) and catalog_price_apply_group (one).
-- source_group_id had no index, so each statement read all of product_catalog. That was fine while the table
-- fit in memory. Loading Yu-Gi-Oh! on Nov 29 took it to 356 MB (627 MB with indexes) on a server with 256 MB of
-- shared buffers, and from 13:47 UTC every run of catalog-price-apply hit the 120 s statement timeout on these
-- statements (up to eight files a run, each reading the table three times), so the load stopped and the disk
-- stayed busy for everyone.
--
-- Rules:
--   * One index, no row, view or function change. Running this again changes nothing.
--   * Plain (not partial): catalog_price_apply_group's lookup is by source_group_id too, and rows from other
--     sources have no source_group_id, so a partial index would save little.
--   * Building it blocks writes to product_catalog (only the daily job writes there) for as long as it takes;
--     reads go on. statement_timeout is raised for this one statement because the role's 120 s limit is what
--     the job itself keeps hitting.
--   * Undo: drop index public.product_catalog_source_group_id_idx;
--
-- Check (expect "Index Scan" or "Bitmap Index Scan" using product_catalog_source_group_id_idx):
--   explain select id from public.product_catalog where market_source = 'TCGCSV' and source_group_id = 1;

set local statement_timeout = '15min';
set local lock_timeout = '3min';

create index if not exists product_catalog_source_group_id_idx
  on public.product_catalog (source_group_id);
