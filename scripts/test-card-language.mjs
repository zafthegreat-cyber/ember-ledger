// Non-English cards (Nov 27 2026, owner: "support non-English cards all the way through Collect,
// Find and Sell. Japanese first"). The rules for a card's language, what a scan and a search say
// about it, the scanned row's language button, the search scope, and the screens that use them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { build } from "esbuild";
import {
  CARD_LANGUAGES, CATALOG_SEARCH_LANGUAGE_OPTIONS, cardLanguageBadge, catalogRowFitsSearchLanguage, catalogSearchLanguageChoice, catalogSearchLanguageLabel, cardLanguageChoices, cardLanguageFromScan, cardLanguageInQuery, cardLanguagePrice,
  cardLanguagePriceLine, cardLanguagePriceNote, cardLanguagePriceRule, catalogLanguageFor, catalogPriceFitsCopy, catalogRowLanguage, isEnglishCard, japaneseSetCodeIn, languageForCatalogCard,
  normalizeCardLanguage, rowsForCardLanguage, titleWithCardLanguage,
} from "../src/utils/cardLanguage.mjs";
import {
  applyCardScanDetailToAll, cardScanDetailsKey, cardScanLanguage, cardScanLanguageLabel, cardScanLanguagePatch, cardScanRowsToChange, cardScanSavedDetails,
} from "../src/utils/cardScanDetails.mjs";
import { mergeScannedCardRows } from "../src/utils/cardScanRows.mjs";

const flat = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\s+/g, " ");
const has = (source, piece, why) => assert.ok(source.includes(piece), `${why}: missing "${piece}"`);

test("a language in the app's words, and the catalog it is matched in", () => {
  assert.equal(CARD_LANGUAGES[0], "English");
  assert.equal(CARD_LANGUAGES.length, 10);
  assert.equal(normalizeCardLanguage(""), "English", "an item saved before languages were picked is English");
  assert.equal(normalizeCardLanguage(undefined), "English");
  assert.equal(normalizeCardLanguage("jp"), "Japanese");
  assert.equal(normalizeCardLanguage(" JAPANESE "), "Japanese");
  assert.equal(normalizeCardLanguage("zh-tw"), "Chinese (Traditional)");
  assert.equal(normalizeCardLanguage("Deutsch"), "German");
  assert.equal(normalizeCardLanguage("Klingon"), "Klingon", "a language the list does not know is kept as typed");
  assert.equal(isEnglishCard(""), true);
  assert.equal(isEnglishCard("fr"), false);
  assert.deepEqual(cardLanguageChoices("Japanese"), [...CARD_LANGUAGES]);
  assert.deepEqual(cardLanguageChoices("Unknown").slice(-1), ["Unknown"], "an imported word stays pickable");

  assert.equal(catalogLanguageFor("English"), "English");
  for (const language of ["French", "German", "Italian", "Spanish", "Portuguese"]) assert.equal(catalogLanguageFor(language), "English", `${language} prints the English sets`);
  assert.equal(catalogLanguageFor("Japanese"), "Japanese");
  assert.equal(catalogLanguageFor("Korean"), "Japanese", "Korean cards print the Japanese set codes and numbers");
  assert.equal(catalogLanguageFor("Chinese (Traditional)"), "Chinese (Traditional)", "in the catalog themselves since Dec 12 2026");
  assert.equal(catalogLanguageFor("Chinese (Simplified)"), "", "not in the catalog");
  assert.equal(catalogLanguageFor("Klingon"), "English", "as before languages were picked");

  assert.equal(catalogRowLanguage({}), "English");
  assert.equal(catalogRowLanguage({ language: "Japanese" }), "Japanese");
  const rows = [{ id: "en", language: "English" }, { id: "jp", language: "Japanese" }, { id: "old" }, { id: "tw", language: "Chinese (Traditional)" }];
  assert.deepEqual(rowsForCardLanguage(rows, "French").map((row) => row.id), ["en", "old"]);
  assert.deepEqual(rowsForCardLanguage(rows, "Korean").map((row) => row.id), ["jp"]);
  assert.deepEqual(rowsForCardLanguage(rows, "Chinese (Traditional)").map((row) => row.id), ["tw"]);
  assert.deepEqual(rowsForCardLanguage(rows, "Chinese (Simplified)"), []);
});

test("the price a copy shows, and the label it wears", () => {
  assert.deepEqual(cardLanguagePriceRule("English"), { source: "own", note: "" });
  assert.deepEqual(cardLanguagePriceRule("Japanese"), { source: "own", note: "" });
  assert.deepEqual(cardLanguagePriceRule("French"), { source: "english", note: "English card's price" }, "owner's yes: European copies show the English card's price, labelled");
  assert.deepEqual(cardLanguagePriceRule("Korean"), { source: "japanese", note: "Japanese card's price" }, "owner, Nov 29 2026: Korean copies show the Japanese card's price, labelled");
  assert.deepEqual(cardLanguagePriceRule("Chinese (Traditional)"), { source: "chinese", note: "" }, "owner, Dec 13 2026: Chinese cards have their own value");
  assert.deepEqual(cardLanguagePriceRule("zh-tw"), { source: "chinese", note: "" });
  assert.deepEqual(cardLanguagePriceRule("Chinese (Simplified)"), { source: "none", note: "No price for Simplified Chinese copies yet" }, "no catalog to match");
  assert.deepEqual(cardLanguagePriceRule("Unknown"), { source: "own", note: "" }, "an import that named no language keeps its price");
  assert.equal(cardLanguagePrice("French", 12.5), 12.5, "counted in totals");
  assert.equal(cardLanguagePrice("Korean", 12.5), 12.5, "the Japanese card's price is counted in totals");
  assert.equal(cardLanguagePrice("Chinese (Traditional)", 12.5, "Chinese (Traditional)"), 12.5, "the Chinese card's own price");
  assert.equal(cardLanguagePrice("Chinese (Traditional)", 12.5, "Japanese"), 0, "never the Japanese card's");
  assert.equal(cardLanguagePrice("Chinese (Traditional)", 12.5, "English"), 0);
  assert.equal(cardLanguagePrice("Chinese (Traditional)", 12.5), 0, "a card that names no language is English");
  assert.equal(cardLanguagePrice("Japanese", 12.5, "Chinese (Traditional)"), 0, "and no other copy takes a Chinese card's");
  assert.equal(cardLanguagePrice("Korean", 12.5, "Japanese"), 12.5);
  assert.equal(cardLanguagePrice("Chinese (Simplified)", 12.5), 0);
  assert.equal(cardLanguagePrice("Chinese (Simplified)", 12.5, "Chinese (Traditional)"), 0);
  assert.equal(catalogPriceFitsCopy("Unknown", "Chinese (Traditional)"), true, "an import that named no language keeps its card's price");
  assert.equal(catalogPriceFitsCopy("", ""), true);
  assert.equal(catalogPriceFitsCopy("French", "English"), true);
  assert.equal(catalogPriceFitsCopy("zh-tw", "zh-tw"), true);
  // What a matched card says about its price.
  assert.equal(cardLanguagePriceNote("Chinese (Traditional)", false), "No Chinese price yet");
  assert.equal(cardLanguagePriceNote("Chinese (Traditional)", true), "");
  assert.equal(cardLanguagePriceNote("Korean", true), "Japanese card's price");
  assert.equal(cardLanguagePriceNote("Korean", false), "", "no price, so nobody's price");
  assert.equal(cardLanguagePriceNote("Chinese (Simplified)", false), "No price for Simplified Chinese copies yet");
  assert.equal(cardLanguagePriceNote("English", true), "");
  assert.equal(cardLanguagePrice("Korean", 0), 0, "a card with no Japanese match has no price to show");
  // The line under the Language choice.
  assert.equal(cardLanguagePriceLine("French"), "Shows the English card's price.");
  assert.equal(cardLanguagePriceLine("Korean"), "Shows the Japanese card's price.");
  assert.equal(cardLanguagePriceLine("Chinese (Traditional)"), "Chinese cards have their own value. Type it if none shows.");
  assert.equal(cardLanguagePriceLine("Chinese (Simplified)"), "No price for Simplified Chinese copies yet.");
  assert.equal(cardLanguagePriceLine("English"), "");
  assert.equal(cardLanguagePriceLine("Japanese"), "");
  assert.equal(cardLanguagePrice("Japanese", "3.10"), 3.1);
  assert.equal(cardLanguagePrice("English", -1), 0);

  assert.equal(cardLanguageBadge("English"), "");
  assert.equal(cardLanguageBadge(""), "");
  assert.equal(cardLanguageBadge("Unknown"), "", "not a language to show");
  assert.equal(cardLanguageBadge("jp"), "Japanese");
  assert.equal(titleWithCardLanguage("Pikachu", "Japanese"), "Pikachu Japanese");
  assert.equal(titleWithCardLanguage("Pikachu Japanese Promo", "jp"), "Pikachu Japanese Promo", "said once");
  assert.equal(titleWithCardLanguage("Pikachu", "English"), "Pikachu");
  assert.equal(titleWithCardLanguage("", "Japanese"), "");

  // A copy filed under a catalog card keeps its language when that card stands for it.
  assert.equal(languageForCatalogCard("French", "English"), "French");
  assert.equal(languageForCatalogCard("Korean", "Japanese"), "Korean");
  assert.equal(languageForCatalogCard("English", "Japanese"), "Japanese", "a Japanese card picked for an English row");
  assert.equal(languageForCatalogCard("Japanese", "English"), "English");
  assert.equal(languageForCatalogCard("Chinese (Traditional)", "Chinese (Traditional)"), "Chinese (Traditional)");
  assert.equal(languageForCatalogCard("Chinese (Traditional)", "Japanese"), "Chinese (Traditional)", "a Chinese copy the Chinese catalog lacks stays Chinese");
  assert.equal(languageForCatalogCard("English", "Chinese (Traditional)"), "Chinese (Traditional)");
  assert.equal(languageForCatalogCard("Korean", "Chinese (Traditional)"), "Chinese (Traditional)");
  assert.equal(languageForCatalogCard("", undefined), "English");
});

test("what a scanned card says about its language", () => {
  assert.deepEqual(cardLanguageFromScan({ text: "" }), { language: "English", source: "", check: false, setCode: "" });
  assert.deepEqual(cardLanguageFromScan({ text: "Pikachu HP 60 Thunder Shock 025/165" }), { language: "English", source: "", check: false, setCode: "" }, "nothing said: English, as before");
  assert.equal(cardLanguageFromScan({ text: "Pikachu MEW EN 025/165" }).language, "English");
  assert.equal(cardLanguageFromScan({ text: "Pikachu MEW EN 025/165" }).source, "code");
  assert.deepEqual(cardLanguageFromScan({ text: "Dracaufeu PAF FR 232/091" }), { language: "French", source: "code", check: false, setCode: "" });
  assert.equal(cardLanguageFromScan({ text: "Glurak OBF DE 125/197" }).language, "German");
  assert.equal(cardLanguageFromScan({ text: "Pikachu PAL FR" }).language, "English", "a language code with no number after it is not taken (a stray read)");
  const japanese = cardLanguageFromScan({ text: "ピカチュウ HP60 SV2a 025/165 C" });
  assert.deepEqual(japanese, { language: "Japanese", source: "set code", check: true, setCode: "SV2a" }, "Korean and Traditional Chinese cards print the same code, so it asks to be checked");
  assert.equal(cardLanguageFromScan({ text: "s12a 100/098" }).setCode, "s12a");
  assert.equal(cardLanguageFromScan({ text: "M2a 210/193" }).language, "Japanese");
  // Dec 13 2026: Darkness Ablaze's set mark is read as "M7"; the card's own English words say it is not Japanese.
  assert.deepEqual(cardLanguageFromScan({ text: "Hippopotas 100 weakness x2 retreat Illus. Shin Nagasawa M7 093/189" }), { language: "English", source: "", check: false, setCode: "" });
  assert.equal(cardLanguageFromScan({ text: "Illus. Shin Nagasawa M7 093/189 Nintendo Creatures GAME FREAK" }).language, "Japanese", "words Japanese cards print too settle nothing");
  assert.equal(cardLanguageFromScan({ text: "MEW EN 025/165 and SV2a 025/165" }).language, "English", "an English code wins over a Japanese-looking one");
  // A slab's label names the language, but only on a slab (a card's own text says "Japanese" rarely, and never as its language).
  assert.deepEqual(cardLanguageFromScan({ text: "2023 POKEMON JAPANESE SV2a PIKACHU #025 PSA 10", slab: true }), { language: "Japanese", source: "slab", check: false, setCode: "" });
  assert.equal(cardLanguageFromScan({ text: "2023 POKEMON JAPANESE", slab: false }).language, "English");
  assert.deepEqual(cardLanguageFromScan({ text: "2021 POKEMON CHINESE PIKACHU PSA 9", slab: true }), { language: "Chinese (Traditional)", source: "slab", check: true, setCode: "" });
});

test("what a search says about the language it wants", () => {
  assert.deepEqual(cardLanguageInQuery("pikachu"), { language: "", query: "pikachu", setCode: "" });
  assert.deepEqual(cardLanguageInQuery("pikachu japanese"), { language: "Japanese", query: "pikachu", setCode: "" });
  assert.deepEqual(cardLanguageInQuery("jp pikachu 025/165"), { language: "Japanese", query: "pikachu 025/165", setCode: "" });
  assert.deepEqual(cardLanguageInQuery("sv2a pikachu"), { language: "Japanese", query: "pikachu", setCode: "sv2a" }, "a Japanese set code is Japanese");
  assert.deepEqual(cardLanguageInQuery("M7 booster box"), { language: "Japanese", query: "booster box", setCode: "M7" });
  assert.deepEqual(cardLanguageInQuery("japanese"), { language: "", query: "japanese", setCode: "" }, "a search of only the word is searched as typed");
  assert.deepEqual(cardLanguageInQuery("sv3 charizard"), { language: "", query: "sv3 charizard", setCode: "" }, "sv3 is an English set id too");
  assert.equal(japaneseSetCodeIn("charizard sv4a"), "sv4a");
  assert.equal(japaneseSetCodeIn("charizard sv4"), "");
});

test("a scanned row's language button", () => {
  assert.equal(cardScanLanguage({}), "English");
  assert.equal(cardScanLanguage({ language: "jp" }), "Japanese");
  assert.equal(cardScanLanguageLabel({ language: "Japanese", languageCheck: true }), "Japanese? Check");
  assert.equal(cardScanLanguageLabel({ language: "Korean" }), "Korean");
  assert.deepEqual(cardScanLanguagePatch("kr"), { language: "Korean", languageSource: "picked", languageCheck: false });

  const row = (id, extra = {}) => ({ id, cardName: "Pikachu", cardNumber: "025/165", scanned: true, ...extra });
  assert.notEqual(cardScanDetailsKey(row("a")), cardScanDetailsKey(row("b", { language: "Japanese" })), "a Japanese copy is another kind of copy");
  assert.equal(cardScanDetailsKey(row("a")), cardScanDetailsKey(row("b", { language: "en" })));
  // The same card in two languages is two lines, not two copies.
  const merged = mergeScannedCardRows([row("a")], [row("b", { language: "Japanese" }), row("c")]);
  assert.deepEqual(merged.map((entry) => [entry.id, entry.quantity]), [["a", 2], ["b", undefined]]);
  // "Use Japanese for every card": rows already Japanese are left, a row that asked to be checked is settled.
  const rows = [row("a"), row("b", { language: "Japanese" }), row("c", { language: "Japanese", languageCheck: true })];
  const all = applyCardScanDetailToAll(rows, "language", "Japanese");
  assert.equal(all[1], rows[1], "already Japanese: the same row");
  assert.deepEqual([all[0].language, all[0].languageSource, all[2].languageCheck], ["Japanese", "picked", false]);
  assert.equal(cardScanRowsToChange(rows, "b", "language", "Japanese"), 2);
  // What Save stores for the copy's details is as before (the language is set beside it).
  assert.deepEqual(cardScanSavedDetails(row("a", { language: "Japanese" })), { variant: "", printing: "", conditionName: "Near Mint" });
});

test("the catalog search looks in English, in the language asked for, and everywhere when nothing English matches", async () => {
  const out = resolve("artifacts/qa/catalog-search-100");
  await mkdir(out, { recursive: true });
  const bundlePath = resolve(out, "catalog-language-test.mjs");
  await build({ entryPoints: [resolve("src/services/pokemonCatalogSearch.js")], bundle: true, outfile: bundlePath, format: "esm", platform: "node", define: { "import.meta.env": "{}" } });
  const { searchPokemonCatalog, fetchCardsByNumber, fetchCardsForClues, fetchCardFacts, CATALOG_SEARCH_VIEW } = await import(pathToFileURL(bundlePath) + "?language");
  assert.equal(CATALOG_SEARCH_VIEW, "catalog_search_all_languages");
  const japaneseOnly = { id: "jp-1", name: "Pikachu - 025/165", card_number: "025/165", set_name: "SV2a: Pokemon Card 151", set_code: "SV2a", language: "Japanese", category: "Pokemon" };
  const english = { id: "en-1", name: "Pikachu", card_number: "025/165", set_name: "151", set_code: "MEW", language: "English", category: "Pokemon" };
  // A client that answers from these rows and records what each request asked.
  const client = (rows) => {
    const asked = [];
    return {
      asked,
      from(source) {
        const request = { source, language: undefined, setCode: undefined };
        asked.push(request);
        const query = {
          select() { return query; }, neq() { return query; }, or() { return query; }, order() { return query; }, range() { return query; }, limit() { return query; }, in() { return query; },
          eq(column, value) { if (column === "language") request.language = value; return query; },
          ilike(column, value) { if (column === "set_code") request.setCode = value; return query; },
          abortSignal() { return query; },
          then(done) {
            const data = request.source === "tcg_card_details" ? [] : rows.filter((row) => (request.language === undefined || row.language === request.language) && (!request.setCode || row.set_code.toLowerCase() === request.setCode.toLowerCase()));
            return Promise.resolve({ data, error: null, count: data.length }).then(done);
          },
        };
        return query;
      },
    };
  };
  const searches = (supabase) => supabase.asked.filter((request) => request.source === CATALOG_SEARCH_VIEW);

  // A plain search: English only, as before.
  let supabase = client([english, japaneseOnly]);
  let result = await searchPokemonCatalog({ supabase, query: "pikachu", pageSize: 10, force: true });
  assert.deepEqual(result.rows.map((row) => row.id), ["en-1"]);
  assert.ok(searches(supabase).every((request) => request.language === "English"));
  assert.equal(result.searchedLanguage, "English");

  // "pikachu japanese": the Japanese catalog, the word taken out.
  supabase = client([english, japaneseOnly]);
  result = await searchPokemonCatalog({ supabase, query: "pikachu japanese", pageSize: 10, force: true });
  assert.deepEqual(result.rows.map((row) => row.id), ["jp-1"]);
  assert.ok(searches(supabase).every((request) => request.language === "Japanese"));

  // A Japanese set code: Japanese, filtered by the set.
  supabase = client([english, japaneseOnly]);
  result = await searchPokemonCatalog({ supabase, query: "sv2a pikachu", pageSize: 10, force: true });
  assert.deepEqual(result.rows.map((row) => row.id), ["jp-1"]);
  assert.ok(searches(supabase).some((request) => request.setCode === "sv2a"));

  // Nothing English: every language is looked in.
  // (other words than above: a search is kept for a while, by its words and language)
  supabase = client([japaneseOnly]);
  result = await searchPokemonCatalog({ supabase, query: "pikachu card", pageSize: 10, force: true });
  assert.deepEqual(result.rows.map((row) => row.id), ["jp-1"]);
  assert.equal(result.searchedLanguage, "");
  assert.deepEqual(searches(supabase).map((request) => request.language).filter((value, index, list) => list.indexOf(value) === index), ["English", undefined]);

  // A named language (the scanner's) is strict: no second look.
  supabase = client([japaneseOnly]);
  result = await searchPokemonCatalog({ supabase, query: "pikachu", pageSize: 10, force: true, language: "English" });
  assert.deepEqual(result.rows, []);
  assert.ok(searches(supabase).every((request) => request.language === "English"));
  supabase = client([english, japaneseOnly]);
  result = await searchPokemonCatalog({ supabase, query: "pikachu", pageSize: 10, force: true, language: "Korean" });
  assert.deepEqual(result.rows.map((row) => row.id), ["jp-1"], "a Korean card is looked for in the Japanese catalog");

  // Nov 28 2026, the Language choice: "Japanese only" still reads a set code and drops the language word.
  supabase = client([english, japaneseOnly]);
  result = await searchPokemonCatalog({ supabase, query: "sv2a pikachu", pageSize: 10, force: true, language: "Japanese" });
  assert.deepEqual(result.rows.map((row) => row.id), ["jp-1"]);
  assert.ok(searches(supabase).every((request) => request.language === "Japanese" && request.setCode === "sv2a"), "the set code filters the Japanese search");
  supabase = client([english, japaneseOnly]);
  result = await searchPokemonCatalog({ supabase, query: "pikachu jp", pageSize: 10, force: true, language: "Japanese" });
  assert.deepEqual(result.rows.map((row) => row.id), ["jp-1"], "the language word is not searched as a name");
  // "English only": no second look in other languages.
  supabase = client([japaneseOnly]);
  result = await searchPokemonCatalog({ supabase, query: "pikachu promo", pageSize: 10, force: true, language: "English" });
  assert.deepEqual(result.rows, []);
  assert.ok(searches(supabase).every((request) => request.language === "English"));
  // "All languages": one search, no language filter.
  supabase = client([english, japaneseOnly]);
  result = await searchPokemonCatalog({ supabase, query: "pikachu", pageSize: 10, force: true, language: "All" });
  assert.deepEqual(result.rows.map((row) => row.id).sort(), ["en-1", "jp-1"]);
  assert.ok(searches(supabase).every((request) => request.language === undefined));

  // The scanner's lookups ask one catalog.
  supabase = client([english, japaneseOnly]);
  assert.deepEqual((await fetchCardsByNumber({ supabase, number: "025/165" })).rows.map((row) => row.id), ["en-1"], "English unless asked");
  assert.deepEqual((await fetchCardsByNumber({ supabase, number: "025/165", language: "Japanese" })).rows.map((row) => row.id), ["jp-1"]);
  assert.deepEqual((await fetchCardsByNumber({ supabase, number: "025/165", language: "" })).rows.map((row) => row.id).sort(), ["en-1", "jp-1"], "every language when asked for none");
  const clues = await fetchCardsForClues({ supabase, names: ["Pikachu"], language: "Japanese" });
  assert.ok(clues.rows.every((row) => row.language === "Japanese"));

  // Nov 29 2026 (speeds): the scanner's quick lookup asks for the rows only, one round trip less.
  supabase = client([english, japaneseOnly]);
  const rowsOnly = await fetchCardsByNumber({ supabase, number: "025/165", withFacts: false });
  assert.deepEqual(rowsOnly.rows.map((row) => row.id), ["en-1"]);
  assert.equal(rowsOnly.facts, null, "no card facts when they are not wanted");
  assert.ok(!supabase.asked.some((request) => request.source === "tcg_card_details"), "and no request for them");
  supabase = client([english, japaneseOnly]);
  assert.deepEqual((await fetchCardsByNumber({ supabase, number: "025/165" })).facts, [], "facts are still fetched by default");
  assert.ok(supabase.asked.some((request) => request.source === "tcg_card_details"));

  // Card facts come in batches of 100, asked at once; a batch that fails is left out.
  let inFlight = 0;
  let most = 0;
  const slow = {
    from() {
      const query = {
        select() { return query; }, abortSignal() { return query; },
        in(column, ids) { query.ids = ids; return query; },
        then(done, fail) {
          inFlight += 1;
          most = Math.max(most, inFlight);
          return new Promise((settle) => setTimeout(settle, 5)).then(() => {
            inFlight -= 1;
            return query.ids.includes("card-150") ? { data: null, error: { message: "timeout" } } : { data: query.ids.map((id) => ({ catalog_product_id: id })), error: null };
          }).then(done, fail);
        },
      };
      return query;
    },
  };
  const ids = Array.from({ length: 250 }, (_, index) => `card-${index}`);
  const facts = await fetchCardFacts({ supabase: slow, ids: [...ids, "card-0"] });
  assert.equal(most, 3, "the three batches are asked at once, not one after another");
  assert.equal(facts.length, 150, "the failed batch (100 to 199) is left out, the others count");
  assert.deepEqual(await fetchCardFacts({ supabase: slow, ids: [] }), []);
});

test("live matching names the language and prices the copy by its language", async () => {
  const source = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const start = source.indexOf("  async function matchCardScanRows(rows = []) {");
  const end = source.indexOf("\n  function setQuickAddPath(", start);
  assert.ok(start > 0 && end > start, "the live matcher is extractable");
  const products = {
    Pikachu: { id: "en", name: "Pikachu", setName: "151", cardNumber: "025/165", marketPrice: 4, language: "English" },
    Pikachu2: { id: "jp", name: "Pikachu", setName: "SV2a: Pokemon Card 151", cardNumber: "025/165", marketPrice: 3, language: "Japanese" },
    PikachuTw: { id: "tw", name: "Pikachu", setName: "SV2a: Pokemon Card 151", cardNumber: "025/165", marketPrice: 0, language: "Chinese (Traditional)" },
    PikachuTwPriced: { id: "tw2", name: "Pikachu", setName: "SV2a: Pokemon Card 151", cardNumber: "025/165", marketPrice: 9, language: "Chinese (Traditional)" },
  };
  let state = { cardScanRows: [
    { id: "fr", cardName: "Pikachu", cardNumber: "025/165", language: "French" },
    { id: "kr", cardName: "Pikachu2", cardNumber: "025/165", language: "Korean" },
    { id: "jp", cardName: "Pikachu2", cardNumber: "025/165", language: "Japanese" },
    { id: "moved", cardName: "Pikachu", cardNumber: "025/165", language: "English" },
    { id: "tw", cardName: "PikachuTw", cardNumber: "025/165", language: "Chinese (Traditional)" },
    { id: "twPriced", cardName: "PikachuTwPriced", cardNumber: "025/165", language: "Chinese (Traditional)" },
    { id: "twOnJp", cardName: "Pikachu2", cardNumber: "025/165", language: "Chinese (Traditional)" },
  ] };
  const cardLanguage = await import("../src/utils/cardLanguage.mjs");
  const scope = {
    ...cardLanguage,
    matchScannedCardRow: async (row) => {
      // The person changes this row's language while it is being matched.
      if (row.id === "moved") state = { ...state, cardScanRows: state.cardScanRows.map((candidate) => (candidate.id === "moved" ? { ...candidate, language: "Japanese" } : candidate)) };
      return { card: products[row.cardName] || null, others: 0 };
    },
    getTideTradrMarketInfo: (product) => ({ currentMarketValue: product.marketPrice }),
    catalogTitle: (product) => product.name,
    cardNameForChoice: (name) => name,
    setQuickAddWizard: (fn) => { state = fn(state); },
    // Nov 29 2026: the other checks, with nothing remembered, no photo held and no AI.
    ...(await import("../src/utils/scanSignals.mjs")),
    matchCardPicture: () => [],
    scanPhotosRef: { current: new Map() },
    cardPicturesRef: { current: [] },
    scannerAi: null,
  };
  vm.runInNewContext(source.slice(start, end) + "\nglobalThis.match = matchCardScanRows;", scope);
  await scope.match(state.cardScanRows);
  const byId = Object.fromEntries(state.cardScanRows.map((row) => [row.id, row]));
  assert.equal(byId.fr.matchedValue, 4, "a French copy shows the English card's price");
  assert.equal(byId.fr.matchedLabel, "Pikachu · 151 · 025/165");
  assert.equal(byId.kr.matchedValue, 3, "a Korean copy shows the Japanese card's price");
  assert.equal(byId.kr.matchedLabel, "Pikachu · SV2a: Pokemon Card 151 · 025/165 · Japanese", "the card is named with its language");
  assert.equal(byId.jp.matchedValue, 3);
  assert.equal(byId.tw.matchedValue, 0, "a Chinese card with no Chinese price shows none");
  assert.equal(byId.tw.matchedLabel, "Pikachu · SV2a: Pokemon Card 151 · 025/165 · Chinese (Traditional)");
  assert.equal(byId.twPriced.matchedValue, 9, "a Chinese card's own price shows");
  assert.equal(byId.twOnJp.matchedValue, 0, "a Chinese copy never shows the Japanese card's price");
  assert.equal(byId.jp.matchedLanguage, "Japanese");
  assert.equal(byId.moved.matchState, undefined, "a row whose language changed is not given the old language's card");
});

test("wiring: scan, search results, Collect, Sell and listings use the language", () => {
  const app = flat("../src/App.jsx");
  const screen = flat("../src/features/deferredViews/AddAnythingContent.jsx");
  const details = flat("../src/components/CardScanRowDetails.jsx");
  const scanner = flat("../src/components/MultiCardScanner.jsx");
  const vault = flat("../src/features/vault/VaultPanels.jsx");
  const several = flat("../src/features/deferredViews/MultiDestinationContent.jsx");
  // The scanner reads the language; the row has a fourth one-tap button for it.
  has(scanner, "...scanLanguage(read),", "a scanned row takes the language the reader saw");
  has(details, 'aria-label={`Language: ', "the language button says what it is");
  has(details, "onChange?.(cardScanLanguagePatch(value));", "one tap sets it");
  // A language change finds the card again; a pick sets the copy's language.
  has(app, "rematchCardScanRows: matchCardScanRows,", "the add screen can match a row again");
  has(screen, 'const { rows: next, changed } = "matchedProduct" in patch ? { rows: updated, changed: [] } : rematchRelanguagedRows(rows, updated);', "a language change clears the match and finds it again");
  has(screen, "if (changed.length && rematchCardScanRows) void rematchCardScanRows(changed);", "the cleared rows are matched again");
  has(screen, "const language = languageForCatalogCard(row.language, choice.product.language);", "a picked card sets the copy's language");
  has(screen, "const priceNote = cardLanguagePriceNote(row.language, Boolean(row.matchedValue));", "the matched row says whose price it shows");
  // Save all files the copy with its language and the price its language shows.
  has(app, "const copyLanguage = languageForCatalogCard(row.language, product.language);", "Save all keeps the copy's language");
  has(app, "marketPrice: !catalogPriceFitsCopy(copyLanguage, product.language) ? null : blankToNull(", "a Chinese copy of a Japanese card is saved with no price");
  has(app, "const catalogPriceShown = catalogPriceFitsCopy(copyLanguage, selectedCatalog?.language);", "so is one added on its own");
  has(app, "cardLanguagePrice(language, marketInfo.currentMarketValue, catalogProduct?.language)", "and a listing takes no price from the Japanese card");
  has(app, "(catalogPriceFitsCopy(raw.language || matched?.language, matched?.language) ? marketInfo.currentMarketValue", "nor does an imported row");
  has(app, "(catalogPriceFitsCopy(row.language || matched?.language, matched?.language) ? matched?.marketPrice", "when it is saved either");
  has(several, "if (selectedCatalog && !catalogPriceFitsCopy(event.target.value, selectedCatalog.language))", "picking Chinese clears the Japanese card's price");
  // Search results and the picked item name a non-English card's language.
  has(app, "cardLanguageBadge(product.language), ].filter((label) => label && label !== \"Unknown\"))];", "Market results name the language");
  has(screen, "...productTypeLabels, cardLanguageBadge(product.language)]", "add results name the language");
  has(several, "cardLanguageBadge(selectedCatalog.language)", "the picked item names its language");
  // Collect and Sell: a Language choice beside Condition; the card in the collection names it.
  const editField = '<CardLanguageField value={form.language} onChange={(language) => setForm("language", language)} cardId={form.catalogProductId} price={form.marketPrice} onPriceChange={(price) => setForm("marketPrice", price)} />';
  has(vault, `${editField} <Field label="Condition notes">`, "Collect: beside Manual condition"); // Dec 6 2026: the edit form's labels are normal case
  has(vault, '<Field label="Condition"><input value={form.condition || ""} onChange={(e) => setForm("condition", e.target.value)} placeholder="Sealed, damaged box, NM, LP..." /></Field> ' + editField, "Sell: beside Condition");
  has(vault, 'cardLanguageBadge(item.language)].filter(Boolean).join(" · ")', "the collection card names a non-English copy's language");
  has(several, '<Field label="Language">', "add to several places has a Language choice");
  has(several, "const note = cardLanguagePriceLine(language);", "add to several places says whose price a copy shows");
  has(vault, "const note = cardLanguagePriceLine(language);", "Collect and Sell say whose price a copy shows");
  has(app, "language: copyLanguage,", "and saves it");
  // Listings name the copy's language.
  has(app, "const title = titleWithCardLanguage(", "a listing's title names the language");
});

test("a scanned card is looked for in its language's catalog; a Japanese set code and number file their card", async () => {
  const source = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const start = source.indexOf("  async function findVerifiedCardForScanRow(row) {");
  const end = source.indexOf("\n  async function saveAllCardScanRows()", start);
  assert.ok(start > 0 && end > start, "the real matching functions are extractable");
  const identity = await import("../src/utils/catalogResultIdentity.mjs");
  const clueMatch = await import("../src/utils/cardClueMatch.mjs");
  const cardLanguage = await import("../src/utils/cardLanguage.mjs");
  const japanese = [
    { id: "jp-sv2a", name: "Pikachu - 025/165", cardNumber: "025/165", setCode: "SV2a", setName: "SV2a: Pokemon Card 151", language: "Japanese" },
    { id: "jp-s9a", name: "Gyarados", cardNumber: "025/165", setCode: "s9a", setName: "S9a: Battle Region", language: "Japanese" },
  ];
  const english = [{ id: "en-mew", name: "Pikachu", cardNumber: "025/165", setCode: "MEW", setName: "SV: Scarlet & Violet 151", language: "English" }];
  const asked = [];
  const scope = {
    ...cardLanguage,
    getCatalogCollectorQuery: identity.getCatalogCollectorQuery, catalogCardQueryMatchesRow: identity.catalogCardQueryMatchesRow,
    pickScannedCard: identity.pickScannedCard, settleScanMatch: identity.settleScanMatch,
    isSupabaseConfigured: true, supabase: {}, mapCatalog: (row) => row, getBestCatalogMatches: () => [], catalogProducts: [],
    fetchCardsByNumberOnDemand: async ({ language }) => { asked.push(language); return { rows: language === "Japanese" ? japanese : language === "English" ? english : [], facts: [] }; },
    searchPokemonCatalogOnDemand: async ({ language }) => { asked.push(`search:${language}`); return { rows: [] }; },
    fetchCardsForCluesOnDemand: async () => ({ rows: [], facts: [] }),
    loadClueMatch: async () => clueMatch,
  };
  // The app loads the clue picker on demand; the test hands it over the same way.
  const code = source.slice(start, end).split('import("./utils/cardClueMatch.mjs")').join("loadClueMatch()");
  vm.runInNewContext(code + "\nglobalThis.match = matchScannedCardRow;", scope);

  // A Japanese card: the name could not be read, the set code beside the number was.
  let result = await scope.match({ cardName: "Zqgx", cardNumber: "025/165", language: "Japanese", languageSource: "set code", languageCheck: true, scanSetCode: "SV2a" });
  assert.equal(result.card?.id, "jp-sv2a", "code and number name one card");
  assert.equal(result.nameAgrees, false, "the row says the name was hard to read");
  assert.ok(asked.length && asked.every((language) => language === "Japanese" || language === "search:Japanese"), "only the Japanese catalog was asked");

  // A Korean copy is looked for in the Japanese catalog too.
  asked.length = 0;
  result = await scope.match({ cardName: "", cardNumber: "025/165", language: "Korean", languageSource: "picked", scanSetCode: "SV2a" });
  assert.equal(result.card?.id, "jp-sv2a");
  assert.ok(asked.every((language) => language === "Japanese"));

  // A Chinese copy is looked for among the Chinese cards only (Dec 13 2026).
  const chinese = [{ id: "tw-sv2a", name: "Pikachu - 025/165", cardNumber: "025/165", setCode: "SV2a", setName: "SV2a: Pokemon Card 151", language: "Chinese (Traditional)" }];
  const withoutChinese = scope.fetchCardsByNumberOnDemand;
  scope.fetchCardsByNumberOnDemand = async (lookup) => (lookup.language === "Chinese (Traditional)" ? (asked.push(lookup.language), { rows: chinese, facts: [] }) : withoutChinese(lookup));
  for (const row of [{ cardName: "Pikachu" }, { cardName: "", scanSetCode: "SV2a" }]) {
    asked.length = 0;
    result = await scope.match({ cardNumber: "025/165", language: "Chinese (Traditional)", languageSource: "slab", ...row });
    assert.equal(result.card?.id, "tw-sv2a", "the Chinese card, not the Japanese one");
    assert.ok(asked.length && asked.every((language) => language === "Chinese (Traditional)"));
  }
  // One the Chinese catalog lacks: the Japanese cards with the number are offered, never filed.
  scope.fetchCardsByNumberOnDemand = withoutChinese;
  result = await scope.match({ cardName: "Pikachu", cardNumber: "025/165", language: "Chinese (Traditional)", languageSource: "picked" });
  assert.equal(result.card, null);
  assert.deepEqual([...result.choices].map((card) => card.id), ["jp-sv2a", "jp-s9a"]);

  // Simplified Chinese cards are not in the catalog: nothing is looked up.
  asked.length = 0;
  result = await scope.match({ cardName: "Pikachu", cardNumber: "025/165", language: "Chinese (Simplified)" });
  assert.equal(result.card, null);
  assert.deepEqual(asked, []);

  // An English card read as before is matched as before, in the English catalog only.
  asked.length = 0;
  result = await scope.match({ cardName: "Pikachu", cardNumber: "025/165" });
  assert.equal(result.card?.id, "en-mew");
  assert.deepEqual(asked, ["English"]);

  // Number read, no name, nothing said the language, no English card: the Japanese cards with the number are offered.
  scope.fetchCardsByNumberOnDemand = async ({ language }) => { asked.push(language); return { rows: language === "Japanese" ? japanese : [], facts: [] }; };
  asked.length = 0;
  result = await scope.match({ cardName: "", cardNumber: "025/165" });
  assert.equal(result.card, null, "never filed this way");
  assert.deepEqual([...result.choices].map((card) => card.id), ["jp-sv2a", "jp-s9a"]);
  assert.equal(result.choicesBy, "number");
  // A row whose language was read or picked gets no such offer.
  result = await scope.match({ cardName: "", cardNumber: "025/165", languageSource: "code" });
  assert.equal((result.choices || []).length, 0);
});

test("a Chinese copy takes no value from the same card in another language", () => {
  const source = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const cut = (from, to) => {
    const start = source.indexOf(from);
    const end = source.indexOf(to, start + from.length);
    assert.ok(start > 0 && end > start, `the real code is extractable: ${from}`);
    return source.slice(start, end);
  };
  const jp = { id: "jp", name: "Pikachu", setName: "SV2a: Pokemon Card 151", productType: "Card", marketPrice: 3, language: "Japanese" };
  const en = { id: "en", name: "Pikachu", setName: "151", productType: "Card", marketPrice: 4 };
  const tw = { id: "tw", name: "Pikachu", setName: "SV2a: Pokemon Card 151", productType: "Card", marketPrice: 0, language: "Chinese (Traditional)" };
  const scope = {
    cardLanguagePrice, catalogLanguageFor, catalogPriceFitsCopy,
    catalogProducts: [jp, en, tw], localCatalogSeedProducts: [],
    isCatalogCardProduct: (product) => product.productType === "Card",
    mergeCatalogProductLists: (...lists) => lists.flat(),
    normalizeSearchText: (value) => String(value || "").toLowerCase(),
    catalogTitle: (product) => product.name, catalogExpansionName: (product) => product.setName, catalogProductTypeLabel: (product) => product.productType,
    buildCatalogAutofillDetails: (product) => ({ itemName: product.name, setName: product.setName, productType: product.productType, marketPrice: product.marketPrice || "", msrpPrice: "" }),
    firstKnownVaultNumber: (...values) => values.map(Number).find((value) => Number.isFinite(value) && value > 0) ?? null,
    getCatalogImage: () => "", vaultItemDisplayImage: () => "",
  };
  vm.runInNewContext([
    cut("function catalogReferenceName(", "function catalogLookupToken("),
    cut("function enrichVaultItemWithCatalogData(", "function uniqueSortedLabels("),
    cut("  function findCatalogAutofillCompanion(", "  function selectMultiDestinationCatalogProduct("),
    "Object.assign(globalThis, { enrich: enrichVaultItemWithCatalogData, companion: findCatalogAutofillCompanion, kept: priceKeptForCard });",
  ].join("\n"), scope);

  // A saved copy with no value of its own.
  const value = (language, card, marketPrice) => scope.enrich({ name: "Pikachu", language, marketPrice }, card).marketPrice;
  assert.equal(value("Chinese (Traditional)", jp), 0, "not the Japanese card's price");
  assert.equal(value("Chinese (Traditional)", { ...tw, marketPrice: 9 }), 9, "the Chinese card's own");
  assert.equal(value("Chinese (Traditional)", jp, 7), 7, "a value typed for the copy stays");
  assert.equal(value("Korean", jp), 3);
  assert.equal(value("French", en), 4);
  assert.equal(value("", en), 4);

  // A card with no price is not filled in from the same card in another language.
  const known = scope.buildCatalogAutofillDetails;
  assert.equal(scope.companion(tw, known(tw)).marketPrice, undefined);

  // A price already in the form when a card with none is picked.
  assert.equal(scope.kept(3, "jp", "Chinese (Traditional)"), "", "it came with the Japanese card");
  assert.equal(scope.kept(5, "", "Chinese (Traditional)"), 5, "typed before any card was picked");
  assert.equal(scope.kept(5, "jp", "Korean"), 5, "typed over the Japanese card's price");
  assert.equal(scope.kept(9, "tw", "Japanese"), "", "nor does a Japanese card keep the Chinese one's");
});

// Dec 13 2026 (owner's yes): a Weedle with no price was given a Charizard's, from the same set.
// Dec 26 2026 (owner's yes): nor does a sealed product take another product's.
test("a card or sealed product with no price shows no price on the add screen, whatever was picked before or is loaded beside it", () => {
  const source = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const start = source.indexOf("  function findCatalogAutofillCompanion(");
  const end = source.indexOf("\n  function runMultiDestinationCatalogSearch(", start);
  assert.ok(start > 0 && end > start, "the real card pick is extractable");
  const set = "SV: Scarlet & Violet 151";
  const charizard = { id: "charizard", name: "Charizard ex - 199/165", setName: set, productType: "Card", marketPrice: 250 };
  const weedle = { id: "weedle", name: "Weedle - 013/165", setName: set, productType: "Card", marketPrice: 0 };
  const sameName = { id: "weedle-2", name: "Weedle - 013/165", setName: "Another set", productType: "Card", marketPrice: 12 };
  const pikachu = { id: "pikachu", name: "Pikachu - 173/165", setName: set, productType: "Card", marketPrice: 30 };
  // The live catalog calls nearly every sealed product "Sealed Product"; the built-in list has the
  // retail prices, and leaves the "SV:" off the set's name.
  const sealed = (id, name, marketPrice, more = {}) => ({ id, name, setName: "SV: Prismatic Evolutions", productType: "Sealed Product", marketPrice, ...more });
  const tin = sealed("tin", "Prismatic Evolutions Mini Tin [Espeon]", 0);
  const bundleCase = sealed("case", "Prismatic Evolutions Booster Bundle Case", 2188.36);
  const display = sealed("display", "Prismatic Evolutions Booster Bundle Display", 0, { productType: "Booster Bundle" });
  const bundle = sealed("bundle", "Prismatic Evolutions Booster Bundle", 0, { setName: "Prismatic Evolutions", productType: "Booster Bundle", msrpPrice: 26.94 });
  const box = sealed("box", "Prismatic Evolutions Elite Trainer Box", 149.06);
  const boxBuiltIn = sealed("box-2", "Prismatic Evolutions Elite Trainer Box", 0, { setName: "Prismatic Evolutions", productType: "Elite Trainer Box", msrpPrice: 49.99 });
  const pack = sealed("pack", "Booster Pack", 0, { setName: "Base Set" });
  const packOtherSet = sealed("pack-2", "Booster Pack", 600, { setName: "Base Set 2" });
  const cardSameName = { ...pack, id: "pack-3", productType: "Card", marketPrice: 9 };
  let form;
  const scope = {
    catalogLanguageFor, catalogPriceFitsCopy, languageForCatalogCard,
    catalogProducts: [charizard, weedle, sameName, pikachu, bundleCase, tin, display, box, packOtherSet, cardSameName, pack], localCatalogSeedProducts: [bundle, boxBuiltIn],
    isCatalogCardProduct: (product) => product.productType === "Card",
    mergeCatalogProductLists: (...lists) => lists.flat(),
    normalizeSearchText: (value) => String(value || "").toLowerCase(),
    catalogTitle: (product) => product.name, catalogExpansionName: (product) => product.setName, catalogProductTypeLabel: (product) => product.productType,
    buildCatalogAutofillDetails: (product) => ({ itemName: product.name, setName: product.setName, productType: product.productType, marketPrice: product.marketPrice || "", msrpPrice: product.msrpPrice || "" }),
    isBlankCatalogField: (value) => value === "" || value === null || value === undefined,
    firstKnownCatalogValue: (...values) => values.find((value) => value !== undefined && value !== null && String(value).trim() !== "") ?? "",
    getCatalogVariantOptions: () => [], catalogPrintingChoiceForProduct: () => ({ ask: false, names: [], ids: {} }),
    normalizedInventoryProductType: (product) => product.productType, logAiAssistEvent: async () => {}, AI_FEATURE_AREAS: {},
    setCatalogProducts: () => {}, setMultiDestinationCatalogQuery: () => {}, setMultiDestinationMatchSearchOpen: () => {}, multiDestinationCatalogQuery: "",
    setMultiDestinationForm: (next) => { form = next(form); },
  };
  const real = source.slice(start, end) + "\nObject.assign(globalThis, { pick: selectMultiDestinationCatalogProduct, clear: clearMultiDestinationCatalogProduct });";
  const fill = (...picks) => {
    form = { marketPrice: "", msrpPrice: "", catalogProductId: "", language: "", forge: { plannedSellPrice: "", unitCost: "" }, tidetradr: { msrpPrice: "" } };
    for (const next of picks) {
      if (typeof next === "function") { next(form); continue; }
      // The app draws again between two picks, so each pick sees the form as it is now.
      scope.multiDestinationForm = form;
      vm.runInNewContext(real, scope);
      if (next === "clear") scope.clear(); else scope.pick(next);
    }
    return form;
  };
  const prices = (...picks) => { const { marketPrice, forge } = fill(...picks); return [marketPrice, forge.plannedSellPrice]; };
  const retail = (...picks) => { const { msrpPrice, forge, tidetradr } = fill(...picks); return [msrpPrice, forge.unitCost, tidetradr.msrpPrice]; };
  assert.deepEqual(prices(weedle), ["", ""], "no price taken from another card in the set, or from one with the same name");
  assert.deepEqual(prices(charizard), [250, 250], "a card with a price shows its own");
  assert.deepEqual(prices(charizard, weedle), ["", ""], "the card picked first takes its price with it");
  assert.deepEqual(prices(charizard, pikachu), [30, 30], "and the next card shows its own");
  assert.deepEqual(prices(charizard, "clear", weedle), ["", ""], "also when Clear match is pressed in between");
  assert.deepEqual(prices(box, weedle), ["", ""], "and after a sealed product");
  assert.deepEqual(prices(weedle, (typed) => { typed.marketPrice = "0.25"; }, "clear", weedle), ["0.25", ""], "Clear match leaves a typed price");
  assert.deepEqual(prices((blank) => { blank.marketPrice = "0.25"; }, weedle), ["0.25", ""], "a price typed first stays");
  assert.deepEqual(prices(charizard, (typed) => { typed.marketPrice = "0.25"; typed.forge = { plannedSellPrice: "1" }; }, weedle), ["0.25", "1"], "so do prices typed over the first card's");

  assert.deepEqual(prices(tin), ["", ""], "a sealed product takes no price from another one in its set");
  assert.deepEqual(retail(display), ["", "", ""], "nor the retail price of another one of its type");
  assert.deepEqual(prices(pack), ["", ""], "nor from one with its name in another set, or from a card with its name");
  assert.deepEqual(prices(box), [149.06, 149.06], "it shows its own");
  assert.deepEqual(retail(box), [49.99, 49.99, 49.99], "and the retail price the other list has for the same product");
  assert.deepEqual(prices(boxBuiltIn), [149.06, 149.06], "or the market price");
  assert.deepEqual(prices(box, tin), ["", ""], "the product picked first takes its prices with it");
  assert.deepEqual(retail(box, tin), ["", "", ""], "retail price and cost too");
  assert.deepEqual(retail(box, "clear", tin), ["", "", ""], "also when Clear match is pressed in between");
  assert.deepEqual(retail(box, bundle), [26.94, 26.94, 26.94], "and the next product shows its own");
  assert.deepEqual(retail(box, (typed) => { typed.msrpPrice = "55"; typed.forge = { ...typed.forge, unitCost: "40" }; }, tin), ["55", "40", ""], "a retail price or cost typed there stays");
});

test("the search's Language choice: its options, its rows, and the screens that show it", () => {
  assert.deepEqual(CATALOG_SEARCH_LANGUAGE_OPTIONS.map((option) => option.value), ["auto", "English", "Japanese", "All"]);
  assert.equal(catalogSearchLanguageChoice("Japanese"), "Japanese");
  assert.equal(catalogSearchLanguageChoice("Klingon"), "auto", "a choice the search does not know is English first");
  assert.equal(catalogSearchLanguageChoice(undefined), "auto");
  assert.equal(catalogSearchLanguageLabel("auto"), "English first");
  assert.equal(catalogSearchLanguageLabel("Japanese"), "Japanese only");
  const japanese = { language: "Japanese" };
  const older = {};
  assert.equal(catalogRowFitsSearchLanguage(japanese, "auto"), true);
  assert.equal(catalogRowFitsSearchLanguage(japanese, "All"), true);
  assert.equal(catalogRowFitsSearchLanguage(japanese, "English"), false);
  assert.equal(catalogRowFitsSearchLanguage(japanese, "Japanese"), true);
  assert.equal(catalogRowFitsSearchLanguage(older, "English"), true, "a row from before languages is English");
  assert.equal(catalogRowFitsSearchLanguage(older, "Japanese"), false);

  const app = flat("../src/App.jsx");
  has(app, "const [catalogLanguageFilter, setCatalogLanguageFilter] = useState(CATALOG_SEARCH_LANGUAGE_AUTO);", "the choice starts at English first");
  has(app, "game: gameChoice, language: effectiveLanguage, });", "the Market search passes the choice");
  has(app, "if (!catalogRowFitsSearchLanguage(product, effectiveLanguage)) return false;", "the local catalog honours the choice");
  has(app, "catalogLanguageFilter !== CATALOG_SEARCH_LANGUAGE_AUTO ? `Language: ${catalogSearchLanguageLabel(catalogLanguageFilter)}` : \"\",", "a filter chip names the choice");
  has(app, "setCatalogLanguageFilter(CATALOG_SEARCH_LANGUAGE_AUTO); setCatalogSearchHasRun(false);", "Clear puts it back");
  has(app, "catalogRefreshCanRun, catalogGame, catalogLanguageFilter]);", "a change searches again");
  const market = flat("../src/pages/Market.jsx");
  has(market, '<label htmlFor={languageChoiceId}>Language</label>', "the Market search shows the choice");
  has(market, '(catalogGame === CATALOG_GAME_AUTO || catalogGame === "pokemon")', "only for Pokémon searches");
  const workspace = flat("../src/features/deferredViews/CatalogWorkspaceContent.jsx");
  has(workspace, '<Field label="Language">', "the catalog workspace shows the choice");
});
