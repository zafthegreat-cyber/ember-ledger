// Binder placeholders: card-sized slips that hold a card's pocket until the
// card arrives. Game-neutral: it reads set checklist entries (from
// buildSetCatalogEntries) and never looks at a game's own rules or artwork.
// Everything here is pure; the PDF itself is drawn by binderPlaceholderPdf.mjs.
import { cardVersionLabel, cardVersionOf } from "./cardVersions.mjs";
import { setCatalogName, setCatalogNumber } from "./setCatalog.mjs";

const MM = 72 / 25.4;
// A real trading card is 63 x 88 mm (sold as "2.5 x 3.5 in").
export const PLACEHOLDER_SLIP = Object.freeze({ widthMm: 63, heightMm: 88, width: 63 * MM, height: 88 * MM });
export const PLACEHOLDER_PAPERS = Object.freeze({
  letter: Object.freeze({ id: "letter", label: "US Letter", detail: "8.5 × 11 in", width: 612, height: 792 }),
  a4: Object.freeze({ id: "a4", label: "A4", detail: "210 × 297 mm", width: 210 * MM, height: 297 * MM }),
});
export const PLACEHOLDER_COLUMNS = 3;
export const PLACEHOLDER_ROWS = 3;
export const PLACEHOLDERS_PER_SHEET = PLACEHOLDER_COLUMNS * PLACEHOLDER_ROWS;

const text = value => typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const quantityOf = record => { const count = Number(record?.quantity ?? 1); return Number.isFinite(count) ? count : 0; };
const englishLanguage = value => !text(value) || /^(en|eng|english|en[-_ ](us|gb))$/i.test(text(value));

// Paper sizes: US Letter in the Americas that use it (and when no region is
// known, since most people here are in the US); A4 everywhere else.
const LETTER_REGIONS = new Set(["US", "CA", "MX", "PH", "CL", "CO", "VE", "CR", "GT", "PR", "DO", "PA", "SV", "NI", "HN"]);
export function defaultPlaceholderPaper(locale = "") {
  const region = /[-_]([A-Za-z]{2})(?:$|[-_])/.exec(text(locale))?.[1]?.toUpperCase();
  return !region || LETTER_REGIONS.has(region) ? "letter" : "a4";
}

function printingOf(product) {
  const versions = (product.versions || []).map(option => text(option.label || cardVersionLabel(option.variant))).filter(Boolean);
  if (versions.length) return [...new Set(versions)].join(" / ");
  return cardVersionLabel(text(product.variant || product.finish || product.printing));
}
// Some catalog names end with the card's own number ("Larvesta 024 191"); the
// slip already shows the number large, so that copy is dropped from the name.
function slipName(name, number) {
  const match = /^0*([0-9A-Za-z]+?)\s*\/\s*0*([0-9A-Za-z]+)$/.exec(text(number));
  if (!match) return name;
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const trimmed = name.replace(new RegExp(`\\s+0*${escape(match[1])}\\s*[ /]\\s*0*${escape(match[2])}$`, "i"), "").trim();
  return trimmed || name;
}
function cleanRarity(value) { const rarity = text(value); return /^(none|unknown|unconfirmed|not recorded)$/i.test(rarity) ? "" : rarity; }

// Whether any card in the checklist has more than one known printing.
export function hasSeveralPrintings(entries = []) {
  return entries.some(entry => entry?.kind === "card" && !entry.savedOnly && new Set((entry.product?.versions || []).map(option => option.key).filter(Boolean)).size > 1);
}

/**
 * Every pocket of the set in set-number order. `printings: "card"` gives one
 * slot per card; `"each"` gives one per known printing (a master set binder).
 * Sealed products and saved items without a checklist match have no pocket.
 */
export function placeholderSlots(entries = [], { printings = "card" } = {}) {
  // Items with no card number have no place in set order: they go after every
  // numbered card so they never push the real cards out of their pockets.
  const numberless = entry => setCatalogNumber(entry.product) ? 0 : 1;
  const cards = entries.filter(entry => entry && entry.kind === "card" && !entry.savedOnly && entry.product)
    .slice().sort((a, b) => numberless(a) - numberless(b) || collator.compare(setCatalogNumber(a.product), setCatalogNumber(b.product)) || collator.compare(setCatalogName(a.product), setCatalogName(b.product)) || text(a.key).localeCompare(text(b.key)));
  const slots = [];
  for (const entry of cards) {
    const product = entry.product;
    const base = { entryKey: entry.key, name: slipName(setCatalogName(product), setCatalogNumber(product)), number: setCatalogNumber(product), rarity: cleanRarity(product.rarity), language: englishLanguage(product.language) ? "" : text(product.language) };
    const owned = (entry.records || []).filter(record => quantityOf(record) > 0);
    const versions = [...new Map((product.versions || []).filter(option => text(option?.key)).map(option => [option.key, option])).values()];
    if (printings === "each" && versions.length > 1) {
      for (const option of versions) {
        slots.push({ ...base, key: `${entry.key}|${option.key}`, printing: text(option.label || cardVersionLabel(option.variant)), owned: owned.some(record => cardVersionOf(record) === option.key) });
      }
    } else {
      slots.push({ ...base, key: entry.key, printing: printingOf(product), owned: Boolean(entry.owned) });
    }
  }
  return slots.map((slot, index) => ({ ...slot, position: index, binderPage: Math.floor(index / PLACEHOLDERS_PER_SHEET) + 1, pocket: index % PLACEHOLDERS_PER_SHEET + 1 }));
}

// Which slots get a slip: the missing ones (default), the whole set, or picks.
export function chosenPlaceholderSlots(slots = [], { cards = "missing", picked = [] } = {}) {
  const pickedKeys = new Set(picked);
  return slots.filter(slot => cards === "all" ? true : cards === "picked" ? pickedKeys.has(slot.key) : !slot.owned);
}

/**
 * Lays the chosen slips out on sheets of 9 (3 x 3, read left to right, top to
 * bottom). "pockets" keeps every slip in its binder pocket: sheet N is binder
 * page N and the spots for other cards stay empty; a binder page with nothing
 * to print is left out. "packed" puts the chosen slips side by side.
 */
export function layoutPlaceholderSheets(slots = [], { cards = "missing", picked = [], arrangement = "pockets" } = {}) {
  const chosen = chosenPlaceholderSlots(slots, { cards, picked });
  const sheets = [];
  if (arrangement === "packed") {
    for (let start = 0; start < chosen.length; start += PLACEHOLDERS_PER_SHEET) {
      const cells = chosen.slice(start, start + PLACEHOLDERS_PER_SHEET);
      sheets.push({ binderPage: null, cells: [...cells, ...Array(PLACEHOLDERS_PER_SHEET - cells.length).fill(null)] });
    }
  } else {
    const byPage = new Map();
    for (const slot of chosen) {
      if (!byPage.has(slot.binderPage)) byPage.set(slot.binderPage, Array(PLACEHOLDERS_PER_SHEET).fill(null));
      byPage.get(slot.binderPage)[slot.pocket - 1] = slot;
    }
    for (const [binderPage, cells] of [...byPage].sort((a, b) => a[0] - b[0])) sheets.push({ binderPage, cells });
  }
  return { sheets: sheets.map((sheet, index) => ({ ...sheet, sheetNumber: index + 1 })), slipCount: chosen.length, sheetCount: sheets.length, binderPages: sheets.map(sheet => sheet.binderPage).filter(page => page !== null) };
}

/**
 * Where each slip sits on the paper, in PDF points (1/72 in) from the bottom
 * left. The 3 x 3 grid is centered; neighbouring slips share a cut line.
 * Cell 0 is the top-left pocket.
 */
export function placeholderSheetGeometry(paper = "letter") {
  const page = PLACEHOLDER_PAPERS[paper] || PLACEHOLDER_PAPERS.letter;
  const { width: slipWidth, height: slipHeight } = PLACEHOLDER_SLIP;
  const gridWidth = slipWidth * PLACEHOLDER_COLUMNS, gridHeight = slipHeight * PLACEHOLDER_ROWS;
  const left = (page.width - gridWidth) / 2, bottom = (page.height - gridHeight) / 2;
  const cells = Array.from({ length: PLACEHOLDERS_PER_SHEET }, (_, index) => ({
    index, column: index % PLACEHOLDER_COLUMNS, row: Math.floor(index / PLACEHOLDER_COLUMNS),
    x: left + (index % PLACEHOLDER_COLUMNS) * slipWidth,
    y: bottom + (PLACEHOLDER_ROWS - 1 - Math.floor(index / PLACEHOLDER_COLUMNS)) * slipHeight,
    width: slipWidth, height: slipHeight,
  }));
  return { paper: page.id, width: page.width, height: page.height, slipWidth, slipHeight, left, bottom, right: left + gridWidth, top: bottom + gridHeight, gridWidth, gridHeight, cells };
}

// "1–3, 5, 8" for a summary line.
export function formatPageList(pages = []) {
  const sorted = [...new Set(pages.filter(Number.isInteger))].sort((a, b) => a - b);
  const parts = [];
  for (let index = 0; index < sorted.length; index++) {
    let end = index;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end++;
    parts.push(end - index >= 2 ? `${sorted[index]}–${sorted[end]}` : end > index ? `${sorted[index]}, ${sorted[end]}` : `${sorted[index]}`);
    index = end;
  }
  return parts.join(", ");
}

// A file name the native share sheet and downloads both accept.
export function placeholderFilename(setName = "") {
  const slug = text(setName).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `code3-placeholders-${slug || "set"}.pdf`;
}
