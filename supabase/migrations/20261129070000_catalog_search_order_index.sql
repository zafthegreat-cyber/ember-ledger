-- The "newest first" order index covers English Pokémon only (Nov 29 2026).
--
-- Why: catalog searches and lists are sorted by last_verified_at desc, name. The only index in that order,
-- master_catalog_items_verified_name_idx (20260510190000_master_catalog_market_foundation.sql), covers every
-- row of every game. Postgres reads it from the top and drops each row the query does not want, and it
-- expects the wanted rows to be spread evenly. They are not: each game and language is checked in its own
-- block of time, so the wanted rows can all sit below tens of thousands of others. Measured live on Nov 29,
-- after eleven games were loaded (as anon, warm):
--   * the app's start-up list (App.jsx loadCatalog: catalog_search_lightweight, newest 50, no filter), also
--     older builds' list: 3.4 s, 94,000 pages read. It walked past 71,000 other-game rows (all checked later)
--     and 31,000 Japanese Pokémon rows (checked after the English ones) before 30 English Pokémon rows.
--   * other games' search for "luffy": 15 s (walked past the 59,000 rows loaded after One Piece).
--   * all games' search for "stitch": 1.7 s.
-- With no index in that order, the same searches combine the trigram indexes (BitmapOr) and sort only the
-- matching rows: "luffy" 78-157 ms, "stitch" 276 ms, "pikachu" in all games 119 ms, a game's list 117 ms.
--
-- So:
--   * The start-up list gets an index that holds exactly its rows: live English Pokémon items (the
--     catalog_search_lightweight view is catalog_search_all_games where game = 'pokemon' and
--     language = 'English', and that view drops archived and duplicate rows). Its first 50 entries are the
--     answer.
--   * The index over every game is dropped, so a search across games or languages never walks it. Pokémon
--     English searches may still walk the new index; it holds only rows they can show.
--
-- Rules:
--   * Indexes only: no row, view or function changes. Running this again changes nothing.
--   * lock_timeout: dropping an index waits for searches already running. If one runs long, this stops
--     after 5 s instead of holding up every new search behind it. Run it again later.
--   * Undo: create index master_catalog_items_verified_name_idx on public.master_catalog_items
--     (last_verified_at desc nulls last, name); then drop the new index.
--
-- Check (expect "Index Scan using master_catalog_items_english_pokemon_verified_name_idx"):
--   explain select id from public.catalog_search_lightweight
--   order by last_verified_at desc nulls last, name limit 50;

set local lock_timeout = '5s';

create index if not exists master_catalog_items_english_pokemon_verified_name_idx
  on public.master_catalog_items (last_verified_at desc nulls last, name)
  where game = 'pokemon' and language = 'English' and archived_at is null and duplicate_of is null;

drop index if exists public.master_catalog_items_verified_name_idx;
