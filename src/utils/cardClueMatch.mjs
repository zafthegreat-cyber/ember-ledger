// Picks a card when its printed number could not be read (Nov 26 2026, owner's
// inventory scans: "make it so even the scanner can"). Foil patterns, sleeves, glare
// and scanner jams hide the small number at the bottom of a card, but the rest of
// the card still says which printing it is: the name, the year on the copyright
// line, the HP, the attack names and whatever pieces of the number did come through.
// This weighs those clues against the catalog's printings of the card and picks one
// only when it clearly fits best and nothing read from the card disagrees with it.
// Pure, for tests. The catalog rows and their facts are fetched by cardClueLookup.js.

import {
  catalogCardNameKey, catalogPrintingKey, catalogRowName, catalogRowNumber, catalogRowSet, isSpecialPrintSet,
} from "./catalogResultIdentity.mjs";

const plainText = (value = "") => String(value).replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/\r/g, "");
const lettersOf = (value = "") => String(value).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
const stripZeros = (value = "") => String(value).toLowerCase().replace(/^([a-z]*)0+(?=\d)/, "$1");
// Dec 12 2026: the catalog names some cards with a tag in brackets ("Professor's Research
// [Professor Oak]", "Boss's Orders [Ghetsis] - 172/193", "Brock's Vulpix [W Stamped]"), which
// is not printed in the card's name bar. The clue match keys names without it.
const clueNameKey = (value = "") => catalogCardNameKey(String(value || "").replace(/\s*\[[^\]]*\]/g, ""));

/**
 * What the catalog knows about one card, from its tcg_card_details row:
 * { published: "2021-06-18T00:00:00", facts: [{ name: "HP", value: "150" }, { name: "Attack 1", value: "[2P] Reinforced Punch (60+)..." }] }
 * becomes { year: 2021, hp: 150, attacks: ["Reinforced Punch", "Megaton Fall"] }.
 * A row from the other source has { released: "2011/03/01" } and nothing else: { year: 2011, hp: 0, attacks: [] }.
 */
export function cardFactsFromDetails(row = {}) {
  const list = Array.isArray(row?.facts) ? row.facts.filter((entry) => entry && typeof entry === "object") : [];
  const valueOf = (name) => list.find((entry) => entry.name === name)?.value;
  const attacks = [];
  const addAttack = (name) => {
    const tidy = String(name || "").replace(/\s+/g, " ").trim();
    if (lettersOf(tidy).replace(/ /g, "").length < 4 || tidy.split(" ").length > 4) return;
    if (!attacks.some((known) => known.toLowerCase() === tidy.toLowerCase())) attacks.push(tidy);
  };
  for (const entry of list) {
    if (/^Attack \d$/.test(String(entry.name || ""))) {
      // "[2P] Reinforced Punch (60+)", "C][C][C] Fighting Fist (120+)", "<b>Gentle Slap -- 40</b>",
      // "[F] Detect - Flip a coin." (Dec 12 2026: Undaunted's Hitmonchan lost its "Detect" to this
      // form, so only its HGSS promo twin had the attack read from the card, and was filed).
      addAttack(plainText(entry.value).split("\n")[0].trim().replace(/^(?:\[[^\]]*\]|[A-Z0-9]{1,6}\])+\s*/, "").replace(/\s*(?:\(|--|—|–).*$/, "").replace(/\s+-\s.*$/, ""));
    } else if (entry.name === "CardText") {
      for (const match of plainText(entry.value).matchAll(/(?:Ability|Pok[eé]-?\s?(?:Power|Body)|Ancient Trait)\s*[—–:-]+\s*([^\n]+)/gi)) addAttack(match[1]);
    }
  }
  // Nov 27 2026: about 120 cards have their details from the other source, which keeps only
  // the set's release date ("2011/03/01" in released) and no HP or attacks. The year alone
  // still rules such a card in or out (a 2011 promo against a card read as 2026).
  const year = Number(String(row?.published || row?.released || "").slice(0, 4));
  return { year: year >= 1996 && year <= 2099 ? year : 0, hp: Number(valueOf("HP")) || 0, attacks };
}

function editsWithin(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return false;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return previous[b.length] <= limit;
}

/** True when an attack or ability name is in the text read from the card, allowing one misread letter in a long word. */
export function attackIsInText(attack = "", textLetters = "", textWords = new Set()) {
  const phrase = lettersOf(attack);
  if (phrase.replace(/ /g, "").length < 5) return false;
  if (textLetters.includes(phrase)) return true;
  // A long name broken up by stray spaces ("Mega Pun ch").
  const joined = phrase.replace(/ /g, "");
  if (joined.length >= 8 && textLetters.replace(/ /g, "").includes(joined)) return true;
  const words = phrase.split(" ").filter((word) => word.length >= 3);
  if (!words.length || !words.some((word) => word.length >= 5)) return false;
  return words.every((word) => textWords.has(word) || (word.length >= 6 && [...textWords].some((seen) => editsWithin(word, seen, 1))));
}

const differingPlaces = (a, b) => (a.length === b.length ? [...a].filter((ch, index) => ch !== b[index]).length : Infinity);

/**
 * How well the pieces of a number read from the card fit a catalog number.
 * 8 the whole number; 5 the card's own number with a total one digit off ("185/208"
 * for 185/202) or the number and total run together ("12877198" for 128/198);
 * 4 one digit off in the card's own number, or the total cut short ("73/1" for 73/106);
 * 3 the end of the number with the whole total ("4/102" for 34/102); 2 the total alone.
 */
export function numberPieceScore(cardNumber = "", parts = [], digitRuns = []) {
  const [rawNumber = "", rawTotal = ""] = String(cardNumber || "").toLowerCase().replace(/\s+/g, "").split("/");
  const own = stripZeros(rawNumber), total = stripZeros(rawTotal);
  if (!own) return 0;
  let best = 0;
  for (const part of parts) {
    const [readNumber = "", readTotal = ""] = String(part || "").toLowerCase().replace(/\s+/g, "").split("/");
    const n = stripZeros(readNumber), t = stripZeros(readTotal);
    // Dec 13 2026 (owner's Gloom 002/094 read as "002/054"): a number printed with zeros in front
    // is as long as it is printed. "002" says as much as "102"; a bare "2" still says little.
    const ownRead = n === own && (n.length >= 2 || /^0+[1-9]$/.test(readNumber));
    let points = 0;
    if (n && t && total) {
      if (n === own && t === total) points = 8;
      else if (ownRead && differingPlaces(t, total) === 1) points = 5;
      else if (t === total && t.length >= 2 && differingPlaces(n, own) === 1 && own.length >= 2) points = 4;
      else if (n === own && n.length >= 2 && t.length < total.length && total.startsWith(t)) points = 4;
      else if (t === total && t.length >= 2 && n.length < own.length && own.endsWith(n)) points = 3;
      else if (t === total && t.length >= 2) points = 2;
    } else if (t && total) {
      if (t === total && t.length >= 2) points = 2;
    } else if (n && !readTotal) {
      if (n === own && n.length >= 2) points = 2;
    }
    best = Math.max(best, points);
  }
  if (total.length >= 2 && /^\d+$/.test(total)) {
    for (const run of digitRuns) {
      const digits = String(run || "");
      if (total.length >= 3 && digits === rawTotal) best = Math.max(best, 2);
      const joined = rawNumber.length + rawTotal.length;
      if (rawNumber.length >= 2 && digits.length >= joined && digits.length <= joined + 2 && digits.startsWith(rawNumber) && digits.endsWith(rawTotal)) best = Math.max(best, 5);
      // Dec 12 2026 (the owner's scans drawn as phone photos): the end of the card's own number
      // run into the total, the "/" lost ("073" for 60/73): worth the total alone.
      const head = digits.slice(0, digits.length - rawTotal.length);
      if (digits.length >= 3 && head && head.length < own.length && digits.endsWith(rawTotal) && own.endsWith(head)) best = Math.max(best, 2);
    }
    // A run that starts with 0 is printed like a card's own number ("076" for 076/182): the
    // number alone is worth the total alone, and with the total read as a run of its own
    // ("096" and "197" for 096/197) it is the number cut in two.
    const ownRun = digitRuns.some((run) => /^0\d{2}$/.test(String(run || "")) && stripZeros(run) === own);
    if (ownRun) best = Math.max(best, rawTotal.length >= 3 && digitRuns.some((run) => String(run || "") === rawTotal) ? 5 : 2);
  }
  return best;
}

/**
 * Dec 13 2026: the number reader (cardNumberNet.mjs) gives every number it thought possible, each
 * with how sure it was ([["22/105", 0.4], ["22/109", 0.3]]). Alone none of them may be sure enough,
 * but a card has few printings and their numbers are known: the one printing whose number is on
 * that list is very likely the card.
 * cardNumbers: the numbers of all printings of the card. Returns a Map of number -> points:
 * 4 when one printing has at least four fifths of the chance there is, 2 when it has half.
 */
export function possibleNumberPoints(numbersSeen = [], cardNumbers = []) {
  const tidy = (value) => String(value || "").toLowerCase().replace(/\s+/g, "").split("/").map(stripZeros).join("/");
  const chances = new Map();
  for (const [number, sure] of Array.isArray(numbersSeen) ? numbersSeen : []) chances.set(tidy(number), Math.max(Number(sure) || 0, chances.get(tidy(number)) || 0));
  const points = new Map();
  if (!chances.size) return points;
  const listed = [...new Set(cardNumbers.map(tidy))].filter((number) => chances.has(number));
  const all = listed.reduce((sum, number) => sum + chances.get(number), 0) + 0.02;
  for (const number of listed) {
    const share = chances.get(number) / all;
    if (share >= 0.5) points.set(number, share >= 0.8 ? 4 : 2);
  }
  return points;
}

// A first print or stamped run of a card that also has a main printing.
const VARIANT_SET = /\(shadowless\)|shadowless|1st edition/i;

/**
 * The cards offered for a scan nothing settled (Dec 13 2026, owner's Machoke 34/102: five
 * printings fit equally, four were shown and the fifth was the card). Every one is offered;
 * none is dropped without a word.
 *   choices  the first four: as before, these also count as the text naming them when
 *            another check settles on one (see combineScanSignals), so they can file a card
 *   more     the rest: shown after them, and never a reason to file. A long list says little
 *            about any one card in it.
 */
const VOTING_CHOICES = 4;
function splitOffer(rows) {
  return { choices: rows.slice(0, VOTING_CHOICES), more: rows.slice(VOTING_CHOICES) };
}

/**
 * The catalog card that the clues point to.
 *   read        { name, otherNames, number, clues, text } from the card reader. otherNames are
 *               card names found in the card's text; a card found under one of those needs
 *               an attack name or a number piece to agree, because a card's text also names other cards.
 *   candidates  catalog rows (mapped or raw) for those names
 *   factsById   Map of catalog id -> cardFactsFromDetails()
 * Returns { card, sure, others, why, choices, more, nameFromText }. card is null when no
 * printing stands out; choices then lists up to four printings that fit equally well, and
 * more the rest of them (see splitOffer).
 * sure is true when a piece of the number agrees, or two different kinds of clue do.
 * A pick resting on one kind alone (only the year, say) is right when the catalog has
 * every printing of the card, and the catalog does not: it is offered, not filed.
 * A printing the catalog has no facts for (a new set) cannot be ruled out by year, HP
 * or attacks, so it stays level with the best fit on those and only a number piece separates them.
 *
 * Nov 26 2026 (dark foil cards whose name bar cannot be read):
 *   species   read.species is the species from the card's Pokédex line. When the name read is
 *             just that species, any card of it is a candidate ("Skitty" also fits "Erika's Skitty").
 *   set       a set code read from the card that is the candidate's own set counts for it; a
 *             code that matches nothing was misread and counts for nothing.
 *   modern    clues.modern (a Pokédex line with "HT:" and "WT:") rules out 1999-2003 printings.
 */
export function pickCardByClues({ name = "", otherNames = [], number = "", clues = {}, text = "", species = "" } = {}, candidates = [], factsById = new Map()) {
  const none = { card: null, sure: false, others: 0, why: [], choices: [], more: [], nameFromText: false };
  const mainKey = clueNameKey(name);
  const textKeys = new Set((otherNames || []).map((other) => clueNameKey(other)).filter((key) => key && key !== mainKey));
  const speciesWords = lettersOf(species);
  const bySpecies = Boolean(speciesWords) && (!mainKey || mainKey === clueNameKey(species));
  // A card of several Pokémon ("Togepi & Cleffa & Igglybuff-GX") has no Pokédex line of its own.
  const ofSpecies = (row) => bySpecies && !String(catalogRowName(row)).includes("&") && ` ${lettersOf(catalogRowName(row).replace(/\s*\([^)]*\)/g, ""))} `.includes(` ${speciesWords} `);
  if (!mainKey && !textKeys.size && !bySpecies) return none;
  const setCodes = new Set((clues?.setCodes || []).map((code) => String(code).toUpperCase()));
  const textLetters = lettersOf(text);
  const textWords = new Set(textLetters.split(" ").filter((word) => word.length >= 3));
  const years = (clues?.years || []).map(Number).filter(Boolean);
  const parts = [...(clues?.numberParts || []), ...(String(number).includes("/") ? [number] : [])];
  const digitRuns = clues?.digitRuns || [];

  const byPrinting = new Map();
  for (const row of candidates) {
    if (!row) continue;
    const nameKey = clueNameKey(catalogRowName(row));
    const named = nameKey === mainKey || ofSpecies(row);
    // Dec 12 2026 (owner's scans: Cofagrigus ex, Vespiquen ex read without the "ex" logo): the
    // ex card of the name read is a candidate too, kept only when a piece of its number or an
    // attack agrees and nothing read disagrees (see below). "Articuno" is still not "Articuno ex"
    // on the name alone.
    const suffixed = !named && Boolean(mainKey) && nameKey === `${mainKey}ex`;
    const fromText = !named && !suffixed;
    if (fromText && !textKeys.has(nameKey)) continue;
    if (!String(catalogRowNumber(row) || "").trim()) continue; // sealed products and rows with no number are not cards to pick here
    const facts = factsById.get(String(row.id)) || factsById.get(row.id) || null;
    const key = `${catalogPrintingKey(row)}|${String(catalogRowName(row)).includes("(") ? catalogRowName(row) : ""}`;
    const known = byPrinting.get(key);
    if (!known || (!known.facts && facts)) byPrinting.set(key, { row, facts, fromText, suffixed });
  }
  if (!byPrinting.size) return none;

  const possible = possibleNumberPoints(clues?.numbersSeen, [...byPrinting.values()].filter((entry) => !entry.fromText).map((entry) => catalogRowNumber(entry.row)));
  const scoredAll = [...byPrinting.values()].map((entry) => {
    const why = new Set();
    let score = 0, conflicts = 0;
    const seenPoints = entry.fromText ? 0 : possible.get(String(catalogRowNumber(entry.row)).toLowerCase().replace(/\s+/g, "").split("/").map(stripZeros).join("/")) || 0;
    const numberPoints = Math.max(seenPoints, numberPieceScore(catalogRowNumber(entry.row), parts, digitRuns));
    if (numberPoints) { score += numberPoints; why.add(numberPoints >= 3 ? "number" : "total"); }
    const facts = entry.facts;
    if (facts?.year) {
      if (years.length) {
        const gap = Math.min(...years.map((year) => Math.abs(year - facts.year)));
        if (gap === 0) { score += 3; why.add("year"); }
        else if (gap >= 2) { score -= 4; conflicts += 1; }
      } else if (clues?.wizards) {
        if (facts.year >= 1999 && facts.year <= 2003) { score += 2; why.add("year"); }
        else { score -= 4; conflicts += 1; }
      } else if (clues?.modern && facts.year <= 2003) { score -= 4; conflicts += 1; }
    }
    const rowCode = String(entry.row.setCode ?? entry.row.set_code ?? "").toUpperCase();
    if (rowCode && setCodes.has(rowCode)) { score += 3; why.add("set"); }
    if (facts?.hp && clues?.hp) {
      if (facts.hp === Number(clues.hp)) { score += 2; why.add("hp"); }
      else { score -= 3; conflicts += 1; }
    }
    const attacksSeen = (facts?.attacks || []).filter((attack) => attackIsInText(attack, textLetters, textWords));
    const attackHits = attacksSeen.length;
    if (attackHits) { score += Math.min(2, attackHits) * 3; why.add("attack"); }
    const blind = !facts || (!facts.year && !facts.hp && !(facts.attacks || []).length);
    return { ...entry, score, conflicts, why, numberPoints, blind, attacksSeen };
  });
  // Nov 27 2026 (owner's Delta Species Ditto, held so close its name bar was cut off): of the
  // ten Delta Species Dittos only one has "Linear Attack", and that was read from the card. A
  // name found only in the card's text, with a long attack name that no other printing of it
  // has, is offered (one kind of clue: never filed) even without a second clue.
  const longAttack = (attack) => /\s/.test(String(attack).trim()) || String(attack).replace(/[^A-Za-zÀ-ž]/g, "").length >= 8;
  const onlyOneHas = (attack) => scoredAll.filter((other) => other.attacksSeen.some((seen) => lettersOf(seen) === lettersOf(attack))).length === 1;
  const ownAttack = (entry) => !entry.conflicts && entry.attacksSeen.some((attack) => longAttack(attack) && onlyOneHas(attack));
  const bestOther = Math.max(0, ...scoredAll.filter((entry) => !entry.blind && !entry.fromText && !entry.suffixed).map((entry) => entry.score - entry.numberPoints));
  const scored = scoredAll.map((entry) => (entry.blind && !entry.fromText && !entry.suffixed && bestOther > 0 ? { ...entry, score: entry.numberPoints + bestOther } : entry))
    .filter((entry) => !entry.fromText || ((entry.why.has("attack") || entry.why.has("number")) && entry.score >= 5) || ownAttack(entry))
    .filter((entry) => !entry.suffixed || (!entry.conflicts && entry.score >= 4 && (entry.numberPoints > 0 || entry.why.has("attack"))));
  if (!scored.length) return none;

  const top = Math.max(...scored.map((entry) => entry.score));
  const narrow = (list, keep) => { const kept = list.filter(keep); return kept.length ? kept : list; };
  // The plain card rather than a variant row, the main set rather than a stamped
  // reprint or first print run: the same order of choices pickScannedCard makes.
  const mainPrintings = (entries) => {
    let kept = narrow(entries, (entry) => !String(catalogRowName(entry.row)).includes("("));
    // A tag in brackets is a stamp ("[W Stamped]") unless every card left has one ("[Professor Oak]").
    kept = narrow(kept, (entry) => !String(catalogRowName(entry.row)).includes("["));
    kept = narrow(kept, (entry) => !isSpecialPrintSet(entry.row));
    return narrow(kept, (entry) => !VARIANT_SET.test(catalogRowSet(entry.row)));
  };
  // Cards the catalog has facts for come before ones it knows nothing about.
  const offerOf = (entries) => splitOffer([...entries].sort((a, b) => Number(a.blind) - Number(b.blind) || b.score - a.score).map((entry) => entry.row));
  // With only a name or one clue to go on, more than four cards are all "more", newest first.
  const looseOfferOf = (entries) => (entries.length <= VOTING_CHOICES ? offerOf(entries) : {
    choices: [],
    more: [...entries].sort((a, b) => Number(a.blind) - Number(b.blind) || b.score - a.score || (b.facts?.year || 0) - (a.facts?.year || 0)).map((entry) => entry.row),
  });
  if (top < 2) {
    // Nov 27 2026 (owner's Rocket's Snorlax, its HP read as 20 from an attack's damage): with
    // no number read, nothing else picks out a printing, or one misread clue counts against
    // the only one there is. A name that belongs to only a few printings still says a lot:
    // those are offered (never filed), unless two things read from the card disagree with one.
    // A row whose number was read is left to that number (see settleScanMatch), unless that
    // number fits none of the printings of the name read (Dec 12 2026, owner's Luxurious Cape
    // 166/182 read as "16/120"): then it was misread, and counts as no number.
    const numberFits = String(number).trim() && scored.some((entry) => entry.numberPoints > 0);
    const named = numberFits ? [] : mainPrintings(scored.filter((entry) => !entry.fromText && entry.conflicts <= 1));
    return { ...none, ...looseOfferOf(named) };
  }
  // Every printing within two points of the best one still fits about as well.
  const close = scored.filter((entry) => entry.score > top - 2);
  const list = mainPrintings(close);
  // Nov 26 2026: a reprint under another number that fits just as well (a trainer-kit copy
  // of a main-set card) is set aside above, but with no piece of the number read it cannot
  // be told from the main-set card, so it is offered beside it instead of being dropped.
  // Only a reprint the catalog has facts for: one it knows nothing about (a World
  // Championship copy with no card details) ties on the benefit of the doubt alone, and
  // stays set aside as before.
  const numberOf = (entry) => String(catalogRowNumber(entry.row) || "").toLowerCase().replace(/\s+/g, "").split("/").map(stripZeros).join("/");
  const listed = new Set(list);
  const listedNumbers = new Set(list.map(numberOf));
  const setAside = close.filter((entry) => !listed.has(entry) && !entry.blind && !entry.conflicts && entry.score >= top && !listedNumbers.has(numberOf(entry)));
  // The HP alone, or the set total alone: never a pick, but a few printings that fit equally are worth offering.
  if (top < 3) return { ...none, ...looseOfferOf(list) };
  // Picked only when one printing is left and nothing read from the card disagrees with it.
  // Dec 12 2026 (owner's Okidogi 057/131, its HP 130 read as 190): one printing that a piece of
  // its number picks out, with one misread clue against it, is offered rather than dropped.
  const pinned = list.length === 1 && list[0].conflicts === 1 && list[0].numberPoints >= 3;
  if (list.length > 1) return { ...none, ...offerOf([...list, ...setAside]) };
  if (list[0].conflicts) return { ...none, choices: pinned ? [list[0].row] : [] };
  const picked = list[0];
  if (setAside.length && !picked.why.has("number")) return { ...none, ...offerOf([picked, ...setAside]) };
  // Dec 13 2026 (owner's Gloom 002/094): its number was read, yet a stray "110", the HP and the
  // word "drool" in its text (an attack of the other card) picked Gloom 42/110. When the number
  // read from the card fits another printing better than the pick, both are offered and neither
  // is filed.
  const rivals = mainPrintings(scored.filter((entry) => entry !== picked && !entry.fromText && entry.numberPoints >= 3 && entry.numberPoints > picked.numberPoints));
  if (rivals.length) return { ...none, ...offerOf([picked, ...rivals]) };
  const others = new Set(close.filter((entry) => entry !== picked).map((entry) => catalogPrintingKey(entry.row))).size;
  // The year and the set code say the same thing (which set), so together they are one kind.
  const kinds = new Set([...picked.why].map((kind) => (kind === "set" ? "year" : kind)));
  const sure = picked.why.has("number") || kinds.size >= 2;
  return { card: picked.row, sure, others, why: [...picked.why], choices: [], more: [], nameFromText: picked.fromText };
}

// "Iono's Kilowattrel - 055/159 (Cosmos Holo) [Staff]" -> "Iono's Kilowattrel"
const plainCardName = (value = "") => String(value).replace(/\s*\([^)]*\)/g, "").replace(/\s*\[[^\]]*\]/g, "").replace(/\s+-\s+.*$/, "").trim();
const sameCardNumber = (a, b) => {
  const tidy = (value) => String(value || "").toLowerCase().replace(/\s+/g, "").split("/").map(stripZeros).join("/");
  return Boolean(tidy(a)) && tidy(a) === tidy(b);
};

/**
 * True when a card's name is in what was read from the card (the name that was read, or
 * the card's text). A long name counts when its letters are there however they were spaced
 * or punctuated ("Iono's Kilowattrel" read as "Ionos Kilowattrel"); a short one ("Lass",
 * "Seel") only as a whole word, because four letters turn up inside other words.
 */
export function nameIsInText(cardName = "", textLetters = "", textWords = new Set()) {
  const letters = lettersOf(plainCardName(cardName));
  const joined = letters.replace(/ /g, "");
  if (joined.length < 3) return false;
  if (joined.length >= 7 && textLetters.replace(/ /g, "").includes(joined)) return true;
  const words = letters.split(" ").filter((word) => word.length >= 3);
  return words.length > 0 && words.every((word) => textWords.has(word) || (word.length >= 6 && [...textWords].some((seen) => editsWithin(word, seen, 1))));
}

/**
 * The catalog card for a number that was read in full when the name was not (Nov 27 2026).
 * Measured on camera pictures of the owner's scanned cards: in about 7 of 100 reads the
 * number is right and the name is wrong. Trainer cards, whose name sits elsewhere; "Iono's"
 * read as "Ionos"; the "Evolves from" name taken for the card's own. A printed number
 * belongs to very few cards (055/159 is Iono's Kilowattrel and one Zeraora), so the number
 * finds the card and the rest of what was read says which of them it is.
 *   read        { name, number, clues, text } from the card reader
 *   candidates  catalog rows with that number (other rows are ignored)
 *   factsById   Map of catalog id -> cardFactsFromDetails()
 * Returns { card, sure, others, why, choices, more }. sure is true when the card's name is in
 * what was read, or two different kinds of clue agree. A card that is the only one with the
 * number, with nothing else to go on, is offered as a choice and not filed. A few cards can
 * share it: each is offered when the number reader saw the number plainly (Dec 13 2026).
 */
export function pickCardByNumber({ name = "", number = "", clues = {}, text = "" } = {}, candidates = [], factsById = new Map()) {
  const none = { card: null, sure: false, others: 0, why: [], choices: [], more: [] };
  if (!String(number || "").trim()) return none;
  const textLetters = lettersOf(`${name}\n${text}`);
  const textWords = new Set(textLetters.split(" ").filter((word) => word.length >= 3));
  const years = (clues?.years || []).map(Number).filter(Boolean);

  const byPrinting = new Map();
  for (const row of candidates) {
    if (!row || !sameCardNumber(catalogRowNumber(row), number)) continue;
    const facts = factsById.get(String(row.id)) || factsById.get(row.id) || null;
    const key = `${catalogPrintingKey(row)}|${String(catalogRowName(row)).includes("(") ? catalogRowName(row) : ""}`;
    const known = byPrinting.get(key);
    if (!known || (!known.facts && facts)) byPrinting.set(key, { row, facts });
  }
  if (!byPrinting.size) return none;

  const scored = [...byPrinting.values()].map((entry) => {
    const why = new Set();
    let score = 0, conflicts = 0;
    if (nameIsInText(catalogRowName(entry.row), textLetters, textWords)) { score += 5; why.add("name"); }
    const facts = entry.facts;
    if (facts?.year) {
      if (years.length) {
        const gap = Math.min(...years.map((year) => Math.abs(year - facts.year)));
        if (gap === 0) { score += 3; why.add("year"); }
        else if (gap >= 2) { score -= 4; conflicts += 1; }
      } else if (clues?.wizards) {
        if (facts.year >= 1999 && facts.year <= 2003) { score += 2; why.add("year"); }
        else { score -= 4; conflicts += 1; }
      }
    }
    if (facts?.hp && clues?.hp) {
      if (facts.hp === Number(clues.hp)) { score += 2; why.add("hp"); }
      else { score -= 3; conflicts += 1; }
    }
    const attackHits = (facts?.attacks || []).filter((attack) => attackIsInText(attack, textLetters, textWords)).length;
    if (attackHits) { score += Math.min(2, attackHits) * 3; why.add("attack"); }
    return { ...entry, score, conflicts, why };
  });

  const narrow = (list, keep) => { const kept = list.filter(keep); return kept.length ? kept : list; };
  // The plain card rather than a variant row, the main set rather than a stamped reprint.
  const mainPrintings = (list) => {
    let kept = narrow(list, (entry) => !String(catalogRowName(entry.row)).includes("("));
    kept = narrow(kept, (entry) => !isSpecialPrintSet(entry.row));
    return narrow(kept, (entry) => !VARIANT_SET.test(catalogRowSet(entry.row)));
  };
  // Different cards that share the number: 055/159 is two cards, each with reprint rows of its own.
  // Some rows carry the number in the name ("Rayquaza V 100/159", the jumbo card).
  const cardOf = (entry) => catalogCardNameKey(plainCardName(catalogRowName(entry.row)).replace(/[\s-]+[A-Z]{0,4}\d{1,3}\/[A-Z]{0,4}\d{1,3}\s*$/i, ""));
  const cardsWithNumber = new Set(scored.map(cardOf)).size;
  const top = Math.max(...scored.map((entry) => entry.score));
  if (top < 2) {
    // Nothing read says which card it is. When the number belongs to one card only, that card is offered.
    const only = mainPrintings(scored);
    if (cardsWithNumber === 1 && only.length) return { ...none, choices: [only[0].row] };
    // Several cards share it. A number the number reader saw plainly was right 290 times in 291,
    // so one printing of each is offered; a number only the text reader gave is not enough.
    const seenPlainly = (clues?.numbersSeen || []).some(([seen, sure]) => sure >= 0.6 && sameCardNumber(seen, number));
    if (!seenPlainly) return none;
    const eachCard = new Map();
    for (const entry of narrow(scored, (candidate) => !candidate.conflicts)) {
      const key = cardOf(entry);
      eachCard.set(key, [...(eachCard.get(key) || []), entry]);
    }
    const offer = [...eachCard.values()].map((entries) => mainPrintings(entries)[0]).sort((a, b) => b.score - a.score);
    return { ...none, ...splitOffer(offer.map((entry) => entry.row)) };
  }
  const list = mainPrintings(scored.filter((entry) => entry.score > top - 2));
  if (list.length !== 1) return { ...none, ...splitOffer([...list].sort((a, b) => b.score - a.score).map((entry) => entry.row)) };
  const picked = list[0];
  // Something read disagrees (an HP misread, say): offered, not filed.
  if (picked.conflicts) return { ...none, choices: [picked.row] };
  const others = new Set(scored.filter((entry) => entry !== picked && entry.score > top - 2).map((entry) => catalogPrintingKey(entry.row))).size;
  const sure = picked.why.has("name") || picked.why.size >= 2;
  return { card: picked.row, sure, others, why: [...picked.why], choices: [], more: [] };
}

/**
 * The clue match for one scanned row: which catalog rows to fetch, and what to make of them.
 *   row         the scan list's row: cardName, cardNumber, setName (typed by the person), scanClues, scanText
 *   fetchCards  ({ names, species, setCodes }) => Promise<{ rows, facts }>
 *   mapCard     turns a catalog row into the app's card
 * Returns { card, others, byClues, choices, more }. card is set only for a sure pick; an unsure
 * one is the single entry of choices.
 *
 * Two ways in: the name read from the card with the names found in its text, and (Nov 26
 * 2026, dark foil cards) the species from the Pokédex line when the name read is just that
 * species or missing. A card whose number was read and whose name was not is pickCardByNumber's.
 */
export async function matchScanRowByClues(row = {}, { fetchCards, mapCard = (card) => card } = {}) {
  const none = { card: null, others: 0, byClues: false, choices: [], more: [] };
  const clues = row?.scanClues;
  if (!clues || typeof clues !== "object" || typeof fetchCards !== "function") return none;
  // Dec 12 2026: the reader can return a curly apostrophe ("Professor’s Research"); the catalog's is straight.
  const straight = (value = "") => String(value || "").replace(/[’‘`´]/g, "'").trim();
  const name = straight(row.cardName);
  const number = String(row.cardNumber || "").trim();
  const species = String(clues.species || "").trim();
  const bySpecies = Boolean(species) && (!name || name.toLowerCase() === species.toLowerCase());
  const otherNames = (Array.isArray(clues.namesInText) ? clues.namesInText : []).map(straight).filter(Boolean);
  // The ex card of a Pokémon name read without a suffix is fetched last (see pickCardByClues).
  const plainName = name && !/\b(?:ex|gx|v|vmax|vstar|v-union|break|prime|lv\.?\s?x)$/i.test(name) && !name.includes("'") && name.split(/\s+/).length <= 2;
  const names = [name, ...otherNames, ...(plainName ? [`${name} ex`] : [])].filter(Boolean);
  if (!names.length && !bySpecies) return none;
  const typedSet = String(row.setName || "").trim().toLowerCase();
  const { rows, facts } = await fetchCards({ names, species: bySpecies ? species : "", setCodes: clues.setCodes || [] });
  const factsById = new Map((facts || []).map((detail) => [String(detail.catalog_product_id), cardFactsFromDetails(detail)]));
  const cards = (rows || []).map(mapCard).filter((card) => !typedSet || String(card.setName || card.set_name || card.expansion || "").toLowerCase().includes(typedSet));
  const picked = pickCardByClues({ name, otherNames, number, clues, text: row.scanText, species: bySpecies ? species : "" }, cards, factsById);
  // A pick resting on one kind of clue alone is offered as a choice, not filed.
  if (picked.card && !picked.sure) return { ...none, choices: [picked.card] };
  return { card: picked.card, others: picked.others, byClues: Boolean(picked.card), choices: picked.choices || [], more: picked.more || [] };
}
