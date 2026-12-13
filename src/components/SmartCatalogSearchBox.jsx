import ItemPhoto from "./ItemPhoto.jsx";
import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { getCatalogHighlightParts } from "../utils/catalogSearchPresentation.mjs";
import "./smart-catalog-search.css";
import {
  catalogRowFitsSearchFilters,
  detectCatalogSearchMode,
  getCachedCatalogRecommendations,
  getCatalogRecommendations,
  isCatalogSearchDebugEnabled,
  normalizeCatalogQuery,
} from "../services/pokemonCatalogSearch";
import { searchCatalog } from "../utils/catalogSearchUtils";
import {
  getProductDisplayTitle,
  getProductImageFallback,
  getProductImageUrl,
  getProductSetLabel,
  getProductTypeLabel,
} from "../utils/productDisplayUtils";

const EMPTY_OPTIONS = Object.freeze([]);

function renderHighlighted(label, query) {
  const text = String(label || "");
  const parts = getCatalogHighlightParts(text, query);
  if (!parts) return text;
  return (
    <>
      {parts.before}<mark>{parts.match}</mark>{parts.after}
    </>
  );
}

function CatalogSuggestionThumbnail({ suggestion }) {
  const product = suggestion.product || {};
  const imageUrl = suggestion.imageUrl || getProductImageUrl(product);
  if (suggestion.iconText && !suggestion.product) {
    return (
      <span className="smart-catalog-suggestion-thumb smart-catalog-scope-thumb">
        {suggestion.iconText}
      </span>
    );
  }
  const fallback = getProductImageFallback(product, {
    title: suggestion.label || getProductDisplayTitle(product),
    setName: getProductSetLabel(product),
    productType: suggestion.type || getProductTypeLabel(product),
  });

  return (
    // Nov 28 2026 (simpler app): with no picture, the tile shows the name's first letters, not the
    // whole name and set again in tiny text right beside the same words.
    <ItemPhoto src={imageUrl} product={product} sizes="56px" alt="" fallback={<span className="smart-catalog-suggestion-thumb branded-product-fallback" aria-hidden="true">
      <strong>{fallback.initials}</strong>
    </span>} />
  );
}

function suggestionKey(suggestion = {}) {
  const product = suggestion.product || {};
  return [
    product.id || suggestion.id || "",
    suggestion.mode || "",
    suggestion.label || "",
    suggestion.description || "",
    suggestion.searchValue || "",
    suggestion.badge || suggestion.type || "",
    suggestion.marketPrice || "",
  ].join("|");
}

function suggestionListsMatch(current = [], next = []) {
  if (current === next) return true;
  if (!Array.isArray(current) || !Array.isArray(next)) return false;
  if (current.length !== next.length) return false;
  return current.every((suggestion, index) => suggestionKey(suggestion) === suggestionKey(next[index]));
}

function timingMatches(current, next) {
  if (current === next) return true;
  if (!current || !next) return false;
  return current.elapsedMs === next.elapsedMs &&
    current.sourceName === next.sourceName &&
    current.cacheState === next.cacheState &&
    current.searchPhase === next.searchPhase;
}

export default function SmartCatalogSearchBox({
  value,
  onChange,
  onSearch,
  onSelectSuggestion,
  supabase,
  isSupabaseConfigured,
  mapRow,
  productGroup = "All",
  dataFilter = "All",
  // #16 (Dec 12 2026): the game and language the catalog suggestions search (the Market passes its
  // Game and Language choices; other boxes search Pokémon, as before).
  game = "pokemon",
  language = "auto",
  placeholder = "Search Pokemon catalog...",
  className = "",
  inputClassName = "",
  closeSignal = 0,
  maxSuggestions = 5,
  suggestionFilter = null,
  inlineResults = false,
  emptyMessage = "No matches found.",
  renderEmptyActions = null,
  money = (amount) => `$${Number(amount || 0).toFixed(2)}`,
  autoFocus = false,
  inputLabel = "",
  localCatalogProducts = EMPTY_OPTIONS,
  includeScopeSuggestions = false,
  searchCategories = EMPTY_OPTIONS,
  scopeSets = EMPTY_OPTIONS,
  scopeProductTypes = EMPTY_OPTIONS,
  suppressSuggestions = false,
  timingStatusLabel = "",
  // Nov 28 2026 (simpler app): inline results stay open when focus leaves the box, so tapping a
  // button below the list does not make the list vanish under the finger.
  keepOpen = false,
}) {
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [lastTiming, setLastTiming] = useState(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [focusRequest, setFocusRequest] = useState(0);
  const [dismissedQuery, setDismissedQuery] = useState(null);
  const controlId = useId();
  const listboxId = `${controlId}-suggestions`;
  const statusId = `${controlId}-status`;
  const optionId = (index) => `${controlId}-option-${index}`;
  const requestId = useRef(0);
  const abortRef = useRef(null);
  const mapRowRef = useRef(mapRow);
  const deferredValue = useDeferredValue(value);
  const cleanedValue = normalizeCatalogQuery(deferredValue);
  const immediateCleanedValue = normalizeCatalogQuery(value);
  const showTiming = isCatalogSearchDebugEnabled();

  function titleForProduct(product = {}) {
    return getProductDisplayTitle(product) || "Catalog item";
  }

  function typeForProduct(product = {}) {
    return getProductTypeLabel(product) || "Product";
  }

  // #16 (Dec 12 2026): the box's filters apply to the bundled catalog's suggestions too, not only the
  // database's (a Sealed search does not suggest a bundled card).
  const buildLocalSuggestions = useCallback((queryValue = "") => {
    if (!Array.isArray(localCatalogProducts) || !localCatalogProducts.length) return [];
    const shown = Math.max(maxSuggestions, 8);
    return searchCatalog(queryValue, localCatalogProducts, shown * 4)
      .filter((result) => catalogRowFitsSearchFilters(result.item || {}, { productGroup, dataFilter, game, language }))
      .map((result, index) => {
        const product = result.item || {};
        const label = titleForProduct(product);
        const productType = typeForProduct(product);
        return {
          id: `local-${product.id || label}-${index}`,
          // Nov 28 2026 (simpler app): one list of results; the set name, not search internals.
          section: "Products",
          type: productType,
          label,
          description: [
            product.setName || product.set_name || product.expansion || "",
            product.cardNumber || product.card_number ? `#${product.cardNumber || product.card_number}` : "",
          ].filter(Boolean).join(" · "),
          badge: productType,
          searchValue: label,
          imageUrl: getProductImageUrl(product),
          marketPrice: product.marketPrice || product.market_price || product.marketValue || product.market_value || 0,
          product,
        };
      })
      .filter((suggestion) => typeof suggestionFilter !== "function" || suggestionFilter(suggestion))
      .slice(0, shown);
  }, [dataFilter, game, language, localCatalogProducts, maxSuggestions, productGroup, suggestionFilter]);

  const buildScopeSuggestions = useCallback((queryValue = "") => {
    if (!includeScopeSuggestions) return [];
    const labelQuery = String(queryValue || "").trim();
    const normalized = normalizeCatalogQuery(labelQuery);
    const mode = detectCatalogSearchMode(labelQuery);
    const exactIdentifier = ["barcode", "id"].includes(mode);
    if (!normalized || (normalized.length < 2 && !exactIdentifier)) return [];

    const suggestions = [];
    const addSuggestion = (suggestion) => {
      if (!suggestion?.label) return;
      suggestions.push({
        section: "Narrow your search",
        searchValue: labelQuery,
        ...suggestion,
      });
    };

    if (exactIdentifier) {
      addSuggestion({
        id: `scope-barcode-${normalized}`,
        type: "UPC / SKU",
        label: "UPC / SKU lookup",
        description: "Search exact barcode, SKU, or product ID",
        badge: "UPC/SKU",
        mode: "barcode",
        iconText: "UPC",
      });
    }

    const category = searchCategories[0];
    if (category) {
      addSuggestion({
        id: `scope-category-${normalizeCatalogQuery(category.value || category.label || "pokemon")}`,
        type: "Category",
        label: `in ${category.label || category.value}`,
        description: category.description || `Search ${labelQuery} in ${category.label || category.value}`,
        badge: "Category",
        mode: "category",
        category: category.value || category.label,
        iconText: "TCG",
      });
    }

    const matchingSets = (Array.isArray(scopeSets) ? scopeSets : [])
      .map((set) => {
        const name = set.name || set.setName || set.label || "";
        const aliases = [name, set.code, set.setCode, set.series, ...(set.setAliases || []), ...(set.aliases || [])]
          .filter(Boolean)
          .map((item) => normalizeCatalogQuery(item));
        const bestMatch = aliases.some((alias) => {
          if (!alias) return false;
          if (alias.length <= 2 || normalized.length <= 2) return alias === normalized || normalized.split(" ").includes(alias);
          return alias.includes(normalized) || normalized.includes(alias);
        });
        return bestMatch && name ? { ...set, name } : null;
      })
      .filter(Boolean)
      .slice(0, 2);

    matchingSets.forEach((set, index) => {
      addSuggestion({
        id: `scope-set-${normalizeCatalogQuery(set.name)}-${index}`,
        type: "Set",
        label: `in Set: ${set.name}`,
        description: set.series ? `${set.series} expansion` : "Filter to this set or expansion",
        badge: "Set",
        mode: "set",
        setName: set.name,
        iconText: "SET",
      });
    });

    const sealedIntent = /\b(etb|elite trainer|booster|bundle|box|sealed|tin|blister|collection|upc|ultra premium|pack)\b/.test(normalized);
    const cardIntent = /\b(card|sir|ir|ex|gx|vmax|vstar|trainer|energy|reverse|holo|rare|pikachu|charizard|mew|eevee)\b/.test(normalized) ||
      /^(tg|gg|svp|h|rc)?\d{1,4}(\/(tg|gg|svp|h|rc)?\d{1,4})?$/.test(normalized);
    const baseTypes = Array.isArray(scopeProductTypes) && scopeProductTypes.length
      ? scopeProductTypes
      : [
          { label: "Card", filterKind: "card", description: "Individual cards and code cards" },
          { label: "Sealed", filterKind: "sealed", description: "Boxes, bundles, tins, packs, and sealed products" },
          { label: "Product", filterKind: "All", description: "All catalog products" },
        ];
    const orderedTypes = [...baseTypes].sort((a, b) => {
      const aLabel = String(a.label || a.value || a).toLowerCase();
      const bLabel = String(b.label || b.value || b).toLowerCase();
      const score = (label) => {
        if (sealedIntent && label.includes("sealed")) return -2;
        if (cardIntent && label.includes("card")) return -2;
        if (label.includes("product")) return 1;
        return 0;
      };
      return score(aLabel) - score(bLabel);
    });

    orderedTypes.slice(0, 3).forEach((type) => {
      const label = type.label || type.value || type;
      addSuggestion({
        id: `scope-kind-${normalizeCatalogQuery(label)}`,
        type: "Type",
        label: `type ${label}`,
        description: type.description || `Limit results to ${label}`,
        badge: label,
        mode: "catalogKind",
        filterKind: type.filterKind || type.kind || type.value || label,
        productType: type.productType || "",
        iconText: String(label).slice(0, 3).toUpperCase(),
      });
    });

    return suggestions.slice(0, 5);
  }, [includeScopeSuggestions, scopeProductTypes, scopeSets, searchCategories]);

  function dedupeSuggestionList(list = []) {
    const seen = new Set();
    return list.filter((suggestion) => {
      const product = suggestion.product || {};
      const key = String(product.id || suggestion.id || `${suggestion.mode || ""}-${suggestion.label}-${suggestion.description}`).toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function setSuggestionsIfChanged(nextSuggestions = []) {
    setSuggestions((current) => suggestionListsMatch(current, nextSuggestions) ? current : nextSuggestions);
  }

  function setLastTimingIfChanged(nextTiming) {
    setLastTiming((current) => timingMatches(current, nextTiming) ? current : nextTiming);
  }

  useEffect(() => {
    mapRowRef.current = mapRow;
  }, [mapRow]);

  useEffect(() => () => {
    requestId.current += 1;
    abortRef.current?.abort?.();
  }, [closeSignal]);

  const searchInputs = [cleanedValue, dataFilter, deferredValue, game, includeScopeSuggestions, isSupabaseConfigured, language, localCatalogProducts, maxSuggestions, productGroup, scopeProductTypes, scopeSets, searchCategories, supabase, suggestionFilter, suppressSuggestions];
  const [previousSearchInputs, setPreviousSearchInputs] = useState(null);
  const [previousCloseSignal, setPreviousCloseSignal] = useState(closeSignal);
  if (previousCloseSignal !== closeSignal) {
    setPreviousCloseSignal(closeSignal);
    setOpen(false);
    setLoading(false);
    setActiveIndex(-1);
  }
  const exactIdentifier = ["barcode", "id"].includes(detectCatalogSearchMode(deferredValue));
  const canSearch = Boolean(cleanedValue && (cleanedValue.length >= 2 || exactIdentifier));
  if (!previousSearchInputs || searchInputs.some((input, index) => !Object.is(input, previousSearchInputs[index]))) {
    setPreviousSearchInputs(searchInputs);
    setErrorMessage("");
    if (suppressSuggestions || !canSearch || dismissedQuery === cleanedValue) {
      if (!canSearch) setSuggestionsIfChanged([]);
      setLoading(false);
      setOpen(false);
      setActiveIndex(-1);
    } else if (!isSupabaseConfigured || !supabase) {
      const localSuggestions = dedupeSuggestionList([
        ...buildScopeSuggestions(deferredValue), ...buildLocalSuggestions(deferredValue),
      ]).slice(0, maxSuggestions);
      setSuggestionsIfChanged(localSuggestions);
      setLoading(false);
      setOpen(true);
      setActiveIndex(localSuggestions.length ? 0 : -1);
      setLastTimingIfChanged({ sourceName: "catalog seed", cacheState: "local", searchPhase: "local" });
    } else {
      const cached = getCachedCatalogRecommendations({ query: deferredValue, productGroup, dataFilter, limit: maxSuggestions, game, language });
      const filtered = cached ? (typeof suggestionFilter === "function" ? (cached.suggestions || []).filter(suggestionFilter) : cached.suggestions || []) : [];
      setSuggestionsIfChanged(cached ? dedupeSuggestionList([
        ...buildScopeSuggestions(deferredValue), ...buildLocalSuggestions(deferredValue), ...filtered,
      ]).slice(0, maxSuggestions) : []);
      setLoading(!cached);
      setOpen(true);
      setActiveIndex(-1);
      if (cached) setLastTimingIfChanged({ elapsedMs: cached.elapsedMs, sourceName: cached.sourceName, cacheState: "hit", searchPhase: cached.searchPhase });
    }
  }

  useEffect(() => {
    if (suppressSuggestions || !canSearch || dismissedQuery === cleanedValue || immediateCleanedValue !== cleanedValue || !isSupabaseConfigured || !supabase) return;
    const currentRequestId = requestId.current + 1;
    requestId.current = currentRequestId;
    abortRef.current?.abort?.();
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    abortRef.current = controller;
    let active = true;

    const timer = window.setTimeout(async () => {
      if (!active || requestId.current !== currentRequestId) return;
      try {
        const result = await getCatalogRecommendations({
          supabase,
          query: deferredValue,
          productGroup,
          dataFilter,
          game,
          language,
          mapRow: mapRowRef.current,
          limit: maxSuggestions,
          signal: controller?.signal,
        });
        if (!active || requestId.current !== currentRequestId) return;
        const filteredSuggestions = typeof suggestionFilter === "function"
          ? (result.suggestions || []).filter((suggestion) => suggestionFilter(suggestion))
          : (result.suggestions || []);
        const nextSuggestions = dedupeSuggestionList([
          ...buildScopeSuggestions(deferredValue),
          ...buildLocalSuggestions(deferredValue),
          ...filteredSuggestions,
        ]).slice(0, maxSuggestions);
        setSuggestionsIfChanged(nextSuggestions);
        setOpen(true);
        setActiveIndex((current) => nextSuggestions.length ? Math.min(Math.max(0, current), nextSuggestions.length - 1) : -1);
        setErrorMessage("");
        setLastTimingIfChanged({ elapsedMs: result.elapsedMs, sourceName: result.sourceName, cacheState: result.cached ? "hit" : result.cacheState, searchPhase: result.searchPhase });
      } catch (error) {
        if (!active || requestId.current !== currentRequestId) return;
        if (error?.name === "AbortError") return;
        setSuggestionsIfChanged([]);
        setOpen(true);
        setErrorMessage(error?.message || "Catalog search is unavailable. Try again.");
        setActiveIndex(-1);
      } finally {
        if (active && requestId.current === currentRequestId) setLoading(false);
      }
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller?.abort?.();
    };
  }, [buildLocalSuggestions, buildScopeSuggestions, canSearch, cleanedValue, dataFilter, deferredValue, dismissedQuery, focusRequest, game, immediateCleanedValue, isSupabaseConfigured, language, maxSuggestions, productGroup, supabase, suggestionFilter, suppressSuggestions]);

  const popupVisible = !suppressSuggestions && dismissedQuery !== immediateCleanedValue && open && Boolean(suggestions.length || loading || errorMessage || cleanedValue.length >= 2);
  const activeOptionId = popupVisible && activeIndex >= 0 && suggestions[activeIndex] ? `${controlId}-option-${activeIndex}` : undefined;

  useEffect(() => {
    if (activeOptionId) document.getElementById(activeOptionId)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activeOptionId]);

  const groupedSuggestions = useMemo(() => {
    return suggestions.reduce((groups, suggestion, index) => {
      const section = suggestion.section || "Suggestions";
      groups[section] = [...(groups[section] || []), { ...suggestion, index }];
      return groups;
    }, {});
  }, [suggestions]);

  function stopPendingSearch() {
    requestId.current += 1;
    abortRef.current?.abort?.();
    setLoading(false);
  }

  function dismissSuggestions() {
    stopPendingSearch();
    setDismissedQuery(immediateCleanedValue);
    setOpen(false);
    setActiveIndex(-1);
  }

  function selectSuggestion(suggestion) {
    const nextValue = suggestion.searchValue || suggestion.label || value;
    stopPendingSearch();
    onChange?.(nextValue);
    setOpen(false);
    setActiveIndex(-1);
    if (typeof document !== "undefined") document.activeElement?.blur?.();
    setDismissedQuery(normalizeCatalogQuery(nextValue));
    onSelectSuggestion?.({ ...suggestion, searchValue: nextValue });
  }

  function handleKeyDown(event) {
    // Enter and arrow keys belong to the IME until composition is committed.
    if (event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown" && suggestions.length) {
      event.preventDefault();
      setDismissedQuery(null);
      setOpen(true);
      setActiveIndex((current) => open ? Math.min(suggestions.length - 1, current + 1) : 0);
      return;
    }
    if (event.key === "ArrowUp" && suggestions.length) {
      event.preventDefault();
      setDismissedQuery(null);
      setOpen(true);
      setActiveIndex((current) => !open || current < 0 ? suggestions.length - 1 : Math.max(0, current - 1));
      return;
    }
    if (open && suggestions.length && ["Home", "End"].includes(event.key)) {
      event.preventDefault();
      setActiveIndex(event.key === "Home" ? 0 : suggestions.length - 1);
      return;
    }
    if (event.key === "Escape" && popupVisible) {
      event.preventDefault();
      event.stopPropagation();
      dismissSuggestions();
      return;
    }
    if (event.key === "Enter" && open && activeIndex >= 0 && suggestions[activeIndex]) {
      event.preventDefault();
      selectSuggestion(suggestions[activeIndex]);
      return;
    }
    if (event.key === "Enter" && onSearch) {
      event.preventDefault();
      dismissSuggestions();
      onSearch(value);
    }
  }

  return (
    <div className={`smart-catalog-search ${className}`} onBlur={(event) => {
      if (!keepOpen && !event.currentTarget.contains(event.relatedTarget)) dismissSuggestions();
    }}>
      <input
        id={`${controlId}-input`}
        className={inputClassName}
        value={value}
        onChange={(event) => {
          stopPendingSearch();
          setDismissedQuery(null);
          const nextValue = event.target.value;
          const nextCleanedValue = normalizeCatalogQuery(nextValue);
          const nextMode = detectCatalogSearchMode(nextValue);
          const nextExactIdentifier = ["barcode", "id"].includes(nextMode);
          const cached = getCachedCatalogRecommendations({
            query: nextValue,
            productGroup,
            dataFilter,
            limit: maxSuggestions,
          });
          const cachedSuggestions = cached?.suggestions || [];
          const scopeSuggestions = buildScopeSuggestions(nextValue);
          setSuggestionsIfChanged(scopeSuggestions);
          setErrorMessage("");
          setActiveIndex(scopeSuggestions.length ? 0 : -1);
          if (cached) {
            const nextSuggestions = dedupeSuggestionList([...scopeSuggestions, ...cachedSuggestions]).slice(0, maxSuggestions);
            setSuggestionsIfChanged(nextSuggestions);
            setLoading(false);
            setActiveIndex(nextSuggestions.length ? 0 : -1);
          } else {
            setLoading(Boolean(nextCleanedValue && (nextCleanedValue.length >= 2 || nextExactIdentifier)));
          }
          onChange?.(nextValue);
          if (!suppressSuggestions) setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          if (!suppressSuggestions && canSearch) {
            setDismissedQuery(null);
            setOpen(true);
            setFocusRequest((current) => current + 1);
            if (isSupabaseConfigured && supabase && !suggestions.length) setLoading(true);
          }
        }}
        placeholder={placeholder}
        autoFocus={autoFocus}
        aria-label={inputLabel || placeholder}
        role="combobox"
        aria-expanded={popupVisible}
        aria-autocomplete="list"
        aria-controls={popupVisible ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        aria-describedby={statusId}
      />
      <span id={statusId} className="smart-catalog-announcement" role="status" aria-live="polite" aria-atomic="true">
        {popupVisible ? loading ? "Finding catalog matches." : errorMessage ? "Catalog search is unavailable." : suggestions.length ? `${suggestions.length} catalog suggestions available. Use the arrow keys to review and Enter to choose.` : emptyMessage : ""}
      </span>
      {popupVisible ? (
        <div
          id={listboxId}
          className={`smart-catalog-suggestions ${inlineResults ? "smart-catalog-suggestions--inline" : ""}`}
          role="listbox"
          tabIndex={-1}
          aria-label="Catalog suggestions"
          aria-busy={loading}
          onMouseDown={(event) => event.preventDefault()}
        >
          {loading ? <div className="smart-catalog-suggestion-status">Finding smart matches...</div> : null}
          {!loading && errorMessage ? <div className="smart-catalog-suggestion-status error" role="alert">{errorMessage}</div> : null}
          {showTiming && !loading && !errorMessage && lastTiming?.elapsedMs ? (
            <div className="smart-catalog-suggestion-status">
              {timingStatusLabel || `Search completed in ${lastTiming.elapsedMs}ms via ${lastTiming.sourceName || "catalog"} (${lastTiming.cacheState || "miss"}).`}
            </div>
          ) : null}
          {!loading && !errorMessage && suggestions.length === 0 && immediateCleanedValue.length >= 2 ? (
            <div className="smart-catalog-suggestion-status smart-catalog-empty-state">
              <span>{emptyMessage}</span>
              {typeof renderEmptyActions === "function" ? renderEmptyActions() : null}
            </div>
          ) : null}
          {Object.entries(groupedSuggestions).map(([section, items]) => (
            <div className="smart-catalog-suggestion-section" key={section}>
              {Object.keys(groupedSuggestions).length > 1 ? <div className="smart-catalog-suggestion-heading">{section}</div> : null}
              {items.map((suggestion) => (
                <button
                  type="button"
                  key={suggestion.id}
                  id={optionId(suggestion.index)}
                  tabIndex={-1}
                  className={suggestion.index === activeIndex ? "smart-catalog-suggestion active" : "smart-catalog-suggestion"}
                  onMouseMove={(event) => {
                    // Scrolling an option into view can move the list under a
                    // stationary pointer. Keep the keyboard selection intact.
                    if (event.movementX || event.movementY) setActiveIndex(suggestion.index);
                  }}
                  onClick={() => selectSuggestion(suggestion)}
                  role="option"
                  aria-selected={suggestion.index === activeIndex}
                >
                  <CatalogSuggestionThumbnail suggestion={suggestion} />
                  <span className="smart-catalog-suggestion-copy">
                    <strong>{renderHighlighted(suggestion.label, value)}</strong>
                    <small>{suggestion.description || suggestion.searchValue}</small>
                  </span>
                  <span className="smart-catalog-suggestion-meta">
                    <span className="status-badge">{suggestion.badge || suggestion.type}</span>
                    {Number(suggestion.marketPrice || 0) > 0 ? <small>{money(suggestion.marketPrice)}</small> : null}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
