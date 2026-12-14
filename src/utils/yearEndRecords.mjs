// One set of business records for the year-end file, Payout Assist and the old Business totals
// (Dec 13 2026).
//
// Sales, expenses and trips saved with today's forms live in Sell's own storage. The older lists
// hold what was saved on the old Business page. The year-end file read only the older lists, so a
// new sale came out as $0. Here both are joined once and given the older field names, so every
// total is worked out from the same records. Pure and read-only: no saved record is changed.
import { availableInventoryCostMajorUnits } from '../features/flipScout/exactInventoryCost.js';
import { getSaleReportingProjection } from '../features/flipScout/selectors.js';
import { returnedQuantity } from '../features/manualLifecycles/returnLedger.js';
import { inferOwnedItemPurpose, OWNED_ITEM_PURPOSES } from '../features/ownedItems/ownedItemPurpose.js';
import { availableQuantity, recordQuantity, remainingStockCost, savedTotalCost } from './businessInventoryTotals.mjs';
import { buildYearEndTaxSummary, recordYear } from './businessTaxRecords.js';
import { businessPartOfExpense, isCompletedSale, localDay, saleForDisplay, saleItemName } from './salesHistory.mjs';
import { isReturnedToSeller } from './sellNotices.mjs';
import { soldUnitsByItem } from './sellStock.mjs';

const filled = value => value !== undefined && value !== null && value !== '';
const amount = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
const cents = value => Math.round(value * 100) / 100;

/** Both lists as one. A record that is in both (same id) is counted once, from Sell's storage. */
export function joinRecords(sell = [], older = []) {
  const seen = new Set(sell.filter(record => filled(record?.id)).map(record => String(record.id)));
  return [
    ...sell.map(record => ({ ...record, _recordOrigin: 'repository' })),
    ...older.filter(record => !filled(record?.id) || !seen.has(String(record.id))).map(record => ({ ...record, _recordOrigin: 'legacy' })),
  ];
}

function saleRecord(sale, state, itemFor) {
  const { costKnown, effectiveCogs, effectiveProfit, additionalRefund } = getSaleReportingProjection(saleForDisplay(sale), state);
  const unknown = costKnown ? {} : { costUnknown: true };
  if (sale._recordOrigin === 'legacy') {
    const { _recordOrigin, ...record } = sale;
    return { ...record, ...unknown };
  }
  return {
    id: sale.id,
    itemId: sale.inventoryItemId || '',
    itemName: saleItemName(sale, itemFor),
    platform: sale.salesChannel || '',
    saleDate: sale.saleDate || '',
    quantitySold: amount(sale.quantitySold),
    quantityReturned: returnedQuantity(sale),
    // What the buyer paid, with the shipping they were charged, as the older sales are saved.
    grossSale: cents(amount(sale.grossSalePrice) + amount(sale.shippingChargedToBuyer)),
    shippingCharged: amount(sale.shippingChargedToBuyer),
    platformFees: amount(sale.sellingFees),
    paymentProcessingFees: amount(sale.paymentFees),
    shippingCost: amount(sale.actualOutboundShipping),
    suppliesCost: cents(amount(sale.packaging) + amount(sale.otherCosts)),
    discountsRefunds: cents(amount(sale.discounts) + amount(sale.refunds) + additionalRefund),
    costBasis: cents(effectiveCogs),
    itemCost: cents(effectiveCogs),
    estimatedProfitLoss: cents(effectiveProfit),
    netProfit: cents(effectiveProfit),
    notes: sale.notes || '',
    saleStatus: 'Completed',
    createdAt: sale.saleDate ? `${sale.saleDate}T12:00:00.000Z` : sale.createdAt || '',
    updatedAt: sale.updatedAt || sale.createdAt || '',
    ...unknown,
  };
}

function expenseRecord({ _recordOrigin, ...expense }) {
  const part = businessPartOfExpense(expense);
  return { ...expense, vendor: expense.vendor || expense.store || expense.merchant || '', amount: cents(part), ...(cents(part) === cents(amount(expense.amount)) ? {} : { fullAmount: amount(expense.amount) }) };
}

function tripRecord({ _recordOrigin, ...trip }) {
  return { ...trip, businessMiles: amount(trip.businessMiles ?? trip.business_miles ?? trip.miles) };
}

// A return history that doesn't add up is refused by the exact count. The share of the saved cost
// still stands then, so one damaged record can't stop the whole file.
function exactCostLeft(item, sales, sold) {
  try {
    return availableInventoryCostMajorUnits(item, sales);
  } catch {
    return remainingStockCost(item, sold);
  }
}

/**
 * Items with the units still on hand and what one of them cost. A sold-out item stays in the list
 * with 0 units, because its receipt still matters at the end of the year.
 */
export function stockAfterSales(items = [], sales = []) {
  const sold = soldUnitsByItem(sales);
  const returned = new Set(sales.filter(sale => sale.returnApplications?.length).map(sale => String(sale.inventoryItemId)));
  return items.map(({ _recordOrigin, ...item }) => {
    const id = String(item.id);
    const left = isReturnedToSeller(item) ? 0 : availableQuantity(item, sold.get(id) || 0) ?? 1;
    const cost = left === 0 ? savedTotalCost(item)
      : item.provenanceManaged === true || returned.has(id) ? exactCostLeft(item, sales, sold.get(id) || 0)
        : remainingStockCost(item, sold.get(id) || 0);
    const units = left || recordQuantity(item) || 1;
    return { ...item, quantity: left, ...(cost === null ? {} : { unitCost: cost / units }) };
  });
}

const forResale = item => inferOwnedItemPurpose(item) === OWNED_ITEM_PURPOSES.FOR_RESALE;

/** `inventory` may hold every item; only the ones for sale are business stock. */
export function businessYearRecords({ sales = [], expenses = [], mileage = [], inventory = [], state = {}, isStock = forResale } = {}) {
  const items = new Map(inventory.map(item => [String(item.id), item]));
  const itemFor = id => items.get(String(id));
  const fromSell = sale => sale._recordOrigin !== 'legacy';
  const records = list => list.map(sale => saleRecord(sale, state, itemFor));
  const stock = stockAfterSales(inventory.filter(isStock), sales);
  const onHand = stock.filter(item => item.quantity > 0);
  return {
    // Drafts and cancelled sales are not sales. The older lists hold only finished ones.
    sales: records(sales.filter(sale => !fromSell(sale) || isCompletedSale(sale))),
    refundedSales: records(sales.filter(sale => fromSell(sale) && String(sale.status || '').trim().toLowerCase() === 'refunded')),
    expenses: expenses.map(expenseRecord),
    mileageTrips: mileage.map(tripRecord),
    inventoryItems: stock,
    stockOnHand: {
      asOf: localDay(),
      units: onHand.reduce((sum, item) => sum + item.quantity, 0),
      cost: cents(onHand.reduce((sum, item) => sum + item.quantity * amount(item.unitCost), 0)),
      withoutCost: onHand.filter(item => !(amount(item.unitCost) > 0)).length,
    },
  };
}

/** The same records for a page that only holds the older lists: `sell` is what Sell's storage holds. */
export function businessYearRecordsFromStorage(sell = {}, { sales = [], expenses = [], mileage = [], inventory = [], isOlderStock = () => false } = {}) {
  const saved = key => (Array.isArray(sell?.[key]) ? sell[key] : []);
  return businessYearRecords({
    sales: joinRecords(saved('sales'), sales),
    expenses: joinRecords(saved('expenses'), expenses),
    mileage: joinRecords(saved('mileage'), mileage),
    inventory: joinRecords(saved('inventory'), inventory),
    state: sell,
    isStock: item => forResale(item) || isOlderStock(item),
  });
}

/** The years that have a sale, an expense or a trip, newest first. This year is always there. */
export function yearsWithRecords(records = {}, now = new Date()) {
  const years = new Set([String(now.getFullYear())]);
  for (const record of [...(records.sales || []), ...(records.expenses || []), ...(records.mileageTrips || [])]) {
    const year = recordYear(record);
    if (/^\d{4}$/.test(year)) years.add(year);
  }
  return [...years].sort((left, right) => right.localeCompare(left));
}

export function buildBusinessYearEnd(records = {}, { year, vehicles = [] } = {}) {
  const summary = buildYearEndTaxSummary({ year, vehicles, sales: records.sales, expenses: records.expenses, mileageTrips: records.mileageTrips, inventoryItems: records.inventoryItems });
  const refunded = (records.refundedSales || []).filter(sale => recordYear(sale) === summary.year);
  // An expense that is only part business counts for that part; the file says how many there are.
  const partial = (records.expenses || []).filter(expense => expense.fullAmount !== undefined && recordYear(expense) === summary.year).length;
  return {
    ...summary,
    expenses: { ...summary.expenses, partialCount: partial },
    refundedSales: { count: refunded.length, grossSales: cents(refunded.reduce((sum, sale) => sum + sale.grossSale, 0)) },
    ...(records.stockOnHand ? { stockOnHand: records.stockOnHand } : {}),
  };
}
