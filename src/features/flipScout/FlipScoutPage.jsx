import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import DealsScreen from "./screens/DealsScreen.jsx";
// Find opens on Restocks, so it comes with the page instead of after it (Dec 13 2026).
import RestocksScreen from "./screens/RestocksScreen.jsx";
import { allocateLotCost } from "./inventory.js";
import { findDealForProviderListing, mergeProviderListings, providerListingToDeal } from "./ebayDiscovery.js";
import { downloadTextFile } from "./csv.js";
import { createEmptyFlipScoutState } from "./constants.js";
import { createFlipScoutRepository } from "./storageRepository.js";
import { sanitizeEbaySnapshot } from "./ebayClient.js";
import { LoadingState, PageHeader } from "../../components/operations/OperationsUI.jsx";
import { resolveExperiencePresentation } from "../../utils/experiencePresentation.js";
import "./flipScout.css";

const DashboardScreen = lazy(() => import("./screens/DashboardScreen.jsx"));
const AppraiserScreen = lazy(() => import("./screens/AppraiserScreen.jsx"));
const BuyOfferScreen = lazy(() => import("./screens/BuyOfferScreen.jsx"));
const AuctionsScreen = lazy(() => import("./screens/AuctionsScreen.jsx"));
const SearchRulesScreen = lazy(() => import("./screens/SearchRulesScreen.jsx"));
const RecordsScreen = lazy(() => import("./screens/RecordsScreen.jsx"));
const SourcesDataScreen = lazy(() => import("./screens/SourcesDataScreen.jsx"));
const EbayDiscoveryScreen = lazy(() => import("./screens/EbayDiscoveryScreen.jsx"));

const PRIMARY_NAV_ITEMS = [
  ["restocks", "Restocks"],
  ["deals", "Deals"],
  ["auctions", "Auctions"],
];
const SCREEN_TITLES = {
  dashboard: "Overview",
  deals: "Deals",
  restocks: "Restocks",
  ebay: "eBay Search",
  rules: "Saved Searches",
  appraise: "Deal Analysis",
  "buy-offer": "Buy Offer",
  auctions: "Auctions",
  records: "Business Records",
  sources: "Sources",
};
const VALID_SCREENS = new Set(Object.keys(SCREEN_TITLES));
const INTELLIGENCE_ANALYSIS_RECORD_TYPE = "CODE3_INTELLIGENCE_ANALYSIS";
const DESTINATION_KEY = "private-business-hub.flip-scout.destination";
const EMPTY_FEATURE_CONTROLS = Object.freeze({});

function readInitialDestination(fallback = {}) {
  if (typeof window === "undefined") return { screen: VALID_SCREENS.has(fallback.screen) ? fallback.screen : "deals", subview: fallback.subview || "" };
  let stored = null;
  try {
    stored = JSON.parse(window.sessionStorage?.getItem(DESTINATION_KEY) || "null");
    window.sessionStorage?.removeItem(DESTINATION_KEY);
  } catch {
    stored = null;
  }
  const segments = window.location.pathname.split("/").filter(Boolean);
  const routeView = segments[0] === "find" ? {
    "deal-feed": "deals", deals: "deals", ebay: "ebay", "ebay-search": "ebay",
    "saved-searches": "rules", rules: "rules", "deal-analysis": "appraise", analyze: "appraise",
    "buy-offer": "buy-offer",
    auctions: "auctions", restocks: "restocks", sources: "sources", integrations: "sources", records: "records",
  }[segments[1]] : "";
  const queryView = new URLSearchParams(window.location.search).get("view") || "";
  const screen = stored?.screen || routeView || queryView || fallback.screen || "deals";
  return { screen: VALID_SCREENS.has(screen) ? screen : "deals", subview: stored?.subview || fallback.subview || "" };
}

function createActivity(title, detail) {
  return { id: `activity-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, title, detail, createdAt: new Date().toISOString() };
}

export default function FlipScoutPage({ onOpenRestocks, onReportRestock, initialScreen = "deals", initialSubview = "", onViewChange, featureControls = EMPTY_FEATURE_CONTROLS, experiencePresentation, restockMap = null }) {
  const presentation = experiencePresentation || resolveExperiencePresentation();
  const showOperationalTools = presentation.showBusinessTools || presentation.showAdminTools;
  const [repository] = useState(() => createFlipScoutRepository());
  const moreMenuRef = useRef(null);
  const [state, setState] = useState(() => repository.load());
  const [initialDestination] = useState(() => readInitialDestination({ screen: initialScreen, subview: initialSubview }));
  const [activeScreen, setActiveScreen] = useState(initialDestination.screen);
  const [subview, setSubview] = useState(initialDestination.subview);
  const [appraisalSeed, setAppraisalSeed] = useState(null);
  const [storageMessage, setStorageMessage] = useState(repository.getLastError());
  useEffect(() => {
    let disposed = false;
    let running = false;
    const reconcile = async () => {
      if (running || document.visibilityState === "hidden") return;
      // Devices with no eBay evidence need no network request.
      const snapshot = repository.load();
      if (!/"(?:providerId|marketplace|externalProvider)"\s*:\s*"ebay"|"sourceId"\s*:\s*"ebay:/i.test(JSON.stringify(snapshot))) return;
      running = true;
      try {
        const result = await repository.reconcileEbayPrivacy(sanitizeEbaySnapshot);
        if (!disposed && result.changed) { setState(result.state); setStorageMessage(""); }
      } catch (error) {
        if (!disposed) setStorageMessage(error?.message || "Reconnect to finish eBay privacy cleanup.");
      } finally { running = false; }
    };
    void reconcile();
    const timer = window.setInterval(reconcile, 60_000);
    window.addEventListener("focus", reconcile);
    window.addEventListener("online", reconcile);
    return () => { disposed = true; window.clearInterval(timer); window.removeEventListener("focus", reconcile); window.removeEventListener("online", reconcile); };
  }, [repository]);
  const activeTitle = useMemo(() => activeScreen === "records" && !showOperationalTools ? "Saved records" : SCREEN_TITLES[activeScreen] || "Find", [activeScreen, showOperationalTools]);
  // Deals and Auctions are resale tools (owner, Nov 17: "They don't make sense").
  // Collectors only see them once they have saved a listing or auction, or are on one of those screens.
  const resaleTools = presentation.isSeller || presentation.isStore || showOperationalTools || state.deals.length > 0 || state.auctions.length > 0 || !["restocks"].includes(activeScreen);
  const visiblePrimaryNavItems = PRIMARY_NAV_ITEMS.filter(([key]) => key !== "restocks" || featureControls.restocks !== false).filter(([key]) => key !== "auctions" || featureControls.auctions !== false).filter(([key]) => resaleTools || !["deals", "auctions"].includes(key));
  const intelligenceAnalyses = useMemo(() => (state.appraisals || [])
    .filter((record) => record.recordType === INTELLIGENCE_ANALYSIS_RECORD_TYPE)
    .sort((left, right) => String(right.analyzedAt || "").localeCompare(String(left.analyzedAt || ""))), [state.appraisals]);

  useEffect(() => {
    const handleNavigation = (event) => {
      const screen = event.detail?.screen;
      if (!VALID_SCREENS.has(screen)) return;
      if (moreMenuRef.current) moreMenuRef.current.open = false;
      setActiveScreen(screen);
      setSubview(event.detail?.subview || "");
    };
    window.addEventListener("private-business-hub:flip-scout-navigate", handleNavigation);
    return () => window.removeEventListener("private-business-hub:flip-scout-navigate", handleNavigation);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      const destination = readInitialDestination({ screen: "deals" });
      if (moreMenuRef.current) moreMenuRef.current.open = false;
      setActiveScreen(destination.screen);
      setSubview(destination.subview);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const applySave = useCallback((nextState, error = "") => {
    setState(nextState);
    setStorageMessage(error);
  }, []);

  const saveRecord = useCallback(async (collection, record, activity) => {
    try {
      const result = await repository.runLocked(() => {
        return repository.upsert(collection, record, {
          activityRecord: activity?.title ? createActivity(activity.title, activity.detail || "Sourcing record changed.") : null,
        });
      });
      applySave(result.state, result.error);
      return result.error ? null : result.record;
    } catch (error) {
      applySave(repository.load(), error?.message || "The record could not be saved safely.");
      return null;
    }
  }, [applySave, repository]);

  const deleteRecord = useCallback(async (collection, id, label = "this record") => {
    if (!window.confirm(`Delete ${label}? This removes it from the private sourcing workspace on this device.`)) return false;
    try {
      const result = await repository.runLocked(() => {
        return repository.remove(collection, id, {
          activityRecord: createActivity("Record deleted", `${label} removed from ${collection}.`),
        });
      });
      applySave(result.state, result.error);
      return !result.error;
    } catch (error) {
      applySave(repository.load(), error?.message || "The record could not be deleted safely.");
      return false;
    }
  }, [applySave, repository]);

  const analysisStored = useCallback(() => {
    applySave(repository.load(), repository.getLastError());
  }, [applySave, repository]);

  const navigate = useCallback((screen, nextSubview = "") => {
    if (moreMenuRef.current) moreMenuRef.current.open = false;
    setActiveScreen(screen);
    setSubview(nextSubview || "");
    onViewChange?.(screen, nextSubview || "");
    window.scrollTo?.({ top: 0, behavior: "auto" });
  }, [onViewChange]);

  const analyzeDeal = useCallback((seed) => {
    setAppraisalSeed(seed);
    navigate("appraise");
  }, [navigate]);

  const allocateLot = useCallback(async (lotId, method) => {
    const lot = state.lots.find((row) => row.id === lotId);
    if (!lot) return;
    const lotItems = state.inventory.filter((item) => item.lotId === lotId);
    const allocated = allocateLotCost({ totalCost: lot.totalLotCost, items: lotItems, method });
    const allocatedById = new Map(allocated.map((item) => [item.id, item]));
    const result = await repository.runLocked(() => {
      const current = repository.load();
      return repository.save({
        ...current,
        inventory: current.inventory.map((item) => allocatedById.get(item.id) || item),
        activity: [createActivity("Lot cost allocated", `${lot.title} used ${method.replace(/_/g, " ")} allocation.`), ...current.activity].slice(0, 150),
      });
    });
    applySave(result.state, result.error);
  }, [applySave, repository, state]);

  const mergeDiscoveries = useCallback(async (listings, checkedAt) => {
    const result = await repository.runLocked(() => {
      const current = repository.load();
      const merge = mergeProviderListings(current.providerListings, listings, checkedAt);
      return { merge, write: repository.save({
        ...current,
        providerListings: merge.listings,
        activity: [createActivity("eBay search checked", `${merge.added} new · ${merge.updated} updated · ${merge.expired} expired.`), ...current.activity].slice(0, 150),
      }) };
    });
    applySave(result.write.state, result.write.error);
    return result.merge;
  }, [applySave, repository]);

  const importDiscovery = useCallback(async (listing) => {
    const outcome = await repository.runLocked(() => {
      const current = repository.load();
      const existingDeal = findDealForProviderListing(current.deals, listing);
      const deal = providerListingToDeal(listing, existingDeal);
      const dealResult = repository.upsert("deals", deal);
      if (dealResult.error) return { existingDeal, result: dealResult };
      const reviewedListings = dealResult.state.providerListings.map((record) => record.id === listing.id
        ? { ...record, reviewStatus: "Imported", importedDealId: dealResult.record.id, reviewedAt: new Date().toISOString() }
        : record);
      return { existingDeal, result: repository.save({
        ...dealResult.state,
        providerListings: reviewedListings,
        activity: [createActivity(existingDeal ? "eBay deal refreshed" : "eBay deal imported", listing.title), ...dealResult.state.activity].slice(0, 150),
      }), record: dealResult.record };
    });
    const result = outcome.result;
    applySave(result.state, result.error);
    return { record: outcome.record, updated: Boolean(outcome.existingDeal), error: result.error };
  }, [applySave, repository]);

  const exportJson = useCallback(() => downloadTextFile("private-business-hub-sourcing-backup.json", repository.exportJson(), "application/json;charset=utf-8"), [repository]);
  const importJson = useCallback(async (raw) => {
    const result = await repository.runLocked(() => repository.importJson(raw));
    applySave(result.state, result.error);
    return result;
  }, [applySave, repository]);
  const reset = useCallback(async () => {
    const result = await repository.runLocked(() => repository.replace(createEmptyFlipScoutState()));
    applySave(result.state, result.error);
    return result;
  }, [applySave, repository]);

  // A tab bar whose only tab is the screen already open (a collector on Restocks) does nothing;
  // phones drop it so the map starts higher (flipScout.css, Nov 27 2026).
  const singleTabNavigation = !resaleTools && visiblePrimaryNavItems.length === 1 && visiblePrimaryNavItems[0][0] === activeScreen;
  const findNavigation = <div className={singleTabNavigation ? "flip-find-navigation flip-find-navigation--single" : "flip-find-navigation"}>
    <nav className="flip-main-nav ops-find-nav" aria-label="Find navigation" style={{ "--flip-primary-count": visiblePrimaryNavItems.length }}>{visiblePrimaryNavItems.map(([key, label]) => <button type="button" key={key} className={activeScreen === key ? "active" : ""} aria-current={activeScreen === key ? "page" : undefined} onClick={() => navigate(key)}><span>{label}</span></button>)}</nav>
    {resaleTools ? <details ref={moreMenuRef} className="flip-more-menu">
      <summary>More</summary>
      <div>
        <button type="button" onClick={() => navigate("rules")}>Saved searches</button>
        <button type="button" onClick={() => navigate("appraise")}>Deal Analysis</button>
        <button type="button" onClick={() => navigate("buy-offer")}>Buy Offer</button>
        {featureControls.ebaySearch !== false ? <button type="button" onClick={() => navigate("ebay")}>eBay Search</button> : null}
        {showOperationalTools && featureControls.ebaySearch !== false ? <button type="button" onClick={() => navigate("ebay")}>Import Review</button> : null}
        {showOperationalTools ? <button type="button" onClick={() => navigate("sources")}>Sources</button> : null}
        {showOperationalTools ? <button type="button" onClick={() => navigate("rules")}>Search Rule Editor</button> : null}
      </div>
    </details> : null}
  </div>;

  return (
    <div className={activeScreen === "restocks" ? "flip-scout-page flip-scout-page--restocks" : "flip-scout-page"}>
      {/* Nov 28 2026 (simpler app): Restocks opens on its own heading and the map; the Find
          page title, label and sentence above it said the same thing three more times. */}
      {activeScreen === "restocks" ? <h1 className="sr-only">Find</h1> : <PageHeader
        eyebrow={showOperationalTools ? "Sourcing" : "Restocks & finds"}
        title="Find"
        description="Check community restocks, compare prices, and save your next find."
      />}
      {activeScreen !== "deals" && PRIMARY_NAV_ITEMS.some(([key]) => key === activeScreen) ? findNavigation : null}
      {!PRIMARY_NAV_ITEMS.some(([key]) => key === activeScreen) ? <div className="flip-context-bar"><button type="button" onClick={() => navigate("deals")}>Back to Deals</button><strong>{activeTitle}</strong></div> : null}
      {storageMessage ? <div className="flip-storage-warning" role="alert"><strong>Local save warning</strong><span>{storageMessage}</span></div> : null}
      <main className="flip-scout-main" aria-label={activeTitle} tabIndex={-1}>
        <Suspense fallback={<LoadingState title={`Loading ${activeTitle}`} description="Preparing this workspace." />}>
        {activeScreen === "dashboard" ? <DashboardScreen state={state} onNavigate={navigate} /> : null}
        {activeScreen === "deals" ? <DealsScreen deals={state.deals} initialMode={subview} navigation={findNavigation} experiencePresentation={presentation} onSave={saveRecord} onDelete={deleteRecord} onAnalyze={analyzeDeal} /> : null}
        {activeScreen === "restocks" ? <RestocksScreen onOpenRestocks={onOpenRestocks} onReportRestock={onReportRestock} restockMap={restockMap} /> : null}
        {activeScreen === "appraise" ? <AppraiserScreen seed={appraisalSeed} onSave={saveRecord} repository={repository} analysisRecords={intelligenceAnalyses} onAnalysisStored={analysisStored} /> : null}
        {activeScreen === "buy-offer" ? <BuyOfferScreen /> : null}
        {activeScreen === "auctions" ? <AuctionsScreen auctions={state.auctions} initialMode={subview} onSave={saveRecord} onDelete={deleteRecord} /> : null}
        {activeScreen === "rules" ? <SearchRulesScreen rules={state.searchRules} onSave={saveRecord} onDelete={deleteRecord} onOpenEbay={(ruleId) => navigate("ebay", ruleId)} /> : null}
        {activeScreen === "ebay" ? <EbayDiscoveryScreen state={state} initialRuleId={subview} onMerge={mergeDiscoveries} onImport={importDiscovery} onUpdate={saveRecord} onNavigate={navigate} /> : null}
        {activeScreen === "records" ? <RecordsScreen state={state} initialSubview={subview} onSave={saveRecord} onDelete={deleteRecord} onAllocateLot={allocateLot} /> : null}
        {activeScreen === "sources" ? <SourcesDataScreen state={state} onExportJson={exportJson} onImportJson={importJson} onReset={reset} /> : null}
        </Suspense>
      </main>
    </div>
  );
}
