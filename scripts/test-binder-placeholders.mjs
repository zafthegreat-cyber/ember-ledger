import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { defaultPlaceholderPaper, formatPageList, hasSeveralPrintings, layoutPlaceholderSheets, PLACEHOLDER_SLIP, placeholderFilename, placeholderSheetGeometry, placeholderSlots } from "../src/utils/binderPlaceholders.mjs";
import { buildPlaceholderPdf, canUseStandardFont, standardTextWidth, toStandardFontText } from "../src/utils/binderPlaceholderPdf.mjs";
import { safeExportFilename } from "../src/native/nativeFiles.js";

const require = createRequire(import.meta.url);
const MM = 72 / 25.4;
const close = (actual, expected, message, tolerance = 0.01) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`);
const card = (number, name, { product, ...patch } = {}) => ({ key: `pokemon:tcgplayer:${number}`, kind: "card", owned: false, records: [], savedOnly: false, ...patch, product: { name, cardNumber: number, rarity: "Common", ...product } });
const owned = (number, name, patch = {}) => card(number, name, { owned: true, records: [{ quantity: 1 }], ...patch });

test("a slip is exactly a real card, 63 x 88 mm, and nine fit centered on Letter and A4", () => {
  close(PLACEHOLDER_SLIP.width, 63 * MM, "slip width in points");
  close(PLACEHOLDER_SLIP.height, 88 * MM, "slip height in points");
  close(PLACEHOLDER_SLIP.width / 72, 2.48, "slip width in inches", 0.005);
  for (const [paper, width, height] of [["letter", 612, 792], ["a4", 210 * MM, 297 * MM]]) {
    const geometry = placeholderSheetGeometry(paper);
    close(geometry.width, width, `${paper} width`); close(geometry.height, height, `${paper} height`);
    assert.equal(geometry.cells.length, 9);
    close(geometry.left, geometry.width - geometry.right, `${paper} side margins match`);
    close(geometry.bottom, geometry.height - geometry.top, `${paper} top and bottom margins match`);
    assert.ok(geometry.bottom > 18 && geometry.left > 18, `${paper} keeps a quarter inch of margin for printers`);
    for (const cell of geometry.cells) { close(cell.width, 63 * MM, "cell width"); close(cell.height, 88 * MM, "cell height"); }
    // Pocket 1 is top left, read like a binder page: left to right, then down.
    assert.deepEqual(geometry.cells.map(cell => [cell.row, cell.column]), [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]]);
    assert.ok(geometry.cells[0].y > geometry.cells[3].y && geometry.cells[0].x < geometry.cells[1].x);
    close(geometry.cells[1].x, geometry.cells[0].x + geometry.slipWidth, "neighbours share a cut line");
  }
  assert.equal(placeholderSheetGeometry("tabloid").paper, "letter", "an unknown paper falls back to Letter");
});

test("slots follow set-number order and leave out sealed products and unmatched saved items", () => {
  const entries = [card("TG01/TG30", "Trainer gallery"), card("10/165", "Ten"), card("002/165", "Two"), card("100/165", "Hundred"), { key: "sealed", kind: "sealed", product: { name: "Booster Box" } }, { key: "saved:x", kind: "card", savedOnly: true, product: { name: "Unmatched", cardNumber: "5/165" } }, card("166/165", "Secret")];
  const slots = placeholderSlots(entries);
  assert.deepEqual(slots.map(slot => slot.number), ["002/165", "10/165", "100/165", "166/165", "TG01/TG30"]);
  assert.deepEqual(slots.map(slot => [slot.binderPage, slot.pocket]), [[1, 1], [1, 2], [1, 3], [1, 4], [1, 5]]);
  assert.equal(placeholderSlots([]).length, 0);
  // A numberless item (Surging Sparks lists a "Fun Pack" as a card) must not take pocket 1.
  const withNumberless = placeholderSlots([card("", "Surging Sparks Fun Pack"), card("002/191", "Two"), card("001/191", "One")]);
  assert.deepEqual(withNumberless.map(slot => slot.name), ["One", "Two", "Surging Sparks Fun Pack"]);
  assert.deepEqual(withNumberless.map(slot => slot.pocket), [1, 2, 3]);
  const many = placeholderSlots(Array.from({ length: 20 }, (_, index) => card(`${index + 1}/20`, `Card ${index + 1}`)));
  assert.deepEqual([many[8], many[9], many[18]].map(slot => [slot.binderPage, slot.pocket]), [[1, 9], [2, 1], [3, 1]]);
});

test("slips show plain card facts: no 'None' rarity, joined printings, language only when not English", () => {
  const [slot] = placeholderSlots([card("025/165", "Pikachu", { product: { rarity: "None", language: "Japanese", versions: [{ key: "normal", label: "Normal" }, { key: "reverse holo", label: "Reverse Holo" }] } })]);
  assert.equal(slot.rarity, "");
  assert.equal(slot.printing, "Normal / Reverse Holo");
  assert.equal(slot.language, "Japanese");
  assert.equal(placeholderSlots([card("1/2", "A", { product: { language: "en", finish: "Holofoil" } })])[0].language, "");
  assert.equal(placeholderSlots([card("1/2", "A", { product: { finish: "Holofoil" } })])[0].printing, "Holo");
  // A name that repeats the card's own number drops that copy; other numbers stay.
  assert.deepEqual(placeholderSlots([card("024/191", "Larvesta 024 191"), card("020/191", "Castform Sunny Form 020/191"), card("GG05/GG70", "Pikachu GG05 GG70"), card("030/191", "Porygon2 030"), card("100/191", "Mewtwo 101 191")]).map(slot => slot.name), ["Castform Sunny Form", "Larvesta", "Porygon2 030", "Mewtwo 101 191", "Pikachu"]);
});

test("one slip per printing counts each printing as its own pocket and its own owned state", () => {
  const versions = [{ key: "normal", label: "Normal" }, { key: "reverse holo", label: "Reverse Holo" }];
  const entries = [owned("001/3", "Bulbasaur", { records: [{ quantity: 1, variant: "Reverse Holofoil" }], product: { versions } }), card("002/3", "Ivysaur", { product: { versions } }), card("003/3", "Venusaur")];
  assert.equal(hasSeveralPrintings(entries), true);
  assert.equal(hasSeveralPrintings([card("1/1", "One", { product: { versions: [versions[0]] } })]), false);
  const slots = placeholderSlots(entries, { printings: "each" });
  assert.deepEqual(slots.map(slot => `${slot.number} ${slot.printing} ${slot.owned ? "owned" : "missing"}`), ["001/3 Normal missing", "001/3 Reverse Holo owned", "002/3 Normal missing", "002/3 Reverse Holo missing", "003/3  missing"]);
  assert.equal(new Set(slots.map(slot => slot.key)).size, slots.length, "every pocket has its own key");
  assert.equal(placeholderSlots(entries).length, 3, "one per card is the default");
});

test("'Match my binder pages' keeps each slip in its pocket and leaves empty spots for owned cards", () => {
  // 20 cards; every third one owned. Binder page 3 holds cards 19-20.
  const entries = Array.from({ length: 20 }, (_, index) => index % 3 === 0 ? owned(`${index + 1}/20`, `Card ${index + 1}`) : card(`${index + 1}/20`, `Card ${index + 1}`));
  const slots = placeholderSlots(entries);
  const layout = layoutPlaceholderSheets(slots, { cards: "missing", arrangement: "pockets" });
  assert.equal(layout.slipCount, 13);
  assert.equal(layout.sheetCount, 3);
  assert.deepEqual(layout.binderPages, [1, 2, 3]);
  assert.deepEqual(layout.sheets[0].cells.map(cell => cell?.number ?? null), [null, "2/20", "3/20", null, "5/20", "6/20", null, "8/20", "9/20"]);
  assert.deepEqual(layout.sheets[2].cells.map(cell => cell?.number ?? null), [null, "20/20", null, null, null, null, null, null, null]);
  assert.ok(layout.sheets.every(sheet => sheet.cells.length === 9));
  // A binder page with nothing to print is left out, and later sheets keep their real page.
  const picked = layoutPlaceholderSheets(slots, { cards: "picked", picked: [slots[1].key, slots[19].key], arrangement: "pockets" });
  assert.deepEqual(picked.binderPages, [1, 3]);
  assert.deepEqual(picked.sheets.map(sheet => sheet.sheetNumber), [1, 2]);
  assert.equal(picked.sheets[1].cells[1].name, "Card 20");
});

test("'Pack slips tight' fills sheets with no gaps, and 'Whole set' prints every card", () => {
  const entries = Array.from({ length: 20 }, (_, index) => index % 3 === 0 ? owned(`${index + 1}/20`, `Card ${index + 1}`) : card(`${index + 1}/20`, `Card ${index + 1}`));
  const slots = placeholderSlots(entries);
  const packed = layoutPlaceholderSheets(slots, { cards: "missing", arrangement: "packed" });
  assert.equal(packed.sheetCount, 2);
  assert.deepEqual(packed.sheets[0].cells.map(cell => cell.number), ["2/20", "3/20", "5/20", "6/20", "8/20", "9/20", "11/20", "12/20", "14/20"]);
  assert.deepEqual(packed.sheets[1].cells.map(cell => cell?.number ?? null), ["15/20", "17/20", "18/20", "20/20", null, null, null, null, null]);
  assert.deepEqual(packed.binderPages, [], "packed sheets are not binder pages");
  const whole = layoutPlaceholderSheets(slots, { cards: "all", arrangement: "pockets" });
  assert.equal(whole.slipCount, 20); assert.equal(whole.sheetCount, 3);
  assert.ok(whole.sheets[0].cells.every(Boolean));
  assert.equal(layoutPlaceholderSheets(slots, { cards: "picked", picked: [] }).slipCount, 0);
  assert.equal(layoutPlaceholderSheets(placeholderSlots(entries.map(entry => ({ ...entry, owned: true }))), { cards: "missing" }).sheetCount, 0);
});

test("paper defaults by region, page lists read plainly and file names are safe to share", () => {
  assert.equal(defaultPlaceholderPaper("en-US"), "letter");
  assert.equal(defaultPlaceholderPaper("es-MX"), "letter");
  assert.equal(defaultPlaceholderPaper("en"), "letter");
  assert.equal(defaultPlaceholderPaper(""), "letter");
  assert.equal(defaultPlaceholderPaper("en-GB"), "a4");
  assert.equal(defaultPlaceholderPaper("ja-JP"), "a4");
  assert.equal(defaultPlaceholderPaper("zh-Hant-TW"), "a4");
  assert.equal(formatPageList([1, 2, 3, 5, 8, 9]), "1–3, 5, 8, 9");
  assert.equal(formatPageList([4]), "4");
  assert.equal(formatPageList([]), "");
  for (const name of ["SV08: Surging Sparks", "Pokémon 151", "", "★★★"]) assert.equal(safeExportFilename(placeholderFilename(name)), placeholderFilename(name));
  assert.equal(placeholderFilename("SV08: Surging Sparks"), "code3-placeholders-sv08-surging-sparks.pdf");
});

test("text uses the viewer's Helvetica: accents print, other characters fall back", () => {
  assert.equal(canUseStandardFont("Pokémon Center Lady"), true);
  assert.equal(canUseStandardFont("Nidoran♀"), false);
  assert.equal(canUseStandardFont("ピカチュウ"), false);
  assert.equal(toStandardFontText("Nidoran♀"), "Nidoran?");
  close(standardTextWidth("0", { size: 10 }), 5.56, "digit width");
  close(standardTextWidth("Pokémon", { bold: true, size: 10 }), standardTextWidth("Pokemon", { bold: true, size: 10 }), "an accent keeps its letter's width");
});

function pdfText(bytes) { return Buffer.from(bytes).toString("latin1"); }
async function samplePdf(paper = "letter", options = {}) {
  const versions = [{ key: "normal", label: "Normal" }, { key: "reverse holo", label: "Reverse Holo" }];
  const entries = [owned("001/165", "Bulbasaur"), card("002/165", "Pokémon Center Lady (Full Art)", { product: { rarity: "Special Illustration Rare", versions } }), card("003/165", "Nidoran♀"), card("004/165", "A very long card name that has to wrap onto a second line and then some more words")];
  const layout = layoutPlaceholderSheets(placeholderSlots(entries), { cards: "missing", arrangement: "pockets" });
  return { layout, bytes: await buildPlaceholderPdf({ setName: "SV08: Surging Sparks", sheets: layout.sheets, paper, ...options }) };
}

test("the PDF is well formed: header, objects at their xref offsets, stream lengths and no scaling", async () => {
  const { bytes } = await samplePdf();
  const text = pdfText(bytes);
  assert.ok(text.startsWith("%PDF-1.4\n"));
  assert.ok(text.trimEnd().endsWith("%%EOF"));
  const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(text)[1]);
  assert.ok(text.slice(startxref).startsWith("xref\n"));
  const offsets = [...text.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map(match => Number(match[1]));
  offsets.forEach((offset, index) => assert.ok(text.slice(offset).startsWith(`${index + 1} 0 obj\n`), `object ${index + 1} sits at its offset`));
  for (const match of text.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const start = match.index + match[0].length;
    assert.equal(text.slice(start + Number(match[1]), start + Number(match[1]) + 10), "\nendstream", "stream length is exact");
  }
  assert.match(text, /\/ViewerPreferences << \/PrintScaling \/None >>/);
  assert.match(text, /\/BaseFont \/Helvetica \/Encoding \/WinAnsiEncoding/);
  assert.match(text, /\/MediaBox \[0 0 612 792\]/);
  assert.doesNotMatch(text, /\/Subtype \/Image/, "no pictures without a canvas");
  assert.match(text, /\(Pok\\351mon Center Lady \(Full Art\)|Pok\\351mon Center Lady/, "é is written as its WinAnsi byte");
  assert.match(text, /\(Nidoran\?\)/);
  assert.doesNotMatch(text, /Bulbasaur/, "an owned card gets no slip");
  assert.match(text, /\(Binder page 1 \\267 Pocket 2\)/);
  assert.match(text, /Print at 100% \(Actual size\)|Print at 100% \\\(Actual size\\\)/);
  assert.match((await samplePdf("a4")).bytes && pdfText((await samplePdf("a4")).bytes), /\/MediaBox \[0 0 595\.276 841\.89\]/);
});

test("the cut lines in the PDF are 63 x 88 mm apart", async () => {
  for (const paper of ["letter", "a4"]) {
    const text = pdfText((await samplePdf(paper)).bytes);
    const geometry = placeholderSheetGeometry(paper);
    const xs = [...new Set([...text.matchAll(/^([\d.]+) [\d.]+ m ([\d.]+) [\d.]+ l S$/gm)].filter(match => match[1] === match[2]).map(match => Number(match[1])))].sort((a, b) => a - b);
    assert.equal(xs.length, 4, `${paper}: four vertical cut lines`);
    xs.slice(1).forEach((x, index) => close((x - xs[index]) / MM, 63, `${paper} slip width in mm`, 0.005));
    close(xs[0], geometry.left, `${paper} grid left`, 0.001);
    const ys = [...new Set([...text.matchAll(/^[\d.]+ ([\d.]+) m [\d.]+ ([\d.]+) l S$/gm)].filter(match => match[1] === match[2]).map(match => Number(match[1])))].sort((a, b) => a - b);
    assert.equal(ys.length, 4, `${paper}: four horizontal cut lines`);
    ys.slice(1).forEach((y, index) => close((y - ys[index]) / MM, 88, `${paper} slip height in mm`, 0.005));
  }
});

test("long names wrap to two lines that fit inside the slip", async () => {
  const text = pdfText((await samplePdf()).bytes);
  const lines = [...text.matchAll(/BT \/F2 ([\d.]+) Tf 0 g ([\d.]+) [\d.]+ Td \(((?:A very long|wrap onto)[^)]*)\) Tj ET/g)];
  assert.equal(lines.length, 2, "the name takes two lines");
  assert.match(lines[1][3], / line and\\205$/, "a name too long for two lines is cut at a word, with an ellipsis");
  for (const [, size, x, line] of lines) {
    assert.ok(Number(size) >= 9 && Number(size) <= 13);
    assert.ok(standardTextWidth(line.replace(/\\205/g, "…"), { bold: true, size: Number(size) }) <= PLACEHOLDER_SLIP.width - 34 + 0.01, `"${line}" fits`);
    assert.equal(Number(x), 17);
  }
});

test("characters Helvetica cannot show become small pictures when a canvas is available", async () => {
  const drawn = [];
  const rasterizer = { measure: (value, { size }) => value.length * size * 0.6, async draw(value, options) { drawn.push([value, options.bold]); return { jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), pixelWidth: 40, pixelHeight: 12, width: 9.6, height: 2.88, descent: 0.6 }; } };
  const text = pdfText((await samplePdf("letter", { rasterizer })).bytes);
  assert.deepEqual(drawn, [["Nidoran♀", true]]);
  assert.match(text, /\/Subtype \/Image \/Width 40 \/Height 12 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode \/Length 4/);
  assert.match(text, /\/XObject << \/Im1 \d+ 0 R >>/);
  assert.match(text, /\/Im1 Do Q/);
  assert.doesNotMatch(text, /\(Nidoran\?\)/);
});

test("pdf.js opens the PDF and reads true-size pages and the slip text", async () => {
  const pdfjs = await import(pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
  const { bytes, layout } = await samplePdf();
  const task = pdfjs.getDocument({ data: bytes, standardFontDataUrl: pathToFileURL(require.resolve("pdfjs-dist/package.json").replace(/package\.json$/, "standard_fonts/")).href, verbosity: 0 });
  const doc = await task.promise;
  assert.equal(doc.numPages, layout.sheetCount);
  const page = await doc.getPage(1);
  assert.deepEqual(page.view, [0, 0, 612, 792]);
  const words = (await page.getTextContent()).items.map(item => item.str).join(" ");
  assert.match(words, /Pokémon Center Lady/);
  assert.match(words, /002\/165/);
  assert.match(words, /Special Illustration Rare · Normal \/ Reverse Holo/);
  assert.match(words, /SV08: Surging Sparks/);
  assert.match(words, /Saving this spot/);
  await task.destroy();
});

// --- The sheet in the app -------------------------------------------------
const compiled = { exports: {} };
const output = await build({ stdin: { contents: 'export { default } from "./src/components/BinderPlaceholderSheet.jsx";', resolveDir: process.cwd(), loader: "jsx" }, bundle: true, platform: "node", format: "cjs", write: false, jsx: "automatic", loader: { ".css": "empty" }, external: ["react", "react/jsx-runtime"], define: { "import.meta.env": "{}" }, logLevel: "silent", plugins: [{ name: "files", setup(api) { api.onResolve({ filter: /nativeFiles\.js$/ }, () => ({ path: "files", namespace: "fixture" })); api.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export async function exportFile(file) { globalThis.__placeholderExports.push(file); return { shared: false }; }", loader: "js" })); } }] });
new Function("require", "module", "exports", output.outputFiles[0].text)(require, compiled, compiled.exports);
const Sheet = compiled.exports.default;

async function withDom(run) {
  const dom = new JSDOM('<div class="app app-command-shell" data-theme="dark"><div id="root"></div></div>', { url: "https://fixture.invalid/", pretendToBeVisual: true });
  dom.window.HTMLCanvasElement.prototype.getContext = () => null;
  const names = { window: dom.window, document: dom.window.document, navigator: dom.window.navigator, IS_REACT_ACT_ENVIRONMENT: true };
  const before = new Map();
  for (const [name, value] of Object.entries(names)) { before.set(name, Object.getOwnPropertyDescriptor(globalThis, name)); Object.defineProperty(globalThis, name, { value, writable: true, configurable: true }); }
  globalThis.__placeholderExports = [];
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.window.document.getElementById("root"));
  try { await run(root, dom.window.document); }
  finally { await act(async () => root.unmount()); dom.window.close(); for (const [name, descriptor] of before) if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; delete globalThis.__placeholderExports; }
}
const click = async element => act(async () => { element.click(); });
const radio = (document, label) => [...document.querySelectorAll(".binder-placeholder-choice")].find(choice => choice.textContent.includes(label)).querySelector("input");

test("the sheet starts on missing cards, offers whole set and picks, and makes a PDF file", async () => withDom(async (root, document) => {
  const versions = [{ key: "normal", label: "Normal" }, { key: "reverse holo", label: "Reverse Holo" }];
  const entries = [owned("001/12", "Bulbasaur"), ...Array.from({ length: 11 }, (_, index) => card(`${String(index + 2).padStart(3, "0")}/12`, `Card ${index + 2}`, { product: index === 0 ? { versions } : {} }))];
  await act(async () => root.render(React.createElement(Sheet, { entries, setName: "SV08: Surging Sparks", onClose() {} })));
  assert.equal(document.querySelector("[role=dialog]").getAttribute("aria-label"), "Print placeholders");
  assert.equal(radio(document, "Cards I’m missing").checked, true);
  assert.equal(radio(document, "Match my binder pages").checked, true);
  assert.equal(radio(document, "US Letter").checked, true, "jsdom's en-US gets Letter");
  assert.match(document.querySelector(".binder-placeholder-summary").textContent, /^11 slips on 2 sheets · for binder pages 1, 2$/);
  assert.match(document.body.textContent, /Print at 100%/);
  assert.equal(document.querySelectorAll(".ops-button--primary, .binder-placeholder-make").length >= 1, true);
  assert.ok(document.querySelector("legend") && [...document.querySelectorAll("legend")].some(legend => legend.textContent === "Printings"), "printings choice appears when a card has two printings");
  await click(radio(document, "Pack slips tight"));
  assert.match(document.querySelector(".binder-placeholder-summary").textContent, /^11 slips on 2 sheets$/);
  await click(radio(document, "Whole set"));
  assert.match(document.querySelector(".binder-placeholder-summary").textContent, /^12 slips on 2 sheets$/);
  await click(radio(document, "Cards I pick"));
  assert.match(document.querySelector(".binder-placeholder-summary").textContent, /Pick at least one card/);
  assert.equal(document.querySelector(".binder-placeholder-make").disabled, true);
  const boxes = [...document.querySelectorAll(".binder-placeholder-picks input[type=checkbox]")];
  assert.equal(boxes.length, 12);
  assert.match(boxes[0].closest("label").textContent, /You have this one/);
  await click(boxes[2]);
  assert.match(document.querySelector(".binder-placeholder-summary").textContent, /^1 slip on 1 sheet$/, "still packed tight");
  await click(radio(document, "Match my binder pages"));
  assert.match(document.querySelector(".binder-placeholder-summary").textContent, /^1 slip on 1 sheet · for binder page 1$/);
  await click(document.querySelector(".binder-placeholder-make"));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  assert.equal(globalThis.__placeholderExports.length, 1);
  const [file] = globalThis.__placeholderExports;
  assert.equal(file.filename, "code3-placeholders-sv08-surging-sparks.pdf");
  assert.equal(file.blob.type, "application/pdf");
  assert.ok((await file.blob.text()).startsWith("%PDF-1.4"));
  assert.match(document.querySelector(".binder-placeholder-message").textContent, /print at 100% \(Actual size\)/);
}));

test("the sheet says plainly when nothing is missing", async () => withDom(async (root, document) => {
  await act(async () => root.render(React.createElement(Sheet, { entries: [owned("1/2", "One"), owned("2/2", "Two")], setName: "Tiny set", onClose() {} })));
  assert.match(document.querySelector(".binder-placeholder-summary").textContent, /You have every card in this set/);
  assert.equal(document.querySelector(".binder-placeholder-make").disabled, true);
  assert.equal([...document.querySelectorAll("legend")].some(legend => legend.textContent === "Printings"), false);
}));
