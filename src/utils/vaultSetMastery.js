import { getCardSortMeta } from "./catalogSortUtils.js";

const UNKNOWN_SET_KEY = "set:unknown";

const SET_NAME_FIELDS = [
  "expansionOfficialName",
  "expansion_official_name",
  "expansionDisplayName",
  "expansion_display_name",
  "setName",
  "set_name",
  "expansion",
];

const SET_ID_FIELDS = [
  "setId",
  "set_id",
  "expansionId",
  "expansion_id",
  "setCode",
  "set_code",
  "expansionCode",
  "expansion_code",
  "set",
];

const PRODUCT_ID_FIELDS = [
  "catalogProductId",
  "catalog_product_id",
  "productId",
  "product_id",
  "externalProductId",
  "external_product_id",
  "tcgplayerProductId",
  "tcgplayer_product_id",
  "tcgPlayerProductId",
  "id",
];

function firstField(source = {}, fields = []) {
  for (const field of fields) {
    const value = source[field];
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return "";
}

function textKey(value = "") {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function compactKey(value = "") {
  return textKey(value).replace(/\s+/g, "-");
}

function productTitle(source = {}) {
  return String(
    source.cardName ||
    source.card_name ||
    source.productName ||
    source.product_name ||
    source.itemName ||
    source.item_name ||
    source.name ||
    source.title ||
    ""
  ).trim();
}

function catalogText(source = {}) {
  return textKey([
    productTitle(source),
    source.productType,
    source.product_type,
    source.sealedProductType,
    source.sealed_product_type,
    source.productKind,
    source.product_kind,
    source.catalogType,
    source.catalog_type,
    source.category,
    source.status,
    source.vaultStatus,
    source.vault_status,
    source.condition,
    source.conditionName,
    source.condition_name,
    source.notes,
  ].filter(Boolean).join(" "));
}

function explicitSetName(source = {}) {
  return firstField(source, SET_NAME_FIELDS);
}

function explicitSetId(source = {}) {
  return firstField(source, SET_ID_FIELDS);
}

function explicitSetAliases(source = {}) {
  return [
    explicitSetId(source),
    explicitSetName(source),
    source.name,
    source.code,
    ...(Array.isArray(source.aliases) ? source.aliases : []),
    ...(Array.isArray(source.setAliases) ? source.setAliases : []),
    ...(Array.isArray(source.set_aliases) ? source.set_aliases : []),
  ].filter(Boolean).map(textKey).filter(Boolean);
}

function explicitProductKey(source = {}) {
  const key = firstField(source, PRODUCT_ID_FIELDS);
  return key ? compactKey(key) : "";
}

function variantSourceText(source = {}) {
  const details = source.cardDetails || source.card_details || source.tcgCardDetails || source.tcg_card_details || {};
  return textKey([
    source.variantName,
    source.variant_name,
    source.finish,
    source.printing,
    source.priceSubtype,
    source.price_subtype,
    source.conditionName,
    source.condition_name,
    source.rarity,
    details.finish,
    details.printing,
    details.variant,
    details.rarity,
  ].filter(Boolean).join(" "));
}

function cardIdentityKey(source = {}) {
  const title = productTitle(source);
  const setKey = getSetKey(source);
  const cardNumber = getCardNumber(source);
  if (setKey !== UNKNOWN_SET_KEY && title && cardNumber) return `card:${setKey}|number:${compactKey(cardNumber)}|title:${compactKey(title)}`;
  if (setKey !== UNKNOWN_SET_KEY && cardNumber) return `card:${setKey}|number:${compactKey(cardNumber)}`;
  if (setKey !== UNKNOWN_SET_KEY && title) return `card:${setKey}|title:${compactKey(title)}`;
  const productKey = explicitProductKey(source);
  if (productKey) return `product:${productKey}`;
  return title ? `title:${compactKey(title)}` : "";
}

function hasCompleteChecklistFlag(source = {}) {
  return Boolean(
    source.checklistComplete ||
    source.checklist_complete ||
    source.fullChecklist ||
    source.full_checklist ||
    source.isFullChecklist ||
    source.is_full_checklist
  );
}

function setTotal(source = {}) {
  const total = Number(source.total ?? source.totalCards ?? source.total_cards ?? source.printedTotal ?? source.printed_total ?? 0);
  return Number.isFinite(total) && total > 0 ? total : 0;
}

function significantSetNameForTitleMatch(setName = "") {
  const normalized = textKey(setName);
  if (!normalized) return false;
  const tokens = normalized.split(" ").filter((token) => token.length > 2);
  return normalized.length >= 10 || tokens.length >= 2;
}

function titleContainsSetName(source = {}, setName = "") {
  const setKey = textKey(setName);
  if (!significantSetNameForTitleMatch(setKey)) return false;
  return catalogText(source).includes(setKey);
}

function descriptorForSet(set = {}) {
  const displayName = firstField(set, ["name", ...SET_NAME_FIELDS, "code"]) || "Set unknown";
  const aliases = explicitSetAliases(set);
  const normalizedName = normalizeSetName(displayName);
  const key = getSetKey(set, { fallbackName: displayName });
  return {
    id: set.setId || set.set_id || set.code || set.name || key,
    key,
    name: displayName,
    normalizedName,
    series: set.series || "",
    releaseDate: set.releaseDate || set.release_date || "",
    logoUrl: set.logoUrl || set.logo_url || "",
    symbolUrl: set.symbolUrl || set.symbol_url || "",
    totalCards: setTotal(set),
    checklistComplete: hasCompleteChecklistFlag(set),
    aliases: [...new Set([key.replace(/^set:/, ""), normalizedName, ...aliases].filter(Boolean))],
    source: set,
  };
}

function getRecordSetAlias(record = {}) {
  const name = explicitSetName(record);
  const id = explicitSetId(record);
  if (id) return compactKey(id);
  if (name) return normalizeSetName(name);
  return "";
}

function buildDescriptors(knownSets = [], records = []) {
  const byKey = new Map();
  knownSets.map(descriptorForSet).forEach((descriptor) => byKey.set(descriptor.key, descriptor));

  records.forEach((record) => {
    const setName = explicitSetName(record);
    if (!setName) return;
    const descriptor = descriptorForSet({
      name: setName,
      code: explicitSetId(record) || setName,
      series: "Catalog",
      total: 0,
    });
    if (!byKey.has(descriptor.key)) byKey.set(descriptor.key, descriptor);
  });

  byKey.set(UNKNOWN_SET_KEY, {
    id: "set-unknown",
    key: UNKNOWN_SET_KEY,
    name: "Set unknown",
    normalizedName: "set unknown",
    series: "",
    releaseDate: "",
    logoUrl: "",
    symbolUrl: "",
    totalCards: 0,
    checklistComplete: false,
    aliases: [],
    source: {},
    unknown: true,
  });

  return [...byKey.values()];
}

function resolveDescriptor(record = {}, descriptors = [], { allowSealedTitleMatch = false } = {}) {
  const alias = getRecordSetAlias(record);
  if (alias) {
    const match = descriptors.find((descriptor) => descriptor.key.replace(/^set:/, "") === alias || descriptor.aliases.includes(alias));
    if (match) return match;
  }

  if (allowSealedTitleMatch) {
    const match = descriptors.find((descriptor) => !descriptor.unknown && titleContainsSetName(record, descriptor.name));
    if (match) return match;
  }

  return descriptors.find((descriptor) => descriptor.key === UNKNOWN_SET_KEY);
}

function uniqueBy(records = [], getKey) {
  const seen = new Set();
  return records.filter((record) => {
    const key = getKey(record);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function recordReferenceMatches(record = {}, item = {}) {
  if (!record || !item) return false;
  const recordId = String(record.id || record.itemId || record.item_id || "").trim();
  const itemId = String(item.id || item.itemId || item.item_id || "").trim();
  if (recordId && itemId && recordId === itemId) return true;

  const recordProduct = explicitProductKey(record);
  const itemProduct = explicitProductKey(item);
  if (recordProduct && itemProduct && recordProduct === itemProduct) return true;

  const recordSet = getSetKey(record);
  const itemSet = getSetKey(item);
  const recordNumber = compactKey(getCardNumber(record));
  const itemNumber = compactKey(getCardNumber(item));
  if (recordSet !== UNKNOWN_SET_KEY && recordSet === itemSet && recordNumber && itemNumber && recordNumber === itemNumber) return true;

  return false;
}

// Dec 12 2026 (speeds): localeCompare with options makes a new collator on every call, and the set
// summary sorts thousands of rows, so the sort was 35-65% of a rebuild on a phone. One shared
// collator gives the same order.
const TEXT_COLLATOR = typeof Intl !== "undefined" && typeof Intl.Collator === "function"
  ? new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })
  : null;

function compareText(a, b) {
  const left = String(a || "");
  const right = String(b || "");
  return TEXT_COLLATOR
    ? TEXT_COLLATOR.compare(left, right)
    : left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
}

function setRefMatchesRecord(record = {}, setRef = {}) {
  if (!record || !setRef) return false;
  const refKey = typeof setRef === "string"
    ? getSetKey({ setName: setRef })
    : setRef.key || getSetKey(setRef, { fallbackName: setRef.name });
  const recordKey = getSetKey(record);
  if (refKey !== UNKNOWN_SET_KEY && recordKey === refKey) return true;

  const refName = typeof setRef === "string" ? setRef : setRef.name || setRef.setName || setRef.expansion || "";
  const refAliases = [
    refName,
    typeof setRef === "string" ? "" : setRef.id,
    typeof setRef === "string" ? "" : setRef.key?.replace(/^set:/, ""),
    ...(typeof setRef === "string" ? [] : Array.isArray(setRef.aliases) ? setRef.aliases : []),
    ...(typeof setRef === "string" ? [] : Array.isArray(setRef.setAliases) ? setRef.setAliases : []),
  ].filter(Boolean).map(normalizeSetName);
  const recordAliases = [
    explicitSetId(record),
    explicitSetName(record),
    record.setName,
    record.expansion,
    record.productLine,
  ].filter(Boolean).map(normalizeSetName);
  if (refAliases.some((alias) => recordAliases.includes(alias))) return true;

  return classifyItemAsSingleOrSealed(record) === "sealed" && titleContainsSetName(record, refName);
}

function addSetCardRecord(group, record = {}, sourceType = "catalog") {
  const variantKey = getVariantKey(record);
  let variant = group.variants.find((entry) => entry.key === variantKey);
  if (!variant) {
    variant = {
      key: variantKey,
      label: getVariantLabel(variantKey),
      records: [],
      catalogRecords: [],
      ownedRecords: [],
      wishlistRecords: [],
      ownedQuantity: 0,
      wishlistQuantity: 0,
    };
    group.variants.push(variant);
  }
  variant.records.push(record);
  variant[`${sourceType}Records`]?.push(record);
  if (sourceType === "owned") {
    const quantity = getOwnedQuantity([record]);
    variant.ownedQuantity += quantity;
    group.ownedQuantity += quantity;
  }
  if (sourceType === "wishlist") {
    const quantity = getOwnedQuantity([record]);
    variant.wishlistQuantity += quantity;
    group.wishlistQuantity += quantity;
  }
  group.records.push(record);
  group[`${sourceType}Records`]?.push(record);
}

export function normalizeSetName(value = "") {
  return textKey(value);
}

export function getSetKey(record = {}, options = {}) {
  const id = explicitSetId(record);
  if (id) return `set:${compactKey(id)}`;
  const name = explicitSetName(record) || options.fallbackName || "";
  if (name) return `set:${compactKey(name)}`;
  return UNKNOWN_SET_KEY;
}

export function getCardNumber(source = {}) {
  const details = source.cardDetails || source.card_details || source.tcgCardDetails || source.tcg_card_details || {};
  return String(
    source.cardNumber ||
    source.card_number ||
    details.cardNumber ||
    details.card_number ||
    details.number ||
    source.number ||
    ""
  ).trim();
}

export function getCanonicalCardKey(source = {}) {
  return cardIdentityKey(source);
}

export function getSetDisplayName(source = {}) {
  return explicitSetName(source) || source.name || source.setName || source.expansion || "Set unknown";
}

export function classifyItemAsSingleOrSealed(source = {}) {
  const identityText = textKey([
    productTitle(source),
    source.productType,
    source.product_type,
    source.sealedProductType,
    source.sealed_product_type,
    source.productKind,
    source.product_kind,
    source.catalogType,
    source.catalog_type,
    source.category,
  ].filter(Boolean).join(" "));
  const catalogType = textKey(source.catalogType || source.catalog_type);
  const productKind = textKey(source.productKind || source.product_kind);
  const sealedFlag = source.isSealed ?? source.is_sealed;
  if (
    catalogType === "card" ||
    productKind === "card" ||
    getCardNumber(source) ||
    source.rarity ||
    /\bsingle card\b|\bindividual card\b|\bpromo card\b|\bgraded card\b|\bslab\b|\bcode card\b/.test(identityText)
  ) {
    return "single";
  }
  if (
    sealedFlag === true ||
    sealedFlag === "true" ||
    catalogType === "sealed" ||
    productKind === "sealed product" ||
    /\bsealed\b|\bbooster\b|\belite trainer\b|\betb\b|\bbox\b|\btin\b|\bbundle\b|\bpack\b|\bcollection\b|\bblister\b|\btrainer toolkit\b/.test(identityText)
  ) {
    return "sealed";
  }
  return "unknown";
}

export function getVariantKey(source = {}) {
  if (classifyItemAsSingleOrSealed(source) === "sealed") return "sealed_product";
  const text = variantSourceText(source) || catalogText(source);
  if (/\bpromo\b|\bblack star\b/.test(text)) return "promo";
  if (/\breverse\b/.test(text) && /\bholo\b|\bholofoil\b|\bfoil\b/.test(text)) return "reverse_holo";
  if (/\bholo\b|\bholofoil\b|\bfoil\b/.test(text)) return "holo";
  if (/\bnormal\b|\bregular\b|\bnon holo\b|\bnonholo\b/.test(text)) return "normal";
  return "unknown";
}

export function getVariantLabel(source = {}) {
  const key = typeof source === "string" ? source : getVariantKey(source);
  return {
    normal: "Normal",
    holo: "Holo",
    reverse_holo: "Reverse holo",
    promo: "Promo",
    sealed_product: "Sealed product",
    unknown: "Variant unknown",
  }[key] || "Variant unknown";
}

export function variantMatches(source = {}, filter = "all") {
  if (filter === "all") return true;
  return getVariantKey(source) === filter;
}

export function getOwnedQuantity(records = []) {
  return records.reduce((sum, record) => {
    const quantity = Number(record.quantity ?? record.qty ?? 1);
    return sum + (Number.isFinite(quantity) && quantity > 0 ? quantity : 1);
  }, 0);
}

export function compareSetMasteryRows(a = {}, b = {}, sortMode = "cardNumber") {
  if (sortMode === "name") {
    return compareText(productTitle(a), productTitle(b));
  }
  if (sortMode === "rarity") {
    return compareText(a.rarity || a.primaryRecord?.rarity || "", b.rarity || b.primaryRecord?.rarity || "") ||
      compareSetMasteryRows(a, b, "cardNumber");
  }
  const aNumber = getCardNumber(a);
  const bNumber = getCardNumber(b);
  const aMeta = getCardSortMeta({ ...a, cardNumber: aNumber });
  const bMeta = getCardSortMeta({ ...b, cardNumber: bNumber });
  return (
    (aMeta.missingSort ?? 0) - (bMeta.missingSort ?? 0) ||
    compareText(aMeta.prefix, bMeta.prefix) ||
    (aMeta.sort ?? 999999) - (bMeta.sort ?? 999999) ||
    compareText(aMeta.suffix, bMeta.suffix) ||
    compareText(aMeta.raw, bMeta.raw) ||
    compareText(productTitle(a), productTitle(b))
  );
}

export function groupVariantsByCard(records = []) {
  const groups = new Map();
  records.forEach((record) => {
    const key = cardIdentityKey(record) || `record:${groups.size}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        cardNumber: getCardNumber(record),
        title: productTitle(record) || "Unknown card",
        quantity: 0,
        variants: [],
        records: [],
      });
    }
    const group = groups.get(key);
    const variantKey = getVariantKey(record);
    let variant = group.variants.find((entry) => entry.key === variantKey);
    if (!variant) {
      variant = { key: variantKey, label: getVariantLabel(variantKey), quantity: 0, records: [] };
      group.variants.push(variant);
    }
    const quantity = getOwnedQuantity([record]);
    group.quantity += quantity;
    variant.quantity += quantity;
    variant.records.push(record);
    group.records.push(record);
  });
  return [...groups.values()].sort((a, b) => compareSetMasteryRows(a.records[0], b.records[0], "cardNumber"));
}

export function groupItemsBySet(items = [], catalogProducts = [], knownSets = []) {
  const allRecords = [...items, ...catalogProducts];
  const descriptors = buildDescriptors(knownSets, allRecords);
  const groups = new Map(descriptors.map((descriptor) => [descriptor.key, { descriptor, items: [], catalogProducts: [] }]));

  items.forEach((item) => {
    const descriptor = resolveDescriptor(item, descriptors, { allowSealedTitleMatch: classifyItemAsSingleOrSealed(item) === "sealed" });
    groups.get(descriptor.key).items.push(item);
  });

  catalogProducts.forEach((product) => {
    const descriptor = resolveDescriptor(product, descriptors, { allowSealedTitleMatch: classifyItemAsSingleOrSealed(product) === "sealed" });
    groups.get(descriptor.key).catalogProducts.push(product);
  });

  return [...groups.values()].filter((group) => group.items.length || group.catalogProducts.length);
}

export function getSetCatalogItems(setRef = {}, catalogProducts = []) {
  return catalogProducts.filter((product) =>
    classifyItemAsSingleOrSealed(product) === "single" &&
    setRefMatchesRecord(product, setRef)
  );
}

export function getSetSealedProducts(setRef = {}, catalogProducts = []) {
  return catalogProducts.filter((product) =>
    classifyItemAsSingleOrSealed(product) === "sealed" &&
    setRefMatchesRecord(product, setRef)
  );
}

export function getUserOwnedItemsForSet(setRef = {}, items = []) {
  return items.filter((item) => setRefMatchesRecord(item, setRef));
}

export function getWishlistItemsForSet(setRef = {}, wishlistItems = []) {
  return wishlistItems.filter((item) => setRefMatchesRecord(item, setRef));
}

export function searchSetsByName(query = "", setRows = [], options = {}) {
  const needle = textKey(query);
  if (!needle) return [];
  const limit = Number(options.limit || 6);
  const resultKey = (row = {}) => compactKey(String(row.name || getSetDisplayName(row)).replace(/^(sv|swsh|xy|ex|dp|hgss|bw|sm|scarlet\s*&?\s*violet|sword\s*&?\s*shield)\s*:\s*/i, ""));
  return setRows
    .map((row) => {
      const name = row.name || getSetDisplayName(row);
      const haystack = textKey([
        name,
        row.series,
        row.id,
        row.key,
        row.releaseDate,
        row.code,
        ...(Array.isArray(row.aliases) ? row.aliases : []),
        ...(Array.isArray(row.setAliases) ? row.setAliases : []),
      ].filter(Boolean).join(" "));
      const normalizedName = textKey(name);
      const exact = normalizedName === needle || (row.aliases || []).some((alias) => textKey(alias) === needle);
      const starts = normalizedName.startsWith(needle);
      const reverseContains = normalizedName.length >= 4 && needle.length > normalizedName.length && needle.includes(normalizedName);
      const contains = haystack.includes(needle) || reverseContains;
      return contains ? { row, score: exact ? 0 : starts ? 1 : normalizedName.includes(needle) ? 2 : 3 } : null;
    })
    .filter(Boolean)
    .sort((a, b) =>
      a.score - b.score ||
      Number(b.row.trackedItemCount || 0) - Number(a.row.trackedItemCount || 0) ||
      Number(b.row.catalogCards?.length || 0) - Number(a.row.catalogCards?.length || 0) ||
      compareText(a.row.name, b.row.name)
    )
    .filter((entry, index, sorted) => {
      const key = resultKey(entry.row);
      return sorted.findIndex((candidate) => resultKey(candidate.row) === key) === index;
    })
    .slice(0, limit)
    .map((entry) => entry.row);
}

// #20: when the catalog does not hold a full checklist but the set's printed
// size is known, list the missing card numbers so the person can see which
// cards they still need instead of a "partial" shrug. Names come from the
// catalog where known; otherwise the row is "Card #045".
export function cardNumberOrdinal(value = "") {
  const match = String(value || "").match(/\d+/);
  if (!match) return null;
  const number = Number.parseInt(match[0], 10);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function buildMissingNumberCards(setRow = {}, { ownedCardItems = [], catalogCards = [], totalCards = 0 } = {}) {
  const total = Number(totalCards) || 0;
  if (!total || total > 1000) return [];
  const owned = new Set(ownedCardItems.map((item) => cardNumberOrdinal(getCardNumber(item))).filter(Boolean));
  const catalogByOrdinal = new Map();
  catalogCards.forEach((product) => {
    const ordinal = cardNumberOrdinal(getCardNumber(product));
    if (ordinal && !catalogByOrdinal.has(ordinal)) catalogByOrdinal.set(ordinal, product);
  });
  const setName = getSetDisplayName(setRow) || setRow.name || "";
  const width = String(total).length;
  const missing = [];
  for (let ordinal = 1; ordinal <= total; ordinal += 1) {
    if (owned.has(ordinal)) continue;
    const known = catalogByOrdinal.get(ordinal);
    const cardNumber = `${String(ordinal).padStart(width, "0")}/${total}`;
    missing.push(known
      ? { ...known, synthetic: false }
      : {
        id: `missing-${compactKey(setName)}-${ordinal}`,
        name: `Card #${String(ordinal).padStart(width, "0")}`,
        cardName: `Card #${String(ordinal).padStart(width, "0")}`,
        cardNumber,
        setName,
        expansion: setName,
        catalogType: "card",
        productType: "Card",
        synthetic: true,
        nameUnknown: true,
      });
  }
  return missing;
}

export function buildSetCardRows(setRow = {}, options = {}) {
  const sortMode = options.sortMode || "cardNumber";
  const groups = new Map();
  const ensureGroup = (record = {}) => {
    const key = cardIdentityKey(record) || `record:${groups.size}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        title: productTitle(record) || "Unknown card",
        setName: getSetDisplayName(setRow),
        cardNumber: getCardNumber(record),
        rarity: record.rarity || "",
        imageRecord: record,
        primaryRecord: record,
        records: [],
        catalogRecords: [],
        ownedRecords: [],
        wishlistRecords: [],
        variants: [],
        ownedQuantity: 0,
        wishlistQuantity: 0,
        missing: false,
      });
    }
    const group = groups.get(key);
    if (!group.cardNumber && getCardNumber(record)) group.cardNumber = getCardNumber(record);
    if (!group.rarity && record.rarity) group.rarity = record.rarity;
    if (!group.title || group.title === "Unknown card") group.title = productTitle(record) || group.title;
    if (!group.imageRecord || explicitProductKey(record)) group.imageRecord = record;
    return group;
  };

  (setRow.catalogCards || []).forEach((record) => addSetCardRecord(ensureGroup(record), record, "catalog"));
  if (setRow.missingBasis === "numbers") {
    (setRow.missingCards || []).filter((record) => record.synthetic).forEach((record) => addSetCardRecord(ensureGroup(record), record, "catalog"));
  }
  (setRow.ownedCardItems || []).forEach((record) => addSetCardRecord(ensureGroup(record), record, "owned"));
  (setRow.wishlistItems || [])
    .filter((record) => classifyItemAsSingleOrSealed(record) !== "sealed")
    .forEach((record) => addSetCardRecord(ensureGroup(record), record, "wishlist"));

  return [...groups.values()].map((group) => {
    const missing = !group.ownedRecords.length
      && (Boolean(setRow.checklistAvailable) || (setRow.missingBasis === "numbers" && group.catalogRecords.length > 0));
    const variantOwnedCount = group.variants.filter((variant) => variant.ownedQuantity > 0).length;
    const variantWishlistCount = group.variants.filter((variant) => variant.wishlistQuantity > 0).length;
    return {
      ...group,
      missing,
      status: group.ownedQuantity > 0 ? "owned" : group.wishlistQuantity > 0 ? "wishlist" : missing ? "missing" : "tracked",
      variantCount: group.variants.length,
      variantOwnedCount,
      variantWishlistCount,
      variantCompletionLabel: "Variant checklist unavailable.",
      primaryRecord: group.catalogRecords[0] || group.ownedRecords[0] || group.wishlistRecords[0] || group.primaryRecord,
    };
  }).sort((a, b) => compareSetMasteryRows(a.primaryRecord, b.primaryRecord, sortMode));
}

export function findSetSummaryForItem(item = {}, setRows = []) {
  if (!item || !setRows.length) return null;
  const directContainer = setRows.find((row) => [
    ...(row.ownedItems || []),
    ...(row.ownedCardItems || []),
    ...(row.ownedSealedItems || []),
    ...(row.wishlistItems || []),
    ...(row.catalogCards || []),
    ...(row.sealedProducts || []),
    ...(row.catalogSealedProducts || []),
  ].some((record) => recordReferenceMatches(record, item)));
  if (directContainer) return directContainer;

  const key = getSetKey(item);
  if (key !== UNKNOWN_SET_KEY) {
    const normalizedName = key.replace(/^set:/, "");
    return setRows.find((row) =>
      row.key === key ||
      compactKey(row.id) === normalizedName ||
      compactKey(row.name) === normalizedName
    ) || null;
  }

  return setRows.find((row) => row.key === UNKNOWN_SET_KEY || row.unknownSet) || null;
}

export function deriveSetCompletionSummary({ items = [], wishlistItems = [], catalogProducts = [], knownSets = [], includeEmptyKnownSets = false } = {}) {
  const allRecords = [...items, ...wishlistItems, ...catalogProducts];
  const descriptors = buildDescriptors(knownSets, allRecords);
  const rows = new Map(descriptors.map((descriptor) => [descriptor.key, {
    id: descriptor.id,
    key: descriptor.key,
    name: descriptor.name,
    series: descriptor.series,
    releaseDate: descriptor.releaseDate,
    logoUrl: descriptor.logoUrl,
    symbolUrl: descriptor.symbolUrl,
    aliases: descriptor.aliases,
    totalCards: descriptor.totalCards,
    checklistAvailable: descriptor.checklistComplete,
    unknownSet: Boolean(descriptor.unknown),
    ownedItems: [],
    ownedCardItems: [],
    ownedSealedItems: [],
    wishlistItems: [],
    catalogCards: [],
    catalogSealedProducts: [],
    sealedProducts: [],
    missingCards: [],
  }]));

  items.forEach((item) => {
    const kind = classifyItemAsSingleOrSealed(item);
    const descriptor = resolveDescriptor(item, descriptors, { allowSealedTitleMatch: kind === "sealed" });
    const row = rows.get(descriptor.key);
    row.ownedItems.push(item);
    if (kind === "sealed") row.ownedSealedItems.push(item);
    if (kind === "single") row.ownedCardItems.push(item);
  });

  wishlistItems.forEach((item) => {
    const kind = classifyItemAsSingleOrSealed(item);
    const descriptor = resolveDescriptor(item, descriptors, { allowSealedTitleMatch: kind === "sealed" });
    rows.get(descriptor.key).wishlistItems.push(item);
  });

  catalogProducts.forEach((product) => {
    const kind = classifyItemAsSingleOrSealed(product);
    const descriptor = resolveDescriptor(product, descriptors, { allowSealedTitleMatch: kind === "sealed" });
    const row = rows.get(descriptor.key);
    if (kind === "sealed") row.catalogSealedProducts.push(product);
    if (kind === "single") row.catalogCards.push(product);
  });

  return [...rows.values()].map((row) => {
    const ownedCardGroups = groupVariantsByCard(row.ownedCardItems);
    const ownedCardKeys = new Set(row.ownedCardItems.map(cardIdentityKey).filter(Boolean));
    const ownedCardNumberKeys = new Set(row.ownedCardItems.map((item) => getCardNumber(item)).filter(Boolean).map(compactKey));
    const catalogCards = uniqueBy(row.catalogCards, cardIdentityKey).sort((a, b) => compareSetMasteryRows(a, b, "cardNumber"));
    const catalogSealedProducts = uniqueBy(row.catalogSealedProducts, explicitProductKey).sort((a, b) => compareSetMasteryRows(a, b, "name"));
    const checklistAvailable = Boolean(row.checklistAvailable || (row.totalCards > 0 && catalogCards.length >= row.totalCards));
    // A111 (2026-11-01): the base checklist is one card per card number. Variant
    // rows of the same number (reverse holo, promo stamps) and secret rares
    // numbered past the printed set total are not counted as missing; they are
    // listed separately as optional extras.
    const checklistBaseCards = uniqueBy(catalogCards, (product) => {
      const cardNumber = getCardNumber(product);
      return cardNumber ? `number:${compactKey(cardNumber)}` : cardIdentityKey(product);
    });
    const withinPrintedTotal = (product) => {
      if (!(row.totalCards > 0)) return true;
      const ordinal = cardNumberOrdinal(getCardNumber(product));
      return !ordinal || ordinal <= row.totalCards;
    };
    const isMissing = (product) => {
      const productKey = cardIdentityKey(product);
      const cardNumber = getCardNumber(product);
      return !ownedCardKeys.has(productKey) && !(cardNumber && ownedCardNumberKeys.has(compactKey(cardNumber)));
    };
    const checklistMissingCards = checklistAvailable ? checklistBaseCards.filter((product) => withinPrintedTotal(product) && isMissing(product)) : [];
    const optionalMissingCards = checklistAvailable ? checklistBaseCards.filter((product) => !withinPrintedTotal(product) && isMissing(product)) : [];
    // The by-number estimate is only honest when every owned card has a
    // number inside the printed total; otherwise fall back to "needs checklist".
    const ownedOrdinals = row.ownedCardItems.map((item) => cardNumberOrdinal(getCardNumber(item)));
    const numbersReliable = row.totalCards > 0 && row.ownedCardItems.length > 0 && ownedOrdinals.every((ordinal) => ordinal && ordinal <= row.totalCards);
    const numberMissingCards = !checklistAvailable && numbersReliable
      ? buildMissingNumberCards(row, { ownedCardItems: row.ownedCardItems, catalogCards, totalCards: row.totalCards })
      : [];
    const missingBasis = checklistAvailable ? "checklist" : numbersReliable ? "numbers" : "none";
    const missingCards = missingBasis === "checklist" ? checklistMissingCards : numberMissingCards;
    const missingSupported = missingBasis !== "none";
    const ownedCount = ownedCardGroups.length;
    const ownedQuantity = getOwnedQuantity(row.ownedCardItems);
    const missingCount = missingSupported ? missingCards.length : null;
    const hasCompletionBasis = row.totalCards > 0 && (ownedCount > 0 || catalogCards.length > 0);
    const percent = hasCompletionBasis ? Math.min(100, Math.round((ownedCount / row.totalCards) * 100)) : null;
    const trackedItemCount = row.ownedItems.length + row.wishlistItems.length;
    return {
      ...row,
      catalogCards,
      catalogSealedProducts,
      sealedProducts: catalogSealedProducts,
      missingCards,
      optionalMissingCards,
      optionalMissingCount: optionalMissingCards.length,
      missingBasis,
      missingSupported,
      missingCount,
      missingCountLabel: missingSupported ? String(missingCount) : "Missing count needs checklist data.",
      checklistAvailable,
      checklistStatus: checklistAvailable
        ? "Full checklist available"
        : missingBasis === "numbers"
          ? `Missing list by card number (${row.totalCards} in set); names fill in as the catalog grows`
          : "Set checklist unavailable",
      ownedCount,
      ownedQuantity,
      trackedItemCount,
      trackedCardCount: row.ownedCardItems.length,
      trackedSealedCount: row.ownedSealedItems.length,
      variantGroups: ownedCardGroups,
      percent,
      completionLabel: percent === null
        ? `${trackedItemCount} tracked`
        : checklistAvailable
          ? `${percent}% complete`
          : `${percent}% completion estimate`,
      progressCopy: checklistAvailable
        ? `${ownedCount} owned of ${row.totalCards || checklistBaseCards.length} cards.${optionalMissingCards.length ? ` ${optionalMissingCards.length} secret rare${optionalMissingCards.length === 1 ? "" : "s"} past the set total and other-print variants are not counted as missing.` : ""}`
        : missingBasis === "numbers"
          ? `${ownedCount} owned of ${row.totalCards} card numbers; ${missingCount} still missing by number.`
          : row.totalCards > 0
            ? `${ownedCount} owned cards. Missing count needs checklist data.`
            : `${trackedItemCount} tracked items. Missing count needs checklist data.`,
    };
  })
    .filter((row) => row.trackedItemCount > 0 || row.catalogCards.length || row.sealedProducts.length || (includeEmptyKnownSets && !row.unknownSet))
    .sort((a, b) =>
      Number(b.trackedItemCount || 0) - Number(a.trackedItemCount || 0) ||
      Number(b.ownedCount || 0) - Number(a.ownedCount || 0) ||
      compareText(a.name, b.name)
    );
}

export function deriveSetCompletion(options = {}) {
  return deriveSetCompletionSummary(options);
}
