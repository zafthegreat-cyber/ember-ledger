import { gtinKey, isLikelyBarcodeValue, normalizeBarcodeValue } from "./barcodeIdentity.mjs";
import { catalogBarcodeEvidenceForProduct, verifiedBarcodeEntriesForProduct, isRejectedImportedBarcode } from "./catalogBarcodeLookup.mjs";
import { normalizeCatalogName, searchCatalog } from "./catalogSearchUtils";

export function normalizeScanInput(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/[^\w]+/g, "");
}

function normalizeIdentifierType(value) {
  return String(value || "").trim().toUpperCase();
}

// Dec 13 2026 (speeds): every search read all the identifiers of all ~3,900 bundled products twice, and looked
// the barcode evidence up again for each one. A product's identifiers are read once and kept for as long as that
// product object is; products are replaced, never edited in place, so a changed product is read again.
const productIdentifierCache = new WeakMap();

function productIdentifiers(item = {}) {
  const cached = productIdentifierCache.get(item);
  if (cached) return cached;
  const identifiers = readProductIdentifiers(item).map((identifier) => ({
    identifier,
    value: normalizeBarcodeValue(identifier.value),
    gtin: gtinKey(identifier.value),
  }));
  productIdentifierCache.set(item, identifiers);
  return identifiers;
}

// The same answer as identifiersMatch(query, identifier.value), with both sides prepared once.
function matchingIdentifiers(normalizedQuery, item, types) {
  const value = normalizeBarcodeValue(normalizedQuery);
  if (!value) return [];
  const gtin = gtinKey(normalizedQuery);
  return productIdentifiers(item)
    .filter((entry) => entry.value && types.has(entry.identifier.type) && (entry.value === value || Boolean(gtin && gtin === entry.gtin)))
    .map((entry) => entry.identifier);
}

function readProductIdentifiers(item) {
  const evidence = catalogBarcodeEvidenceForProduct(item);
  const explicit = Array.isArray(item.identifiers) ? item.identifiers : [];
  const fallback = [
    item.upc || item.barcode ? { identifierType: "UPC", identifierValue: item.upc || item.barcode, confidence: "imported" } : null,
    item.sku ? { identifierType: "RETAILER_SKU", identifierValue: item.sku, confidence: "imported" } : null,
    item.externalProductId ? { identifierType: "OTHER", identifierValue: item.externalProductId, confidence: "imported" } : null,
    item.tcgplayerProductId ? { identifierType: "TCGPLAYER_PRODUCT_ID", identifierValue: item.tcgplayerProductId, confidence: "imported" } : null,
  ].filter(Boolean);
  const fromSearch = String(item.identifierSearch || "")
    .split(/[,\s|]+/)
    .map((identifierValue) => ({ identifierType: "OTHER", identifierValue, confidence: "imported" }))
    .filter((entry) => entry.identifierValue);
  return [...verifiedBarcodeEntriesForProduct(item, evidence), ...explicit, ...fallback, ...fromSearch]
    .map((identifier) => ({
      type: normalizeIdentifierType(identifier.identifierType || identifier.identifier_type || identifier.type || identifier.label),
      value: identifier.identifierValue || identifier.identifier_value || identifier.value || "",
      source: identifier.source || identifier.retailer || "",
      confidence: identifier.confidence || identifier.status || "",
      isVerified: Boolean(identifier.isVerified || identifier.is_verified || /^verified$/i.test(String(identifier.confidence || identifier.status || ""))),
    }))
    .filter((identifier) => identifier.value && !isRejectedImportedBarcode(item, identifier.value, evidence));
}

export function matchUpcToProduct(upc, catalog = []) {
  const normalized = normalizeScanInput(upc);
  if (!normalized) return [];
  const upcTypes = new Set(["UPC", "EAN", "GTIN"]);
  return catalog
    .flatMap((item) => matchingIdentifiers(normalized, item, upcTypes)
      .map((identifier) => ({
        item,
        score: identifier.isVerified ? 1200 : 1080,
        matchType: "upc",
        confidence: identifier.isVerified ? 0.99 : 0.93,
        identifier,
      })));
}

export function matchSkuToProduct(sku, catalog = []) {
  const normalized = normalizeScanInput(sku);
  if (!normalized) return [];
  const skuTypes = new Set([
    "RETAILER_SKU",
    "BEST_BUY_SKU",
    "TARGET_TCIN",
    "WALMART_ITEM_ID",
    "WALMART_SKU",
    "GAMESTOP_SKU",
    "POKEMON_CENTER_SKU",
    "POKEMON_CENTER_ID",
    "TCGPLAYER_PRODUCT_ID",
    "TCGPLAYER_SKU_ID",
    "POKEMONTCG_IO_ID",
    "OTHER",
  ]);
  return catalog
    .flatMap((item) => matchingIdentifiers(normalized, item, skuTypes)
      .map((identifier) => ({
        item,
        score: identifier.isVerified ? 1030 : 940,
        matchType: "sku",
        confidence: identifier.isVerified ? 0.94 : 0.86,
        identifier,
      })));
}

export function matchCardNumberToCard(cardNumber, setCode, catalog = []) {
  const normalizedNumber = normalizeCatalogName(cardNumber);
  const normalizedSet = normalizeCatalogName(setCode);
  if (!normalizedNumber) return [];
  return catalog
    .filter((item) => item.catalogType === "card")
    .filter((item) => normalizeCatalogName(item.cardNumber) === normalizedNumber)
    .filter((item) => !normalizedSet || normalizeCatalogName(item.setCode) === normalizedSet || normalizeCatalogName(item.setName).includes(normalizedSet))
    .map((item) => ({ item, score: normalizedSet ? 980 : 880, matchType: "card-number", confidence: normalizedSet ? 0.97 : 0.82 }));
}

export function matchProductByAlias(input, catalog = [], limit = 12) {
  return searchCatalog(input, catalog, limit).map((result) => ({
    item: result.item,
    score: result.score,
    matchType: "alias",
    confidence: Math.min(0.88, Math.max(0.35, result.score / 500)),
    reason: result.reason,
  }));
}

export function calculateMatchConfidence(match) {
  if (!match) return 0;
  if (typeof match.confidence === "number") return Math.round(match.confidence * 100);
  return Math.min(99, Math.round(Number(match.score || 0) / 10));
}

export function explainCatalogMatch(match) {
  if (!match) return "No catalog match yet.";
  if (match.matchType === "upc") return match.identifier?.isVerified ? "Verified UPC/EAN/GTIN match." : "Exact UPC/EAN/GTIN match, needs review.";
  if (match.matchType === "sku") return match.identifier?.type ? `Exact ${match.identifier.type.replaceAll("_", " ")} match.` : "Exact SKU/product ID match.";
  if (match.matchType === "card-number") return "Exact card number match.";
  return match.reason || "Best alias/name match.";
}

export function getBestCatalogMatches(input, catalog = [], limit = 12) {
  const normalized = normalizeScanInput(input);
  const cardNumberLike = /[a-z]*\d+[a-z]*\/?[a-z]*\d*/i.test(String(input || ""));
  const matches = [
    ...matchUpcToProduct(normalized, catalog),
    ...matchSkuToProduct(normalized, catalog),
    ...(cardNumberLike ? matchCardNumberToCard(input, "", catalog) : []),
    ...(!isLikelyBarcodeValue(input) ? matchProductByAlias(input, catalog, limit) : []),
  ];
  const seen = new Set();
  return matches
    .sort((a, b) => b.score - a.score)
    .filter((match) => {
      const id = match.item.id || match.item.productId || match.item.cardId || match.item.name;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .map((match) => ({
      ...match,
      confidencePercent: calculateMatchConfidence(match),
      explanation: explainCatalogMatch(match),
    }));
}
