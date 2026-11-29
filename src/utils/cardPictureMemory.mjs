// Card picture memory (Nov 19 2026), option B of docs/CARD_IMAGE_RECOGNITION_PLAN.md.
// Only the user's own scans are fingerprinted, and only on this device. Each entry
// holds a picture print plus the catalog card the user confirmed for it. No
// photo is stored or sent anywhere.
//
// Nov 29 2026: the fingerprint is now the version 2 picture print (cardPicturePrint.mjs),
// which held up far better on camera-like photos of the owner's cards. Old 64-bit
// fingerprints cannot be compared with it, so they are left behind under the old key.
import { ART_BOX, differenceHash } from "./cardImageHash.mjs";
import { detectCardBorders } from "./cardCentering.mjs";
import { PICTURE_PRINT, isPicturePrint, picturePrintDistance, scanPrintDistance, scanPrintParts } from "./cardPicturePrint.mjs";

export const CARD_PICTURES_KEY = "code3.scanner.pictures.v2";
export const CARD_PICTURES_LIMIT = 600;

const validEntry = (entry) => entry && isPicturePrint(entry.hash) && entry.catalogItemId;

export function readCardPictures(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage?.getItem(CARD_PICTURES_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter(validEntry).slice(0, CARD_PICTURES_LIMIT) : [];
  } catch {
    return [];
  }
}

export function writeCardPictures(list, storage = globalThis.localStorage) {
  try { storage?.setItem(CARD_PICTURES_KEY, JSON.stringify((list || []).slice(0, CARD_PICTURES_LIMIT))); } catch { /* Storage is optional. */ }
}

/**
 * Adds a confirmed print. A scan's "print|turned print" keeps only the first part.
 * A near-identical print for the same card (PICTURE_PRINT.duplicate) is replaced
 * rather than repeated; up to 3 different photos of one card are kept so lighting
 * and angle vary. Newest first.
 */
export function rememberCardPicture(list = [], entry = {}) {
  const current = Array.isArray(list) ? list.filter(validEntry) : [];
  const hash = scanPrintParts(entry?.hash)[0] || "";
  if (!validEntry({ ...entry, hash })) return current;
  const id = String(entry.catalogItemId);
  const next = {
    hash,
    catalogItemId: id,
    name: String(entry.name || "").slice(0, 120),
    setName: String(entry.setName || "").slice(0, 80),
    cardNumber: String(entry.cardNumber || "").slice(0, 24),
    at: entry.at || new Date().toISOString(),
  };
  const sameCard = current.filter((row) => String(row.catalogItemId) === id);
  const nearDuplicate = sameCard.find((row) => picturePrintDistance(next.hash, row.hash) <= PICTURE_PRINT.duplicate);
  const others = current.filter((row) => !(nearDuplicate && row.hash === nearDuplicate.hash && String(row.catalogItemId) === id));
  const keptForCard = others.filter((row) => String(row.catalogItemId) === id).slice(0, 2);
  const rest = others.filter((row) => String(row.catalogItemId) !== id);
  return [next, ...keptForCard, ...rest].slice(0, CARD_PICTURES_LIMIT);
}

/**
 * Closest remembered cards for a scan's print, one row per card, closest first.
 * Each row carries its distance, and strong: true when it is close enough to count
 * as the same card (still only one of the scanner's signals, never the decision alone).
 */
export function matchCardPicture(hash, list = [], { limit = 3, maxDistance = PICTURE_PRINT.near } = {}) {
  if (!scanPrintParts(hash).length) return [];
  const near = (Array.isArray(list) ? list : []).filter(validEntry)
    .map((row) => ({ ...row, distance: scanPrintDistance(hash, row.hash) }))
    .filter((row) => row.distance <= maxDistance)
    .sort((a, b) => a.distance - b.distance);
  const seen = new Set();
  const out = [];
  for (const row of near) {
    const id = String(row.catalogItemId);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ ...row, strong: row.distance <= PICTURE_PRINT.strong });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Legacy (Nov 19 2026): the 64-bit art-box fingerprint of a grayscale card photo.
 * The app no longer uses it; kept for anything that still imports it.
 */
export function fingerprintCardGray(gray, width, height) {
  if (!gray?.length || width < 16 || height < 16) return "";
  const { outer } = detectCardBorders(gray, width, height);
  const cardW = outer.right - outer.left;
  const cardH = outer.bottom - outer.top;
  const useOuter = cardW > 0.5 && cardH > 0.5;
  const box = useOuter
    ? { left: outer.left + ART_BOX.left * cardW, top: outer.top + ART_BOX.top * cardH, width: ART_BOX.width * cardW, height: ART_BOX.height * cardH }
    : ART_BOX;
  return differenceHash(gray, width, height, box);
}
