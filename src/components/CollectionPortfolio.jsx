import { useEffect, useMemo, useRef, useState } from "react";
import { exportFile, exportFileError, exportFileStatus } from "../native/nativeFiles.js";
import { BottomSheet, FilterButton, PrimaryButton, QuietButton, SearchField, SecondaryButton } from "./operations/OperationsUI.jsx";
import { PortfolioChooser, PortfolioItemGrid, PortfolioMostValuable, PortfolioValueChart } from "./CollectionPortfolioViews.jsx";
import { createPortfolioStore, getPortfolioItemKey, getPortfolioItemValuation, portfolioSeries, selectPortfolioItems, summarizePortfolio } from "../utils/collectionPortfolio.mjs";
import { groupCollectionCopies } from "../utils/collectionCopyGroups.mjs";
import { createRestockDetailsHistory } from "../utils/restockDetailsHistory.mjs";
import { copyRecognition, sortCollectionGroups } from "../utils/collectionBrowse.mjs";
import { inferOwnedItemPurpose, OWNED_ITEM_PURPOSE_OPTIONS } from "../features/ownedItems/ownedItemPurpose.js";
import CollectionBrowseTools from './CollectionBrowseTools.jsx';
import PhoneMotionControl from './PhoneMotionControl.jsx';
import { CollectionCopyCompare, CollectionExportReview } from './CollectionRecordTools.jsx';
import { collectionPreferenceStore, filterOwnedCollection, collectionCurrencyTotals, collectionExportRows, collectionRowsCsv } from '../utils/collectionNext.mjs';
import { boundedPreview, changeLine, describePortfolioChanges, portfolioMembershipChanges } from '../utils/bulkChangePreview.mjs';
import './collection-next.css';

const PERIODS = [["1d", "1D"], ["7d", "7D"], ["1m", "1M"], ["3m", "3M"], ["6m", "6M"], ["max", "MAX"]];
const EMPTY_FEATURES = Object.freeze({});
const EMPTY_FILTERS = Object.freeze({});
const EMPTY_LIST = Object.freeze([]);
const EXTRA_FILTER_LABELS = {storage:"Storage", language:"Language", finish:"Finish", edition:"Edition", coverage:"Valuation"};
const COVERAGE_LABELS = {valued:"Valued in USD", unvalued:"Not valued", "other-currency":"Other currencies"};
const money = (value) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
const title = (item) => item.name || item.title || item.cardName || item.productName || "Untitled item";
const valueForItem = (item) => getPortfolioItemValuation(item).value;
function deviceStorage() { try { return window.localStorage; } catch { return undefined; } }
function identity(prefix) { return `${prefix}-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`; }

export default function CollectionPortfolio({
  items = [], visibleItems = [], preferenceScope, query, onQueryChange, conditionFilter,
  onOpenFilters, onClearFilters, onOpenItem, onOpenGroup, onAddItem, onScanCard, onSearchCard, resolveItemImage, moreActions,
  features = EMPTY_FEATURES, onLockedFeature, viewState, onViewStateChange, gameFilters, filterSummary = null, gameFiltered = false, externalFilterState = {}, onRestoreExternalFilters,
}) {
  const [initial] = useState(() => { const store = createPortfolioStore({ storage: deviceStorage(), scope: preferenceScope }); return { store, result: store.load() }; });
  const [extraStore] = useState(()=>collectionPreferenceStore(deviceStorage(),preferenceScope));
  const [extraPreferences,setExtraPreferences]=useState(()=>extraStore.load());
  const [snapshotNote,setSnapshotNote]=useState('');
  const [exportScope,setExportScope]=useState('portfolio');
  const extraFilters=viewState.extraFilters||EMPTY_FILTERS;
  const activeExtraFilters=Object.entries(EXTRA_FILTER_LABELS).filter(([key])=>extraFilters[key]&&extraFilters[key]!=="all");
  const saveExtraPreferences=next=>{const result=extraStore.save(next);setExtraPreferences(result);};
  const [saved, setSaved] = useState(initial.result);
  const [activeId, setActiveId] = useState(initial.result.state.selectedPortfolioId || "main");
  const { section: requestedSection, period, hidden, display, sort } = viewState;
  const [modal, setModal] = useState("");
  const [draft, setDraft] = useState({ id: "", name: "", keys: [] });
  const [message, setMessage] = useState("");
  const [formError, setFormError] = useState("");
  const [membershipQuery, setMembershipQuery] = useState("");
  const purpose = viewState.purpose || "all";
  const historyRef = useRef(null);
  const openerRef = useRef(null);
  const contentRef = useRef(null);
  const searchRef = useRef(null);
  const exportingRef = useRef(false);
  const [exporting, setExporting] = useState(false);
  const historyAllowed = features.history === true && features.value === true;
  const section = requestedSection === "performance" && historyAllowed ? "performance" : "overview";
  const updateView = (patch) => onViewStateChange((current) => ({ ...current, ...patch }));
  const state = saved.state;
  const selectedId = activeId === "all" || state.portfolios.some((row) => row.id === activeId) ? activeId : "main";
  const activeName = selectedId === "all" ? "All portfolios" : state.portfolios.find((row) => row.id === selectedId)?.name || "Main";
  // Speed (Nov 29 2026): these walk every record, so they are kept between renders, and lists
  // used only inside a closed sheet are not built at all.
  const portfolioItems = useMemo(() => selectPortfolioItems(items, state, selectedId), [items, state, selectedId]);
  const summary = useMemo(() => summarizePortfolio(portfolioItems), [portfolioItems]);
  const portfolioGroups = useMemo(() => groupCollectionCopies(portfolioItems), [portfolioItems]);
  const hasBrowseFilters = Boolean(query || conditionFilter || gameFiltered || purpose !== "all" || Object.values(extraFilters).some(value=>value&&value!=="all"));
  const shown = useMemo(() => { const included = new Set(portfolioItems); return filterOwnedCollection(visibleItems.filter(item => included.has(item) && (purpose === "all" || inferOwnedItemPurpose(item) === purpose)),extraFilters); }, [portfolioItems, visibleItems, purpose, extraFilters]);
  // Speed (Nov 29 2026): with nothing filtered out, the shown copies are the portfolio's own in the
  // same order, so the groups already made for it are used instead of grouping every copy again.
  const shownGroups = useMemo(() => {
    const same = shown.length === portfolioItems.length && shown.every((item, index) => item === portfolioItems[index]);
    return sortCollectionGroups(same ? portfolioGroups : groupCollectionCopies(shown), sort);
  }, [shown, portfolioItems, portfolioGroups, sort]);
  const shownSummary = useMemo(() => summarizePortfolio(shown), [shown]);
  const membershipItems = modal !== "form" ? EMPTY_LIST : items.filter(item => !membershipQuery.trim() || [title(item), copyRecognition(item, {hidden}).title, copyRecognition(item, {hidden}).detail, item.id].join(" ").toLowerCase().includes(membershipQuery.trim().toLowerCase()));
  const rankedGroups = useMemo(() => portfolioGroups.filter(group => group.valuation.value !== null).sort((left, right) =>
    right.valuation.value - left.valuation.value || title(left.item).localeCompare(title(right.item))).slice(0, 5), [portfolioGroups]);
  const openGroup = (group, opener) => onOpenGroup ? onOpenGroup(group, opener) : onOpenItem?.(group.item);
  const series = portfolioSeries(state.snapshots, { portfolioId: selectedId, period });
  const rows = modal !== "chooser" ? EMPTY_LIST : [{ id: "all", name: "All portfolios", count: groupCollectionCopies(items).length }, ...state.portfolios.map((row) => ({ ...row, count: groupCollectionCopies(selectPortfolioItems(items, state, row.id)).length, canManage: true, canMove: row.id !== "main" }))];
  // #23 (Nov 29 2026): before saving, say which items join, leave, or move here from another
  // portfolio (an item belongs to one portfolio, so a pick can silently take it from another).
  const membershipChanges = modal !== "form" || draft.id === "main" ? null : portfolioMembershipChanges({ items, memberships: state.memberships || {}, portfolios: state.portfolios, portfolioId: draft.id || "new-portfolio", keys: draft.keys, keyFor: getPortfolioItemKey, titleFor: title });
  const membershipSentence = membershipChanges ? describePortfolioChanges(membershipChanges) : "";
  const movedPreview = boundedPreview(membershipChanges?.moved || []);
  const removeScope = modal !== "remove" || !draft.id ? null : { items: items.filter((item) => (state.memberships || {})[getPortfolioItemKey(item)] === draft.id).length, snapshots: (state.snapshots || []).filter((row) => row.portfolioId === draft.id).length };
  const modalNotice = formError || !saved.ok ? <div className="collection-portfolio-notice" role="alert"><p>{formError || saved.error}</p><button type="button" onClick={reloadSettings}>Reload portfolio settings</button></div> : null;

  useEffect(() => {
    const controller = createRestockDetailsHistory({
      target: window, historyKey: "code3CollectionPortfolioDialog",
      resolveReport: (payload) => ["chooser", "form", "remove", "export", "compare"].includes(payload?.type) ? payload : null,
      onOpen: (payload) => setModal(payload.type),
      onClose: () => {
        setModal("");
        window.requestAnimationFrame(() => {
          if (openerRef.current?.isConnected && !document.querySelector('.collection-portfolio-modal [role="dialog"]')) openerRef.current.focus({ preventScroll: true });
        });
      },
    });
    historyRef.current = controller;
    return () => { controller.destroy(); historyRef.current = null; };
  }, []);

  useEffect(() => {
    const refresh = (event) => {
      if (event.key !== initial.store.key) return;
      const result = initial.store.load(); setSaved(result);
      if (result.ok) setActiveId(result.state.selectedPortfolioId);
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [initial.store]);

  function save(change) {
    const result = initial.store.update(change);
    setSaved(result);
    if (!result.ok) { setFormError(result.error); return false; }
    setFormError(""); return true;
  }
  function showDialog(type) {
    if (!modal) openerRef.current = document.activeElement;
    historyRef.current?.open({ type });
  }
  function closeDialog() { historyRef.current?.dismiss(); }
  function choosePortfolio(id) {
    setActiveId(id);
    if (saved.writable) save((next) => { next.selectedPortfolioId = id; });
    closeDialog();
  }
  function openForm(id = "") {
    const existing = state.portfolios.find((row) => row.id === id);
    setDraft({ id, name: existing?.name || "", keys: id ? selectPortfolioItems(items, state, id).map(getPortfolioItemKey).filter(Boolean) : [] });
    setFormError(""); setMembershipQuery(""); showDialog("form");
  }
  function submitPortfolio(event) {
    event.preventDefault();
    const id = draft.id || identity("portfolio");
    const keys = new Set(draft.keys);
    const success = save((next) => {
      const existing = next.portfolios.find((row) => row.id === id);
      if (existing) existing.name = draft.name.trim();
      else next.portfolios.push({ id, name: draft.name.trim(), favorite: false });
      if (id !== "main") for (const item of items) {
        const key = getPortfolioItemKey(item); if (!key) continue;
        if (keys.has(key)) next.memberships[key] = id;
        else if (next.memberships[key] === id) delete next.memberships[key];
      }
      next.selectedPortfolioId = id;
    });
    if (success) { setActiveId(id); setMessage("Portfolio saved. Your item records are unchanged."); closeDialog(); }
  }
  function removePortfolio() {
    if (!draft.id || draft.id === "main") return;
    if (save((next) => {
      next.portfolios = next.portfolios.filter((row) => row.id !== draft.id);
      for (const [key, assigned] of Object.entries(next.memberships)) if (assigned === draft.id) delete next.memberships[key];
      next.snapshots = next.snapshots.filter((row) => row.portfolioId !== draft.id);
      if (next.selectedPortfolioId === draft.id) next.selectedPortfolioId = "main";
    })) { if (selectedId === draft.id) setActiveId("main"); setMessage("Portfolio removed. Items are still in your collection."); closeDialog(); }
  }
  function movePortfolio(id, direction) {
    save((next) => {
      const index = next.portfolios.findIndex((row) => row.id === id);
      const target = index + (direction === "up" ? -1 : 1);
      if (index < 1 || target < 1 || target >= next.portfolios.length) return;
      [next.portfolios[index], next.portfolios[target]] = [next.portfolios[target], next.portfolios[index]];
    });
  }
  function openPerformance() {
    if (!historyAllowed) { onLockedFeature?.(features.value !== true ? "portfolio_value" : "price_history"); return; }
    updateView({ section: "performance" });
  }
  function saveSnapshot() {
    if (!historyAllowed || !summary.isValid || !summary.knownCount || hidden) return;
    const snapshotId=identity("snapshot");
    if (save((next) => { next.snapshots.push({ id: snapshotId, at: new Date().toISOString(), portfolioId: selectedId, total: summary.total, knownCount: summary.knownCount, totalCount: summary.totalCount, quantity: summary.quantity }); })) { if(snapshotNote.trim())saveExtraPreferences({...extraPreferences.state,snapshotNotes:{...extraPreferences.state.snapshotNotes,[snapshotId]:snapshotNote.trim()}});setSnapshotNote('');setMessage("Value snapshot saved on this device."); }
  }
  // F19: export goes through the shared native file/share adapter (browser
  // download or mobile share sheet), reports interruption or failure honestly,
  // and a synchronous guard ignores duplicate taps while one export is running.
  async function exportPortfolio(config) {
    const exportItems = exportScope === "results" ? shown : portfolioItems;
    if (features.export !== true) { onLockedFeature?.("collection_export"); return; }
    if (exportingRef.current) return;
    exportingRef.current = true;
    setExporting(true);
    setMessage(`Preparing export of ${exportItems.length} record${exportItems.length === 1 ? "" : "s"} ${exportScope === "results" ? "from these results" : `in ${activeName}`}…`);
    try {
      const blob = new Blob(["\uFEFF", collectionRowsCsv(collectionExportRows(exportItems,config.fields,{privateDetails:config.privateDetails,hiddenValues:hidden}))], { type: "text/csv;charset=utf-8" });
      const result = await exportFile({ blob, filename: exportScope === "results" ? "code3-tcg-collection-results.csv" : "code3-tcg-portfolio.csv" });
      setMessage(`${exportFileStatus(result)} Selected columns only.`); closeDialog();
    } catch (error) {
      setMessage(exportFileError(error).replace("No saved backup was confirmed; your records are unchanged.", "No file was confirmed; your records are unchanged."));
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  }
  function reloadSettings() {
    const result = initial.store.load(); setSaved(result); setFormError("");
    if (result.ok) setActiveId(result.state.selectedPortfolioId);
  }
  function clearSearch() {
    onQueryChange?.("");
    searchRef.current?.querySelector("input")?.focus();
  }
  function clearBrowseFilters() {
    updateView({purpose:"all",extraFilters:{}});
    onClearFilters?.();
    searchRef.current?.querySelector("input")?.focus();
  }

  // Nov 28 2026 (simpler app): an empty collection shows one welcome card with the two ways to
  // add a first card, not every tool (search, filters, totals, export) with nothing to act on.
  const firstRun = !items.length && !hasBrowseFilters && saved.ok;
  if (firstRun) return <section className="collection-portfolio" aria-label="Collection portfolio">
    <div ref={contentRef}>
      {message ? <p className="collection-portfolio-message" role="status">{message}</p> : null}
      <section className="collection-portfolio-welcome collection-portfolio-empty" aria-labelledby="collection-portfolio-welcome-title">
        <h2 id="collection-portfolio-welcome-title">Start your collection</h2>
        <p>{onScanCard ? "Add your first card. Point your camera at it, or search for it by name." : "Add your first card, sealed product or collectible."}</p>
        <div className="collection-portfolio-welcome__actions">
          {onScanCard ? <PrimaryButton onClick={onScanCard}>Scan a card</PrimaryButton> : null}
          {onSearchCard ? (onScanCard ? <SecondaryButton onClick={onSearchCard}>Search for a card</SecondaryButton> : <PrimaryButton onClick={onSearchCard}>Search for a card</PrimaryButton>) : null}
          {onScanCard || onSearchCard ? <QuietButton onClick={onAddItem}>Type it in instead</QuietButton> : <PrimaryButton onClick={onAddItem}>Add item</PrimaryButton>}
        </div>
      </section>
    </div>
  </section>;

  return <section className="collection-portfolio" data-density={extraPreferences.state.density} aria-label="Collection portfolio">
    {items.length ? <PhoneMotionControl compact /> : null}
    <div ref={contentRef} inert={Boolean(modal)} aria-hidden={modal ? true : undefined}>
      <div className="collection-portfolio-tabs" role="group" aria-label="Portfolio section">
        <button type="button" aria-pressed={section === "overview"} onClick={() => updateView({ section: "overview" })}>Overview</button>
        <button type="button" aria-pressed={section === "performance"} onClick={openPerformance}>Performance</button>
        <span className="collection-portfolio-currency">USD</span>
      </div>
      <header className="collection-portfolio-heading">
        <button type="button" className="collection-portfolio-select" aria-label="Choose portfolio" aria-haspopup="dialog" onClick={() => showDialog("chooser")}><span>Portfolio</span><strong>{activeName}</strong><span className="collection-portfolio-select__chevron" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="m6 9 6 6 6-6" /></svg></span></button>
        <small className="collection-portfolio-device-note">Portfolio organization is saved on this device</small>
        <span className="collection-portfolio-value-caption">Saved collection value</span><div className="collection-portfolio-value"><strong data-testid="portfolio-total" data-state={hidden ? "hidden" : summary.knownCount && summary.isValid ? "valued" : "unvalued"}>{hidden ? <><span aria-hidden="true" className="collection-portfolio-value-mask">•••••</span><span className="collection-portfolio-value-note">Hidden by you</span></> : summary.knownCount && summary.isValid ? money(summary.total) : <><span>Not valued yet</span><span className="collection-portfolio-value-note">Add a market or projected estimate to an item</span></>}</strong><button type="button" className="collection-portfolio-eye" aria-label={hidden ? "Show values" : "Hide values"} aria-pressed={hidden} onClick={() => updateView({ hidden: !hidden })}><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{hidden ? <path d="m3 3 18 18" /> : null}</svg></button></div>
        <p className="collection-portfolio-coverage"><span><strong>{portfolioGroups.length}</strong> product{portfolioGroups.length === 1 ? "" : "s"}</span><span><strong>{summary.quantity ?? "Unknown"}</strong> total quantity</span><span><strong>{summary.totalCount}</strong> purchase record{summary.totalCount === 1 ? "" : "s"}</span></p>
        {series.hasHistory && historyAllowed && !hidden ? <p className="collection-portfolio-change" data-tone={series.change > 0 ? "positive" : series.change < 0 ? "negative" : "neutral"}>{series.change > 0 ? "+" : ""}{money(series.change)}{series.percentChange == null ? "" : ` (${series.percentChange > 0 ? "+" : ""}${series.percentChange.toFixed(1)}%)`} <span>between saved snapshots</span></p> : null}
      </header>
      {!saved.ok ? <div className="collection-portfolio-notice" role="alert"><p>{saved.error}</p><button type="button" onClick={reloadSettings}>Reload portfolio settings</button></div> : null}
      {!extraPreferences.ok&&<p role="alert">{extraPreferences.error}</p>}
      {message ? <p className="collection-portfolio-message" role="status">{message}</p> : null}
      {formError && !modal ? <div className="collection-portfolio-notice" role="alert"><p>{formError}</p><button type="button" onClick={reloadSettings}>Reload portfolio settings</button></div> : null}
      {section === "overview" ? <>
        <section aria-label="Portfolio items" className="collection-portfolio-collection">
          <div className="collection-portfolio-section-heading"><div className="collection-portfolio-section-title"><h2>Your collection</h2><span role="status" aria-live="polite" aria-atomic="true">{hasBrowseFilters ? `${shownGroups.length} of ${portfolioGroups.length} product${portfolioGroups.length === 1 ? "" : "s"} shown` : `${shownGroups.length} product${shownGroups.length === 1 ? "" : "s"} shown`}</span></div><div className="collection-portfolio-display" role="group" aria-label="Collection display">{["grid", "list"].map((mode) => <button key={mode} type="button" aria-pressed={display === mode} onClick={() => updateView({ display: mode })}>{mode === "grid" ? "Grid" : "List"}</button>)}</div></div>
          <div className="collection-portfolio-toolbar">
            <div className="collection-portfolio-controls collection-portfolio-search-row">
              <div ref={searchRef} className="collection-portfolio-search" data-has-query={Boolean(query)}>
                <SearchField label="Search collection" placeholder="Search your collection" value={query} onChange={onQueryChange} enterKeyHint="search" autoComplete="off" />
                {query ? <button type="button" className="collection-portfolio-search-clear" aria-label="Clear collection search" onClick={clearSearch}><span aria-hidden="true">×</span></button> : null}
              </div>
              <FilterButton active={Boolean(conditionFilter)} aria-label={conditionFilter ? `Filters, condition: ${conditionFilter}` : "Filter by condition"} onClick={onOpenFilters}>Condition{conditionFilter ? <span className="collection-portfolio-filter-count" aria-hidden="true">1</span> : null}</FilterButton>
            </div>
            {hasBrowseFilters ? <div className="collection-portfolio-active-filters" aria-label="Applied collection filters">
              <div>{activeExtraFilters.map(([key,label])=><button type="button" key={key} className="collection-portfolio-condition-chip" aria-label={`Clear ${label.toLowerCase()} filter: ${key==="coverage"?COVERAGE_LABELS[extraFilters[key]]||extraFilters[key]:extraFilters[key]}`} onClick={()=>updateView({extraFilters:{...extraFilters,[key]:"all"}})}><span>{label}</span><strong>{key==="coverage"?COVERAGE_LABELS[extraFilters[key]]||extraFilters[key]:extraFilters[key]}</strong><span aria-hidden="true">×</span></button>)}{purpose !== "all" ? <button type="button" className="collection-portfolio-condition-chip" onClick={() => updateView({purpose:"all"})} aria-label="Clear purpose filter">{OWNED_ITEM_PURPOSE_OPTIONS.find(option => option.value === purpose)?.label} ×</button> : null}{conditionFilter ? <button type="button" className="collection-portfolio-condition-chip" aria-label={`Change condition filter: ${conditionFilter}`} onClick={onOpenFilters}><span>Condition</span><strong>{conditionFilter}</strong></button> : query || gameFiltered ? <span>{query ? "Search applied" : "Game filter applied"}</span> : null}</div>
              <button type="button" className="collection-portfolio-clear-filters" onClick={clearBrowseFilters}>Clear all</button>
            </div> : null}
          </div>
          <details className="precise-section collection-browse-options"><summary><span><strong>Filter & sort</strong><small>Game, purpose and saved searches</small></span><span className="precise-section__count">{hasBrowseFilters ? 'Active' : 'All items'}</span></summary><div className="precise-section__body">
            <div className="collection-portfolio-filter-row">{gameFilters}<label className="collection-portfolio-sort">Purpose<select aria-label="Collection purpose" value={purpose} onChange={event => updateView({purpose:event.target.value})}><option value="all">All collection purposes</option>{OWNED_ITEM_PURPOSE_OPTIONS.filter(option => option.value !== "FOR_RESALE").map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><label className="collection-portfolio-sort">Sort<select aria-label="Sort collection" value={sort} onChange={(event) => updateView({ sort: event.target.value })}><option value="name">Name</option><option value="value">Most valuable</option><option value="recent">Recently added</option><option value="quantity">Quantity</option><option value="set">Set</option></select></label></div>
          <CollectionBrowseTools items={portfolioItems} filters={extraFilters} onChange={patch=>updateView({extraFilters:{...extraFilters,...patch}})} preferences={extraPreferences.state} onSavePreferences={saveExtraPreferences} currentSearch={{query:query||'',purpose,sort,extraFilters,...externalFilterState}} onRestoreSearch={filters=>{onQueryChange?.(filters.query||'');updateView({purpose:filters.purpose||'all',sort:filters.sort||'name',extraFilters:filters.extraFilters||{}});onRestoreExternalFilters?.({game:filters.game||'all',condition:filters.condition||''});}} />
          </div></details>
          {filterSummary}
          {hasBrowseFilters ? <p className="collection-portfolio-filtered-total" role="status"><strong>These results</strong> · {shownGroups.length} product{shownGroups.length === 1 ? "" : "s"} · {shownSummary.quantity ?? "Unknown"} total quantity · {hidden ? "Value hidden" : shownSummary.knownCount && shownSummary.isValid ? `${money(shownSummary.total)} saved value${shownSummary.unknownCount ? ` · ${shownSummary.unknownCount} records not valued` : ""}` : "Not valued"}</p> : null}
          {shownGroups.length ? <PortfolioItemGrid groups={shownGroups} resolveItemImage={resolveItemImage} onOpenGroup={openGroup} hidden={hidden} valueForItem={valueForItem} money={money} mode={display} /> : <div className="collection-portfolio-empty"><h3>{hasBrowseFilters && portfolioGroups.length ? "No matching items" : "This portfolio is ready for your items"}</h3><p>{hasBrowseFilters && portfolioGroups.length ? `${portfolioGroups.length} product${portfolioGroups.length === 1 ? " is" : "s are"} saved in ${activeName}. Try another search or clear the filters to see them.` : items.length ? (selectedId !== "main" && selectedId !== "all" ? `Pick saved items to add to ${activeName}. They stay in your collection; this only groups them.` : "Choose another portfolio or organize existing items into this one.") : "Add a card, sealed product, or collectible to get started. Existing records keep their purpose."}</p>{hasBrowseFilters && portfolioGroups.length ? <button type="button" onClick={clearBrowseFilters}>Clear search &amp; filters</button> : items.length && selectedId !== "main" && selectedId !== "all" ? <button type="button" data-add-to-portfolio={selectedId} onClick={() => openForm(selectedId)}>Add items to {activeName}</button> : <button type="button" onClick={items.length ? () => showDialog("chooser") : onAddItem}>{items.length ? "Choose portfolio" : "Add item"}</button>}</div>}
        </section>
      </> : <section className="collection-portfolio-performance"><h2>Understanding your performance</h2><p>Saved snapshots show your collection's recorded value over time. Additions, removals, portfolio organization and estimate changes can all move the total.</p><p>{summary.marketKnownCount} product{summary.marketKnownCount === 1 ? " has" : "s have"} a saved market estimate; {summary.projectedKnownCount} use a projected estimate. Purchase costs are not substituted for missing prices.</p><p>Snapshots and portfolio organization are saved on this device. Original items keep their existing saving and sync behavior.</p></section>}
      {!hidden&&<div className="collection-currency-totals" aria-label="Saved subtotals by currency">{collectionCurrencyTotals(hasBrowseFilters?shown:portfolioItems).map(row=><span key={row.currency}><strong>{new Intl.NumberFormat("en-US",{style:"currency",currency:row.currency}).format(row.total)}</strong> {row.currency} · {row.records} valued records</span>)}</div>}
      <details className="collection-portfolio-estimate-note"><summary>About these saved estimates</summary><p className="collection-portfolio-privacy">{summary.knownCount} of {summary.totalCount} purchase records have a saved value. Wants budgets and items for sale are not included. {summary.valuationLabel}. {summary.unknownCount ? `${summary.unknownCount} without usable values are excluded from the total.` : "Values are estimates, not sale proceeds."}{summary.unconvertedCount ? ` ${summary.unconvertedCount} saved in ${summary.unconvertedCurrencies.join(", ")} ${summary.unconvertedCount === 1 ? "is" : "are"} kept as saved and not converted into the USD total.` : ""}</p></details>
      <details className="collection-portfolio-tools"><summary>Organize & export</summary><div className="collection-portfolio-actions"><button type="button" onClick={() => showDialog("chooser")}>Organize portfolios</button><button type="button" aria-describedby="portfolio-export-disclosure" aria-busy={exporting} disabled={exporting} onClick={() => {if(features.export!==true){onLockedFeature?.("collection_export");return;}setExportScope("portfolio");showDialog("export");}}>{exporting ? "Exporting…" : "Export whole portfolio"}</button><button type="button" disabled={exporting || !shown.length} onClick={() => {if(features.export!==true){onLockedFeature?.("collection_export");return;}setExportScope("results");showDialog("export");}}>Export these results ({shown.length} record{shown.length === 1 ? "" : "s"})</button><button type="button" disabled={shown.length<2} onClick={()=>showDialog("compare")}>Compare purchases</button>{moreActions}</div>
      <p id="portfolio-export-disclosure">Review the selected records and CSV columns before downloading. Private costs and notes require an explicit choice; hidden monetary values remain excluded.</p></details>
      {historyAllowed && section === "performance" ? <section className="collection-portfolio-history" aria-label="Portfolio value history">
        <PortfolioValueChart points={series.points.map(point=>({...point,note:extraPreferences.state.snapshotNotes[point.id]||""}))} hidden={hidden} money={money} periodLabel={PERIODS.find(([key]) => key === period)?.[1]} />
        <div className="collection-portfolio-periods" role="group" aria-label="Value history period">{PERIODS.map(([key, label]) => <button type="button" key={key} aria-pressed={period === key} onClick={() => updateView({ period: key })}>{label}</button>)}</div>
        {!hidden ? <p className="collection-portfolio-privacy">{series.coverageLabel}</p> : null}
        <div className="collection-portfolio-snapshot"><label className="collection-snapshot-note">Snapshot note (optional)<input maxLength={240} value={snapshotNote} onChange={event=>setSnapshotNote(event.target.value)} placeholder="e.g. Added two cards" /></label><button type="button" disabled={!saved.writable || !summary.isValid || !summary.knownCount || hidden} onClick={saveSnapshot}>Save value snapshot</button><small>Records the current estimate on this device. No past values are invented.</small></div>
      </section> : null}
      {section === "overview" && rankedGroups.length ? <details className="collection-portfolio-highlights"><summary>Most valuable items</summary><PortfolioMostValuable groups={rankedGroups} resolveItemImage={resolveItemImage} onOpenGroup={openGroup} hidden={hidden} valueForItem={valueForItem} money={money} /></details> : section === "performance" ? <PortfolioMostValuable groups={rankedGroups} resolveItemImage={resolveItemImage} onOpenGroup={openGroup} hidden={hidden} valueForItem={valueForItem} money={money} /> : null}
    </div>
    <div className="collection-portfolio-modal">
<CollectionExportReview open={modal==="export"} onClose={closeDialog} items={exportScope==="results"?shown:portfolioItems} scopeLabel={exportScope==="results"?"Current filtered results":activeName} hidden={hidden} onExport={exportPortfolio} busy={exporting}/><CollectionCopyCompare open={modal==="compare"} onClose={closeDialog} items={shown} hidden={hidden}/>
      <PortfolioChooser open={modal === "chooser"} onClose={closeDialog} notice={modalNotice} portfolios={rows} activeId={selectedId} onSelect={choosePortfolio} onCreate={() => openForm()} onManage={openForm} onToggleFavorite={(id) => save((next) => { const row = next.portfolios.find((entry) => entry.id === id); if (row) row.favorite = !row.favorite; })} onMove={movePortfolio} />
      <BottomSheet open={modal === "form"} title={draft.id ? "Manage portfolio" : "New portfolio"} onClose={closeDialog}>
        <form className="collection-portfolio-form" onSubmit={submitPortfolio}>
          <label>Portfolio name<input required maxLength={60} value={draft.name} onChange={(event) => setDraft((value) => ({ ...value, name: event.target.value }))} /></label>
          {draft.id === "main" ? <p>Main contains items that have not been assigned to another portfolio. Create or manage another portfolio to move items.</p> : <fieldset aria-label="Portfolio items"><legend>Items in this portfolio</legend><p>Choose existing items to organize here. Their records, purpose and costs stay unchanged.</p><SearchField label="Find records for this portfolio" placeholder="Search item, purchase date or storage" value={membershipQuery} onChange={setMembershipQuery} /><p role="status">{membershipItems.length} of {items.length} records · {draft.keys.length} selected</p>{membershipItems.map((item, index) => { const key = getPortfolioItemKey(item); return <label key={key || `unsaved-${index}`} className="collection-portfolio-checkbox"><input type="checkbox" disabled={!key} checked={Boolean(key && draft.keys.includes(key))} onChange={(event) => { const checked = event.target.checked; setDraft((value) => ({ ...value, keys: checked ? [...value.keys, key] : value.keys.filter((entry) => entry !== key) })); }} /><span><strong>{title(item)}</strong><small>{copyRecognition(item,{hidden}).title}</small><small>{copyRecognition(item,{hidden}).detail} · Qty {item.quantity ?? 1}</small>{!key ? " — save this item before grouping" : ""}</span></label>; })}{!items.length ? <p>Add an item to your collection first, or save an empty portfolio.</p> : null}</fieldset>}
          {membershipSentence ? <div className="collection-portfolio-change-preview" role="status"><p>{membershipSentence}</p>{movedPreview.total ? <ul aria-label="Items moving from another portfolio">{movedPreview.shown.map((row) => <li key={row.id}>{changeLine(row)}</li>)}{movedPreview.more ? <li>and {movedPreview.more} more</li> : null}</ul> : null}</div> : null}
          {modalNotice}
          <div className="collection-portfolio-form-actions"><button type="submit" disabled={!saved.writable}>Save portfolio</button><button type="button" onClick={() => showDialog("chooser")}>Back to portfolios</button></div>
          {draft.id && draft.id !== "main" ? <QuietButton className="ops-button--danger" onClick={() => showDialog("remove")}>Remove portfolio</QuietButton> : null}
          <small>Portfolio organization is saved on this device.</small>
        </form>
      </BottomSheet>
      <BottomSheet open={modal === "remove"} title="Remove portfolio?" onClose={closeDialog}><div className="collection-portfolio-form"><p>Remove {draft.name} and its saved value snapshots from this device? Its items stay in your collection and return to Main. Original item records are not deleted.</p>{removeScope ? <p className="collection-portfolio-change-preview">{removeScope.items} item{removeScope.items === 1 ? "" : "s"} will return to Main; you can add them to another portfolio later. {removeScope.snapshots ? `${removeScope.snapshots} saved value snapshot${removeScope.snapshots === 1 ? "" : "s"} will be deleted and cannot be brought back.` : "There are no saved value snapshots to lose."}</p> : null}{modalNotice}<div className="collection-portfolio-form-actions"><button type="button" onClick={() => showDialog("form")}>Keep portfolio</button><QuietButton className="ops-button--danger" disabled={!saved.writable} onClick={removePortfolio}>Remove portfolio</QuietButton></div></div></BottomSheet>
    </div>
  </section>;
}
