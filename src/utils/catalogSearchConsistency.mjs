// Tracker #16 (Dec 12 2026): the rules that keep a catalog search's count, page and filters the same
// on every screen that searches the catalog (Market, the Catalog page, and the add pickers).
// Pure: App.jsx and the result screens call these.
import { catalogRowFitsSearchLanguage } from "./cardLanguage.mjs";
import { catalogRowGame } from "./catalogGames.mjs";
import { detectCatalogSearchMode } from "../services/pokemonCatalogSearchCore.js";

/**
 * The search mode a search runs in, the same on every page (#16 problem 9). Submitting a search used the
 * mode its words suggest (a card number, shorthand, an id), but the next page and filter changes searched
 * in "general" mode, which the catalog search treats differently (only "general" runs the broad
 * many-word search), so page 2 could come from a different search than page 1.
 */
export function catalogSearchModeFor(query = "", barcode = "") {
  if (String(barcode || "").trim()) return "barcode";
  const mode = detectCatalogSearchMode(query);
  return mode === "id" ? "barcode" : mode;
}

/** True for a row of another game (Lorcana, One Piece, ...). A row whose game is not recorded counts as Pokémon. */
export function catalogRowIsOtherGame(row = {}) {
  const game = catalogRowGame(row);
  return Boolean(game) && game !== "pokemon" && game !== "unspecified";
}

/**
 * The search's Language choice is for Pokémon cards. Other games are filed in English and the Market hides
 * the choice when another game is picked, so a leftover "Japanese only" must not hide another game's rows.
 */
export function catalogRowFitsLanguageChoice(row = {}, choice) {
  return catalogRowIsOtherGame(row) || catalogRowFitsSearchLanguage(row, choice);
}

/** The words a picker search is for, compared without case or extra spaces. */
export function catalogPickerQueryKey(query = "") {
  return String(query || "").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * What a result count says once the app's own filters (era, year, printing, condition, owned, watched,
 * price history, value range) have narrowed the page the catalog sent. The catalog's own count does not
 * know those filters, so the count says how many of this page are left instead of hiding the difference.
 *   total   the catalog's count for the search (null when it did not say)
 *   loaded  rows the catalog sent for this page
 *   shown   rows left after the app's own filters
 *   page    the page number, when the screen does not show it elsewhere
 */
/**
 * A count in words (#16 problem 3, Dec 12 2026): "120"; "about 12449", the database's guess for a search
 * with a thousand or more matches (kind "estimate"); "at least 180", a ranked search whose matches fill
 * its window (kind "atLeast"); "many" when there is no count.
 */
export function catalogCountWords(total = null, kind = "exact") {
  if (total === null || total === undefined || total === "" || !Number.isFinite(Number(total))) return "many";
  const count = Math.max(0, Math.floor(Number(total)));
  if (kind === "estimate") return `about ${count}`;
  if (kind === "atLeast") return `at least ${count}`;
  return String(count);
}

export function catalogResultCount({ total = null, loaded = 0, shown = 0, query = "", page = null, kind = "exact" } = {}) {
  const totalNumber = total === null || total === undefined || total === "" || !Number.isFinite(Number(total))
    ? null
    : Math.max(0, Math.floor(Number(total)));
  const loadedRows = Math.max(0, Math.floor(Number(loaded) || 0));
  const shownRows = Math.max(0, Math.min(Math.floor(Number(shown) || 0), loadedRows));
  const filtered = loadedRows > 0 && shownRows < loadedRows;
  const allHidden = loadedRows > 0 && shownRows === 0;
  const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
  const cleanQuery = String(query || "").trim();
  const words = catalogCountWords(totalNumber, kind);
  const countLabel = `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
  const exactNumber = totalNumber !== null && kind !== "estimate" && kind !== "atLeast";
  const headline = `${totalNumber === null ? "Many catalog results" : exactNumber ? plural(totalNumber, "catalog result") : `${countLabel} catalog results`}${cleanQuery ? ` for “${cleanQuery}”` : ""}.`;
  const pageNumber = Number(page) >= 1 ? Math.floor(Number(page)) : null;
  const where = pageNumber ? `on page ${pageNumber}` : "on this page";
  return {
    total: totalNumber,
    countLabel,
    loaded: loadedRows,
    shown: shownRows,
    filtered,
    allHidden,
    headline,
    pageNote: loadedRows ? (filtered ? `${shownRows} of the ${loadedRows} ${where} fit your filters.` : `Showing ${loadedRows} ${where}.`) : "",
    filterNote: filtered ? `${shownRows} of the ${loadedRows} ${where} fit your filters.` : "",
    emptyTitle: allHidden ? `None of the ${plural(loadedRows, "result")} ${where} fit your filters.` : "",
  };
}

/** The app's own filters that the catalog search does not apply (each narrows the page it sent). */
export const CATALOG_CLIENT_FILTER_DEFAULTS = Object.freeze({
  era: "All",
  year: "All",
  variant: "All",
  condition: "All",
  graded: "All",
  owned: "All",
  watchlist: "All",
  history: "All",
  minValue: "",
  maxValue: "",
});

/** True when any of the app's own filters is set. */
export function catalogClientFiltersActive(filters = {}) {
  return Object.entries(CATALOG_CLIENT_FILTER_DEFAULTS).some(([key, empty]) => {
    const value = filters[key];
    return value !== undefined && value !== null && String(value) !== String(empty);
  });
}
