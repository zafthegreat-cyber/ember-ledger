// One list of sales, whichever page saved them (Dec 13 2026, seller review).
//
// Sales recorded on the old Business page use other field names, so Sales history called them
// "Untitled record" and left them out of every total. They are translated for display only: the
// saved record is not changed, and it never takes stock a second time (the old page already did).
import { getSaleReportingProjection } from '../features/flipScout/selectors.js';

const filled = value => value !== undefined && value !== null && value !== '';
const first = (...values) => values.find(filled);

export function saleForDisplay(sale = {}) {
  if (sale._recordOrigin !== 'legacy' || filled(sale.grossSalePrice)) return sale;
  return {
    ...sale,
    title: first(sale.title, sale.itemName, ''),
    grossSalePrice: first(sale.grossSale, sale.finalSalePrice, ''),
    salesChannel: first(sale.salesChannel, sale.platform, ''),
    sellingFees: first(sale.sellingFees, sale.platformFees, ''),
    paymentFees: first(sale.paymentFees, sale.paymentProcessingFees, ''),
    actualOutboundShipping: first(sale.actualOutboundShipping, sale.shippingCost, ''),
    packaging: first(sale.packaging, sale.suppliesCost, ''),
    allocatedCostOfGoodsSold: first(sale.allocatedCostOfGoodsSold, sale.costBasis, sale.itemCost, ''),
    realizedProfit: first(sale.realizedProfit, sale.netProfit, sale.estimatedProfitLoss, 0),
    status: sale.status || 'Completed',
  };
}

const nameOf = record => record?.title || record?.name || record?.itemName || record?.cardName || record?.productName || '';

/** What was sold: the sale's own name, else its item's. */
export function saleItemName(sale = {}, itemFor = () => null) {
  return nameOf(sale) || nameOf(itemFor(sale.inventoryItemId)) || 'Item no longer saved';
}

export const isCompletedSale = sale => String(sale?.status || '').trim().toLowerCase() === 'completed';

/** This device's date, not the date in London: an evening sale belongs to today. */
export function localDay(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

const monthOf = value => (/^\d{4}-\d{2}/.exec(String(value || '')) || [''])[0];
const amount = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
const cents = value => Math.round(value * 100) / 100;

/** The business part of a saved expense. No percentage saved means all of it. */
export function businessPartOfExpense(expense = {}) {
  const share = filled(expense.businessPercentage) ? Math.min(100, Math.max(0, amount(expense.businessPercentage))) / 100 : 1;
  return amount(expense.amount) * share;
}

/** What the business spent, all time: the business part of each saved expense. */
export function businessExpenseTotal(expenses = []) {
  return cents(expenses.reduce((sum, expense) => sum + businessPartOfExpense(expense), 0));
}

/**
 * Money by month, newest first. Profit is what the sales made after their costs (`unknown` counts
 * the sales with no known cost, which have no profit yet and are left out); expenses are the
 * business part of each saved expense, and "after expenses" takes them off. Records with no date
 * are kept in their own row at the end.
 */
export function profitByMonth({ sales = [], expenses = [], state = {} } = {}) {
  const months = new Map();
  const row = date => {
    const key = monthOf(date);
    if (!months.has(key)) months.set(key, { month: key, sales: 0, unknown: 0, revenue: 0, profit: 0, expenses: 0 });
    return months.get(key);
  };
  for (const sale of sales.filter(isCompletedSale)) {
    const entry = row(sale.saleDate);
    entry.sales += 1;
    entry.revenue += amount(sale.grossSalePrice);
    const { costKnown, effectiveProfit } = getSaleReportingProjection(sale, state);
    if (costKnown) entry.profit += effectiveProfit; else entry.unknown += 1;
  }
  for (const expense of expenses) {
    const cost = businessPartOfExpense(expense);
    if (cost) row(expense.date || expense.expenseDate).expenses += cost;
  }
  return [...months.values()]
    .map(entry => ({ ...entry, revenue: cents(entry.revenue), profit: cents(entry.profit), expenses: cents(entry.expenses), net: cents(entry.profit - entry.expenses) }))
    .sort((left, right) => (left.month && right.month ? right.month.localeCompare(left.month) : left.month ? -1 : 1));
}

export function monthLabel(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) return 'No date';
  return new Date(`${month}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}
