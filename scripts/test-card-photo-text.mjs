// Card reader text rules: src/utils/cardPhotoText.mjs and the pure parts of
// src/utils/cardPhotoReader.mjs. The OCR text here is the kind of text the
// local reader returns for real cards, including common misreads.
import assert from "node:assert/strict";
import { test } from "node:test";
import { findCardNumbers, findCardName, parseCardPhotoText, voteCardNumbers } from "../src/utils/cardPhotoText.mjs";
import { enhanceForText, findCardBounds, stageOneIsEnough } from "../src/utils/cardPhotoReader.mjs";

const numbers = (text) => findCardNumbers(text).map((n) => n.value);

test("collector numbers across games, with OCR lookalikes repaired only inside the number", () => {
  assert.deepEqual(numbers("Illus. 5ban Graphics  125/197  ★"), ["125/197"]);
  assert.deepEqual(numbers("O58/1O2"), ["058/102"], "O read for 0");
  assert.deepEqual(numbers("l25 / l97"), ["125/197"], "l read for 1");
  assert.deepEqual(numbers("TG04/TG30"), ["TG04/TG30"]);
  assert.deepEqual(numbers("GG35/GG70 · SV049/SV122"), ["GG35/GG70", "SV049/SV122"]);
  assert.deepEqual(numbers("OP01-024  L"), ["OP01-024"], "One Piece code");
  assert.deepEqual(numbers("ST1O-OO1"), ["ST10-001"]);
  assert.deepEqual(numbers("P-041"), ["P-041"]);
  assert.deepEqual(numbers("SWSH123 promo"), ["SWSH123"]);
  assert.deepEqual(numbers("12/204 · EN · 1"), ["12/204"], "Lorcana");
  assert.deepEqual(numbers("HP 120  Weakness x2  Retreat"), [], "no number in plain text");
  assert.deepEqual(numbers("2023 Pokemon / Nintendo"), [], "years and words are not card numbers");
});

test("card name from the name strip skips stage labels and HP", () => {
  assert.equal(findCardName("BASIC\nPikachu HP 60\n")[0], "Pikachu");
  assert.equal(findCardName("STAGE 2  Evolves from Charmeleon\nCharizard ex HP330")[0], "Charizard ex");
  assert.equal(findCardName("Mewtwo VSTAR 280 HP")[0], "Mewtwo VSTAR");
  assert.equal(findCardName("Trainer\nItem\nRare Candy")[0], "Rare Candy");
  assert.equal(findCardName("|| ~ 5 }\nMonkey.D.Luffy")[0], "Monkey.D.Luffy");
  assert.deepEqual(findCardName("12 / 34\n@#$%"), [], "symbols and numbers are not names");
});

test("the search combines the name and number, and says what it found", () => {
  const full = parseCardPhotoText({ nameText: "BASIC\nPikachu HP 60", numberText: "Illus. Mitsuhiro Arita 58/102" });
  assert.equal(full.query, "Pikachu 58/102");
  assert.equal(full.certainty, "name-and-number");
  assert.ok(full.suggestions.some((s) => s.value === "58/102"));
  const numberOnly = parseCardPhotoText({ nameText: "~~", numberText: "125/197" });
  assert.equal(numberOnly.query, "125/197");
  assert.equal(numberOnly.certainty, "number-only");
  const fallback = parseCardPhotoText({ nameText: "", numberText: "", fullText: "Charizard ex\nTera\n125/197\nBurning Darkness 180" });
  assert.equal(fallback.query, "Charizard ex 125/197", "falls back to the whole-card read");
  const nothing = parseCardPhotoText({});
  assert.equal(nothing.certainty, "none");
  assert.equal(nothing.query, "");
});

test("untrusted text stays bounded and plain", () => {
  const value = parseCardPhotoText({ fullText: "\u0000<script>x</script>\n" + "a".repeat(30000) });
  assert.ok(value.text.length <= 20000);
  assert.equal(value.text.includes("\u0000"), false);
  assert.ok(value.query.length <= 180);
});

test("contrast stretch and card finder", () => {
  const pixels = new Uint8ClampedArray([100, 100, 100, 255, 150, 150, 150, 255, 120, 120, 120, 255, 140, 140, 140, 255]);
  enhanceForText(pixels);
  assert.equal(pixels[0], 0);
  assert.equal(pixels[4], 255);
  // A light card on a dark table, 100 x 140 thumbnail, card 60 x 84 (trading-card shape).
  const width = 100, height = 140, grey = new Uint8Array(width * height).fill(30);
  for (let y = 28; y < 112; y += 1) for (let x = 20; x < 80; x += 1) grey[y * width + x] = 220;
  const box = findCardBounds(grey, width, height);
  assert.ok(box, "finds the card");
  assert.ok(Math.abs(box.x - 0.2) < 0.03 && Math.abs(box.w - 0.6) < 0.04);
  assert.equal(findCardBounds(new Uint8Array(width * height).fill(128), width, height), null, "no border: use the whole photo");
});

test("names from real photos: junk tokens dropped, agreeing reads win", async () => {
  const { rankCardNames } = await import("../src/utils/cardPhotoText.mjs");
  assert.equal(findCardName("BAS Lickitung 100")[0], "Lickitung");
  assert.equal(findCardName("Bulbasaur +60")[0], "Bulbasaur");
  assert.equal(findCardName("Tangela HE.@")[0], "Tangela");
  assert.equal(rankCardNames([["mes", "Mareep"], ["Mareep"], ["Mareep"]])[0], "Mareep", "agreement beats first line");
  assert.equal(parseCardPhotoText({ nameText: "{ [sree 5010 5 |\nmes\nMareep\n50 HP", extraNameTexts: ["'Mareep\n50HP"], numberText: "67/109" }).query, "Mareep 67/109");
});

test("camera frame maps to the right part of the video (object-fit: cover)", async () => {
  const { frameToVideoRect, CARD_ASPECT } = await import("../src/utils/cardCameraFrame.mjs");
  assert.ok(Math.abs(CARD_ASPECT - 0.716) < 0.001);
  // 1920x1080 video shown in a 300x400 box: scaled to height (400/1080), sides cropped.
  const area = frameToVideoRect({ boxWidth: 300, boxHeight: 400, videoWidth: 1920, videoHeight: 1080, frame: { x: 50, y: 28, width: 200, height: 344 } });
  const scale = 400 / 1080, offsetX = (300 - 1920 * scale) / 2;
  assert.ok(Math.abs(area.x - (50 - offsetX) / scale) < 0.01);
  assert.ok(Math.abs(area.y - 28 / scale) < 0.01);
  assert.ok(Math.abs(area.width - 200 / scale) < 0.01 && Math.abs(area.height - 344 / scale) < 0.01);
  const edge = frameToVideoRect({ boxWidth: 300, boxHeight: 400, videoWidth: 1920, videoHeight: 1080, frame: { x: -500, y: -10, width: 5000, height: 500 } });
  assert.ok(edge.x >= 0 && edge.y >= 0 && edge.x + edge.width <= 1920 && edge.y + edge.height <= 1080, "never outside the video");
});

test("the reader stops after the name strip and corners only when they give a real name and a number", () => {
  const stage1 = (nameText, numberText) => parseCardPhotoText({ nameText, numberText });
  assert.equal(stageOneIsEnough(stage1("Charizard ex 330 HP", "SV3 EN 125/197")), true);
  assert.equal(stageOneIsEnough(stage1("Pikachu", "O58/1O2")), true);
  assert.equal(stageOneIsEnough(stage1("Charizard ex", "")), false, "no number: read more");
  assert.equal(stageOneIsEnough(stage1("", "125/197")), false, "no name: read more");
  assert.equal(stageOneIsEnough(stage1("EEVA", "125/197")), false, "all-caps fragment: read more");
  assert.equal(stageOneIsEnough(stage1("mew", "151/165")), false, "short or lower-case name: read more");
  assert.equal(stageOneIsEnough(null), false);
});

test("promo numbers printed with a language code, and attack damage is not a card number (Nov 24 2026)", async () => {
  const { findCardNumbers: numbers } = await import("../src/utils/cardPhotoText.mjs");
  assert.deepEqual(numbers("SVP EN 085").map((entry) => entry.value), ["SVP085"]);
  assert.deepEqual(numbers("SWSH050").map((entry) => entry.value), ["SWSH050"]);
  assert.deepEqual(numbers("Fire Blast 1207 60"), [], "damage next to a cost is not 120/60");
  assert.deepEqual(numbers("250 / 30"), [], "a number far above the set total is not a collector number");
  assert.deepEqual(numbers("230/193").map((entry) => entry.value), ["230/193"], "secret rares above the total still count");
  assert.deepEqual(numbers("0587102").map((entry) => entry.value), ["058/102"], "a slash read as 7 still works for real numbers");
});


test("a number found only elsewhere on the card is a guess, not a certain read (Nov 24 2026)", () => {
  const guess = parseCardPhotoText({ nameText: "Charizard ex", numberText: "Illus. 5ban Graphics", fullText: "Charizard ex\nBurning Darkness 180/230" });
  assert.notEqual(guess.certainty, "name-and-number", "damage text on the card does not count as the collector number");
  const read = parseCardPhotoText({ nameText: "Charizard ex", numberText: "125/197" });
  assert.equal(read.certainty, "name-and-number");
});

test("a chosen photo whose card the straight-on finder misses is looked at with the camera's finder (Nov 28 2026)", async () => {
  const { readFileSync } = await import("node:fs");
  const { CARD_PHOTO_READER } = await import("../src/utils/cardPhotoReader.mjs");
  const reader = readFileSync(new URL("../src/utils/cardPhotoReader.mjs", import.meta.url), "utf8").replace(/\s+/g, " ");
  const has = (piece, why) => assert.ok(reader.includes(piece), `${why}: missing "${piece}"`);
  // Owner's photos of one card lying on a mat, turned 2 to 21 degrees, often sideways.
  assert.equal(CARD_PHOTO_READER.photoMaxTilt, 20);
  has("const lying = framed || jam || found ? null : findLyingCard(grey, thumbWidth, thumbHeight);", "only when the straight-on finder found nothing");
  has("const cut = captureRect({ padded: whole, frame: whole, card: view });", "cut with the camera's own margin and slant");
  has("const sideways = Boolean(found?.sideways || lying?.sideways);", "a card found lying sideways is read both ways up");
  has("const upright = uprightCard(source, card, turn, S.uprightMaxSide);", "the strips are cut from the straightened card");
});

test("the bottom of the card is read three ways and the reads vote on the number (Dec 6 2026)", async () => {
  // Real reads of the owner's scans drawn as phone photos: the corners as scattered words, the
  // strip as a block of lines, the strip as scattered words (C-0206, Greedent 132/159).
  const corners = "-\n\nWJ\n\nT\n\n0/160 152/89 J\n\n-\n\nP";
  const block = "TP\nSJ                                                 S\n0/160 132/159                   IS";
  const strip = "This Pokémon makes off with heaps of fallen\n\nWus. Jerky\n\nberries by wrapping them in its tail, which\n\nOf 160} 132/159";
  assert.equal(voteCardNumbers([corners, block, strip])[0].value, "132/159", "two reads agree on 132/159");
  assert.deepEqual(numbers("0/160 132/159"), ["132/159"], "no card is number 0");
  assert.deepEqual(numbers("0/088"), [], "a stray 0 beside the total is not a number");
  // W-0012 (Rowlet 010/088): only the block read the whole number.
  assert.equal(voteCardNumbers(["ED\n\n0/088\n\n3", "MA - OW\n010/088         SRGOF", ""])[0].value, "010/088");
  // K-0248 (Koffing 091/159): the block's own misread loses to the corners.
  assert.equal(voteCardNumbers(["MR\n\nTOX 8\n\n0 091/159\n\nA", "EEA\nHR    T-\n0768991/150", ""])[0].value, "091/159");
  // A tie goes to the read listed first; one read counts a number once.
  assert.equal(voteCardNumbers(["125/197", "126/197"])[0].value, "125/197");
  assert.equal(voteCardNumbers(["120/198 120/198", "128/198", "128/198"])[0].value, "128/198");
  assert.deepEqual(voteCardNumbers(["", "  "]), []);
  // parseCardPhotoText takes the reads as a list.
  const parsed = parseCardPhotoText({ nameText: "STAGE 1\nGreedent 120 HP", numberReads: [corners, block, strip] });
  assert.equal(parsed.number, "132/159");
  assert.equal(parsed.certainty, "name-and-number");
  assert.equal(parseCardPhotoText({ nameText: "Greedent", numberReads: ["Illus. Jerky", "weakness"] }).certainty, "name-only", "reads with no number leave the number empty");
  // The reader asks for the three reads in its first look.
  const { readFileSync } = await import("node:fs");
  const reader = readFileSync(new URL("../src/utils/cardPhotoReader.mjs", import.meta.url), "utf8").replace(/\s+/g, " ");
  const has = (piece, why) => assert.ok(reader.includes(piece), `${why}: missing "${piece}"`);
  has('{ key: "numberLeft0", psm: "11", whitelist: NUMBER_CHARACTERS, stage: 1,', "a corner is read as scattered words, not one line");
  has('{ key: "numberRight0", psm: "11", whitelist: NUMBER_CHARACTERS, stage: 1,', "both corners");
  has('{ key: "numberBlock0", psm: "6", whitelist: NUMBER_CHARACTERS, stage: 1,', "the strip as a block of lines, in the first look");
  has('psm: "11", stage: index === 0 ? 1 : later,', "the strip as words, in the first look");
  has("const firstNumberReads = () => [corners(), byKey.numberBlock0, byKey.number0, byKey.number1];", "the reads vote in this order");
  has("numberReads: firstNumberReads()", "the first look votes");
  has("numberReads: everyNumber", "the last look votes too");
});

test("capital letters stuck to the front of a number are dropped, and a clean read still wins (Dec 12 2026)", () => {
  // Real reads of the owner's scans drawn as phone photos.
  assert.deepEqual(numbers("Y MTB U A106/131 SS AF"), ["106/131"], "Q-0318 Eneporter: a stray A");
  assert.deepEqual(numbers("LV23WI4 CGAMEREACDINWE33/102"), ["33/102"], "D-0086 Kakuna: the copyright line runs into the number");
  assert.deepEqual(numbers("WTN E V/EEX020/088"), ["020/088"], "W-0008 Staryu, read upside down");
  assert.deepEqual(numbers("BY0 E26/198"), ["26/198"], "G-0792 Scorbunny, read upside down");
  // A letter that looks like a digit may be part of the number, so the read is not trusted.
  assert.deepEqual(numbers("MD150/189"), [], "D is often a 0 (K-0566 is 159/189)");
  assert.deepEqual(numbers("T68/189"), [], "T is often a 7 or a 1 (K-1062 is 168/189)");
  assert.deepEqual(numbers("KS49/236"), [], "S is often a 5");
  assert.deepEqual(numbers("pa3/189"), [], "lower-case smudges are not trusted (M-0226 is 043/189)");
  assert.deepEqual(numbers("ED122/1510"), [], "the total must end the word");
  assert.deepEqual(numbers("TG04/TG30 GG35/GG70"), ["TG04/TG30", "GG35/GG70"], "known prefixes read as before");
  // Clean reads come first and win the vote, even with fewer votes (J-0884 is 151/159).
  assert.deepEqual(numbers("ITY157/150 151/159"), ["151/159", "157/150"]);
  assert.equal(voteCardNumbers(["ITY157/150", "ITY157/150", "151/159"])[0].value, "151/159");
  assert.equal(voteCardNumbers(["A106/131", "", "Illus. Toyste Beach"])[0].value, "106/131", "with no clean read, the stuck one is used");
  assert.equal(voteCardNumbers(["A106/131", "106/131", "107/131", "107/131"])[0].value, "106/131", "read cleanly once, it counts as clean");
  assert.equal(parseCardPhotoText({ nameText: "Staryu", numberText: "WTN E V/EEX020/088" }).number, "020/088", "the upside-down corners give the number");
});

test("a card held upside down is noticed after the first look and read the right way up (Dec 13 2026)", async () => {
  const { readFileSync } = await import("node:fs");
  const reader = readFileSync(new URL("../src/utils/cardPhotoReader.mjs", import.meta.url), "utf8").replace(/\s+/g, " ");
  const has = (piece, why) => assert.ok(reader.includes(piece), `${why}: missing "${piece}"`);
  has("const readsLikeACard = (found) => Boolean(found.number) || (trusted(found.name) && !isGenericCardWord(found.name));", "a name or a number says the card is the right way up");
  has("if (nameIndex && prepared.turnOver && (turnedIsPlain() || !readsLikeACard(parsed))) {", "a first look that read neither, or a number seen plainly on the other end, turns the card around");
  has("const turnedIsPlain = () => numberIsPlain(look.turned[0]) && !numberIsPlain(look.up[0]);", "a number seen plainly the way the card was found keeps it that way up");
  has('const twoReads = (key) => key === "name0" || key === "number0";', "two reads are enough to tell");
  has("if (surelyACard(parse())) { await read(", "a short name corrected from noise does not turn the card");
  has("} else { prepared.turnOver(); heldUpsideDown = false; byKey = firstWay; }", "a card that reads no better turned around is put back as it was");
  has("if (trusted(together.name) && !otherWayUp) parsed = together;", "a name one read gave loses to one read letter for letter the other way up");
  has("upsideDown: upsideDown !== heldUpsideDown,", "the result says how the card was held");
  has("const turnOver = jam || sideways ? null : () => { turnedOver = !turnedOver; };", "a jammed or sideways card is already read both ways");
  // Every strip is cut from the way the card faces now; only the turned-around reads use the other.
  const cuts = reader.slice(reader.indexOf("const otherWay = ()"), reader.indexOf("canvases.push(upright); }"));
  assert.ok(cuts.includes("crop(face(),") && !cuts.includes("crop(upright,"), "no strip is cut from the card as it was first seen");
});

test("the number reader is a second vote beside the text reads (Dec 13 2026)", () => {
  const plain = (number, sure = 0.9, seen = 0.9) => ({ number, sure, seen });
  const first = (reads, seen) => voteCardNumbers(reads, seen)[0]?.value || "";
  assert.equal(first([], [plain("36/149")]), "36/149", "seen plainly where the text reader saw nothing");
  assert.equal(first([], [plain("2/264", 0.83, 0.18)]), "", "a dim look is not a number by itself");
  assert.equal(first(["02/145"], [plain("67/145")]), "67/145", "a plain look beats one stray read");
  assert.equal(first(["152/182", "152/182", "152/182"], [plain("152/162", 0.61, 0.41), { number: "152/182", sure: 0.23, seen: 0.2 }]), "152/182", "and loses to reads that agree, when it thought that number possible too");
  assert.equal(first(["068/185"], [plain("68/185", 0.85, 0.68)]), "068/185", "the same number, however many zeros in front");
  assert.equal(first(["TG06/TG30"], [plain("06/30")]), "TG06/TG30", "it knows digits only: the letters that were read stay");
  assert.equal(first(["92a/108"], [plain("92/108")]), "92a/108", "a letter after the number stays too");
  assert.equal(first(["BW11"], [plain("8/11")]), "BW11", "and a promo's letters are not its business");
  assert.deepEqual(voteCardNumbers(["070/088", "070/088", "1/40"]), voteCardNumbers(["070/088", "070/088", "1/40"], []), "without it, the vote is as it was");
  const parsed = parseCardPhotoText({ nameText: "Marill", numberReads: ["|| 5 smudge"], seenNumbers: [plain("36/149")] });
  assert.equal(parsed.number, "36/149");
  assert.equal(parsed.certainty, "name-and-number", "a number seen plainly is read, not guessed");
});

test("a card that runs out of time keeps the name and number already read (Dec 13 2026)", async () => {
  const { readFileSync } = await import("node:fs");
  const reader = readFileSync(new URL("../src/utils/cardPhotoReader.mjs", import.meta.url), "utf8").replace(/\s+/g, " ");
  const has = (piece, why) => assert.ok(reader.includes(piece), `${why}: missing "${piece}"`);
  has("outOfTime = true; timer = setTimeout(() => stop(\"timeout\"), CARD_PHOTO_READER.wrapUpMs); job?.cancel(\"timeout\");", "the limit ends the reading, and a stuck card still ends a little later");
  has("if (outOfTime) return; let readsDone = 0;", "no new read starts after the limit");
  has("catch (error) { if (outOfTime && !stopped) return; throw error; }", "the read that was cut short does not throw the card away");
  has("if (outOfTime && !readsLikeACard(parsed)) throw fail(\"timeout\");", "a stray word is not kept: the scanner tries that card again");
});
