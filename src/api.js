import { getOwnerRequestHeaders, isLocalDevelopmentIdentityEnabled } from "./services/ownerSession.js";

import { getApiBase } from "./native/nativeRuntime.js";
const API_BASE = getApiBase();
const PRIVATE_READ_ROUTES = [
  "/api/inventory", "/api/vault", "/api/sales", "/api/expenses", "/api/scout/alerts",
  "/api/store-reports", "/api/tidepool/reports", "/stores", "/predictions/week",
  "/user-inventory", "/contacts", "/notifications", "/db-test", "/sync", "/seed", "/seed-757",
];

function requiresOwnerHeaders(path, method) {
  if (!["GET", "HEAD", "OPTIONS"].includes(String(method || "GET").toUpperCase())) return true;
  const pathname = String(path).split(/[?#]/, 1)[0].toLowerCase();
  return PRIVATE_READ_ROUTES.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

async function request(path, options = {}) {
  const protectedRequest = requiresOwnerHeaders(path, options.method);
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (protectedRequest) {
    const queryEnabled = new URLSearchParams(globalThis.location?.search || "").get("betaLocalMode") === "true";
    const ownerHeaders = await getOwnerRequestHeaders({
      localDevelopment: isLocalDevelopmentIdentityEnabled({ queryEnabled }),
    });
    new Headers(ownerHeaders).forEach((value, name) => headers.set(name, value));
  }
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    ...(protectedRequest ? { cache: "no-store" } : {}),
  });

  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const candidates = typeof payload === "object" && payload !== null
      ? [payload.error?.message, payload.message, payload.error]
      : [payload];
    const message = candidates.find(value => typeof value === "string" && value.trim()) || `Request failed: ${response.status}`;
    // #95 (Nov 29 2026): a server failure answers with a request id. Keep it, and show its first
    // part as a reference, so the failure can be found in the server log without logging the data sent.
    const requestId = typeof payload === "object" && payload !== null && typeof payload.requestId === "string" && /^[0-9a-f-]{36}$/i.test(payload.requestId) ? payload.requestId : "";
    const error = new Error(requestId ? `${message}${/[.!?]$/.test(message) ? "" : "."} Reference: ${requestId.slice(0, 8)}.` : message);
    error.status = response.status;
    if (requestId) error.requestId = requestId;
    throw error;
  }

  return payload;
}

const apiPath = (path) => `/api${path}`;

export function getApiHealth() {
  return request(apiPath("/health"));
}

// Catalog / TideTradr
export function getCatalogItems() {
  return request(apiPath("/catalog"));
}

export function searchCatalogItems(query = "") {
  const params = new URLSearchParams({ q: query });
  return request(apiPath(`/catalog/search?${params.toString()}`));
}

export function getCatalogItem(id) {
  return request(apiPath(`/catalog/${id}`));
}

// Inventory / Forge
export function getInventory() {
  return request(apiPath("/inventory"));
}

export function createInventoryItem(item) {
  return request(apiPath("/inventory"), {
    method: "POST",
    body: JSON.stringify(item),
  });
}

// Vault
export function getVaultItems() {
  return request(apiPath("/vault"));
}

// Forge sales and expenses
export function getSales() {
  return request(apiPath("/sales"));
}

export function deleteSale(id) {
  return request(apiPath(`/sales/${id}`), {
    method: "DELETE",
  });
}

export function getExpenses() {
  return request(apiPath("/expenses"));
}

export function deleteExpense(id) {
  return request(apiPath(`/expenses/${id}`), {
    method: "DELETE",
  });
}

// Stores / Scout
export function getStores() {
  return request(apiPath("/stores"));
}

export function searchStores(query = "") {
  const params = new URLSearchParams({ q: query });
  return request(apiPath(`/stores/search?${params.toString()}`));
}

export function createStore(store) {
  return request(apiPath("/stores"), {
    method: "POST",
    body: JSON.stringify(store),
  });
}

export function updateStore(storeId, store) {
  return request(apiPath(`/stores/${storeId}`), {
    method: "PUT",
    body: JSON.stringify(store),
  });
}

export function deleteStore(storeId) {
  return request(apiPath(`/stores/${storeId}`), {
    method: "DELETE",
  });
}

// Store Reports / Tidepool
export function getStoreReports(storeId) {
  const params = storeId ? `?${new URLSearchParams({ storeId }).toString()}` : "";
  return request(apiPath(`/store-reports${params}`));
}

export function createStoreReport(report) {
  return request(apiPath("/store-reports"), {
    method: "POST",
    body: JSON.stringify(report),
  });
}

export function updateStoreReport(reportId, report) {
  return request(apiPath(`/store-reports/${reportId}`), {
    method: "PUT",
    body: JSON.stringify(report),
  });
}

export function deleteStoreReport(reportId) {
  return request(apiPath(`/store-reports/${reportId}`), {
    method: "DELETE",
  });
}

// Compatibility wrappers for older store-nested report callers.
export function getReports(storeId) {
  return getStoreReports(storeId);
}

export function createReport(storeId, report) {
  return createStoreReport({ ...report, storeId });
}

export function updateReport(_storeId, reportId, report) {
  return updateStoreReport(reportId, report);
}

export function deleteReport(_storeId, reportId) {
  return deleteStoreReport(reportId);
}

// Compatibility helpers for existing Scout tracked items. These continue to use
// the older nested backend endpoints until tracked items move into the new /api layer.
export function getTrackedItems(storeId) {
  return request(`/stores/${storeId}/items`);
}

export function createTrackedItem(storeId, item) {
  return request(`/stores/${storeId}/items`, {
    method: "POST",
    body: JSON.stringify(item),
  });
}

export function updateTrackedItem(storeId, itemId, item) {
  return request(`/stores/${storeId}/items/${itemId}`, {
    method: "PATCH",
    body: JSON.stringify(item),
  });
}

export function deleteTrackedItem(storeId, itemId) {
  return request(`/stores/${storeId}/items/${itemId}`, {
    method: "DELETE",
  });
}

// Scout Alerts
export function getScoutAlerts() {
  return request(apiPath("/scout/alerts"));
}

// Market
export function searchMarketData(query = "") {
  const params = new URLSearchParams({ q: query });
  return request(apiPath(`/market/search?${params.toString()}`));
}

// Scan
export function scanUpc(upc) {
  return request(apiPath("/scan/upc"), {
    method: "POST",
    body: JSON.stringify({ upc }),
  });
}

export function scanCard(cardInput) {
  return request(apiPath("/scan/card"), {
    method: "POST",
    body: JSON.stringify({ input: cardInput }),
  });
}

export function scanReceipt(receiptInput) {
  return request(apiPath("/scan/receipt"), {
    method: "POST",
    body: JSON.stringify({ input: receiptInput }),
  });
}

// Best Buy
export function searchBestBuyProducts(query = "") {
  const params = new URLSearchParams({ q: query });
  return request(apiPath(`/bestbuy/search?${params.toString()}`));
}

export function getBestBuyAvailability(sku, zip = "") {
  const params = new URLSearchParams({ sku, zip });
  return request(apiPath(`/bestbuy/availability?${params.toString()}`));
}

// Compatibility helpers for existing shared catalog/import work.
export function getPokemonProducts() {
  return getCatalogItems();
}

