// Whether a saved item is for sale or for keeping (Dec 13 2026, seller review).
//
// The account's inventory table has no column for an item's purpose, so a card moved to Sell went
// back to the collection on the next load. A moved item now keeps one plain line in its private
// notes, the way storage places and grades already do. Pure helpers; nothing here saves a record.
import { OWNED_ITEM_PURPOSES } from '../features/ownedItems/ownedItemPurpose.js';

const PREFIX = '[CODE3_PURPOSE_V1]';
const LINE = /^\[CODE3_PURPOSE_V1\] ([A-Z_]+)/;
// Notes written by a collection or wanted-card form. Such an item is never read as for sale by a guess.
const KEPT_NOTES = /\bvault status\s*:|\bdestination\s*:\s*(?:vault|wishlist)\b|\bsaved?\s+to\s+(?:vault|wishlist)\b|\bpersonal collection\b|\bwishlist item\b/i;
// A batch of scanned cards was filed by price, not put up for sale one by one, so it stays in the
// collection until its owner moves it.
const SCAN_BATCH = /\(scan import \d+, line \d+\)/i;
// What the selling forms save as an item's status. Collection and wanted cards are saved with
// their own names ("Personal Collection", "Sealed / Holding", "Wishlist"), never one of these.
const SELLING_STATUS = /^(?:in stock|ready to list|listed|needs photos|needs market check|preparing|partially sold|sold)$/i;

export function readLegacyPurpose(notes = '') {
  const value = String(notes ?? '').split(/\r?\n/).map(line => LINE.exec(line)?.[1]).filter(Boolean).at(-1);
  return value && Object.hasOwn(OWNED_ITEM_PURPOSES, value) ? value : '';
}

export function writeLegacyPurpose(notes = '', purpose = '') {
  // A receipt link is added to the end of the last line, so what follows the purpose is kept.
  const kept = String(notes ?? '').split(/\r?\n/).map(line => (line.startsWith(PREFIX) ? line.replace(LINE, '').replace(/^\s*\|\s*/, '') : line));
  const text = kept.join('\n').replace(/\n{2,}/g, '\n').replace(/^\n+|\n+$/g, '');
  return [text, Object.hasOwn(OWNED_ITEM_PURPOSES, purpose) ? `${PREFIX} ${purpose}` : ''].filter(Boolean).join('\n');
}

/** The notes as a person wrote them, for a place other people read (a listing's description). */
export function notesWithoutPurpose(notes = '') {
  return writeLegacyPurpose(notes, '');
}

/**
 * The purpose of an item read back from the account: the one it was given, else "for resale" when
 * a selling form saved it. Empty means "use the app's usual rule".
 */
export function savedItemPurpose({ status = '', notes = '' } = {}) {
  const saved = readLegacyPurpose(notes);
  if (saved) return saved;
  const text = String(notes ?? '');
  return SELLING_STATUS.test(String(status ?? '').trim()) && !KEPT_NOTES.test(text) && !SCAN_BATCH.test(text) ? OWNED_ITEM_PURPOSES.FOR_RESALE : '';
}

/**
 * Notes to save with a new item. An item for sale always carries the line; any other purpose only
 * when it would otherwise read back as for sale.
 */
export function notesWithItemPurpose(notes = '', { purpose = '', status = '' } = {}) {
  if (!Object.hasOwn(OWNED_ITEM_PURPOSES, purpose) || readLegacyPurpose(notes) === purpose) return notes;
  const forSale = purpose === OWNED_ITEM_PURPOSES.FOR_RESALE;
  return forSale || savedItemPurpose({ status, notes }) === OWNED_ITEM_PURPOSES.FOR_RESALE ? writeLegacyPurpose(notes, purpose) : notes;
}
