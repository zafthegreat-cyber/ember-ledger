export const CATALOG_SORT_OPTIONS = [
  { value: "bestMatch", label: "Best Match" },
  { value: "setAsc", label: "Set A-Z" },
  { value: "nameAsc", label: "Name A-Z" },
  { value: "cardNumber", label: "Card Number" },
  { value: "marketHigh", label: "Market Price High-Low" },
  { value: "marketLow", label: "Market Price Low-High" },
  { value: "recentlyChecked", label: "Recently Checked" },
];

export function parseCardNumberParts(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return {
      prefix: "",
      sort: null,
      suffix: "",
      printedTotal: null,
      missingSort: 1,
    };
  }

  const firstPart = raw.split("/")[0] || raw;
  const prefix = (firstPart.match(/^[A-Za-z]+/)?.[0] || "").toUpperCase();
  const firstNumber = raw.match(/\d+/)?.[0] || "";
  const suffix = (firstPart.match(/^[A-Za-z]*\d+\s*([A-Za-z]+)$/)?.[1] || "").toUpperCase();
  const totalText = (raw.split("/")[1] || "").match(/\d+/)?.[0] || "";

  return {
    prefix,
    sort: firstNumber ? Number(firstNumber) : null,
    suffix,
    printedTotal: totalText ? Number(totalText) : null,
    missingSort: firstNumber ? 0 : 1,
  };
}

function lower(value) {
  return String(value || "").toLowerCase();
}

export function getCatalogGroup(product = {}) {
  const catalogType = lower(product.catalogType || product.catalog_type);
  const productType = lower(product.productType || product.product_type);
  const isSealedValue = product.isSealed ?? product.is_sealed;
  const isSealed =
    isSealedValue === true ||
    isSealedValue === "true" ||
    catalogType === "sealed" ||
    /(sealed|booster|elite trainer|box|tin|collection|bundle|pack)/i.test(productType);

  if (isSealed) return { label: "Sealed", sort: 1 };
  if (catalogType === "card" || productType.includes("card") || product.cardNumber || product.card_number || product.rarity) {
    return { label: "Cards", sort: 2 };
  }
  return { label: "Other", sort: 3 };
}

export function getCatalogSetSortName(product = {}) {
  return String(product.setSortName || product.set_sort_name || product.expansionOfficialName || product.official_expansion_name || product.expansionDisplayName || product.expansion_display_name || product.setName || product.set_name || product.expansion || "Unknown Set").trim();
}

export function getCatalogTitle(product = {}) {
  return String(
    product.catalogType === "card" || product.catalog_type === "card"
      ? product.cardName || product.card_name || product.name || "Unknown card"
      : product.productName || product.product_name || product.name || "Unknown product"
  ).trim();
}

export function getCardSortMeta(product = {}) {
  const parsed = parseCardNumberParts(product.cardNumber || product.card_number);
  const sortValue = Number(product.cardNumberSort ?? product.card_number_sort ?? parsed.sort);
  const printedTotal = Number(product.printedTotal ?? product.printed_total ?? parsed.printedTotal);
  return {
    prefix: String(product.cardNumberPrefix ?? product.card_number_prefix ?? parsed.prefix ?? "").toUpperCase(),
    sort: Number.isFinite(sortValue) ? sortValue : null,
    suffix: String(product.cardNumberSuffix ?? product.card_number_suffix ?? parsed.suffix ?? "").toUpperCase(),
    printedTotal: Number.isFinite(printedTotal) ? printedTotal : null,
    missingSort: product.cardNumber || product.card_number || Number.isFinite(sortValue) ? 0 : 1,
    raw: String(product.cardNumber || product.card_number || ""),
  };
}

// One shared collator: localeCompare with options builds a new one on every comparison. Same order.
const catalogTextCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function compareText(a, b) {
  return catalogTextCollator.compare(String(a || ""), String(b || ""));
}

function compareCardNumber(a, b) {
  const aMeta = getCardSortMeta(a);
  const bMeta = getCardSortMeta(b);
  return (
    aMeta.missingSort - bMeta.missingSort ||
    compareText(aMeta.prefix, bMeta.prefix) ||
    (aMeta.sort ?? 999999) - (bMeta.sort ?? 999999) ||
    compareText(aMeta.suffix, bMeta.suffix) ||
    compareText(aMeta.raw, bMeta.raw)
  );
}

export function compareCatalogProducts(a = {}, b = {}, sortKey = "typeSetNumber") {
  const aMarket = Number(a.marketPrice ?? a.market_price ?? a.marketValue ?? a.market_value ?? 0);
  const bMarket = Number(b.marketPrice ?? b.market_price ?? b.marketValue ?? b.market_value ?? 0);
  const aGroup = getCatalogGroup(a);
  const bGroup = getCatalogGroup(b);
  const aSet = getCatalogSetSortName(a);
  const bSet = getCatalogSetSortName(b);
  const aTitle = getCatalogTitle(a);
  const bTitle = getCatalogTitle(b);

  if (sortKey === "nameAsc") return compareText(aTitle, bTitle);
  if (sortKey === "marketHigh") return bMarket - aMarket || compareText(aTitle, bTitle);
  if (sortKey === "marketLow") return aMarket - bMarket || compareText(aTitle, bTitle);
  if (sortKey === "recentlyChecked") {
    return new Date(b.lastPriceChecked || b.last_price_checked || b.updatedAt || b.updated_at || 0) - new Date(a.lastPriceChecked || a.last_price_checked || a.updatedAt || a.updated_at || 0) || compareText(aTitle, bTitle);
  }
  if (sortKey === "setAsc" || sortKey === "cardNumber") {
    return (
      compareText(aSet, bSet) ||
      aGroup.sort - bGroup.sort ||
      (aGroup.label === "Cards" && bGroup.label === "Cards" ? compareCardNumber(a, b) : 0) ||
      compareText(aTitle, bTitle)
    );
  }

  return (
    aGroup.sort - bGroup.sort ||
    compareText(aSet, bSet) ||
    (aGroup.label === "Cards" && bGroup.label === "Cards" ? compareCardNumber(a, b) : 0) ||
    compareText(aTitle, bTitle)
  );
}

