// The year-end file, Dec 13 2026: it read only the records saved on the old Business page, so a
// sale recorded under Sell came out as $0. Every record counts once now, whichever page saved it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildSalesExportRows, buildTaxRecordExportRows, summarizeSalesRecords } from "../src/utils/businessTaxRecords.js";
import { buildBusinessYearEnd, businessYearRecords, businessYearRecordsFromStorage, joinRecords, stockAfterSales, yearsWithRecords } from "../src/utils/yearEndRecords.mjs";
import { businessExpenseTotal, profitByMonth } from "../src/utils/salesHistory.mjs";
import { readSellRecords } from "../src/utils/sellStock.mjs";
import { calculateSaleResults } from "../src/features/flipScout/calculations.js";
import { FLIP_SCOUT_STORAGE_KEY } from "../src/features/flipScout/constants.js";

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
// Saved the way today's sale form saves it: the totals are worked out and kept with the sale.
const sellSale = (fields) => {
  const sale = { quantitySold: 1, status: "Completed", saleDate: "2026-12-13", salesChannel: "eBay", ...fields };
  const results = calculateSaleResults(sale);
  return { ...sale, netProceeds: results.netProceeds, realizedProfit: results.realizedProfit };
};
const card = { id: "card-1", name: "Charizard ex", quantity: 3, unitCost: 10, ownedItemPurpose: "FOR_RESALE", createdAt: "2026-02-01T12:00:00.000Z" };
const olderSale = { id: "old-1", itemId: "gone", itemName: "Old Booster Box", platform: "Local", saleDate: "2026-03-02", quantitySold: 1, grossSale: 50, finalSalePrice: 50, platformFees: 5, costBasis: 20, itemCost: 20, netProfit: 25, estimatedProfitLoss: 25 };
const sell = {
  sales: [sellSale({ id: "sale-1", inventoryItemId: "card-1", grossSalePrice: "30", shippingChargedToBuyer: "5", sellingFees: "4", paymentFees: "1", actualOutboundShipping: "3", packaging: "1", allocatedCostOfGoodsSold: 10 })],
  expenses: [{ id: "exp-1", date: "2026-12-01", category: "Supplies", merchant: "Target", description: "Sleeves", amount: "25", businessPercentage: "100", receiptReference: "R-1" }],
  mileage: [{ id: "trip-1", date: "2026-12-02", startLocation: "Home", destination: "Card show", purpose: "Card show", miles: "12.5" }],
};
const older = {
  sales: [olderSale],
  expenses: [{ id: "old-exp", date: "2026-03-01", vendor: "USPS", category: "Shipping", amount: 12 }],
  mileage: [{ id: "old-trip", date: "2026-03-03", businessMiles: 10, mileageValue: 7.25, driver: "Sam", purpose: "Shipping" }],
  inventory: [card],
};
const yearEnd = (sellRecords = sell, olderRecords = older, year = "2026") => buildBusinessYearEnd(businessYearRecordsFromStorage(sellRecords, olderRecords), { year });
const row = (rows, section, label) => rows.find((entry) => entry.section === section && entry.label === label);

test("sales, expenses and trips from both pages are in the file", () => {
  const summary = yearEnd();
  assert.equal(summary.sales.count, 2);
  assert.equal(summary.sales.revenue, 85, "30 + 5 shipping the buyer paid, and the older 50");
  assert.equal(summary.sales.profit, 41, "16 from the new sale and 25 from the older one");
  assert.equal(summary.expenses.count, 2);
  assert.equal(summary.expenses.total, 37);
  assert.equal(summary.expenses.missingReceiptCount, 1, "a typed receipt number counts as a receipt");
  assert.deepEqual(summary.expenses.vendorGroups.map((group) => group.vendorName).sort(), ["Target", "USPS"]);
  assert.equal(summary.mileage.tripCount, 2);
  assert.equal(summary.mileage.totalMiles, 22.5);
});

test("a record that is in both lists is counted once", () => {
  const twice = { ...older, sales: [olderSale, { ...sell.sales[0] }], expenses: [...older.expenses, { ...sell.expenses[0] }], mileage: [...older.mileage, { ...sell.mileage[0] }] };
  const summary = yearEnd(sell, twice);
  assert.equal(summary.sales.count, 2);
  assert.equal(summary.expenses.total, 37);
  assert.equal(summary.mileage.totalMiles, 22.5);
  // Records with no id can't be matched, so none is dropped.
  assert.equal(joinRecords([{ amount: 1 }], [{ amount: 2 }, { amount: 2 }]).length, 3);
});

test("the steps in the file go from revenue to profit", () => {
  const rows = buildTaxRecordExportRows(yearEnd());
  const value = (label) => row(rows, "Sales", label).value;
  const costs = ["Cost of items sold", "Selling and payment fees", "Shipping you paid", "Packing and other selling costs", "Discounts and refunds"];
  assert.equal(value("Sales revenue") - costs.reduce((sum, label) => sum + value(label), 0), value("Profit from sales with a known cost"));
  assert.equal(value("Shipping buyers paid you"), 5);
  assert.equal(row(rows, "Expenses", "Total expenses").value, 37);
});

test("a sale with no known cost is listed on its own and left out of the profit", () => {
  const unknown = sellSale({ id: "sale-2", inventoryItemId: "card-9", title: "Pikachu promo", grossSalePrice: "40", sellingFees: "4", allocatedCostOfGoodsSold: 0 });
  const free = sellSale({ id: "sale-3", inventoryItemId: "card-8", title: "Gift card", grossSalePrice: "6", allocatedCostOfGoodsSold: "0" });
  const summary = yearEnd({ ...sell, sales: [...sell.sales, unknown, free] });
  assert.equal(summary.sales.count, 4);
  assert.equal(summary.sales.salesWithoutCost, 1, "a typed 0 means it was free");
  assert.equal(summary.sales.profit, 47);
  const rows = buildTaxRecordExportRows(summary);
  assert.deepEqual([row(rows, "Sales", "Sales with no saved cost").value, row(rows, "Sales", "Sales with no saved cost").count], [36, 1]);
  assert.equal(row(rows, "Sale with no saved cost", "Pikachu promo").value, 36);
  assert.match(row(rows, "Sales", "Sales revenue").notes, /without 1 sale\(s\) that have no saved cost/);
  const records = businessYearRecordsFromStorage({ sales: [unknown] }, {}).sales;
  assert.equal(summarizeSalesRecords(records).estimatedProfitLoss, 0);
  assert.deepEqual([buildSalesExportRows(records)[0].costBasis, buildSalesExportRows(records)[0].estimatedProfitLoss], ["Not recorded", "Not known"]);
  // The same for a sale from the old page.
  const olderUnknown = { ...olderSale, id: "old-2", costBasis: 0, itemCost: 0, netProfit: 45, estimatedProfitLoss: 45 };
  assert.equal(yearEnd({}, { sales: [olderUnknown] }).sales.salesWithoutCost, 1);
});

test("drafts and cancelled sales are not sales, and refunded ones have their own line", () => {
  const sales = ["Draft", "Cancelled", "Refunded"].map((status, index) => sellSale({ id: `other-${index}`, inventoryItemId: "card-1", grossSalePrice: "20", allocatedCostOfGoodsSold: 5, status }));
  const summary = yearEnd({ ...sell, sales: [...sell.sales, ...sales] });
  assert.equal(summary.sales.count, 2);
  assert.deepEqual(summary.refundedSales, { count: 1, grossSales: 20 });
  assert.equal(row(buildTaxRecordExportRows(summary), "Sales", "Sales marked refunded").count, 1);
});

test("an inspected return gives the money and the stock back", () => {
  const returned = { ...sell.sales[0], returnApplications: [{ id: "return-1", saleId: "sale-1", sequence: 1, afterSaleCount: 1, appliedAt: "2026-12-13T12:00:00.000Z", quantity: 1, restockedQuantity: 1, refundMinor: 3500, refundReference: "R-9", cogsReversalMinor: 1000, unitIndexes: [0], disposition: "restock" }] };
  const records = businessYearRecords({ sales: [{ ...returned, _recordOrigin: "repository" }] });
  const [sale] = records.sales;
  assert.deepEqual([sale.grossSale, sale.discountsRefunds, sale.costBasis, sale.netProfit], [35, 35, 0, -9], "only the fees and shipping are lost");
  const rows = buildTaxRecordExportRows(buildBusinessYearEnd(records, { year: "2026" }));
  assert.equal(row(rows, "Sales", "Profit from sales with a known cost").value, -9);
  const other = { ...card, quantity: 1, allocatedItemCost: 10 };
  assert.equal(stockAfterSales([other], [returned])[0].quantity, 1);
  assert.equal(stockAfterSales([other], [returned])[0].unitCost, 10);
  // A damaged return history doesn't stop the file.
  const damaged = { ...returned, returnApplications: [{ ...returned.returnApplications[0], sequence: 7 }] };
  assert.deepEqual([stockAfterSales([other], [damaged])[0].quantity, stockAfterSales([other], [damaged])[0].unitCost], [1, 10]);
});

test("only the business part of an expense counts, and the file says so", () => {
  const summary = yearEnd({ expenses: [{ id: "exp-2", date: "2026-12-01", category: "Phone", merchant: "Carrier", amount: "80", businessPercentage: "50" }] }, {});
  assert.equal(summary.expenses.total, 40);
  assert.match(row(buildTaxRecordExportRows(summary), "Expenses", "Total expenses").notes, /1 part-business expense\(s\) count for the business part only/);
});

test("the Expenses tile, Profit by month and the file agree on a part-business expense", () => {
  const expenses = [
    { id: "exp-3", date: "2026-12-01", category: "Phone", merchant: "Carrier", amount: "80", businessPercentage: "50" },
    { id: "exp-4", date: "2026-11-01", category: "Supplies", merchant: "Target", amount: "25", businessPercentage: "100" },
    { id: "exp-5", date: "2026-11-02", category: "Personal", merchant: "Target", amount: "9", businessPercentage: "0" },
    { id: "exp-6", date: "2026-10-01", category: "Shipping", vendor: "USPS", amount: 12 },
  ];
  const tile = businessExpenseTotal(expenses);
  assert.equal(tile, 77, "40 + 25 + nothing + 12, where the full amounts are 126");
  assert.equal(profitByMonth({ expenses }).reduce((sum, month) => sum + month.expenses, 0), tile);
  assert.equal(yearEnd({ expenses }, {}).expenses.total, tile);
  assert.equal(businessExpenseTotal(), 0);
  const page = read("src/pages/EverydayWorkspaces.jsx");
  assert.match(page, /\{ label: "Expenses", value: money\(businessExpenseTotal\(allExpenses\)\) \}\]\} \/>\{profitNoticeBlock\}<MonthlyProfit/);
});

test("a trip saved with miles only gets no made-up dollar value", () => {
  const summary = yearEnd();
  assert.equal(summary.mileage.totalValue, 7.25);
  assert.equal(summary.mileage.tripsWithoutValue, 1);
  assert.match(row(buildTaxRecordExportRows(summary), "Mileage", "Business miles").notes, /1 trip\(s\) saved with miles only, no dollar value/);
});

test("sold cards are out of the stock count and its cost", () => {
  const records = businessYearRecordsFromStorage(sell, older);
  assert.equal(records.inventoryItems[0].quantity, 2);
  assert.deepEqual([records.stockOnHand.units, records.stockOnHand.cost], [2, 20]);
  const summary = buildBusinessYearEnd(records, { year: "2026" });
  assert.equal(summary.inventory.quantity, 2);
  assert.equal(summary.inventory.costBasis, 20);
  // A saved total is shared over the units it paid for, whatever is left of them.
  const lot = { id: "lot-1", quantity: 4, allocatedItemCost: 50, ownedItemPurpose: "FOR_RESALE" };
  const [left] = stockAfterSales([lot], [sellSale({ id: "s", inventoryItemId: "lot-1", quantitySold: 3, grossSalePrice: 60 })]);
  assert.deepEqual([left.quantity, left.unitCost], [1, 12.5]);
  const [none] = stockAfterSales([lot], [sellSale({ id: "s", inventoryItemId: "lot-1", quantitySold: 4, grossSalePrice: 60 })]);
  assert.equal(none.quantity, 0);
  // An item sent back to the seller is not stock, and a card kept in the collection never was.
  assert.equal(stockAfterSales([{ ...card, status: "Returned to seller" }], [])[0].quantity, 0);
  assert.equal(businessYearRecords({ inventory: [{ ...card, ownedItemPurpose: "PERSONAL_COLLECTION" }] }).inventoryItems.length, 0);
});

test("stock bought in another year is in its own line", () => {
  const rows = buildTaxRecordExportRows(yearEnd({}, { inventory: [{ ...card, createdAt: "2024-02-01T12:00:00.000Z" }] }));
  assert.equal(row(rows, "Inventory", "Cost basis").value, 0);
  const all = rows.find((entry) => /^All unsold stock on \d{4}-\d{2}-\d{2}$/.test(entry.label));
  assert.deepEqual([all.value, all.count], [30, 3]);
});

test("each year has its own records", () => {
  const records = businessYearRecordsFromStorage({ ...sell, sales: [...sell.sales, sellSale({ id: "sale-25", inventoryItemId: "card-1", grossSalePrice: "99", allocatedCostOfGoodsSold: 10, saleDate: "2025-06-01" })] }, older);
  assert.deepEqual(yearsWithRecords(records, new Date("2026-12-13T12:00:00")), ["2026", "2025"]);
  assert.equal(buildBusinessYearEnd(records, { year: "2025" }).sales.revenue, 99);
  assert.equal(buildBusinessYearEnd(records, { year: "2026" }).sales.revenue, 85);
});

test("making the file changes no saved record", () => {
  const before = JSON.stringify([sell, older]);
  buildTaxRecordExportRows(yearEnd());
  assert.equal(JSON.stringify([sell, older]), before);
});

test("a device with no readable Sell storage still gets the older records", () => {
  assert.deepEqual(readSellRecords({ getItem: () => { throw new Error("denied"); } }), {});
  assert.deepEqual(readSellRecords({ getItem: () => "not json" }), {});
  assert.deepEqual(readSellRecords({ getItem: (key) => (key === FLIP_SCOUT_STORAGE_KEY ? "[]" : null) }), {});
  assert.equal(yearEnd({}, older).sales.revenue, 50);
});

test("the app opens Sell's storage for these totals only for a seller on a Business page", () => {
  const app = read("src/App.jsx");
  assert.equal(app.split("readSellRecords()").length - 1, 1);
  assert.match(app, /commandDeskSellerAccess && activeForgeWorkspace && forgeTabActive && activeTab\n\s+\? businessYearRecordsFromStorage\(readSellRecords\(\)/);
  // The older lists are handed to the newer Business page unchanged: it joins Sell's records itself.
  assert.match(app, /<BusinessWorkspace[\s\S]{0,900}sales=\{workspaceSales\}\n\s+expenses=\{workspaceExpenses\}\n\s+mileage=\{workspaceMileageTrips\}/);
});
