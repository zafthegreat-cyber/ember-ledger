// Sell notices (tracker #32, #34, #35, #38, Nov 29 2026): plain words beside the numbers they explain.

const count = (value, one, many) => `${value} ${value === 1 ? one : many}`;
const lower = (value) => String(value || "").trim().toLowerCase();

// #32: realized profit can only count costs that are recorded.
export function profitCostNotice({ lotsNeedingSplit = 0, itemsMissingCost = 0, salesMissingCost = 0 } = {}) {
  const parts = [];
  if (salesMissingCost > 0) parts.push(`${count(salesMissingCost, "sale was", "sales were")} saved without a cost`);
  if (lotsNeedingSplit > 0) parts.push(`${count(lotsNeedingSplit, "purchase lot still needs its", "purchase lots still need their")} cost split`);
  if (itemsMissingCost > 0) parts.push(`${count(itemsMissingCost, "item has", "items have")} no cost`);
  const list = parts.length > 2 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts.join(" and ");
  return parts.length ? `Profit may be too high: ${list}. Profit only counts costs that are recorded.` : "";
}

// #34: an item sent back to the seller is out of stock, whatever quantity it still lists.
export const isReturnedToSeller = (record = {}) => /^returned/.test(lower(record.currentStatus || record.status));

// #34: one clear label per item and the one next step that makes sense for it.
export function inventoryStatusStep(record = {}, available) {
  const status = lower(record.currentStatus || record.status);
  if (isReturnedToSeller(record)) return { label: "Returned to seller", next: "Nothing to do. It went back to the seller, so it can't be sold.", canSell: false };
  if (status === "disposed") return { label: "Disposed", next: "Nothing to do. It's no longer in your stock.", canSell: false };
  if (/^(pending|ordered|in transit|not received)/.test(status)) return { label: "Pending", next: "Next: mark it received when it arrives.", canSell: false };
  if (!Number.isFinite(available)) return { label: "Quantity needs review", next: "Next: check how many you have, then edit the item.", canSell: false };
  if (available <= 0) return { label: "Sold out", next: "Nothing left to sell. If a buyer sends it back, record a return on the sale.", canSell: false };
  if (status === "listed") return { label: "Listed", next: "Next: record the sale when it sells.", canSell: true };
  if (status === "preparing") return { label: "Preparing", next: "Next: finish getting it ready, then list it or record a sale.", canSell: true };
  if (status === "partially sold") return { label: "Available", next: `Next: record a sale for the ${count(available, "unit", "units")} left.`, canSell: true };
  return { label: "Available", next: "Next: list it or record a sale.", canSell: true };
}

// #35: say that the rounded line costs add up to the lot total, or by how much they don't.
export function lotSplitTotalLine(check = {}, money = (value) => `$${Number(value || 0).toFixed(2)}`) {
  if (!Number.isFinite(Number(check.totalCost))) return "";
  if (check.reconciled) return `Each cost is rounded to the cent, and together they add up to ${money(check.totalCost)}, the lot total.`;
  return `Together the new costs add up to ${money(check.allocatedCost)}, not the lot total of ${money(check.totalCost)}. Check the items' costs before applying.`;
}

// #38: the quantity problem, said beside the field before Save.
export function linkedQuantityProblem({ quantity, limit, action = "link" } = {}) {
  const asked = Number(quantity);
  const max = Number(limit);
  if (!Number.isFinite(asked) || !Number.isFinite(max) || asked <= max) return "";
  return max <= 0 ? `No units are left to ${action} on this sale.` : `Only ${count(max, "unit is", "units are")} left to ${action} on this sale. Lower the quantity to ${max} or less.`;
}

// #38: units of a sale not yet taken by other shipments or returns of the same kind.
export function unitsLeftOnSale({ sale, rows = [], recordId = "" } = {}) {
  if (!sale) return null;
  const used = rows.filter((row) => row.id !== recordId && row.saleId === sale.id && row.status !== "Cancelled").reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
  return Math.max(0, (Number(sale.quantitySold) || 0) - used);
}
