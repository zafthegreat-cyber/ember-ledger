// Units sold under Sell, counted off the stock they came from (Dec 13 2026, seller review).
//
// Sell's sales are kept in their own store and never change an item's saved quantity, so any page
// that adds up quantities has to take them off or it counts cards that already sold.
import { FLIP_SCOUT_STORAGE_KEY } from '../features/flipScout/constants.js';
import { returnedQuantity } from '../features/manualLifecycles/returnLedger.js';

const count = value => Math.max(0, Number(value) || 0);

/** Item id -> units sold. Drafts and cancelled sales take nothing; returned units come back. */
export function soldUnitsByItem(sales = []) {
  const sold = new Map();
  for (const sale of sales) {
    if (!sale?.inventoryItemId) continue;
    if (['draft', 'cancelled'].includes(String(sale.status || '').trim().toLowerCase())) continue;
    const id = String(sale.inventoryItemId);
    sold.set(id, (sold.get(id) || 0) + count(sale.quantitySold) - returnedQuantity(sale));
  }
  return sold;
}

/** Everything saved in Sell's storage, or nothing when this device has no readable copy. Reads only. */
export function readSellRecords(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem?.(FLIP_SCOUT_STORAGE_KEY) || '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

export function readSellSales(storage = globalThis.localStorage) {
  const { sales } = readSellRecords(storage);
  return Array.isArray(sales) ? sales : [];
}

export function unitsLeft(item, sold) {
  return Math.max(0, count(item?.quantity) - (sold.get(String(item?.id)) || 0));
}

/** `openedPage` is only there so a page change reads the sales again. */
export function unitsLeftAfterSellSales(items = [], openedPage = '', storage = undefined) {
  void openedPage;
  // Nothing to count for someone with no stock here, so their device's Sell records are never opened.
  if (!items.length) return 0;
  const sold = soldUnitsByItem(readSellSales(storage));
  return items.reduce((sum, item) => sum + unitsLeft(item, sold), 0);
}
