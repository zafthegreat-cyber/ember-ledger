// The pop-up over the Scan cards camera (Nov 29 2026). Owner: "rapid scan and scan multiple
// cards- little pop up telling you what cards scanned so you know it was successful...
// collectr and tcgplayer do something similar".
//
// One pop-up at a time, for the newest scan, in the band above the card guide. A new scan
// replaces it at once, so rapid scanning always shows the card just taken. It goes after
// about 3 seconds; a card whose price is still being found keeps it a little longer, so the
// price shows before it goes. The list below the camera still holds every card.
import { cardScanCopies, lastScanSummary } from "./cardScanRows.mjs";

export const SCAN_TOAST = { life: 3200, waitLife: 6500 };

/** Whether the pop-up should go at `now`. waiting: its card is still being matched. */
export function scanToastExpired(toast, now, waiting = false) {
  if (!toast) return true;
  return now - toast.at >= (waiting ? SCAN_TOAST.waitLife : SCAN_TOAST.life);
}

// The list matches a row with a name or clues and a number or clues (as matchCardScanRows does).
const matchable = (row) => Boolean((String(row.cardName || "").trim() || row.scanClues || String(row.cardNumber || "").includes("/")) && (String(row.cardNumber || "").trim() || row.scanClues));

/**
 * What the pop-up says.
 * toast: { kind, label?, title, detail? }; kind is
 *   "added": a card went into the list; its row (when found) gives the card, copies, set and price,
 *   "info":  nothing was added (the same card again, a slab already listed, trying once more),
 *   "warn":  the card could not be read.
 * row: the toast's row in the list, if there is one. money(value) formats a price.
 * Returns { tone, label, title, detail, price, waiting } or null. tone is "added", "check"
 * (added, but the person should check which card it is), "info" or "warn".
 */
export function scanToastView(toast, row = null, { money } = {}) {
  if (!toast) return null;
  if (toast.kind !== "added") {
    return { tone: toast.kind === "warn" ? "warn" : "info", label: toast.label || "", title: toast.title || "", detail: toast.detail || "", price: "", waiting: false };
  }
  if (!row) return { tone: "added", label: "Scanned", title: toast.title || "Card", detail: "Finding its price…", price: "", waiting: true };
  const summary = lastScanSummary(row, { canPick: true });
  const copies = cardScanCopies(row);
  const current = row.matchedFor === `${row.cardName}|${row.cardNumber}`;
  const settled = current && (row.matchState === "matched" || row.matchState === "review");
  const waiting = !settled && matchable(row);
  const value = summary.matched ? Number(row.matchedValue) || 0 : Number(summary.offer?.value) || 0;
  const detail = summary.matched
    ? summary.detail
    : summary.offer
      ? `Is this ${summary.offer.name || "your card"}? Tap Yes below`
      : waiting ? "Finding its price…" : "Check it in the list below";
  return {
    tone: summary.matched || waiting ? "added" : "check",
    label: copies > 1 ? `Another copy · ×${copies}` : "Scanned",
    title: summary.title || toast.title || "Card",
    detail,
    price: value > 0 && typeof money === "function" ? money(value) : "",
    waiting,
  };
}

/** A binder page's result in words: "Pikachu, Raichu, Mew and 6 more". */
export function scannedNamesText(rows = [], { show = 4 } = {}) {
  const names = (Array.isArray(rows) ? rows : []).map((row) => String(row?.cardName || "").trim() || "a card with no name read");
  if (!names.length) return "";
  const shown = names.slice(0, show);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}
