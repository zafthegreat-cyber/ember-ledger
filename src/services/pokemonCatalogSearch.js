import { compareCatalogProducts } from "../utils/catalogSortUtils";
import { catalogCardQueryMatchesRow, exactNumberSpellings, getCatalogCollectorQuery } from "../utils/catalogResultIdentity.mjs";
import { identifierEquivalents } from "../utils/barcodeIdentity.mjs";
import { CATALOG_SEARCH_LANGUAGE_AUTO, cardLanguageInQuery, catalogLanguageFor, catalogRowFitsSearchLanguage } from "../utils/cardLanguage.mjs";
import { CATALOG_GAME_ALL, CATALOG_GAME_AUTO, CATALOG_GAME_OTHERS, catalogRowGame, catalogSearchScope } from "../utils/catalogGames.mjs";
import {
  analyzeCatalogSearch,
  buildCatalogAliasSuggestions,
  buildLegacyCatalogSearchAliases,
  expandCatalogSearchQueries,
  normalizeSearchQuery,
  POKEMON_SET_ALIAS_ROWS,
  scoreCatalogSearchRow,
} from "../data/catalogSearchAliases.mjs";

// Nov 27 2026 (non-English cards): the catalog view with every language (language is its last
// column). The older catalog_search_lightweight shows English items only and stays for app
// builds from before this one. A search reads English items unless it asks for another
// language (see searchPokemonCatalog), so English searches find what they found before.
export const CATALOG_SEARCH_VIEW = "catalog_search_all_languages";
const LANGUAGE_FIELD_ERROR = /catalog_search_all_languages|column [^ ]*language does not exist/i;
// Nov 29 2026 (every game): the same view with every game, game as its last column. Since then
// catalog_search_all_languages shows Pokémon items only, so everything that reads it (the
// scanner's lookups included) stays Pokémon. A search reads this view only when it asks for
// another game (see catalogSearchScope in utils/catalogGames.mjs).
export const ALL_GAMES_SEARCH_VIEW = "catalog_search_all_games";

const TEXT_SEARCH_FIELDS = [
  "name",
  "product_name",
  "set_name",
  "series",
  "expansion",
  "product_line",
  "product_type",
  "catalog_item_type",
  "set_code",
  "card_number",
];

const LEGACY_TEXT_SEARCH_FIELDS = [
  "name",
  "set_name",
  "expansion",
  "product_type",
  "product_line",
  "barcode",
  "external_product_id",
  "tcgplayer_product_id",
  "card_number",
  "set_code",
];

const EXACT_FIELDS = [
  "barcode",
  "upc",
  "sku",
  "tcgplayer_product_id",
  "external_product_id",
  "card_number",
];

const LEGACY_EXACT_FIELDS = [
  "barcode",
  "tcgplayer_product_id",
  "external_product_id",
  "card_number",
];

const EXACT_IDENTIFIER_TYPES = [
  "UPC",
  "EAN",
  "GTIN",
  "SKU",
  "RETAILER_SKU",
  "BEST_BUY_SKU",
  "TARGET_TCIN",
  "WALMART_ITEM_ID",
  "WALMART_SKU",
  "GAMESTOP_SKU",
  "POKEMON_CENTER_SKU",
  "POKEMON_CENTER_ID",
  "TCGPLAYER_PRODUCT_ID",
  "TCGPLAYER_SKU_ID",
  "POKEMONTCG_IO_ID",
  "OTHER",
];

const CATALOG_SELECT_FIELDS = [
  "id",
  "master_catalog_item_id",
  "name",
  "product_name",
  "category",
  "catalog_item_type",
  "catalog_type",
  "set_name",
  "series",
  "product_type",
  "barcode",
  "upc",
  "sku",
  "external_product_id",
  "tcgplayer_product_id",
  "market_price",
  "low_price",
  "mid_price",
  "high_price",
  "image_url",
  "market_url",
  "last_price_checked",
  "set_code",
  "release_date",
  "expansion",
  "product_line",
  "retailer_skus",
  "retailer_skus_search",
  "identifier_search",
  "contents",
  "related_cards",
  "card_number",
  "rarity",
  "catalog_group",
  "catalog_group_sort",
  "msrp_price",
  "is_sealed",
  "variant_count",
  "variant_names",
  "default_variant_id",
  "source",
  "source_url",
  "admin_review_status",
  "is_verified",
  "duplicate_of",
  "price_confidence",
  "market_source_count",
  "data_confidence_score",
  "last_verified_at",
  "language",
].join(",");
// catalog_search_all_games has the same columns and the game last (Nov 29 2026).
const ALL_GAMES_SELECT_FIELDS = `${CATALOG_SELECT_FIELDS},game`;

// Dec 12 2026 (supabase/migrations/20261212230000_catalog_search_sort_columns.sql): a page of
// catalog_search_all_games sorted newest-first, A-Z or by set can be found by reading an order index until
// enough items match, or by collecting the matches through the word indexes and sorting them. Postgres
// reads the index once it expects more than about 125 matches, but the other games' items sit together in
// that order, so "pikachu" across all games read 126,000 items before its first page (1.5 s). The view
// repeats those columns under names no index holds; ordering by them makes Postgres collect and sort.
// Sorting reads every match's item first: "pikachu" (1,282 items) 122 ms, "booster" (6,968) 145 ms, but
// 2.6 s and 6.3 s when those items were not in memory. Words found all through the order keep the plain
// columns, which give their first page at once ("booster" 14 ms; "card", 186,000 items, cannot be sorted
// in time). The planner guesses 1.3 to 2.7 times the real count: "pikachu" 3,417, the most printed Pokémon;
// "booster" 12,449, "energy" 9,117, "box" 10,634, and 5,700 to 7,800 for those three in other games.
export const GAME_SEARCH_SORTED_BELOW = 4000;
const GAME_SEARCH_SORT_COLUMNS = Object.freeze({ last_verified_at: "sort_last_verified", name: "sort_name", set_name: "sort_set_name" });
const GAME_SEARCH_SORTS = new Set(["bestMatch", "nameAsc", "setAsc", "cardNumber"]);
const MISSING_SORT_COLUMN = /sort_(last_verified|name|set_name)/;
const gameSearchGuesses = new Map();
let gameSearchSortColumnsMissing = false;

/**
 * The columns a game search sorts by: the sort columns when every searched word holds three letters or
 * digits in a row (what the word indexes need) and the planner expects fewer than GAME_SEARCH_SORTED_BELOW
 * matches; null (the plain columns) otherwise, and when there is no guess.
 */
export function gameSearchSortColumns({ terms = [], expectedMatches = null } = {}) {
  if (!terms.length || !terms.every((term) => /[\p{L}\p{N}]{3}/u.test(String(term || "")))) return null;
  if (typeof expectedMatches !== "number" || !Number.isFinite(expectedMatches)) return null;
  return expectedMatches < GAME_SEARCH_SORTED_BELOW ? GAME_SEARCH_SORT_COLUMNS : null;
}

// The planner's guess of a game search's matches (count=planned: Postgres plans the query and does not
// run it), kept for the session. null when there is none; the search then keeps the plain columns.
async function guessGameSearchMatches({ supabase, sourceName, filters, orClause, signal }) {
  const key = JSON.stringify([sourceName, filters, orClause]);
  if (gameSearchGuesses.has(key)) return gameSearchGuesses.get(key);
  let guess = null;
  try {
    const request = applyFilters(supabase.from(sourceName).select("id", { count: "planned", head: true }), filters).or(orClause);
    const { count, error } = await withAbortSignal(request, signal);
    if (!error && typeof count === "number" && Number.isFinite(count)) guess = count;
  } catch (error) {
    if (error?.name === "AbortError") throw error;
  }
  if (signal?.aborted) throw new DOMException("Catalog search cancelled", "AbortError");
  if (guess !== null) {
    gameSearchGuesses.set(key, guess);
    pruneMap(gameSearchGuesses, 200);
  }
  return guess;
}

const LEGACY_CATALOG_SELECT_FIELDS = [
  "id",
  "name",
  "category",
  "set_name",
  "product_type",
  "barcode",
  "external_product_id",
  "tcgplayer_product_id",
  "market_price",
  "low_price",
  "mid_price",
  "high_price",
  "image_url",
  "market_url",
  "last_price_checked",
  "set_code",
  "expansion",
  "product_line",
  "card_number",
  "rarity",
  "msrp_price",
  "is_sealed",
].join(",");

export const CATALOG_PAGE_SIZE = 50;
export const CATALOG_RECOMMENDATION_LIMIT = 12;
export const CATALOG_SEARCH_DEFAULT_LIMIT = 30;
export const CATALOG_SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const CATALOG_SEARCH_CACHE_MAX_ENTRIES = 80;
const CATALOG_IN_FLIGHT_MAX_ENTRIES = 40;

export const CATALOG_SEARCH_ALIASES = buildLegacyCatalogSearchAliases();

const catalogRecommendationCache = new Map();
const catalogSearchCache = new Map();
const catalogInFlightRequests = new Map();

export function cleanCatalogSearch(value) {
  return normalizeSearchQuery(value).slice(0, 140);
/*
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/pokémon/gi, "pokemon")
    .trim()
    .replace(/[,%()'"]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 140);
*/
}

export function normalizeCatalogQuery(input) {
  return normalizeSearchQuery(input);
}

const CODE_CARD_TEXT_TERMS = [
  "code card",
  "pokemon tcg live",
  "pokemon tcg online",
  "digital booster pack",
  "pokemon.com/redeem",
  "online code",
  "booster pack code",
  "redeem",
];

const SEALED_PRODUCT_DB_OR_CLAUSE = [
  "is_sealed.eq.true",
  "name.ilike.%sealed%",
  "product_type.ilike.%sealed%",
  "name.ilike.%elite trainer box%",
  "product_type.ilike.%elite trainer box%",
  "name.ilike.%pokemon center elite trainer box%",
  "product_type.ilike.%pokemon center elite trainer box%",
  "name.ilike.%booster box%",
  "product_type.ilike.%booster box%",
  "name.ilike.%booster bundle%",
  "product_type.ilike.%booster bundle%",
  "name.ilike.%booster pack%",
  "product_type.ilike.%booster pack%",
  "name.ilike.%sleeved booster%",
  "product_type.ilike.%sleeved booster%",
  "name.ilike.%blister%",
  "product_type.ilike.%blister%",
  "name.ilike.%mini tin%",
  "product_type.ilike.%mini tin%",
  "name.ilike.%mini portfolio%",
  "product_type.ilike.%mini portfolio%",
  "name.ilike.%portfolio%",
  "product_type.ilike.%portfolio%",
  "name.ilike.% tin%",
  "product_type.ilike.% tin%",
  "name.ilike.%collector chest%",
  "name.ilike.%collectors chest%",
  "name.ilike.%chest%",
  "name.ilike.%lunchbox%",
  "product_type.ilike.%collector chest%",
  "product_type.ilike.%collectors chest%",
  "product_type.ilike.%chest%",
  "product_type.ilike.%lunchbox%",
  "name.ilike.%collection box%",
  "product_type.ilike.%collection box%",
  "name.ilike.%premium collection%",
  "product_type.ilike.%premium collection%",
  "name.ilike.%poster collection%",
  "product_type.ilike.%poster collection%",
  "name.ilike.%binder collection%",
  "product_type.ilike.%binder collection%",
  "name.ilike.%tech sticker%",
  "product_type.ilike.%tech sticker%",
  "name.ilike.%surprise box%",
  "product_type.ilike.%surprise box%",
  "name.ilike.%special collection%",
  "product_type.ilike.%special collection%",
  "name.ilike.%ultra-premium collection%",
  "name.ilike.%ultra premium collection%",
  "product_type.ilike.%ultra premium collection%",
  "name.ilike.%build & battle%",
  "name.ilike.%build and battle%",
  "product_type.ilike.%build and battle%",
  "name.ilike.%trainer toolkit%",
  "product_type.ilike.%trainer toolkit%",
  "name.ilike.%battle deck%",
  "product_type.ilike.%battle deck%",
  "name.ilike.%retail bundle%",
  "product_type.ilike.%retail bundle%",
  "name.ilike.%costco%",
  "name.ilike.%sam's%",
  "name.ilike.%sams%",
  "name.ilike.%bj's%",
  "name.ilike.%case%",
  "product_type.ilike.%case%",
  "name.ilike.%display%",
  "product_type.ilike.%display%",
].join(",");

function catalogClassificationText(value = {}) {
  const source = value || {};
  return normalizeCatalogQuery([
    source.name,
    source.productName,
    source.product_name,
    source.cardName,
    source.card_name,
    source.productType,
    source.product_type,
    source.catalogItemType,
    source.catalog_item_type,
    source.catalogType,
    source.catalog_type,
    source.productLine,
    source.product_line,
    source.setName,
    source.set_name,
    source.expansion,
  ].filter(Boolean).join(" "));
}

function isCatalogCodeCardRow(row = {}) {
  const text = catalogClassificationText(row);
  if (!text) return false;
  return CODE_CARD_TEXT_TERMS.some((term) => text.includes(term));
}

function isRowMarkedSealed(row = {}) {
  return row.is_sealed === true || String(row.is_sealed || "").toLowerCase() === "true";
}

function rowHasAnyValue(...values) {
  return values.some((value) => {
    if (Array.isArray(value)) return value.length > 0;
    if (value && typeof value === "object") return Object.keys(value).length > 0;
    return value !== undefined && value !== null && String(value).trim() !== "";
  });
}

function rowSourceSuggestsSealed(row = {}) {
  const typeText = normalizeCatalogQuery([
    row.catalog_type,
    row.catalogType,
    row.catalog_group,
    row.catalogGroup,
    row.catalog_item_type,
    row.catalogItemType,
    row.product_type,
    row.productType,
    row.sealed_product_type,
    row.sealedProductType,
    row.product_kind,
    row.productKind,
  ].filter(Boolean).join(" "));
  return (
    isRowMarkedSealed(row) ||
    /\bsealed\b|\bbooster\s*(box|bundle|pack)?\b|\belite\s+trainer\b|\bcollection\s+box\b|\bpremium\s+collection\b|\bspecial\s+collection\b|\bposter\s+collection\b|\bbinder\s+collection\b|\btech\s+sticker\b|\bsurprise\s+box\b|\bultra\s?premium\b|\bmini\s+tin\b|\bmini\s+portfolio\b|\bportfolio\b|\bcollector'?s?\s+chest\b|\blunchbox\b|\btin\b|\bblister\b|\bbuild\s*&?\s*battle\b|\btrainer'?s?\s+toolkit\b|\bleague\s+battle\s+deck\b|\btheme\s+deck\b|\bstarter\s+deck\b/.test(typeText)
  );
}

function rowHasStrongCardIndicators(row = {}) {
  const details = row.card_details || row.cardDetails || row.tcg_card_details || row.tcgCardDetails || {};
  const cardNumber = row.card_number || row.cardNumber || details.card_number || details.cardNumber;
  const printedTotal = row.printed_total || row.printedTotal || details.printed_total || details.printedTotal;
  const rarity = row.rarity || details.rarity;
  const supertype = row.supertype || details.supertype;
  const cardTypeText = normalizeCatalogQuery([
    supertype,
    row.card_subtype,
    row.cardSubtype,
    details.stage,
    Array.isArray(details.subtypes) ? details.subtypes.join(" ") : details.subtypes,
    Array.isArray(details.types) ? details.types.join(" ") : details.types,
    row.catalog_item_type,
    row.catalogItemType,
    row.product_type,
    row.productType,
  ].filter(Boolean).join(" "));
  const numberPatternText = normalizeCatalogQuery([
    cardNumber,
    row.display_number,
    row.displayNumber,
    row.collector_number,
    row.collectorNumber,
    row.name,
    row.card_name,
    row.cardName,
  ].filter(Boolean).join(" "));
  const explicitKindText = normalizeCatalogQuery([
    row.catalog_type,
    row.catalogType,
    row.catalog_group,
    row.catalogGroup,
    row.catalog_item_type,
    row.catalogItemType,
    row.product_kind,
    row.productKind,
  ].filter(Boolean).join(" "));
  const sourceSaysCard =
    row.catalog_type === "card" ||
    row.catalogType === "card" ||
    /\bsingle\s?card\b|\bindividual\s+card\b|\bpromo\s+card\b/.test(explicitKindText) ||
    (/\bcard\b/.test(explicitKindText) && rowHasAnyValue(cardNumber, printedTotal, rarity, supertype));
  const explicitCardType =
    /\b(pokemon|trainer|item|supporter|stadium|tool|energy)\b/.test(cardTypeText) &&
    !/\bsealed\b|\bbooster\b|\bbox\b|\bbundle\b|\btin\b|\bcollection\b|\bpack\b|\bblister\b|\bdeck\b|\belite\s+trainer\s+box\b/.test(cardTypeText);

  return Boolean(
    sourceSaysCard ||
    /\b[a-z]{0,3}\d{1,4}[a-z]?\/[a-z]{0,3}\d{1,4}[a-z]?\b/.test(numberPatternText) ||
    rowHasAnyValue(cardNumber, printedTotal, rarity, supertype, row.hp, details.hp, row.artist, details.artist) ||
    explicitCardType
  );
}

// #16 (Dec 12 2026): a catalog row says what it is (catalog_item_type "card" or "sealed"), and the
// database filters Cards, Sealed and Other by that (applyFilters), so a filtered search pages through
// full pages. A row's kind here follows the same rule. "Code Card - ..." items are filed as sealed and
// counted with cards, as the app's own rule does. Sealed items with the rarity "None" (fossils, puzzle
// sets) stay sealed; the older rule below called anything with a rarity a card. Rows without the
// column (the bundled catalog, the older view) keep the older rule.
const CODE_CARD_NAME = "code card";

function getCatalogSearchRowKind(row = {}) {
  const type = String(row.catalog_item_type ?? row.catalogItemType ?? "").trim().toLowerCase();
  if (type === "card") return isCatalogCodeCardRow(row) ? "code_card" : "card";
  if (type === "sealed") return String(row.name || "").toLowerCase().includes(CODE_CARD_NAME) ? "code_card" : "sealed";
  if (type) return "other";
  if (isCatalogCodeCardRow(row)) return "code_card";
  if (rowHasStrongCardIndicators(row)) return "card";
  if (rowSourceSuggestsSealed(row)) return "sealed";
  return "other";
}

function rowMatchesProductGroup(row = {}, productGroup = "All") {
  const kind = getCatalogSearchRowKind(row);
  if (productGroup === "Cards") return kind === "card" || kind === "code_card";
  if (productGroup === "Sealed") return kind === "sealed";
  if (productGroup === "Other") return kind === "other";
  return true;
}

function filterRowsByProductGroup(rows = [], filters = {}) {
  const productGroup = filters.productGroup || "All";
  if (productGroup === "All") return rows;
  return rows.filter((row) => rowMatchesProductGroup(row, productGroup));
}

export function isCatalogSearchDebugEnabled() {
  return Boolean(
    import.meta.env?.DEV ||
    import.meta.env?.VITE_SEARCH_DEBUG === "true" ||
    import.meta.env?.VITE_QA_UNLOCK_PAID_FEATURES === "true"
  );
}

function debugCatalogSearch(event, payload = {}) {
  if (!isCatalogSearchDebugEnabled()) return;
  const safePayload = {
    query: payload.query,
    normalizedQuery: payload.normalizedQuery,
    mode: payload.mode,
    sourceName: payload.sourceName,
    rows: payload.rows,
    elapsedMs: payload.elapsedMs,
    cache: payload.cache,
    fallback: payload.fallback,
    phase: payload.phase,
  };
  console.info(`[catalog-search] ${event}`, safePayload);
}

function nowMs() {
  return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
}

function pruneMap(map, maxEntries) {
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
  }
}

function withAbortSignal(query, signal) {
  return signal && typeof query.abortSignal === "function" ? query.abortSignal(signal) : query;
}

export function expandCatalogAliases(input) {
  return expandCatalogSearchQueries(input, 16);
}

export function detectCatalogSearchMode(input) {
  const normalized = normalizeCatalogQuery(input);
  if (!normalized) return "general";
  if (/^\d{8,}$/.test(normalized)) return "barcode";
  if (/^(tg|gg|svp|h|rc)?\d{1,4}(\/(tg|gg|svp|h|rc)?\d{1,4})?$/i.test(normalized)) return "cardNumber";
  if (/^\d{5,}$/.test(normalized)) return "id";
  if (analyzeCatalogSearch(normalized).hasStructuredAlias) return "shorthand";
  return "general";
}

export function hasCatalogSearchCriteria({
  query = "",
  barcode = "",
  productGroup = "All",
  productType = "All",
  setName = "All",
  dataFilter = "All",
  rarity = "All",
} = {}) {
  return (
    cleanCatalogSearch(query).length >= 2 ||
    cleanCatalogSearch(barcode).length > 0 ||
    productGroup !== "All" ||
    productType !== "All" ||
    setName !== "All" ||
    dataFilter !== "All" ||
    rarity !== "All"
  );
}

function applyFilters(query, filters = {}) {
  const {
    productGroup = "All",
    productType = "All",
    setName = "All",
    dataFilter = "All",
    rarity = "All",
    language = "",
    setCode = "",
    // "" reads Pokémon (CATALOG_SEARCH_VIEW); a game id, "all" or "others" (ALL_GAMES_SEARCH_VIEW).
    game = "",
    // The older view (pokemon_catalog_browse) has no catalog_item_type: Sealed by words, as before.
    legacyView = false,
  } = filters;

  let next = !game ? query.eq("category", "Pokemon")
    : game === CATALOG_GAME_ALL ? query
    : game === CATALOG_GAME_OTHERS ? query.neq("game", "pokemon")
    : query.eq("game", game);
  if (language) next = next.eq("language", language);
  if (setCode) next = next.ilike("set_code", String(setCode).replace(/[%_,()]/g, ""));

  if (productType !== "All") next = next.eq("product_type", productType);
  if (setName !== "All") next = next.eq("set_name", setName);
  if (rarity !== "All") next = next.eq("rarity", rarity);
  if (dataFilter === "Has market price") next = next.gt("market_price", 0);
  if (dataFilter === "Missing price") next = next.or("market_price.is.null,market_price.eq.0");
  // A103 (2026-11-01): "Has image" means any saved image column, and the client
  // re-checks the page so no image-less row slips through from a cache.
  if (dataFilter === "Has image") next = next.or("image_url.not.is.null,image_small.not.is.null,image_large.not.is.null,image_small_url.not.is.null,image_large_url.not.is.null");
  if (legacyView) {
    if (productGroup === "Sealed") next = next.or(SEALED_PRODUCT_DB_OR_CLAUSE);
    return next;
  }
  // #16 (Dec 12 2026): Cards and Other are filtered here too, by the rule getCatalogSearchRowKind keeps.
  if (productGroup === "Cards") next = next.or(`catalog_item_type.eq.card,and(catalog_item_type.eq.sealed,name.ilike.%${CODE_CARD_NAME}%)`);
  if (productGroup === "Sealed") next = next.eq("catalog_item_type", "sealed").not("name", "ilike", `%${CODE_CARD_NAME}%`);
  if (productGroup === "Other") next = next.or("catalog_item_type.is.null,catalog_item_type.not.in.(card,sealed)");

  return next;
}

/**
 * Whether a catalog row (a database row or one of the app's products) fits a suggestion box's filters,
 * as a search with them would (#16, Dec 12 2026). game: "auto" and "all" fit every game.
 */
export function catalogRowFitsSearchFilters(row = {}, { productGroup = "All", dataFilter = "All", game = CATALOG_GAME_AUTO, language = CATALOG_SEARCH_LANGUAGE_AUTO } = {}) {
  if (!row) return false;
  if (productGroup !== "All" && !rowMatchesProductGroup(row, productGroup)) return false;
  const price = Number(row.market_price ?? row.marketPrice ?? row.market_value ?? row.marketValue ?? 0);
  if (dataFilter === "Has market price" && !(price > 0)) return false;
  if (dataFilter === "Missing price" && price > 0) return false;
  if (dataFilter === "Has image" && !(row.image_url || row.image_small || row.image_large || row.imageUrl || row.imageSmall || row.imageLarge || row.image)) return false;
  const rowGame = catalogRowGame(row);
  if (game && game !== CATALOG_GAME_AUTO && game !== CATALOG_GAME_ALL) {
    if (game === CATALOG_GAME_OTHERS ? rowGame === "pokemon" : rowGame !== game) return false;
  }
  // The Language choice is for Pokémon cards; other games are filed in English.
  return rowGame !== "pokemon" || catalogRowFitsSearchLanguage(row, language);
}

/**
 * card_number clauses for a collector number (Nov 23 2026). Rows store "4", "04",
 * "004", "4/102" or "004/102"; list those exact spellings. The older "%04" pattern
 * also matched 104, 204, ... and filled the bounded candidate page with wrong cards.
 */
export function collectorNumberClauses(collectorNumber = "") {
  const [firstPart] = String(collectorNumber).split("/");
  const [, prefix = "", digits = firstPart, suffix = ""] = /^([a-z]*)(\d+)([a-z]*)$/.exec(firstPart) || [];
  const spellings = [...new Set([digits, digits.padStart(2, "0"), digits.padStart(3, "0")])].map((value) => `${prefix}${value}${suffix}`.replace(/[,()]/g, ""));
  // SVP promos are stored as the digits alone ("085") in the promo set (Nov 24 2026).
  if (prefix === "svp") spellings.push(...new Set([digits, digits.padStart(2, "0"), digits.padStart(3, "0")]));
  return spellings.flatMap((value) => [`card_number.ilike.${value}`, `card_number.ilike.${value}/%`]).join(",");
}

/** First four letters of the longest name word (4+ letters), or "" when the name gives nothing usable. */
export function collectorNameHint(words = []) {
  const longest = [...words].filter((word) => /^[a-z]{4,}$/.test(word)).sort((a, b) => b.length - a.length)[0] || "";
  return longest.slice(0, 4);
}

function buildPriorityTextClauses(terms = []) {
  return [...new Set(terms.map(safeOrTerm).filter((term) => term.length >= 3))]
    .slice(0, 6)
    .flatMap((term) => [
      `name.ilike.%${term}%`,
      `product_name.ilike.%${term}%`,
    ]);
}

function compactTextFieldsForBroadSearch(fields = []) {
  const preferredFields = ["name", "product_name", "set_name", "product_type"];
  const compactFields = preferredFields.filter((field) => fields.includes(field));
  return compactFields.length ? compactFields : fields.slice(0, 4);
}

function exactPriority(product = {}, term = "") {
  const cleaned = String(term || "").trim().toLowerCase();
  if (!cleaned) return 999;
  const values = {
    barcode: product.barcode || product.upc,
    sku: product.sku,
    tcgplayer: product.tcgplayerProductId || product.tcgplayer_product_id,
    external: product.externalProductId || product.external_product_id,
    card: product.cardNumber || product.card_number,
    name: product.name || product.productName || product.product_name || product.cardName || product.card_name,
  };
  if (String(values.barcode || "").toLowerCase() === cleaned) return 1;
  if (String(values.sku || "").toLowerCase() === cleaned) return 2;
  if (String(values.tcgplayer || "").toLowerCase() === cleaned) return 3;
  if (String(values.external || "").toLowerCase() === cleaned) return 4;
  if (String(product.identifier_search || "").toLowerCase().includes(cleaned)) return 3;
  if (String(values.card || "").toLowerCase() === cleaned) return 5;
  if (String(values.name || "").toLowerCase() === cleaned) return 6;
  if (String(values.name || "").toLowerCase().includes(cleaned)) return 6;
  if (String(product.official_expansion_name || product.expansion_display_name || product.setName || product.set_name || product.expansion || "").toLowerCase().includes(cleaned)) return 7;
  if (String(product.sealed_product_type || product.productType || product.product_type || "").toLowerCase().includes(cleaned)) return 8;
  return 999;
}

function catalogRowTitle(row = {}) {
  return String(row.product_name || row.card_name || row.name || "Unknown product").trim();
}

function catalogRowImage(row = {}) {
  return row.image_url || row.image_large || row.image_small || "";
}

function catalogRowMarketPrice(row = {}) {
  return Number(row.market_price ?? row.market_value ?? row.mid_price ?? row.market_value_near_mint ?? 0);
}

function catalogRowSet(row = {}) {
  return row.official_expansion_name || row.expansion_display_name || row.set_name || row.expansion || row.product_line || "";
}

function catalogRowProductType(row = {}) {
  return row.sealed_product_type || row.product_type || row.catalog_group || "";
}

function catalogRowKindLabel(row = {}) {
  const kind = getCatalogSearchRowKind(row);
  if (kind === "code_card") return "Code Card";
  if (kind === "card") return "Card";
  if (kind === "sealed") return "Sealed Product";
  return catalogRowProductType(row) || "Product";
}

function rowMatchesExactId(row = {}, term = "") {
  const cleaned = normalizeCatalogQuery(term);
  if (!cleaned) return "";
  if (normalizeCatalogQuery(row.barcode || row.upc) === cleaned) return "Barcode";
  if (normalizeCatalogQuery(row.sku) === cleaned) return "SKU";
  if (normalizeCatalogQuery(row.tcgplayer_product_id || row.tcgplayerProductId) === cleaned) return "TCGplayer ID";
  if (normalizeCatalogQuery(row.external_product_id || row.externalProductId) === cleaned) return "External ID";
  if (normalizeCatalogQuery(row.identifier_search).includes(cleaned)) return "Identifier";
  return "";
}

function rowMatchesCardNumber(row = {}, term = "") {
  const cleaned = normalizeCatalogQuery(term).replace(/\s/g, "");
  const cardNumber = normalizeCatalogQuery(row.card_number || row.cardNumber).replace(/\s/g, "");
  return Boolean(cleaned && cardNumber && (cardNumber === cleaned || cardNumber.startsWith(cleaned)));
}

function makeProductSuggestion(row, section, query, index = 0) {
  const title = catalogRowTitle(row);
  const setName = catalogRowSet(row);
  const productType = catalogRowKindLabel(row);
  const marketPrice = catalogRowMarketPrice(row);
  const exactIdLabel = rowMatchesExactId(row, query);
  return {
    id: `product-${row.id || row.external_product_id || row.tcgplayer_product_id || title}-${section}-${index}`,
    section,
    type: section === "Card Numbers" ? "Card #" : exactIdLabel || "Product",
    label: title,
    description: [
      productType,
      setName,
      row.card_number ? `#${row.card_number}` : "",
      exactIdLabel ? `${exactIdLabel}: ${row.barcode || row.upc || row.sku || row.tcgplayer_product_id || row.external_product_id}` : "",
    ].filter(Boolean).join(" | "),
    badge: exactIdLabel || (row.card_number && rowMatchesCardNumber(row, query) ? "Card #" : productType || "Product"),
    searchValue: exactIdLabel ? String(row.barcode || row.upc || row.sku || row.tcgplayer_product_id || row.external_product_id || title) : title,
    mode: exactIdLabel ? "barcode" : rowMatchesCardNumber(row, query) ? "cardNumber" : "general",
    product: row,
    imageUrl: catalogRowImage(row),
    marketPrice,
  };
}

function dedupeRecommendations(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = `${item.section}|${item.type}|${normalizeCatalogQuery(item.label)}|${normalizeCatalogQuery(item.searchValue)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function buildStaticAliasSuggestions(input) {
  return buildCatalogAliasSuggestions(input, 8).map((entry, index) => ({
    id: `alias-${normalizeCatalogQuery(entry.searchValue || entry.label)}-${index}`,
    ...entry,
  }));
}

export function getCatalogRecommendationCacheKey({
  query = "",
  productGroup = "All",
  dataFilter = "All",
  limit = CATALOG_RECOMMENDATION_LIMIT,
  game = "pokemon",
  language = CATALOG_SEARCH_LANGUAGE_AUTO,
} = {}) {
  return JSON.stringify({
    query: cleanCatalogSearch(query),
    productGroup,
    dataFilter,
    limit,
    game,
    language,
  });
}

export function getCachedCatalogRecommendations(options = {}) {
  const entry = catalogRecommendationCache.get(getCatalogRecommendationCacheKey(options));
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > CATALOG_SEARCH_CACHE_TTL_MS) {
    catalogRecommendationCache.delete(getCatalogRecommendationCacheKey(options));
    return null;
  }
  return entry.payload;
}

function setCachedCatalogRecommendations(options = {}, payload = {}) {
  catalogRecommendationCache.set(getCatalogRecommendationCacheKey(options), {
    cachedAt: Date.now(),
    payload,
  });
  pruneMap(catalogRecommendationCache, CATALOG_SEARCH_CACHE_MAX_ENTRIES);
}

function catalogSearchCacheKey({
  sourceName = CATALOG_SEARCH_VIEW,
  game = "pokemon",
  language = "",
  setCode = "",
  query = "",
  barcode = "",
  mode = "general",
  productGroup = "All",
  productType = "All",
  setName = "All",
  dataFilter = "All",
  rarity = "All",
  sort = "bestMatch",
  page = 1,
  pageSize = CATALOG_SEARCH_DEFAULT_LIMIT,
  force = false,
  allowCompatibilityFallback = true,
} = {}) {
  return JSON.stringify({
    sourceName,
    game,
    language,
    setCode,
    query: cleanCatalogSearch(query),
    barcode: cleanCatalogSearch(barcode),
    mode,
    productGroup,
    productType,
    setName,
    dataFilter,
    rarity,
    sort,
    page: Number(page || 1),
    pageSize: Number(pageSize || CATALOG_SEARCH_DEFAULT_LIMIT),
    force: Boolean(force),
    allowCompatibilityFallback: Boolean(allowCompatibilityFallback),
  });
}

// A ranked search's ranked window, shared by its pages (#16, Dec 12 2026).
const catalogRankingCache = new Map();

function getCachedRanking(key) {
  const entry = catalogRankingCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > CATALOG_SEARCH_CACHE_TTL_MS) {
    catalogRankingCache.delete(key);
    return null;
  }
  return entry.ranking;
}

function setCachedRanking(key, ranking) {
  catalogRankingCache.set(key, { cachedAt: Date.now(), ranking });
  pruneMap(catalogRankingCache, 30);
}

function getCachedCatalogSearch(key) {
  const entry = catalogSearchCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > CATALOG_SEARCH_CACHE_TTL_MS) {
    catalogSearchCache.delete(key);
    return null;
  }
  return { ...entry.payload, cacheHit: true, cacheState: "hit" };
}

function setCachedCatalogSearch(key, payload) {
  catalogSearchCache.set(key, {
    cachedAt: Date.now(),
    payload,
  });
  pruneMap(catalogSearchCache, CATALOG_SEARCH_CACHE_MAX_ENTRIES);
}

function isExactIdentifierMode(mode, term) {
  const normalized = normalizeCatalogQuery(term);
  return mode === "barcode" || mode === "id" || /^\d{8,}$/.test(normalized);
}

export function directCatalogIdentifierFieldsForSearch(mode, term = "", exactFields = EXACT_FIELDS) {
  const normalized = normalizeCatalogQuery(term);
  const digits = normalized.replace(/\D/g, "");
  if (mode === "barcode" && digits.length >= 8 && digits.length <= 14) {
    return exactFields.filter((field) => ["barcode", "upc", "sku"].includes(field));
  }
  return exactFields;
}

function identifierTerms(term = "") {
  const normalized = normalizeCatalogQuery(term);
  const compact = normalized.replace(/[^a-z0-9]/g, "");
  const withoutLeadingZeroes = compact.replace(/^0+/, "");
  // Nov 24 2026: a 12-digit UPC-A scan must also find rows stored as the 13-digit
  // EAN (leading 0) or 14-digit GTIN, and the other way round. Only codes with a
  // valid check digit are expanded, so a mistyped number is not padded into another.
  const gtinSpellings = /^\d+$/.test(compact) ? identifierEquivalents(compact) : [];
  return [...new Set([normalized, compact, withoutLeadingZeroes, ...gtinSpellings].filter((value) => value && value.length >= 3))].slice(0, 6);
}

function safeOrTerm(term = "") {
  return String(term || "").replace(/[%,()]/g, " ").replace(/\s+/g, " ").trim();
}

function buildSearchTerms(term, mode) {
  const cleaned = cleanCatalogSearch(term);
  if (!cleaned) return [];
  if (isExactIdentifierMode(mode, cleaned)) return [cleaned];
  const expanded = expandCatalogAliases(cleaned).filter((value) => {
    const normalized = cleanCatalogSearch(value);
    return normalized.length > 3 || normalized === cleaned || !cleaned.includes(" ");
  });
  const terms = [cleaned, ...expanded]
    .filter(Boolean)
    .filter((value, index, list) => list.indexOf(value) === index);
  if (cleaned.includes(" ") && cleaned.length >= 12) {
    return terms
      .filter((value, index) => index === 0 || cleanCatalogSearch(value).length > cleaned.length)
      .slice(0, 2);
  }
  return terms.slice(0, 4);
}

// columns: GAME_SEARCH_SORT_COLUMNS to sort a game search's matches (gameSearchSortColumns), or null.
function applyDbSort(query, sortKey = "bestMatch", columns = null) {
  const column = (name) => columns?.[name] || name;
  if (sortKey === "bestMatch") return query.order(column("last_verified_at"), { ascending: false, nullsFirst: false }).order("name", { ascending: true, nullsFirst: false });
  if (sortKey === "nameAsc") return query.order(column("name"), { ascending: true, nullsFirst: false });
  if (sortKey === "marketHigh") return query.order("market_price", { ascending: false, nullsFirst: false }).order("name", { ascending: true, nullsFirst: false });
  if (sortKey === "marketLow") return query.order("market_price", { ascending: true, nullsFirst: false }).order("name", { ascending: true, nullsFirst: false });
  if (sortKey === "setAsc" || sortKey === "cardNumber") return query.order(column("set_name"), { ascending: true, nullsFirst: false }).order("card_number", { ascending: true, nullsFirst: false }).order("name", { ascending: true, nullsFirst: false });
  return query.order("last_price_checked", { ascending: false, nullsFirst: false }).order("name", { ascending: true, nullsFirst: false });
}

function dedupeRows(rows = []) {
  const rowsByKey = new Map();
  for (const row of rows || []) {
    const key = String(row.id || row.master_catalog_item_id || `${row.market_source || ""}-${row.external_product_id || row.tcgplayer_product_id || row.name}`).toLowerCase();
    if (!rowsByKey.has(key)) rowsByKey.set(key, row);
  }
  return [...rowsByKey.values()];
}

// Printed set codes (Nov 24 2026): the code at the bottom of a card ("OBF", "MEW",
// "PAF") names exactly one set, unlike words such as "ex" that match many. When the
// search holds one, rows from that set rank first. BKT and PHF are each used by two
// sets, so they are left to the normal ranking.
const SET_BY_PRINTED_CODE = (() => {
  const counts = new Map();
  for (const set of POKEMON_SET_ALIAS_ROWS) if (set.ptcgoCode) counts.set(set.ptcgoCode.toLowerCase(), (counts.get(set.ptcgoCode.toLowerCase()) || 0) + 1);
  const map = new Map();
  for (const set of POKEMON_SET_ALIAS_ROWS) {
    const code = String(set.ptcgoCode || "").toLowerCase();
    if (code && counts.get(code) === 1) map.set(code, set);
  }
  return map;
})();
const setNameKey = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function printedSetCodeIn(term = "") {
  for (const word of String(term).toLowerCase().match(/[a-z0-9]+/g) || []) {
    const set = SET_BY_PRINTED_CODE.get(word);
    if (set) return set;
  }
  return null;
}

export function rowIsFromSet(row = {}, set = null) {
  if (!set) return false;
  const code = String(row.set_code ?? row.setCode ?? "").toLowerCase();
  if (code && (code === String(set.setId).toLowerCase() || code === String(set.ptcgoCode).toLowerCase())) return true;
  const rowSet = setNameKey(row.set_name ?? row.setName ?? row.expansion);
  const wanted = setNameKey(set.name);
  return Boolean(rowSet && wanted) && (rowSet === wanted || rowSet.endsWith(` ${wanted}`));
}

function rankRows(rows, analysis, exactTerm, sort) {
  const printedSet = printedSetCodeIn(exactTerm);
  return rows.filter((row) => catalogCardQueryMatchesRow(exactTerm, row)).sort((a, b) => {
    if (sort === "bestMatch") {
      const setOrder = printedSet ? Number(rowIsFromSet(b, printedSet)) - Number(rowIsFromSet(a, printedSet)) : 0;
      if (setOrder) return setOrder;
      const aScore = scoreCatalogSearchRow(a, analysis, exactTerm).score;
      const bScore = scoreCatalogSearchRow(b, analysis, exactTerm).score;
      return bScore - aScore || exactPriority(a, exactTerm) - exactPriority(b, exactTerm) || compareCatalogProducts(a, b, "bestMatch");
    }
    return compareCatalogProducts(a, b, sort);
  });
}

async function runViewRowsByMasterIds({ supabase, sourceName, masterIds, selectFields, pageSize, signal }) {
  const uniqueIds = [...new Set((masterIds || []).filter(Boolean))].slice(0, Math.max(pageSize, 20));
  if (!uniqueIds.length) return [];
  let dbQuery = supabase
    .from(sourceName)
    .select(selectFields)
    .in("master_catalog_item_id", uniqueIds)
    .limit(pageSize);
  dbQuery = withAbortSignal(dbQuery, signal);
  const { data, error } = await dbQuery;
  if (error) throw error;
  return data || [];
}

// #16 (Dec 12 2026): a barcode or ID search ranks all its matches (up to EXACT_MATCH_WINDOW) and pages
// through them; before, every page was the first one.
const EXACT_MATCH_WINDOW = 100;

async function runExactIdentifierSearch({ supabase, sourceName, query, barcode, mode, filters, sort, page = 1, pageSize, selectFields = CATALOG_SELECT_FIELDS, exactFields = EXACT_FIELDS, signal }) {
  const cleanedQuery = cleanCatalogSearch(query);
  const cleanedBarcode = cleanCatalogSearch(barcode);
  const exactTerm = mode === "barcode" ? cleanedBarcode || cleanedQuery : cleanedQuery || cleanedBarcode;
  const terms = identifierTerms(exactTerm);
  if (!terms.length) {
    return { rows: [], count: 0, exactCount: 0, exactMiss: false, phase: "exact" };
  }

  const analysis = analyzeCatalogSearch(exactTerm);
  const directFields = directCatalogIdentifierFieldsForSearch(mode, exactTerm, exactFields);
  const directClauses = terms.flatMap((term) => directFields.map((field) => `${field}.eq.${safeOrTerm(term)}`));
  let directQuery = supabase
    .from(sourceName)
    .select(selectFields);
  directQuery = applyFilters(directQuery, filters);
  directQuery = directQuery.or(directClauses.join(",")).limit(EXACT_MATCH_WINDOW);
  directQuery = withAbortSignal(directQuery, signal);

  const [directResult, identifierResult] = await Promise.all([
    directQuery,
    (async () => {
      try {
        let identifierQuery = supabase
          .from("master_catalog_identifiers")
          .select("catalog_item_id,identifier_type,identifier_value")
          .in("identifier_type", EXACT_IDENTIFIER_TYPES)
          .in("identifier_value", terms)
          .neq("status", "rejected")
          .limit(EXACT_MATCH_WINDOW * 2);
        identifierQuery = withAbortSignal(identifierQuery, signal);
        return await identifierQuery;
      } catch (error) {
        return { data: [], error };
      }
    })(),
  ]);

  if (directResult.error) throw directResult.error;

  const identifierRows = identifierResult.error ? [] : identifierResult.data || [];
  const identifierMasterIds = identifierRows.map((row) => row.catalog_item_id);
  const identifierMatches = await runViewRowsByMasterIds({ supabase, sourceName, masterIds: identifierMasterIds, selectFields, pageSize: EXACT_MATCH_WINDOW, signal });
  const rankedRows = rankRows(
    filterRowsByProductGroup(dedupeRows([...(directResult.data || []), ...identifierMatches]), filters),
    analysis,
    exactTerm,
    sort,
  );
  const pageOffset = Math.max(0, (Number(page) || 1) - 1) * pageSize;
  const rows = rankedRows.slice(pageOffset, pageOffset + pageSize);

  return {
    rows,
    count: rankedRows.length,
    hasMore: pageOffset + pageSize < rankedRows.length,
    exactCount: rows.length,
    exactMiss: rankedRows.length === 0,
    aliasHints: analysis.didYouMean,
    phase: "exact",
  };
}

async function runTextSearchAgainstSource({ supabase, sourceName, query, barcode, mode, filters, sort, page, pageSize, selectFields = CATALOG_SELECT_FIELDS, textFields = TEXT_SEARCH_FIELDS, matchMode = "fuzzy", signal }) {
  const cleanedQuery = cleanCatalogSearch(query);
  const cleanedBarcode = cleanCatalogSearch(barcode);
  const exactTerm = mode === "barcode" ? cleanedBarcode || cleanedQuery : cleanedQuery || cleanedBarcode;
  const analysis = analyzeCatalogSearch(exactTerm);
  const collectorQuery = getCatalogCollectorQuery(exactTerm);
  const pageOffset = Math.max(0, (page - 1) * pageSize);
  const searchTerms = buildSearchTerms(cleanedQuery || cleanedBarcode, mode);
  const broadMultiTokenSearch = mode === "general" && sort === "bestMatch" && searchTerms.length > 1 && exactTerm.includes(" ");
  const remoteSearchTerms = broadMultiTokenSearch ? [exactTerm] : searchTerms;
  const remoteTextFields = broadMultiTokenSearch ? compactTextFieldsForBroadSearch(textFields) : textFields;
  const structuredSetProductSearch = (analysis.setMatches || []).length > 0 && (analysis.productMatches || []).length > 0;
  const structuredSealedSetSearch = filters.productGroup === "Sealed" && (analysis.setMatches || []).length > 0;
  // #16 (Dec 12 2026): a search the app ranks itself (a card number, or several words or aliases in
  // best-match order) ranks one window of candidates and pages through it, so its order and total are
  // the same on every page (before, the window grew with the page). Every other search is paged by the
  // database, one row past the page saying whether there is another.
  const clientRankedSearch = Boolean(collectorQuery || (sort === "bestMatch" && searchTerms.length > 1));
  const candidateLimit = !clientRankedSearch ? pageSize + 1
    : collectorQuery || structuredSealedSetSearch || structuredSetProductSearch ? 300 : 180;
  const rangeStart = clientRankedSearch ? 0 : pageOffset;
  const rangeEnd = rangeStart + candidateLimit - 1;
  const rankedPage = ({ rows: ranked, windowFull }) => ({
    rows: ranked.slice(pageOffset, pageOffset + pageSize),
    count: ranked.length,
    hasMore: pageOffset + pageSize < ranked.length,
    // The database had more matches than the window holds: there are at least this many.
    countIsLowerBound: windowFull,
    exactCount: 0,
    exactMiss: false,
    aliasHints: analysis.didYouMean,
    phase: matchMode,
  });
  const rankingKey = clientRankedSearch
    ? JSON.stringify([sourceName, filters, cleanedQuery, cleanedBarcode, mode, sort, matchMode, selectFields, textFields])
    : "";
  const cachedRanking = rankingKey ? getCachedRanking(rankingKey) : null;
  if (cachedRanking) return rankedPage(cachedRanking);
  const orClause = !collectorQuery && remoteSearchTerms.length
    ? remoteSearchTerms.flatMap((term) =>
      remoteTextFields.map((field) => `${field}.ilike.${matchMode === "prefix" ? `${safeOrTerm(term)}%` : `%${safeOrTerm(term)}%`}`)
    ).join(",")
    : "";
  // Every game, other games or one game (Dec 12 2026): sort the matches unless the words are common.
  const wordTerms = remoteSearchTerms.map(safeOrTerm);
  let sortColumns = null;
  if (sourceName === ALL_GAMES_SEARCH_VIEW && orClause && GAME_SEARCH_SORTS.has(sort) && !gameSearchSortColumnsMissing
    && gameSearchSortColumns({ terms: wordTerms, expectedMatches: 0 })) {
    const expectedMatches = await guessGameSearchMatches({ supabase, sourceName, filters, orClause, signal });
    sortColumns = gameSearchSortColumns({ terms: wordTerms, expectedMatches });
  }
  const pageQuery = (columns) => {
    // A ranked search counts what it ranks; the database counts a page it pages.
    let dbQuery = supabase
      .from(sourceName)
      .select(selectFields, clientRankedSearch ? undefined : { count: "estimated" });
    dbQuery = applyFilters(dbQuery, filters);
    if (collectorQuery) {
      // The name and number usually live in separate columns. Retrieve bounded
      // number candidates, then require the full identity before ranking them.
      // A104/A105 (2026-11-01): search the card's own number alone; the stored
      // column may or may not include the "/total" part. The full identity is
      // still required client-side before a row ranks.
      dbQuery = dbQuery.or(collectorNumberClauses(collectorQuery.collectorNumber));
    } else if (orClause) {
      dbQuery = dbQuery.or(orClause);
    }
    dbQuery = applyDbSort(dbQuery, sort, columns);
    return withAbortSignal(dbQuery.range(rangeStart, rangeEnd), signal);
  };
  let { data, error, count } = await pageQuery(sortColumns);
  // A database without the sort columns yet answers in the plain order, for the rest of the session.
  if (error && sortColumns && MISSING_SORT_COLUMN.test(`${error.message || ""} ${error.details || ""} ${error.hint || ""}`)) {
    gameSearchSortColumnsMissing = true;
    ({ data, error, count } = await pageQuery(null));
  }
  if (error) throw error;

  let priorityRows = [];
  // Scanner (Nov 23 2026): a common number like "4" exists in almost every set, so
  // the bounded number query can miss the right card. Also fetch rows with this
  // number whose name contains the start of the longest name word (OCR keeps short
  // runs right more often than whole words), so the right card is always a candidate.
  const nameHint = collectorQuery ? collectorNameHint(collectorQuery.requiredWords) : "";
  if (collectorQuery && nameHint) {
    let hintQuery = supabase.from(sourceName).select(selectFields).limit(60);
    hintQuery = applyFilters(hintQuery, filters);
    hintQuery = hintQuery.or(collectorNumberClauses(collectorQuery.collectorNumber)).ilike("name", `%${nameHint}%`);
    const hintResult = await withAbortSignal(hintQuery, signal);
    if (hintResult.error) throw hintResult.error;
    priorityRows = hintResult.data || [];
  } else if (!collectorQuery && sort === "bestMatch" && searchTerms.length > 1 && !broadMultiTokenSearch) {
    const priorityClauses = buildPriorityTextClauses([exactTerm, ...searchTerms]);
    if (priorityClauses.length) {
      let priorityQuery = supabase
        .from(sourceName)
        .select(selectFields)
        .limit(Math.max(pageSize, 50));
      priorityQuery = applyFilters(priorityQuery, filters);
      priorityQuery = priorityQuery.or(priorityClauses.join(","));
      priorityQuery = withAbortSignal(priorityQuery, signal);
      const priorityResult = await priorityQuery;
      if (priorityResult.error) throw priorityResult.error;
      priorityRows = priorityResult.data || [];
    }
  }

  const fetched = data || [];
  if (clientRankedSearch) {
    const ranking = {
      rows: rankRows(filterRowsByProductGroup(dedupeRows([...fetched, ...priorityRows]), filters), analysis, exactTerm, sort),
      windowFull: fetched.length >= candidateLimit,
    };
    setCachedRanking(rankingKey, ranking);
    return rankedPage(ranking);
  }

  const moreInDb = fetched.length > pageSize;
  const pageRows = moreInDb ? fetched.slice(0, pageSize) : fetched;
  const rows = rankRows(filterRowsByProductGroup(dedupeRows(pageRows), filters), analysis, exactTerm, sort);
  // count=estimated is the exact count under the database's 1,000-row cap and the planner's guess at
  // or above it; the last page knows the total exactly.
  const dbCount = typeof count === "number" && Number.isFinite(count) ? count : null;
  const seen = pageOffset + pageRows.length;
  const exactDbCount = dbCount !== null && dbCount < 1000 ? dbCount : null;
  const total = !pageRows.length ? exactDbCount ?? dbCount ?? 0
    : exactDbCount !== null ? Math.max(exactDbCount, seen + (moreInDb ? 1 : 0))
      : !moreInDb ? seen
        : Math.max(dbCount ?? 0, seen + 1);

  return {
    rows,
    count: total,
    hasMore: moreInDb,
    countIsEstimate: exactDbCount === null && moreInDb,
    exactCount: 0,
    exactMiss: false,
    aliasHints: analysis.didYouMean,
    phase: matchMode,
  };
}

async function runSearchAgainstSource({ supabase, sourceName, query, barcode, mode, filters, sort, page, pageSize, selectFields = CATALOG_SELECT_FIELDS, textFields = TEXT_SEARCH_FIELDS, exactFields = EXACT_FIELDS, signal }) {
  const exactTerm = mode === "barcode" ? cleanCatalogSearch(barcode) || cleanCatalogSearch(query) : cleanCatalogSearch(query) || cleanCatalogSearch(barcode);
  if (isExactIdentifierMode(mode, exactTerm)) {
    const exactResult = await runExactIdentifierSearch({ supabase, sourceName, query, barcode, mode, filters, sort, page, pageSize, selectFields, exactFields, signal });
    // A later page past the last match is an empty page of this search, not a reason to search the words.
    if (exactResult.count) return exactResult;
    const fallbackResult = await runTextSearchAgainstSource({
      supabase,
      sourceName,
      query: exactTerm,
      barcode: "",
      mode: "general",
      filters,
      sort,
      page,
      pageSize,
      selectFields,
      textFields,
      matchMode: "fuzzy",
      signal,
    });
    return {
      ...fallbackResult,
      exactMiss: true,
      phase: "exact+catalog-fallback",
    };
  }

  // The RPC path is fast when tuned, but a timed-out RPC surfaces as a noisy
  // browser 500 during beta. The lightweight view search is safer for mobile
  // add flows and still preserves pagination/filtering.

  return runTextSearchAgainstSource({ supabase, sourceName, query, barcode, mode, filters, sort, page, pageSize, selectFields, textFields, matchMode: "fuzzy", signal });
}

/**
 * Every printing of the named cards, with what the catalog knows about each one
 * (release date, HP, attack names), for picking a card whose printed number could
 * not be read (Nov 26 2026, see utils/cardClueMatch.mjs). Up to three names. A name
 * matches the plain card and its variant rows ("Golurk", "Golurk - 123/086",
 * "Golurk (Master Ball Pattern)"), not other cards that start the same ("Golurk V").
 * Returns { rows, facts }: catalog rows, and tcg_card_details rows to pass to cardFactsFromDetails.
 */
// Nov 26 2026 (dark foil cards): species is the name from the card's Pokédex line, so any
// card of that species is fetched ("Skitty" and "Erika's Skitty"), first from the sets whose
// code was read from the card.
// language: the catalog language to look in ("English" unless asked; "" for every language).
export async function fetchCardsForClues({ supabase, names = [], species = "", setCodes = [], limit = 240, language = "English", signal } = {}) {
  const tidy = (name) => String(name || "").replace(/["\\,()*%]/g, " ").replace(/\s+/g, " ").trim();
  const wanted = [...new Set((Array.isArray(names) ? names : []).map(tidy).filter((name) => name.length >= 3))].slice(0, 3);
  const kind = tidy(species);
  const codes = [...new Set((Array.isArray(setCodes) ? setCodes : []).map((code) => String(code || "").toUpperCase()).filter((code) => /^[A-Z0-9]{2,6}$/.test(code)))].slice(0, 4);
  if (!supabase || (!wanted.length && kind.length < 3)) return { rows: [], facts: [] };
  const run = async (build) => {
    let request = build(supabase.from(CATALOG_SEARCH_VIEW).select(CATALOG_SELECT_FIELDS));
    if (language) request = request.eq("language", language);
    if (signal) request = request.abortSignal(signal);
    const { data, error } = await request;
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  };
  const found = [];
  // Dec 12 2026: and with a tag in brackets ("Professor's Research [Professor Oak]"), see pickCardByClues.
  // The bundled name list keeps names without apostrophes ("Lillies Pearl") and the reader snaps
  // to it, while the catalog has "Lillie's Pearl": a word ending in s is also asked as a possessive.
  const possessive = (name) => (name.includes("'") ? name : name.replace(/\b([A-Za-z]{3,})s\b/g, "$1's"));
  const asked = [...new Set(wanted.flatMap((name) => [name, possessive(name)]))];
  const clauses = asked.flatMap((name) => [`name.eq."${name}"`, `name.ilike."${name} -%"`, `name.ilike."${name} (%"`, `name.ilike."${name} [%"`]);
  if (kind.length >= 3) {
    // The read set first, so a much-printed species (Pikachu) cannot crowd the right card out of the limit.
    if (codes.length) found.push(...await run((query) => query.in("set_code", codes).ilike("name", `%${kind}%`).limit(60)).catch(() => []));
    clauses.push(`name.ilike."%${kind}%"`);
  }
  if (clauses.length) found.push(...await run((query) => query.or(clauses.join(",")).limit(limit)));
  const seenIds = new Set();
  const rows = found.filter((row) => row?.id && !seenIds.has(row.id) && seenIds.add(row.id));
  // A batch that fails leaves its cards without facts: the rows can still be told apart by pieces of the number.
  const facts = await fetchCardFacts({ supabase, ids: [...seenIds], signal });
  return { rows, facts };
}

/**
 * What the catalog knows about these cards (release date, HP, attack names): tcg_card_details
 * rows for cardFactsFromDetails, in batches of 100.
 * Nov 29 2026 (speeds): the batches are asked at once instead of one after another. A batch
 * that fails is left out; the others still count.
 */
export async function fetchCardFacts({ supabase, ids = [], signal } = {}) {
  const wanted = [...new Set((Array.isArray(ids) ? ids : []).filter(Boolean).map(String))];
  if (!supabase || !wanted.length) return [];
  const batches = [];
  for (let at = 0; at < wanted.length; at += 100) batches.push(wanted.slice(at, at + 100));
  const answers = await Promise.all(batches.map(async (batch) => {
    let detailRequest = supabase
      .from("tcg_card_details")
      .select("catalog_product_id, published:raw_source->group->>publishedOn, released:raw_source->set->>releaseDate, facts:raw_source->product->extendedData")
      .in("catalog_product_id", batch);
    if (signal) detailRequest = detailRequest.abortSignal(signal);
    const { data: details, error: detailError } = await detailRequest;
    return detailError ? [] : details || [];
  }));
  return answers.flat();
}

/**
 * Every card with this printed number, with what the catalog knows about each one,
 * for a scan whose number was read but whose name was not (Nov 27 2026, see
 * pickCardByNumber in utils/cardClueMatch.mjs). A number belongs to very few cards.
 * Returns { rows, facts } like fetchCardsForClues.
 * withFacts: false leaves the facts out (facts: null). Nov 29 2026 (speeds): a card whose
 * name and number were both read is settled from the rows alone, so the scanner asks for the
 * facts (fetchCardFacts) only when it needs them, one round trip less for most cards.
 */
export async function fetchCardsByNumber({ supabase, number = "", limit = 60, language = "English", signal, withFacts = true } = {}) {
  const spellings = exactNumberSpellings(number);
  if (!supabase || !spellings.length) return { rows: [], facts: [] };
  // Exact spellings, not patterns: the catalog finds these by its card-number index.
  let request = supabase.from(CATALOG_SEARCH_VIEW).select(CATALOG_SELECT_FIELDS).in("card_number", spellings).limit(limit);
  if (language) request = request.eq("language", language);
  if (signal) request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  const rows = Array.isArray(data) ? data : [];
  if (!withFacts) return { rows, facts: null };
  // A batch that fails leaves its cards without facts: the name read from the card can still tell the rows apart.
  const facts = await fetchCardFacts({ supabase, ids: rows.map((row) => row.id), signal });
  return { rows, facts };
}

// Whether a search has a page after this one: what the search found out (one row past the page, or the
// ranked list), else the count.
function catalogResultHasMore(result = {}, page = 1, pageSize = CATALOG_PAGE_SIZE) {
  return typeof result.hasMore === "boolean" ? result.hasMore : page * pageSize < Number(result.count || 0);
}

// What the count is (#16, Dec 12 2026): "exact"; "estimate", the database's guess for a search with a
// thousand or more matches; or "atLeast", a ranked search whose matches fill its window.
function catalogResultCountKind(result = {}) {
  if (result.countIsLowerBound) return "atLeast";
  if (result.countIsEstimate) return "estimate";
  return "exact";
}

export async function searchPokemonCatalog({
  supabase,
  query = "",
  barcode = "",
  mode = "general",
  productGroup = "All",
  productType = "All",
  setName = "All",
  dataFilter = "All",
  rarity = "All",
  sort = "bestMatch",
  page = 1,
  pageSize = CATALOG_PAGE_SIZE,
  force = false,
  signal,
  allowCompatibilityFallback = true,
  // Nov 27 2026: "auto" searches English items, or the language the search asks for
  // ("pikachu japanese", "jp pikachu", "sv2a pikachu"), and every language when nothing
  // English matches. A language name searches that language's catalog only; "All" every language.
  language = "auto",
  // Nov 29 2026: which game to search (see catalogSearchScope in utils/catalogGames.mjs).
  // "pokemon" (the default) searches exactly as before; the Market search box passes "auto".
  game = "pokemon",
} = {}) {
  const scope = catalogSearchScope({ choice: game, query });
  const otherGames = scope.game !== "pokemon";
  const asked = language && language !== "auto" && language !== "All" ? String(language) : "";
  // Nov 28 2026: a search in the Japanese catalog by choice (the Language filter, a Korean card)
  // still reads a set code ("sv2a pikachu") and drops a language word ("pikachu japanese"). So does
  // one in the Traditional Chinese catalog, whose sets print the same codes (Dec 13 2026).
  const askedJapanese = Boolean(asked) && ["Japanese", "Chinese (Traditional)"].includes(catalogLanguageFor(asked));
  // Other games are filed in English; their searches read every language and every set code.
  const said = !otherGames && askedJapanese ? { ...cardLanguageInQuery(query), language: "" }
    : otherGames || asked || language === "All" ? { language: "", query: otherGames ? scope.query : String(query || ""), setCode: "" }
    : cardLanguageInQuery(query);
  const wanted = asked || said.language;
  const languageScope = otherGames || language === "All" ? "" : wanted ? catalogLanguageFor(wanted) || "English" : "English";
  const searchQuery = said.query;
  const anyLanguageWhenEmpty = !otherGames && language === "auto" && !said.language;
  const filters = { productGroup, productType, setName, dataFilter, rarity, language: languageScope, setCode: said.setCode };
  if (!force && !hasCatalogSearchCriteria({ query, barcode, productGroup, productType, setName, dataFilter, rarity })) {
    return {
      skipped: true,
      rows: [],
      count: 0,
      page,
      pageSize,
      hasMore: false,
      exactCount: 0,
      exactMiss: false,
    };
  }

  const normalizedPageSize = Math.min(Math.max(1, Number(pageSize || CATALOG_SEARCH_DEFAULT_LIMIT)), 50);
  const cacheKey = catalogSearchCacheKey({ game: scope.fallback ? `${scope.game}+${CATALOG_GAME_OTHERS}` : scope.game, language: language === "auto" ? `auto:${languageScope}` : languageScope, setCode: said.setCode, query: searchQuery, barcode, mode, productGroup, productType, setName, dataFilter, rarity, sort, page, pageSize: normalizedPageSize, force, allowCompatibilityFallback });
  const cached = getCachedCatalogSearch(cacheKey);
  if (cached) {
    debugCatalogSearch("cache-hit", {
      query,
      normalizedQuery: cleanCatalogSearch(query || barcode),
      mode,
      sourceName: cached.sourceName,
      rows: cached.rows?.length || 0,
      elapsedMs: cached.elapsedMs,
      cache: "hit",
      fallback: cached.usedFallback,
      phase: cached.searchPhase,
    });
    return cached;
  }
  if (catalogInFlightRequests.has(cacheKey)) return catalogInFlightRequests.get(cacheKey);

  const startedAt = nowMs();
  const searchPromise = (async () => {
  try {
    const searchIn = (languageFilter, gameFilter = otherGames ? scope.game : "") => runSearchAgainstSource({
      supabase,
      sourceName: gameFilter ? ALL_GAMES_SEARCH_VIEW : CATALOG_SEARCH_VIEW,
      selectFields: gameFilter ? ALL_GAMES_SELECT_FIELDS : CATALOG_SELECT_FIELDS,
      query: searchQuery,
      barcode,
      mode,
      filters: { ...filters, language: languageFilter, game: gameFilter },
      sort,
      page,
      pageSize: normalizedPageSize,
      signal,
    });
    let result;
    try {
      result = await searchIn(languageScope);
    } catch (error) {
      // Another game's catalog is read from the newer view only: say so, never show Pokémon instead.
      if (otherGames && error?.name !== "AbortError") throw new Error("This game's catalog could not be reached. Please try again.");
      throw error;
    }
    let searchedLanguage = languageScope;
    let searchedGame = scope.game;
    // #16 (Dec 12 2026): "no match at all" (count 0), not "an empty page", decides each fallback, so
    // page 2 reads the catalog page 1 read (before, the fallbacks ran on page 1 only).
    const noMatch = (found) => !found.rows.length && !Number(found.count);
    // Nothing English matched a search that named no language: every language is looked in
    // (a Japanese-only card or box typed by its English name).
    if (anyLanguageWhenEmpty && noMatch(result)) {
      result = await searchIn("");
      searchedLanguage = "";
    }
    // Nothing in Pokémon (the Market search box): every other game is looked in, so
    // "Scar Mastermind" finds the Lorcana card. A catalog without other games keeps the empty page.
    // The app also asks for later pages with game "others" (searchedGame says so).
    if (scope.fallback && noMatch(result)) {
      try {
        const others = await searchIn("", CATALOG_GAME_OTHERS);
        if (others.rows.length) {
          result = others;
          searchedLanguage = "";
          searchedGame = CATALOG_GAME_OTHERS;
        }
      } catch (error) {
        if (error?.name === "AbortError") throw error;
      }
    }
    const payload = {
      ...result,
      page,
      pageSize: normalizedPageSize,
      hasMore: catalogResultHasMore(result, page, normalizedPageSize),
      countKind: catalogResultCountKind(result),
      usedFallback: false,
      sourceName: searchedGame === "pokemon" ? CATALOG_SEARCH_VIEW : ALL_GAMES_SEARCH_VIEW,
      searchedLanguage,
      searchedGame,
      searchedQuery: searchQuery,
      searchMode: mode,
      searchPhase: result.phase,
      elapsedMs: Math.round(nowMs() - startedAt),
      cacheHit: false,
      cacheState: "miss",
    };
    setCachedCatalogSearch(cacheKey, payload);
    debugCatalogSearch("complete", {
      query,
      normalizedQuery: cleanCatalogSearch(query || barcode),
      mode,
      sourceName: payload.sourceName,
      rows: payload.rows.length,
      elapsedMs: payload.elapsedMs,
      cache: "miss",
      fallback: false,
      phase: payload.searchPhase,
    });
    return payload;
  } catch (error) {
    const missingNewView = LANGUAGE_FIELD_ERROR.test(error?.message || "") || /catalog_search_lightweight|master_catalog|column .* does not exist|schema cache/i.test(error?.message || "");
    if (!missingNewView || !allowCompatibilityFallback) throw error;
    // The older catalog has no languages: English items, by the words searched.
    const result = await runSearchAgainstSource({
      supabase,
      sourceName: "pokemon_catalog_browse",
      query: searchQuery,
      barcode,
      mode,
      filters: { productGroup, productType, setName, dataFilter, rarity, legacyView: true },
      sort,
      page,
      pageSize: normalizedPageSize,
      signal,
      selectFields: LEGACY_CATALOG_SELECT_FIELDS,
      textFields: LEGACY_TEXT_SEARCH_FIELDS,
      exactFields: LEGACY_EXACT_FIELDS,
    });
    const payload = {
      ...result,
      page,
      pageSize: normalizedPageSize,
      hasMore: catalogResultHasMore(result, page, normalizedPageSize),
      countKind: catalogResultCountKind(result),
      usedFallback: true,
      sourceName: "pokemon_catalog_browse",
      searchMode: mode,
      searchPhase: result.phase,
      elapsedMs: Math.round(nowMs() - startedAt),
      cacheHit: false,
      cacheState: "miss",
    };
    setCachedCatalogSearch(cacheKey, payload);
    debugCatalogSearch("complete", {
      query,
      normalizedQuery: cleanCatalogSearch(query || barcode),
      mode,
      sourceName: payload.sourceName,
      rows: payload.rows.length,
      elapsedMs: payload.elapsedMs,
      cache: "miss",
      fallback: true,
      phase: payload.searchPhase,
    });
    return payload;
  }
  })().finally(() => catalogInFlightRequests.delete(cacheKey));

  catalogInFlightRequests.set(cacheKey, searchPromise);
  pruneMap(catalogInFlightRequests, CATALOG_IN_FLIGHT_MAX_ENTRIES);
  return searchPromise;
}

export async function getCatalogRecommendations({
  supabase,
  query = "",
  limit = CATALOG_RECOMMENDATION_LIMIT,
  productGroup = "All",
  dataFilter = "All",
  // #16 (Dec 12 2026): the game and language the search box searches (see searchPokemonCatalog).
  game = "pokemon",
  language = CATALOG_SEARCH_LANGUAGE_AUTO,
  mapRow,
  signal,
} = {}) {
  const cleaned = cleanCatalogSearch(query);
  const normalized = normalizeCatalogQuery(cleaned);
  const mode = detectCatalogSearchMode(cleaned);

  const exactIdentifier = isExactIdentifierMode(mode, cleaned);
  if (!supabase || (!normalized || (normalized.length < 2 && !exactIdentifier))) {
    return {
      query: cleaned,
      mode,
      suggestions: [],
      usedFallback: false,
      cached: false,
    };
  }

  const cached = getCachedCatalogRecommendations({ query: cleaned, productGroup, dataFilter, limit, game, language });
  if (cached) return { ...cached, cached: true };

  const aliasSuggestions = buildStaticAliasSuggestions(cleaned);
  const expandedTerms = expandCatalogAliases(cleaned);
  const result = await searchPokemonCatalog({
    supabase,
    query: cleaned,
    barcode: exactIdentifier ? cleaned : "",
    mode: mode === "id" ? "barcode" : mode,
    productGroup,
    dataFilter,
    game,
    language,
    sort: "bestMatch",
    page: 1,
    pageSize: Math.max(10, limit * 2),
    force: true,
    signal,
  });

  const rows = result.rows || [];
  const suggestions = [];
  const exactRows = rows.filter((row) =>
    rowMatchesExactId(row, cleaned) ||
    normalizeCatalogQuery(catalogRowTitle(row)) === normalized ||
    rowMatchesCardNumber(row, cleaned)
  );

  suggestions.push(...exactRows.slice(0, 3).map((row, index) => makeProductSuggestion(row, "Exact Matches", cleaned, index)));

  const barcodeRows = rows.filter((row) => rowMatchesExactId(row, cleaned));
  suggestions.push(...barcodeRows.slice(0, 2).map((row, index) => makeProductSuggestion(row, "Barcode / ID Matches", cleaned, index)));

  const cardRows = rows.filter((row) => row.card_number && rowMatchesCardNumber(row, cleaned));
  suggestions.push(...cardRows.slice(0, 3).map((row, index) => makeProductSuggestion(row, "Card Numbers", cleaned, index)));

  const productRows = rows
    .filter((row) => !exactRows.includes(row))
    .slice(0, 5);
  suggestions.push(...productRows.map((row, index) => makeProductSuggestion(row, "Products", cleaned, index)));

  const setNames = new Map();
  for (const row of rows) {
    const setName = catalogRowSet(row);
    if (!setName) continue;
    const setKey = normalizeCatalogQuery(setName);
    const matches = [normalized, ...expandedTerms.map(normalizeCatalogQuery)].some((term) => term && (setKey.includes(term) || term.includes(setKey)));
    if (!matches && setNames.size >= 3) continue;
    if (!setNames.has(setKey)) {
      setNames.set(setKey, {
        id: `set-${setKey}`,
        section: "Sets / Expansions",
        type: "Set",
        label: setName,
        description: "Search this set or expansion",
        badge: "Set",
        searchValue: setName,
        mode: "set",
      });
    }
  }
  suggestions.push(...[...setNames.values()].slice(0, 3));

  const productTypes = new Map();
  for (const row of rows) {
    const productType = catalogRowProductType(row);
    if (!productType) continue;
    const typeKey = normalizeCatalogQuery(productType);
    if (!productTypes.has(typeKey)) {
      productTypes.set(typeKey, {
        id: `type-${typeKey}`,
        section: "Product Types",
        type: "Product Type",
        label: productType,
        description: "Filter by this product type",
        badge: "Type",
        searchValue: productType,
        mode: "productType",
      });
    }
  }
  suggestions.push(...[...productTypes.values()].slice(0, 3));
  suggestions.push(...aliasSuggestions);

  const order = {
    "Exact Matches": 1,
    "Barcode / ID Matches": 2,
    "Card Numbers": 3,
    Products: 4,
    "Sets / Expansions": 5,
    "Product Types": 6,
    "Did You Mean?": 7,
    "Suggested Shorthand": 8,
  };

  const uniqueSuggestions = dedupeRecommendations(suggestions)
    .sort((a, b) => (order[a.section] || 99) - (order[b.section] || 99))
    .slice(0, limit)
    .map((suggestion) => ({
      ...suggestion,
      product: suggestion.product && mapRow ? mapRow(suggestion.product) : suggestion.product,
    }));

  const payload = {
    query: cleaned,
    mode,
    suggestions: uniqueSuggestions,
    usedFallback: Boolean(result.usedFallback),
    cached: false,
    elapsedMs: result.elapsedMs,
    sourceName: result.sourceName,
    searchPhase: result.searchPhase,
    cacheState: result.cacheState,
  };
  setCachedCatalogRecommendations({ query: cleaned, productGroup, dataFilter, limit, game, language }, payload);
  return payload;
}
