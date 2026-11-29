// Writes binder placeholder sheets as a small PDF by hand: no PDF library,
// no embedded fonts (the viewer's own Helvetica), no card art or logos.
// Black, white and greys only, outlines rather than fills, so it prints cheaply.
// Loaded only when someone makes a PDF (dynamic import from the sheet).
import { placeholderSheetGeometry } from "./binderPlaceholders.mjs";

// Helvetica and Helvetica-Bold advance widths (1/1000 em) for codes 32-126.
const REGULAR = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
// WinAnsi codes 128-159 that Unicode keeps elsewhere: [unicode, code, regular, bold].
const WIN_ANSI_EXTRA = [[0x20ac,0x80,556,556],[0x201a,0x82,222,278],[0x0192,0x83,556,556],[0x201e,0x84,333,500],[0x2026,0x85,1000,1000],[0x2020,0x86,556,556],[0x2021,0x87,556,556],[0x02c6,0x88,333,333],[0x2030,0x89,1000,1000],[0x0160,0x8a,667,667],[0x2039,0x8b,333,333],[0x0152,0x8c,1000,1000],[0x017d,0x8e,611,611],[0x2018,0x91,222,278],[0x2019,0x92,222,278],[0x201c,0x93,333,500],[0x201d,0x94,333,500],[0x2022,0x95,350,350],[0x2013,0x96,556,556],[0x2014,0x97,1000,1000],[0x02dc,0x98,333,333],[0x2122,0x99,1000,1000],[0x0161,0x9a,500,556],[0x203a,0x9b,333,333],[0x0153,0x9c,944,944],[0x017e,0x9e,500,500],[0x0178,0x9f,667,667]];
const EXTRA_CODE = new Map(WIN_ANSI_EXTRA.map(([unicode, code]) => [unicode, code]));
const EXTRA_WIDTH = new Map(WIN_ANSI_EXTRA.map(([, code, regular, bold]) => [code, [regular, bold]]));
// Latin-1 symbols whose width is not their base letter's (others fall back to it).
const LATIN1_WIDTH = { 0xa1:333,0xa6:260,0xa8:333,0xa9:737,0xaa:370,0xac:584,0xad:333,0xae:737,0xaf:333,0xb0:400,0xb1:584,0xb2:333,0xb3:333,0xb4:333,0xb6:556,0xb7:278,0xb8:333,0xb9:333,0xba:365,0xbc:834,0xbd:834,0xbe:834,0xbf:611,0xc6:1000,0xd0:722,0xd7:584,0xd8:778,0xde:667,0xdf:611,0xe6:889,0xf0:611,0xf7:584,0xf8:611,0xfe:611 };

// WinAnsi byte for one character, or -1 when Helvetica here cannot show it.
function winAnsiCode(char) {
  const unicode = char.codePointAt(0);
  if (unicode >= 0x20 && unicode <= 0x7e) return unicode;
  if (unicode >= 0xa0 && unicode <= 0xff) return unicode;
  return EXTRA_CODE.get(unicode) ?? -1;
}
const normalizeSpaces = value => String(value ?? "").normalize("NFC").replace(/[\s ]+/g, " ").trim();
export function canUseStandardFont(value) { return [...normalizeSpaces(value)].every(char => winAnsiCode(char) >= 0); }
// Characters Helvetica cannot show become "?" when no canvas is available.
export function toStandardFontText(value) { return [...normalizeSpaces(value)].map(char => winAnsiCode(char) >= 0 ? char : "?").join(""); }

function codeWidth(code, bold) {
  if (code >= 32 && code <= 126) return (bold ? BOLD : REGULAR)[code - 32];
  if (EXTRA_WIDTH.has(code)) return EXTRA_WIDTH.get(code)[bold ? 1 : 0];
  if (LATIN1_WIDTH[code]) return LATIN1_WIDTH[code];
  if (code === 0xa0) return 278;
  const base = String.fromCharCode(code).normalize("NFD").charCodeAt(0);
  return base >= 32 && base <= 126 ? (bold ? BOLD : REGULAR)[base - 32] : 556;
}
export function standardTextWidth(value, { bold = false, size = 10 } = {}) {
  let total = 0;
  for (const char of toStandardFontText(value)) total += codeWidth(winAnsiCode(char), bold);
  return total * size / 1000;
}

// A PDF literal string: WinAnsi bytes, with anything outside printable ASCII
// written as an octal escape so the file stays plain ASCII.
function pdfString(value) {
  let out = "(";
  for (const char of toStandardFontText(value)) {
    const code = winAnsiCode(char);
    out += code === 0x28 || code === 0x29 || code === 0x5c ? `\\${char}` : code >= 0x20 && code <= 0x7e ? char : `\\${code.toString(8).padStart(3, "0")}`;
  }
  return `${out})`;
}
function pdfUnicodeString(value) {
  let hex = "<FEFF";
  for (const char of String(value ?? "")) {
    const unicode = char.codePointAt(0);
    const units = unicode > 0xffff ? [0xd800 + ((unicode - 0x10000) >> 10), 0xdc00 + ((unicode - 0x10000) & 0x3ff)] : [unicode];
    for (const unit of units) hex += unit.toString(16).toUpperCase().padStart(4, "0");
  }
  return `${hex}>`;
}
const n = value => { const fixed = (Math.round(value * 1000) / 1000).toFixed(3).replace(/\.?0+$/, ""); return fixed === "-0" ? "0" : fixed; };

function roundedRect(x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2), k = r * 0.5523;
  return [`${n(x + r)} ${n(y)} m`, `${n(x + width - r)} ${n(y)} l`, `${n(x + width - r + k)} ${n(y)} ${n(x + width)} ${n(y + r - k)} ${n(x + width)} ${n(y + r)} c`,
    `${n(x + width)} ${n(y + height - r)} l`, `${n(x + width)} ${n(y + height - r + k)} ${n(x + width - r + k)} ${n(y + height)} ${n(x + width - r)} ${n(y + height)} c`,
    `${n(x + r)} ${n(y + height)} l`, `${n(x + r - k)} ${n(y + height)} ${n(x)} ${n(y + height - r + k)} ${n(x)} ${n(y + height - r)} c`,
    `${n(x)} ${n(y + r)} l`, `${n(x)} ${n(y + r - k)} ${n(x + r - k)} ${n(y)} ${n(x + r)} ${n(y)} c`, "h"].join("\n");
}
// A four-point sparkle, drawn as an outline.
function sparkle(cx, cy, size) {
  const inner = size * 0.22;
  const points = [[0, size], [inner, inner], [size, 0], [inner, -inner], [0, -size], [-inner, -inner], [-size, 0], [-inner, inner]];
  return points.map(([dx, dy], index) => `${n(cx + dx)} ${n(cy + dy)} ${index ? "l" : "m"}`).join("\n") + "\nh";
}

/**
 * Text that Helvetica cannot show (Japanese names, symbols such as ♀) is drawn
 * by the browser onto a canvas and placed as a small greyscale image.
 * Returns null where there is no canvas (tests, older WebViews).
 */
export function createCanvasTextRasterizer(doc = globalThis.document, { dpi = 300 } = {}) {
  const canvas = doc?.createElement?.("canvas"), context = canvas?.getContext?.("2d");
  if (!context || typeof canvas.toBlob !== "function") return null;
  const scale = dpi / 72;
  const font = (bold, size) => `${bold ? 700 : 400} ${size * scale}px Helvetica, Arial, "Noto Sans", "Noto Sans CJK JP", "Hiragino Sans", "Yu Gothic", sans-serif`;
  return {
    measure(value, { bold = false, size = 10 } = {}) { context.font = font(bold, size); return context.measureText(value).width / scale; },
    async draw(value, { bold = false, size = 10, grey = 0 } = {}) {
      context.font = font(bold, size);
      const width = Math.max(1, context.measureText(value).width / scale), height = size * 1.32, descent = size * 0.3;
      canvas.width = Math.ceil(width * scale) + 2; canvas.height = Math.ceil(height * scale);
      const shade = Math.round(Math.max(0, Math.min(1, grey)) * 255);
      context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height);
      context.font = font(bold, size); context.fillStyle = `rgb(${shade},${shade},${shade})`; context.textBaseline = "alphabetic";
      context.fillText(value, 1, (height - descent) * scale);
      const blob = await new Promise((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error("The text could not be drawn.")), "image/jpeg", 0.92));
      return { jpeg: new Uint8Array(await blob.arrayBuffer()), pixelWidth: canvas.width, pixelHeight: canvas.height, width: canvas.width / scale, height: canvas.height / scale, descent };
    },
  };
}

function textTools(rasterizer) {
  const raster = value => Boolean(rasterizer) && !canUseStandardFont(value);
  const measure = (value, options) => raster(value) ? rasterizer.measure(normalizeSpaces(value), options) : standardTextWidth(value, options);
  // Largest size from `size` down to `minSize` that fits; then cut with "…".
  function fit(value, { size, minSize = size, maxWidth, bold = false }) {
    const clean = normalizeSpaces(value);
    for (let current = size; current >= minSize - 0.001; current -= 0.5) if (measure(clean, { bold, size: current }) <= maxWidth) return { text: clean, size: current };
    // Drop whole words first; cut inside a word only when one word is too long.
    const fits = value => measure(`${value}…`, { bold, size: minSize }) <= maxWidth;
    const words = clean.split(" ");
    while (words.length > 1 && !fits(words.join(" "))) words.pop();
    let cut = words.join(" ");
    while (cut.length > 1 && !fits(cut)) cut = cut.slice(0, -1).trimEnd();
    return { text: `${cut}…`, size: minSize };
  }
  // Word wrap into at most `maxLines`, shrinking first, then cutting the last line.
  function wrap(value, { size, minSize = size, maxWidth, maxLines = 2, bold = false }) {
    const words = normalizeSpaces(value).split(" ").filter(Boolean);
    const lay = current => {
      const lines = [];
      for (const word of words) {
        const last = lines.length ? lines[lines.length - 1] : null;
        if (last !== null && measure(`${last} ${word}`, { bold, size: current }) <= maxWidth) lines[lines.length - 1] = `${last} ${word}`;
        else lines.push(word);
      }
      return lines;
    };
    for (let current = size; current >= minSize - 0.001; current -= 0.5) {
      const lines = lay(current);
      if (lines.length <= maxLines && lines.every(line => measure(line, { bold, size: current }) <= maxWidth)) return { lines, size: current };
    }
    const lines = lay(minSize);
    const kept = lines.slice(0, maxLines).map(line => fit(line, { size: minSize, maxWidth, bold }).text);
    if (lines.length > maxLines) kept[maxLines - 1] = fit(`${kept[maxLines - 1].replace(/…$/, "")} ${lines.slice(maxLines).join(" ")}`, { size: minSize, maxWidth, bold }).text;
    return { lines: kept, size: minSize };
  }
  return { raster, measure, fit, wrap };
}

/**
 * Builds the PDF bytes. `sheets` come from layoutPlaceholderSheets. Every
 * slip is exactly 63 x 88 mm; the PDF asks viewers not to scale it.
 */
export async function buildPlaceholderPdf({ setName = "", sheets = [], paper = "letter", rasterizer = null } = {}) {
  const geometry = placeholderSheetGeometry(paper);
  const tools = textTools(rasterizer);
  const totalSheets = sheets.length;
  let pageImages = [], imageCount = 0;

  async function textOp(value, { x, y, size, bold = false, grey = 0, align = "left" }) {
    const clean = normalizeSpaces(value);
    if (!clean) return "";
    const width = tools.measure(clean, { bold, size });
    const left = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
    if (tools.raster(clean)) {
      const image = await rasterizer.draw(clean, { bold, size, grey });
      const name = `Im${++imageCount}`;
      pageImages.push({ name, ...image });
      return `q ${n(image.width)} 0 0 ${n(image.height)} ${n(left)} ${n(y - image.descent)} cm /${name} Do Q`;
    }
    return `BT /${bold ? "F2" : "F1"} ${n(size)} Tf ${n(grey)} g ${n(left)} ${n(y)} Td ${pdfString(clean)} Tj ET`;
  }

  async function slipOps(slot, cell, pageImages) {
    const { x, y, width: W, height: H } = cell;
    const ops = ["q", `1 0 0 1 ${n(x)} ${n(y)} cm`];
    const inset = 8, padX = 17, contentWidth = W - padX * 2, cx = W / 2;
    ops.push("0.8 w 0.55 G", roundedRect(inset, inset, W - inset * 2, H - inset * 2, 10), "S");
    const name = tools.wrap(slot.name || "Card", { size: 13, minSize: 9, maxWidth: contentWidth, maxLines: 2, bold: true });
    let baseline = H - 20 - name.size * 0.75;
    for (const [index, line] of name.lines.entries()) { if (index) baseline -= name.size * 1.16; ops.push(await textOp(line, { x: padX, y: baseline, size: name.size, bold: true })); }
    const details = [slot.rarity, slot.printing].filter(Boolean).join(" · ");
    if (details) {
      const detail = tools.wrap(details, { size: 8, minSize: 6.5, maxWidth: contentWidth, maxLines: 2 });
      for (const [index, line] of detail.lines.entries()) { baseline -= index ? detail.size * 1.25 : 13; ops.push(await textOp(line, { x: padX, y: baseline, size: detail.size, grey: 0.3 })); }
    }
    const windowBottom = 54, windowTop = baseline - 9, windowHeight = windowTop - windowBottom, cy = windowBottom + windowHeight / 2;
    ops.push("0.6 w 0.7 G [2.5 2] 0 d", roundedRect(padX, windowBottom, contentWidth, windowHeight, 6), "S", "[] 0 d");
    if (windowHeight >= 84) ops.push("0.7 w 0.6 G", sparkle(cx, cy + 27, 8), "S");
    if (slot.number) { const number = tools.fit(slot.number, { size: 24, minSize: 11, maxWidth: contentWidth - 16, bold: true }); ops.push(await textOp(number.text, { x: cx, y: cy - number.size * 0.35, size: number.size, bold: true, align: "center" })); }
    if (windowHeight >= 64) ops.push(await textOp("Saving this spot", { x: cx, y: cy - 24, size: 7, grey: 0.45, align: "center" }));
    const setLine = tools.fit([setName, slot.language].filter(Boolean).join(" · "), { size: 8, minSize: 6, maxWidth: contentWidth });
    ops.push(await textOp(setLine.text, { x: padX, y: 40, size: setLine.size, grey: 0.15 }));
    const brand = "Code 3 TCG", brandWidth = standardTextWidth(brand, { bold: true, size: 6.5 });
    let pocket = slot.binderPage ? `Binder page ${slot.binderPage} · Pocket ${slot.pocket}` : "";
    if (pocket && standardTextWidth(pocket, { size: 6.5 }) > contentWidth - brandWidth - 6) pocket = `Page ${slot.binderPage} · Pocket ${slot.pocket}`;
    if (pocket) ops.push(await textOp(pocket, { x: padX, y: 24, size: 6.5, grey: 0.45 }));
    ops.push(await textOp(brand, { x: W - padX, y: 24, size: 6.5, bold: true, grey: 0.55, align: "right" }));
    ops.push("Q");
    return ops.filter(Boolean).join("\n");
  }

  const pages = [];
  for (const sheet of sheets) {
    pageImages = [];
    const ops = [];
    // Light cut lines along every slip edge, running a little into the margin.
    const overhang = 6;
    ops.push("0.4 w 0.72 G");
    for (let column = 0; column <= 3; column++) { const lineX = geometry.left + column * geometry.slipWidth; ops.push(`${n(lineX)} ${n(geometry.bottom - overhang)} m ${n(lineX)} ${n(geometry.top + overhang)} l S`); }
    for (let row = 0; row <= 3; row++) { const lineY = geometry.bottom + row * geometry.slipHeight; ops.push(`${n(geometry.left - overhang)} ${n(lineY)} m ${n(geometry.right + overhang)} ${n(lineY)} l S`); }
    for (const [index, slot] of sheet.cells.entries()) if (slot) ops.push(await slipOps(slot, geometry.cells[index], pageImages));
    const label = [setName, sheet.binderPage ? `Binder page ${sheet.binderPage}` : "", `Sheet ${sheet.sheetNumber || pages.length + 1} of ${totalSheets}`, "Print at 100% (Actual size)"].filter(Boolean).join(" · ");
    const footer = tools.fit(label, { size: 6.5, minSize: 5.5, maxWidth: geometry.gridWidth });
    ops.push(await textOp(footer.text, { x: geometry.width / 2, y: Math.max(6, geometry.bottom / 2 - 2), size: footer.size, grey: 0.5, align: "center" }));
    pages.push({ content: ops.filter(Boolean).join("\n"), images: pageImages });
  }
  return assemblePdf({ pages, width: geometry.width, height: geometry.height, title: `Binder placeholders${setName ? ` · ${setName}` : ""}` });
}

function assemblePdf({ pages, width, height, title }) {
  const encoder = new TextEncoder();
  const objects = []; // [id, Uint8Array[]]
  const add = parts => { objects.push(parts.map(part => typeof part === "string" ? encoder.encode(part) : part)); return objects.length; };
  const reserve = () => { objects.push(null); return objects.length; };
  const catalogId = reserve(), pagesId = reserve();
  const regularId = add(["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"]);
  const boldId = add(["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"]);
  const infoId = add([`<< /Title ${pdfUnicodeString(title)} /Creator (Code 3 TCG) /Producer (Code 3 TCG) >>`]);
  const pageIds = [];
  for (const page of pages) {
    const imageRefs = page.images.map(image => [image.name, add([`<< /Type /XObject /Subtype /Image /Width ${image.pixelWidth} /Height ${image.pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.jpeg.length} >>\nstream\n`, image.jpeg, "\nendstream"])]);
    const content = encoder.encode(page.content);
    const contentId = add([`<< /Length ${content.length} >>\nstream\n`, content, "\nendstream"]);
    const xObjects = imageRefs.length ? ` /XObject << ${imageRefs.map(([name, id]) => `/${name} ${id} 0 R`).join(" ")} >>` : "";
    pageIds.push(add([`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${n(width)} ${n(height)}] /Resources << /Font << /F1 ${regularId} 0 R /F2 ${boldId} 0 R >>${xObjects} >> /Contents ${contentId} 0 R >>`]));
  }
  objects[catalogId - 1] = [encoder.encode(`<< /Type /Catalog /Pages ${pagesId} 0 R /ViewerPreferences << /PrintScaling /None >> >>`)];
  objects[pagesId - 1] = [encoder.encode(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`)];

  // The second line's high bytes tell file tools this is a binary file.
  const chunks = [encoder.encode("%PDF-1.4\n"), new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])];
  let offset = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const offsets = [];
  for (const [index, parts] of objects.entries()) {
    offsets.push(offset);
    const piece = [encoder.encode(`${index + 1} 0 obj\n`), ...parts, encoder.encode("\nendobj\n")];
    for (const part of piece) { chunks.push(part); offset += part.length; }
  }
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(value => `${String(value).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${offset}\n%%EOF\n`;
  chunks.push(encoder.encode(xref));
  const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let cursor = 0;
  for (const chunk of chunks) { bytes.set(chunk, cursor); cursor += chunk.length; }
  return bytes;
}

