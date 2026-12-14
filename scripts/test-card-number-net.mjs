// The card-number reader (Dec 13 2026): src/utils/cardNumberNet.mjs and its packed weights.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { CARD_NUMBER_NET, createNumberReader, localContrast, numbersInPixels, numbersInRow, printedNumberPrior, settleNumbers, unpackNumberNet } from "../src/utils/cardNumberNet.mjs";

const file = new URL("../src/data/generated/cardNumberNet.json", import.meta.url);
const packed = JSON.parse(readFileSync(file, "utf8"));
const CHARACTERS = " 0123456789/";

// The log chances of a row in which each character of text is seen for two columns.
function rowSaying(text, sure = 0.98) {
  const columns = [];
  for (const ch of ` ${[...text].join(" ")} `) for (let i = 0; i < (ch === " " ? 1 : 2); i += 1) columns.push(CHARACTERS.indexOf(ch));
  const chances = new Float64Array(columns.length * 12).fill(Math.log((1 - sure) / 11));
  columns.forEach((c, t) => { chances[t * 12 + c] = Math.log(sure); });
  return [chances, columns.length];
}

test("the packed network is small, whole and holds no pictures", () => {
  assert.ok(statSync(file).size < 80_000, "a phone loads it in one go");
  assert.deepEqual(Object.keys(packed).sort(), ["biases", "layers", "made", "note", "scales", "totals", "weights"]);
  const { layers } = unpackNumberNet(packed);
  const weighted = layers.filter((layer) => layer.weights);
  assert.ok(weighted.length >= 6);
  for (const layer of weighted) {
    assert.equal(layer.weights.length, layer.o * (layer.t === "conv" ? layer.i : 1) * layer.kh * layer.kw);
    assert.equal(layer.bias.length, layer.o);
    assert.ok(layer.weights.every(Number.isFinite) && layer.bias.every(Number.isFinite));
  }
  const whole = weighted.reduce((sum, layer) => sum + layer.weights.length, 0);
  assert.equal(Buffer.from(packed.weights, "base64").length, whole, "no weight is left over or missing");
  assert.equal(weighted.at(-1).o, 12, "nothing, ten digits and the stroke");
});

test("a row is spelled out as a card number and nothing else", () => {
  for (const number of ["158/185", "022/202", "7/102", "111/111"]) assert.equal(numbersInRow(...rowSaying(number))[0].number, number);
  assert.ok(!numbersInRow(...rowSaying("2017")).some((hit) => hit.score > Math.log(0.02)), "a year has no stroke: next to no chance of being a number");
  assert.ok(numbersInRow(...rowSaying("158/185"))[0].score > Math.log(0.5));
});

test("what real sets print settles near misses", () => {
  const totals = { english: new Map([["088", 124], ["108", 113], ["102", 102]]), japanese: new Map([["080", 117]]) };
  assert.equal(printedNumberPrior("061/088", totals), 0);
  assert.ok(printedNumberPrior("61/088", totals) < -2, "zeros in front go with a total as long as the number");
  assert.ok(printedNumberPrior("200/088", totals) < -3, "no set of 88 goes that high");
  assert.ok(printedNumberPrior("061/080", totals) < -2, "a size only Japanese sets have");
  assert.ok(printedNumberPrior("000/088", totals) < -7, "no card is number 0");
  const settled = settleNumbers([{ number: "061/080", score: Math.log(0.4) }, { number: "061/088", score: Math.log(0.25) }], totals);
  assert.equal(settled[0].number, "061/088");
  assert.ok(settled[0].sure > 0.7 && Math.abs(settled[0].seen - 0.25) < 1e-9, "sure after weighing, seen before it");
  assert.deepEqual(settleNumbers([], totals), []);
});

test("an empty or featureless corner gives no number", () => {
  const read = createNumberReader(packed);
  const { corners, rows, cardHeight } = CARD_NUMBER_NET;
  const width = Math.round((corners[0][1] - corners[0][0]) * 800), height = Math.round((rows[1] - rows[0]) * cardHeight);
  const picture = (paint) => { const data = new Uint8ClampedArray(width * height * 4); for (let i = 0; i < width * height; i += 1) { const value = paint(i % width, Math.floor(i / width)); data.set([value, value, value, 255], i * 4); } return { data, width, height }; };
  assert.deepEqual(read([picture(() => 200)]), []);
  const shaded = read([picture((x, y) => 120 + (x + y) / 6)]);
  assert.ok(!shaded.length || shaded[0].seen < 0.25, "a shaded corner holds no plain number");
  assert.deepEqual(read([]), []);
  assert.deepEqual(numbersInPixels(unpackNumberNet(packed), { data: new Uint8ClampedArray(16), width: 2, height: 2 }), [], "too small to hold a number");
});

test("contrast is measured against the surroundings, not the whole picture", () => {
  const height = 40, width = 120, planes = new Float32Array(3 * height * width);
  for (let c = 0; c < 3; c += 1) for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) planes[(c * height + y) * width + x] = (x < 60 ? 40 : 200) + (x % 10 === 5 ? -25 : 0);
  const out = localContrast(planes, height, width);
  const dark = out[20 * width + 15], light = out[20 * width + 105];
  assert.ok(dark < -1 && light < -1 && Math.abs(dark - light) < 0.5, "the same stroke on a dark and a light half looks alike");
});
