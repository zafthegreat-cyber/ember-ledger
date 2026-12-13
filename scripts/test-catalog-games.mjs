// Every game in the catalog (Nov 29 2026, owner: "add Lorcana", then "add one piece", "add all of
// them"). Which game a search reads, the Market's Game choice, other games' sets and checklists on
// the Sets tab, and the rule that Pokémon searches (the scanner's above all) read exactly as before.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import {
  CATALOG_GAME_ALL, CATALOG_GAME_AUTO, CATALOG_GAME_OTHERS, catalogGameName, catalogGameOptions, catalogGamesList,
  catalogRowGame, catalogSearchScope, gameInQuery, validCatalogGameChoice,
} from "../src/utils/catalogGames.mjs";
import { COLLECTIBLE_GAMES, getRecordGame } from "../src/utils/collectibleGames.mjs";
import {
  GAME_ITEMS_VIEW, GAME_SETS_VIEW, catalogRowAsSetProduct, createGameSetCatalogLoader, createGameSetsReader, gameSetKey, gameSetsAsKnownSets, gamesWithSets,
} from "../src/services/gameCatalog.mjs";
import { buildCollectionSetRows } from "../src/utils/collectionSets.mjs";
import { createSetCatalogItemSeed } from "../src/utils/setCatalog.mjs";

const flat = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\s+/g, " ");
const has = (source, piece, why) => assert.ok(source.includes(piece), `${why}: missing "${piece}"`);

// A Supabase stand-in: every call is recorded; rows are filtered by the eq/neq filters it was given.
// planned: the count a planned-count request (select with head: true) answers; the row count without it.
// failPage(request): an error for a page request, or nothing.
function fakeClient(tables, { planned, failPage } = {}) {
  const asked = [];
  return {
    asked,
    from(source) {
      const request = { source, calls: [] };
      asked.push(request);
      const query = new Proxy({}, {
        get(_, method) {
          if (method === "then") {
            return (done, fail) => {
              const range = request.calls.find(([name]) => name === "range");
              let rows = (tables[source] || []).filter((row) => request.calls.every(([name, column, value]) => (
                name === "eq" ? row[column] === value : name === "neq" ? row[column] !== value : true
              )));
              const count = rows.length;
              if (isHead(request)) return Promise.resolve({ data: null, error: null, count: planned ?? count }).then(done, fail);
              const error = failPage?.(request);
              if (error) return Promise.resolve({ data: null, error, count: null }).then(done, fail);
              if (range) rows = rows.slice(range[1], range[2] + 1);
              return Promise.resolve({ data: rows, error: null, count }).then(done, fail);
            };
          }
          return (...args) => { request.calls.push([method, ...args]); return query; };
        },
      });
      return query;
    },
  };
}
const filtersOf = (request) => request.calls.filter(([name]) => name === "eq" || name === "neq").map(([name, column, value]) => `${name} ${column} ${value}`);
const isHead = (request) => request.calls.some(([name, , options]) => name === "select" && options?.head === true);
const ordersOf = (request) => request.calls.filter(([name]) => name === "order").map(([, column]) => column);

test("a game named in a search, and the words left to search", () => {
  assert.deepEqual(gameInQuery("lorcana scar"), { game: "lorcana", query: "scar" });
  assert.deepEqual(gameInQuery("Scar Mastermind Lorcana"), { game: "lorcana", query: "Scar Mastermind" });
  assert.deepEqual(gameInQuery("mtg black lotus"), { game: "magic", query: "black lotus" });
  assert.deepEqual(gameInQuery("one piece luffy"), { game: "one-piece", query: "luffy" });
  assert.equal(gameInQuery("pokemon charizard"), null, "Pokémon product names carry the word: it is searched as typed");
  assert.equal(gameInQuery("charizard ex"), null);
  assert.equal(gameInQuery(""), null);

  assert.deepEqual(catalogSearchScope({}), { game: "pokemon", query: "", fallback: false }, "no choice: Pokémon, as before");
  assert.deepEqual(catalogSearchScope({ choice: "pokemon", query: "lorcana scar" }), { game: "pokemon", query: "lorcana scar", fallback: false }, "the scanner's Pokémon search never changes game");
  assert.deepEqual(catalogSearchScope({ choice: CATALOG_GAME_AUTO, query: "pikachu" }), { game: "pokemon", query: "pikachu", fallback: true });
  assert.deepEqual(catalogSearchScope({ choice: CATALOG_GAME_AUTO, query: "lorcana scar" }), { game: "lorcana", query: "scar", fallback: false });
  assert.deepEqual(catalogSearchScope({ choice: "lorcana", query: "lorcana scar" }), { game: "lorcana", query: "scar", fallback: false });
  assert.deepEqual(catalogSearchScope({ choice: "lorcana", query: "mtg scar" }), { game: "lorcana", query: "mtg scar", fallback: false }, "a picked game keeps another game's words");
  assert.deepEqual(catalogSearchScope({ choice: CATALOG_GAME_ALL, query: "scar" }), { game: "all", query: "scar", fallback: false });
  assert.deepEqual(catalogSearchScope({ choice: CATALOG_GAME_OTHERS, query: "scar" }), { game: "others", query: "scar", fallback: false });
  assert.deepEqual(catalogSearchScope({ choice: "klingon", query: "scar" }), { game: "pokemon", query: "scar", fallback: false });
});

test("the Market's Game choice and the games named in copy", () => {
  assert.deepEqual(catalogGameOptions([]), [{ value: "auto", label: "Pokémon" }], "only Pokémon: no choice to make");
  assert.deepEqual(catalogGameOptions(["one-piece", "lorcana"]).map((option) => option.value), ["auto", "one-piece", "lorcana", "all"], "the app's game order");
  assert.equal(catalogGamesList([]), "Pokémon");
  assert.equal(catalogGamesList(["lorcana", "one-piece"]), "Pokémon, One Piece and Disney Lorcana");
  assert.equal(catalogGameName("lorcana"), "Disney Lorcana");
  assert.equal(catalogGameName("klingon"), "");
  assert.equal(validCatalogGameChoice("lorcana", ["lorcana"]), "lorcana");
  assert.equal(validCatalogGameChoice("magic", ["lorcana"]), "auto", "a game the catalog does not hold falls back");
  assert.equal(validCatalogGameChoice("pokemon", ["lorcana"]), "auto");
  assert.equal(validCatalogGameChoice("all", []), "all");
  assert.equal(catalogRowGame({ game: "lorcana", category: "Pokemon" }), "lorcana", "the game column wins");
  assert.equal(catalogRowGame({ category: "Disney Lorcana" }), "lorcana");
});

test("every game the database lists is a game the app knows, by id and by name", () => {
  const migration = readFileSync(new URL("../supabase/migrations/20261129030000_catalog_games.sql", import.meta.url), "utf8");
  const rows = [...migration.matchAll(/\(\s*(\d+),\s*'([^']+)',\s*'([^']+)',\s*'(English|Japanese)',\s*(true|false)\)/g)].map(([, category, game, name, language, enabled]) => ({ category: Number(category), game, name, language, enabled: enabled === "true" }));
  assert.equal(rows.length, 14, "Pokémon's two categories and 12 other games");
  const ids = new Set(COLLECTIBLE_GAMES.map((game) => game.id));
  for (const row of rows) {
    assert.ok(ids.has(row.game), `${row.game} is in collectibleGames.mjs`);
    assert.equal(getRecordGame({ category: row.name }), row.game, `"${row.name}" (the view's category) reads as ${row.game}`);
    assert.equal(getRecordGame({ tcgGame: row.game }), row.game);
  }
  assert.deepEqual(new Set(rows.map((row) => row.game)), new Set(COLLECTIBLE_GAMES.map((game) => game.id)), "every app game has a category");
  assert.deepEqual(rows.filter((row) => row.enabled).map((row) => row.category), [3, 85, 71, 68], "this release loads Lorcana and One Piece");
});

test("another game's sets on the Sets tab, and a checklist card added from one", () => {
  const sets = gameSetsAsKnownSets([
    { game: "lorcana", game_name: "Disney Lorcana", set_name: "The First Chapter", set_code: "TFC", release_date: "2023-08-18T00:00:00", card_count: 216, sealed_count: 14 },
    { game: "one-piece", game_name: "One Piece", set_name: "Romance Dawn", set_code: "OP01", release_date: "2022-12-02", card_count: 0, sealed_count: 3 },
    { game: "pokemon", set_name: "Base Set" },
    { game: "lorcana", set_name: "" },
  ]);
  assert.deepEqual(sets, [
    { name: "The First Chapter", tcgGame: "lorcana", code: "TFC", releaseDate: "2023-08-18", total: 216, catalogCards: 216, catalogSealed: 14 },
    { name: "Romance Dawn", tcgGame: "one-piece", code: "OP01", releaseDate: "2022-12-02", catalogCards: 0, catalogSealed: 3 },
  ], "Pokémon's sets ship with the app; no total without a card count");
  assert.deepEqual(gamesWithSets([{ game: "lorcana" }, { game: "one-piece" }, { game: "one-piece" }, { game: "pokemon" }]), ["one-piece", "lorcana"]);

  const rows = buildCollectionSetRows({ knownSets: sets });
  const lorcana = rows.find((row) => row.name === "The First Chapter");
  assert.ok(lorcana, "the set has a row");
  assert.equal(lorcana.key, gameSetKey("lorcana", "The First Chapter"), "the loader is asked by the row's own key");
  assert.equal(lorcana.gameId, "lorcana");
  assert.equal(rows.find((row) => row.name === "Romance Dawn").key, gameSetKey("one-piece", "Romance Dawn"));

  const product = catalogRowAsSetProduct({ id: "mci-1", tcgplayer_product_id: 485360, name: "Scar - Mastermind", catalog_item_type: "card", set_name: "The First Chapter", set_code: "TFC", card_number: "1/204", rarity: "Super Rare", product_type: "Cards", image_url: "https://tcgplayer-cdn.tcgplayer.com/product/485360_200w.jpg", market_price: "3.25", last_price_checked: "2026-11-29T03:00:00Z", language: "English", game: "lorcana" });
  assert.deepEqual(product, { id: "mci-1", name: "Scar - Mastermind", tcgplayerProductId: "485360", catalogType: "card", setName: "The First Chapter", setCode: "TFC", language: "English", cardNumber: "1/204", rarity: "Super Rare", productType: "Cards", imageUrl: "https://tcgplayer-cdn.tcgplayer.com/product/485360_200w.jpg", marketSource: "TCGCSV", priceCheckedAt: "2026-11-29T03:00:00Z", marketStatus: "cached", tcgGame: "lorcana", marketPrice: 3.25 });
  const sealed = catalogRowAsSetProduct({ id: "mci-2", name: "The First Chapter Booster Box", catalog_item_type: "sealed", card_number: "", market_price: null, game: "lorcana" });
  assert.equal(sealed.catalogType, "sealed");
  assert.equal(sealed.marketStatus, "unknown");
  assert.equal("marketPrice" in sealed, false, "no price is not a price of 0");

  const seed = createSetCatalogItemSeed(lorcana, product);
  assert.equal(seed.tcgGame, "lorcana", "the item added from the checklist is a Lorcana item");
  assert.equal(getRecordGame(seed), "lorcana");
  assert.equal(seed.marketPrice, 3.25);
});

test("a game's checklist is read from the database; Pokémon's stays the bundled one", async () => {
  const items = Array.from({ length: 1500 }, (_, index) => ({ id: `mci-${String(index).padStart(4, "0")}`, name: `Card ${index}`, catalog_item_type: index % 100 === 0 ? "sealed" : "card", set_name: "The First Chapter", game: "lorcana", language: "English" }));
  items.push({ id: "mci-x", name: "Other set", catalog_item_type: "card", set_name: "Rise of the Floodborn", game: "lorcana" });
  const supabase = fakeClient({ [GAME_ITEMS_VIEW]: items });
  const handed = [];
  const loader = createGameSetCatalogLoader({ supabase, sets: gameSetsAsKnownSets([{ game: "lorcana", set_name: "The First Chapter", card_count: 1485 }]), fallback: async (key) => { handed.push(key); return { available: true, products: ["bundled"] }; } });

  assert.deepEqual(await loader("pokemon:base set"), { available: true, products: ["bundled"] });
  assert.deepEqual(handed, ["pokemon:base set"]);
  assert.equal(supabase.asked.length, 0, "a Pokémon checklist never reads the database");

  const checklist = await loader(gameSetKey("lorcana", "The First Chapter"));
  assert.equal(checklist.available, true);
  assert.equal(checklist.products.length, 1500, "read 1,000 at a time until the set ends");
  assert.equal(checklist.sealed, 15);
  assert.equal(checklist.cards, 1485);
  assert.equal(supabase.asked.length, 2);
  for (const request of supabase.asked) {
    assert.equal(request.source, GAME_ITEMS_VIEW);
    assert.deepEqual(filtersOf(request), ["eq game lorcana", "eq set_name The First Chapter"]);
  }
  await loader(gameSetKey("lorcana", "The First Chapter"));
  assert.equal(supabase.asked.length, 2, "a checklist is kept once read");
  assert.deepEqual(await createGameSetCatalogLoader({ supabase: null, sets: gameSetsAsKnownSets([{ game: "lorcana", set_name: "The First Chapter" }]) })(gameSetKey("lorcana", "The First Chapter")), { available: false, products: [] });

  // The set list: read once, read again after a failure.
  let calls = 0;
  const failing = { from() { calls += 1; const query = { select: () => query, order: () => query, range: () => query, then: (done, fail) => Promise.resolve(calls === 1 ? { data: null, error: new Error("offline") } : { data: [{ game: "lorcana", set_name: "The First Chapter" }], error: null }).then(done, fail) }; return query; } };
  const readSets = createGameSetsReader();
  await assert.rejects(readSets(failing));
  assert.equal((await readSets(failing)).length, 1);
  assert.equal((await readSets(failing)).length, 1);
  assert.equal(calls, 2);
  assert.deepEqual(await readSets(null), []);
  assert.equal(GAME_SETS_VIEW, "catalog_game_sets");
});

test("the catalog search: Pokémon as before, a named game, and other games when Pokémon has nothing", async () => {
  const out = resolve("artifacts/qa/catalog-games");
  await mkdir(out, { recursive: true });
  const bundlePath = resolve(out, "catalog-games-test.mjs");
  await build({ entryPoints: [resolve("src/services/pokemonCatalogSearch.js")], bundle: true, outfile: bundlePath, format: "esm", platform: "node", define: { "import.meta.env": "{}" }, logLevel: "error" });
  const { searchPokemonCatalog, CATALOG_SEARCH_VIEW, ALL_GAMES_SEARCH_VIEW } = await import(pathToFileURL(bundlePath) + "?games");
  assert.equal(CATALOG_SEARCH_VIEW, "catalog_search_all_languages");
  assert.equal(ALL_GAMES_SEARCH_VIEW, "catalog_search_all_games");
  const pikachu = { id: "pk-1", name: "Pikachu", category: "Pokemon", game: "pokemon", language: "English", set_name: "151" };
  const scar = { id: "lor-1", name: "Scar - Mastermind", category: "Disney Lorcana", game: "lorcana", language: "English", set_name: "The First Chapter" };
  const luffy = { id: "op-1", name: "Monkey.D.Luffy", category: "One Piece", game: "one-piece", language: "English", set_name: "Romance Dawn" };
  const tables = (pokemonRows) => ({ [CATALOG_SEARCH_VIEW]: pokemonRows, [ALL_GAMES_SEARCH_VIEW]: [...pokemonRows, scar, luffy] });
  const searchedWords = (request) => request.calls.filter(([name]) => name === "or" || name === "ilike").map((call) => call.slice(1).join(" ")).join(" ");

  // The default (the scanner, barcode lookups, receipts): Pokémon's view, Pokémon's rows, nothing else.
  let supabase = fakeClient(tables([pikachu]));
  let result = await searchPokemonCatalog({ supabase, query: "pikachu", pageSize: 10, force: true });
  assert.deepEqual(result.rows.map((row) => row.id), ["pk-1"]);
  assert.equal(result.searchedGame, "pokemon");
  assert.ok(supabase.asked.every((request) => request.source === CATALOG_SEARCH_VIEW || request.source === "tcg_card_details"), "never the all-games view");
  assert.ok(supabase.asked.filter((request) => request.source === CATALOG_SEARCH_VIEW).every((request) => filtersOf(request).includes("eq category Pokemon")));
  supabase = fakeClient(tables([]));
  result = await searchPokemonCatalog({ supabase, query: "scar mastermind", pageSize: 10, force: true });
  assert.deepEqual(result.rows, [], "a Pokémon search that finds nothing stays empty");
  assert.ok(supabase.asked.every((request) => request.source !== ALL_GAMES_SEARCH_VIEW));

  // The Market box: a game's name picks the game and is taken out of the words.
  supabase = fakeClient(tables([pikachu]));
  result = await searchPokemonCatalog({ supabase, query: "lorcana scar", pageSize: 10, force: true, game: CATALOG_GAME_AUTO });
  assert.deepEqual(result.rows.map((row) => row.id), ["lor-1"]);
  assert.equal(result.searchedGame, "lorcana");
  assert.equal(result.searchedQuery, "scar");
  assert.equal(result.sourceName, ALL_GAMES_SEARCH_VIEW);
  const lorcanaRequests = supabase.asked.filter((request) => request.source === ALL_GAMES_SEARCH_VIEW);
  assert.ok(lorcanaRequests.length && lorcanaRequests.every((request) => filtersOf(request).includes("eq game lorcana")));
  assert.ok(lorcanaRequests.every((request) => !filtersOf(request).some((filter) => filter.startsWith("eq language"))), "other games read every language");
  assert.ok(lorcanaRequests.some((request) => searchedWords(request).includes("scar")) && lorcanaRequests.every((request) => !searchedWords(request).includes("lorcana")));
  assert.ok(lorcanaRequests.filter((request) => !isHead(request)).every((request) => String(request.calls.find(([name]) => name === "select")?.[1] || "").split(",").includes("game")), "the game column is read");
  assert.ok(supabase.asked.every((request) => request.source !== CATALOG_SEARCH_VIEW), "no Pokémon read for a Lorcana search");

  // Pokémon first; nothing there: every other game.
  supabase = fakeClient(tables([]));
  result = await searchPokemonCatalog({ supabase, query: "monkey luffy", pageSize: 10, force: true, game: CATALOG_GAME_AUTO });
  assert.deepEqual(result.rows.map((row) => row.id).sort(), ["lor-1", "op-1"], "the fake ignores the words: both other games' rows");
  assert.equal(result.searchedGame, CATALOG_GAME_OTHERS);
  assert.ok(supabase.asked.some((request) => request.source === CATALOG_SEARCH_VIEW), "Pokémon was looked in first");
  assert.ok(supabase.asked.filter((request) => request.source === ALL_GAMES_SEARCH_VIEW).every((request) => filtersOf(request).includes("neq game pokemon")));
  // Pokémon found something: no other game is read.
  supabase = fakeClient(tables([pikachu]));
  result = await searchPokemonCatalog({ supabase, query: "pikachu card", pageSize: 10, force: true, game: CATALOG_GAME_AUTO });
  assert.deepEqual(result.rows.map((row) => row.id), ["pk-1"]);
  assert.ok(supabase.asked.every((request) => request.source !== ALL_GAMES_SEARCH_VIEW));
  // A later page of a search that fell back reads the other games directly.
  supabase = fakeClient(tables([]));
  result = await searchPokemonCatalog({ supabase, query: "monkey luffy", page: 2, pageSize: 1, force: true, game: CATALOG_GAME_OTHERS });
  assert.equal(result.searchedGame, CATALOG_GAME_OTHERS);
  assert.ok(supabase.asked.every((request) => request.source !== CATALOG_SEARCH_VIEW));

  // A picked game that cannot be reached says so; it never shows Pokémon instead.
  const broken = { from(source) { const query = new Proxy({}, { get: (_, method) => method === "then" ? (done, fail) => Promise.resolve({ data: null, error: Object.assign(new Error("down"), { code: "57014" }) }).then(done, fail) : () => query }); return source === ALL_GAMES_SEARCH_VIEW ? query : fakeClient(tables([pikachu])).from(source); } };
  await assert.rejects(searchPokemonCatalog({ supabase: broken, query: "scar again", pageSize: 10, force: true, game: "lorcana", allowCompatibilityFallback: false }), /This game's catalog could not be reached/);
  // The fallback to other games is quiet when their view fails: the empty Pokémon page stays.
  const pokemonEmpty = fakeClient(tables([]));
  const halfBroken = { from(source) { return source === ALL_GAMES_SEARCH_VIEW ? broken.from(source) : pokemonEmpty.from(source); } };
  result = await searchPokemonCatalog({ supabase: halfBroken, query: "nothing anywhere", pageSize: 10, force: true, game: CATALOG_GAME_AUTO });
  assert.deepEqual(result.rows, []);
  assert.equal(result.searchedGame, "pokemon");
});

// Dec 12 2026 (20261212230000_catalog_search_sort_columns.sql): reading the newest-first index took 1.5 s for
// "pikachu" across all games (the other games' items sit ahead of it). Searches of every game, other games or
// one game ask for the planner's guess first, and sort the matches when fewer than 4,000 are expected.
test("a search of every game, other games or one game sorts its matches unless its words are common", async () => {
  const out = resolve("artifacts/qa/catalog-games");
  await mkdir(out, { recursive: true });
  const bundlePath = resolve(out, "catalog-game-order-test.mjs");
  await build({ entryPoints: [resolve("src/services/pokemonCatalogSearch.js")], bundle: true, outfile: bundlePath, format: "esm", platform: "node", define: { "import.meta.env": "{}" }, logLevel: "error" });
  const { searchPokemonCatalog, gameSearchSortColumns, GAME_SEARCH_SORTED_BELOW, CATALOG_SEARCH_VIEW, ALL_GAMES_SEARCH_VIEW } = await import(pathToFileURL(bundlePath) + "?order");

  const sorted = { last_verified_at: "sort_last_verified", name: "sort_name", set_name: "sort_set_name" };
  assert.equal(GAME_SEARCH_SORTED_BELOW, 4000);
  assert.deepEqual(gameSearchSortColumns({ terms: ["luffy"], expectedMatches: 1032 }), sorted, "a word a few hundred items match: sorted");
  assert.deepEqual(gameSearchSortColumns({ terms: ["pikachu"], expectedMatches: 3999 }), sorted);
  assert.equal(gameSearchSortColumns({ terms: ["booster"], expectedMatches: 4000 }), null, "a word found all through the catalog keeps the order index");
  assert.equal(gameSearchSortColumns({ terms: ["ex"], expectedMatches: 5 }), null, "the word indexes need three letters");
  assert.equal(gameSearchSortColumns({ terms: ["luffy", "ex"], expectedMatches: 5 }), null, "every word needs three");
  assert.deepEqual(gameSearchSortColumns({ terms: ["blue-eyes", "ポケモン"], expectedMatches: 386 }), sorted, "letters of any alphabet count");
  assert.equal(gameSearchSortColumns({ terms: ["pikachu"], expectedMatches: null }), null, "no guess: the plain order");
  assert.equal(gameSearchSortColumns({ terms: [], expectedMatches: 3 }), null);

  const pikachu = { id: "pk-1", name: "Pikachu", category: "Pokemon", game: "pokemon", language: "English", set_name: "151" };
  const luffy = { id: "op-1", name: "Monkey.D.Luffy", category: "One Piece", game: "one-piece", language: "English", set_name: "Romance Dawn" };
  const tables = { [CATALOG_SEARCH_VIEW]: [pikachu], [ALL_GAMES_SEARCH_VIEW]: [pikachu, luffy] };
  const gameRequests = (supabase) => supabase.asked.filter((request) => request.source === ALL_GAMES_SEARCH_VIEW);
  const pages = (supabase) => gameRequests(supabase).filter((request) => !isHead(request));
  const guesses = (supabase) => gameRequests(supabase).filter(isHead);
  const orOf = (request) => request.calls.find(([name]) => name === "or")?.[1];

  // A word a few hundred items match: one planned count with the page's filters and words, then the page sorted.
  let supabase = fakeClient(tables, { planned: 647 });
  let result = await searchPokemonCatalog({ supabase, query: "luffy", pageSize: 10, force: true, game: CATALOG_GAME_OTHERS });
  assert.deepEqual(result.rows.map((row) => row.id), ["op-1"]);
  assert.equal(guesses(supabase).length, 1, "one planned count");
  assert.deepEqual(guesses(supabase)[0].calls.find(([name]) => name === "select").slice(1), ["id", { count: "planned", head: true }]);
  assert.deepEqual([filtersOf(guesses(supabase)[0]), orOf(guesses(supabase)[0])], [filtersOf(pages(supabase)[0]), orOf(pages(supabase)[0])], "the guess is for the page's own search");
  assert.ok(orOf(pages(supabase)[0]).includes("name.ilike.%luffy%"));
  assert.deepEqual(ordersOf(pages(supabase)[0]), ["sort_last_verified", "name"], "newest first, by the sort column");
  // Its next page uses the guess it has.
  supabase = fakeClient(tables, { planned: 647 });
  await searchPokemonCatalog({ supabase, query: "luffy", page: 2, pageSize: 10, force: true, game: CATALOG_GAME_OTHERS });
  assert.deepEqual([guesses(supabase).length, ordersOf(pages(supabase)[0])], [0, ["sort_last_verified", "name"]], "no second guess for the same search");

  // A common word keeps the plain order (its first matches come at once from the order index).
  supabase = fakeClient(tables, { planned: 186443 });
  await searchPokemonCatalog({ supabase, query: "card", pageSize: 10, force: true, game: CATALOG_GAME_ALL });
  assert.deepEqual([guesses(supabase).length, ordersOf(pages(supabase)[0])], [1, ["last_verified_at", "name"]]);
  // A two-letter word cannot use the word indexes: no guess, the plain order.
  supabase = fakeClient(tables, { planned: 3 });
  await searchPokemonCatalog({ supabase, query: "gx", pageSize: 10, force: true, game: CATALOG_GAME_ALL });
  assert.deepEqual([guesses(supabase).length, ordersOf(pages(supabase)[0])], [0, ["last_verified_at", "name"]]);

  // A-Z and by set, in one game; price sorts have no order index to read, so they ask for no guess.
  supabase = fakeClient(tables, { planned: 40 });
  await searchPokemonCatalog({ supabase, query: "monkey", sort: "nameAsc", pageSize: 10, force: true, game: "one-piece" });
  assert.deepEqual(ordersOf(pages(supabase)[0]), ["sort_name"]);
  assert.ok(pages(supabase).every((request) => filtersOf(request).includes("eq game one-piece")) && guesses(supabase).every((request) => filtersOf(request).includes("eq game one-piece")));
  supabase = fakeClient(tables, { planned: 40 });
  await searchPokemonCatalog({ supabase, query: "romance", sort: "setAsc", pageSize: 10, force: true, game: "one-piece" });
  assert.deepEqual(ordersOf(pages(supabase)[0]), ["sort_set_name", "card_number", "name"]);
  supabase = fakeClient(tables, { planned: 40 });
  await searchPokemonCatalog({ supabase, query: "dawn", sort: "marketHigh", pageSize: 10, force: true, game: "one-piece" });
  assert.deepEqual([guesses(supabase).length, ordersOf(pages(supabase)[0])], [0, ["market_price", "name"]]);

  // Pokémon's own search is as before: its view, its order, no guess.
  supabase = fakeClient(tables, { planned: 40 });
  result = await searchPokemonCatalog({ supabase, query: "pikachu", pageSize: 10, force: true });
  assert.deepEqual(result.rows.map((row) => row.id), ["pk-1"]);
  assert.ok(supabase.asked.every((request) => request.source !== ALL_GAMES_SEARCH_VIEW && !isHead(request)));
  assert.deepEqual(ordersOf(supabase.asked.find((request) => request.source === CATALOG_SEARCH_VIEW && request.calls.some(([name]) => name === "range"))), ["last_verified_at", "name"]);

  // A database without the sort columns yet: the page is asked again in the plain order, and later
  // searches of this session skip the guess.
  const missing = { code: "42703", message: "column catalog_search_all_games.sort_last_verified does not exist" };
  supabase = fakeClient(tables, { planned: 40, failPage: (request) => ordersOf(request).includes("sort_last_verified") ? missing : null });
  result = await searchPokemonCatalog({ supabase, query: "monkey", pageSize: 10, force: true, game: CATALOG_GAME_ALL });
  assert.deepEqual(result.rows.map((row) => row.id).sort(), ["op-1", "pk-1"], "the fake ignores the words: every game's rows");
  assert.deepEqual(pages(supabase).map(ordersOf), [["sort_last_verified", "name"], ["last_verified_at", "name"]]);
  supabase = fakeClient(tables, { planned: 40 });
  await searchPokemonCatalog({ supabase, query: "straw", pageSize: 10, force: true, game: CATALOG_GAME_ALL });
  assert.deepEqual([guesses(supabase).length, ordersOf(pages(supabase)[0])], [0, ["last_verified_at", "name"]]);
  // Any other error is the search's error, as before.
  const down = { code: "57014", message: "canceling statement due to statement timeout" };
  supabase = fakeClient(tables, { planned: 40, failPage: () => down });
  await assert.rejects(searchPokemonCatalog({ supabase, query: "zoro", pageSize: 10, force: true, game: "one-piece", allowCompatibilityFallback: false }), /This game's catalog could not be reached/);
});

test("the screens: the Market picks a game, the scanner keeps Pokémon, the card page names the game", () => {
  const app = flat("../src/App.jsx");
  has(app, "game: gameChoice,", "the Market search passes its game");
  has(app, "catalogSearchedGameRef.current === CATALOG_GAME_OTHERS ? CATALOG_GAME_OTHERS : catalogGame", "later pages of a fallback keep reading other games");
  has(app, "catalogGameOptions: catalogGameOptions(catalogAvailableGames)", "the Market gets its Game choices");
  has(app, "catalogClient={isSupabaseConfigured ? supabase : null}", "Collect's Sets tab can read other games' sets");
  has(app, '<DetailItem label="Game" value={selectedCatalogDetailOtherGame} />', "another game's card page names its game");
  has(app, '{!selectedCatalogDetailOtherGame ? <DetailItem label="Pokedex #"', "and leaves out Pokémon's facts");
  // Every direct catalog search in the app (the scanner, barcode and receipt lookups) asks for no game: Pokémon.
  const direct = [...app.matchAll(/searchPokemonCatalogOnDemand\(\{([^}]*)\}\)/g)].map((match) => match[1]).filter((options) => !options.includes("game: gameChoice"));
  assert.ok(direct.length >= 3);
  for (const options of direct) assert.ok(!/\bgame:/.test(options), `a direct search stays Pokémon: ${options.slice(0, 80)}`);

  const market = flat("../src/pages/Market.jsx");
  has(market, '<select id={gameChoiceId} value={catalogGame} onChange={(event) => setCatalogGame(event.target.value)}>', "the Game choice");
  has(market, "const showGameChoice = Boolean(catalogGameIds.length && setCatalogGame);", "shown only once the catalog holds another game");
  has(market, "{showGameChoice ? (", "the Game choice follows that rule");
  const sets = flat("../src/components/CollectionSets.jsx");
  has(sets, "catalogGames.includes(game)", "the Sets tab knows which games have checklists");
  const workspaces = flat("../src/pages/EverydayWorkspaces.jsx");
  has(workspaces, "createGameSetCatalogLoader({ supabase: catalogClient, sets: gameSets, fallback: loadSetCatalog })", "Pokémon's checklists stay the bundled ones");
});
