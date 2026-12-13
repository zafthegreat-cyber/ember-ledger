// Sales saved without what the item cost (Dec 13 2026, seller review).
//
// A sale keeps the cost it was saved with. Until Dec 13 2026 the cost typed in the Add sheet was not
// read, so those sales were saved with a cost of $0 and a profit that is too high. This lists them
// for the person to check. Pure and read-only: a sale changes only when they press a button.
import { calculateSaleResults } from '../features/flipScout/calculations.js';
import { suggestedInventorySaleCogsMajorUnits } from '../features/flipScout/exactInventoryCost.js';
import { hasAppliedReturns } from '../features/manualLifecycles/returnLedger.js';

const cents = value => Math.round(value * 100) / 100;
const counted = sale => !['draft', 'cancelled'].includes(String(sale.status || '').trim().toLowerCase());

/** A typed "0" is an answer ("it cost me nothing") and is saved as text; a missing cost is a number 0 or blank. */
export function saleCostIsMissing(sale = {}) {
  const value = sale.allocatedCostOfGoodsSold;
  return value === undefined || value === null || value === '' || value === 0;
}

export function saleWithCost(sale = {}, cost) {
  const { _recordOrigin, ...record } = sale;
  const next = { ...record, allocatedCostOfGoodsSold: cost };
  const result = calculateSaleResults(next);
  return { ...next, netProceeds: result.netProceeds, realizedProfit: result.realizedProfit, realizedRoi: result.realizedRoi };
}

/**
 * The saved sales with no cost whose item now has one, with what would change. Sales from the old
 * Business page, owner-confirmed stock and sales with a return keep their own cost records.
 */
export function salesToReviewCost(sales = [], inventory = []) {
  const items = new Map(inventory.map(item => [String(item.id), item]));
  return sales.flatMap(sale => {
    if (sale._recordOrigin === 'legacy' || !counted(sale) || !saleCostIsMissing(sale)) return [];
    if (sale.costAuthority === 'INTEGER_MINOR_UNITS' || sale.returnApplications?.length || sale.returnSaleAllocation) return [];
    const item = items.get(String(sale.inventoryItemId));
    if (!item || item.provenanceManaged === true || hasAppliedReturns(item.id, sales)) return [];
    const cost = cents(suggestedInventorySaleCogsMajorUnits(item, sales, Number(sale.quantitySold), sale.id));
    if (!(cost > 0)) return [];
    const before = calculateSaleResults(sale).realizedProfit;
    return [{ sale, item, cost, profitBefore: cents(before), profitAfter: cents(before - cost) }];
  });
}
