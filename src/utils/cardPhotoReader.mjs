// Card reader (Nov 17 2026): reads one card photo on the device.
// 1. Finds the card in the photo (the large bright/dark-edged rectangle) when
//    it can, otherwise uses the whole photo.
// 2. Crops the name strip (top of the card) and the number strip (bottom),
//    enlarges them, turns them grey and stretches the contrast.
// 3. Reads both strips plus the whole card in one load of the local text model.
// 4. Turns the text into a search like "Charizard ex 125/197".
// The photo, crops and text never leave the device; only the reviewed search does.
import { validateProductPhotoFile, PRODUCT_PHOTO_LIMITS } from "./productPhotoLookup.mjs";
import { findCardClues, isGenericCardWord, numberIsPlain, parseCardPhotoText } from "./cardPhotoText.mjs";
import { CARD_NUMBER_NET } from "./cardNumberNet.mjs";
import { readCardNumbers, warmNumberReader } from "./cardNumberReader.mjs";
import { isKnownCardName } from "./cardNameSnap.mjs";
import { findSlabInCardText, parseSlabLabel } from "./slabLabelText.mjs";
import { CAMERA_ASSIST, captureRect, findCardInView } from "./cardCameraAssist.mjs";

export const CARD_PHOTO_READER = Object.freeze({
  timeoutMs: 120_000,
  // A single card should never take this long; a stuck read gives up sooner (Nov 24 2026).
  // 20 s once the text reader is loaded, 40 s for the first scan, which also loads it.
  cardTimeoutMs: 20_000,
  cardColdTimeoutMs: 40_000,
  // Dec 13 2026: past the limit a card gets this long to finish with what was read so far.
  wrapUpMs: 4_000,
  // Fractions of the card's height. Pokémon, Lorcana and Magic print the name at
  // the top and the number at the bottom; One Piece prints its code bottom right.
  nameBand: [0.025, 0.155],
  numberBand: [0.86, 0.985],
  stripWidth: 1500,
  sharpWidth: 1000, // stage-3 adaptive-cut crops: smaller, since they only run on hard cards
  cornerWidth: 1200,
  numberBlockWidth: 1800,
  uprightMaxSide: 2400,
  fullMaxSide: 1600,
  // Nov 28 2026 (owner's photos of one card lying on a mat): a chosen photo whose card the
  // straight-on finder misses is looked at again with the camera's finder, allowed to find
  // a card turned up to this many degrees either way.
  photoMaxTilt: 20,
});

const MODEL_GZIP = import.meta.env?.VITE_NATIVE_BUILD !== "true";
// Characters a printed card number or set code can contain ("SV1 EN 125/198", "TG05/TG30", "OP01-001").
const NUMBER_CHARACTERS = "0123456789/-ABCDEFGHIJKLMNOPQRSTUVWXYZ";
// Tesseract thresholding_method 2 (Sauvola): a black-and-white cut that adapts to each patch of the crop.
const LOCAL_THRESHOLD = "2";
const fail = (code) => Object.assign(new Error(code), { code });
const result = (status, code, message, extra = {}) => ({ status, code, message, text: "", suggestions: [], query: "", ...extra });

// One text reader stays loaded between scans (Nov 23 2026). Loading the model takes
// 2-4 s on a phone; before this every card, slab and receipt paid that again. The
// worker is ended after READER_IDLE_MS without a read, and immediately when a read
// is cancelled or times out (a running recognition cannot be interrupted otherwise).
export const READER_IDLE_MS = 120_000;
const readers = new Map();
let readSequence = 0;
const defaultWorkerUrl = () => new URL("/ocr/card-photo-v2.worker.js", window.location.href).href;

function closeReader(url, code) {
  const reader = readers.get(url);
  if (!reader) return;
  readers.delete(url);
  clearTimeout(reader.idleTimer);
  reader.worker.terminate();
  for (const job of reader.pending.values()) job.reject(fail(code));
  reader.pending.clear();
}

function scheduleIdleClose(url) {
  const reader = readers.get(url);
  if (!reader) return;
  clearTimeout(reader.idleTimer);
  if (reader.pending.size) return;
  reader.idleTimer = setTimeout(() => closeReader(url, "cancelled"), READER_IDLE_MS);
}

function openReader(url) {
  const existing = readers.get(url);
  if (existing) return existing;
  const worker = new Worker(url, { name: "Code 3 card reader" });
  const reader = { worker, pending: new Map(), idleTimer: 0, warmed: false };
  worker.onerror = (event) => { event.preventDefault?.(); closeReader(url, "ocr_failed"); };
  worker.onmessageerror = () => closeReader(url, "ocr_failed");
  worker.onmessage = ({ data }) => {
    const id = String(data?.id || "");
    const job = reader.pending.get(id);
    if (!job) return;
    if (data.type === "progress") { try { job.onProgress?.(data); } catch { /* presentation only */ } return; }
    if (data.type !== "result" && data.type !== "failure") return;
    reader.pending.delete(id);
    if (data.type === "result") job.resolve(data); else job.reject(fail("ocr_failed"));
    scheduleIdleClose(url);
  };
  readers.set(url, reader);
  return reader;
}

const readerSupported = () => typeof window !== "undefined" && typeof Worker === "function" && typeof WebAssembly === "object";

/** Start loading the text model before the first photo, e.g. when the card camera opens. Safe to call often. */
export function warmCardReader({ workerUrl } = {}) {
  if (!readerSupported()) return;
  try {
    const url = String(workerUrl || defaultWorkerUrl());
    const reader = openReader(url);
    if (!reader.warmed) {
      reader.warmed = true;
      reader.worker.postMessage({ type: "warm", gzip: MODEL_GZIP });
    }
    // Nov 29 2026 (speeds): the name lists the first read uses are fetched now too, not in the middle of that read.
    void loadCardNameIndex();
    void loadDexNames();
    warmNumberReader();
    scheduleIdleClose(url);
  } catch { /* warming is only a head start */ }
}

/** Reads the prepared images on the shared reader. cancel() ends the reader so a stuck read stops at once. */
function recognizeImages(images, { workerUrl, onProgress } = {}) {
  const url = String(workerUrl || defaultWorkerUrl());
  const reader = openReader(url);
  clearTimeout(reader.idleTimer);
  const id = `read-${++readSequence}`;
  const promise = new Promise((resolve, reject) => { reader.pending.set(id, { resolve, reject, onProgress }); });
  reader.worker.postMessage({ type: "recognize-many", id, images, gzip: MODEL_GZIP }, images.map((entry) => entry.image.buffer));
  return { promise, cancel: (code = "cancelled") => { if (readers.get(url)?.pending.has(id)) closeReader(url, code); } };
}

/**
 * Pure: stretch contrast on RGBA pixels in place, returning greyscale. Exported for tests.
 * Two more modes for reverse holo cards (Nov 26 2026, owner's inventory scans), where
 * black print sits on a dark, patterned foil:
 *   "bright"  takes the brightest colour channel in place of the usual weighted grey.
 *             Black print on dark purple, blue or red foil is almost the same grey as
 *             the card; in its brightest channel the card is about twice as light.
 *   "ink"     does the same and then keeps only the darkest print: everything lighter
 *             than a level two fifths of the way from the darkest tone to the middle
 *             tone becomes white. The foil pattern is darker than the card but lighter
 *             than the print, so it drops out and the letters stand alone.
 */
export function enhanceForText(pixels, mode = "") {
  const grey = new Uint8ClampedArray(pixels.length / 4);
  const histogram = new Uint32Array(256);
  const bright = mode === "bright" || mode === "ink";
  for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) {
    const value = bright ? Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) : Math.round(0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]);
    grey[p] = value;
    histogram[value] += 1;
  }
  // Clip 1% at each end so glare and deep shadows do not flatten the text.
  const clip = Math.max(1, Math.floor(grey.length * 0.01));
  let low = 0, high = 255, seen = 0;
  for (; low < 255; low += 1) { seen += histogram[low]; if (seen > clip) break; }
  seen = 0;
  for (; high > 0; high -= 1) { seen += histogram[high]; if (seen > clip) break; }
  if (mode === "ink") {
    let middle = 0;
    seen = 0;
    for (; middle < 255; middle += 1) { seen += histogram[middle]; if (seen >= grey.length / 2) break; }
    const cut = low + (middle - low) * 0.4;
    for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) {
      pixels[i] = pixels[i + 1] = pixels[i + 2] = grey[p] < cut ? 0 : 255;
      pixels[i + 3] = 255;
    }
    return pixels;
  }
  const span = Math.max(1, high - low);
  for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) {
    const value = Math.max(0, Math.min(255, Math.round(((grey[p] - low) * 255) / span)));
    pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
    pixels[i + 3] = 255;
  }
  return pixels;
}

/**
 * Pure: finds the card's rectangle from a small greyscale thumbnail by looking for
 * the strongest vertical and horizontal edges near each side. Returns fractions
 * of the image, or null when the photo already looks like a tight card crop.
 */
// Width / height of the outline, upright and lying sideways. "any" is for
// uploaded photos; the live camera knows whether it wants a card (63 x 88 mm,
// 0.716) or a graded slab (about 0.585), so it accepts only that shape, give or
// take a slight tilt (Nov 24 2026: the loose range let the art box or a slab
// label pass as the card, and the picture was cut to it).
const CARD_SHAPES = Object.freeze({
  any: { upright: [0.55, 0.9], sideways: [1.15, 1.8] },
  card: { upright: [0.63, 0.81], sideways: [1.23, 1.6] },
  slab: { upright: [0.5, 0.68], sideways: [1.47, 2] },
});

export function findCardBounds(grey, width, height, { shape = "any" } = {}) {
  if (!grey || width < 20 || height < 20) return null;
  const colEdge = new Float64Array(width);
  const rowEdge = new Float64Array(height);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const dx = Math.abs(grey[i + 1] - grey[i - 1]);
      const dy = Math.abs(grey[i + width] - grey[i - width]);
      colEdge[x] += dx;
      rowEdge[y] += dy;
    }
  }
  const strongest = (edges, from, to) => {
    let best = -1, bestValue = 0;
    for (let i = from; i < to; i += 1) if (edges[i] > bestValue) { bestValue = edges[i]; best = i; }
    return { index: best, value: bestValue };
  };
  const mean = (edges) => edges.reduce((sum, v) => sum + v, 0) / edges.length;
  const left = strongest(colEdge, 1, Math.floor(width * 0.35));
  const right = strongest(colEdge, Math.ceil(width * 0.65), width - 1);
  const top = strongest(rowEdge, 1, Math.floor(height * 0.35));
  const bottom = strongest(rowEdge, Math.ceil(height * 0.65), height - 1);
  const colMean = mean(colEdge), rowMean = mean(rowEdge);
  // Edges must stand well above the average, otherwise there is no clear border.
  const clear = left.value > colMean * 2.2 && right.value > colMean * 2.2 && top.value > rowMean * 2.2 && bottom.value > rowMean * 2.2;
  if (!clear) return null;
  const box = { x: left.index / width, y: top.index / height, w: (right.index - left.index) / width, h: (bottom.index - top.index) / height };
  const aspect = (box.w * width) / (box.h * height);
  // Trading cards are about 63 x 88 mm (0.716 upright, 1.40 lying sideways).
  const range = CARD_SHAPES[shape] || CARD_SHAPES.any;
  const upright = aspect >= range.upright[0] && aspect <= range.upright[1];
  const sideways = aspect >= range.sideways[0] && aspect <= range.sideways[1];
  if ((!upright && !sideways) || box.w < 0.2 || box.h < 0.2) return null;
  if (box.x < 0.03 && box.y < 0.03 && box.w > 0.94 && box.h > 0.94) return null;
  return { ...box, sideways };
}

async function decode(file) {
  if (typeof createImageBitmap === "function") {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { /* fall back to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(fail("invalid_image")); image.src = url; });
    return image;
  } finally { URL.revokeObjectURL(url); }
}

function crop(source, sx, sy, sw, sh, targetWidth, enhance) {
  const scale = targetWidth / Math.max(1, sw);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw fail("unsupported");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  if (enhance) {
    const data = context.getImageData(0, 0, canvas.width, canvas.height);
    enhanceForText(data.data, typeof enhance === "string" ? enhance : "");
    context.putImageData(data, 0, 0);
  }
  return canvas;
}

const toPng = (canvas) => new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(fail("invalid_image")), "image/png"))
  .then((blob) => blob.arrayBuffer()).then((buffer) => new Uint8Array(buffer));

/**
 * Pure: the camera's finder run on a whole photo's small grey copy (Nov 28 2026). It looks first
 * within the camera's own slant limit, which it is tuned for. The wider photo limit is tried only
 * when that finds nothing, or finds a card at its limit (turned further than it allows); the wider
 * answer is then kept only if it agrees on sideways or upright. Allowed 20 degrees from the start,
 * the finder took part of a sideways card, standing upright, for the card in one owner's photo,
 * and missed a card held in a hand in another.
 */
export function findLyingCard(grey, width, height) {
  const near = findCardInView(grey, width, height, { maxTilt: CAMERA_ASSIST.maxTilt });
  if (near && Math.abs(near.tilt) < CAMERA_ASSIST.maxTilt - 1) return near;
  const wide = findCardInView(grey, width, height, { maxTilt: CARD_PHOTO_READER.photoMaxTilt });
  if (!near) return wide;
  return wide && Boolean(wide.sideways) === Boolean(near.sideways) ? wide : near;
}

/**
 * The card the camera's finder found in a whole photo (findCardInView's answer), cut out with
 * the camera's own margin and turned straight by its slant (Nov 28 2026). A sideways card stays
 * sideways here; it is then read both ways up like any other.
 */
function straightenedCard(image, width, height, view) {
  const whole = { x: 0, y: 0, width, height };
  const cut = captureRect({ padded: whole, frame: whole, card: view });
  const scale = Math.min(1, CARD_PHOTO_READER.uprightMaxSide / Math.max(cut.width, cut.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(cut.width * scale));
  canvas.height = Math.max(1, Math.round(cut.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw fail("unsupported");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.translate(canvas.width / 2, canvas.height / 2);
  context.scale(scale, scale);
  context.rotate((-(cut.tilt || 0) * Math.PI) / 180);
  context.drawImage(image, -(cut.x + cut.width / 2), -(cut.y + cut.height / 2));
  return canvas;
}

// Copies the card out of the photo, turned upright (rotate is 0, 90, -90 or 180 degrees).
function uprightCard(image, card, rotate, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(card.w, card.h));
  const w = Math.max(1, Math.round(card.w * scale)), h = Math.max(1, Math.round(card.h * scale));
  const canvas = document.createElement("canvas");
  const quarter = Math.abs(rotate) === 90;
  canvas.width = quarter ? h : w;
  canvas.height = quarter ? w : h;
  const context = canvas.getContext("2d");
  if (!context) throw fail("unsupported");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((rotate * Math.PI) / 180);
  context.drawImage(image, card.x, card.y, card.w, card.h, -w / 2, -h / 2, w, h);
  return canvas;
}

/**
 * Locate the card, then return the crops to read. Exported for the evaluation script.
 * framed: the photo came from the card-shaped camera frame, so the whole image is the card.
 */
/**
 * Pure: the part of a jammed scan that is still a picture (Nov 26 2026, owner's scan
 * H-1058). A sheet-fed scanner that jams keeps scanning the same line, so the file
 * comes out several cards long and most of it is that one line repeated. Rows of a
 * smear barely differ from the row above; rows of a real picture do. Returns the
 * longest stretch of real rows as { top, bottom } fractions of the height, or null
 * when the picture is not smeared. grey is one byte per pixel of a small copy.
 */
export function findUnsmearedSpan(grey, width, height) {
  if (!grey || height < 40 || width < 8) return null;
  const change = new Float32Array(height);
  for (let y = 1; y < height; y += 1) {
    let sum = 0;
    for (let x = 0, at = y * width; x < width; x += 1, at += 1) sum += Math.abs(grey[at] - grey[at - width]);
    change[y] = sum / width;
  }
  const reach = 8;
  const live = new Uint8Array(height);
  for (let y = 0; y < height; y += 1) {
    let sum = 0, count = 0;
    for (let k = Math.max(1, y - reach); k <= Math.min(height - 1, y + reach); k += 1) { sum += change[k]; count += 1; }
    live[y] = count && sum / count > 1.8 ? 1 : 0;
  }
  // The longest stretch of real rows; a plain band inside the card (up to 5% of the height) does not end it.
  const bridge = Math.round(height * 0.05);
  let best = null, start = -1, lastLive = -1;
  for (let y = 0; y <= height; y += 1) {
    const isLive = y < height && live[y] === 1;
    if (isLive) { if (start < 0) start = y; lastLive = y; }
    if (start >= 0 && (y === height || (!isLive && y - lastLive > bridge))) {
      if (!best || lastLive - start > best.end - best.start) best = { start, end: lastLive };
      start = -1;
    }
  }
  if (!best) return null;
  const length = best.end - best.start + 1;
  if (length < height * 0.08 || length > height * 0.85) return null;
  return { top: best.start / height, bottom: (best.end + 1) / height };
}

export async function prepareCardCrops(file, { framed = false, staged = false } = {}) {
  const image = await decode(file);
  const width = image.width || image.naturalWidth;
  const height = image.height || image.naturalHeight;
  if (!width || !height || width * height > 40_000_000) throw fail("image_dimensions");
  // Find the card on a small thumbnail.
  // Nov 29 2026 (speeds): a framed camera picture of normal shape is not looked at here, so it
  // gets no thumbnail (one full-size draw and read-back less per card).
  const tall = height > width * 2.6;
  const thumbWidth = 160, thumbHeight = Math.max(20, Math.round((height / width) * 160));
  let grey = null;
  if (tall || !framed) {
    const thumb = crop(image, 0, 0, width, height, thumbWidth, false);
    const context = thumb.getContext("2d", { willReadFrequently: true });
    const pixels = context.getImageData(0, 0, thumb.width, thumb.height).data;
    grey = new Uint8Array(thumb.width * thumb.height);
    for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) grey[p] = (pixels[i] * 299 + pixels[i + 1] * 587 + pixels[i + 2] * 114) / 1000;
    thumb.width = 0;
  }
  // A picture more than two and a half cards long is a jammed scan: only the part that
  // is still a picture is kept, and it is read as loose text both ways up.
  const jam = tall ? findUnsmearedSpan(grey, thumbWidth, thumbHeight) : null;
  const found = framed || jam ? null : findCardBounds(grey, thumbWidth, thumbHeight);
  // Nov 28 2026 (owner's photos: one card lying on a mat, often sideways and turned 2 to 21
  // degrees; 16 of 63 read nothing): the straight-on finder misses a turned card. The camera's
  // finder looks along turned lines too. The card it finds is cut out and turned straight, then
  // read as a card that fills the picture. Photos the straight-on finder handles are unchanged.
  const lying = framed || jam || found ? null : findLyingCard(grey, thumbWidth, thumbHeight);
  // A slightly tilted card has slanted edges; keep a small margin so the name is not cut off.
  const pad = 0.015;
  const box = jam ? { x: 0, y: jam.top, w: 1, h: jam.bottom - jam.top } : found ? { x: Math.max(0, found.x - pad), y: Math.max(0, found.y - pad), w: Math.min(1, found.w + pad * 2), h: Math.min(1, found.h + pad * 2) } : { x: 0, y: 0, w: 1, h: 1 };
  const source = lying ? straightenedCard(image, width, height, lying) : image;
  const card = lying ? { x: 0, y: 0, w: source.width, h: source.height } : { x: box.x * width, y: box.y * height, w: box.w * width, h: box.h * height };
  const [nameTop, nameBottom] = CARD_PHOTO_READER.nameBand;
  const [numTop, numBottom] = CARD_PHOTO_READER.numberBand;
  // A card lying sideways is read both ways up; the reads that agree win.
  const sideways = Boolean(found?.sideways || lying?.sideways);
  const turns = sideways ? [90, -90] : [0];
  // Nov 24 2026: reads come in two stages. Stage 1 is the name strip and the two
  // number corners, which usually give both the name and the number. The slower
  // reads (wide name, whole number strip, whole card) are stage 2 and only run
  // when stage 1 was not enough. A sideways card is read both ways in one stage.
  // Nov 25 2026 (owner: "it is so slow"): crops are cut and contrast-stretched
  // only when their stage is read, so a card that stage 1 settles never pays for
  // the wide name, number strip and whole-card crops. Upright copies are kept
  // until release() so stage 2 can still be cut from them.
  const entries = [];
  const canvases = [];
  const S = CARD_PHOTO_READER;
  if (jam) {
    // What is left of the card has no top or bottom to measure from, so there are no
    // name and number strips: the whole piece is read, and again turned around.
    const piece = uprightCard(image, card, 0, S.uprightMaxSide);
    const pw = piece.width, ph = piece.height;
    const scale = Math.min(1, 1800 / Math.max(pw, ph));
    let pieceTurned = null;
    const turnedPiece = () => {
      if (!pieceTurned) { pieceTurned = turnAround(piece); canvases.push(pieceTurned); }
      return pieceTurned;
    };
    entries.push(
      { key: "full", psm: "11", stage: 1, make: () => crop(piece, 0, 0, pw, ph, Math.round(pw * scale), true) },
      { key: "fullFlip", psm: "11", stage: 1, make: () => crop(turnedPiece(), 0, 0, pw, ph, Math.round(pw * scale), true) },
      // A card that jammed went through crooked, so its lines are tilted. Read as a page
      // (the reader then follows each line's own slant), cut patch by patch.
      { key: "fullPage", psm: "3", threshold: LOCAL_THRESHOLD, stage: 1, make: () => crop(piece, 0, 0, pw, ph, Math.round(pw * scale), true) },
      { key: "fullPageFlip", psm: "3", threshold: LOCAL_THRESHOLD, stage: 1, make: () => crop(turnedPiece(), 0, 0, pw, ph, Math.round(pw * scale), true) },
    );
    canvases.push(piece);
  }
  // Dec 13 2026 (5 of 120 of the owner's scans were upside down): turnOver() makes every crop
  // come from the card turned around, so a card held upside down gets the same reads as any other.
  let turnedOver = false;
  const uprights = [];
  for (const [index, turn] of (jam ? [] : turns).entries()) {
    const upright = uprightCard(source, card, turn, S.uprightMaxSide);
    const cw = upright.width, ch = upright.height;
    uprights.push(upright);
    let turned = null;
    const flipped = () => {
      if (!turned) { turned = turnAround(upright); canvases.push(turned); }
      return turned;
    };
    const face = () => (turnedOver ? flipped() : upright);
    const otherWay = () => (turnedOver ? upright : flipped());
    const later = sideways ? 1 : 2;
    entries.push(
      { key: `name${index}`, psm: "6", stage: 1, make: () => crop(face(), 0, ch * nameTop, cw, ch * (nameBottom - nameTop), S.stripWidth, true) },
      // A taller second look at the top of the card, for tilted cards and tall name bars.
      { key: `nameWide${index}`, psm: "11", stage: later, make: () => crop(face(), 0, 0, cw, ch * 0.24, S.stripWidth, true) },
      // Dec 6 2026: the strip as scattered words is the best single read of the number (56 of 120
      // phone-like photos), so the card the right way up reads it in the first look.
      { key: `number${index}`, psm: "11", stage: index === 0 ? 1 : later, make: () => crop(face(), 0, ch * numTop, cw, ch * (numBottom - numTop), S.stripWidth, true) },
      // Nov 25 2026 (owner's 63 test photos): the text model's own black-and-white
      // cut is one level for the whole strip, and a shaded name bar or bright border
      // can wipe out the name. Stage 3 reads the strips again with a cut that adapts
      // to each patch (Sauvola); it only runs when the first reads found no real name.
      { key: `nameSharp${index}`, psm: "6", threshold: LOCAL_THRESHOLD, stage: 3, make: () => crop(face(), 0, ch * nameTop, cw, ch * (nameBottom - nameTop), S.sharpWidth, true) },
      { key: `nameWideSharp${index}`, psm: "11", threshold: LOCAL_THRESHOLD, stage: 3, make: () => crop(face(), 0, 0, cw, ch * 0.24, S.sharpWidth, true) },
      { key: `numberSharp${index}`, psm: "11", threshold: LOCAL_THRESHOLD, stage: 3, make: () => crop(face(), 0, ch * numTop, cw, ch * (numBottom - numTop), S.sharpWidth, true) },
      // Nov 26 2026 (owner's reverse holo scans): dark print on a dark, patterned foil
      // card. The same strips again with only the darkest print kept (see enhanceForText).
      { key: `nameInk${index}`, psm: "6", stage: 3, make: () => crop(face(), 0, ch * nameTop, cw, ch * (nameBottom - nameTop), S.stripWidth, "ink") },
      { key: `nameWideInk${index}`, psm: "11", stage: 3, make: () => crop(face(), 0, 0, cw, ch * 0.24, S.sharpWidth, "ink") },
    );
    if (index === 0) {
      // Nov 23 2026: the number is tiny and sits in a corner (bottom left on Scarlet &
      // Violet and later, bottom right on older cards). Each corner is read enlarged, with
      // only the characters a card number can have.
      // Dec 6 2026 (120 of the owner's scans drawn as phone photos): read as one line, the
      // corners gave 1 number in 120, because a corner also holds the artist's line and the
      // set mark. Read as scattered words they gave 42, and the whole strip read as a block
      // of lines 42 more in part different cards. With the strip as words (number0) the three
      // reads vote (voteCardNumbers): 77 right and 5 wrong, against 79 right for the old
      // first, second and third looks together.
      const cornerTop = ch * 0.875, cornerHeight = ch * 0.115;
      entries.push(
        { key: "numberLeft0", psm: "11", whitelist: NUMBER_CHARACTERS, stage: 1, make: () => crop(face(), 0, cornerTop, cw * 0.5, cornerHeight, S.cornerWidth, true) },
        { key: "numberRight0", psm: "11", whitelist: NUMBER_CHARACTERS, stage: 1, make: () => crop(face(), cw * 0.5, cornerTop, cw * 0.5, cornerHeight, S.cornerWidth, true) },
        { key: "numberBlock0", psm: "6", whitelist: NUMBER_CHARACTERS, stage: 1, make: () => crop(face(), 0, cornerTop, cw, cornerHeight, S.numberBlockWidth, true) },
        // The bottom strip as free text: the copyright year and part of a hidden number are clues.
        { key: "numberInk0", psm: "11", stage: 3, make: () => crop(face(), 0, ch * numTop, cw, ch * (numBottom - numTop), S.stripWidth, "ink") },
        // The bottom band as lines of text, cut patch by patch: on foil cards this is
        // the read that most often gets the whole number ("128/198").
        { key: "numberLines0", psm: "6", threshold: LOCAL_THRESHOLD, stage: 3, make: () => crop(face(), 0, ch * (1 - nameBottom), cw, ch * (nameBottom - nameTop), S.stripWidth, true) },
      );
      // Nov 25 2026 (owner's 63 test photos): a card held upside down reads as
      // gibberish. Stage 3 reads the name strip and number corners of the card
      // turned around; it only runs when the first reads found no real card name.
      if (!sideways) {
        entries.push(
          { key: "nameFlip", psm: "6", threshold: LOCAL_THRESHOLD, stage: 3, make: () => crop(otherWay(), 0, ch * nameTop, cw, ch * (nameBottom - nameTop), S.stripWidth, true) },
          { key: "numberLeftFlip", psm: "11", whitelist: NUMBER_CHARACTERS, stage: 3, make: () => crop(otherWay(), 0, cornerTop, cw * 0.5, cornerHeight, S.cornerWidth, true) },
          { key: "numberRightFlip", psm: "11", whitelist: NUMBER_CHARACTERS, stage: 3, make: () => crop(otherWay(), cw * 0.5, cornerTop, cw * 0.5, cornerHeight, S.cornerWidth, true) },
          { key: "nameInkFlip", psm: "6", stage: 3, make: () => crop(otherWay(), 0, ch * nameTop, cw, ch * (nameBottom - nameTop), S.stripWidth, "ink") },
          // Stage 4 runs only for a card that turned out to be upside down, or that still
          // has no name: the whole card and its bottom band the right way up, for the
          // year, HP, attack names and number pieces that tell printings apart.
          { key: "fullFlip", psm: "11", stage: 4, make: () => crop(otherWay(), 0, 0, cw, ch, Math.round(cw * Math.min(1, S.fullMaxSide / Math.max(cw, ch))), true) },
          { key: "numberLinesFlip", psm: "6", threshold: LOCAL_THRESHOLD, stage: 4, make: () => crop(otherWay(), 0, ch * (1 - nameBottom), cw, ch * (nameBottom - nameTop), S.stripWidth, true) },
        );
      }
      // No clear card edge: the card may be small in a wide shot, so read the whole photo larger.
      const fullSide = found || lying || framed ? S.fullMaxSide : 2400;
      const fullScale = Math.min(1, fullSide / Math.max(cw, ch));
      entries.push({ key: "full", psm: "11", stage: later, make: () => crop(face(), 0, 0, cw, ch, Math.round(cw * fullScale), true) });
    }
    canvases.push(upright);
  }
  // The upright copies are made; the straightened cut-out is not needed again.
  if (source !== image) { source.width = 0; source.height = 0; }
  image.close?.();
  let released = false;
  const encode = async (stage, only = null) => {
    const images = [];
    for (const entry of entries) {
      if (entry.stage !== stage || released || (only && !only(entry.key))) continue;
      const canvas = entry.make();
      try {
        if (canvas.width) images.push({ key: entry.key, psm: entry.psm, ...(entry.whitelist ? { whitelist: entry.whitelist } : {}), ...(entry.threshold ? { threshold: entry.threshold } : {}), image: await toPng(canvas) });
      } finally { canvas.width = 0; canvas.height = 0; }
    }
    return images;
  };
  const release = () => { released = true; for (const canvas of canvases) { canvas.width = 0; canvas.height = 0; } };
  const firstLook = (only = null) => encode(1, only);
  const turnOver = jam || sideways ? null : () => { turnedOver = !turnedOver; };
  // The corners for the number reader: the card as it was found, or the other way up.
  const numberCorners = (otherWayUp = false) => {
    if (released || !uprights.length) return [];
    return sideways ? numberCornersOf(uprights[otherWayUp ? 1 : 0], false) : numberCornersOf(uprights[0], otherWayUp);
  };
  const lastTry = (only = null) => encode(3, only);
  const flipTry = () => encode(4);
  const meta = { foundCard: Boolean(found) || Boolean(lying) || framed || Boolean(jam), sideways, partial: Boolean(jam) };
  if (!staged) {
    try { return { images: [...await encode(1), ...await encode(2)], ...meta }; } finally { release(); }
  }
  // Staged: stage-2 crops are only cut and encoded if more() is called; release() frees the card copies.
  return { images: await encode(1), more: () => encode(2), firstLook, turnOver, numberCorners, lastTry, flipTry, release, ...meta };
}

/** The two bottom corners of an upright card, or of the card turned around, as the number reader wants them. */
function numberCornersOf(card, turned) {
  const { corners, rows: [top, bottom], cardHeight } = CARD_NUMBER_NET;
  return corners.map(([left, right]) => {
    const width = Math.round((right - left) * card.width * (cardHeight / card.height)), height = Math.round((bottom - top) * cardHeight);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.imageSmoothingQuality = "high";
    if (turned) { context.translate(width, height); context.rotate(Math.PI); }
    context.drawImage(card, (turned ? 1 - right : left) * card.width, (turned ? 1 - bottom : top) * card.height, (right - left) * card.width, (bottom - top) * card.height, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    canvas.width = 0;
    canvas.height = 0;
    return { data, width, height };
  }).filter(Boolean);
}

/** A copy of the upright card turned 180 degrees. */
function turnAround(source) {
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext("2d");
  if (!context) throw fail("unsupported");
  context.translate(canvas.width, canvas.height);
  context.rotate(Math.PI);
  context.drawImage(source, 0, 0);
  return canvas;
}

/** Stage 1 is enough when it found a number and a name that looks like a real word. */
export function stageOneIsEnough(parsed) {
  if (parsed?.certainty !== "name-and-number") return false;
  const letters = String(parsed.name || "").replace(/[^A-Za-zÀ-ž]/g, "");
  return letters.length >= 4 && /^[A-ZÀ-Ž]/.test(parsed.name) && !/^[A-Z]+$/.test(letters.slice(0, 5));
}

// Printed card names for correcting misreads (about 24 KB compressed), loaded once
// on the first card scan. Without it the reader still works, uncorrected.
let cardNameIndex = null;
function loadCardNameIndex() {
  cardNameIndex ||= Promise.all([import("../data/generated/cardNames.json"), import("./cardNameSnap.mjs")])
    .then(([names, snap]) => snap.createNameIndex(names.default || names))
    .catch(() => { cardNameIndex = null; return null; });
  return cardNameIndex;
}

// The species for each Pokédex number (about 5 KB compressed), for cards whose name bar
// cannot be read but whose Pokédex line can. Without it the reader still works.
let dexNameList = null;
function loadDexNames() {
  dexNameList ||= import("../data/pokedexNames.json")
    .then((names) => (Array.isArray(names.default || names) ? names.default || names : null))
    .catch(() => { dexNameList = null; return null; });
  return dexNameList;
}

export async function readCardPhoto(file, { signal, onProgress, timeoutMs = readers.size ? CARD_PHOTO_READER.cardTimeoutMs : CARD_PHOTO_READER.cardColdTimeoutMs, workerUrl, framed = false, debug = false } = {}) {
  const invalid = validateProductPhotoFile(file);
  if (invalid) return result("invalid", "file_invalid", invalid);
  if (signal?.aborted) return result("cancelled", "cancelled", "Reading stopped. You can type the card name and number below.");
  if (typeof window === "undefined" || typeof Worker !== "function" || typeof document === "undefined" || typeof WebAssembly !== "object") {
    return result("unsupported", "unsupported", "This device cannot read cards automatically. Type the card name and number below.");
  }
  let job, timer, stopped = false, outOfTime = false, rejectStop, prepared = null;
  const interrupted = new Promise((_, reject) => { rejectStop = reject; });
  const stop = (code) => { stopped = true; job?.cancel(code); rejectStop(fail(code)); };
  const abort = () => stop("cancelled");
  const progress = (label, value = null) => { if (!stopped) try { onProgress?.({ label, progress: Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null }); } catch { /* presentation only */ } };
  signal?.addEventListener("abort", abort, { once: true });
  // Dec 13 2026: a card that runs out of time used to lose everything already read from it (23 of
  // 120 cards on a busy computer, most with a name and number in hand). Now the reading stops
  // there and the card keeps what it has; only a card with nothing read is given up.
  timer = setTimeout(() => {
    outOfTime = true;
    timer = setTimeout(() => stop("timeout"), CARD_PHOTO_READER.wrapUpMs);
    job?.cancel("timeout");
  }, Math.min(180_000, Math.max(1, timeoutMs)));
  try {
    return await Promise.race([interrupted, (async () => {
      progress("Finding the card in your photo…");
      prepared = await prepareCardCrops(file, { framed, staged: true });
      const { foundCard } = prepared;
      if (stopped) { prepared.release(); throw fail("cancelled"); }
      progress("Loading the private card reader…");
      let byKey = {};
      const read = async (images, label, start, span) => {
        if (outOfTime) return;
        let readsDone = 0;
        const count = images.length;
        job = recognizeImages(images, {
          workerUrl,
          onProgress: (data) => {
            if (stopped || data.status !== "recognizing text") return;
            if (data.progress >= 1) readsDone += 1;
            progress(`${label} (${Math.min(count, readsDone + 1)} of ${count})…`, start + span * ((readsDone + Number(data.progress || 0)) / count));
          },
        });
        let response;
        try { response = await job.promise; } catch (error) { if (outOfTime && !stopped) return; throw error; }
        for (const entry of response.texts || []) byKey[entry.key] = String(entry.text || "");
      };
      let nameIndex = null;
      // The reads of the card's bottom, best first; the number most of them agree on wins.
      const corners = () => [byKey.numberLeft0, byKey.numberRight0].filter(Boolean).join("\n");
      const firstNumberReads = () => [corners(), byKey.numberBlock0, byKey.number0, byKey.number1];
      // Dec 13 2026: the number reader looks at the same corners in its own worker while the text
      // reader works, and again with the card turned around when it saw no plain number. It never
      // saw a number on the wrong end of a card in 360 tries, so it also says which way up the card is.
      const look = { up: [], turned: [] };
      let heldUpsideDown = false;
      const lookForNumber = async () => {
        look.up = await readCardNumbers(prepared.numberCorners?.(false));
        if (!stopped && !numberIsPlain(look.up[0])) look.turned = await readCardNumbers(prepared.numberCorners?.(true));
      };
      const turnedIsPlain = () => numberIsPlain(look.turned[0]) && !numberIsPlain(look.up[0]);
      const seenNumbers = () => (heldUpsideDown || (prepared.sideways && turnedIsPlain()) ? look.turned : look.up);
      const parse = () => parseCardPhotoText({ nameIndex, nameText: byKey.name0, extraNameTexts: [byKey.nameWide0, byKey.name1, byKey.nameWide1].filter(Boolean), numberReads: firstNumberReads(), seenNumbers: seenNumbers(), fullText: byKey.full });
      const namesReady = loadCardNameIndex();
      const dexReady = loadDexNames();
      const numberSeen = lookForNumber().catch(() => {});
      await read(prepared.images, "Reading the card", 0, 0.5);
      // Nearly always done by now; a slow phone does not wait long for it.
      await Promise.race([numberSeen, new Promise((resolve) => { setTimeout(resolve, 1500); })]);
      nameIndex = await namesReady;
      const dexNames = await dexReady;
      let parsed = parse();
      // A real card name (short names like "Dan" are too easy to get from noise to trust).
      const trusted = (name) => isKnownCardName(name, nameIndex) && String(name).replace(/[^A-Za-zÀ-ž]/g, "").length >= 5 && !/^pok[eé]mon$/i.test(name);
      // Dec 13 2026: upside down, the first look reads neither a name nor a number (115 of 115
      // cards turned over; 18 of 115 the right way up). Two reads of the card turned around then
      // say which way up it is. If that gives a name or a number, the rest is read that way, like
      // any other card: before, only the last looks tried it (names 58% against 88% the right
      // way up, numbers 33% against 78%).
      const readsLikeACard = (found) => Boolean(found.number) || (trusted(found.name) && !isGenericCardWord(found.name));
      // Turned around, a short name has to be there letter for letter: glare on a Ralts lying
      // sideways read "EER eta", which the name list corrects to "Geeta".
      const plain = (value) => String(value || "").toLowerCase().replace(/[^a-zà-ž]/g, "");
      const surelyACard = (found) => readsLikeACard(found) && (Boolean(found.number) || plain(found.name).length >= 8 || plain(byKey.name0).includes(plain(found.name)));
      if (nameIndex && prepared.turnOver && (turnedIsPlain() || !readsLikeACard(parsed))) {
        if (stopped) throw fail("cancelled");
        const firstWay = byKey;
        const twoReads = (key) => key === "name0" || key === "number0";
        byKey = {};
        prepared.turnOver();
        heldUpsideDown = true;
        await read(await prepared.firstLook(twoReads), "Checking which way up it is", 0.4, 0.1);
        if (stopped) throw fail("cancelled");
        if (surelyACard(parse())) {
          await read(await prepared.firstLook((key) => !twoReads(key)), "Reading the card", 0.45, 0.05);
          parsed = parse();
          // What the first way up read is the other way up now: kept for the number pieces it may hold.
          for (const [key, value] of Object.entries(firstWay)) byKey[`${key}Flip`] = value;
        } else {
          prepared.turnOver();
          heldUpsideDown = false;
          byKey = firstWay;
        }
      }
      if (!outOfTime && !stageOneIsEnough(parsed)) {
        if (stopped) throw fail("cancelled");
        const more = await prepared.more();
        if (stopped) throw fail("cancelled");
        if (more.length) {
          await read(more, "Taking a closer look", 0.5, 0.5);
          parsed = parse();
        }
      }
      // Still no real card name: read the strips again with the adaptive cut, and
      // the card turned around in case it is upside down. A new read is kept only
      // when it gives a real card name (see trusted).
      const nameKnown = () => isKnownCardName(parsed.name, nameIndex) && !isGenericCardWord(parsed.name);
      let upsideDown = false;
      let lookedAgain = false;
      if (!outOfTime && nameIndex && prepared.lastTry && (!nameKnown() || !parsed.number)) {
        if (stopped) throw fail("cancelled");
        // Nov 26 2026: a name that two reads already agree on is settled; only the number
        // is missing, so only the number reads are made (and the bottom band turned
        // around, where a number sometimes reads upside down). Everything else in the
        // last look is for finding a name, and costs about two seconds a card.
        const settledName = nameKnown() && trusted(parsed.name) && (parsed.nameAgreement || 0) >= 2;
        const last = await prepared.lastTry(settledName ? (key) => /^number(?:Sharp|Lines)/.test(key) || key === "nameFlip" : heldUpsideDown ? (key) => !/Flip$/.test(key) : null);
        if (stopped) throw fail("cancelled");
        if (last.length) {
          await read(last, "Taking one more look", 0.9, 0.1);
          lookedAgain = true;
          const everyNumber = [...firstNumberReads(), byKey.numberSharp0, byKey.numberSharp1, byKey.numberInk0, byKey.numberLines0];
          // Nov 26 2026: every upright read of the name is weighed together, so the name
          // that several reads agree on wins over one stray word read from the pattern
          // ("Ether" for a foil Golurk). The turned-around reads are weighed the same way.
          const sharpNames = [byKey.nameSharp0, byKey.nameWideSharp0, byKey.nameSharp1, byKey.nameWideSharp1, byKey.nameInk0, byKey.nameWideInk0, byKey.nameInk1, byKey.nameWideInk1].filter(Boolean);
          const together = parseCardPhotoText({ nameIndex, nameText: sharpNames[0] || "", extraNameTexts: [...sharpNames.slice(1), byKey.name0, byKey.nameWide0, byKey.name1, byKey.nameWide1].filter(Boolean), numberReads: everyNumber, seenNumbers: seenNumbers(), fullText: byKey.full });
          const flippedRead = parseCardPhotoText({ nameIndex, nameText: byKey.nameFlip, extraNameTexts: [byKey.nameInkFlip].filter(Boolean), numberText: [byKey.numberLeftFlip, byKey.numberRightFlip].filter(Boolean).join("\n") });
          const withEveryNumber = () => parseCardPhotoText({ nameIndex, nameText: byKey.name0, extraNameTexts: [byKey.nameWide0, byKey.name1, byKey.nameWide1].filter(Boolean), numberReads: everyNumber, seenNumbers: seenNumbers(), fullText: byKey.full });
          // Dec 13 2026: a dozen reads of noise will give some name ("Roxie" for an upside-down
          // Carbink, "Amaura" for a Delcatty). A name that only one of them gave loses to one read
          // letter for letter in the two reads made the other way up.
          const otherWayUp = trusted(flippedRead.name) && (together.nameAgreement || 0) < 2
            && [byKey.nameFlip, byKey.nameInkFlip].some((text) => plain(text).includes(plain(flippedRead.name)));
          if (trusted(together.name) && !otherWayUp) parsed = together;
          else if (trusted(flippedRead.name)) { parsed = flippedRead; upsideDown = true; }
          else if (nameKnown()) { const again = withEveryNumber(); if (again.number && isKnownCardName(again.name, nameIndex)) parsed = again; }
          else if (!parsed.number && together.number && together.certainty !== "name-only") parsed = withEveryNumber();
        }
      }
      // Stage 4: the card is upside down. Read it turned around for its clues.
      if (!outOfTime && nameIndex && lookedAgain && prepared.flipTry && !prepared.partial && upsideDown) {
        if (stopped) throw fail("cancelled");
        const turned = await prepared.flipTry();
        if (stopped) throw fail("cancelled");
        if (turned.length) await read(turned, "Taking one more look", 0.95, 0.05);
      }
      // Nov 26 2026: the clues that tell printings apart when the number is hidden (year,
      // HP, "Evolves from", pieces of the number, names in the card's text), worked out
      // from the reads made the way up the card really is. A number seen in the reads
      // made the other way up is upside down there and is turned back.
      const textOf = (wanted) => Object.entries(byKey).filter(([key, text]) => text && wanted(key)).map(([, text]) => text).join("\n");
      const isTurned = (key) => /Flip$/.test(key);
      const cluesFor = (turned) => findCardClues(textOf((key) => isTurned(key) === turned), {
        nameIndex,
        dexNames,
        nameStripText: textOf((key) => /^name/.test(key) && isTurned(key) === turned),
        numberStripText: textOf((key) => /^number/.test(key) && isTurned(key) === turned),
        turnedText: textOf((key) => /^name/.test(key) && isTurned(key) !== turned),
        bodyText: textOf((key) => !/^name/.test(key) && isTurned(key) === turned),
        readName: nameKnown() ? parsed.name : "",
      });
      let clues = cluesFor(upsideDown);
      if (nameIndex && !upsideDown && byKey.fullFlip && (prepared.partial || !nameKnown())) {
        // No name either way up: the way up that reads like a card (a year, HP, card names) is the right one.
        const weight = (found) => found.namesInText.length * 2 + (found.years.length ? 2 : 0) + (found.hp ? 1 : 0) + (found.evolvesFrom ? 2 : 0) + (found.species ? 3 : 0);
        const other = cluesFor(true);
        if (weight(other) > weight(clues)) { clues = other; upsideDown = true; }
      }
      // Every number the number reader thought possible, for the catalog match (pickCardByClues).
      const possible = upsideDown ? [] : seenNumbers();
      if (possible.length) clues = { ...clues, numbersSeen: possible.filter((entry) => entry.sure >= 0.01).map((entry) => [entry.number, Math.round(entry.sure * 100) / 100]) };
      const lettersIn = (value) => String(value || "").toLowerCase().replace(/[^a-zà-ž]/g, "");
      let nameSource = "name-bar";
      // Nov 26 2026 (dark foil cards): the name bar gave no real name, but the Pokédex line
      // under the picture was read ("NO. 0300 Kitten Pokémon" is Skitty). The species is the
      // name to search by; the catalog match then settles which card of that species it is.
      // On a piece of a jammed scan the Pokédex line also outranks a name taken from loose text.
      if (clues.species && (!nameKnown() || (prepared.partial && !lettersIn(parsed.name).includes(lettersIn(clues.species))))) {
        const numberKept = parsed.certainty === "name-and-number" || parsed.certainty === "number-only" ? parsed.number : "";
        parsed = { ...parsed, name: clues.species, number: numberKept, query: [clues.species, numberKept].filter(Boolean).join(" "), certainty: numberKept ? "name-and-number" : "name-only" };
        nameSource = "dex-line";
      }
      // The name bar gave no real name, but the card's own text names it ("...except any
      // Abomasnow", "Galarian Slowpoke eat the seeds"). On a whole card the name bar must
      // at least start the same way; a piece of a jammed scan has no name bar to ask.
      // A piece whose own name was read is left alone: its text also names the card it
      // evolves from (a jammed Electivire came back as "Electabuzz").
      if (nameIndex && clues.namesInText.length && !nameKnown()) {
        const strips = textOf((key) => /^name/.test(key) && isTurned(key) === upsideDown).toLowerCase();
        // A name bar that already holds the whole name and more ("Ethan's Pikachu") is the fuller name: kept.
        const fromText = clues.namesInText.find((candidate) => {
          const first = candidate.split(" ")[0].toLowerCase();
          if (prepared.partial) return true;
          return first.length >= 5 && strips.includes(first) && !lettersIn(parsed.name).includes(lettersIn(candidate));
        });
        if (fromText) {
          const numberKept = parsed.certainty === "name-and-number" || parsed.certainty === "number-only" ? parsed.number : "";
          parsed = { ...parsed, name: fromText, number: numberKept, query: [fromText, numberKept].filter(Boolean).join(" "), certainty: numberKept ? "name-and-number" : "name-only" };
          nameSource = "card-text";
        }
      }
      // Nov 27 2026 (owner's slab photos): a graded slab held up to the card camera. Its label
      // sits where a card's name bar would be, so the label is what was read there. The label
      // says the card's name and number better than the card behind the plastic does, and the
      // grader, grade and certificate besides (findSlabInCardText: a raw card never has a label).
      // The reads of the top of the picture go first line by line (psm 6), then the wide ones.
      const topKeys = Object.keys(byKey).filter((key) => /^name/.test(key) && !isTurned(key)).sort((a, b) => Number(/Wide/.test(a)) - Number(/Wide/.test(b)));
      const slab = upsideDown ? null : findSlabInCardText(topKeys.map((key) => byKey[key]).join("\n"), { nameIndex });
      if (slab && (slab.name || slab.number)) {
        // The card's own full number ("151/131") says more than the label's "#151".
        const ownNumber = (parsed.certainty === "name-and-number" || parsed.certainty === "number-only") && parsed.number.includes("/") ? parsed.number : "";
        const name = slab.name || (nameKnown() ? parsed.name : "");
        const number = ownNumber || slab.number;
        parsed = { ...parsed, name, number, query: [name, number].filter(Boolean).join(" "), certainty: name && number ? "name-and-number" : name ? "name-only" : number ? "number-only" : "none" };
        nameSource = "slab-label";
      }
      const graded = slab ? { gradingCompany: slab.gradingCompany, grade: slab.grade, certificationNumber: slab.certificationNumber } : null;
      const gradedWords = graded ? [graded.gradingCompany, graded.grade].filter(Boolean).join(" ") || "graded" : "";
      const message = graded
        ? `Read a graded slab (${gradedWords}). Check the card, grade and certificate number, then review the matches.`
        : parsed.certainty === "name-and-number"
        ? "Found a name and card number. Check them, then review the matches."
        : parsed.certainty === "number-only"
          ? "Found the card number but not the name. Add the name if you can, then review the matches."
          : parsed.certainty === "name-only"
            ? "Found the name but not the card number. Add the number from the bottom of the card for an exact match."
            : "Could not read this card. Try a closer, straight-on photo in good light, or type the name and number.";
      // A stray word is not worth keeping: the scanner tries that card once more instead.
      if (outOfTime && !readsLikeACard(parsed)) throw fail("timeout");
      const everything = textOf((key) => isTurned(key) === upsideDown);
      return { ...parsed, clues, nameSource, nameKnown: nameKnown() || nameSource === "dex-line" || Boolean(slab?.name), gradedSlab: graded, upsideDown: upsideDown !== heldUpsideDown, text: everything.slice(0, 6000), ...(debug ? { reads: { ...byKey }, numberLook: look } : {}), status: parsed.certainty === "none" ? "low_confidence" : "complete", code: "card_read", foundCard, message, query: parsed.query.slice(0, PRODUCT_PHOTO_LIMITS.maxQueryLength) };
    })()]);
  } catch (error) {
    const code = error?.code || "ocr_failed";
    if (debug) console.warn("card reader:", error?.stack || error);
    if (code === "cancelled") return result("cancelled", code, "Reading stopped. You can type the card name and number below.");
    if (code === "timeout") return result("timeout", code, "Reading took too long. Try a closer photo, or type the card name and number.");
    if (code === "image_dimensions") return result("invalid", code, "This photo is too large to read on a phone. Choose a smaller photo or type the details.");
    if (code === "invalid_image") return result("invalid", code, "This image could not be opened. Choose a JPG, PNG or WebP photo.");
    if (code === "unsupported") return result("unsupported", code, "This device cannot read cards automatically. Type the card name and number below.");
    return result("failed", code, "The card could not be read automatically. Type the card name and number below.");
  } finally {
    prepared?.release?.();
    stopped = true;
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

/**
 * Graded slab (Nov 17 2026): reads the label at the top of the slab for the
 * grading company, grade, cert number and the card's name and number.
 * framed: the photo is the slab-shaped camera frame, so the label is the top
 * part; otherwise the whole photo is read larger.
 */
export async function readSlabPhoto(file, { signal, onProgress, timeoutMs = CARD_PHOTO_READER.timeoutMs, workerUrl, framed = false } = {}) {
  const invalid = validateProductPhotoFile(file);
  if (invalid) return result("invalid", "file_invalid", invalid);
  if (signal?.aborted) return result("cancelled", "cancelled", "Reading stopped. You can type the slab details below.");
  if (typeof window === "undefined" || typeof Worker !== "function" || typeof document === "undefined") return result("unsupported", "unsupported", "This device cannot read slabs automatically. Type the details below.");
  let job, timer, rejectStop;
  const interrupted = new Promise((_, reject) => { rejectStop = reject; });
  const stop = (code) => { job?.cancel(code); rejectStop(fail(code)); };
  const abort = () => stop("cancelled");
  signal?.addEventListener("abort", abort, { once: true });
  timer = setTimeout(() => stop("timeout"), Math.min(180_000, Math.max(1, timeoutMs)));
  try {
    return await Promise.race([interrupted, (async () => {
      onProgress?.({ label: "Finding the slab label…", progress: null });
      const image = await decode(file);
      const width = image.width || image.naturalWidth, height = image.height || image.naturalHeight;
      if (!width || !height || width * height > 40_000_000) throw fail("image_dimensions");
      const labelHeight = framed ? height * 0.3 : height;
      const label = crop(image, 0, 0, width, labelHeight, 1800, true);
      const whole = crop(image, 0, 0, width, height, Math.min(2400, width), true);
      image.close?.();
      const images = [
        { key: "label6", psm: "6", image: await toPng(label) },
        { key: "label11", psm: "11", image: await toPng(label) },
        { key: "whole", psm: "11", image: await toPng(whole) },
      ];
      label.width = 0; whole.width = 0;
      onProgress?.({ label: "Reading the label…", progress: null });
      job = recognizeImages(images, { workerUrl });
      const response = await job.promise;
      const byKey = Object.fromEntries((response.texts || []).map((entry) => [entry.key, String(entry.text || "")]));
      const slab = parseSlabLabel([byKey.label6, byKey.label11, byKey.whole].filter(Boolean).join("\n"));
      const found = [slab.gradingCompany && "grader", slab.grade && "grade", slab.certificationNumber && "cert number", (slab.name || slab.number) && "card"].filter(Boolean);
      const message = found.length >= 3 ? "Read the " + found.join(", ") + ". Check each one, then review the matches."
        : found.length ? "Read the " + found.join(" and ") + ". Type anything missing from the label."
          : "Could not read this label. Hold the slab straight with the label at the top of the frame, avoid glare, or type the details.";
      const suggestions = [slab.number && { type: "card-number", value: slab.number, label: "Card number" }, slab.name && { type: "text", value: slab.name, label: "Card name" }].filter(Boolean);
      return { ...slab, slab: true, status: found.length ? "complete" : "low_confidence", code: "slab_read", message, suggestions };
    })()]);
  } catch (error) {
    const code = error?.code || "ocr_failed";
    if (code === "cancelled") return result("cancelled", code, "Reading stopped. You can type the slab details below.");
    if (code === "timeout") return result("timeout", code, "Reading took too long. Try a closer photo of the label.");
    return result("failed", code, "The slab label could not be read automatically. Type the details below.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

/**
 * Receipts (Nov 17 2026): reads a receipt photo on this device and returns its
 * lines as text for the receipt review screen. The person checks every line
 * before anything is saved; the photo never leaves the device for reading.
 */
export async function readReceiptPhoto(file, { signal, onProgress, timeoutMs = CARD_PHOTO_READER.timeoutMs, workerUrl } = {}) {
  const invalid = validateProductPhotoFile(file);
  if (invalid) return result("invalid", "file_invalid", invalid);
  if (signal?.aborted) return result("cancelled", "cancelled", "Reading stopped. Type the receipt lines below.");
  if (typeof window === "undefined" || typeof Worker !== "function" || typeof document === "undefined") return result("unsupported", "unsupported", "This device cannot read receipts automatically. Type the lines below.");
  let job, timer, rejectStop;
  const interrupted = new Promise((_, reject) => { rejectStop = reject; });
  const stop = (code) => { job?.cancel(code); rejectStop(fail(code)); };
  const abort = () => stop("cancelled");
  signal?.addEventListener("abort", abort, { once: true });
  timer = setTimeout(() => stop("timeout"), Math.min(180_000, Math.max(1, timeoutMs)));
  try {
    return await Promise.race([interrupted, (async () => {
      onProgress?.({ label: "Preparing the receipt…", progress: null });
      const image = await decode(file);
      const width = image.width || image.naturalWidth, height = image.height || image.naturalHeight;
      if (!width || !height || width * height > 40_000_000) throw fail("image_dimensions");
      // Long receipts stay tall; the width is what makes the print readable.
      const page = crop(image, 0, 0, width, height, Math.min(1800, Math.max(width, 1200)), true);
      image.close?.();
      const images = [{ key: "receipt", psm: "6", image: await toPng(page) }];
      page.width = 0;
      onProgress?.({ label: "Reading the receipt…", progress: null });
      job = recognizeImages(images, { workerUrl });
      const response = await job.promise;
      const text = String(response.texts?.[0]?.text || "")
        .split(/\r?\n/).map((line) => line.replace(/\s+/g, " ").trim()).filter((line) => line.length >= 2).join("\n").slice(0, 20_000);
      const priced = text.split("\n").filter((line) => /\d+[.,]\d{2}\b/.test(line)).length;
      return {
        status: priced ? "complete" : "low_confidence",
        code: "receipt_read",
        text,
        message: priced ? `Read ${priced} priced line${priced === 1 ? "" : "s"}. Check them below before reviewing.` : "Could not find prices on this receipt. Flatten it, fill the frame and avoid shadows, or type the lines.",
      };
    })()]);
  } catch (error) {
    const code = error?.code || "ocr_failed";
    if (code === "cancelled") return result("cancelled", code, "Reading stopped. Type the receipt lines below.");
    if (code === "timeout") return result("timeout", code, "Reading took too long. Try a closer photo, or type the lines.");
    return result("failed", code, "The receipt could not be read automatically. Type the lines below.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
