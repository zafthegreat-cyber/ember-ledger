import { collectionSetNameKey } from "../utils/collectionSets.mjs";

// Sets and checklists of the games other than Pokémon (Nov 29 2026). Pokémon's set list and
// checklists ship with the app (src/data, build/setCatalogPlugin.mjs); every other game's come
// from the database: public.catalog_game_sets lists them, public.catalog_search_all_games holds
// their cards and sealed products. Nothing of theirs is bundled, so the build does not grow.

const PAGE = 1000;
export const GAME_SETS_VIEW = "catalog_game_sets";
export const GAME_ITEMS_VIEW = "catalog_search_all_games";
const ITEM_FIELDS = "id,tcgplayer_product_id,name,catalog_item_type,catalog_type,set_name,set_code,card_number,rarity,product_type,image_url,market_price,last_price_checked,language,game";

const text = (value) => typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";

/** The Sets tab key of a game's set: the same key buildCollectionSetRows gives it. */
export function gameSetKey(game, setName) {
  return `${game}:${collectionSetNameKey(setName, game)}`;
}

/** catalog_game_sets rows as Sets tab metadata (buildCollectionSetRows' knownSets). */
export function gameSetsAsKnownSets(rows = []) {
  return rows.filter((row) => text(row?.game) && row.game !== "pokemon" && text(row?.set_name)).map((row) => ({
    name: text(row.set_name),
    tcgGame: row.game,
    // The set tile names the game already (no series line, no logo: the tile shows the set code).
    code: text(row.set_code),
    releaseDate: text(row.release_date).slice(0, 10),
    // The catalog's card count stands in for a printed checklist total.
    ...(Number(row.card_count) > 0 ? { total: Number(row.card_count) } : {}),
    catalogCards: Number(row.card_count) || 0,
    catalogSealed: Number(row.sealed_count) || 0,
  }));
}

/** The games whose sets the catalog has, most sets first. */
export function gamesWithSets(rows = []) {
  const counts = new Map();
  for (const row of rows) if (text(row?.game) && row.game !== "pokemon") counts.set(row.game, (counts.get(row.game) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([game]) => game);
}

/** A catalog_search_all_games row as a set checklist product (the bundled checklists' shape). */
export function catalogRowAsSetProduct(row = {}) {
  const kind = text(row.catalog_item_type || row.catalog_type).toLowerCase() === "sealed" ? "sealed" : "card";
  const price = row.market_price === null || row.market_price === undefined || row.market_price === "" ? null : Number(row.market_price);
  const product = {
    id: text(row.id),
    name: text(row.name),
    tcgplayerProductId: text(row.tcgplayer_product_id),
    catalogType: kind,
    setName: text(row.set_name),
    setCode: text(row.set_code),
    language: text(row.language) || "English",
    cardNumber: kind === "card" ? text(row.card_number) : "",
    rarity: text(row.rarity),
    productType: text(row.product_type),
    imageUrl: text(row.image_url),
    marketSource: "TCGCSV",
    priceCheckedAt: text(row.last_price_checked),
    marketStatus: Number.isFinite(price) && price > 0 ? "cached" : "unknown",
    tcgGame: text(row.game),
  };
  if (Number.isFinite(price) && price > 0) product.marketPrice = price;
  for (const field of Object.keys(product)) if (product[field] === "") delete product[field];
  return product;
}

async function readAll(build, signal) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    let request = build().range(from, from + PAGE - 1);
    if (signal) request = request.abortSignal(signal);
    const { data, error } = await request;
    if (error) throw error;
    const page = Array.isArray(data) ? data : [];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

/**
 * Reads catalog_game_sets once per session (a failed read is tried again next time).
 * Returns [] without a database, or while the catalog has no other game.
 */
export function createGameSetsReader() {
  let pending = null;
  return function readGameSets(supabase) {
    if (!supabase) return Promise.resolve([]);
    if (!pending) {
      pending = readAll(() => supabase.from(GAME_SETS_VIEW).select("game,game_name,set_name,set_code,release_date,card_count,sealed_count").order("game").order("set_name"))
        .catch((error) => { pending = null; throw error; });
    }
    return pending;
  };
}
export const readGameSets = createGameSetsReader();

/**
 * A Sets tab checklist loader (CollectionSetCatalog's loadCatalog) that reads another game's set
 * from the database and hands every Pokémon set to the bundled loader, unchanged.
 * sets: the knownSets rows from gameSetsAsKnownSets, to find a key's game and set name.
 */
export function createGameSetCatalogLoader({ supabase, sets = [], fallback, maxCachedSets = 8 } = {}) {
  const byKey = new Map(sets.filter((set) => set.tcgGame && set.name).map((set) => [gameSetKey(set.tcgGame, set.name), set]));
  const cache = new Map();
  return async function loadGameSetCatalog(key, { signal } = {}) {
    const set = byKey.get(key);
    if (!set) return fallback ? fallback(key, { signal }) : { available: false, products: [] };
    if (!supabase) return { available: false, products: [] };
    if (cache.has(key)) { const value = cache.get(key); cache.delete(key); cache.set(key, value); return value; }
    const rows = await readAll(() => supabase.from(GAME_ITEMS_VIEW).select(ITEM_FIELDS).eq("game", set.tcgGame).eq("set_name", set.name).order("id"), signal);
    if (signal?.aborted) throw new DOMException("Catalog load cancelled", "AbortError");
    const products = rows.map(catalogRowAsSetProduct).filter((product) => product.id || product.tcgplayerProductId);
    const value = { available: products.length > 0, products, cards: products.filter((product) => product.catalogType === "card").length, sealed: products.filter((product) => product.catalogType === "sealed").length };
    cache.set(key, value);
    while (cache.size > Math.max(1, maxCachedSets)) cache.delete(cache.keys().next().value);
    return value;
  };
}
