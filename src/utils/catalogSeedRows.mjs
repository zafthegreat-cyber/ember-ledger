// Built-in catalog rows (the bundled seed in src/data/generated) and which
// catalog rows are saved in a person's local data.
//
// Nov 29 2026: 24 bundled sealed rows carry their own `sourceType: "manual_csv"`,
// so the old rule (save any source matching /manual/) saved copies of them on
// every device, and saved data changed while someone only browsed. Seed rows are
// now tagged at load time with LOCAL_CATALOG_SEED_FLAG, and the shared
// `sourceType` is left as it is.

export const LOCAL_CATALOG_SEED_SOURCE = "local_catalog_seed";
export const LOCAL_CATALOG_SEED_FLAG = "localCatalogSeed";

// Fields the app stamps with the current time when someone edits a catalog row
// (catalog form, admin review, image fixes, approved suggestions, price fixes).
const LOCAL_EDIT_STAMP_FIELDS = [
  "updatedAt",
  "updated_at",
  "lastUpdated",
  "last_updated",
  "imageLastUpdated",
  "image_last_updated",
  "marketLastUpdated",
  "market_last_updated",
  "lastPriceChecked",
  "last_price_checked",
  "priceCheckedAt",
  "lastVerifiedAt",
  "last_verified_at",
  "createdAt",
  "created_at",
];

function catalogRowSource(product = {}) {
  return String(product?.sourceType || product?.source_type || product?.source || "").toLowerCase();
}

export function isLocalCatalogSeedRow(product) {
  return Boolean(product && product[LOCAL_CATALOG_SEED_FLAG] === true);
}

// Tags each bundled row as built-in. Rows without a source of their own get the
// seed source, as before. Returns new objects; the input is not changed.
export function markLocalCatalogSeedRows(products = []) {
  return Array.isArray(products)
    ? products.filter(Boolean).map((product) => ({
      ...product,
      sourceType: product.sourceType || LOCAL_CATALOG_SEED_SOURCE,
      source: product.source || LOCAL_CATALOG_SEED_SOURCE,
      [LOCAL_CATALOG_SEED_FLAG]: true,
    }))
    : [];
}

// A person's own change to a catalog row. The result is their row, not the
// built-in one, so the seed tag is dropped and the saving rule decides by source.
export function editCatalogRow(product = {}, changes = {}) {
  const next = { ...product, ...changes };
  delete next[LOCAL_CATALOG_SEED_FLAG];
  return next;
}

export function shouldPersistLocalCatalogProduct(product = {}) {
  if (isLocalCatalogSeedRow(product)) return false;
  const sourceType = catalogRowSource(product);
  if (!sourceType) return false;
  if (sourceType === "supabase" || sourceType === LOCAL_CATALOG_SEED_SOURCE) return false;
  if (/tcgcsv|generated|recovery|official_release|pokemon_tcg_api/.test(sourceType)) return false;
  return /manual|user|admin|custom|suggest|approved|phase2|smoke/.test(sourceType);
}

export function filterPersistableCatalogProducts(products = []) {
  return Array.isArray(products) ? products.filter((product) => shouldPersistLocalCatalogProduct(product)) : [];
}

// True when a saved copy carries an edit time the built-in row does not have.
// A copy run through the search mapper can move a stamp to another field, so a
// value counts as the built-in row's own when it appears in any of its stamps.
export function catalogRowHasLocalEdits(product = {}, builtInRow = {}) {
  const builtInStamps = new Set(
    LOCAL_EDIT_STAMP_FIELDS
      .map((field) => builtInRow?.[field])
      .filter((value) => value !== undefined && value !== null && String(value).trim() !== "")
      .map(String)
  );
  return LOCAL_EDIT_STAMP_FIELDS.some((field) => {
    const value = product?.[field];
    if (value === undefined || value === null || String(value).trim() === "") return false;
    return !builtInStamps.has(String(value));
  });
}

// Copies of built-in rows saved before Nov 29 2026 have no tag. When the seed
// loads, a saved copy with the same id and source as a built-in row and no edit
// of its own is swapped for the built-in row, so the next save leaves it out.
// Rows with edits, other sources or unknown ids are returned as they are.
export function replaceUneditedSeedCopies(currentRows = [], seedRows = []) {
  if (!Array.isArray(currentRows) || !currentRows.length) return Array.isArray(currentRows) ? currentRows : [];
  const seedById = new Map();
  (Array.isArray(seedRows) ? seedRows : []).forEach((row) => {
    if (row?.id !== undefined && row?.id !== null && String(row.id) && !seedById.has(String(row.id))) seedById.set(String(row.id), row);
  });
  if (!seedById.size) return currentRows;
  let changed = false;
  const next = currentRows.map((row) => {
    if (!row || isLocalCatalogSeedRow(row)) return row;
    const builtIn = seedById.get(String(row.id ?? ""));
    if (!builtIn) return row;
    const source = catalogRowSource(row);
    if (!source || source !== catalogRowSource(builtIn)) return row;
    if (catalogRowHasLocalEdits(row, builtIn)) return row;
    changed = true;
    return builtIn;
  });
  return changed ? next : currentRows;
}
