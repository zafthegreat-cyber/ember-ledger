// The Scan cards camera's signals combined into one decision (src/utils/scanSignals.mjs, Nov 29 2026).
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { combineScanSignals, describeAgreement, shouldAskAi, usableAiAnswers } from "../src/utils/scanSignals.mjs";

const card = (id, name = id) => ({ id, name });
const A = card("a", "Pikachu 025/165"), B = card("b", "Pikachu 160/159"), C = card("c", "Raichu"), D = card("d"), E = card("e");
const ids = (decision) => decision.choices.map((choice) => choice.id);

test("the reader's own match still files on its own when nothing disagrees", () => {
  const decision = combineScanSignals([{ source: "text", card: A }]);
  assert.equal(decision.card, A);
  assert.deepEqual(decision.agreedBy, ["text"]);
  const withLook = combineScanSignals([{ source: "text", card: A }, { source: "picture", card: B, strong: false }]);
  assert.equal(withLook.card, A, "a picture that only looks similar does not overrule the reader");
});

test("two signals that settle on different cards file nothing and offer both", () => {
  const decision = combineScanSignals([{ source: "text", card: A }, { source: "claude", card: B }]);
  assert.equal(decision.card, null);
  assert.equal(decision.conflict, true);
  assert.deepEqual(ids(decision).sort(), ["a", "b"]);
  const picture = combineScanSignals([{ source: "text", card: A }, { source: "picture", card: B }]);
  assert.equal(picture.card, null, "a picture that looks the same as another card stops the filing too");
});

test("agreement files a card the reader alone could not settle", () => {
  const aiPicksAChoice = combineScanSignals([{ source: "text", choices: [A, B, C] }, { source: "claude", card: B }]);
  assert.equal(aiPicksAChoice.card, B);
  assert.deepEqual(aiPicksAChoice.agreedBy.sort(), ["claude", "text"]);
  const twoAis = combineScanSignals([{ source: "text" }, { source: "claude", card: C }, { source: "openai", card: C }]);
  assert.equal(twoAis.card, C, "both AIs read the same card");
  const aiAndPicture = combineScanSignals([{ source: "picture", card: A, strong: false }, { source: "openai", card: A }]);
  assert.equal(aiAndPicture.card, A);
});

test("one signal alone, other than the reader, is only offered", () => {
  for (const signal of [{ source: "claude", card: A }, { source: "picture", card: A }, { source: "openai", card: A, strong: false }]) {
    const decision = combineScanSignals([{ source: "text" }, signal]);
    assert.equal(decision.card, null, signal.source);
    assert.deepEqual(ids(decision), ["a"]);
  }
  const weakTwice = combineScanSignals([{ source: "text", choices: [A] }, { source: "claude", card: A, strong: false }]);
  assert.equal(weakTwice.card, null, "two signals that only offer a card do not file it");
});

test("the two AIs disagreeing files nothing; cards named by more signals come first", () => {
  const decision = combineScanSignals([{ source: "text", choices: [C, D] }, { source: "claude", card: A }, { source: "openai", card: C }]);
  assert.equal(decision.card, null);
  assert.equal(decision.conflict, true);
  assert.equal(ids(decision)[0], "c", "the card the reader also offered comes first");
  assert.equal(ids(decision).length, 3);
  const many = combineScanSignals([{ source: "text", choices: [A, B, C, D, E] }]);
  assert.equal(many.choices.length, 5, "every choice is offered");
  assert.deepEqual(combineScanSignals([]), { card: null, choices: [], agreedBy: [], conflict: false, settledBy: [] });
  assert.equal(combineScanSignals([null, { card: A }]).card, null, "a signal without a source is ignored");
});

test("plain words, when to ask the AI, and which AI answers are usable", () => {
  assert.equal(describeAgreement(["text", "claude"]), "the card's text and AI (Claude)");
  assert.equal(describeAgreement(["text", "picture", "openai"]), "the card's text, your earlier scans and AI (OpenAI)");
  assert.equal(describeAgreement(["claude"]), "AI (Claude)");
  assert.equal(shouldAskAi({ decision: { card: A }, allowed: true, hasPhoto: true }), false, "settled: no AI");
  assert.equal(shouldAskAi({ decision: { card: null }, allowed: false, hasPhoto: true }), false, "not allowed: no AI");
  assert.equal(shouldAskAi({ decision: { card: null }, allowed: true, hasPhoto: false }), false);
  assert.equal(shouldAskAi({ decision: { card: null }, allowed: true, hasPhoto: true }), true);
  const answers = usableAiAnswers([
    { found: true, itemType: "card", name: "Pikachu", cardNumber: "025/165", source: "claude" },
    { found: false, itemType: "card", name: "x" },
    { found: true, itemType: "sealed", name: "Booster Box" },
    { found: true, itemType: "slab", name: "", cardNumber: "4/102" },
    { found: true, itemType: "card", name: "", cardNumber: "" },
  ]);
  assert.deepEqual(answers.map((answer) => answer.name || answer.cardNumber), ["Pikachu", "4/102"]);
});

test("a long list of equal fits is offered last and never helps file a card (Dec 13 2026)", () => {
  const list = { source: "text", choices: [A, B], more: [C, D, E] };
  assert.deepEqual(ids(combineScanSignals([list])), ["a", "b", "c", "d", "e"]);
  const named = combineScanSignals([list, { source: "claude", card: D }]);
  assert.equal(named.card, null, "the AI alone names it: a card far down a long list is not agreement");
  assert.deepEqual(ids(named), ["d", "a", "b", "c", "e"], "the AI's card comes first, each card once");
  assert.equal(combineScanSignals([list, { source: "claude", card: B }]).card, B, "one of the first choices still agrees, as before");
  assert.equal(combineScanSignals([{ source: "text", card: A, more: [B] }, { source: "openai", card: B, strong: false }]).card, A);
});

test("the live matcher: the picture memory and the AI check the text (Nov 29 2026)", async () => {
  const source = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const start = source.indexOf("  async function matchCardScanRows(rows = []) {");
  const end = source.indexOf("\n  function setQuickAddPath(", start);
  assert.ok(start > 0 && end > start, "the live matcher and its checks are extractable");
  const cards = {
    Pikachu: { id: "pika", name: "Pikachu", setName: "151", cardNumber: "025/165", marketPrice: 4 },
    Raichu: { id: "rai", name: "Raichu", setName: "151", cardNumber: "026/165", marketPrice: 2 },
    Charizard: { id: "char", name: "Charizard", setName: "Base Set", cardNumber: "4/102", marketPrice: 300 },
  };
  // What the picture memory remembers for each scan's print (the print itself is tested in
  // test-card-picture-memory.mjs).
  const remembered = {
    "print-pika": { catalogItemId: "pika", name: "Pikachu", cardNumber: "025/165", strong: true },
    "print-rai": { catalogItemId: "rai", name: "Raichu", cardNumber: "026/165", strong: true },
  };
  const unread = { cardName: "", cardNumber: "", unread: true, scanned: true };
  let state = { cardScanRows: [
    { id: "agree", cardName: "Pikachu", cardNumber: "025/165", scanPictureHash: "print-pika" },
    { id: "disagree", cardName: "Pikachu", cardNumber: "025/165", scanPictureHash: "print-rai" },
    { id: "plain", cardName: "Raichu", cardNumber: "026/165" },
    { id: "bothAis", ...unread },
    { id: "aisSplit", ...unread },
    { id: "noAi", cardName: "Pikachu", cardNumber: "", scanClues: null },
    { id: "fiveFit", cardName: "Machoke", cardNumber: "", scanClues: {} },
    { id: "fiveFitAi", cardName: "Machoke", cardNumber: "", scanClues: {} },
  ] };
  // Dec 13 2026: five printings fit equally, and every one is offered.
  const machokes = [1, 2, 3, 4, 5].map((at) => ({ id: `machoke-${at}`, name: "Machoke", setName: `Set ${at}`, cardNumber: `${at}/99` }));
  const answer = (name, cardNumber, source) => ({ found: true, itemType: "card", name, cardNumber, confidence: "high", source });
  const replies = {
    bothAis: [answer("Charizard", "4/102", "claude"), answer("Charizard", "4/102", "openai")],
    aisSplit: [answer("Charizard", "4/102", "claude"), answer("Raichu", "026/165", "openai")],
    fiveFitAi: [answer("Machoke", "5/99", "claude")],
  };
  const asked = [];
  const photos = new Map([["bothAis", "photo-1"], ["aisSplit", "photo-2"], ["plain", "photo-3"], ["fiveFitAi", "photo-4"]]);
  const scope = {
    ...(await import("../src/utils/cardLanguage.mjs")),
    ...(await import("../src/utils/scanSignals.mjs")),
    matchScannedCardRow: async (row) => (row.cardName !== "Machoke" ? { card: cards[row.cardName] || null, others: 0 }
      : row.cardNumber ? { card: machokes[4], others: 0 }
      : { card: null, others: 0, choices: machokes.slice(0, 4), more: machokes.slice(4) }),
    getTideTradrMarketInfo: (product) => ({ currentMarketValue: product.marketPrice }),
    catalogTitle: (product) => product.name,
    cardNameForChoice: (name) => name,
    setQuickAddWizard: (fn) => { state = fn(state); },
    matchCardPicture: (hash) => (remembered[hash] ? [remembered[hash]] : []),
    scanPhotosRef: { current: photos },
    cardPicturesRef: { current: [] },
    scannerAi: {
      allowed: true,
      onIdentify: async (photo) => {
        const id = [...photos].find(([, held]) => held === photo)?.[0];
        asked.push(id);
        return { ok: true, result: replies[id]?.[0], results: replies[id] || [] };
      },
    },
  };
  vm.runInNewContext(source.slice(start, end) + "\nglobalThis.match = matchCardScanRows;", scope);
  await scope.match(state.cardScanRows);
  const row = Object.fromEntries(state.cardScanRows.map((candidate) => [candidate.id, candidate]));

  assert.equal(row.agree.matchState, "matched");
  assert.equal(row.agree.matchedProduct.id, "pika");
  assert.equal(row.agree.matchedBy, "signals");
  assert.equal(row.agree.matchedAgreed, "the card's text and your earlier scans", "the row says which checks agreed");

  assert.equal(row.disagree.matchState, "review", "the text and a picture that looks the same as another card: nothing is filed");
  assert.equal(row.disagree.matchedChoicesBy, "signals");
  assert.deepEqual(Array.from(row.disagree.matchedChoices, (choice) => choice.product.id).sort(), ["pika", "rai"]);

  assert.equal(row.plain.matchState, "matched", "the text alone still files a card nothing disagrees with");
  assert.equal(row.plain.matchedBy, "number");

  assert.equal(row.bothAis.matchState, "matched", "both AIs read the same card the text could not");
  assert.equal(row.bothAis.cardName, "Charizard", "the unread row takes the card's name and number");
  assert.equal(row.bothAis.cardNumber, "4/102");
  assert.equal(row.bothAis.unread, false);
  assert.equal(row.bothAis.aiChecked, true);
  assert.equal(row.bothAis.matchedFor, "Charizard|4/102", "the match belongs to the row's new name and number");
  assert.equal(row.bothAis.matchedAgreed, "AI (Claude) and AI (OpenAI)");

  assert.equal(row.aisSplit.matchState, "review", "the two AIs disagree: both are offered");
  assert.equal(row.aisSplit.aiChecked, true, "a row is asked about once");
  assert.deepEqual(Array.from(row.aisSplit.matchedChoices, (choice) => choice.product.id).sort(), ["char", "rai"]);

  const offeredIds = (candidate) => Array.from(candidate.matchedChoices, (choice) => choice.product.id);
  assert.equal(row.fiveFit.matchState, "review");
  assert.deepEqual(offeredIds(row.fiveFit), machokes.map((card) => card.id), "all five printings are offered, not four");
  assert.equal(row.fiveFitAi.matchState, "review", "the AI naming the fifth does not file it");
  assert.deepEqual(offeredIds(row.fiveFitAi), ["machoke-5", "machoke-1", "machoke-2", "machoke-3", "machoke-4"], "but it is offered first");

  assert.equal(row.noAi.matchState, undefined, "a row with nothing to check waits, as before");
  assert.deepEqual(asked.sort(), ["aisSplit", "bothAis", "fiveFitAi"], "the AI is asked only about cards nothing else settled");
  assert.deepEqual([...photos.keys()], [], "held photos are let go once the card is settled or the AI has looked");
});

test("a binder page's rows are matched three at a time, and a slow AI check holds up no other row (Nov 29 2026, speeds)", async () => {
  const source = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const start = source.indexOf("  async function matchCardScanRows(rows = []) {");
  const end = source.indexOf("\n  function setQuickAddPath(", start);
  let inFlight = 0;
  let most = 0;
  const later = (ms, value) => new Promise((settle) => setTimeout(() => settle(value), ms));
  const filed = [];
  let state = { cardScanRows: [
    { id: "slowAi", cardName: "", cardNumber: "", unread: true, scanned: true },
    ...Array.from({ length: 8 }, (_, index) => ({ id: `row${index}`, cardName: "Pikachu", cardNumber: "025/165" })),
  ] };
  let aiDone = false;
  const scope = {
    ...(await import("../src/utils/cardLanguage.mjs")),
    ...(await import("../src/utils/scanSignals.mjs")),
    matchScannedCardRow: async (row) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await later(20);
      inFlight -= 1;
      return { card: row.cardName === "Pikachu" ? { id: "pika", name: "Pikachu", setName: "151", cardNumber: "025/165", marketPrice: 4 } : null, others: 0 };
    },
    getTideTradrMarketInfo: (product) => ({ currentMarketValue: product.marketPrice }),
    catalogTitle: (product) => product.name,
    cardNameForChoice: (name) => name,
    setQuickAddWizard: (fn) => {
      const before = new Map(state.cardScanRows.map((row) => [row.id, row.matchState]));
      state = fn(state);
      for (const row of state.cardScanRows) if (row.matchState && !before.get(row.id)) filed.push({ id: row.id, aiDone });
    },
    matchCardPicture: () => [],
    scanPhotosRef: { current: new Map([["slowAi", "photo"]]) },
    cardPicturesRef: { current: [] },
    // The first row's AI check takes far longer than every other row's lookup.
    scannerAi: { allowed: true, onIdentify: async () => { inFlight += 1; most = Math.max(most, inFlight); await later(300); inFlight -= 1; aiDone = true; return { ok: false }; } },
  };
  vm.runInNewContext(source.slice(start, end) + "\nglobalThis.match = matchCardScanRows;", scope);
  await scope.match(state.cardScanRows);
  assert.equal(most, 3, "three rows at once (lookups and the AI check), never more");
  assert.equal(state.cardScanRows.filter((row) => row.matchState === "matched").length, 8, "every readable row is filed");
  assert.ok(filed.filter((entry) => entry.id !== "slowAi").every((entry) => !entry.aiDone), "the other rows were filed while the slow AI check was still out");
});
