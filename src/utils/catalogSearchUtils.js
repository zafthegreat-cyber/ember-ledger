import { PRODUCT_TYPE_ALIASES, POKEMON_NAME_ALIASES, RARITY_VARIANT_ALIASES } from "../data/productAliases";
import { canonicalGtin, gtinVariants } from "./gtin.mjs";
import { getSetByCodeOrAlias } from "../data/pokemonSetCatalog";
import { englishSetNameFor } from "../data/japaneseSetAliases.mjs";
import generatedSearchAliases from "../data/generated/searchAliases.json";
import { getProductImageUrl } from "./productDisplayUtils";
import { catalogCardQueryMatchesRow, getCatalogCollectorQuery } from "./catalogResultIdentity.mjs";

const QUERY_EXPANSION_CACHE_LIMIT = 160;
const queryExpansionCache = new Map();
// Dec 13 2026 (speeds): the index was kept per list, and a Market search passes a freshly filtered list every
// time, so every search indexed the whole bundled catalog again. Each product's entry is now kept too, for as
// long as that product object is; products are replaced, never edited in place.
const catalogIndexCache = new WeakMap();
const catalogItemIndexCache = new WeakMap();
const exactMatchTextCache = new WeakMap();

export function normalizeCatalogName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/pok[eé]mon/g, "pokemon")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9/.\s-]/g, " ")
    .replace(/\bcollector s\b/g, "collector")
    .replace(/\bcollectors\b/g, "collector")
    .replace(/\s+/g, " ")
    .trim();
}

export function catalogTokens(value) {
  return normalizeCatalogName(value).split(/\s+/).filter(Boolean);
}

function searchValuesFrom(value) {
  if (value === null || value === undefined || value === "") return [];
  if (Array.isArray(value)) return value.flatMap(searchValuesFrom);
  if (typeof value === "object") return Object.values(value).flatMap(searchValuesFrom);
  return [value];
}

function compactIdentifier(value) {
  return normalizeCatalogName(value).replace(/[^a-z0-9]/g, "");
}

function identifierVariants(...values) {
  const variants = new Set();
  values.flatMap(searchValuesFrom).forEach((value) => {
    const normalized = normalizeCatalogName(value);
    const compact = normalized.replace(/[^a-z0-9]/g, "");
    const noLeadingZeroes = compact.replace(/^0+/, "");
    [normalized, compact, noLeadingZeroes, ...gtinVariants(value)].forEach((variant) => {
      if (variant && variant.length >= 3) variants.add(variant);
    });
  });
  return [...variants];
}

export function getAliasExpansions(value) {
  const query = normalizeCatalogName(value);
  if (queryExpansionCache.has(query)) return queryExpansionCache.get(query);
  const expansions = new Set([query, ...catalogTokens(query)]);
  const setMatch = getSetByCodeOrAlias(query) || getSetByCodeOrAlias(value);
  // SHOULD 20: a Japanese set name or code expands to the English set.
  [value, ...String(value || "").split(/\s+/)].map(englishSetNameFor).filter(Boolean).forEach((englishName) => {
    expansions.add(normalizeCatalogName(englishName));
    catalogTokens(englishName).forEach((token) => expansions.add(token));
  });
  if (setMatch) {
    expansions.add(normalizeCatalogName(setMatch.name));
    expansions.add(normalizeCatalogName(setMatch.code));
    (setMatch.setAliases || []).forEach((alias) => expansions.add(normalizeCatalogName(alias)));
  }

  [PRODUCT_TYPE_ALIASES, POKEMON_NAME_ALIASES, RARITY_VARIANT_ALIASES].forEach((map) => {
    Object.entries(map).forEach(([canonical, aliases]) => {
      const normalizedAliases = aliases.map(normalizeCatalogName);
      if (normalizedAliases.some((alias) => query.includes(alias) || catalogTokens(query).includes(alias))) {
        expansions.add(normalizeCatalogName(canonical));
        catalogTokens(canonical).forEach((token) => expansions.add(token));
      }
    });
  });

  generatedSearchAliases.forEach((aliasRow) => {
    const alias = normalizeCatalogName(aliasRow.alias);
    if (alias && (query.includes(alias) || catalogTokens(query).includes(alias))) {
      expansions.add(normalizeCatalogName(aliasRow.targetName));
      if (aliasRow.targetId) expansions.add(normalizeCatalogName(aliasRow.targetId));
    }
  });

  const result = [...expansions].filter(Boolean);
  queryExpansionCache.set(query, result);
  if (queryExpansionCache.size > QUERY_EXPANSION_CACHE_LIMIT) {
    queryExpansionCache.delete(queryExpansionCache.keys().next().value);
  }
  return result;
}

// The texts the bundled catalog's exact-match pass compares, cleaned once per product.
export function catalogExactMatchText(product) {
  const cached = exactMatchTextCache.get(product);
  if (cached) return cached;
  const title = normalizeCatalogName([product.name, product.productName, product.cleanName].filter(Boolean).join(" "));
  const setText = normalizeCatalogName([product.setName, product.expansion, product.productLine].filter(Boolean).join(" "));
  const typeText = normalizeCatalogName([product.productType, product.sealedProductType, product.catalogType, product.catalogItemType].filter(Boolean).join(" "));
  const text = {
    title,
    haystack: normalizeCatalogName([title, setText, typeText, product.searchName].filter(Boolean).join(" ")),
    sortTitle: normalizeCatalogName(product.productName || product.name || ""),
  };
  exactMatchTextCache.set(product, text);
  return text;
}

function buildCatalogSearchIndex(catalog = []) {
  if (!Array.isArray(catalog)) return [];
  const cached = catalogIndexCache.get(catalog);
  if (cached) return cached;
  const indexed = catalog.map((item) => {
    const known = catalogItemIndexCache.get(item);
    if (known) return known;
    const entry = indexCatalogItem(item);
    catalogItemIndexCache.set(item, entry);
    return entry;
  });
  catalogIndexCache.set(catalog, indexed);
  return indexed;
}

// The words a typo can match (four letters or more), each once, sharing one copy of a word across products.
const typoWordPool = new Map();
function typoWordsFrom(haystack) {
  const found = new Set();
  for (const word of haystack.split(" ")) {
    if (word.length < 4) continue;
    const shared = typoWordPool.get(word);
    if (shared === undefined) typoWordPool.set(word, word);
    found.add(shared ?? word);
  }
  return [...found];
}

function indexCatalogItem(item) {
  const fields = [
    item.name,
    item.productName,
    item.product_name,
    item.cleanName,
    item.searchName,
    item.search_name,
    item.cardName,
    item.card_name,
    item.pokemonName,
    item.pokemon_name,
    item.setName,
    item.set_name,
    item.expansion,
    item.expansionDisplayName,
    item.expansion_display_name,
    item.officialExpansionName,
    item.official_expansion_name,
    item.productLine,
    item.product_line,
    item.setCode,
    item.set_code,
    item.cardNumber,
    item.card_number,
    item.productType,
    item.product_type,
    item.sealedProductType,
    item.sealed_product_type,
    item.catalogItemType,
    item.catalog_item_type,
    item.catalogType,
    item.catalog_type,
    item.productKind,
    item.product_kind,
    item.productCategory,
    item.upc,
    item.barcode,
    item.sku,
    item.externalProductId,
    item.external_product_id,
    item.tcgplayerProductId,
    item.tcgplayer_product_id,
    item.identifierSearch,
    item.identifier_search,
    item.retailerSkus,
    item.retailer_skus,
    item.retailerSkusSearch,
    item.retailer_skus_search,
    ...(item.aliases || []),
    ...(item.searchTokens || []),
  ].flatMap(searchValuesFrom).filter(Boolean);
  const sourceText = normalizeCatalogName([
    item.source,
    item.sourceType,
    item.source_type,
    item.imageSource,
    item.imageStatus,
    item.setName,
    item.set_name,
  ].filter(Boolean).join(" "));
  const haystack = normalizeCatalogName(fields.join(" "));
  return {
    item,
    haystack,
    typoWords: typoWordsFrom(haystack),
    exactIds: identifierVariants(item.upc, item.barcode, item.sku, item.externalProductId, item.external_product_id, item.tcgplayerProductId, item.tcgplayer_product_id, item.identifierSearch, item.identifier_search, item.retailerSkus, item.retailer_skus),
    cardNumber: normalizeCatalogName(item.cardNumber || item.card_number),
    cardNumberFirst: normalizeCatalogName(item.cardNumber || item.card_number).split("/")[0].replace(/^0+(?=\d)/, ""),
    setCode: normalizeCatalogName(item.setCode || item.set_code),
    sourceText,
    hasImage: Boolean(getProductImageUrl(item)),
    setSpecific: Boolean(item.setName || item.set_name || item.expansion || item.productLine || item.product_line),
    titleText: normalizeCatalogName([item.name, item.productName, item.cardName].filter(Boolean).join(" ")),
    productTypeText: normalizeCatalogName([
      item.productType,
      item.product_type,
      item.sealedProductType,
      item.sealed_product_type,
      item.catalogGroup,
      item.catalog_group,
    ].filter(Boolean).join(" ")),
  };
}

function buildCatalogQueryMeta(query) {
  // SHOULD 20: Japanese characters fold away in normalizeCatalogName, so a
  // query that names a Japanese set searches as its English set instead.
  const englishSet = englishSetNameFor(query);
  const effectiveQuery = englishSet && !normalizeCatalogName(query) ? englishSet : query;
  const normalized = normalizeCatalogName(effectiveQuery);
  const tokens = catalogTokens(effectiveQuery);
  const gtin = canonicalGtin(query);
  const collector = getCatalogCollectorQuery(query);
  return {
    normalized,
    tokens,
    expansions: getAliasExpansions(effectiveQuery),
    queryWantsCodeCard: normalized.includes("code card") || tokens.includes("code"),
    // SHOULD 19: a scanned/typed barcode compares in canonical form, and a
    // "name 4/102" query remembers its card number so ranking can put the
    // exact-number card first.
    gtin,
    // "jolteon ex 109" (no slash) is how most people type it: a trailing bare
    // number counts as the card number for ranking (never for filtering).
    collectorNumber: collector ? collector.collectorNumber.split("/")[0] : ((normalized.match(/(?:^|\s)0*(\d{1,4}[a-z]?)$/) || [])[1] || ""),
    // Typo checks already made in this search, by query word and catalog word: the same few thousand catalog
    // words repeat across all products.
    typoChecks: new Map(),
  };
}

function indexedItemMayMatch(queryMeta, indexed) {
  const { normalized, tokens, expansions } = queryMeta;
  if (!normalized) return false;
  const compact = compactIdentifier(normalized);
  if (indexed.exactIds.some((id) => id === normalized || id === compact)) return true;
  if (indexed.cardNumber && indexed.cardNumber === normalized) return true;
  if (indexed.setCode && tokens.includes(indexed.setCode)) return true;
  if (normalized.length > 3 && indexed.haystack.includes(normalized)) return true;
  if (tokens.length && tokens.every((token) => catalogTokenMatches(indexed, token, queryMeta.typoChecks))) return true;
  return expansions.some((term) => term && indexed.haystack.includes(term));
}

function levenshteinWithin(a = "", b = "", maxDistance = 1) {
  if (!a || !b) return false;
  if (Math.abs(a.length - b.length) > maxDistance) return false;
  if (a === b) return true;
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previousDiagonal = previous[0];
    previous[0] = i;
    let rowMin = previous[0];
    for (let j = 1; j <= b.length; j += 1) {
      const temp = previous[j];
      previous[j] = Math.min(
        previous[j] + 1,
        previous[j - 1] + 1,
        previousDiagonal + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      previousDiagonal = temp;
      rowMin = Math.min(rowMin, previous[j]);
    }
    if (rowMin > maxDistance) return false;
  }
  return previous[b.length] <= maxDistance;
}

function catalogTokenMatches(indexed, token, typoChecks) {
  if (!token) return false;
  if (indexed.haystack.includes(token)) return true;
  if (token.length < 5) return false;
  const maxDistance = token.length > 8 ? 2 : 1;
  let checked = typoChecks.get(token);
  if (!checked) typoChecks.set(token, checked = new Map());
  return indexed.typoWords.some((candidate) => {
    if (Math.abs(candidate.length - token.length) > maxDistance) return false;
    let close = checked.get(candidate);
    if (close === undefined) checked.set(candidate, close = levenshteinWithin(token, candidate, maxDistance));
    return close;
  });
}

function scoreIndexedCatalogItem(queryMeta, indexed) {
  const { normalized, tokens, expansions, queryWantsCodeCard } = queryMeta;
  const { item, haystack } = indexed;

  const compact = compactIdentifier(normalized);
  if (indexed.exactIds.some((id) => id === normalized || id === compact || (queryMeta.gtin && id === queryMeta.gtin))) {
    return { item, score: 1000, reason: "Exact UPC/SKU/barcode match" };
  }
  if (indexed.cardNumber && indexed.cardNumber === normalized) {
    return { item, score: 940, reason: "Exact card number match" };
  }
  // "charizard 4/102": the card whose own number is 4 outranks every other
  // Charizard, and a row carrying the full fraction outranks a bare "4".
  const cardNumberBoost = queryMeta.collectorNumber && indexed.cardNumberFirst === queryMeta.collectorNumber
    ? (indexed.cardNumber.includes("/") ? 460 : 420)
    : 0;
  // "jolteon ex 28": number matches AND the other words match → it wins over
  // every substring/alias hit (only an exact identifier beats it).
  if (cardNumberBoost) {
    const nameTokens = tokens.filter((token) => !/^\d{1,4}[a-z]?$/.test(token) && !token.includes("/"));
    if (nameTokens.length && nameTokens.every((token) => catalogTokenMatches(indexed, token, queryMeta.typoChecks))) {
      return { item, score: 920 + (indexed.cardNumber.includes("/") ? 10 : 0), reason: "Card number match" };
    }
  }
  // A purely numeric set code must not masquerade as a card-number hit.
  if (indexed.setCode && tokens.includes(indexed.setCode) && !(queryMeta.collectorNumber && /^\d+$/.test(indexed.setCode))) {
    return { item, score: 760, reason: "Set code match" };
  }

  let score = 0;
  if (normalized.length > 3 && haystack.includes(normalized)) {
    score += 900;
  }
  expansions.forEach((term) => {
    if (!term) return;
    if (haystack === term) score += 220;
    else if (haystack.includes(term)) score += term.length > 2 ? 80 : 25;
  });
  tokens.forEach((token) => {
    if (haystack.includes(token)) score += token.length > 2 ? 35 : 10;
    else if (catalogTokenMatches(indexed, token, queryMeta.typoChecks)) score += token.length > 5 ? 18 : 8;
  });
  score += cardNumberBoost;
  if (score > 0) {
    const genericPlaceholder =
      !indexed.hasImage &&
      /recovery|placeholder|assorted|image unavailable|image needed/.test(indexed.sourceText);
    const looksLikeCodeCard = indexed.titleText.includes("code card") || indexed.productTypeText.includes("code card");
    if (indexed.hasImage) score += 48;
    if (indexed.setSpecific && !/assorted/.test(indexed.sourceText)) score += 18;
    if (expansions.some((term) => term.length > 2 && indexed.productTypeText.includes(term))) score += 120;
    if (genericPlaceholder && !normalized.includes("back to school")) score -= 72;
    if (looksLikeCodeCard && !queryWantsCodeCard) score -= 520;
  }

  return { item, score, reason: cardNumberBoost ? "Card number match" : score >= 160 ? "Alias/shorthand match" : score > 0 ? "Partial catalog match" : "" };
}

export function scoreCatalogItem(query, item) {
  const { score, reason } = scoreIndexedCatalogItem(buildCatalogQueryMeta(query), buildCatalogSearchIndex([item])[0]);
  return { score, reason };
}

export function searchCatalog(query, catalog = [], limit = 24) {
  const queryMeta = buildCatalogQueryMeta(query);
  if (!queryMeta.normalized) return [];
  const indexedCatalog = buildCatalogSearchIndex(catalog);
  return indexedCatalog
    .filter((indexed) => catalogCardQueryMatchesRow(query, indexed.item))
    .filter((indexed) => indexedItemMayMatch(queryMeta, indexed))
    .map((indexed) => scoreIndexedCatalogItem(queryMeta, indexed))
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
