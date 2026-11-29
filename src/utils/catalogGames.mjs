import { COLLECTIBLE_GAMES, getRecordGame, normalizeCollectibleGame } from "./collectibleGames.mjs";

// Which game a catalog search reads (Nov 29 2026, every game in the catalog).
//
// The catalog holds every game TCGCSV lists for the games in collectibleGames.mjs; which ones are
// loaded is decided in the database (public.catalog_tcgcsv_categories, read through
// catalog_game_sets), so turning a game on needs no app release.
//
// Search choices:
//   "pokemon"  Pokémon only, exactly as before. The default for every caller that does not ask,
//              so the scanner, barcode lookups and receipt matching never meet another game.
//   "auto"     The Market search box: Pokémon first; a game's name in the words ("lorcana scar",
//              "mtg black lotus") searches that game; nothing in Pokémon tries every other game.
//   a game id  That game only ("lorcana", "one-piece", ...).
//   "all"      Every game.
//   "others"   Every game but Pokémon (the later pages of an "auto" search that fell back).
export const CATALOG_GAME_AUTO = "auto";
export const CATALOG_GAME_ALL = "all";
/** The filter a search falls back to when Pokémon finds nothing: every game but Pokémon. */
export const CATALOG_GAME_OTHERS = "others";

const GAME_IDS = new Set(COLLECTIBLE_GAMES.map((game) => game.id));
const MAX_GAME_WORDS = 6;

function words(value) {
  return String(value ?? "").trim().split(/\s+/).filter(Boolean);
}

/**
 * A game named at the start or the end of a search ("lorcana scar", "black lotus mtg",
 * "Yu-Gi-Oh! dark magician"). Returns { game, query } with the game's words taken out, or null.
 * A Pokémon name is not taken out: Pokémon product names carry the word ("Pokemon TCG: ...").
 */
export function gameInQuery(query = "") {
  const tokens = words(query);
  if (!tokens.length) return null;
  const tryRange = (from, to) => {
    const game = normalizeCollectibleGame(tokens.slice(from, to).join(" "));
    return game !== "unspecified" ? game : null;
  };
  for (let size = Math.min(MAX_GAME_WORDS, tokens.length); size >= 1; size -= 1) {
    const leading = tryRange(0, size);
    if (leading) return leading === "pokemon" ? null : { game: leading, query: tokens.slice(size).join(" ") };
    const trailing = tryRange(tokens.length - size, tokens.length);
    if (trailing) return trailing === "pokemon" ? null : { game: trailing, query: tokens.slice(0, tokens.length - size).join(" ") };
  }
  return null;
}

/**
 * What a search with this choice reads: { game, query, fallback }.
 *   game:     "pokemon", a game id, or "all"
 *   query:    the words to search (a game's name taken out)
 *   fallback: true when nothing in Pokémon should try every other game
 */
export function catalogSearchScope({ choice = "pokemon", query = "" } = {}) {
  const text = String(query ?? "");
  if (choice === CATALOG_GAME_ALL || choice === CATALOG_GAME_OTHERS) return { game: choice, query: text, fallback: false };
  if (choice === CATALOG_GAME_AUTO) {
    const named = gameInQuery(text);
    return named ? { game: named.game, query: named.query, fallback: false } : { game: "pokemon", query: text, fallback: true };
  }
  if (choice !== "pokemon" && GAME_IDS.has(choice)) {
    const named = gameInQuery(text);
    return { game: choice, query: named?.game === choice ? named.query : text, fallback: false };
  }
  return { game: "pokemon", query: text, fallback: false };
}

/** A game's display name ("Disney Lorcana"), or "" for an id the app does not list. */
export function catalogGameName(id) {
  return COLLECTIBLE_GAMES.find((game) => game.id === id)?.name || "";
}

/** The game of a catalog row: its game column when the view has one, else what the row says. */
export function catalogRowGame(row = {}) {
  const column = typeof row?.game === "string" ? row.game.trim() : "";
  if (column && GAME_IDS.has(column)) return column;
  return getRecordGame(row);
}

/**
 * The Market search's Game choices: Pokémon (Pokémon first, as described above), each game
 * the catalog has, in the app's order, then All games once another game is there.
 */
export function catalogGameOptions(availableGames = []) {
  const available = new Set(availableGames);
  const others = COLLECTIBLE_GAMES.filter((game) => game.id !== "pokemon" && available.has(game.id)).map((game) => ({ value: game.id, label: game.name }));
  return [{ value: CATALOG_GAME_AUTO, label: "Pokémon" }, ...others, ...(others.length ? [{ value: CATALOG_GAME_ALL, label: "All games" }] : [])];
}

/** "Pokémon, Disney Lorcana and One Piece": the games with a live catalog, Pokémon first. */
export function catalogGamesList(availableGames = []) {
  const available = new Set(availableGames);
  const names = COLLECTIBLE_GAMES.filter((game) => game.id === "pokemon" || available.has(game.id)).map((game) => game.name);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
}

/** The game choice a saved value stands for, or the default when the game is not offered. */
export function validCatalogGameChoice(value, availableGames = []) {
  if (value === CATALOG_GAME_AUTO || value === CATALOG_GAME_ALL) return value;
  return value !== "pokemon" && GAME_IDS.has(value) && availableGames.includes(value) ? value : CATALOG_GAME_AUTO;
}
