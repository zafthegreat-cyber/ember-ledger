// #23 and #77 (Nov 29 2026): before a change touches several records at once, say which
// records, what changes on each (before -> after), and how to put it back. One helper so
// every bulk action words this the same way; the screens show at most a few rows and say
// how many more there are.

export const BULK_PREVIEW_LIMIT = 5;

const text = (value) => (value === null || value === undefined ? "" : String(value).trim());

/** The first few rows and how many more are not listed. */
export function boundedPreview(rows = [], limit = BULK_PREVIEW_LIMIT) {
  const list = Array.isArray(rows) ? rows.filter(Boolean) : [];
  const size = Math.max(1, Math.floor(Number(limit) || BULK_PREVIEW_LIMIT));
  return { shown: list.slice(0, size), more: Math.max(0, list.length - size), total: list.length };
}

/** "Booster Box: $40.00 → $45.00" */
export function changeLine({ label, before, after } = {}) {
  return `${text(label) || "Record"}: ${text(before) || "none"} → ${text(after) || "none"}`;
}

/** Lines for a dialog: the shown rows plus "and N more". */
export function previewLines(rows = [], limit = BULK_PREVIEW_LIMIT) {
  const { shown, more } = boundedPreview(rows, limit);
  return { lines: shown.map(changeLine), more };
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/**
 * Lot cost allocation: one row per item whose cost changes.
 * `allocated` comes from allocateLotCost (same order and ids as `items`).
 */
export function lotAllocationPreview({ items = [], allocated = [], money = (value) => String(value), titleFor = (item) => item?.name || item?.id || "Item" } = {}) {
  const before = new Map(items.map((item) => [String(item.id), item]));
  const rows = [];
  for (const next of allocated) {
    const previous = before.get(String(next.id)) || {};
    const oldCost = Number(previous.allocatedItemCost);
    const newCost = Number(next.allocatedItemCost);
    const hadCost = previous.allocatedItemCost !== undefined && previous.allocatedItemCost !== null && previous.allocatedItemCost !== "" && Number.isFinite(oldCost);
    if (hadCost && Math.round(oldCost * 100) === Math.round(newCost * 100)) continue;
    rows.push({ id: String(next.id), label: titleFor(previous.id ? previous : next), before: hadCost ? money(oldCost) : "not set", after: money(Number.isFinite(newCost) ? newCost : 0) });
  }
  return rows;
}

/** Purchase return: unsold items from the purchase that will be marked returned. */
export function purchaseReturnPreview(items = [], titleFor = (item) => item?.name || item?.id || "Item") {
  return items.map((item) => ({ id: String(item.id), label: titleFor(item), before: text(item.currentStatus || item.status) || "In stock", after: "Returned to seller" }));
}

/**
 * Portfolio membership: which items join this portfolio, which leave it (back to Main),
 * and which move here from another portfolio. `memberships` maps item key -> portfolio id.
 */
export function portfolioMembershipChanges({ items = [], memberships = {}, portfolios = [], portfolioId = "", keys = [], keyFor = (item) => item?.id, titleFor = (item) => item?.name || "Item" } = {}) {
  const chosen = new Set(keys);
  const names = new Map(portfolios.map((row) => [row.id, row.name || "another portfolio"]));
  const added = [];
  const removed = [];
  const moved = [];
  if (!portfolioId || portfolioId === "main") return { added, removed, moved };
  for (const item of items) {
    const key = keyFor(item);
    if (!key) continue;
    const current = memberships[key] || "";
    if (chosen.has(key) && current !== portfolioId) {
      if (current && current !== "main") moved.push({ id: key, label: titleFor(item), before: names.get(current) || "another portfolio", after: names.get(portfolioId) || "this portfolio" });
      else added.push({ id: key, label: titleFor(item), before: "Main", after: names.get(portfolioId) || "this portfolio" });
    } else if (!chosen.has(key) && current === portfolioId) {
      removed.push({ id: key, label: titleFor(item), before: names.get(portfolioId) || "this portfolio", after: "Main" });
    }
  }
  return { added, removed, moved };
}

/** One plain sentence for a portfolio save, or "" when nothing changes. */
export function describePortfolioChanges({ added = [], removed = [], moved = [] } = {}) {
  const parts = [];
  if (added.length) parts.push(`add ${plural(added.length, "item")}`);
  if (moved.length) parts.push(`move ${plural(moved.length, "item")} here from other portfolios`);
  if (removed.length) parts.push(`return ${plural(removed.length, "item")} to Main`);
  if (!parts.length) return "";
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `Saving will ${list}. Item records are not changed; you can move them back here at any time.`;
}
