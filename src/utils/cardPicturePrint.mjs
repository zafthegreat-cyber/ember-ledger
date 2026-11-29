// Card picture print, version 2 (Nov 29 2026). Replaces the 64-bit art-box difference
// hash for the picture memory (cardPictureMemory.mjs): only the user's own scans are
// printed, on their device, and no photo is kept.
//
// Measured on the owner's own scans (400 cards with two scanned copies; copy 2 drawn as
// a camera might see it: a few degrees of slant, shifted, lighter or darker, a little
// blur, glare on half): the true card was the closest of 400 for 80% (the old hash 41%),
// and 37% of re-scanned cards came within the "same card" line, where no card that was
// never scanned found a wrong one (old hash: 7% at a 1% wrong rate).
//
// What it is: the card edge is found first (detectCardBorders), then
//   - a perceptual hash of the whole card: 32 x 32 grey, DCT, the 12 x 12 lowest
//     frequencies without the first one, each above or below their median (143 bits);
//   - the colour layout: mean red, green and blue of a 4 x 6 grid over the card (72 bytes).
// Distance = share of differing bits + 2 x mean colour difference (0 = same picture).
import { detectCardBorders } from "./cardCentering.mjs";

export const PICTURE_PRINT = {
  version: "p2",
  // At or under this distance two prints are taken as the same card (counts as a signal).
  strong: 0.46,
  // Up to this distance a remembered card is offered, never filed on its own.
  near: 0.54,
  // Two prints this close of one card are the same photo: the newer replaces the older.
  duplicate: 0.15,
};

const N = 32, KEEP = 12, BITS = KEEP * KEEP - 1, GRID_W = 4, GRID_H = 6;
const WHOLE = { left: 0.04, top: 0.03, width: 0.92, height: 0.94 };
const COLOUR_BOX = { left: 0.05, top: 0.05, width: 0.9, height: 0.9 };
const PRINT_PATTERN = /^p2:[0-9a-f]{36}:[0-9a-f]{144}$/;

export const isPicturePrint = (value) => PRINT_PATTERN.test(String(value || ""));

function cardBox(gray, width, height) {
  const { outer } = detectCardBorders(gray, width, height);
  const w = outer.right - outer.left, h = outer.bottom - outer.top;
  return w > 0.5 && h > 0.5 ? { x: outer.left, y: outer.top, w, h } : { x: 0, y: 0, w: 1, h: 1 };
}

// Area average of `box` (fractions of the card) resampled to cols x rows.
function sample(plane, width, height, card, box, cols, rows) {
  const out = new Float64Array(cols * rows);
  const x0 = (card.x + box.left * card.w) * width, y0 = (card.y + box.top * card.h) * height;
  const cw = (box.width * card.w * width) / cols, ch = (box.height * card.h * height) / rows;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const xs = Math.floor(x0 + c * cw), xe = Math.max(xs + 1, Math.floor(x0 + (c + 1) * cw));
      const ys = Math.floor(y0 + r * ch), ye = Math.max(ys + 1, Math.floor(y0 + (r + 1) * ch));
      let sum = 0, count = 0;
      for (let y = Math.max(0, ys); y < Math.min(ye, height); y += 1) {
        for (let x = Math.max(0, xs); x < Math.min(xe, width); x += 1) { sum += plane[y * width + x]; count += 1; }
      }
      out[r * cols + c] = count ? sum / count : 0;
    }
  }
  return out;
}

let cosines = null;
function lowFrequencies(values) {
  if (!cosines) {
    cosines = new Float64Array(N * N);
    for (let k = 0; k < N; k += 1) for (let i = 0; i < N; i += 1) cosines[k * N + i] = Math.cos(((2 * i + 1) * k * Math.PI) / (2 * N));
  }
  const rowsDone = new Float64Array(N * KEEP);
  for (let y = 0; y < N; y += 1) {
    for (let l = 0; l < KEEP; l += 1) {
      let sum = 0;
      for (let x = 0; x < N; x += 1) sum += values[y * N + x] * cosines[l * N + x];
      rowsDone[y * KEEP + l] = sum;
    }
  }
  const out = [];
  for (let k = 0; k < KEEP; k += 1) {
    for (let l = 0; l < KEEP; l += 1) {
      if (!k && !l) continue;
      let sum = 0;
      for (let y = 0; y < N; y += 1) sum += rowsDone[y * KEEP + l] * cosines[k * N + y];
      out.push(sum);
    }
  }
  return out;
}

const hex2 = (value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");

/**
 * Print of an upright card photo from RGBA pixels (canvas ImageData.data).
 * turned: print the photo as if it were turned upside down.
 */
export function cardPicturePrint(rgba, width, height, { turned = false } = {}) {
  if (!rgba?.length || width < 16 || height < 16 || rgba.length < width * height * 4) return "";
  const size = width * height;
  const gray = new Uint8Array(size), red = new Uint8Array(size), green = new Uint8Array(size), blue = new Uint8Array(size);
  for (let index = 0; index < size; index += 1) {
    const pixel = (turned ? size - 1 - index : index) * 4;
    red[index] = rgba[pixel]; green[index] = rgba[pixel + 1]; blue[index] = rgba[pixel + 2];
    gray[index] = Math.round(rgba[pixel] * 0.299 + rgba[pixel + 1] * 0.587 + rgba[pixel + 2] * 0.114);
  }
  const card = cardBox(gray, width, height);
  const frequencies = lowFrequencies(sample(gray, width, height, card, WHOLE, N, N));
  const median = [...frequencies].sort((a, b) => a - b)[Math.floor(frequencies.length / 2)];
  let bitsHex = "";
  for (let start = 0; start < BITS + 1; start += 4) {
    let nibble = 0;
    for (let bit = start; bit < start + 4; bit += 1) nibble = (nibble << 1) | (bit < BITS && frequencies[bit] > median ? 1 : 0);
    bitsHex += nibble.toString(16);
  }
  let colourHex = "";
  for (const plane of [red, green, blue]) for (const value of sample(plane, width, height, card, COLOUR_BOX, GRID_W, GRID_H)) colourHex += hex2(value);
  return `${PICTURE_PRINT.version}:${bitsHex}:${colourHex}`;
}

const NIBBLE_BITS = Uint8Array.from({ length: 16 }, (_, value) => (value & 1) + ((value >> 1) & 1) + ((value >> 2) & 1) + ((value >> 3) & 1));

/** 0 for the same picture, about 0.7 to 0.9 for unrelated cards; 9 when either print is not valid. */
export function picturePrintDistance(a, b) {
  if (!isPicturePrint(a) || !isPicturePrint(b)) return 9;
  const [, bitsA, colourA] = a.split(":"), [, bitsB, colourB] = b.split(":");
  let differing = 0;
  for (let index = 0; index < bitsA.length; index += 1) differing += NIBBLE_BITS[Number.parseInt(bitsA[index], 16) ^ Number.parseInt(bitsB[index], 16)];
  let colour = 0;
  for (let index = 0; index < colourA.length; index += 2) colour += Math.abs(Number.parseInt(colourA.slice(index, index + 2), 16) - Number.parseInt(colourB.slice(index, index + 2), 16));
  return differing / BITS + 2 * (colour / (colourA.length / 2) / 255);
}

/**
 * A scan's print travels as "print|turned print", so a card shown upside down still
 * matches what was remembered. The first part is what gets remembered.
 */
export function scanPrintParts(value) {
  return String(value || "").split("|").filter(isPicturePrint).slice(0, 2);
}

export function scanPrintDistance(scan, remembered) {
  const parts = scanPrintParts(scan);
  return parts.length ? Math.min(...parts.map((part) => picturePrintDistance(part, remembered))) : 9;
}
