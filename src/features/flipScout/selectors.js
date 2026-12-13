import { calculateSaleResults, nonNegative, safeNumber } from "./calculations.js";
import { soldQuantityForInventory } from "./inventory.js";
import { exactMinor, exactSum, returnMoneyProjection, saleNetMinor } from "../manualLifecycles/returnLedger.js";
import {
  availableInventoryCostMajorUnits,
  inventoryRecordCostMajorUnits,
  inventorySaleAccountingProjection,
} from "./exactInventoryCost.js";
import { saleCostUnknown } from "../../utils/saleCostReview.mjs";

export function formatCurrency(value, options = {}) {
  const parsed = safeNumber(value, 0);
  if (options.emptyWhenZero && parsed === 0) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(parsed);
}

export function formatPercent(value, options = {}) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  const decimal = Number(value);
  if (options.inputIsPercent) return `${decimal.toFixed(1)}%`;
  return `${(decimal * 100).toFixed(1)}%`;
}

export function daysUntil(value, now = new Date()) {
  const timestamp = new Date(value || "").getTime();
  if (!Number.isFinite(timestamp)) return null;
  return Math.ceil((timestamp - now.getTime()) / 86400000);
}

export function timingIndicator(value, kind = "ending", now = new Date()) {
  const days = daysUntil(value, now);
  if (days === null) return null;
  if (days < 0) return { tone: "muted", label: kind === "pickup" ? "Pickup deadline passed" : "Ended" };
  if (days === 0) return { tone: "danger", label: kind === "pickup" ? "Pickup due today" : "Ending today" };
  if (days <= (kind === "pickup" ? 2 : 1)) return { tone: "warning", label: kind === "pickup" ? `Pickup in ${days}d` : `Ending in ${days}d` };
  return { tone: "calm", label: kind === "pickup" ? `Pickup in ${days}d` : `Ends in ${days}d` };
}

const riskRank = { low: 1, medium: 2, high: 3, unknown: 4 };
const confidenceRank = { high: 3, medium: 2, low: 1 };

function saleProductReconciliation(saleId, events = []) {
  const effects = events
    .slice()
    .sort((left, right) => Number(left.reconciliationSequence || 0) - Number(right.reconciliationSequence || 0))
    .flatMap((event) => (event.affectedSales || []).filter((effect) => effect.saleId === saleId));
  if (!effects.length) return Object.freeze({ adjusted: false, originalProductReference: null, effectiveProductReference: null });
  const originalProductReference = effects[0].originalProductReference;
  const effectiveProductReference = effects.at(-1).correctedProductReference;
  return Object.freeze({
    adjusted: originalProductReference !== effectiveProductReference,
    originalProductReference,
    effectiveProductReference,
  });
}

/**
 * Reporting-only Sale projection. Canonical Sale bytes remain the historical
 * record; confirmed reconciliation events contribute a signed COGS delta to
 * current reports without replacing the original cost or profit.
 */
export function getSaleReportingProjection(sale = {}, state = {}) {
  const calculated = calculateSaleResults(sale);
  const returns = returnMoneyProjection(sale);
  const additionalRefund = returns.refundMinor / 100;
  const restoredCogs = returns.cogsReversalMinor / 100;
  const effectiveNetProceeds = returns.applicationIds.length ? exactSum([saleNetMinor(sale), -returns.refundMinor]) / 100 : safeNumber(sale.netProceeds ?? calculated.netProceeds);
  const originalCogs = nonNegative(sale.allocatedCostOfGoodsSold ?? calculated.costOfGoodsSold);
  const originalProfit = safeNumber(sale.realizedProfit ?? calculated.realizedProfit);
  const originalRoi = sale.realizedRoi == null ? calculated.realizedRoi : safeNumber(sale.realizedRoi);
  const returnedCogs = returns.applicationIds.length ? exactSum([exactMinor(sale.allocatedCostOfGoodsSold, "Original sale cost"), -returns.cogsReversalMinor]) / 100 : originalCogs;
  const returnedProfit = returns.applicationIds.length ? exactSum([saleNetMinor(sale), -returns.refundMinor, -exactMinor(sale.allocatedCostOfGoodsSold, "Original sale cost"), returns.cogsReversalMinor]) / 100 : originalProfit;
  const base = {
    // False: nobody saved what the item cost, so effectiveProfit is not a profit yet.
    costKnown: !saleCostUnknown(sale),
    originalCogs,
    cogsAdjustment: -restoredCogs,
    effectiveCogs: returnedCogs,
    originalProfit,
    profitAdjustment: restoredCogs - additionalRefund,
    effectiveProfit: returnedProfit,
    originalRoi,
    effectiveRoi: returnedCogs > 0 ? returnedProfit / returnedCogs : null,
    hasReconciliation: returns.applicationIds.length > 0,
    additionalRefund, restoredCogs, effectiveNetProceeds, returnApplications: returns.applicationIds.length,
    originalProductReference: null,
    effectiveProductReference: null,
    productRelationshipAdjusted: false,
  };
  if (sale.costAuthority !== "INTEGER_MINOR_UNITS" || !Number.isSafeInteger(sale.allocatedCostOfGoodsSoldMinorUnits)) {
    return Object.freeze(base);
  }
  const accounting = inventorySaleAccountingProjection(sale, state);
  const product = saleProductReconciliation(String(sale.id || ""), state.inventoryReconciliationEvents || []);
  const effectiveCogs = accounting.effectiveCogsMinorUnits / 100;
  const effectiveProfit = accounting.effectiveRealizedProfitMinorUnits == null
    ? safeNumber(sale.netProceeds ?? calculated.netProceeds) - effectiveCogs
    : accounting.effectiveRealizedProfitMinorUnits / 100;
  return Object.freeze({
    costKnown: true,
    originalCogs: accounting.originalCogsMinorUnits / 100,
    cogsAdjustment: accounting.cogsAdjustmentMinorUnits / 100 - restoredCogs,
    effectiveCogs,
    originalProfit,
    profitAdjustment: -(accounting.cogsAdjustmentMinorUnits / 100) + restoredCogs - additionalRefund,
    effectiveProfit,
    originalRoi,
    effectiveRoi: effectiveCogs > 0 ? effectiveProfit / effectiveCogs : null,
    hasReconciliation: accounting.cogsAdjustmentMinorUnits !== 0 || product.adjusted || returns.applicationIds.length > 0,
    additionalRefund, restoredCogs, effectiveNetProceeds, returnApplications: returns.applicationIds.length,
    originalProductReference: product.originalProductReference,
    effectiveProductReference: product.effectiveProductReference,
    productRelationshipAdjusted: product.adjusted,
  });
}

export function sortFlipScoutRecords(records = [], sort = "newest") {
  return [...records].sort((a, b) => {
    if (sort === "ending_soon") {
      const aTime = new Date(a.auctionEndTime || a.endDateTime || "9999-12-31").getTime();
      const bTime = new Date(b.auctionEndTime || b.endDateTime || "9999-12-31").getTime();
      return aTime - bTime;
    }
    if (sort === "highest_profit") return safeNumber(b.projectedProfit ?? b.expectedProfit) - safeNumber(a.projectedProfit ?? a.expectedProfit);
    if (sort === "highest_roi") return safeNumber(b.projectedRoi ?? b.expectedRoi) - safeNumber(a.projectedRoi ?? a.expectedRoi);
    if (sort === "lowest_risk") return (riskRank[String(a.riskLevel || "unknown").toLowerCase()] || 4) - (riskRank[String(b.riskLevel || "unknown").toLowerCase()] || 4);
    if (sort === "highest_confidence") return (confidenceRank[String(b.confidence || "low").toLowerCase()] || 0) - (confidenceRank[String(a.confidence || "low").toLowerCase()] || 0);
    return new Date(b.dateDiscovered || b.createdAt || 0).getTime() - new Date(a.dateDiscovered || a.createdAt || 0).getTime();
  });
}

export function getActualVsProjectedRows(state = {}, now = new Date()) {
  const sales = Array.isArray(state.sales) ? state.sales : [];
  return (state.inventory || []).map((item) => {
    const itemSales = sales.filter((sale) => sale.inventoryItemId === item.id && String(sale.status || "").toLowerCase() === "completed");
    const accounting = itemSales.map((sale) => getSaleReportingProjection(sale, state));
    const actualSalesProceeds = accounting.reduce((total, projection) => total + projection.effectiveNetProceeds, 0);
    const profitKnown = accounting.every((projection) => projection.costKnown);
    const actualProfit = accounting.reduce((total, projection) => total + projection.effectiveProfit, 0);
    const actualCosts = itemSales.reduce((total, sale, index) => total + accounting[index].effectiveCogs + nonNegative(sale.actualOutboundShipping) + nonNegative(sale.packaging) + nonNegative(sale.sellingFees) + nonNegative(sale.paymentFees) + nonNegative(sale.otherCosts), 0);
    const realizedCogsAdjustment = accounting.reduce((total, projection) => total + projection.cogsAdjustment, 0);
    const projectedProfit = safeNumber(item.originalProjectedProfit ?? item.projectedProfit);
    const projectedRoiInput = safeNumber(item.originalProjectedRoi ?? item.projectedRoi);
    const projectedRoi = Math.abs(projectedRoiInput) > 1 ? projectedRoiInput / 100 : projectedRoiInput;
    const actualPurchasePrice = inventoryRecordCostMajorUnits(item);
    const lastSaleDate = itemSales.map((sale) => new Date(sale.saleDate || sale.createdAt || 0)).sort((a, b) => b - a)[0];
    const purchaseDate = new Date(item.purchaseDate || item.createdAt || now);
    const daysToSell = lastSaleDate && Number.isFinite(lastSaleDate.getTime()) && Number.isFinite(purchaseDate.getTime())
      ? Math.max(0, Math.ceil((lastSaleDate.getTime() - purchaseDate.getTime()) / 86400000))
      : null;
    const realizedRoi = actualPurchasePrice > 0 ? actualProfit / actualPurchasePrice : null;
    return {
      ...item,
      originalProjectedResaleLow: safeNumber(item.originalProjectedResaleLow ?? item.projectedResaleLow),
      originalProjectedResaleMid: safeNumber(item.originalProjectedResaleMid ?? item.projectedResaleMid),
      originalProjectedResaleHigh: safeNumber(item.originalProjectedResaleHigh ?? item.projectedResaleHigh),
      projectedProfit,
      projectedRoi,
      recommendedMaximumPurchasePrice: safeNumber(item.recommendedMaximumPurchasePrice),
      actualPurchasePrice,
      actualSalesProceeds,
      actualCosts,
      actualProfit,
      profitKnown,
      realizedCogsAdjustment,
      realizedRoi,
      profitDifference: actualProfit - projectedProfit,
      roiDifference: realizedRoi === null ? null : realizedRoi - projectedRoi,
      daysToSell,
      soldQuantity: soldQuantityForInventory(item.id, sales),
    };
  });
}

export function getDashboardSummary(state = {}, now = new Date()) {
  const deals = state.deals || [];
  const providerListings = state.providerListings || [];
  const auctions = state.auctions || [];
  const inventory = state.inventory || [];
  const sales = state.sales || [];
  const expenses = state.expenses || [];
  const openAuctions = auctions.filter((auction) => {
    const end = new Date(auction.endDateTime || "").getTime();
    return (!end || end >= now.getTime()) && !["won", "lost", "cancelled"].includes(String(auction.outcome || "").toLowerCase());
  });
  const completedSales = sales.filter((sale) => String(sale.status || "").toLowerCase() === "completed");
  // A110 (2026-11-01): one owner per item. Copies whose status says they are
  // back in the personal collection or disposed belong to the Collection
  // totals, not the Business totals; Listed copies count once, here.
  const businessInventory = inventory.filter((item) => !["personal collection", "disposed", "returned to collection"].includes(String(item.status || "").trim().toLowerCase()));
  const inventoryCost = businessInventory.reduce((total, item) => total + availableInventoryCostMajorUnits(item, sales), 0);
  const projectedInventoryValue = businessInventory.reduce((total, item) => {
    const available = Math.max(0, nonNegative(item.quantity) - soldQuantityForInventory(item.id, sales));
    return total + nonNegative(item.projectedResaleMid) * available;
  }, 0);
  const realizedSalesRevenue = completedSales.reduce((total, sale) => total + nonNegative(sale.grossSalePrice) - nonNegative(sale.refunds) - returnMoneyProjection(sale).refundMinor / 100, 0);
  const saleAccounting = completedSales.map((sale) => getSaleReportingProjection(sale, state));
  // Dec 13 2026: a sale with no known cost has no profit yet, so it is counted apart.
  const realizedProfit = saleAccounting.reduce((total, projection) => total + (projection.costKnown ? projection.effectiveProfit : 0), 0);
  const salesWithoutCost = saleAccounting.filter((projection) => !projection.costKnown).length;
  const realizedCogs = saleAccounting.reduce((total, projection) => total + projection.effectiveCogs, 0);
  const realizedCogsAdjustment = saleAccounting.reduce((total, projection) => total + projection.cogsAdjustment, 0);
  const expenseTotal = expenses.reduce((total, expense) => total + nonNegative(expense.amount) * Math.min(1, nonNegative(expense.businessPercentage || 100) / 100), 0);
  // A116 (2026-11-01): aging is reported in buckets, and items with no
  // purchase date are counted separately instead of silently left out.
  const agingBuckets = { days30: 0, days60: 0, days90: 0, days180: 0, undated: 0 };
  for (const item of businessInventory) {
    if (soldQuantityForInventory(item.id, sales) >= nonNegative(item.quantity)) continue;
    const purchased = new Date(item.purchaseDate || item.createdAt || "").getTime();
    if (!Number.isFinite(purchased)) { agingBuckets.undated += 1; continue; }
    const days = (now.getTime() - purchased) / 86400000;
    if (days >= 180) agingBuckets.days180 += 1;
    else if (days >= 90) agingBuckets.days90 += 1;
    else if (days >= 60) agingBuckets.days60 += 1;
    else if (days >= 30) agingBuckets.days30 += 1;
  }
  const agingCount = agingBuckets.days90 + agingBuckets.days180;
  return {
    awaitingReview: deals.filter((deal) => ["new", "needs review"].includes(String(deal.status || "").toLowerCase())).length
      + providerListings.filter((listing) => ["Pending Review", "Needs Re-review"].includes(listing.reviewStatus)).length,
    strongDeals: deals.filter((deal) => String(deal.status || "").toLowerCase() === "strong deal").length,
    watchedListings: deals.filter((deal) => String(deal.status || "").toLowerCase() === "watching").length,
    activeAuctions: openAuctions.length,
    endingSoon: openAuctions.filter((auction) => {
      const days = daysUntil(auction.endDateTime, now);
      return days !== null && days >= 0 && days <= 1;
    }).length,
    itemsPurchased: (state.purchases || []).length,
    inventoryCost,
    projectedInventoryValue,
    realizedSalesRevenue,
    realizedProfit,
    salesWithoutCost,
    realizedCogs,
    realizedCogsAdjustment,
    expenseTotal,
    agingCount,
    agingBuckets,
  };
}
