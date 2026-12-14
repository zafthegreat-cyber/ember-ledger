// Seller review, Dec 13 2026: cost and profit, one list of sales, profit by month, what is for sale.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { projectedUnitValue, remainingStockCost, savedTotalCost, savedUnitCost } from "../src/utils/businessInventoryTotals.mjs";
import { suggestedInventorySaleCogsMajorUnits } from "../src/features/flipScout/exactInventoryCost.js";
import { saleCostIsMissing, saleCostUnknown, salesToReviewCost, saleWithCost } from "../src/utils/saleCostReview.mjs";
import { isCompletedSale, localDay, monthLabel, profitByMonth, saleForDisplay, saleItemName } from "../src/utils/salesHistory.mjs";
import { readSellSales, soldUnitsByItem, unitsLeft, unitsLeftAfterSellSales } from "../src/utils/sellStock.mjs";
import { notesWithItemPurpose, notesWithoutPurpose, readLegacyPurpose, savedItemPurpose, writeLegacyPurpose } from "../src/utils/legacyPurposeMetadata.mjs";
import { profitCostNotice } from "../src/utils/sellNotices.mjs";
import { FLIP_SCOUT_STORAGE_KEY } from "../src/features/flipScout/constants.js";
import { getDashboardSummary, getSaleReportingProjection } from "../src/features/flipScout/selectors.js";
import { calculateSaleResults } from "../src/features/flipScout/calculations.js";
import { routeStateFromPath } from "../src/utils/appRouteState.js";

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const card = { id: "card-1", name: "Charizard ex", quantity: 2, unitCost: 10, _recordOrigin: "legacy" };
const sale = { id: "sale-1", inventoryItemId: "card-1", quantitySold: 1, grossSalePrice: "30", sellingFees: "4", allocatedCostOfGoodsSold: 0, status: "Completed", saleDate: "2026-12-13" };

test("the cost typed when an item was added is the cost of its sale", () => {
  assert.equal(savedUnitCost(card), 10);
  assert.equal(savedTotalCost(card), 20);
  assert.equal(suggestedInventorySaleCogsMajorUnits(card, [], 1), 10);
  assert.equal(remainingStockCost(card, 1), 10);
  // 0 means "not recorded" on these items, so it is not a cost.
  assert.equal(savedTotalCost({ id: "x", quantity: 1, unitCost: 0 }), null);
  // Records that already carry a total keep it.
  assert.equal(savedTotalCost({ id: "y", quantity: 4, allocatedItemCost: 50, unitCost: 1 }), 50);
});

test("a $10 card sold for $30 with a $4 fee made $16, and a new cost counts from the next sale", () => {
  const profit = (item) => calculateSaleResults({ grossSalePrice: "30", sellingFees: "4", allocatedCostOfGoodsSold: suggestedInventorySaleCogsMajorUnits(item, [], 1) }).realizedProfit;
  assert.equal(profit(card), 16);
  assert.equal(profit({ ...card, unitCost: 12 }), 14);
});

test("a sale with no known cost has no profit, and totals leave it out", () => {
  const saved = { ...sale, netProceeds: 26, realizedProfit: 26 };
  assert.equal(saleCostUnknown(saved), true);
  assert.equal(getSaleReportingProjection(saved, {}).costKnown, false);
  // "It was free" and a cost are both answers.
  assert.equal(saleCostUnknown(saleWithCost(saved, "0")), false);
  assert.equal(saleCostUnknown(saleWithCost(saved, 10)), false);
  // Records that hold only the finished numbers: the profit shows a cost came off.
  assert.equal(saleCostUnknown({ netProceeds: 43, realizedProfit: 21 }), false);
  assert.equal(saleCostUnknown({ ...oldSale, costBasis: 0 }), true);
  assert.equal(saleCostUnknown(saleForDisplay(oldSale)), false);
  const known = { ...saleWithCost(saved, 10), id: "known" };
  const summary = getDashboardSummary({ sales: [saved, known], inventory: [], deals: [], purchases: [], expenses: [] });
  assert.deepEqual([summary.realizedProfit, summary.salesWithoutCost], [16, 1]);
  const [month] = profitByMonth({ sales: [saved, known] });
  assert.deepEqual([month.sales, month.unknown, month.revenue, month.profit], [2, 1, 60, 16]);
});

test("every place that shows a sale's profit says when its cost is not known", () => {
  assert.match(read("src/components/SaleFormFields.jsx"), /costUnknown\?'Not known'/);
  assert.match(read("src/components/SaleSavedReceipt.jsx"), /saleCostUnknown\(sale\)\?/);
  assert.match(read("src/components/MonthlyProfit.jsx"), /noProfitYet \? 'Not known'/);
  const page = read("src/pages/EverydayWorkspaces.jsx");
  assert.equal((page.match(/effectiveProfit\)/g) || []).length, 1, "only the helper that checks the cost may print a sale's profit");
  assert.match(read("src/features/workspaces/WorkspaceHomePage.jsx"), /view\.thisMonth\.unknown === view\.thisMonth\.sales \? "Not known"/);
});

test("the seller's own price comes before what an item is worth", () => {
  assert.equal(projectedUnitValue({ marketValue: 110, marketPrice: 110, salePrice: 125 }), 125);
  assert.equal(projectedUnitValue({ marketValue: 110, salePrice: 0 }), 110);
  assert.equal(projectedUnitValue({}), null);
});

test("sales saved with no cost are listed with the profit they should have had", () => {
  const [row, ...rest] = salesToReviewCost([sale], [card]);
  assert.equal(rest.length, 0);
  assert.deepEqual([row.cost, row.profitAfter], [10, 16]);
  const fixed = saleWithCost({ ...sale, _recordOrigin: "repository" }, row.cost);
  assert.equal(fixed.realizedProfit, 16);
  assert.equal(fixed._recordOrigin, undefined);
  assert.equal(salesToReviewCost([fixed], [card]).length, 0);
  // Listing them changes nothing.
  assert.equal(sale.allocatedCostOfGoodsSold, 0);
});

test("a typed 0 is an answer, and drafts, returns and old-page sales are left out", () => {
  assert.equal(saleCostIsMissing({ allocatedCostOfGoodsSold: "0" }), false);
  assert.equal(saleCostIsMissing({ allocatedCostOfGoodsSold: "" }), true);
  const left = (change, item = card) => salesToReviewCost([{ ...sale, ...change }], [item]).length;
  assert.equal(left({ allocatedCostOfGoodsSold: "0" }), 0);
  assert.equal(left({ status: "Draft" }), 0);
  assert.equal(left({ _recordOrigin: "legacy" }), 0);
  // An item with no cost, or one that is gone, is listed too: the person types the cost.
  assert.equal(salesToReviewCost([sale], [{ ...card, unitCost: 0 }])[0].cost, null);
  assert.equal(salesToReviewCost([sale], [])[0].cost, null);
  assert.equal(left({}, { ...card, provenanceManaged: true }), 0);
});

const oldSale = { id: "old-1", itemId: "card-1", itemName: "Eevee", platform: "eBay", saleDate: "2026-11-20", quantitySold: 1, grossSale: 9, costBasis: 1, platformFees: 1, shippingCost: 1, netProfit: 6, _recordOrigin: "legacy" };

test("a sale from the old page reads like any other and never takes stock twice", () => {
  const shown = saleForDisplay(oldSale);
  assert.deepEqual([shown.title, shown.grossSalePrice, shown.salesChannel, shown.realizedProfit, shown.status], ["Eevee", 9, "eBay", 6, "Completed"]);
  assert.equal(shown.inventoryItemId, undefined);
  assert.equal(isCompletedSale(shown), true);
  assert.equal(saleForDisplay(sale), sale);
});

test("a sale is named after its item, even when the item left the for-sale list", () => {
  assert.equal(saleItemName(sale, (id) => (id === "card-1" ? card : null)), "Charizard ex");
  assert.equal(saleItemName({ inventoryItemId: "gone" }, () => null), "Item no longer saved");
});

test("profit by month adds sales, takes off the business part of expenses, and puts undated records last", () => {
  const months = profitByMonth({
    sales: [saleWithCost(sale, 10), saleForDisplay(oldSale), { ...sale, id: "d", status: "Draft" }, saleWithCost({ ...sale, id: "n", saleDate: "" }, 10)],
    expenses: [{ amount: "20", date: "2026-12-02", businessPercentage: "50" }, { amount: 5, date: "2026-11-01" }],
  });
  assert.deepEqual(months.map((row) => row.month), ["2026-12", "2026-11", ""]);
  assert.deepEqual([months[0].sales, months[0].revenue, months[0].profit, months[0].expenses, months[0].net], [1, 30, 16, 10, 6]);
  assert.deepEqual([months[1].profit, months[1].expenses, months[1].net], [6, 5, 1]);
  assert.equal(monthLabel("2026-12"), "December 2026");
  assert.equal(monthLabel(""), "No date");
});

test("an evening sale is dated today on this device", () => {
  assert.equal(localDay(new Date(2026, 11, 13, 23, 30)), "2026-12-13");
});

test("units sold under Sell come off the stock counts", () => {
  const sales = [{ ...sale, quantitySold: 1 }, { ...sale, id: "draft", status: "Draft", quantitySold: 5 }];
  const storage = { getItem: (key) => (key === FLIP_SCOUT_STORAGE_KEY ? JSON.stringify({ sales }) : null) };
  assert.equal(unitsLeft(card, soldUnitsByItem(sales)), 1);
  assert.equal(unitsLeftAfterSellSales([card, { id: "other", quantity: 3 }], "forge", storage), 4);
  const untouched = { getItem: () => assert.fail("a person with no stock must not have Sell's records read") };
  assert.equal(unitsLeftAfterSellSales([], "forge", untouched), 0);
  assert.deepEqual(readSellSales({ getItem: () => "not json" }), []);
});

test("an item put up for sale stays for sale after it is saved and loaded", () => {
  const notes = notesWithItemPurpose("Bought at a show", { purpose: "FOR_RESALE", status: "In Stock" });
  assert.equal(readLegacyPurpose(notes), "FOR_RESALE");
  assert.equal(notesWithoutPurpose(notes), "Bought at a show");
  assert.equal(savedItemPurpose({ status: "Personal Collection", notes: writeLegacyPurpose("", "FOR_RESALE") }), "FOR_RESALE");
  assert.equal(savedItemPurpose({ status: "In Stock", notes: "" }), "FOR_RESALE");
  assert.notEqual(savedItemPurpose({ status: "Personal Collection", notes: "" }), "FOR_RESALE");
  // A scanned batch is not moved out of the collection by its status; moving one card still works.
  const scanned = "Added from card scans: A-12. Condition not checked (scan import 1, line 0004)";
  assert.equal(savedItemPurpose({ status: "In Stock", notes: scanned }), "");
  assert.equal(savedItemPurpose({ status: "In Stock", notes: writeLegacyPurpose(scanned, "FOR_RESALE") }), "FOR_RESALE");
});

test("the profit warning counts sales saved without a cost", () => {
  assert.equal(profitCostNotice({ salesMissingCost: 2 }), "Not counted in profit: 2 sales with no saved cost.");
  assert.equal(profitCostNotice({}), "");
});

test("purchase records have their own address", () => {
  assert.deepEqual(routeStateFromPath("/find/records"), { activeTab: "flipScout", flipScoutView: "records" });
});

test("the + button opens the sale, expense and mileage forms, and Sell links to Listings", () => {
  const menu = read("src/features/deferredViews/AddAnythingContent.jsx");
  for (const type of ["sale", "expense", "mileage"]) assert.ok(menu.includes(`openRecordForm("${type}")`), type);
  assert.ok(!/openFindAction\("records", "(sales|expenses|mileage)"\)/.test(menu));
  const home = read("src/features/workspaces/WorkspaceHomePage.jsx");
  assert.ok(home.includes('onNavigate("/exchange/harbor")'));
  const app = read("src/App.jsx");
  assert.ok(app.includes("onOpenBusiness={openBusinessView}"));
  assert.ok(app.includes("onSaveLegacyItem={saveSellItem}"));
});
