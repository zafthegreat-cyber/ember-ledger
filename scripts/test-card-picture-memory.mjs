import assert from "node:assert/strict";
import { test } from "node:test";
import { CARD_PICTURES_KEY, fingerprintCardGray, matchCardPicture, readCardPictures, rememberCardPicture, writeCardPictures } from "../src/utils/cardPictureMemory.mjs";
import { PICTURE_PRINT, cardPicturePrint, isPicturePrint, picturePrintDistance, scanPrintDistance, scanPrintParts } from "../src/utils/cardPicturePrint.mjs";

// Synthetic colour photo: dark table, light card border, and "artwork" made of a seeded
// pattern of coloured blocks. Nov 29 2026: the memory now uses the version 2 print.
function cardPhoto(seed, { brightness = 0, offsetX = 0, turned = false } = {}) {
  const width = 240, height = 336;
  const rgba = new Uint8ClampedArray(width * height * 4);
  let state = seed;
  const next = () => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * 1000000); };
  const art = Array.from({ length: 6 }, () => [20 + (next() % 220), 20 + (next() % 220), 20 + (next() % 220)]);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const cx = x - offsetX;
      const onCard = cx >= 12 && cx < 228 && y >= 16 && y < 320;
      const inArt = cx >= 30 && cx < 210 && y >= 50 && y < 190;
      const cell = inArt ? art[Math.floor(((y - 50) / 140) * 2) * 3 + Math.floor(((cx - 30) / 180) * 3)] : null;
      const colour = !onCard ? [18, 16, 20] : inArt ? cell : [225, 214, 160];
      const at = (turned ? (height - 1 - y) * width + (width - 1 - x) : y * width + x) * 4;
      rgba[at] = colour[0] + brightness; rgba[at + 1] = colour[1] + brightness; rgba[at + 2] = colour[2] + brightness; rgba[at + 3] = 255;
    }
  }
  return { rgba, width, height };
}
const printOf = (photo, options) => cardPicturePrint(photo.rgba, photo.width, photo.height, options);
// What the scanner hands over: the print as taken and turned upside down.
const scanOf = (photo) => `${printOf(photo)}|${printOf(photo, { turned: true })}`;

test("the print: same card across light and a small shift, different card far away, upside down still matches", () => {
  const charizard = printOf(cardPhoto(7));
  assert.ok(isPicturePrint(charizard), charizard);
  assert.ok(picturePrintDistance(charizard, printOf(cardPhoto(7, { brightness: 20, offsetX: 3 }))) <= PICTURE_PRINT.strong);
  assert.ok(picturePrintDistance(charizard, printOf(cardPhoto(99))) > PICTURE_PRINT.near);
  const upsideDown = scanOf(cardPhoto(7, { turned: true }));
  assert.ok(scanPrintDistance(upsideDown, charizard) <= PICTURE_PRINT.strong, "a card shown upside down matches through its turned print");
  assert.equal(scanPrintParts(upsideDown).length, 2);
  assert.equal(picturePrintDistance("nope", charizard), 9);
  assert.equal(cardPicturePrint(new Uint8ClampedArray(8), 2, 1), "");
});

test("the same card matches from memory; a different card does not", () => {
  const charizard = scanOf(cardPhoto(7));
  const pikachu = scanOf(cardPhoto(99));
  const memory = rememberCardPicture(rememberCardPicture([], { hash: charizard, catalogItemId: "c1", name: "Charizard ex", cardNumber: "199/165" }), { hash: pikachu, catalogItemId: "p1", name: "Pikachu" });
  assert.ok(memory.every((row) => !row.hash.includes("|")), "only the print as taken is remembered");
  const again = matchCardPicture(scanOf(cardPhoto(7, { brightness: 20, offsetX: 3 })), memory);
  assert.equal(again[0]?.catalogItemId, "c1");
  assert.equal(again[0].strong, true);
  assert.equal(again.some((row) => row.catalogItemId === "p1"), false);
  assert.deepEqual(matchCardPicture(scanOf(cardPhoto(4242)), memory).filter((row) => row.strong).map((row) => row.catalogItemId), []);
});

test("memory keeps up to three photos per card, skips near-duplicates and ignores bad entries", () => {
  let memory = [];
  memory = rememberCardPicture(memory, { hash: scanOf(cardPhoto(5)), catalogItemId: "a" });
  memory = rememberCardPicture(memory, { hash: scanOf(cardPhoto(5, { brightness: 2 })), catalogItemId: "a" }); // the same photo again: replaces
  assert.equal(memory.length, 1);
  for (const seed of [11, 12, 13]) memory = rememberCardPicture(memory, { hash: scanOf(cardPhoto(seed)), catalogItemId: "a" });
  assert.equal(memory.filter((row) => row.catalogItemId === "a").length, 3);
  assert.equal(rememberCardPicture(memory, { hash: "nothex", catalogItemId: "b" }).length, 3);
  assert.equal(rememberCardPicture(memory, { hash: "0123456789abcdef", catalogItemId: "b" }).length, 3, "old 64-bit fingerprints are not taken");
  assert.equal(rememberCardPicture(memory, { hash: scanOf(cardPhoto(20)) }).length, 3, "no card, nothing remembered");
  assert.deepEqual(matchCardPicture("", memory), []);
});

test("matches list each card once, closest first", () => {
  const photo = cardPhoto(31);
  const memory = [
    { hash: printOf(cardPhoto(31, { offsetX: 4 })), catalogItemId: "a", name: "A" },
    { hash: printOf(photo), catalogItemId: "a", name: "A" },
    { hash: printOf(cardPhoto(31, { brightness: 30, offsetX: 6 })), catalogItemId: "b", name: "B" },
  ];
  const found = matchCardPicture(scanOf(photo), memory);
  assert.deepEqual(found.map((row) => row.catalogItemId), ["a", "b"]);
  assert.equal(found[0].distance, 0);
});

test("storage round-trip drops broken rows and old fingerprints", () => {
  assert.equal(CARD_PICTURES_KEY, "code3.scanner.pictures.v2");
  const good = printOf(cardPhoto(3));
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  writeCardPictures([{ hash: good, catalogItemId: "x" }], storage);
  assert.equal(readCardPictures(storage).length, 1);
  store.set(CARD_PICTURES_KEY, JSON.stringify([{ hash: "zz", catalogItemId: "y" }, null, { hash: "0123456789abcdef", catalogItemId: "old" }, { hash: good, catalogItemId: "z" }]));
  assert.deepEqual(readCardPictures(storage).map((row) => row.catalogItemId), ["z"]);
  store.set(CARD_PICTURES_KEY, "{broken");
  assert.deepEqual(readCardPictures(storage), []);
});

test("the legacy 64-bit fingerprint still works for anything that imports it", () => {
  const { rgba, width, height } = cardPhoto(7);
  const gray = new Uint8Array(width * height);
  for (let index = 0; index < gray.length; index += 1) gray[index] = rgba[index * 4];
  assert.match(fingerprintCardGray(gray, width, height), /^[0-9a-f]{16}$/);
});
