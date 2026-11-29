const fs = require("node:fs/promises");
const path = require("node:path");
const { isSingleCard, singleCardEvidence } = require("../pokemon_market_ingestion_kit/single_card_evidence.cjs");

const rootDir = path.resolve(__dirname, "..");
const generatedDir = path.join(rootDir, "src", "data", "generated");
const seedCatalogDir = path.join(rootDir, "seeds", "catalog");
const seedStoreDir = path.join(rootDir, "seeds", "stores");

const TCGCSV_BASE = "https://tcgcsv.com/tcgplayer";
const TCGCSV_BUILD_URL = "https://tcgcsv.com/last-updated.txt";
const FETCH_TIMEOUT_MS = 20_000;
const POKEMON_CATEGORY_ID = Number(process.env.TCGCSV_CATEGORY_ID || 3);
const DEFAULT_GROUP_LIMIT = Number(process.env.TCGCSV_GROUP_LIMIT || 0);
const REQUEST_DELAY_MS = Number(process.env.SYNC_REQUEST_DELAY_MS || 120);
const CLI_ARGS = new Set(process.argv.slice(2));
const DRY_RUN = CLI_ARGS.has("--dry-run");
const PRICE_ONLY = CLI_ARGS.has("--prices-only") || String(process.env.SYNC_STORES || "").toLowerCase() === "false";
const RUN_STARTED_AT = new Date().toISOString();
const SYNC_TIMESTAMP = process.env.SYNC_TIMESTAMP || RUN_STARTED_AT;
const SCHEDULER_SOURCE = process.env.MARKET_REFRESH_SCHEDULER || (process.env.GITHUB_ACTIONS ? "github-actions-daily" : "manual-script");

const SEALED_KEYWORDS = [
  "elite trainer box",
  "pokemon center elite trainer box",
  "booster box",
  "booster bundle",
  "booster pack",
  "sleeved booster",
  "build & battle",
  "build and battle",
  "stadium",
  "collection",
  "premium collection",
  "special collection",
  "poster collection",
  "binder collection",
  "tech sticker",
  "accessory pouch",
  "super premium collection",
  "ultra premium",
  "collector chest",
  "collector's chest",
  "mini portfolio",
  "portfolio",
  "pencil case",
  "blister",
  "checklane",
  "tin",
  "mini tin",
  "pokeball",
  "poke ball",
  "deck",
  "toolkit",
  "lunchbox",
  "calendar",
];

const ACCESSORY_KEYWORDS = [
  "sleeves",
  "playmat",
  "binder",
  "portfolio",
  "pencil case",
  "dice",
  "coin",
  "deck box",
  "accessory",
];

const STORE_CHAIN_PATTERNS = [
  "Target",
  "Walmart",
  "GameStop",
  "Barnes & Noble",
  "Best Buy",
  "Costco",
  "Sam's Club",
  "BJ's Wholesale Club",
  "Walgreens",
  "CVS",
  "Dollar General",
  "Family Dollar",
  "Dollar Tree",
  "Five Below",
  "DICK'S Sporting Goods",
  "Hobby Lobby",
  "Michaels",
  "Kohl's",
  "Meijer",
];

// Every row that is not one of the chains above but is kept is a local shop.
const LOCAL_SHOP_CHAIN = "Local Game / Card Store";

const STORE_DIRECTORY_SOURCE_LABELS = {
  directory_match: "Directory match",
  local_seed: "Local seed",
  admin_store_management: "Admin managed",
  user_store_suggestion: "User suggested",
  unverified: "Unverified directory row",
};

function slug(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function normalizeSearch(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/pok[e\u00e9]mon/g, "pokemon")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function uniqueAliases(values = []) {
  const seen = new Set();
  return values
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .filter((value) => {
      const key = normalizeSearch(value);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function storeDirectoryAliases(store = {}) {
  const chain = normalizeSearch(store.chain || store.retailer || "");
  const text = normalizeSearch([
    store.nickname,
    store.name,
    store.storeName,
    store.address,
    store.city,
    store.notes,
  ].filter(Boolean).join(" "));
  const aliases = Array.isArray(store.aliases)
    ? [...store.aliases]
    : String(store.aliases || store.searchAliases || store.search_aliases || "")
      .split(/[|,]/)
      .map((value) => value.trim());

  if (chain === "target" && /\b(redmill|red mill|red mill commons|nimmo)\b/.test(text)) aliases.push("RM T", "Redmill T", "Redmill Target", "Red Mill Target");
  if (chain === "target" && /\bpembroke\b/.test(text)) aliases.push("Pem T", "Pembroke T", "Pembroke Target");
  if (chain === "target" && /\b(first colonial|hilltop)\b/.test(text)) aliases.push("FC", "FC Target", "First Colonial Target", "Hilltop Target");
  if (chain === "target" && /\bgreenbrier\b/.test(text)) aliases.push("GB", "GB Target", "Greenbrier", "Greenbrier Target");
  if (chain === "barnes and noble" && /\bgreenbrier\b/.test(text)) aliases.push("GB B&N", "GB Barnes", "Greenbrier Barnes", "Greenbrier Barnes & Noble");

  return uniqueAliases(aliases);
}

function numberOrEmpty(value) {
  if (value === null || value === undefined || value === "") return "";
  const next = Number(value);
  return Number.isFinite(next) ? Number(next.toFixed(2)) : "";
}

function positivePrice(value) {
  if ((typeof value !== "number" && typeof value !== "string") || String(value).trim() === "") return "";
  const parsed = Number(value);
  const rounded = Number.isFinite(parsed) ? Number(parsed.toFixed(2)) : 0;
  return rounded > 0 && Number.isSafeInteger(Math.round(rounded * 100)) ? rounded : "";
}

function referenceQuote(price = {}) {
  const market = positivePrice(price.marketPrice);
  const mid = positivePrice(price.midPrice);
  return { value: market || mid || "", basis: market ? "market" : mid ? "mid" : "unknown" };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJson(filePath, fallback) {
  if (!(await exists(filePath))) return fallback;
  return JSON.parse(await fs.readFile(filePath, "utf8"));
}

async function readCsv(filePath) {
  if (!(await exists(filePath))) return [];
  const text = await fs.readFile(filePath, "utf8");
  return parseCsv(text);
}

function parseCsv(text = "") {
  const rows = [];
  let cell = "";
  let row = [];
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '"' && quoted && next === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => String(value).trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  row.push(cell);
  if (row.some((value) => String(value).trim())) rows.push(row);
  if (!rows.length) return [];
  const headers = rows[0].map((header) => header.trim());
  return rows.slice(1).map((cells) =>
    Object.fromEntries(headers.map((header, index) => [header, String(cells[index] || "").trim()]))
  );
}

async function fetchProviderData(url, options = {}, retries = 3, format = "json") {
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    const response = await fetch(url, {
      ...options,
      signal: options.signal || AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent": "Code3TCGCatalogSync/1.0 (public data cache; contact via app owner)",
        ...(options.headers || {}),
      },
    });
    if (response.ok) return format === "text" ? response.text() : response.json();
    const body = await response.text().catch(() => "");
    if (attempt === retries) throw new Error(`Fetch failed ${response.status} ${url}: ${body.slice(0, 300)}`);
    await sleep(500 * attempt);
  }
  return null;
}

async function fetchJson(url, options = {}, retries = 3) {
  return fetchProviderData(url, options, retries);
}

function providerBuildTimestamp(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(text)
    || !Number.isFinite(Date.parse(text))) throw new Error("The provider build timestamp is invalid. Existing files were kept.");
  return new Date(text).toISOString();
}

function shouldSkipProviderBuild(sourceBuild, previousStatus = {}, previous = {}, categoryId = POKEMON_CATEGORY_ID) {
  const lastBuild = Date.parse(previousStatus.tcgcsvBuildTimestamp || "");
  const products = [...(previous.sealed || []), ...(previous.cards || [])];
  const prices = previous.marketPrices || [];
  return previousStatus.tcgcsvBuildComplete === true
    && Number(previousStatus.tcgcsvCategoryId) === Number(categoryId)
    && Number.isFinite(lastBuild) && lastBuild >= Date.parse(providerBuildTimestamp(sourceBuild))
    && products.length > 0 && Number(previousStatus.catalogProductsImported) === products.length
    && Number(previousStatus.marketPricesImported) === prices.length && prices.some(usableReference);
}

function providerCheckpoint(sourceBuild, catalog = {}, previousStatus = {}, completeScope = true) {
  const complete = completeScope && (catalog.groups || []).length > 0
    && (catalog.syncedGroups || []).length === catalog.groups.length && !(catalog.failedGroups || []).length;
  return {
    tcgcsvBuildTimestamp: complete ? providerBuildTimestamp(sourceBuild) : previousStatus.tcgcsvBuildTimestamp || "",
    tcgcsvLatestAvailableBuildTimestamp: providerBuildTimestamp(sourceBuild),
    tcgcsvBuildComplete: complete,
  };
}

function extendedDataObject(product = {}) {
  const out = {};
  for (const entry of product.extendedData || []) {
    const key = normalizeSearch(entry.name || entry.displayName || entry.propertyName || entry.key).replace(/\s+/g, "_");
    if (key) out[key] = entry.value ?? entry.displayValue ?? entry.text ?? "";
  }
  return out;
}

function inferProductType(name = "") {
  const text = normalizeSearch(name);
  if (text.includes("pokemon center") && text.includes("elite trainer box")) return "Pokemon Center Elite Trainer Box";
  if (text.includes("elite trainer box") || /\betb\b/.test(text)) return "Elite Trainer Box";
  if (text.includes("booster box")) return "Booster Box";
  if (text.includes("booster bundle")) return "Booster Bundle";
  if (text.includes("sleeved booster")) return "Sleeved Booster Pack";
  if (text.includes("booster pack")) return "Booster Pack";
  if (text.includes("build") && text.includes("battle") && text.includes("stadium")) return "Build & Battle Stadium";
  if (text.includes("build") && text.includes("battle")) return "Build & Battle Box";
  if (text.includes("3 pack") || text.includes("three pack")) return "3-Pack Blister";
  if (text.includes("checklane")) return "Checklane Blister";
  if (text.includes("blister")) return "Blister Pack";
  if (text.includes("collector chest") || text.includes("collector s chest")) return "Collector's Chest";
  if (text.includes("mini portfolio") || text.includes("4 pocket portfolio")) return "Mini Portfolio";
  if (text.includes("binder collection") || text.includes("9 pocket portfolio")) return "Binder Collection";
  if (text.includes("poster collection")) return "Poster Collection";
  if (text.includes("tech sticker")) return "Tech Sticker Collection";
  if (text.includes("accessory pouch")) return "Accessory Pouch Special Collection";
  if (text.includes("super premium")) return "Super Premium Collection";
  if (text.includes("ultra premium") || /\bupc\b/.test(text)) return "Ultra Premium Collection";
  if (text.includes("premium collection")) return "Premium Collection";
  if (text.includes("special collection")) return "Special Collection";
  if (text.includes("collection")) return "Collection Box";
  if (text.includes("mini tin")) return "Mini Tin";
  if (text.includes("booster tin")) return "Booster Tin";
  if (text.includes("tin")) return "Tin";
  if (text.includes("trainer toolkit") || text.includes("trainer s toolkit")) return "Trainer Toolkit";
  if (text.includes("league battle deck")) return "League Battle Deck";
  if (text.includes("deluxe battle deck")) return "Deluxe Battle Deck";
  if (text.includes("ex battle deck")) return "ex Battle Deck";
  if (text.includes("battle deck")) return "Battle Deck";
  if (text.includes("pencil case")) return "Back to School Pencil Case";
  if (text.includes("knock out")) return "Knock Out Collection";
  if (ACCESSORY_KEYWORDS.some((keyword) => text.includes(keyword))) return "Accessories";
  if (SEALED_KEYWORDS.some((keyword) => text.includes(keyword))) return "Other sealed product";
  return "";
}

function isSealedOrAccessory(product = {}) {
  // A card rarity, collector number or card type means a single card, whatever
  // the name contains: "Dratini", "Fighting Energy" and "Nemona's Backpack" all
  // hold a sealed word (tin, pack). Only rows with none of them are decided by name.
  if (isSingleCard(singleCardEvidence(product, extendedDataObject(product)))) return false;
  const text = normalizeSearch(product.name || product.cleanName);
  return Boolean(inferProductType(text)) || SEALED_KEYWORDS.some((keyword) => text.includes(keyword));
}

function pricingConfidence(price = {}) {
  if (positivePrice(price.marketPrice) && price.productId) return "high";
  if (positivePrice(price.midPrice) && price.productId) return "medium";
  return "unavailable";
}

function imageConfidence(product = {}) {
  if (product.imageUrl && Number(product.imageCount || 0) > 0) return "high";
  if (product.imageUrl) return "medium";
  return "unavailable";
}

function pickPrice(prices = []) {
  if (!prices.length) return {};
  return [...prices].sort((a, b) => {
    const aMarket = positivePrice(a.marketPrice) ? 0 : positivePrice(a.midPrice) ? 1 : 2;
    const bMarket = positivePrice(b.marketPrice) ? 0 : positivePrice(b.midPrice) ? 1 : 2;
    if (aMarket !== bMarket) return aMarket - bMarket;
    const subtypeOrder = ["normal", "sealed", "unlimited", "holofoil", "reverse holofoil"];
    const ai = subtypeOrder.indexOf(normalizeSearch(a.subTypeName));
    const bi = subtypeOrder.indexOf(normalizeSearch(b.subTypeName));
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  })[0] || {};
}

function normalizeTcgCsvSealed(product = {}, group = {}, price = {}, checkedAt = SYNC_TIMESTAMP) {
  const ext = extendedDataObject(product);
  const name = product.cleanName || product.name || "";
  const productType = inferProductType(name) || "Other sealed product";
  const quote = referenceQuote(price);
  const marketPrice = positivePrice(price.marketPrice);
  const midPrice = positivePrice(price.midPrice);
  const lowPrice = positivePrice(price.lowPrice);
  const highPrice = positivePrice(price.highPrice);
  return {
    id: `tcgcsv-${product.productId}`,
    source: "TCGCSV",
    sourceType: "tcgcsv",
    sourceProductId: String(product.productId || ""),
    externalProductId: String(product.productId || ""),
    tcgplayerProductId: String(product.productId || ""),
    catalogType: "sealed",
    catalogItemType: productType === "Accessories" ? "accessory" : "sealed",
    name,
    productName: name,
    cleanName: product.cleanName || name,
    searchName: normalizeSearch(`${name} ${group.name || ""} ${productType} Pokemon TCG`),
    category: "Pokemon",
    game: "Pokemon TCG",
    groupId: String(group.groupId || product.groupId || ""),
    groupName: group.name || "",
    setName: group.name || "",
    setCode: group.abbreviation || "",
    expansion: group.name || "",
    series: "",
    era: "",
    productType,
    productLine: group.name || "",
    sealedSubtype: productType,
    isSealed: productType !== "Accessories",
    is_sealed: productType !== "Accessories",
    isAccessory: productType === "Accessories",
    imageUrl: product.imageUrl || "",
    photoUrl: product.imageUrl || "",
    imageSmall: product.imageUrl || "",
    imageLarge: product.imageUrl || "",
    imageSource: product.imageUrl ? "tcgcsv" : "placeholder",
    imageStatus: product.imageUrl ? "source" : "placeholder",
    imageConfidence: imageConfidence(product),
    productUrl: product.url || "",
    marketUrl: product.url || "",
    sourceUrl: product.url || "",
    upc: ext.upc || ext.gtin || ext.ean || "",
    barcode: ext.upc || ext.gtin || ext.ean || "",
    sku: ext.sku || ext.tcgplayer_sku || ext.pokemon_center_sku || "",
    packCount: ext.pack_count || "",
    msrp: numberOrEmpty(ext.msrp || ext.manufacturer_s_suggested_retail_price),
    msrpPrice: numberOrEmpty(ext.msrp || ext.manufacturer_s_suggested_retail_price),
    marketPrice: marketPrice || midPrice || "",
    marketValue: marketPrice || midPrice || "",
    lowPrice,
    midPrice,
    directLowPrice: positivePrice(price.directLowPrice),
    highPrice,
    marketSource: marketPrice || midPrice ? "TCGCSV" : "Unknown",
    marketStatus: marketPrice || midPrice ? "cached" : "unknown",
    pricingConfidence: pricingConfidence(price),
    marketConfidenceLevel: pricingConfidence(price),
    sourceUpdatedAt: product.modifiedOn || group.modifiedOn || "",
    marketPriceBasis: quote.basis,
    marketLastUpdated: quote.value ? checkedAt : "",
    priceCheckedAt: quote.value ? checkedAt : "",
    releaseDate: product.presaleInfo?.releasedOn || group.publishedOn || "",
    releaseYear: String(product.presaleInfo?.releasedOn || group.publishedOn || "").slice(0, 4),
    lastUpdated: product.modifiedOn || group.modifiedOn || "",
    notes: "Imported from public TCGCSV product and price data. Restock and availability are not implied.",
  };
}

function normalizeTcgCsvCard(product = {}, group = {}, price = {}, checkedAt = SYNC_TIMESTAMP) {
  const ext = extendedDataObject(product);
  const name = product.cleanName || product.name || "";
  const quote = referenceQuote(price);
  return {
    id: `tcgcsv-card-${product.productId}`,
    externalCardId: String(product.productId || ""),
    source: "TCGCSV",
    sourceType: "tcgcsv",
    sourceProductId: String(product.productId || ""),
    tcgplayerProductId: String(product.productId || ""),
    catalogType: "card",
    catalogItemType: "single",
    cardName: name,
    name,
    cleanName: product.cleanName || name,
    searchName: normalizeSearch(`${name} ${group.name || ""} ${ext.number || ""} Pokemon TCG`),
    category: "Pokemon",
    game: "Pokemon TCG",
    groupId: String(group.groupId || product.groupId || ""),
    setName: group.name || "",
    setCode: group.abbreviation || "",
    expansion: group.name || "",
    cardNumber: ext.number || ext.card_number || "",
    setNumber: ext.number || ext.card_number || "",
    rarity: ext.rarity || "",
    // Pokemon, Trainer - Supporter, Basic Fighting Energy. Proof of a single card
    // when the rarity says "None" (World Championship deck cards).
    cardType: ext.card_type || "",
    imageSmall: product.imageUrl || "",
    imageLarge: product.imageUrl || "",
    imageUrl: product.imageUrl || "",
    photoUrl: product.imageUrl || "",
    imageSource: product.imageUrl ? "tcgcsv" : "placeholder",
    imageStatus: product.imageUrl ? "source" : "placeholder",
    imageConfidence: imageConfidence(product),
    tcgplayerUrl: product.url || "",
    productUrl: product.url || "",
    marketUrl: product.url || "",
    marketValueRaw: positivePrice(price.marketPrice),
    marketValueNearMint: quote.value,
    marketPrice: quote.value,
    lowPrice: positivePrice(price.lowPrice),
    midPrice: positivePrice(price.midPrice),
    directLowPrice: positivePrice(price.directLowPrice),
    highPrice: positivePrice(price.highPrice),
    marketSource: quote.value ? "TCGCSV" : "Unknown",
    marketStatus: quote.value ? "cached" : "unknown",
    pricingConfidence: pricingConfidence(price),
    marketConfidenceLevel: pricingConfidence(price),
    sourceUpdatedAt: product.modifiedOn || group.modifiedOn || "",
    marketPriceBasis: quote.basis,
    marketLastUpdated: quote.value ? checkedAt : "",
    priceCheckedAt: quote.value ? checkedAt : "",
    lastUpdated: product.modifiedOn || group.modifiedOn || "",
  };
}

function normalizeMarketPrice(product = {}, group = {}, price = {}, catalogType = "sealed", checkedAt = SYNC_TIMESTAMP) {
  const quote = referenceQuote(price);
  const marketPrice = quote.value;
  return {
    id: `tcgcsv-price-${product.productId}-${slug(price.subTypeName || "normal")}`,
    catalogItemId: catalogType === "card" ? `tcgcsv-card-${product.productId}` : `tcgcsv-${product.productId}`,
    productId: catalogType === "card" ? `tcgcsv-card-${product.productId}` : `tcgcsv-${product.productId}`,
    sourceProductId: String(product.productId || ""),
    sourceGroupId: String(group.groupId || product.groupId || ""),
    tcgplayerProductId: String(product.productId || ""),
    catalogType,
    itemType: catalogType,
    source: "TCGCSV",
    externalSource: "TCGCSV",
    externalId: String(product.productId || ""),
    name: product.cleanName || product.name || "",
    setName: group.name || "",
    productType: catalogType === "card" ? "Card" : inferProductType(product.name || product.cleanName),
    sourceUrl: product.url || "",
    priceType: "market",
    condition: price.subTypeName || "Normal",
    variant: price.subTypeName || "Normal",
    currency: "USD",
    price: marketPrice,
    marketPrice,
    lowPrice: positivePrice(price.lowPrice),
    midPrice: positivePrice(price.midPrice),
    highPrice: positivePrice(price.highPrice),
    directLow: positivePrice(price.directLowPrice),
    directLowPrice: positivePrice(price.directLowPrice),
    marketPriceBasis: quote.basis,
    timestamp: marketPrice ? checkedAt : "",
    priceCheckedAt: marketPrice ? checkedAt : "",
    marketStatus: marketPrice ? "cached" : "unknown",
    pricingConfidence: pricingConfidence(price),
    confidenceScore: pricingConfidence(price) === "high" ? 88 : pricingConfidence(price) === "medium" ? 68 : 0,
    sourceUpdatedAt: product.modifiedOn || group.modifiedOn || "",
    createdAt: marketPrice ? checkedAt : "",
    updatedAt: marketPrice ? checkedAt : "",
  };
}

function normalizeManualSealed(row = {}) {
  const name = row.productName || row.name || "";
  const id = row.id || row.productId || row.externalProductId || `sealed-${slug(name)}-${slug(row.setCode || row.setName)}`;
  return {
    id,
    externalProductId: row.externalProductId || row.external_product_id || "",
    catalogType: "sealed",
    productName: name,
    name,
    productType: row.productType || row.product_type || "Other sealed product",
    setId: row.setId || row.set_id || "",
    setName: row.setName || row.set_name || "",
    setCode: row.setCode || row.set_code || "",
    series: row.series || "",
    era: row.era || row.series || "",
    releaseDate: row.releaseDate || row.release_date || "",
    releaseYear: row.releaseYear || row.release_year || "",
    msrp: row.MSRP || row.msrp || "",
    msrpPrice: numberOrEmpty(row.MSRP || row.msrp),
    upc: row.UPC || row.upc || "",
    barcode: row.UPC || row.upc || "",
    sku: row.SKU || row.sku || "",
    packCount: row.packCount || row.pack_count || "",
    imageUrl: row.imageUrl || row.image_url || "",
    photoUrl: row.imageUrl || row.image_url || "",
    imageSmall: row.imageSmall || row.imageUrl || row.image_url || "",
    imageLarge: row.imageLarge || row.imageUrl || row.image_url || "",
    imageSource: row.imageSource || row.image_source || (row.imageUrl || row.image_url ? "manual" : "placeholder"),
    imageStatus: row.imageStatus || row.image_status || (row.imageUrl || row.image_url ? "manual" : "placeholder"),
    imageConfidence: row.imageUrl || row.image_url ? "medium" : "unavailable",
    marketValue: numberOrEmpty(row.marketValue || row.market_value),
    marketPrice: numberOrEmpty(row.marketPrice || row.marketValue || row.market_value),
    marketSource: row.marketSource || row.market_source || "Unknown",
    marketStatus: row.marketStatus || row.market_status || (row.marketValue || row.market_value ? "manual" : "unknown"),
    pricingConfidence: row.marketValue || row.market_value ? "medium" : "unavailable",
    sourceType: row.sourceType || row.source_type || "manual_csv",
    source: row.source || row.sourceType || row.source_type || "manual_csv",
    sourceId: row.sourceId || row.source_id || "",
    sourceProductId: row.sourceId || row.source_id || "",
    lastUpdated: row.marketLastUpdated || row.market_last_updated || row.updatedAt || row.updated_at || "",
    sourceUpdatedAt: row.marketLastUpdated || row.market_last_updated || "",
    marketLastUpdated: row.marketLastUpdated || row.market_last_updated || "",
    notes: row.notes || "",
  };
}

function mergeProducts(manualRows = [], importedRows = []) {
  const byKey = new Map();
  for (const row of [...manualRows, ...importedRows]) {
    const key = String(row.tcgplayerProductId || row.externalProductId || `${normalizeSearch(row.productName || row.name)}|${normalizeSearch(row.setName)}|${normalizeSearch(row.productType)}`);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, row);
      continue;
    }
    byKey.set(key, {
      ...mergeQuote(existing, row),
      id: existing.id || row.id,
      msrp: existing.msrp || row.msrp,
      msrpPrice: existing.msrpPrice || row.msrpPrice,
      notes: existing.notes || row.notes,
    });
  }
  return [...byKey.values()].sort((a, b) => String(a.productName || a.name).localeCompare(String(b.productName || b.name)) || String(a.id).localeCompare(String(b.id)));
}

const QUOTE_FIELDS = [
  "marketPrice", "marketValue", "marketValueRaw", "marketValueNearMint", "price", "lowPrice", "midPrice", "highPrice",
  "directLow", "directLowPrice", "marketSource", "marketStatus", "pricingConfidence", "marketConfidenceLevel",
  "confidenceScore", "marketPriceBasis", "marketLastUpdated", "priceCheckedAt", "lastPriceChecked", "timestamp",
  "marketValueSource", "marketValueUpdatedAt", "marketPriceReviewedAt",
  "externalSource", "source", "sourceUrl", "currency", "marketCurrency", "priceType",
];
const MONEY_FIELDS = ["lowPrice", "midPrice", "highPrice", "directLow", "directLowPrice"];

function tcgPlayerProductId(row = {}) {
  const tcgCsvSource = /tcgcsv/i.test(String(row.source || row.externalSource || row.sourceType || ""));
  return String(row.tcgplayerProductId || (tcgCsvSource ? row.sourceProductId || row.externalId || row.externalProductId : "") || "");
}

function catalogIdentity(row = {}) {
  const providerId = tcgPlayerProductId(row);
  return providerId ? `tcgplayer:${providerId}` : `id:${row.id || ""}`;
}

function usableReference(row = {}) {
  return positivePrice(row.marketPrice) || positivePrice(row.marketValue) || positivePrice(row.marketValueNearMint)
    || positivePrice(row.marketValueRaw) || positivePrice(row.price) || positivePrice(row.midPrice);
}

function manualQuote(row = {}) {
  return Boolean(usableReference(row)) && (String(row.marketStatus || "").toLowerCase() === "manual"
    || /manual|admin/i.test(String(row.marketValueSource || row.marketSource || row.externalSource || row.sourceType || "")));
}

function quoteObservation(row = {}) {
  const value = row.priceCheckedAt || row.timestamp || row.marketLastUpdated || row.lastPriceChecked || row.lastMarketUpdate;
  const parsed = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function quoteCurrency(row = {}) {
  return String(row.marketCurrency || row.currency || "USD").toUpperCase();
}

// Feed rows cannot replace user/admin values or make an absent quote appear newly checked.
function keepsPreviousQuote(previous, incoming) {
  const previousObservedAt = quoteObservation(previous);
  const incomingObservedAt = quoteObservation(incoming);
  const olderOrUnknown = Boolean(usableReference(previous)) && previousObservedAt !== null
    && (incomingObservedAt === null || incomingObservedAt < previousObservedAt);
  const differentCurrency = Boolean(usableReference(previous)) && quoteCurrency(previous) !== quoteCurrency(incoming);
  return manualQuote(previous) || !usableReference(incoming) || olderOrUnknown || differentCurrency;
}

function mergeQuote(previous, incoming) {
  const merged = { ...previous, ...incoming, id: previous.id || incoming.id };
  if (keepsPreviousQuote(previous, incoming)) {
    for (const field of QUOTE_FIELDS) {
      if (Object.hasOwn(previous, field)) merged[field] = previous[field];
      else delete merged[field];
    }
    if (Object.hasOwn(previous, "updatedAt")) merged.updatedAt = previous.updatedAt;
  } else {
    for (const field of MONEY_FIELDS) {
      if (!positivePrice(incoming[field]) && positivePrice(previous[field])) merged[field] = previous[field];
    }
  }
  if (previous.createdAt) merged.createdAt = previous.createdAt;
  return merged;
}

// A stored row that was filed as sealed only because of its name (Dratini,
// Fighting Energy and Brock's Scouting hold "tin") becomes the feed's card row.
// Its record ID and last good quote are kept; the sealed-only fields (product
// type "Tin", pack count) go. Returns null when the feed row is not such a
// correction.
function refiledAsSingleCard(previous = {}, incoming = {}) {
  if (previous.catalogType === "card" || incoming.catalogType !== "card") return null;
  if (!isSingleCard({ cardNumber: incoming.cardNumber, rarity: incoming.rarity, cardType: incoming.cardType })) return null;
  const keepQuote = keepsPreviousQuote(previous, incoming);
  const merged = mergeQuote(previous, incoming);
  for (const field of Object.keys(previous)) {
    if (Object.hasOwn(incoming, field) || ["id", "createdAt", "updatedAt"].includes(field)) continue;
    if (keepQuote && QUOTE_FIELDS.includes(field)) continue;
    delete merged[field];
  }
  return { ...merged, catalogType: "card" };
}

/** Merge an independently validated feed with the last good files; absence never means deletion. */
function preserveLastGoodCatalog(previous = {}, incoming = {}) {
  const freshProducts = [...(incoming.sealedProducts || []), ...(incoming.cards || [])];
  const freshPrices = incoming.marketPrices || [];
  if (!(incoming.syncedGroups || []).length || !freshProducts.length || !freshPrices.some(usableReference)) {
    throw new Error("The price feed contained no usable completed group. Existing catalog and prices were kept.");
  }
  const products = new Map();
  const productKeys = new Map();
  const refiledCards = new Set();
  for (const row of [...(previous.sealed || []), ...(previous.cards || [])]) {
    const key = row.id || catalogIdentity(row);
    products.set(key, row);
    if (!productKeys.has(catalogIdentity(row))) productKeys.set(catalogIdentity(row), key);
  }
  for (const row of freshProducts) {
    const identity = catalogIdentity(row);
    const key = productKeys.get(identity) || row.id || identity;
    const prior = products.get(key);
    const refiled = prior ? refiledAsSingleCard(prior, row) : null;
    if (refiled && tcgPlayerProductId(row)) refiledCards.add(tcgPlayerProductId(row));
    products.set(key, !prior ? row
      : refiled || { ...mergeQuote(prior, row), catalogType: prior.catalogType || row.catalogType });
    productKeys.set(identity, key);
  }
  const catalogIds = new Map();
  for (const row of products.values()) {
    const key = tcgPlayerProductId(row);
    if (key && !catalogIds.has(key)) catalogIds.set(key, row.id);
  }
  const priceKey = (row) => {
    const providerId = tcgPlayerProductId(row);
    if (!providerId) return `id:${row.id || row.catalogItemId || row.productId || ""}`;
    return [String(row.externalSource || row.source || "TCGCSV").toLowerCase(), providerId,
      normalizeSearch(row.variant || row.condition || "normal"), row.priceType || "market", row.currency || "USD"].join("|");
  };
  const prices = new Map();
  const priceKeys = new Map();
  for (const row of previous.marketPrices || []) {
    const key = row.id || priceKey(row);
    prices.set(key, row);
    if (!priceKeys.has(priceKey(row))) priceKeys.set(priceKey(row), key);
  }
  for (const row of freshPrices) {
    if (!usableReference(row)) continue;
    const identity = priceKey(row);
    let key = priceKeys.get(identity) || row.id || identity;
    let prior = prices.get(key);
    // Old IDs remain valid even when a different source/currency uses the same provider ID.
    if (prior && priceKey(prior) !== identity) {
      key = `${row.id || "price"}-${slug(identity)}`;
      prior = prices.get(key);
    }
    const catalogId = catalogIds.get(tcgPlayerProductId(row)) || row.catalogItemId || row.productId;
    prices.set(key, { ...(prior ? mergeQuote(prior, row) : { ...row, id: key }), catalogItemId: catalogId, productId: catalogId });
    priceKeys.set(identity, key);
  }
  return {
    ...incoming,
    sealedProducts: [...products.values()].filter((row) => row.catalogType !== "card"),
    cards: [...products.values()].filter((row) => row.catalogType === "card"),
    // A stored price row the feed did not refresh still follows its card to the cards side.
    marketPrices: [...prices.values()].map((row) => (refiledCards.has(tcgPlayerProductId(row)) && row.catalogType !== "card"
      ? { ...row, catalogType: "card", itemType: "card", productType: "Card" } : row)),
  };
}

function normalizeTcgCsvGroup(productsPayload, pricesPayload, group, checkedAt = SYNC_TIMESTAMP) {
  if (productsPayload?.success === false || pricesPayload?.success === false
    || !Array.isArray(productsPayload?.results) || !productsPayload.results.length
    || !Array.isArray(pricesPayload?.results) || !pricesPayload.results.length) {
    throw new Error("The group returned empty or malformed product/price data.");
  }
  const products = productsPayload.results.filter((row) => row && /^\d+$/.test(String(row.productId || "")) && (row.cleanName || row.name));
  if (products.length !== productsPayload.results.length
    || new Set(products.map((row) => String(row.productId))).size !== products.length
    || (Number.isFinite(productsPayload.totalItems) && productsPayload.totalItems !== products.length)) {
    throw new Error("The group product list is incomplete or malformed.");
  }
  const pricesByProduct = new Map();
  for (const price of pricesPayload.results) {
    if (!price || !referenceQuote(price).value) continue;
    const key = String(price.productId || "");
    if (!pricesByProduct.has(key)) pricesByProduct.set(key, []);
    pricesByProduct.get(key).push(price);
  }
  const result = { sealedProducts: [], cards: [], marketPrices: [] };
  for (const product of products) {
    const price = pickPrice(pricesByProduct.get(String(product.productId)) || []);
    const catalogType = isSealedOrAccessory(product) ? "sealed" : "card";
    if (catalogType === "sealed") result.sealedProducts.push(normalizeTcgCsvSealed(product, group, price, checkedAt));
    else result.cards.push(normalizeTcgCsvCard(product, group, price, checkedAt));
    // Keep each real printing quote. The product's default quote remains picked
    // by the established policy; adding variants must not change that default.
    for (const versionPrice of pricesByProduct.get(String(product.productId)) || []) {
      if (referenceQuote(versionPrice).value) result.marketPrices.push(normalizeMarketPrice(product, group, versionPrice, catalogType, checkedAt));
    }
  }
  if (!result.marketPrices.length) throw new Error("The group contained no usable price joined to a product ID.");
  return result;
}

async function syncTcgCsvCatalog({ fetcher = fetchJson, pause = sleep, now = () => new Date().toISOString(),
  readSeedRows = () => readCsv(path.join(seedCatalogDir, "sealed-products.csv")) } = {}) {
  const groupsPayload = await fetcher(`${TCGCSV_BASE}/${POKEMON_CATEGORY_ID}/groups`);
  if (groupsPayload?.success === false || !Array.isArray(groupsPayload?.results) || !groupsPayload.results.length) {
    throw new Error("The price feed returned no usable groups. Existing catalog and prices were kept.");
  }
  const allGroups = groupsPayload.results.filter((group) => group && /^\d+$/.test(String(group.groupId || "")))
    .sort((a, b) => new Date(b.modifiedOn || b.publishedOn || 0) - new Date(a.modifiedOn || a.publishedOn || 0));
  if (allGroups.length !== groupsPayload.results.length
    || new Set(allGroups.map((group) => String(group.groupId))).size !== allGroups.length
    || (Number.isFinite(groupsPayload.totalItems) && groupsPayload.totalItems !== allGroups.length)) {
    throw new Error("The provider group list is incomplete. Existing catalog and prices were kept.");
  }
  const explicitGroupIds = String(process.env.TCGCSV_GROUP_IDS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const groups = explicitGroupIds.length
    ? allGroups.filter((group) => explicitGroupIds.includes(String(group.groupId)))
    : DEFAULT_GROUP_LIMIT > 0
      ? allGroups.slice(0, DEFAULT_GROUP_LIMIT)
      : allGroups;
  const sealed = [];
  const cards = [];
  const marketPrices = [];
  const failedGroups = [];
  const syncedGroups = [];

  for (const group of groups) {
    try {
      const [productsPayload, pricesPayload] = await Promise.all([
        fetcher(`${TCGCSV_BASE}/${POKEMON_CATEGORY_ID}/${group.groupId}/products`),
        fetcher(`${TCGCSV_BASE}/${POKEMON_CATEGORY_ID}/${group.groupId}/prices`),
      ]);
      const normalized = normalizeTcgCsvGroup(productsPayload, pricesPayload, group, now());
      sealed.push(...normalized.sealedProducts);
      cards.push(...normalized.cards);
      marketPrices.push(...normalized.marketPrices);
      syncedGroups.push(group);
      await pause(REQUEST_DELAY_MS);
    } catch (error) {
      failedGroups.push({ groupId: group.groupId, name: group.name, error: error.message || String(error) });
    }
  }

  if (!syncedGroups.length || !marketPrices.length) {
    throw new Error("Every selected price group failed or contained no usable quote. Existing catalog and prices were kept.");
  }
  const manualSealed = (await readSeedRows()).map(normalizeManualSealed);
  return {
    groups: allGroups,
    syncedGroups,
    sealedProducts: mergeProducts(manualSealed, sealed),
    cards: cards.sort((a, b) => String(a.setName).localeCompare(String(b.setName)) || String(a.cardName).localeCompare(String(b.cardName))),
    marketPrices: marketPrices.sort((a, b) => String(a.catalogItemId).localeCompare(String(b.catalogItemId)) || String(a.variant).localeCompare(String(b.variant))),
    failedGroups,
  };
}

// Chains are told apart by whole words in the brand, operator or name tag
// (normalized: "Sam's Club" -> "sam s club"), never by a few letters, so
// "Samaritan House" is not Sam's Club and "Cardenas Markets" is not a card shop.
// A chain is only that chain when the OpenStreetMap shop type fits it: a
// "Target Sports" gun shop or a Walmart's own pharmacy is not the store.
const CHAIN_RULES = [
  { chain: "Walmart", pattern: /\bwal ?mart\b/, alsoNamed: /\bneighborhood market\b|\bsupercenter\b/, shops: ["supermarket", "department_store", "general", "variety_store", "wholesale", "convenience"] },
  { chain: "Target", pattern: /\btarget\b/, alsoNamed: /\bsupertarget\b/, shops: ["department_store", "supermarket", "general", "variety_store"] },
  { chain: "Best Buy", pattern: /\bbest buy\b/, shops: ["electronics", "computer", "department_store", "appliance"] },
  { chain: "Barnes & Noble", pattern: /\bbarnes (and )?noble\b/, shops: ["books", "stationery"] },
  { chain: "GameStop", pattern: /\bgame ?stop\b/, shops: ["video_games", "games", "electronics", "toys", "computer"] },
  { chain: "Sam's Club", pattern: /\bsam s club\b|\bsams club\b/, alsoNamed: /^sam s$/, shops: ["wholesale", "supermarket", "department_store"] },
  { chain: "BJ's Wholesale Club", pattern: /\bbj s\b|\bbjs\b/, shops: ["wholesale", "supermarket", "department_store"] },
  { chain: "Costco", pattern: /\bcostco\b/, shops: ["wholesale", "supermarket", "department_store"] },
  { chain: "Five Below", pattern: /\bfive below\b/, shops: ["variety_store", "department_store", "discount", "gift", "toys", "general"] },
  { chain: "Dollar General", pattern: /\bdollar general\b/, alsoNamed: /\bdg market\b/, shops: ["variety_store", "convenience", "discount", "general", "supermarket", "department_store"] },
  { chain: "Family Dollar", pattern: /\bfamily dollar\b/, shops: ["variety_store", "convenience", "discount", "general", "supermarket", "department_store"] },
  { chain: "Dollar Tree", pattern: /\bdollar tree\b/, shops: ["variety_store", "convenience", "discount", "general", "supermarket", "department_store"] },
  { chain: "Kohl's", pattern: /\bkohl s\b|\bkohls\b/, shops: ["department_store", "clothes"] },
  { chain: "Michaels", pattern: /\bmichaels\b/, alsoNamed: /\bmichael s\b/, shops: ["craft", "art", "frame", "hobby"] },
  { chain: "Hobby Lobby", pattern: /\bhobby lobby\b/, shops: ["craft", "art", "frame", "hobby", "department_store"] },
  { chain: "DICK'S Sporting Goods", pattern: /\bdick ?s (sporting|house of sport)\b|^dick s$/, shops: ["sports", "outdoor", "department_store"] },
  { chain: "Walgreens", pattern: /\bwalgreens?\b/, alsoNamed: /\bduane reade\b/, shops: ["chemist", "pharmacy", "convenience", "variety_store", "health"], pharmacy: true },
  { chain: "CVS", pattern: /\bcvs\b/, alsoNamed: /\blongs drugs\b/, shops: ["chemist", "pharmacy", "convenience", "variety_store", "health"], pharmacy: true },
  { chain: "Meijer", pattern: /\bmeijer\b/, shops: ["supermarket", "department_store", "general"] },
];

// Departments and services inside a chain store, or chain sites that are not
// shops. Pharmacy chains keep "Pharmacy" (it is their store name).
const CHAIN_SUB_DEPARTMENT_WORDS = /\b(pharmacy|garden cent(er|re)|auto( care)? cent(er|re)|auto care|tires?|vision cent(er|re)|optical|eye care|fuel( station)?|gas( station)?|pick ?up|photo|money cent(er|re)|bakery|deli|liquor|wine|clinic|minuteclinic|portrait|distribution|fulfil?lment|corporate|headquarters|offices?|parking|car wash|food court|tech cent(er|re)|optometr\w*)\b/;
const PHARMACY_CHAIN_SITE_WORDS = /\b(distribution|fulfil?lment|bulk|corporate|headquarters|offices?|clinic|minuteclinic|parking|warehouse)\b/;

// OpenStreetMap shop types that are themselves game, card or comic shops.
const LOCAL_SHOP_TYPES = ["games", "video_games", "comics", "anime"];
// Shop types kept only when the name says games, cards or comics ("hobby"
// also covers model trains, dance supplies and stamp shops; "collector" is
// where most sports-card and card shops are mapped).
const GENERAL_SHOP_TYPES = ["toys", "books", "department_store", "supermarket", "variety_store", "chemist", "craft", "sports", "wholesale", "collector", "hobby"];
const LOCAL_SHOP_WORDS = /\b(cards?|collectibles?|comics?|hobby|hobbies|hobbytown|games?|gaming|gamers?|tcg|ccg|pokemon)\b/;
// Server-side prefilter for the same words (Overpass has no word boundaries;
// the exact check above runs on every row that comes back).
const LOCAL_SHOP_NAME_PREFILTER = "card|collect|comic|hobb|game|gaming|tcg|ccg|pokemon|pokémon";

// Rows that are places, not shops: streets named "Walmart Way", bus stops,
// parking, fuel stations, offices, shooting ranges named for targets.
const NOT_A_SHOP_KEYS = ["highway", "railway", "public_transport", "route", "landuse", "leisure", "place", "boundary", "natural", "waterway", "aeroway", "power", "office", "man_made", "military", "tourism", "historic", "emergency", "healthcare", "club", "parking", "craft", "sport", "advertising", "disused:shop", "was:shop"];

function shopTypes(tags = {}) {
  return String(tags.shop || "").toLowerCase().split(";").map((value) => value.trim()).filter(Boolean);
}

// True when the element is a place where things are sold (or has nothing that
// says otherwise, like a node tagged only with a chain's name and brand).
function isShopElement(tags = {}) {
  if (shopTypes(tags).some((type) => !["no", "vacant", "disused"].includes(type))) return true;
  if (tags.amenity) return tags.amenity === "pharmacy";
  return !NOT_A_SHOP_KEYS.some((key) => tags[key]);
}

function chainRuleFor(value = "") {
  const text = normalizeSearch(value);
  return text ? CHAIN_RULES.find((rule) => rule.pattern.test(text)) || null : null;
}

function isLocalCardShop(tags = {}) {
  const types = shopTypes(tags);
  if (types.some((type) => LOCAL_SHOP_TYPES.includes(type))) return true;
  if (!types.some((type) => GENERAL_SHOP_TYPES.includes(type))) return false;
  return LOCAL_SHOP_WORDS.test(normalizeSearch(`${tags.name || ""} ${tags.brand || ""}`));
}

// Which chain a tagged element is, "Local Game / Card Store", or "" when it is
// neither (the row is then dropped). The brand tag wins over the name.
function storeChainForTags(tags = {}) {
  const name = tags.name || tags.brand || tags.operator || "";
  const rule = chainRuleFor(tags.brand) || chainRuleFor(tags.operator) || chainRuleFor(name);
  if (rule) {
    const types = shopTypes(tags);
    const nameText = normalizeSearch(name);
    const fitsShop = types.length
      ? types.some((type) => rule.shops.includes(type))
      : !tags.amenity || (rule.pharmacy && tags.amenity === "pharmacy");
    const department = rule.pharmacy ? PHARMACY_CHAIN_SITE_WORDS.test(nameText) : CHAIN_SUB_DEPARTMENT_WORDS.test(nameText);
    // A brand or operator tag alone is not enough when the shop goes by another
    // name: "Paper Source" (Barnes & Noble), "Community Pharmacy" (Walgreens),
    // college bookstores, or a mistagged cinema shop. Known store formats stay.
    const namedOtherwise = Boolean(tags.name) && !rule.pattern.test(nameText) && !rule.alsoNamed?.test(nameText);
    if (fitsShop && !department && !namedOtherwise) return rule.chain;
  }
  return isLocalCardShop(tags) ? LOCAL_SHOP_CHAIN : "";
}

function storeAddress(tags = {}) {
  return [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
}

function storeCity(tags = {}) {
  return tags["addr:city"] || tags["is_in:city"] || tags["addr:county"] || "";
}

function osmStoreFromElement(element = {}, defaultState = "Virginia") {
  const tags = element.tags || {};
  const name = tags.name || tags.brand || tags.operator || "";
  // "" for anything that is not a shop or not a chain / local card shop; such rows are dropped.
  const chain = isShopElement(tags) ? storeChainForTags(tags) : "";
  const lat = element.lat ?? element.center?.lat ?? "";
  const lon = element.lon ?? element.center?.lon ?? "";
  const store = {
    id: `osm-${element.type}-${element.id}`,
    storeId: `osm-${element.type}-${element.id}`,
    source: "OpenStreetMap Overpass",
    sourcePlaceId: `${element.type}/${element.id}`,
    osmId: String(element.id || ""),
    chain,
    retailer: chain,
    storeName: name,
    name,
    normalizedName: normalizeSearch(`${chain} ${name}`),
    nickname: "",
    address: storeAddress(tags),
    city: storeCity(tags),
    state: tags["addr:state"] || defaultState,
    zip: tags["addr:postcode"] || "",
    zipCode: tags["addr:postcode"] || "",
    postalCode: tags["addr:postcode"] || "",
    latitude: lat,
    longitude: lon,
    phone: tags.phone || tags["contact:phone"] || "",
    website: tags.website || tags["contact:website"] || "",
    region: "",
    county: tags["addr:county"] || "",
    categories: [tags.shop, tags.amenity, tags.brand].filter(Boolean),
    tags: {
      shop: tags.shop || "",
      amenity: tags.amenity || "",
      brand: tags.brand || "",
      operator: tags.operator || "",
    },
    confidence: "directory_match",
    sourceConfidence: "directory_match",
    source_confidence: "directory_match",
    directorySourceLabel: STORE_DIRECTORY_SOURCE_LABELS.directory_match,
    directory_source_label: STORE_DIRECTORY_SOURCE_LABELS.directory_match,
    restockSignalStatus: "not_verified_restock_signal",
    restock_signal_status: "not_verified_restock_signal",
    pokemonConfidence: "unknown",
    pokemonStockLikelihood: "unknown",
    carriesPokemonLikely: STORE_CHAIN_PATTERNS.some((pattern) => normalizeSearch(chain).includes(normalizeSearch(pattern))) || /card|hobby|game|toy|book/.test(normalizeSearch(`${tags.shop || ""} ${name}`)),
    storeType: tags.shop || "Retail",
    type: tags.shop || "Retail",
    notes: "Directory match from OpenStreetMap. Restock days, truck days, and purchase limits stay Unknown until Scout reports verify them.",
    sourceUpdatedAt: SYNC_TIMESTAMP,
    updatedAt: SYNC_TIMESTAMP,
    createdAt: SYNC_TIMESTAMP,
  };
  const aliases = storeDirectoryAliases(store);
  return { ...store, aliases, searchAliases: aliases, search_aliases: aliases };
}

// A kept row is one of the chains or a local game / card shop (osmStoreFromElement
// has already decided which, from the element's tags).
function isRelevantOsmStore(store = {}) {
  const chain = String(store.chain || store.retailer || "");
  return chain === LOCAL_SHOP_CHAIN || STORE_CHAIN_PATTERNS.includes(chain);
}

// One store mapped twice (a point and its building outline, or two points) is
// one row: same chain, or same local shop name, within about 150 m. The row
// with the fuller address wins; nothing is merged across chains.
function dedupeNearbyStores(stores = [], meters = 150) {
  const cell = meters / 111_000;
  const buckets = new Map();
  const kept = [];
  const filled = (store) => ["address", "city", "zip", "phone"].filter((key) => store[key]).length;
  const sorted = [...stores].sort((a, b) => filled(b) - filled(a) || String(a.id).localeCompare(String(b.id)));
  for (const store of sorted) {
    const lat = Number(store.latitude);
    const lon = Number(store.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (!lat && !lon)) { kept.push(store); continue; }
    const key = store.chain === LOCAL_SHOP_CHAIN ? `${store.chain}|${normalizeSearch(store.name)}` : store.chain;
    const gy = Math.floor(lat / cell);
    const gx = Math.floor(lon / cell);
    let duplicate = false;
    for (let dy = -1; dy <= 1 && !duplicate; dy += 1) {
      for (let dx = -1; dx <= 1 && !duplicate; dx += 1) {
        for (const other of buckets.get(`${key}|${gy + dy}|${gx + dx}`) || []) {
          const dLat = (lat - other.lat) * 111_000;
          const dLon = (lon - other.lon) * 111_000 * Math.cos((lat * Math.PI) / 180);
          if (Math.hypot(dLat, dLon) <= meters) { duplicate = true; break; }
        }
      }
    }
    if (duplicate) continue;
    const bucketKey = `${key}|${gy}|${gx}`;
    buckets.set(bucketKey, [...(buckets.get(bucketKey) || []), { lat, lon }]);
    kept.push(store);
  }
  return kept;
}

// stateName limits seeds to one state; files without a state count as Virginia.
async function readExistingStoreSeeds(stateName = "", stateCode = "") {
  const fileNames = (await fs.readdir(seedStoreDir)).filter((fileName) => fileName.endsWith(".json")).sort();
  const rows = [];
  for (const fileName of fileNames) {
    const parsed = await readJson(path.join(seedStoreDir, fileName), { stores: [] });
    for (const store of parsed.stores || []) {
      const seedState = String(store.state || parsed.state || "Virginia").toLowerCase();
      if (stateName && ![stateName.toLowerCase(), stateCode.toLowerCase()].includes(seedState)) continue;
      rows.push({
        ...store,
        id: `seed-${slug(`${store.chain || store.retailer}-${store.address}-${store.city}-${store.zip || store.zipCode}`)}`,
        source: parsed.source || fileName,
        region: store.region || parsed.region || "",
        state: store.state || parsed.state || "Virginia",
        confidence: store.confidence || "local_seed",
        sourceConfidence: store.sourceConfidence || store.source_confidence || store.confidence || "local_seed",
        source_confidence: store.source_confidence || store.sourceConfidence || store.confidence || "local_seed",
        directorySourceLabel: store.directorySourceLabel || store.directory_source_label || STORE_DIRECTORY_SOURCE_LABELS.local_seed,
        directory_source_label: store.directory_source_label || store.directorySourceLabel || STORE_DIRECTORY_SOURCE_LABELS.local_seed,
        restockSignalStatus: store.restockSignalStatus || store.restock_signal_status || "not_verified_restock_signal",
        restock_signal_status: store.restock_signal_status || store.restockSignalStatus || "not_verified_restock_signal",
        aliases: storeDirectoryAliases(store),
        sourceUpdatedAt: SYNC_TIMESTAMP,
      });
    }
  }
  return rows;
}

function storeMergeKey(store = {}) {
  const address = normalizeSearch(store.address);
  if (address) return `${normalizeSearch(store.chain || store.retailer)}|${address}|${normalizeSearch(store.city)}|${store.zip || store.zipCode || store.postalCode || ""}`;
  // Without a street address, keep separate locations of the same chain apart
  // by rounded coordinates (about 100 m) instead of collapsing them.
  const lat = Number(store.latitude);
  const lon = Number(store.longitude);
  const spot = Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon) ? `|${lat.toFixed(3)},${lon.toFixed(3)}` : "";
  return `${normalizeSearch(store.chain || store.retailer)}|${normalizeSearch(store.name || store.storeName)}|${normalizeSearch(store.city)}|${store.zip || store.zipCode || store.postalCode || ""}${spot}`;
}

function mergeStores(seedStores = [], osmStores = []) {
  const byKey = new Map();
  for (const store of [...osmStores, ...seedStores]) {
    const key = storeMergeKey(store);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, store);
      continue;
    }
    byKey.set(key, {
      ...existing,
      ...store,
      id: store.id || existing.id,
      storeId: store.storeId || existing.storeId,
      source: [existing.source, store.source].filter(Boolean).join(" + "),
      nickname: store.nickname || existing.nickname || "",
      notes: store.notes || existing.notes,
      confidence: store.confidence || existing.confidence,
    });
  }
  return [...byKey.values()].sort((a, b) =>
    String(a.chain || a.retailer).localeCompare(String(b.chain || b.retailer)) ||
    String(a.city || "").localeCompare(String(b.city || "")) ||
    String(a.name || a.storeName || "").localeCompare(String(b.name || b.storeName || ""))
  );
}

// Chain names as Overpass should match them: apostrophes may be curly or
// missing ("Kohl’s", "Sams Club"). Loose on purpose; storeChainForTags decides.
const OVERPASS_CHAIN_NAMES = "Target|Wal.?mart|Game ?Stop|Barnes|Best Buy|Costco|Sam.?s Club|BJ.?s|Walgreens|CVS|Dollar General|Family Dollar|Dollar Tree|Five Below|Dick.?s|Hobby Lobby|Michaels|Kohl.?s|Meijer";

// Asks only for elements that can pass the filters above: anything named or
// branded like a chain, every game / comic / hobby shop, and general shops
// whose name or brand mentions games, cards or comics.
// With a box ([south, west, north, east]) only that part of the state is asked for.
function overpassQuery(stateCode = "VA", box = null) {
  const general = GENERAL_SHOP_TYPES.join("|");
  const where = box ? `(area.searchArea)(${box.join(",")})` : "(area.searchArea)";
  return `
[out:json][timeout:300];
area["ISO3166-2"="US-${stateCode}"][admin_level=4]->.searchArea;
(
  nwr["name"~"${OVERPASS_CHAIN_NAMES}",i]${where};
  nwr["brand"~"${OVERPASS_CHAIN_NAMES}",i]${where};
  nwr["shop"]["operator"~"${OVERPASS_CHAIN_NAMES}",i]${where};
  nwr["shop"~"${LOCAL_SHOP_TYPES.join("|")}",i]${where};
  nwr["shop"~"${general}",i]["name"~"${LOCAL_SHOP_NAME_PREFILTER}",i]${where};
  nwr["shop"~"${general}",i]["brand"~"${LOCAL_SHOP_NAME_PREFILTER}",i]${where};
);
out center tags;
`;
}

// A big state's query can run past Overpass's 300 s limit (Texas and Florida did,
// Nov 28 2026), so it can be asked for in parts: a grid over the state's rough box,
// padded 2 degrees so nothing at the edge is missed. The state area still decides
// what is in the state; a store on a line between two parts comes back twice and
// is kept once.
function stateQueryBoxes(bounds, parts = 1) {
  if (!Array.isArray(bounds) || parts <= 1) return [null];
  const [south, west, north, east] = [bounds[0] - 2, bounds[1] - 2, bounds[2] + 2, bounds[3] + 2];
  const columns = Math.ceil(Math.sqrt(parts));
  const rows = Math.ceil(parts / columns);
  const boxes = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      boxes.push([
        south + ((north - south) * row) / rows,
        west + ((east - west) * column) / columns,
        south + ((north - south) * (row + 1)) / rows,
        west + ((east - west) * (column + 1)) / columns,
      ].map((value) => Number(value.toFixed(4))));
    }
  }
  return boxes;
}

async function syncStateStores(stateName = "Virginia", { timeoutMs = FETCH_TIMEOUT_MS, fetcher = fetchJson, parts = 1 } = {}) {
  const { getStoreDirectoryState } = await import("../src/data/storeStates.js");
  const { US_STATE_BOUNDS } = await import("../src/data/usStates.js");
  const state = getStoreDirectoryState(stateName);
  if (!state) throw new Error("Choose a valid US state or DC before importing stores.");
  stateName = state.name;
  const stateCode = state.code;
  const seedStores = await readExistingStoreSeeds(stateName, stateCode);
  if (String(process.env.SKIP_OVERPASS || "").toLowerCase() === "true") {
    return { stores: mergeStores(seedStores, []), importedFromOverpass: 0, overpassError: "" };
  }
  try {
    const boxes = stateQueryBoxes(US_STATE_BOUNDS[stateCode], parts);
    const elements = new Map();
    for (const [index, box] of boxes.entries()) {
      const body = new URLSearchParams({ data: overpassQuery(stateCode, box) });
      const payload = await fetcher(process.env.OVERPASS_URL || "https://overpass-api.de/api/interpreter", {
        method: "POST",
        body,
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      }, 2, { part: index + 1, parts: boxes.length });
      if (!Array.isArray(payload?.elements) || payload.remark) throw new Error("The store directory response was incomplete. Cached stores were kept.");
      for (const element of payload.elements) elements.set(`${element.type}/${element.id}`, element);
    }
    const matchedStores = [...elements.values()]
      .map((element) => osmStoreFromElement(element, stateName))
      .filter((store) => store.name && store.chain && (store.latitude || store.longitude || store.address))
      .filter(isRelevantOsmStore);
    const osmStores = dedupeNearbyStores(matchedStores);
    if (!osmStores.length) throw new Error("The store directory returned no usable locations. Cached stores were kept.");
    return { stores: mergeStores(seedStores, osmStores), importedFromOverpass: osmStores.length, overpassError: "" };
  } catch (error) {
    return { stores: mergeStores(seedStores, []), importedFromOverpass: 0, overpassError: error.message || String(error) };
  }
}

function chainCounts(stores = []) {
  return stores.reduce((counts, store) => {
    const key = store.chain || store.retailer || "Unknown";
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
}

function buildCatalogSyncStatus({ catalog = {}, stores = {}, aliasesImported = 0 } = {}) {
  const products = [...(catalog.sealedProducts || []), ...(catalog.cards || [])];
  const productIds = new Set(products.map((item) => String(item.id || "")).filter(Boolean));
  const joinedMarketPrices = (catalog.marketPrices || []).filter((price) =>
    productIds.has(String(price.catalogItemId || price.productId || ""))
  );
  const productsWithReferencePrice = new Set(
    joinedMarketPrices
      .filter((price) => Number(price.marketPrice || price.price || 0) > 0)
      .map((price) => String(price.catalogItemId || price.productId || ""))
  );
  const productsWithPhotos = products.filter((item) =>
    item.imageUrl || item.photoUrl || item.imageSmall || item.imageLarge
  ).length;
  const totalProducts = products.length;

  return {
    lastImportedAt: SYNC_TIMESTAMP,
    source: "tcgcsv-plus-local-seeds",
    marketPriceSource: "TCGCSV public product/price JSON",
    tcgcsvCategoryId: POKEMON_CATEGORY_ID,
    tcgcsvGroupsAvailable: (catalog.groups || []).length,
    tcgcsvGroupsSynced: (catalog.syncedGroups || []).length,
    catalogProductsImported: totalProducts,
    cardsImported: (catalog.cards || []).length,
    sealedProductsImported: (catalog.sealedProducts || []).length,
    marketPricesImported: (catalog.marketPrices || []).length,
    marketPricesJoinedByProductId: joinedMarketPrices.length,
    referencePriceJoinCoverage: (catalog.marketPrices || []).length
      ? Number((joinedMarketPrices.length / catalog.marketPrices.length).toFixed(4))
      : 0,
    aliasesImported,
    productsWithPhotos,
    productsMissingPhotos: Math.max(totalProducts - productsWithPhotos, 0),
    productsWithReferencePrices: productsWithReferencePrice.size,
    productsMissingReferencePrices: Math.max(totalProducts - productsWithReferencePrice.size, 0),
    priceFallbackLabel: "Price data unavailable",
    imageFallbackLabel: "Code 3 TCG product placeholder",
    photoSourcePolicy: "Use source image URLs when provided by public catalog data; otherwise render the branded app placeholder.",
    pricingPolicy: "Use productId joins for reference prices. Fallback matching is low-confidence and must not power automatic fair-price claims.",
    dailyRefreshCommand: "npm.cmd run sync:market-prices",
    schedulingStatus: SCHEDULER_SOURCE === "github-actions-daily" ? "github-actions-daily" : "manual-script-only",
    schedulerSource: SCHEDULER_SOURCE,
    schedulingNotes: SCHEDULER_SOURCE === "github-actions-daily"
      ? "Daily GitHub Actions workflow runs the trusted public TCGCSV refresh, commits generated catalog/price JSON changes to main, and lets Vercel deploy through Git integration."
      : "Run manually with npm.cmd run sync:market-prices, or let the daily GitHub Actions workflow refresh and commit generated data after it is enabled on GitHub.",
    virginiaStoresImported: (stores.stores || []).length,
    virginiaStoresFromOverpass: stores.importedFromOverpass || 0,
    virginiaStoreCountsByChain: chainCounts(stores.stores || []),
    failedTcgcsvGroups: catalog.failedGroups || [],
    overpassError: stores.overpassError || "",
    notes: "Generated from public TCGCSV product/price JSON and cached Virginia store directory data. No retailer scraping and no TCGplayer page scraping. Pricing is reference data, not a live offer.",
  };
}

async function writeGenerated(fileName, data) {
  await fs.mkdir(generatedDir, { recursive: true });
  await fs.writeFile(path.join(generatedDir, fileName), `${JSON.stringify(data, null, 2)}\n`);
}

function rowKey(row = {}) {
  return String(row.id || row.catalogItemId || row.productId || row.sourceProductId || row.externalProductId || row.name || "");
}

function productFingerprint(row = {}) {
  return JSON.stringify([
    row.marketPrice || "",
    row.marketValue || "",
    row.marketValueRaw || "",
    row.marketValueNearMint || "",
    row.lowPrice || "",
    row.midPrice || "",
    row.highPrice || "",
    row.marketStatus || "",
    row.pricingConfidence || "",
    row.marketLastUpdated || "",
    row.sourceUpdatedAt || "",
    row.imageUrl || "",
    row.photoUrl || "",
  ]);
}

function priceFingerprint(row = {}) {
  return JSON.stringify([
    row.price || "",
    row.marketPrice || "",
    row.lowPrice || "",
    row.midPrice || "",
    row.highPrice || "",
    row.marketStatus || "",
    row.pricingConfidence || "",
    row.timestamp || "",
    row.sourceUpdatedAt || "",
  ]);
}

function changedRows(beforeRows = [], afterRows = [], fingerprint = productFingerprint) {
  const beforeByKey = new Map(beforeRows.map((row) => [rowKey(row), fingerprint(row)]).filter(([key]) => key));
  return afterRows.filter((row) => beforeByKey.get(rowKey(row)) !== fingerprint(row)).length;
}

function buildRefreshLogSummary({ before = {}, catalog = {}, stores = {}, status = {}, startedAt = RUN_STARTED_AT, finishedAt = new Date().toISOString(), dryRun = false, priceOnly = PRICE_ONLY } = {}) {
  const beforeProducts = [...(before.sealed || []), ...(before.cards || [])];
  const afterProducts = [...(catalog.sealedProducts || []), ...(catalog.cards || [])];
  const productsUpdated = changedRows(beforeProducts, afterProducts, productFingerprint);
  const marketPriceRowsUpdated = changedRows(before.marketPrices || [], catalog.marketPrices || [], priceFingerprint);
  const failures = [
    ...((catalog.failedGroups || []).map((group) => ({ type: "tcgcsv-group", ...group }))),
    ...(stores.overpassError ? [{ type: "store-directory", error: stores.overpassError }] : []),
  ];
  return {
    ok: failures.length === 0,
    dryRun,
    schedulerSource: SCHEDULER_SOURCE,
    startedAt,
    finishedAt,
    productsChecked: afterProducts.length,
    productsUpdated,
    productsSkipped: Math.max(afterProducts.length - productsUpdated, 0),
    marketPriceRowsChecked: (catalog.marketPrices || []).length,
    marketPriceRowsUpdated,
    marketPriceRowsSkipped: Math.max((catalog.marketPrices || []).length - marketPriceRowsUpdated, 0),
    storeRefreshMode: priceOnly ? "preserved-existing-generated-stores" : "synced-store-directory",
    storesChecked: (stores.stores || []).length,
    failures,
    generatedStatus: {
      lastImportedAt: status.lastImportedAt,
      schedulingStatus: status.schedulingStatus,
      productsWithReferencePrices: status.productsWithReferencePrices,
      productsMissingReferencePrices: status.productsMissingReferencePrices,
      productsWithPhotos: status.productsWithPhotos,
      productsMissingPhotos: status.productsMissingPhotos,
    },
  };
}

async function main() {
  console.log(JSON.stringify({
    event: "market-refresh-started",
    startedAt: RUN_STARTED_AT,
    dryRun: DRY_RUN,
    schedulerSource: SCHEDULER_SOURCE,
    tcgcsvCategoryId: POKEMON_CATEGORY_ID,
    tcgcsvGroupLimit: DEFAULT_GROUP_LIMIT,
    requestDelayMs: REQUEST_DELAY_MS,
    storeRefreshMode: PRICE_ONLY ? "preserve-existing-generated-stores" : "sync-store-directory",
  }, null, 2));

  const beforeSealed = await readJson(path.join(generatedDir, "sealedProducts.json"), []);
  const beforeCards = await readJson(path.join(generatedDir, "pokemonTcgCards.json"), []);
  const beforePrices = await readJson(path.join(generatedDir, "marketPrices.json"), []);
  const beforeStores = await readJson(path.join(generatedDir, "virginiaStores.json"), []);
  const previousStatus = await readJson(path.join(generatedDir, "catalogImportStatus.json"), {});
  const before = { sealed: beforeSealed, cards: beforeCards, marketPrices: beforePrices };
  const sourceBuild = providerBuildTimestamp(await fetchProviderData(TCGCSV_BUILD_URL, {}, 3, "text"));
  if (PRICE_ONLY && shouldSkipProviderBuild(sourceBuild, previousStatus, before)) {
    console.log(JSON.stringify({ event: "market-refresh-skipped", ok: true, dryRun: DRY_RUN,
      reason: "The provider build has not changed since the last complete successful refresh.",
      tcgcsvBuildTimestamp: sourceBuild, generatedFilesChanged: false }, null, 2));
    return;
  }

  const incomingCatalog = await syncTcgCsvCatalog();
  const catalog = preserveLastGoodCatalog(before, incomingCatalog);
  const stores = PRICE_ONLY
    ? { stores: beforeStores, importedFromOverpass: 0, overpassError: "" }
    : await syncStateStores("Virginia");

  const status = buildCatalogSyncStatus({
    catalog,
    stores,
    aliasesImported: (await readJson(path.join(generatedDir, "searchAliases.json"), [])).length,
  });
  Object.assign(status, providerCheckpoint(sourceBuild, catalog, previousStatus,
    DEFAULT_GROUP_LIMIT === 0 && !String(process.env.TCGCSV_GROUP_IDS || "").trim()));

  if (!DRY_RUN) {
    await writeGenerated("sealedProducts.json", catalog.sealedProducts);
    await writeGenerated("pokemonTcgCards.json", catalog.cards);
    await writeGenerated("marketPrices.json", catalog.marketPrices);
    await writeGenerated("virginiaStores.json", stores.stores);
    await writeGenerated("catalogImportStatus.json", status);
  }

  const finishedAt = new Date().toISOString();
  const refreshSummary = buildRefreshLogSummary({
    before: {
      sealed: beforeSealed,
      cards: beforeCards,
      marketPrices: beforePrices,
      stores: beforeStores,
    },
    catalog,
    stores,
    status,
    startedAt: RUN_STARTED_AT,
    finishedAt,
    dryRun: DRY_RUN,
  });

  console.log(JSON.stringify({
    event: "market-refresh-summary",
    ...refreshSummary,
  }, null, 2));

  console.log(JSON.stringify({
    ok: true,
    dryRun: DRY_RUN,
    before: {
      catalogProducts: beforeSealed.length + beforeCards.length,
      sealedProducts: beforeSealed.length,
      cards: beforeCards.length,
      marketPrices: beforePrices.length,
      virginiaStores: beforeStores.length,
    },
    after: {
      catalogProducts: catalog.sealedProducts.length + catalog.cards.length,
      sealedProducts: catalog.sealedProducts.length,
      cards: catalog.cards.length,
      productsWithPhotos: status.productsWithPhotos,
      marketPrices: catalog.marketPrices.length,
      virginiaStores: stores.stores.length,
      virginiaStoresFromOverpass: stores.importedFromOverpass,
    },
    updated: {
      products: refreshSummary.productsUpdated,
      marketPriceRows: refreshSummary.marketPriceRowsUpdated,
      skippedProducts: refreshSummary.productsSkipped,
      skippedMarketPriceRows: refreshSummary.marketPriceRowsSkipped,
    },
    failedTcgcsvGroups: catalog.failedGroups.length,
    overpassError: stores.overpassError || "",
    finishedAt,
    writes: DRY_RUN ? "skipped-dry-run" : "generated-files-written",
  }, null, 2));
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}

module.exports = {
  inferProductType,
  isSealedOrAccessory,
  normalizeSearch,
  normalizeTcgCsvSealed,
  normalizeTcgCsvCard,
  normalizeMarketPrice,
  normalizeTcgCsvGroup,
  preserveLastGoodCatalog,
  positivePrice,
  syncTcgCsvCatalog,
  providerBuildTimestamp,
  shouldSkipProviderBuild,
  providerCheckpoint,
  pricingConfidence,
  imageConfidence,
  buildCatalogSyncStatus,
  storeMergeKey,
  mergeStores,
  osmStoreFromElement,
  isRelevantOsmStore,
  overpassQuery,
  stateQueryBoxes,
  storeChainForTags,
  dedupeNearbyStores,
  LOCAL_SHOP_CHAIN,
  readExistingStoreSeeds,
  syncStateStores,
};
