import SaleSavedReceipt from '../components/SaleSavedReceipt.jsx';
import { createCollectionLifecycleActions } from '../features/manualLifecycles/collectionActions.js';
import { OWNER_SESSION_STATES } from '../services/ownerSession.js';
import useRecordConfirmation from '../components/useRecordConfirmation.jsx';
import { Suspense, lazy, useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRestockDetailsHistory } from "../utils/restockDetailsHistory.mjs";
import WorkspaceTabs, { WorkspaceTabPanel } from "../components/operations/WorkspaceTabs.jsx";
import { businessRecordMatchesQuery } from "../utils/businessInventorySearch.mjs";
import { presentAmount } from "../utils/recordPresentation.mjs";
import { STORAGE_LOCATION_LIST_ID, canonicalStorageLocation, knownStorageLocations } from "../utils/storageLocations.mjs";
import { availableQuantity, projectedResaleTotal, projectedResaleTotalNote, projectedUnitValue, quantityLabel, remainingStockCost, unitsOnHandTotal } from "../utils/businessInventoryTotals.mjs";
import { inventoryStatusStep, isReturnedToSeller, lotSplitTotalLine, profitCostNotice } from "../utils/sellNotices.mjs";
import { PrivateReceiptLink } from "../components/PrivateReceipt.jsx";
import {
  BottomSheet,
  EmptyState,
  MetricCard,
  PageHeader,
  PrimaryButton,
  QuietButton,
  RecordCard,
  SearchField,
  SecondaryButton,
  SectionHeader,
  StatusBadge,
} from "../components/operations/OperationsUI.jsx";
import {
  DetailList,
  GuidedFormPage,
  RecordDetailPage,
  SelectField,
  TextField,
} from "../components/operations/RecordExperience.jsx";
import {
  OWNED_ITEM_PURPOSE_OPTIONS,
  OWNED_ITEM_PURPOSES,
  changeOwnedItemPurpose,
  inferOwnedItemPurpose,
  normalizeOwnedItem,
} from "../features/ownedItems/ownedItemPurpose.js";
import { calculateSaleResults } from "../features/flipScout/calculations.js";
import { COST_ALLOCATION_METHODS, EXPENSE_CATEGORIES, INVENTORY_STATUSES, PRODUCT_CLASSIFICATIONS, SALE_STATUSES } from "../features/flipScout/constants.js";
import { allocateLotCost, reconcileLotAllocations, soldQuantityForInventory, validateSaleQuantity } from "../features/flipScout/inventory.js";
import { availableInventoryCostMajorUnits, suggestedInventorySaleCogsMajorUnits, suggestedInventorySaleCogsMinorUnits } from "../features/flipScout/exactInventoryCost.js";
import { getSaleReportingProjection } from "../features/flipScout/selectors.js";
import { createFlipScoutRepository } from "../features/flipScout/storageRepository.js";
import BusinessCompliancePage from "../features/businessCompliance/BusinessCompliancePage.jsx";
import { hasAppliedReturns } from "../features/manualLifecycles/returnLedger.js";
import ManualLifecycles, { BoothStatement, InventoryLabelPreview } from "../features/manualLifecycles/ManualLifecycles.jsx";
import { AppNavIcon } from "../components/command-system/AppNavIcon.jsx";
import { resolveExperiencePresentation } from "../utils/experiencePresentation.js";
import { getItemImageUrl } from "../utils/productDisplayUtils.js";
import ItemPhoto from "../components/ItemPhoto.jsx";
import CollectionPortfolio from "../components/CollectionPortfolio.jsx";
import CollectionProductDetail from "../components/CollectionProductDetail.jsx";
import GradingFields from '../components/GradingFields.jsx';
import GradedCopyEditor from '../components/GradedCopyEditor.jsx';
import { gradedCopySeed, gradingDetails, gradingFieldPatch, isGradedCopy, applyGradedCopyEdit, gradedCertificateError } from '../utils/gradedCopies.mjs';
import { copyPatchGrading, copyPatchTouchesGrading } from "../utils/copyQuickEdit.mjs";
import { cardScanPrinting } from "../utils/cardScanDetails.mjs";
import { groupCollectionCopies } from "../utils/collectionCopyGroups.mjs";
import { getPortfolioItemKey } from "../utils/collectionPortfolio.mjs";
import CollectionSets from "../components/CollectionSets.jsx";
import CollectionGameFilter from "../components/CollectionGameFilter.jsx";
import { COLLECTIBLE_GAMES, assignCollectibleGame, getRecordGame, getRecordGameLabel, matchesRecordGame } from "../utils/collectibleGames.mjs";
import { POKEMON_SETS } from "../data/pokemonSetCatalog.js";
import { buildCollectionSetRows } from "../utils/collectionSets.mjs";
import { createSetCatalogItemSeed, setCatalogKey, setCatalogKind } from "../utils/setCatalog.mjs";
import { createGameSetCatalogLoader, gameSetsAsKnownSets, gamesWithSets, readGameSets } from "../services/gameCatalog.mjs";
import { loadSetCatalog } from "../services/setCatalogLoader.mjs";
import { cardVersionOf } from "../utils/cardVersions.mjs";
import { createCollectionSetsNavigation } from "../utils/collectionSetsNavigation.mjs";
import { recordNotePresentation } from "../utils/recordNotes.mjs";
import { buildCatalogMatchDraft, catalogMatchIdentityPatch } from "../utils/collectionBrowse.mjs";
import { applyReviewedCatalogMatch } from "../utils/catalogMatchSave.mjs";
import { reviewedStorageState } from "../utils/inventoryStorageReview.mjs";
import { lotAllocationPreview, previewLines } from "../utils/bulkChangePreview.mjs";
import SaleFormFields from "../components/SaleFormFields.jsx";
import InventoryBrowser from "../components/InventoryBrowser.jsx";
import SaleCostReview from "../components/SaleCostReview.jsx";
import MonthlyProfit from "../components/MonthlyProfit.jsx";
import SellItemEditor from "../components/SellItemEditor.jsx";
import { filterSalesHistory, saleInventoryChoices } from "../utils/inventoryBrowse.mjs";
import { saleWithCost, salesToReviewCost } from "../utils/saleCostReview.mjs";
import { localDay, profitByMonth, saleForDisplay, saleItemName } from "../utils/salesHistory.mjs";
import "./everyday-workspaces.css";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const EMPTY_FEATURE_CONTROLS = Object.freeze({});
const EMPTY_CATALOG = Object.freeze([]);
const POKEMON_COLLECTION_SETS = POKEMON_SETS.map((set) => ({ ...set, tcgGame: "pokemon" }));
const TODAY = () => localDay();

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

// F18: booleans, blank strings and negative amounts are shown as unknown
// instead of being coerced into $1.00, $0.00 or a negative price. A saved
// numeric zero still shows as $0.00. Records themselves are never changed.
function money(value, empty = "Not recorded") {
  const amount = presentAmount(value);
  return amount === null ? empty : currency.format(amount);
}

const VALUE_HIDDEN = "Value hidden";

function roi(value) {
  return value === "" || value == null || !Number.isFinite(Number(value)) ? "Not recorded" : percent.format(Number(value));
}

function recordTitle(record = {}) {
  return record.title || record.name || record.cardName || record.productName || record.description || record.purpose || "Untitled record";
}

function recordImage(record = {}) {
  return getItemImageUrl(record);
}

function acquisitionCost(record = {}, sales = []) {
  if (record.provenanceManaged === true) return availableInventoryCostMajorUnits(record, sales);
  if (hasAppliedReturns(record.id, sales)) return availableInventoryCostMajorUnits(record, sales);
  // F13: "Available cost" is the cost of the units still in stock, not the
  // full purchase cost after some units have sold. Without sales this is the
  // saved cost unchanged; without a saved cost it stays unknown (null).
  return remainingStockCost(record, soldQuantityForInventory(record.id, sales));
}

// F12: honors quantity aliases and keeps an unknown quantity unknown (null)
// instead of reading it as 0 / sold out.
// #34 (Nov 29 2026): an item sent back to the seller is out of stock, whatever quantity it lists.
const REQUIRED_FIELD_MESSAGE = "Complete the required field before saving.";
const SALE_PRICE_MESSAGE = "Enter what it sold for, or 0 if you gave it away.";
const REQUIRED_FIELD_LABELS = { purchase: "Purchase title", lot: "Lot title", collection: "Item name", inventory: "Item name", sale: "What did you sell?", expense: "Description", mileage: "Purpose" };

function availableInventoryQuantity(record = {}, sales = []) {
  if (isReturnedToSeller(record)) return 0;
  return availableQuantity(record, soldQuantityForInventory(record.id, sales));
}

// #37 (Nov 29 2026): a saved receipt link is opened through the private check, so a removed
// file says so (with Retry) while the expense stays as it is. A written note stays text.
function ExpenseReceipt({ reference }) {
  const value = String(reference || "").trim();
  if (!value) return "Missing";
  if (!/^(?:https?:\/\/|blob:|data:image\/)/i.test(value)) return value;
  return <PrivateReceiptLink href={value}>View receipt</PrivateReceiptLink>;
}

const REVEAL_STEP = 24;

// F11: lists reveal more rows instead of silently stopping at 24.
function RevealMoreList({ records = [], children, label = "records" }) {
  const [limit, setLimit] = useState(REVEAL_STEP);
  const visible = records.slice(0, limit);
  const remaining = records.length - visible.length;
  return <>
    <div className="everyday-record-list">{children(visible)}</div>
    {remaining > 0 ? <div className="everyday-reveal-more"><QuietButton onClick={() => setLimit((current) => current + REVEAL_STEP)}>Show {Math.min(REVEAL_STEP, remaining)} more</QuietButton><small>Showing {visible.length} of {records.length} {label}</small></div> : null}
  </>;
}

function dateLabel(value) {
  if (!value) return "Date not recorded";
  const parsed = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleDateString();
}

function mergeRecords(primary = [], compatibility = []) {
  const result = [];
  const seen = new Set();
  for (const record of [...primary.map((row) => ({ ...row, _recordOrigin: "repository" })), ...compatibility.map((row) => ({ ...row, _recordOrigin: "legacy" }))]) {
    const key = String(record.id || `${recordTitle(record)}-${record.purchaseDate || record.date || ""}`);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(record);
  }
  return result;
}

function activityEntry(title, detail) {
  return { id: `activity-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, title, detail, createdAt: new Date().toISOString() };
}

function useBusinessRepository() {
  const [repository] = useState(() => createFlipScoutRepository());
  const { confirm, confirmation } = useRecordConfirmation();
  const [state, setState] = useState(() => repository.load());
  const [error, setError] = useState(() => repository.getLastError());

  useEffect(() => {
    const refresh = (event) => setState(event.detail?.state || repository.load());
    window.addEventListener("private-business-hub:flip-scout-data", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("private-business-hub:flip-scout-data", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [repository]);

  const saveRecord = useCallback(async (collection, record, message = "Record saved", { catalogMatchBaseline, gradingBaseline, gradingRecords = [] } = {}) => {
    if (record?.provenanceManaged === true) {
      setError("Owner-confirmed acquisition records use their append-only correction workflow.");
      return null;
    }
    try {
      const result = await repository.runLocked(() => {
        const currentState = repository.load();
        const certificateRecords = [...currentState.inventory, ...gradingRecords.filter(item => item._recordOrigin === 'legacy')];
        const toSave = gradingBaseline && collection === "inventory"
          ? applyGradedCopyEdit(currentState.inventory.find(item => item.id === record.id), gradingBaseline, record, certificateRecords)
          : catalogMatchBaseline && collection === "inventory"
          ? applyReviewedCatalogMatch(repository.load().inventory.find(item => item.id === record.id), catalogMatchBaseline, record)
          : record;
        if (collection === 'inventory' && !record.id && isGradedCopy(toSave)) {
          const certificateError = gradedCertificateError(toSave, certificateRecords);
          if (certificateError) throw new Error(certificateError);
        }
        return repository.upsert(collection, toSave, {
          activityRecord: activityEntry(message, recordTitle(toSave)),
        });
      });
      setState(result.state);
      setError(result.error);
      return result.error ? null : result.record;
    } catch (saveError) {
      setState(repository.load());
      setError(saveError?.message || "The record could not be saved safely.");
      if (gradingBaseline || (collection === 'inventory' && !record.id && isGradedCopy(record))) throw saveError;
      return null;
    }
  }, [repository]);

  const removeRecord = useCallback(async (collection, record) => {
    if (record?.provenanceManaged === true) {
      setError("Owner-confirmed acquisition records cannot be deleted from the generic editor.");
      return false;
    }
    if (!await confirm({title: `Delete ${recordTitle(record)}?`, message: "This removes this original record. This cannot be undone.", confirmLabel: "Delete record"})) return false;
    try {
      const result = await repository.runLocked(() => repository.remove(collection, record.id));
      setState(result.state);
      setError(result.error);
      return !result.error;
    } catch (removeError) {
      setState(repository.load());
      setError(removeError?.message || "The record could not be deleted safely.");
      return false;
    }
  }, [repository, confirm]);

  const allocateLot = useCallback(async (lot, method) => {
    const lotItems = state.inventory.filter((item) => item.lotId === lot.id);
    const allocated = allocateLotCost({ totalCost: lot.totalLotCost, items: lotItems, method });
    // #77 (Nov 29 2026): show each item's cost before and after, and how to change it again,
    // before the split is written to every item in the lot.
    const changes = lotAllocationPreview({ items: lotItems, allocated, money: (value) => currency.format(value), titleFor: recordTitle });
    // #35: say that the rounded costs add up to the lot total before anything is written.
    const splitTotal = lotSplitTotalLine(reconcileLotAllocations(lot.totalLotCost, allocated), (value) => currency.format(value));
    if (changes.length) {
      const { lines, more } = previewLines(changes);
      const ok = await confirm({
        title: "Apply this cost split?",
        message: `${changes.length} item${changes.length === 1 ? "" : "s"} in ${recordTitle(lot)} will get a new cost (${String(method || "manual").replaceAll("_", " ")}).${splitTotal ? ` ${splitTotal}` : ""}`,
        details: lines,
        more,
        recovery: "To change it later, apply a different method or edit an item's cost. Sales already recorded keep the cost they were saved with.",
        tone: "primary",
        confirmLabel: `Apply to ${changes.length} item${changes.length === 1 ? "" : "s"}`,
      });
      if (!ok) return;
    }
    const byId = new Map(allocated.map((item) => [item.id, item]));
    const result = await repository.runLocked(() => {
      const current = repository.load();
      return repository.save({ ...current, lots: current.lots.map((row) => row.id === lot.id ? { ...row, allocationMethod: method, updatedAt: new Date().toISOString() } : row), inventory: current.inventory.map((item) => byId.get(item.id) || item), activity: [activityEntry("Lot cost allocated", `${recordTitle(lot)} · ${method.replaceAll("_", " ")}`), ...current.activity].slice(0, 150) });
    });
    setState(result.state);
    setError(result.error);
  }, [repository, state, confirm]);

  const saveStorage = useCallback(async (changes) => {
    const result = await repository.runLocked(() => repository.save(reviewedStorageState(repository.load(), changes)));
    setState(result.state); setError(result.error);
    if (result.error) throw new Error(result.error);
    return changes.map(change => `repository:${change.id}`);
  }, [repository]);
  return { state, error, saveRecord, removeRecord, allocateLot, saveStorage, confirmation, repository };
}

function usePreservedDraft(key, initialValue) {
  const storageKey = `private-business-hub.form-draft.${key}`;
  const [value, setValue] = useState(() => {
    try { return { ...initialValue, ...JSON.parse(sessionStorage.getItem(storageKey) || "null") }; } catch { return initialValue; }
  });
  // #73 (Nov 29 2026): say when a form opens with a draft kept from earlier in this tab, and let it be
  // discarded. Drafts are already kept per account (switchSessionDraftOwner); the stored bytes are unchanged.
  const [restored, setRestored] = useState(() => {
    try { const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null"); return Boolean(saved && typeof saved === "object") && JSON.stringify({ ...initialValue, ...saved }) !== JSON.stringify(initialValue); } catch { return false; }
  });
  const [persistence, setPersistence] = useState({ value: null, status: "saving" });
  useEffect(() => {
    let canceled = false; let status = "saved";
    try { sessionStorage.setItem(storageKey, JSON.stringify(value)); } catch { status = "failed"; }
    queueMicrotask(() => { if (!canceled) setPersistence({ value, status }); });
    return () => { canceled = true; };
  }, [storageKey, value]);
  const clear = () => {
    try { sessionStorage.removeItem(storageKey); } catch { /* Ignore unavailable session storage. */ }
  };
  const restart = (next) => { clear(); setValue(next); setRestored(false); };
  const discard = () => restart(initialValue);
  return [value, setValue, clear, persistence.value === value ? persistence.status : "saving", restored, discard, restart];
}

function WorkspaceMoreMenu({ label = "More", items, active, onChange }) {
  const menu = useRef(null);
  function closeMenu(restoreFocus = false) {
    if (!menu.current) return;
    menu.current.open = false;
    if (restoreFocus) menu.current.querySelector("summary")?.focus();
  }
  return <details ref={menu} className="everyday-more-menu"
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) closeMenu(); }}
    onKeyDown={(event) => {
      if (event.key !== "Escape" || !menu.current?.open) return;
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    }}>
    <summary>{label}</summary>
    <div>{items.map((item) => <button key={item.key} type="button" aria-current={active === item.key ? "page" : undefined} onClick={() => { closeMenu(true); onChange(item.key); }}>{item.label}</button>)}</div>
  </details>;
}

function MetricRow({ items }) {
  return <div className="everyday-metrics">{items.slice(0, 4).map((item) => <MetricCard key={item.label} {...item} />)}</div>;
}

function RecordListCard({ record, eyebrow, facts = [], status = "", statusTone = "neutral", onOpen, resolveItemImage = recordImage }) {
  const image = resolveItemImage(record);
  return <button type="button" className="everyday-record-card" onClick={() => onOpen(record)} aria-label={`Open ${recordTitle(record)}`}>
    <ItemPhoto src={image} fallbackClassName="everyday-record-placeholder" />
    <div className="everyday-record-card__body">
      <div className="everyday-record-card__heading"><div><span>{eyebrow}</span><h3>{recordTitle(record)}</h3></div>{status ? <StatusBadge tone={statusTone}>{status}</StatusBadge> : null}</div>
      <dl>{facts.slice(0, 4).filter((fact) => fact.value !== undefined && fact.value !== null && fact.value !== "").map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>
    </div>
    <span className="everyday-record-chevron" aria-hidden="true">›</span>
  </button>;
}

function PurposeActions({ item, onChange }) {
  return <div className="purpose-action-grid" role="group" aria-label="Assign item purpose">{OWNED_ITEM_PURPOSE_OPTIONS.map((option) => <button key={option.value} type="button" className={inferOwnedItemPurpose(item) === option.value ? "is-active" : ""} aria-pressed={inferOwnedItemPurpose(item) === option.value} onClick={() => onChange(item, option.value)}>{option.label}</button>)}</div>;
}

function itemDetailGroups(item, valueLabel = "Projected resale", showValues = true) {
  // F16: the Collection "hide values" control also hides copy costs and
  // estimates on the item detail, not only the portfolio total.
  const shownMoney = (value, empty) => showValues ? money(value, empty) : VALUE_HIDDEN;
  const notePresentation = recordNotePresentation(item);
  return [
    { title: "Identification", description: "Item and card details.", items: [{ label: "Trading card game", value: getRecordGameLabel(item) }, { label: "Classification", value: item.productClassification }, { label: getRecordGame(item) === "pokemon" ? "Pokémon" : "Character or subject", value: item.pokemonName }, { label: "Set", value: item.setName }, { label: "Card number", value: item.cardNumber }, { label: "Language", value: item.language }, { label: "Condition", value: item.condition }, { label: "Grade", value: [gradingDetails(item).gradingCompany, gradingDetails(item).grade].filter(Boolean).join(" ") }, { label: "Certification", value: gradingDetails(item).certificationNumber }] },
    { title: "Acquisition and value", description: "Original cost context remains attached.", items: [{ label: "Purchase source", value: item.purchaseSource || item.source }, { label: "Purchase date", value: dateLabel(item.purchaseDate) }, { label: "Original listing", value: item.originalListing }, { label: "Total purchase cost", value: shownMoney(item.totalPurchaseCost), numeric: true }, { label: "Allocated cost", value: shownMoney(acquisitionCost(item)), numeric: true }, { label: valueLabel, value: showValues ? [money(item.projectedResaleLow, ""), money(item.projectedResaleMid, ""), money(item.projectedResaleHigh, "")].filter(Boolean).join(" / ") : VALUE_HIDDEN }] },
    { title: "Storage and notes", description: "Where the item is and what remains to do.", items: [{ label: "Storage location", value: item.storageLocation }, { label: "Sales channel", value: item.intendedSalesChannel }, { label: "Personal notes", value: notePresentation.notes }] },
    ...(notePresentation.source ? [{ title: "Data source", description: "Original import context, kept separately from personal notes.", items: [{ label: "Import source", value: notePresentation.source.replaceAll("_", " ") }, { label: "Original source text", value: notePresentation.original }] }] : []),
  ];
}

function itemDetailSections(item, valueLabel, showValues = true) {
  return itemDetailGroups(item, valueLabel, showValues).map((group) => ({ ...group, children: <DetailList items={group.items} /> }));
}

function itemTimeline(item) {
  const purposeHistory = Array.isArray(item.purposeHistory) ? item.purposeHistory.map((entry) => ({ id: entry.id, title: "Purpose changed", date: dateLabel(entry.at), detail: `${entry.from.replaceAll("_", " ")} → ${entry.to.replaceAll("_", " ")} · ${entry.reason}` })) : [];
  const gameHistory = Array.isArray(item.tcgGameAssignmentHistory) ? item.tcgGameAssignmentHistory.filter((entry) => entry && typeof entry === "object").map((entry, index) => ({ id: `game-${index}-${entry.at}`, title: "Game label changed", date: dateLabel(entry.at), detail: `${Object.values(entry.previousLabels || {}).filter((value) => typeof value === "string").join(" / ")} → ${getRecordGameLabel({ tcgGame: entry.game })}` })) : [];
  return [...gameHistory, ...purposeHistory, item.purchaseDate ? { id: "purchased", title: "Purchased", date: dateLabel(item.purchaseDate), detail: item.purchaseSource || "Source not recorded" } : null, item.createdAt ? { id: "created", title: "Record created", date: dateLabel(item.createdAt) } : null].filter(Boolean);
}

function blankForm(type, seed = {}) {
  const shared = { notes: "" };
  const forms = {
    collection: { name: "", quantity: 1, productClassification: "Unknown", ownedItemPurpose: OWNED_ITEM_PURPOSES.PERSONAL_COLLECTION, pokemonName: "", setName: "", cardNumber: "", condition: "", purchaseSource: "", purchaseDate: TODAY(), allocatedItemCost: "", projectedResaleMid: "", storageLocation: "", ...shared },
    purchase: { title: "", source: "", purchaseDate: TODAY(), originalListing: "", totalPurchaseCost: "", ...shared },
    lot: { purchaseId: "", title: "", totalLotCost: "", allocationMethod: "manual", ...shared },
    inventory: { purchaseId: "", lotId: "", name: "", quantity: 1, productClassification: "Unknown", ownedItemPurpose: OWNED_ITEM_PURPOSES.FOR_RESALE, pokemonName: "", setName: "", cardNumber: "", condition: "", purchaseSource: "", purchaseDate: TODAY(), allocatedItemCost: "", projectedResaleLow: "", projectedResaleMid: "", projectedResaleHigh: "", storageLocation: "", intendedSalesChannel: "", status: "In stock", ...shared },
    sale: { inventoryItemId: "", lotId: "", quantitySold: 1, salesChannel: "", saleDate: TODAY(), grossSalePrice: "", discounts: "", sellingFees: "", paymentFees: "", shippingChargedToBuyer: "", actualOutboundShipping: "", packaging: "", refunds: "", otherCosts: "", allocatedCostOfGoodsSold: "", status: "Completed", ...shared },
    expense: { date: TODAY(), category: "Other", merchant: "", description: "", amount: "", paymentMethod: "", businessPercentage: 100, receiptReference: "", relatedRecordType: "", relatedRecordId: "", ...shared },
    mileage: { date: TODAY(), startLocation: "", destination: "", purpose: "", miles: "", relatedRecordType: "", relatedRecordId: "", ...shared },
  };
  const result = { ...(forms[type] || shared), ...seed };
  if (["collection", "inventory"].includes(type) && !seed.id && result.tcgGame == null) result.tcgGame = "pokemon";
  return result;
}

const FORM_CONFIG = {
  collection: { title: "Add to my collection", description: "Identify the item, preserve acquisition context, and choose its purpose.", steps: ["Item", "Acquisition", "Purpose"], collection: "inventory", submit: "Save item" },
  purchase: { title: "Record Purchase", description: "Capture the purchase first; lots and inventory remain related records.", steps: ["Purchase", "Costs"], collection: "purchases", submit: "Save Purchase" },
  lot: { title: "Process Purchase Lot", description: "Connect a lot to its purchase and choose how item cost will be allocated.", steps: ["Lot", "Allocation"], collection: "lots", submit: "Save Lot" },
  inventory: { title: "Add Resale Inventory", description: "Identify the item, retain its cost basis, and set the resale plan.", steps: ["Item", "Costs", "Plan"], collection: "inventory", submit: "Save inventory" },
  sale: { title: "Record sale", description: "", steps: ["Sale"], collection: "sales", submit: "Save sale" },
  expense: { title: "Add Expense", description: "Record a factual business expense and its receipt reference.", steps: ["Expense", "Reference"], collection: "expenses", submit: "Save Expense" },
  mileage: { title: "Add Mileage", description: "Record the actual trip. Mileage remains a bookkeeping estimate.", steps: ["Trip", "Related"], collection: "mileage", submit: "Save Mileage" },
};

function RecordForm({ type, seed = {}, draftScope = "", state, onSave, onCancel, onAddInventory, initialStep = 0 }) {
  const config = FORM_CONFIG[type];
  const [step, setStep] = useState(initialStep);
  const [inventoryQuery, setInventoryQuery] = useState("");
  const [form, setForm, clearDraft, draftStatus, draftRestored, discardDraft, restartDraft] = usePreservedDraft(`${type}.${draftScope || seed.id || "new"}`, blankForm(type, seed));
  const [error, setError] = useState("");
  // Dec 13 2026 (seller review): "Save and add another" keeps the date and place, for a run of sales at a show.
  const [another, setAnother] = useState({ count: 0, last: "", baseline: null });
  const saveInFlightRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const set = (key) => (value) => { setForm((current) => ({ ...current, [key]: value })); setError(""); };
  const changeGame = (value) => {
    try { setForm(assignCollectibleGame(form, value)); setError(""); }
    catch (failure) { setError(failure.message || "The game label could not be changed. Existing saved labels are kept."); }
  };
  const selectedInventory = state.inventory.find((item) => item.id === form.inventoryItemId);
  const quantityCheck = type === "sale" ? validateSaleQuantity({ inventoryItem: selectedInventory, sales: state.sales, saleDraft: form, editingSaleId: form.id }) : { valid: true, message: "" };
  const saleAvailable = row => availableQuantity(row, soldQuantityForInventory(row.id, state.sales, form.id));
  const saleChoices = type === "sale" ? saleInventoryChoices(state.inventory, { available: saleAvailable, editingItemId: seed.id ? seed.inventoryItemId : "", selectedId: form.inventoryItemId, query: inventoryQuery }) : [];
  const quantityPreview = type === "sale" && selectedInventory ? validateSaleQuantity({ inventoryItem: selectedInventory, sales: state.sales, saleDraft: { ...form, status: "Completed" }, editingSaleId: form.id }) : null;
  const quantityError = quantityPreview && !quantityPreview.valid ? quantityPreview.message : "";
  const suggestedCogs = selectedInventory ? suggestedInventorySaleCogsMajorUnits(selectedInventory, state.sales, Number(form.quantitySold), form.id) : 0;
  const suggestedCogsMinorUnits = selectedInventory?.provenanceManaged === true ? suggestedInventorySaleCogsMinorUnits(selectedInventory, state.sales, Number(form.quantitySold), form.id) : null;
  const authoritativeCogs = selectedInventory?.provenanceManaged === true ? suggestedCogs : form.allocatedCostOfGoodsSold === "" ? suggestedCogs : form.allocatedCostOfGoodsSold;
  const saleResult = calculateSaleResults({ ...form, allocatedCostOfGoodsSold: authoritativeCogs });
  const requiredValue = type === "purchase" ? form.title : type === "lot" ? form.title : ["collection", "inventory"].includes(type) ? form.name : type === "sale" ? form.inventoryItemId : type === "expense" ? form.description || form.merchant : form.purpose;
  const canContinue = (step > 0 || Boolean(String(requiredValue || "").trim())) && (type !== "sale" || quantityCheck.valid);
  const priceMissing = type === "sale" && String(form.status || "").trim().toLowerCase() === "completed" && String(form.grossSalePrice ?? "").trim() === "";
  // #40 (Nov 29 2026): what blocks this form, each with a link to its field.
  const problems = [
    ...(error === REQUIRED_FIELD_MESSAGE && !String(requiredValue || "").trim() ? [{ label: REQUIRED_FIELD_LABELS[type] || "Required field", message: "This is required.", step: 0 }] : []),
    ...(quantityError ? [{ label: "How many?", message: quantityError, step: 0 }] : []),
    ...(error === SALE_PRICE_MESSAGE ? [{ label: "Sold for", message: SALE_PRICE_MESSAGE, step: 0 }] : []),
  ];

  const cancel = () => {
    if (saveInFlightRef.current) return;
    if (JSON.stringify(form) !== JSON.stringify(another.baseline || blankForm(type, seed)) && !window.confirm("Discard this draft? Saved records will not be changed.")) return;
    clearDraft();
    onCancel({ saved: another.count });
  };
  const submit = async ({ addAnother = false } = {}) => {
    if (!String(requiredValue || "").trim()) return setError(REQUIRED_FIELD_MESSAGE);
    if (type === "sale" && !quantityCheck.valid) return setError(quantityCheck.message);
    if (priceMissing) return setError(SALE_PRICE_MESSAGE);
    if (saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    setSaving(true);
    const record = type === "sale" ? {
      ...form,
      allocatedCostOfGoodsSold: authoritativeCogs,
      ...(selectedInventory?.provenanceManaged === true ? { allocatedCostOfGoodsSoldMinorUnits: suggestedCogsMinorUnits, costAuthority: "INTEGER_MINOR_UNITS" } : {}),
      netProceeds: saleResult.netProceeds,
      realizedProfit: saleResult.realizedProfit,
      realizedRoi: saleResult.realizedRoi,
    } : { ...form };
    // A115: "bin 3" and "Bin 3" are the same place; save the known spelling.
    if (record && typeof record.storageLocation === "string") record.storageLocation = canonicalStorageLocation(record.storageLocation, state.inventory || []);
    try {
      const saved = await onSave(config.collection, record, `${config.title} saved`, { addAnother, count: another.count + 1 });
      if (!saved) return setError("The record was not saved. Review the latest Inventory state and try again.");
      if (addAnother) {
        const next = blankForm(type, { saleDate: form.saleDate, salesChannel: form.salesChannel });
        setAnother({ count: another.count + 1, last: recordTitle(selectedInventory || {}), baseline: next });
        setInventoryQuery("");
        setError("");
        restartDraft(next);
        window.requestAnimationFrame(() => document.querySelector(".sale-another-saved")?.scrollIntoView({ block: "center" }));
        return;
      }
      clearDraft();
      onCancel({ saved: 0 });
    } catch (failure) {
      setError(failure.message || "The record could not be saved. Your draft is still here.");
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };

  return <GuidedFormPage title={config.title} description={config.description} steps={config.steps} activeStep={step} onStepChange={setStep} onCancel={cancel} cancelLabel={another.count ? "Done" : "Cancel"} onSubmit={() => submit()} extraAction={type === "sale" && !seed.id ? <QuietButton disabled={!canContinue || saving} onClick={() => submit({ addAnother: true })}>Save and add another</QuietButton> : null} canContinue={canContinue && !saving} submitLabel={saving ? "Saving…" : seed.id ? "Save changes" : config.submit} draftLabel={draftStatus === "saved" ? "Draft saved in this tab" : draftStatus === "failed" ? "Draft could not be kept" : "Saving draft…"} error={[REQUIRED_FIELD_MESSAGE, SALE_PRICE_MESSAGE].includes(error) && problems.length ? "" : error} problems={problems}>
    {another.count ? <p className="sale-another-saved" role="status">Saved {another.last}. {another.count === 1 ? "1 sale" : `${another.count} sales`} so far. Add the next one, or tap Done.</p> : null}
    {draftStatus === "failed" ? <p role="alert" className="ops-form-error">This browser could not keep a recovery draft. Keep this tab open until you save or copy the details you need.</p> : null}
    {draftRestored ? <p className="everyday-draft-restored" role="status" data-draft-restored="true">This form has a draft you started earlier in this tab. <QuietButton onClick={discardDraft}>Discard draft</QuietButton></p> : null}
    <div className="ops-form-group">{type === "sale" ? null : <header><h2>{config.steps[step]}</h2><p>Required fields are marked. Additional detail can be added later.</p></header>}<div className="ops-form-grid">
      {(["collection", "inventory"].includes(type) && step === 0) ? <><TextField label="Item name" required value={form.name} onChange={set("name")} error={!form.name && error ? "Item name is required." : ""} /><SelectField label="Trading card game" value={getRecordGame(form)} onChange={changeGame} options={[...COLLECTIBLE_GAMES.map((game) => ({ value: game.id, label: game.name })), { value: "unspecified", label: "Unspecified / other" }]} />{seed.id && (form.tcgGameAssignmentHistory?.length || 0) > (seed.tcgGameAssignmentHistory?.length || 0) ? <p className="collection-game-filter-note">Saving will change the game label to {getRecordGameLabel(form)}. Previous game labels are kept in the record's history.</p> : null}<TextField label="Quantity" type="number" inputMode="numeric" min="1" value={form.quantity} onChange={set("quantity")} /><SelectField label="Product classification" value={form.productClassification} onChange={set("productClassification")} options={PRODUCT_CLASSIFICATIONS} /><TextField label={getRecordGame(form) === "pokemon" ? "Pokémon" : "Character or subject"} value={form.pokemonName} onChange={set("pokemonName")} /><TextField label="Set" value={form.setName} onChange={set("setName")} /><TextField label="Card number" value={form.cardNumber} onChange={set("cardNumber")} /><TextField label="Condition" value={form.condition} onChange={set("condition")} /></> : null}
{(["collection", "inventory"].includes(type) && !seed.id && step === 0 && (isGradedCopy(form) || /card|single|graded|slab/i.test(form.productClassification || "") || form.cardNumber)) ? <GradingFields record={form} disabled={saving} onChange={patch => { setForm(current => ({...current,...patch})); setError(""); }} /> : null}
      {(["collection", "inventory"].includes(type) && step === 1) ? <><SelectField label="Purchase" value={form.purchaseId || ""} onChange={set("purchaseId")} options={[{ value: "", label: "No purchase selected" }, ...state.purchases.map((row) => ({ value: row.id, label: row.title }))]} /><SelectField label="Purchase lot" value={form.lotId || ""} onChange={set("lotId")} options={[{ value: "", label: "No lot selected" }, ...state.lots.map((row) => ({ value: row.id, label: row.title }))]} /><TextField label="Purchase source" value={form.purchaseSource} onChange={set("purchaseSource")} /><TextField label="Purchase date" type="date" value={form.purchaseDate} onChange={set("purchaseDate")} /><TextField label="Allocated item cost" type="number" inputMode="decimal" min="0" step="0.01" value={form.allocatedItemCost} onChange={set("allocatedItemCost")} /></> : null}
      {(["collection", "inventory"].includes(type) && step === 2) ? <><SelectField label="Purpose" value={form.ownedItemPurpose} onChange={set("ownedItemPurpose")} options={OWNED_ITEM_PURPOSE_OPTIONS} /><SelectField label="Status" value={form.status || "In stock"} onChange={set("status")} options={INVENTORY_STATUSES} /><TextField label="Storage location" value={form.storageLocation} onChange={set("storageLocation")} list={STORAGE_LOCATION_LIST_ID} helper="Pick an existing place or type a new one. Capitalization does not create a new place." /><datalist id={STORAGE_LOCATION_LIST_ID}>{knownStorageLocations(state.inventory || []).map((location) => <option key={location} value={location} />)}</datalist><TextField label="Intended sales channel" value={form.intendedSalesChannel || ""} onChange={set("intendedSalesChannel")} /><TextField label="Projected resale low" type="number" inputMode="decimal" min="0" step="0.01" value={form.projectedResaleLow ?? ""} onChange={set("projectedResaleLow")} /><TextField label="Projected resale midpoint" type="number" inputMode="decimal" min="0" step="0.01" value={form.projectedResaleMid ?? ""} onChange={set("projectedResaleMid")} /><TextField label="Projected resale high" type="number" inputMode="decimal" min="0" step="0.01" value={form.projectedResaleHigh ?? ""} onChange={set("projectedResaleHigh")} /><TextField className="is-wide" label="Notes" multiline value={form.notes} onChange={set("notes")} /></> : null}
      {(type === "purchase" && step === 0) ? <><TextField label="Purchase title" required value={form.title} onChange={set("title")} error={!form.title && error ? "Purchase title is required." : ""} /><TextField label="Source" value={form.source} onChange={set("source")} /><TextField label="Purchase date" type="date" value={form.purchaseDate} onChange={set("purchaseDate")} /></> : null}
      {(type === "purchase" && step === 1) ? <><TextField label="Total purchase cost" type="number" inputMode="decimal" min="0" step="0.01" value={form.totalPurchaseCost} onChange={set("totalPurchaseCost")} /><TextField label="Original listing" type="url" value={form.originalListing} onChange={set("originalListing")} /><TextField className="is-wide" label="Notes" multiline value={form.notes} onChange={set("notes")} /></> : null}
      {(type === "lot" && step === 0) ? <><SelectField label="Related purchase" value={form.purchaseId} onChange={set("purchaseId")} options={[{ value: "", label: "No purchase selected" }, ...state.purchases.map((row) => ({ value: row.id, label: row.title }))]} /><TextField label="Lot title" required value={form.title} onChange={set("title")} error={!form.title && error ? "Lot title is required." : ""} /><TextField label="Total lot cost" type="number" inputMode="decimal" min="0" step="0.01" value={form.totalLotCost} onChange={set("totalLotCost")} /></> : null}
      {(type === "lot" && step === 1) ? <><SelectField label="Allocation method" value={form.allocationMethod} onChange={set("allocationMethod")} options={COST_ALLOCATION_METHODS} helper="Automatic methods apply after inventory items are attached to this lot." /><TextField className="is-wide" label="Notes" multiline value={form.notes} onChange={set("notes")} /></> : null}
      {type === "sale" ? <SaleFormFields sales={state.sales} editing={Boolean(seed.id)} priceError={error === SALE_PRICE_MESSAGE ? SALE_PRICE_MESSAGE : ""} form={form} set={set} selectedInventory={selectedInventory} choices={saleChoices} inventoryQuery={inventoryQuery} onInventoryQuery={setInventoryQuery} quantityError={quantityError} available={selectedInventory ? saleAvailable(selectedInventory) : null} suggestedCogs={suggestedCogs} saleResult={saleResult} onAddInventory={onAddInventory} /> : null}
      {(type === "expense" && step === 0) ? <><TextField label="Date" type="date" value={form.date} onChange={set("date")} /><SelectField label="Category" value={form.category} onChange={set("category")} options={EXPENSE_CATEGORIES} /><TextField label="Merchant" value={form.merchant} onChange={set("merchant")} /><TextField label="Description" required value={form.description} onChange={set("description")} /><TextField label="Amount" type="number" inputMode="decimal" min="0" step="0.01" value={form.amount} onChange={set("amount")} /><TextField label="Payment method" value={form.paymentMethod} onChange={set("paymentMethod")} /></> : null}
      {(type === "expense" && step === 1) ? <><TextField label="Business percentage" type="number" inputMode="decimal" min="0" max="100" value={form.businessPercentage} onChange={set("businessPercentage")} helper="Bookkeeping estimate only." /><TextField label="Receipt reference" value={form.receiptReference} onChange={set("receiptReference")} /><TextField className="is-wide" label="Notes" multiline value={form.notes} onChange={set("notes")} /></> : null}
      {(type === "mileage" && step === 0) ? <><TextField label="Date" type="date" value={form.date} onChange={set("date")} /><TextField label="Start location" value={form.startLocation} onChange={set("startLocation")} /><TextField label="Destination" value={form.destination} onChange={set("destination")} /><TextField label="Purpose" required value={form.purpose} onChange={set("purpose")} /><TextField label="Miles" type="number" inputMode="decimal" min="0" step="0.1" value={form.miles} onChange={set("miles")} /></> : null}
      {(type === "mileage" && step === 1) ? <><SelectField label="Related record type" value={form.relatedRecordType} onChange={set("relatedRecordType")} options={[{ value: "", label: "No related record" }, "auction", "purchase", "sale", "inventory"]} /><TextField label="Related record ID" value={form.relatedRecordId} onChange={set("relatedRecordId")} /><TextField className="is-wide" label="Notes" multiline value={form.notes} onChange={set("notes")} /></> : null}
    </div></div>
  </GuidedFormPage>;
}

function CollectionItemDetail({ item, onBack, backLabel, onPurpose, onEdit, onDelete, valueLabel, resolveItemImage, showValues = true }) {
  const normalized = normalizeOwnedItem(item);
  const cost = acquisitionCost(item);
  const managed = item.provenanceManaged === true;
  const gradingAction = onEdit && !managed && setCatalogKind(item) === 'card' ? <QuietButton onClick={() => onEdit(item, 'grading')}>Edit grading details</QuietButton> : null;
  return <RecordDetailPage eyebrow="Collection item" title={recordTitle(item)} status={normalized.ownedItemPurpose.replaceAll("_", " ").toLowerCase()} statusTone={normalized.ownedItemPurpose === OWNED_ITEM_PURPOSES.UNASSIGNED ? "warning" : "info"} image={resolveItemImage(item)} imageProduct={item} identity={[item.productClassification, item.setName, item.cardNumber].filter(Boolean).join(" · ") || "Identification is incomplete."} summary={[{ label: "Acquisition cost", value: !showValues ? VALUE_HIDDEN : cost == null ? "Not recorded" : money(cost), numeric: true }, { label: valueLabel, value: showValues ? money(item.projectedResaleMid) : VALUE_HIDDEN }, { label: "Condition", value: item.condition || "Not recorded" }, { label: "Storage", value: item.storageLocation || "Not assigned" }]} primaryAction={managed ? null : <PrimaryButton onClick={() => onPurpose(item, OWNED_ITEM_PURPOSES.FOR_RESALE)}>Sell This Item</PrimaryButton>} secondaryActions={managed ? null : <>{onEdit ? <QuietButton onClick={() => onEdit(item)}>Edit</QuietButton> : null}{item._recordOrigin === "repository" ? <QuietButton className="ops-button--danger" onClick={() => onDelete(item)}>Delete</QuietButton> : null}</>} sections={[...itemDetailSections(item, valueLabel, showValues).map((section,index) => index === 0 && gradingAction ? {...section,children:<>{section.children}{gradingAction}</>} : section), ...(managed ? [{ title: "Acquisition provenance", description: "This owner-confirmed lot can be corrected only through append-only Inventory adjustments.", children: <DetailList items={[{ label: "Purchase", value: item.purchaseId }, { label: "Inventory lot", value: item.inventoryLotId }]} /> }] : [{ title: "Purpose assignment", description: "Purpose controls where this owned item appears.", children: <PurposeActions item={item} onChange={onPurpose} /> }])]} timeline={itemTimeline(item)} backLabel={backLabel} onBack={onBack} />;
}

function isCollectionCopy(item) {
  return [OWNED_ITEM_PURPOSES.PERSONAL_COLLECTION, OWNED_ITEM_PURPOSES.HOLD, OWNED_ITEM_PURPOSES.KIDS_COMMUNITY, OWNED_ITEM_PURPOSES.UNASSIGNED].includes(inferOwnedItemPurpose(item));
}

function collectionNavigationPosition(opener) {
  const main = document.querySelector(".main");
  return { key: opener?.getAttribute("data-copy-record-key") || opener?.getAttribute("data-collection-product-key"), valuable: opener?.classList.contains("collection-portfolio-valuable-row"), x: window.scrollX, y: window.scrollY, mainX: main?.scrollLeft || 0, mainY: main?.scrollTop || 0 };
}

function createAuthorizationLifetime(identity) { let active=false;return {identity,isAuthorized:()=>active,update:value=>{active=value;}}; }

// Nov 28 2026 (simpler app): Wants searches the card catalog with the same box as the rest of the app.
const SmartCatalogSearchBox = lazy(() => import("../components/SmartCatalogSearchBox"));
const sameCatalogRow = (row) => row;
export function CollectionWorkspace({ mapCatalogRow = sameCatalogRow, catalogClient = null, items = [], catalogProducts = EMPTY_CATALOG, initialView = "collection", onViewChange, onChangePurpose, onSellItem, featureControls = EMPTY_FEATURE_CONTROLS, experiencePresentation, resolveItemImage = recordImage, portfolioScope = "", portfolioFeatures = EMPTY_FEATURE_CONTROLS, onLockedFeature, onEditLegacyItem, onQuickEditLegacyItem, onRecordSale, onOpenItemsForSale, onAddItem, onScanCard, ownerSession }) {
  const presentation = experiencePresentation || resolveExperiencePresentation();
  const valueLabel = presentation.showBusinessTools || presentation.showAdminTools ? "Projected resale" : "Estimated value";
  const { state, error, saveRecord, removeRecord, confirmation, repository } = useBusinessRepository();
  const authorized = ownerSession?.status === OWNER_SESSION_STATES.AUTHORIZED;
  const authorizationIdentity = JSON.stringify([ownerSession?.provider, ownerSession?.identityKey || ownerSession?.userId || ownerSession?.user?.id || ownerSession?.displayIdentity || "owner"]);
  const authorizationLifetime = useMemo(() => createAuthorizationLifetime(authorizationIdentity), [authorizationIdentity]);
  useLayoutEffect(() => {authorizationLifetime.update(authorized);return()=>authorizationLifetime.update(false);},[authorizationLifetime,authorized,ownerSession?.identityKey,ownerSession?.userId]);
  const lifecycleActions=useMemo(()=>createCollectionLifecycleActions(repository,{isOwnerAuthorized:authorizationLifetime.isAuthorized}),[repository,authorizationLifetime]);
  const [view, setView] = useState(initialView);
  const [selected, setSelected] = useState(null);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [gradingEdit, setGradingEdit] = useState(null);
  const [productDetailTab, setProductDetailTab] = useState("overview");
  // Nov 28 2026 (simpler app): Wants opens on the cards you want, with one gold "Add a want" that
  // searches the card catalog; typing a card in by hand is the quiet second choice.
  const [wantSearch, setWantSearch] = useState({ open: false, query: "", notice: "", busy: false });
  const [wantTyping, setWantTyping] = useState(0);
  const closeWantSearch = () => setWantSearch((current) => ({ ...current, open: false, notice: "" }));
  const addWantFromSearch = async (suggestion) => {
    const product = suggestion?.product;
    if (!product || wantSearch.busy) return;
    setWantSearch((current) => ({ ...current, busy: true, notice: "" }));
    try {
      const result = await lifecycleActions.addWants([product]);
      const name = product.name || product.title || "This card";
      setWantSearch({ open: false, query: "", busy: false, notice: result.added ? `${name} is on your wants.` : `${name} is already on your wants.` });
    } catch (failure) {
      setWantSearch((current) => ({ ...current, busy: false, notice: failure?.message || "That card could not be added. Try again." }));
    }
  };
  const collectionNavigationRef = useRef(null);
  const productOpenerRef = useRef(null);
  const copyOpenerRef = useRef(null);
  const [form, setForm] = useState(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [conditionFilter, setConditionFilter] = useState("");
  const [collectionGame, setCollectionGame] = useState("all");
  const [portfolioViewState, setPortfolioViewState] = useState({ section: "overview", period: "1m", hidden: false, display: "grid", sort: "name" });
  const [setBrowserState, setSetBrowserState] = useState({ query: "", scope: "all", sort: "name", language: "all", game: "all", selectedId: "", limit: 24 });
  const setNavigationRef = useRef(null);
  const setRowsRef = useRef([]);
  const setOpenerRef = useRef("");
  const setSelectionRef = useRef(null);
  const [previousView, setPreviousView] = useState(initialView);
  if (previousView !== initialView) {
    setPreviousView(initialView);
    setView(initialView);
    setSelected(null);
    setSelectedProduct(null);
    setForm(null);
    setGradingEdit(null);
    setFiltersOpen(false);
  }
  const allItems = useMemo(() => mergeRecords(state.inventory, items).map(normalizeOwnedItem), [items, state.inventory]);
  const visible = useMemo(() => allItems.filter((item) => (!query || businessRecordMatchesQuery(item, query)) && (!conditionFilter || item.condition === conditionFilter)), [allItems, conditionFilter, query]);
  const collectionItems = useMemo(() => visible.filter((item) => isCollectionCopy(item) && matchesRecordGame(item, collectionGame)), [visible, collectionGame]);
  const collectionPortfolioItems = useMemo(() => allItems.filter(isCollectionCopy), [allItems]);
  const personalCollectionItems = useMemo(() => allItems.filter((item) => item.ownedItemPurpose === OWNED_ITEM_PURPOSES.PERSONAL_COLLECTION), [allItems]);
  const selectedProductGroup = useMemo(() => {
    if (!selectedProduct) return null;
    const current = new Map(allItems.map(item => [getPortfolioItemKey(item), item]).filter(([key]) => key));
    const copies = selectedProduct.records.map(item => {
      const key = getPortfolioItemKey(item);
      return key ? current.get(key) : item;
    }).filter(item => item && isCollectionCopy(item));
    const groups = groupCollectionCopies(copies);
    // Nov 28 2026: condition, printing, grade and language are part of a group's key, so after a
    // one-tap change the page follows the copy that was changed instead of closing.
    return groups.find(group => group.key === selectedProduct.key)
      || (selectedProduct.followKey ? groups.find(group => group.records.some(item => getPortfolioItemKey(item) === selectedProduct.followKey)) : null)
      || null;
  }, [allItems, selectedProduct]);
  useEffect(() => {
    if (!collectionNavigationRef.current) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const navigation = collectionNavigationRef.current;
      collectionNavigationRef.current = null;
      const container = document.querySelector(navigation.kind === "copy" ? ".manual-lifecycle-detail .ops-record-detail" : ".collection-product-detail");
      if (navigation.kind === "product" || navigation.kind === "copy") {
        const heading = container?.querySelector("h1");
        heading?.setAttribute("tabindex", "-1");
        heading?.focus({ preventScroll: true });
        container?.scrollIntoView({ block: "start", behavior: "instant" });
        return;
      }
      const position = navigation.kind === "copies-return" ? copyOpenerRef.current : productOpenerRef.current;
      const selector = navigation.kind === "copies-return" ? "[data-copy-record-key]" : position?.valuable ? ".collection-portfolio-valuable-row[data-collection-product-key]" : ".collection-portfolio-item[data-collection-product-key]";
      const attribute = navigation.kind === "copies-return" ? "data-copy-record-key" : "data-collection-product-key";
      const target = [...document.querySelectorAll(selector)].find(button => button.getAttribute(attribute) === position?.key);
      if (target) {
        target.focus({ preventScroll: true });
        window.scrollTo(position.x, position.y);
        const main = document.querySelector(".main");
        if (main) { main.scrollLeft = position.mainX; main.scrollTop = position.mainY; }
      } else {
        const heading = document.querySelector(".collection-product-copies h2, .collection-product-detail h1, .everyday-workspace h1");
        heading?.setAttribute("tabindex", "-1");
        heading?.focus({ preventScroll: true });
        heading?.scrollIntoView({ block: "center", behavior: "instant" });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selected, selectedProduct, form]);
  const heldItems = visible.filter((item) => item.ownedItemPurpose === OWNED_ITEM_PURPOSES.HOLD);
  const unassigned = allItems.filter((item) => item.ownedItemPurpose === OWNED_ITEM_PURPOSES.UNASSIGNED);
  const grading = visible.filter(isGradedCopy);
  // Nov 29 2026: other games' sets come from the database (Pokémon's ship with the app). A game's
  // sets join the list when that game is chosen or the collection holds one of its items, so a
  // Pokémon-only collection shows the sets it showed before.
  const [gameSets, setGameSets] = useState(EMPTY_CATALOG);
  useEffect(() => {
    if (view !== "sets" || !catalogClient) return undefined;
    let live = true;
    readGameSets(catalogClient).then((rows) => { if (live) setGameSets(gameSetsAsKnownSets(rows)); }).catch(() => {});
    return () => { live = false; };
  }, [view, catalogClient]);
  const catalogGames = useMemo(() => gamesWithSets(gameSets.map((set) => ({ game: set.tcgGame, set_name: set.name }))), [gameSets]);
  const collectedGames = useMemo(() => new Set(personalCollectionItems.map((item) => getRecordGame(item))), [personalCollectionItems]);
  const knownSets = useMemo(() => {
    const shown = gameSets.filter((set) => set.tcgGame === setBrowserState.game || collectedGames.has(set.tcgGame));
    return shown.length ? [...POKEMON_COLLECTION_SETS, ...shown] : POKEMON_COLLECTION_SETS;
  }, [gameSets, setBrowserState.game, collectedGames]);
  const loadGameSetCatalog = useMemo(() => gameSets.length ? createGameSetCatalogLoader({ supabase: catalogClient, sets: gameSets, fallback: loadSetCatalog }) : undefined, [gameSets, catalogClient]);
  const setRows = useMemo(() => buildCollectionSetRows({ items: personalCollectionItems, catalogProducts, knownSets }), [personalCollectionItems, catalogProducts, knownSets]);
  useEffect(() => { setRowsRef.current = setRows; }, [setRows]);
  useEffect(() => {
    if (view !== "sets") return undefined;
    const controller = createCollectionSetsNavigation({
      target: window,
      resolve: (selection) => {
        const row = setRowsRef.current.find((entry) => entry.id === selection?.setId);
        if (!row) return null;
        const item = selection.itemId ? row.ownedItems.find((entry) => String(entry.id) === selection.itemId && entry._recordOrigin === selection.origin) : null;
        return selection.itemId && !item ? null : { row, item };
      },
      onChange: (selection) => {
        const previousSelection = setSelectionRef.current;
        setSelectionRef.current = selection;
        setSelected(selection?.item || null);
        setSelectedProduct(null);
        setSetBrowserState((current) => ({ ...current, selectedId: selection?.row.id || "" }));
        window.requestAnimationFrame(() => {
          if (selection?.item) return;
          if (selection) {
            const itemIndex = previousSelection?.item && previousSelection.row.id === selection.row.id ? selection.row.ownedItems.findIndex((item) => item.id === previousSelection.item.id && item._recordOrigin === previousSelection.item._recordOrigin) : -1;
            const itemButton = itemIndex >= 0 ? document.querySelectorAll(".collection-sets-items .collection-portfolio-item")[itemIndex] : null;
            (itemButton || document.querySelector("[data-set-detail-heading]"))?.focus({ preventScroll: true });
          }
          else {
            [...document.querySelectorAll(".collection-sets-card")].find((button) => button.getAttribute("data-set-id") === setOpenerRef.current)?.focus({ preventScroll: true });
          }
        });
      },
    });
    setNavigationRef.current = controller;
    return () => { controller.destroy(); setNavigationRef.current = null; };
  }, [view, portfolioScope]);
  // #55 (Nov 29 2026): a card or copy opened from Collect gets a browser history entry, so the
  // browser's Back (and the phone's) returns to the list where it was instead of leaving Collect.
  // Sets keeps its own history (collectionSetsNavigation); in-page Back buttons still go back one step.
  const collectionDetailOpen = view !== "sets" && Boolean(selected || selectedProduct);
  const collectionDetailHistoryRef = useRef(null);
  const collectionDetailDismissRef = useRef(false);
  const onCollectionDetailHistoryClose = useEffectEvent(() => {
    if (collectionDetailDismissRef.current) {
      // The entry was removed because an in-page Back closed the detail. A card opened while
      // that was happening still gets its own entry.
      collectionDetailDismissRef.current = false;
      if (collectionDetailOpen) collectionDetailHistoryRef.current?.open({ type: "collection-detail" });
      return;
    }
    if (!selected && !selectedProduct) return;
    if (selectedProduct) collectionNavigationRef.current = { kind: "grid-return" };
    setSelected(null);
    setSelectedProduct(null);
  });
  useEffect(() => {
    if (view === "sets" || typeof window === "undefined") return undefined;
    const controller = createRestockDetailsHistory({
      target: window,
      historyKey: "code3CollectionDetail",
      resolveReport: (payload) => (payload?.type === "collection-detail" ? payload : null),
      onOpen: () => {},
      onClose: () => onCollectionDetailHistoryClose(),
    });
    collectionDetailHistoryRef.current = controller;
    return () => { controller.destroy(); collectionDetailHistoryRef.current = null; };
  }, [view]);
  useEffect(() => {
    const controller = collectionDetailHistoryRef.current;
    if (!controller) return;
    if (collectionDetailOpen) { controller.open({ type: "collection-detail" }); return; }
    collectionDetailDismissRef.current = true;
    if (!controller.dismiss()) collectionDetailDismissRef.current = false;
  }, [collectionDetailOpen]);
  const secondaryDestinations = [{ key: "sets", label: "Sets & Binders" }, { key: "wishlist", label: "Wishlist" }, featureControls.grading !== false ? { key: "grading", label: "Grading" } : null].filter(Boolean);
  const collectionMoreItems = [...secondaryDestinations, ...(unassigned.length ? [{ key: "unassigned", label: `Unassigned Review (${unassigned.length})` }] : [])];
  const changeView = (next) => { setSelected(null); setSelectedProduct(null); setGradingEdit(null); setSetBrowserState((current) => ({ ...current, selectedId: "" })); setView(next); onViewChange?.(next); };
  const chooseCollectionUtility = (next) => {
    if (next === "unassigned") {
      changeView("unassigned");
      return;
    }
    changeView(next);
  };
  // Dec 13 2026 (seller review): "Sell this card" on the card's own page. Returns the moved item, or null.
  const [sellChoice, setSellChoice] = useState(null);
  const [sellBusy, setSellBusy] = useState(false);
  const moveToSell = async (item) => {
    if (item.provenanceManaged === true) return null;
    const changed = changeOwnedItemPurpose(item, OWNED_ITEM_PURPOSES.FOR_RESALE, { changedBy: "owner", reason: "Sell This Item from Collection" });
    if (item._recordOrigin === "repository") return saveRecord("inventory", changed, "Item purpose changed");
    return await onSellItem?.(item) ? changed : null;
  };
  const sellCard = async (sold) => {
    const item = sellChoice;
    if (!item || sellBusy) return;
    setSellBusy(true);
    const moved = await moveToSell(item);
    setSellBusy(false);
    if (!moved) return;
    setSellChoice(null);
    setSelected(null);
    setSelectedProduct(null);
    if (sold) onRecordSale?.(item); else onOpenItemsForSale?.();
  };
  const sellSheet = <BottomSheet open={Boolean(sellChoice)} title={sellChoice ? `Sell ${recordTitle(sellChoice)}` : "Sell this card"} onClose={() => setSellChoice(null)}><div className="sell-card-choice"><p>It moves from your collection to your items for sale. You can move it back any time before it sells.</p><PrimaryButton disabled={sellBusy} onClick={() => sellCard(false)}>Put it up for sale</PrimaryButton>{onRecordSale ? <SecondaryButton disabled={sellBusy} onClick={() => sellCard(true)}>I already sold it</SecondaryButton> : null}</div></BottomSheet>;
  const changePurpose = async (item, nextPurpose) => {
    if (item.provenanceManaged === true) return;
    if (item._recordOrigin === "repository") {
      const changed = changeOwnedItemPurpose(item, nextPurpose, { changedBy: "owner", reason: nextPurpose === OWNED_ITEM_PURPOSES.FOR_RESALE ? "Sell This Item from Collection" : "Purpose assigned in Collection" });
      const saved = await saveRecord("inventory", changed, "Item purpose changed");
      if (saved) setSelected({ ...saved, _recordOrigin: "repository" });
    } else if (onChangePurpose) {
      if (await onChangePurpose(item, nextPurpose) === false) return;
      setSelected({ ...changeOwnedItemPurpose(item, nextPurpose, { changedBy: "owner", reason: "Purpose assigned in Collection" }), _recordOrigin: "legacy" });
    } else if (nextPurpose === OWNED_ITEM_PURPOSES.FOR_RESALE) onSellItem?.(item);
  };
  const editCollectionRecord = (record, section) => {
    if (record.provenanceManaged === true) return;
    if (record._recordOrigin === "legacy") {
      if (section === "purpose") { collectionNavigationRef.current = { kind: "copy", section: "purpose" }; setSelected(record); }
      else onEditLegacyItem?.(record);
      return;
    }
    if (section === "grading" || (section === "purchase" && isGradedCopy(record))) { setGradingEdit(record); return; }
    setForm({ type: "collection", seed: record, initialStep: section === "purchase" ? 1 : section === "purpose" ? 2 : 0 });
  };
  // Nov 28 2026 (simpler app): one-tap condition, printing, grade and language from the card
  // page. A grade change goes through the graded-copy check (one certificate, one slab).
  const quickEditCollectionRecord = async (record, patch = {}) => {
    if (record.provenanceManaged === true) return null;
    const followKey = getPortfolioItemKey(record);
    if (followKey) setSelectedProduct((product) => (product && product.followKey !== followKey ? { ...product, followKey } : product));
    if (record._recordOrigin === "legacy") return onQuickEditLegacyItem ? onQuickEditLegacyItem(record, patch) : null;
    let current = record;
    if (copyPatchTouchesGrading(patch)) {
      let draft = { ...current };
      for (const [key, value] of Object.entries(copyPatchGrading(patch))) draft = { ...draft, ...gradingFieldPatch(draft, key, value) };
      const saved = await saveRecord("inventory", draft, "Grading changed", { gradingBaseline: current, gradingRecords: allItems });
      if (!saved) return null;
      current = { ...saved, _recordOrigin: "repository" };
    }
    const details = {};
    if (Object.hasOwn(patch, "condition")) details.condition = patch.condition;
    if (Object.hasOwn(patch, "variant")) details.variant = cardScanPrinting({ variant: patch.variant });
    if (Object.hasOwn(patch, "language")) details.language = patch.language;
    if (!Object.keys(details).length) return current;
    const saved = await saveRecord("inventory", { ...current, ...details }, "Card details changed");
    return saved ? { ...saved, _recordOrigin: "repository" } : null;
  };
  const reviewCatalogMatch = (record, product) => {
    if (record.provenanceManaged === true) return;
    if (record._recordOrigin === "legacy") { onEditLegacyItem?.(record, catalogMatchIdentityPatch(product)); return; }
    const seed = buildCatalogMatchDraft(record, product);
    setForm({ type: "collection", seed, catalogMatchBaseline: blankForm("collection", seed), draftScope: `catalog-match.${record.id}.${product.id || product.catalogProductId}`, initialStep: 0 });
  };
  if (gradingEdit) return <GradedCopyEditor key={gradingEdit.id} record={gradingEdit} onCancel={() => setGradingEdit(null)} onSave={async draft => { const saved = await saveRecord('inventory', draft, 'Graded copy updated', {gradingBaseline:gradingEdit,gradingRecords:allItems}); if(saved){ if(selected?.id===saved.id) setSelected({...saved,_recordOrigin:'repository'}); setGradingEdit(null); } return saved; }} />;
  if (form) return <RecordForm initialStep={form.initialStep || 0} key={`${form.type}-${form.seed?.id || form.draftScope || "new"}-${form.draftScope || ""}`} type={form.type} seed={form.seed} draftScope={form.draftScope} state={state} onSave={async (collection, record, message) => { const saved = await saveRecord(collection, record, message, { catalogMatchBaseline: form.catalogMatchBaseline, gradingRecords: allItems }); if (saved) setSelected(view === "sets" && setBrowserState.selectedId && !form.seed?.id ? null : { ...saved, _recordOrigin: "repository" }); return saved; }} onCancel={() => setForm(null)} />;
  if (selected) return <div className="manual-lifecycle-detail">{confirmation}<CollectionItemDetail resolveItemImage={resolveItemImage} item={selected} backLabel={selectedProduct ? "Back to copies" : view === "sets" ? "Back to set" : "Back to Collection"} valueLabel={valueLabel} showValues={!portfolioViewState.hidden} onBack={() => { if (view === "sets") setNavigationRef.current?.back({ setId: setBrowserState.selectedId }); else { if (selectedProduct) collectionNavigationRef.current = { kind: "copies-return" }; setSelected(null); } }} onPurpose={changePurpose} onEdit={selected._recordOrigin !== "legacy" || onEditLegacyItem ? editCollectionRecord : null} onDelete={async (item) => { if (await removeRecord("inventory", item)) { if (selectedProduct) collectionNavigationRef.current = { kind: "copies-return" }; setSelected(null); } }} />{selected._recordOrigin === "repository" ? <ManualLifecycles ownerSession={ownerSession} key={selected.id} types={featureControls.grading !== false ? ["assignment", "grading"] : ["assignment"]} title="Item organization" itemId={selected.id} /> : null}</div>;
  if (selectedProductGroup) return <>{sellSheet}<CollectionProductDetail onSellRecord={onSellItem || onChangePurpose ? setSellChoice : undefined} allRecords={collectionPortfolioItems} onAddGradedCopy={product => setForm({type:"collection",draftScope:`graded-copy.${portfolioScope}.${product.id || product.catalogProductId || "card"}`,seed:gradedCopySeed(product)})} onEditRecord={editCollectionRecord} onQuickEdit={quickEditCollectionRecord} canEditRecord={record => record.provenanceManaged !== true && (record._recordOrigin !== "legacy" || Boolean(onEditLegacyItem))} group={selectedProductGroup} onBack={() => { collectionNavigationRef.current = { kind: "grid-return" }; setSelectedProduct(null); }} onOpenRecord={(item, opener) => { copyOpenerRef.current = collectionNavigationPosition(opener); collectionNavigationRef.current = { kind: "copy" }; setSelected(item); }} resolveItemImage={resolveItemImage} getAcquisitionCost={acquisitionCost} activeTab={productDetailTab} onTabChange={setProductDetailTab} hiddenValues={portfolioViewState.hidden} /></>;
  const cardsFor = (records) => records.map((item) => <RecordListCard key={item.id} resolveItemImage={resolveItemImage} record={item} eyebrow={[item.setName, item.productClassification].filter(Boolean).join(" · ") || "Owned item"} status={item.ownedItemPurpose === OWNED_ITEM_PURPOSES.UNASSIGNED ? "Needs purpose" : ""} statusTone="warning" facts={[{ label: item.condition ? "Condition" : "Quantity", value: item.condition || item.quantity || 1 }, { label: "Estimated value", value: portfolioViewState.hidden ? VALUE_HIDDEN : item.projectedResaleMid !== "" && item.projectedResaleMid != null ? money(item.projectedResaleMid) : "" }]} onOpen={setSelected} />);
  // Nov 28 2026 (simpler app): an empty collection shows a welcome card with "Scan a card"; the
  // header's Add item would be a second gold button, so it waits until the first item is saved.
  const portfolioFiltered = Boolean(query || conditionFilter || collectionGame !== "all" || (portfolioViewState.purpose || "all") !== "all" || Object.values(portfolioViewState.extraFilters || {}).some(value => value && value !== "all"));
  const collectionFirstRun = view === "collection" && !collectionPortfolioItems.length && !portfolioFiltered && Boolean(onScanCard || onAddItem);
  return <main className="everyday-workspace" data-testid="collection-workspace">
    {view === "sets" && setBrowserState.selectedId ? <h1 className="sr-only">Set catalog</h1> : <PageHeader eyebrow="" title={view === "sets" ? "Card sets" : view === "collection" ? "Collection" : secondaryDestinations.find((item) => item.key === view)?.label || "Collection"} description="" actions={collectionFirstRun ? null : view === "wishlist" ? <PrimaryButton onClick={() => setWantSearch({ open: true, query: "", notice: "", busy: false })}>Add a want</PrimaryButton> : <PrimaryButton onClick={() => setForm({ type: "collection", seed: { ...((view === "sets" ? setBrowserState.game : collectionGame) !== "all" ? { tcgGame: view === "sets" ? setBrowserState.game : collectionGame } : {}) } })}>Add item</PrimaryButton>} />}
    {view !== "collection" && !(view === "sets" && setBrowserState.selectedId) ? <div className="everyday-secondary-navigation"><button type="button" onClick={() => changeView("collection")}>Back to Collection</button><WorkspaceMoreMenu items={collectionMoreItems} active={view} onChange={chooseCollectionUtility} /></div> : null}
    {error ? <p className="compatibility-note" role="alert">{error}</p> : null}
    {view === "collection" ? <CollectionPortfolio
      key={portfolioScope}
      preferenceScope={portfolioScope}
      viewState={portfolioViewState}
      onViewStateChange={setPortfolioViewState}
      items={collectionPortfolioItems}
      visibleItems={collectionItems}
      query={query}
      onQueryChange={setQuery}
      conditionFilter={conditionFilter}
      externalFilterState={{game: collectionGame, condition: conditionFilter}}
      onRestoreExternalFilters={({game,condition}) => { setCollectionGame(game); setConditionFilter(condition); }}
      onOpenFilters={() => setFiltersOpen(true)}
      onClearFilters={() => { setQuery(""); setConditionFilter(""); setCollectionGame("all"); }}
      onOpenItem={setSelected}
      onOpenGroup={(group, opener) => { productOpenerRef.current = collectionNavigationPosition(opener); collectionNavigationRef.current = { kind: "product" }; setSelected(null); setSelectedProduct(group); setProductDetailTab("overview"); }}
      onAddItem={() => setForm({ type: "collection", seed: collectionGame !== "all" ? { tcgGame: collectionGame } : {} })}
      onScanCard={onScanCard}
      onSearchCard={onAddItem}
      resolveItemImage={resolveItemImage}
      moreActions={<WorkspaceMoreMenu items={collectionMoreItems} active={view} onChange={chooseCollectionUtility} />}
      gameFilters={<CollectionGameFilter value={collectionGame} onChange={setCollectionGame} />}
      filterSummary={collectionGame !== "all" ? <p className="collection-game-filter-note">The game filter changes the items shown below. Portfolio totals, rankings, history, and exports include all games in the selected portfolio.</p> : null}
      gameFiltered={collectionGame !== "all"}
      features={portfolioFeatures}
      onLockedFeature={onLockedFeature}
    /> : null}
    {view === "sets" ? <CollectionSets loadCatalog={loadGameSetCatalog} catalogGames={catalogGames} onPreviewMissingWishlist={lifecycleActions.previewWants} onAddMissingToWishlist={lifecycleActions.addWants} existingWishlistProducts={state.manualLifecycles.filter(record=>record.type==="wish")} preferenceScope={portfolioScope} onReviewCatalogMatch={reviewCatalogMatch} canMatchRecord={record => record.provenanceManaged !== true && (record._recordOrigin !== "legacy" || Boolean(onEditLegacyItem))} rows={setRows} viewState={setBrowserState} onViewStateChange={setSetBrowserState} onOpenSet={(row) => { setOpenerRef.current = row.id; setNavigationRef.current?.open({ setId: row.id }); }} onBack={() => setNavigationRef.current?.back()} onOpenItem={(item) => setNavigationRef.current?.open({ setId: setBrowserState.selectedId, itemId: String(item.id), origin: item._recordOrigin })} onAddItem={(row) => setForm({ type: "collection", seed: { setName: row.name, tcgGame: row.gameId === "unspecified" && row.gameName !== "Game not recorded" ? row.gameName : row.gameId } })} onAddCatalogItem={(row, product) => setForm({ type: "collection", draftScope: `set-catalog.${portfolioScope}.${row.key}.${setCatalogKey(product)}.${cardVersionOf(product) || "unrecorded"}.${product.graded === true ? "graded" : "raw"}`, seed: product.graded === true ? gradedCopySeed({...product,setName:row.name,tcgGame:row.gameId},{catalogProduct:true}) : createSetCatalogItemSeed(row, product) })} onAddManualItem={() => setForm({ type: "collection", seed: setBrowserState.game !== "all" ? { tcgGame: setBrowserState.game } : {} })} resolveItemImage={resolveItemImage} showValues={portfolioFeatures.value === true && !portfolioViewState.hidden} binderTools={<ManualLifecycles ownerSession={ownerSession} key="sets" types={["binder", "assignment", "setPlan"]} title="Binder organization & set coverage" />} /> : null}
    {view === "grading" ? <section><SectionHeader title="Grading" description="Recorded grading candidates and graded items only." />{grading.length ? <div className="everyday-record-list">{cardsFor(grading)}</div> : <EmptyState title="No grading records">Add grading company, grade, or a graded classification to an item.</EmptyState>}</section> : null}
    {view === "wishlist" ? <>
      {wantSearch.notice && !wantSearch.open ? <p className="everyday-wants-notice" role="status">{wantSearch.notice}</p> : null}
      <ManualLifecycles ownerSession={ownerSession} key={`wishlist-${wantTyping}`} startTyping={wantTyping > 0} types={["wish"]} title="Cards you want" />
      <section className="everyday-on-hold"><SectionHeader title="On hold" description="Cards you own and set aside with the purpose “Hold”." />{heldItems.length ? <div className="everyday-record-list">{cardsFor(heldItems)}</div> : <p className="everyday-on-hold__empty">Nothing on hold. Open a card in your collection and set its purpose to “Hold” to keep it here.</p>}</section>
      <BottomSheet open={wantSearch.open} title="Add a want" onClose={closeWantSearch} className="everyday-want-search">
        <p className="everyday-want-search__hint">Search for the card you're looking for, then tap it.</p>
        <Suspense fallback={<p role="status">Loading search…</p>}>
          <SmartCatalogSearchBox value={wantSearch.query} onChange={(query) => setWantSearch((current) => ({ ...current, query, notice: "" }))} onSelectSuggestion={addWantFromSearch} supabase={catalogClient} isSupabaseConfigured={Boolean(catalogClient)} mapRow={mapCatalogRow} localCatalogProducts={catalogProducts} inlineResults keepOpen autoFocus inputLabel="Card name" placeholder="Card name, set or number" maxSuggestions={8} emptyMessage="No matches yet. Try fewer words or the card number." />
        </Suspense>
        {wantSearch.notice ? <p className="everyday-want-search__error" role="alert">{wantSearch.notice}</p> : null}
        <QuietButton onClick={() => { closeWantSearch(); setWantTyping((count) => count + 1); }}>Type it in instead</QuietButton>
      </BottomSheet>
    </> : null}
    {view === "grading" && featureControls.grading !== false ? <ManualLifecycles ownerSession={ownerSession} key="grading" types={["grading"]} title="Grading journey" /> : null}
    {view === "unassigned" ? <section><SectionHeader title="Unassigned review" description="Give each existing physical record a purpose without duplicating it." />{unassigned.length ? <div className="everyday-record-list">{cardsFor(unassigned)}</div> : <EmptyState title="Every item has a purpose">There are no unassigned records to review.</EmptyState>}</section> : null}
    <BottomSheet open={filtersOpen} title="Filter collection" onClose={() => setFiltersOpen(false)}><SelectField label="Condition" value={conditionFilter} onChange={setConditionFilter} options={[{ value: "", label: "All conditions" }, ...[...new Set(allItems.map((item) => item.condition).filter(Boolean))]]} /><QuietButton onClick={() => { setConditionFilter(""); setFiltersOpen(false); }}>Clear Filter</QuietButton></BottomSheet>
  </main>;
}

// A sale whose cost nobody saved has no profit to show yet.
function saleProfitText(sale, state) {
  const { costKnown, effectiveProfit } = getSaleReportingProjection(sale, state);
  return costKnown ? money(effectiveProfit) : "Not known, no cost saved";
}

function BusinessDetail({ type, record, state, onBack, backLabel, onEdit, onDelete, onMoveToCollection, onRecordSale, onListItem, onOpenRelated, onAllocate, resolveItemImage }) {
  const purchase = type === "purchase";
  const lot = type === "lot";
  const inventory = type === "inventory";
  const sale = type === "sale";
  const expense = type === "expense";
  const linkedLots = purchase ? state.lots.filter((row) => row.purchaseId === record.id) : [];
  const linkedInventory = purchase ? state.inventory.filter((row) => row.purchaseId === record.id) : lot ? state.inventory.filter((row) => row.lotId === record.id) : [];
  const linkedSales = inventory ? state.sales.filter((row) => row.inventoryItemId === record.id) : [];
  const result = sale ? calculateSaleResults(record) : null;
  const saleReporting = sale ? getSaleReportingProjection(record, state) : null;
  const reconciliation = lot ? reconcileLotAllocations(record.totalLotCost, linkedInventory) : null;
  // #34: one status label and the next step that makes sense for this item.
  const inventoryStep = inventory ? inventoryStatusStep(record, availableInventoryQuantity(record, linkedSales)) : null;
  const summary = purchase ? [{ label: "Purchase cost", value: money(record.totalPurchaseCost), numeric: true }, { label: "Lots", value: linkedLots.length }, { label: "Inventory items", value: linkedInventory.length }, { label: "Date", value: dateLabel(record.purchaseDate) }]
    : lot ? [{ label: "Lot cost", value: money(reconciliation.totalCost), numeric: true }, { label: "Allocated", value: money(reconciliation.allocatedCost), numeric: true }, { label: "Unallocated", value: money(reconciliation.unallocatedCost), numeric: true }, { label: "Items", value: linkedInventory.length }]
      : inventory ? [{ label: "Quantity available", value: quantityLabel(availableInventoryQuantity(record, linkedSales)), helper: inventoryStep.next }, { label: "Available cost", value: money(acquisitionCost(record, linkedSales)), numeric: true }, { label: "Your price for each", value: money(projectedUnitValue(record)), numeric: true }, { label: "Sales", value: linkedSales.length }]
        : sale ? [{ label: "Sold for", value: money(record.grossSalePrice), numeric: true }, { label: "You kept", value: money(saleReporting?.effectiveNetProceeds ?? record.netProceeds ?? result.netProceeds), numeric: true }, { label: "Profit", value: saleReporting.costKnown ? money(saleReporting.effectiveProfit ?? record.realizedProfit ?? result.realizedProfit) : "Not known", helper: saleReporting.costKnown ? undefined : "No cost was saved for this sale.", numeric: saleReporting.costKnown }, { label: "Return on cost", value: roi(saleReporting ? saleReporting.effectiveRoi : record.realizedRoi ?? result.realizedRoi), numeric: true }]
          : expense ? [{ label: "Amount", value: money(record.amount), numeric: true }, { label: "Business estimate", value: `${number(record.businessPercentage)}%` }, { label: "Date", value: dateLabel(record.date) }, { label: "Receipt", value: <ExpenseReceipt reference={record.receiptReference} /> }]
            : [{ label: "Miles", value: `${number(record.miles)} mi`, numeric: true }, { label: "Date", value: dateLabel(record.date) }, { label: "Start", value: record.startLocation || "Not recorded" }, { label: "Destination", value: record.destination || "Not recorded" }];
  const details = purchase ? [{ label: "Source", value: record.source }, { label: "Original listing", value: record.originalListing }, { label: "Notes", value: record.notes }]
    : lot ? [{ label: "Allocation method", value: COST_ALLOCATION_METHODS.find((method) => method.value === record.allocationMethod)?.label || record.allocationMethod }, { label: "Reconciliation", value: reconciliation.reconciled ? "Reconciled" : reconciliation.warning }, { label: "Notes", value: record.notes }]
      : inventory ? itemDetailGroups(record).flatMap((group) => group.items)
        : sale ? [{ label: "Where it sold", value: record.salesChannel }, { label: "Sale date", value: dateLabel(record.saleDate) }, { label: "Quantity sold", value: record.quantitySold }, { label: "Selling fees", value: money(record.sellingFees) }, { label: "Shipping you paid", value: money(record.actualOutboundShipping) }, { label: "Packaging", value: money(record.packaging) }, { label: saleReporting?.hasReconciliation ? "What you paid, as first saved" : "What you paid", value: saleReporting.costKnown ? money(saleReporting.originalCogs ?? record.allocatedCostOfGoodsSold) : "Not recorded" }, ...(saleReporting?.hasReconciliation ? [{ label: "Cost change", value: money(saleReporting.cogsAdjustment) }, { label: "What you paid, after changes", value: money(saleReporting.effectiveCogs) }] : []), { label: "Notes", value: record.notes }]
          : expense ? [{ label: "Category", value: record.category }, { label: "Merchant", value: record.merchant }, { label: "Description", value: record.description }, { label: "Payment method", value: record.paymentMethod }, { label: "Related record", value: record.relatedRecordId }, { label: "Notes", value: record.notes }]
            : [{ label: "Purpose", value: record.purpose }, { label: "Related record", value: record.relatedRecordId }, { label: "Notes", value: record.notes }];
  const relatedRows = [...linkedLots.map((row) => ({ ...row, _type: "lot" })), ...linkedInventory.map((row) => ({ ...row, _type: "inventory" })), ...linkedSales.map((row) => ({ ...row, _type: "sale" }))];
  const typeLabel = { purchase: "Purchase", lot: "Purchase lot", inventory: "Inventory item", sale: "Sale", expense: "Expense", mileage: "Mileage" }[type];
  const canApplyAllocation = lot && !reconciliation.reconciled && record.allocationMethod !== "manual";
  const managedSale = sale && state.inventory.some((item) => item.id === record.inventoryItemId && item.provenanceManaged === true)
    && !["draft", "cancelled"].includes(String(record.status || "").toLowerCase());
  if (saleReporting?.returnApplications) details.push(
    { label: "Applied return refunds", value: money(saleReporting.additionalRefund) },
    { label: "Cost restored to Inventory", value: money(saleReporting.restoredCogs) },
    { label: "Original net proceeds", value: money(record.netProceeds ?? result.netProceeds) },
    { label: "Original realized profit", value: money(record.realizedProfit ?? result.realizedProfit) },
  );
  const managed = record.provenanceManaged === true || managedSale || Boolean(record.returnApplications?.length || record.returnSaleAllocation);
  const oldPageSale = sale && record._recordOrigin === "legacy";
  const primaryIsEdit = !inventory && !canApplyAllocation;
  return <RecordDetailPage eyebrow={typeLabel} title={sale ? record.title || record.itemName || `${recordTitle(state.inventory.find((item) => item.id === record.inventoryItemId) || record)} sale` : recordTitle(record)} status={lot ? reconciliation.reconciled ? "Reconciled" : "Needs allocation" : inventory ? inventoryStep.label : record.status || "Recorded"} statusTone={lot && !reconciliation.reconciled ? "warning" : "neutral"} image={resolveItemImage(record)} imageProduct={inventory ? record : null} identity={inventory ? [record.productClassification, record.setName, record.cardNumber].filter(Boolean).join(" · ") : record.source || record.salesChannel || record.merchant || record.purpose || "Business record"} summary={summary} primaryAction={inventory ? <PrimaryButton disabled={!inventoryStep.canSell} onClick={() => onRecordSale(record)}>Record sale</PrimaryButton> : managed || oldPageSale ? null : canApplyAllocation ? <PrimaryButton onClick={() => onAllocate(record, record.allocationMethod)}>Apply Allocation</PrimaryButton> : <PrimaryButton onClick={() => onEdit(type, record)}>Edit</PrimaryButton>} secondaryActions={managed || oldPageSale ? null : <>{inventory ? <QuietButton onClick={() => onMoveToCollection(record)}>Move to Collection</QuietButton> : null}{inventory && onListItem && record._recordOrigin === "legacy" && inventoryStep.canSell ? <QuietButton onClick={() => onListItem(record)}>Make a listing</QuietButton> : null}{!primaryIsEdit && onEdit ? <QuietButton onClick={() => onEdit(type, record)}>Edit</QuietButton> : null}{record._recordOrigin !== "legacy" ? <QuietButton className="ops-button--danger" onClick={() => onDelete(type, record)}>Delete</QuietButton> : null}</>} sections={inventory ? itemDetailSections(record) : [{ title: "Details", description: oldPageSale ? "Saved on the older sales page. It counts in your totals; to change it, open it there." : managed ? "Original acquisition and applied sale/return history are protected from generic editing and deletion." : "", children: <DetailList items={details} /> }]} timeline={[record.updatedAt ? { id: "updated", title: "Record updated", date: dateLabel(record.updatedAt) } : null, record.createdAt ? { id: "created", title: "Record created", date: dateLabel(record.createdAt) } : null].filter(Boolean)} related={relatedRows.length ? <div className="related-record-list">{relatedRows.map((row) => <QuietButton key={`${row._type}-${row.id}`} onClick={() => onOpenRelated(row._type, row)}>{recordTitle(row)}</QuietButton>)}</div> : null} backLabel={backLabel} onBack={onBack} />;
}

export function BusinessWorkspace({ items = [], purchases = [], sales = [], expenses = [], mileage = [], initialView = "overview", initialMoneyView = "expenses", onViewChange, onMoneyViewChange, onMoveToCollection, onEditLegacyInventory, onSaveLegacyItem, onUpdateLegacyInventoryStorage, onAddInventory, onListItem, onOpenSell, formRequest = null, onFormRequestHandled, ownerSession, experiencePresentation, resolveItemImage = recordImage }) {
  const presentation = experiencePresentation || resolveExperiencePresentation();
  const showOperationalTools = presentation.showBusinessTools || presentation.showAdminTools;
  const workspaceTitle = showOperationalTools ? presentation.isStore ? "Store" : "Business" : "Sell or trade";
  const moneyTabsId = useId();
  const repository = useBusinessRepository();
  const { state, error, saveRecord, removeRecord, allocateLot, saveStorage, confirmation } = repository;
  const [view, setView] = useState(initialView);
  const [moneyView, setMoneyViewState] = useState(initialMoneyView);
  const setMoneyView = (next) => {
    setMoneyViewState(next);
    onMoneyViewChange?.(next);
  };
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(null);
  const [inventoryBrowseState, setInventoryBrowseState] = useState({});
  const [saleReceipt, setSaleReceipt] = useState(null);
  const [saleFilters, setSaleFilters] = useState({ query: "", status: "all", from: "", to: "" });
  const [previousView, setPreviousView] = useState(initialView);
  if (previousView !== initialView) {
    setPreviousView(initialView);
    setView(initialView);
    setSelected(null);
    setForm(null);
  }
  // Dec 13 2026 (seller review): the + button opens the form itself, over the page it belongs to.
  const [handledRequest, setHandledRequest] = useState("");
  if (formRequest?.id && handledRequest !== formRequest.id) {
    setHandledRequest(formRequest.id);
    setSelected(null);
    setForm({ type: formRequest.type, seed: formRequest.seed || {} });
  }
  const requestId = formRequest?.id || "";
  const tellRequestHandled = useEffectEvent(() => { if (requestId) onFormRequestHandled?.(requestId); });
  useEffect(() => { tellRequestHandled(); }, [requestId]);
  const [previousMoneyView, setPreviousMoneyView] = useState(initialMoneyView);
  if (previousMoneyView !== initialMoneyView) {
    setPreviousMoneyView(initialMoneyView);
    setMoneyViewState(initialMoneyView);
  }
  const allPurchases = useMemo(() => mergeRecords(state.purchases, purchases), [purchases, state.purchases]);
  const everyItem = useMemo(() => mergeRecords(state.inventory, items), [items, state.inventory]);
  const allInventory = useMemo(() => everyItem.filter((item) => inferOwnedItemPurpose(item) === OWNED_ITEM_PURPOSES.FOR_RESALE), [everyItem]);
  // Dec 13 2026 (seller review): sales saved on the old Business page count here too, with their item's name.
  const allSales = useMemo(() => mergeRecords(state.sales, sales).map(saleForDisplay), [sales, state.sales]);
  const itemsById = useMemo(() => new Map(everyItem.map((item) => [String(item.id), item])), [everyItem]);
  const saleName = (sale) => saleItemName(sale, (id) => itemsById.get(String(id)));
  const salesWithoutCost = useMemo(() => salesToReviewCost(allSales, everyItem), [allSales, everyItem]);
  const addSaleCost = (sale, cost) => saveRecord("sales", saleWithCost(sale, cost), "Sale cost added");
  const browseAvailable = useCallback(row => availableInventoryQuantity(row, allSales), [allSales]);
  const browseCost = useCallback(row => acquisitionCost(row, allSales), [allSales]);
  const visibleSales = useMemo(() => filterSalesHistory(allSales, saleFilters, allInventory), [allSales, saleFilters, allInventory]);
  const allExpenses = useMemo(() => mergeRecords(state.expenses, expenses), [expenses, state.expenses]);
  const allMileage = useMemo(() => mergeRecords(state.mileage, mileage), [mileage, state.mileage]);
  const businessDestinations = [{ key: "purchases", label: "Purchases", detail: "Owner-reviewed drafts and receiving" }, { key: "inventory", label: "Inventory", detail: "Items for resale" }, { key: "sales", label: "Sales", detail: "Proceeds and profit" }, { key: "money", label: "Money", detail: "Expenses and records" }, { key: "compliance", label: "Compliance", detail: "Registration, taxes, licenses, deadlines" }];
  // Items for sale and sales live under Sell, so Business lists only its own pages.
  const primaryDestinations = showOperationalTools ? businessDestinations.filter((destination) => !onOpenSell || !["inventory", "sales"].includes(destination.key)) : [
    { key: "inventory", label: "Items for sale", detail: "The collection items you choose to sell" },
    { key: "sales", label: "Sales", detail: "Keep a record of your sales" },
  ];
  const savedRecordDestinations = showOperationalTools ? [] : businessDestinations.filter((destination) => (
    destination.key === "purchases" && allPurchases.length > 0
  ) || (
    destination.key === "money" && (allExpenses.length > 0 || allMileage.length > 0)
  ));
  const moneyTabs = [{ key: "expenses", label: "Expenses" }, { key: "mileage", label: "Mileage" }, { key: "reports", label: "Reports" }];
  const changeView = (next) => { setSelected(null); setView(next); onViewChange?.(next); };
  const findRecord = (type, record) => {
    const map = { purchase: allPurchases, lot: state.lots, inventory: allInventory, sale: allSales, expense: allExpenses, mileage: allMileage };
    return map[type]?.find((row) => row.id === record.id) || record;
  };
  const openDetail = (type, record) => setSelected({ type, record: findRecord(type, record) });
  const managedSale = (type, record) => type === "sale" && state.inventory.some((item) => item.id === record.inventoryItemId && item.provenanceManaged === true)
    && !["draft", "cancelled"].includes(String(record.status || "").trim().toLowerCase());
  const editRecord = (type, record) => {
    if (record.provenanceManaged === true || managedSale(type, record)) return;
    if (type === "inventory" && record._recordOrigin === "legacy") { if (onSaveLegacyItem) setForm({ type: "quick-edit", seed: record }); else onEditLegacyInventory?.(record); return; }
    if (type === "sale" && record._recordOrigin === "legacy") return;
    setForm({ type: type === "purchase" ? "purchase" : type, seed: record });
  };
  const deleteRecord = async (type, record) => { const collection = { purchase: "purchases", lot: "lots", inventory: "inventory", sale: "sales", expense: "expenses", mileage: "mileage" }[type]; if (record._recordOrigin === "legacy" || record.provenanceManaged === true || managedSale(type, record)) return; if (await removeRecord(collection, record)) setSelected(null); };
  const moveToCollection = (record) => {
    if (record.provenanceManaged === true) return;
    if (record._recordOrigin === "repository") saveRecord("inventory", changeOwnedItemPurpose(record, OWNED_ITEM_PURPOSES.PERSONAL_COLLECTION, { changedBy: "owner", reason: "Moved from Business to Collection" }), "Item moved to Collection");
    else onMoveToCollection?.(record);
    setSelected(null);
  };
  const updateStorage = async changes => {
    const updatedKeys=[], failures=[];
    const repositoryChanges=changes.filter(row=>row.origin!=="legacy"),legacyChanges=changes.filter(row=>row.origin==="legacy");
    if(repositoryChanges.length)try{updatedKeys.push(...await saveStorage(repositoryChanges));}catch(failure){failures.push({message:failure.message});}
    if(legacyChanges.length&&onUpdateLegacyInventoryStorage)try{const result=await onUpdateLegacyInventoryStorage({changes:legacyChanges.map(({id,previousStorageLocation,storageLocation})=>({id,previousStorageLocation,storageLocation}))});updatedKeys.push(...(result?.updatedIds||[]).map(id=>"legacy:"+id));failures.push(...(result?.failures||[]));}catch(failure){failures.push({message:failure.message});}
    return {updatedKeys,failures};
  };
  const formState = useMemo(() => ({ ...state, purchases: allPurchases, inventory: allInventory, sales: allSales, expenses: allExpenses, mileage: allMileage }), [allExpenses, allInventory, allMileage, allPurchases, allSales, state]);
  const openAddInventory = () => (onAddInventory ? onAddInventory() : setForm({ type: "inventory", seed: {} }));
  if (form?.type === "quick-edit") return <SellItemEditor key={form.seed.id} item={form.seed} inventory={allInventory} soldCount={soldQuantityForInventory(form.seed.id, allSales)} onSave={onSaveLegacyItem} onCancel={() => setForm(null)} onMoreDetails={onEditLegacyInventory ? (item) => { setForm(null); onEditLegacyInventory(item); } : null} />;
  if (form) return <RecordForm key={`${form.type}-${form.seed?.id || "new"}`} type={form.type} seed={form.seed} state={formState} onSave={async (collection,record,message,options={})=>{const saved=await saveRecord(collection,record,message);if(saved&&collection==="sales"){setSaleReceipt({sale:saved,count:options.count||1});if(!options.addAnother)changeView("sales");}return saved;}} onCancel={({ saved = 0 } = {}) => { setForm(null); if (saved && form.type === "sale") changeView("sales"); }} onAddInventory={() => { setForm(null); openAddInventory(); }} />;
  if (selected) return <div className="manual-lifecycle-detail">{confirmation}<BusinessDetail resolveItemImage={resolveItemImage} type={selected.type} record={findRecord(selected.type, selected.record)} state={formState} backLabel={`Back to ${view === "inventory" ? "Inventory" : view === "sales" ? "Sales" : view.replaceAll("_", " ")}`} onBack={() => setSelected(null)} onEdit={selected.type === "inventory" && selected.record._recordOrigin === "legacy" && !onEditLegacyInventory && !onSaveLegacyItem ? null : editRecord} onListItem={onListItem} onDelete={deleteRecord} onMoveToCollection={moveToCollection} onRecordSale={record => setForm({ type: "sale", seed: { inventoryItemId: record.id } })} onOpenRelated={openDetail} onAllocate={allocateLot} />{selected.record._recordOrigin !== "legacy" && selected.type === "inventory" ? <><ManualLifecycles ownerSession={ownerSession} key={selected.record.id} types={["processing", "listing"]} title="Prepare, store & list" itemId={selected.record.id} /><InventoryLabelPreview item={findRecord(selected.type, selected.record)} state={state} /></> : null}{selected.record._recordOrigin !== "legacy" && selected.type === "sale" ? <ManualLifecycles ownerSession={ownerSession} key={selected.record.id} types={["shipment", "saleReturn"]} title="Fulfillment & returns" saleId={selected.record.id} /> : null}{selected.record._recordOrigin !== "legacy" && selected.type === "purchase" ? <ManualLifecycles key={`${selected.record.id}-returns`} types={["purchaseReturn"]} title="Returns to the seller" purchaseId={selected.record.id} ownerSession={ownerSession} /> : null}</div>;
  if (view === "compliance") return <BusinessCompliancePage onBack={() => changeView("overview")} />;
  const purchaseCost = allPurchases.reduce((sum, row) => sum + number(row.totalPurchaseCost), 0);
  const inventoryCost = allInventory.reduce((sum, row) => sum + number(acquisitionCost(row, allSales)), 0);
  // F14: per-unit midpoint × remaining units; explicit $0 estimates count, and
  // the total says how many items have no estimate yet.
  const soldFor = (row) => soldQuantityForInventory(row.id, allSales);
  const projectedResale = projectedResaleTotal(allInventory, soldFor);
  const unitsOnHand = unitsOnHandTotal(allInventory, soldFor);
  const completedSales = allSales.filter((row) => String(row.status || "").trim().toLowerCase() === "completed");
  const grossSales = completedSales.reduce((sum, row) => sum + number(row.grossSalePrice), 0);
  const completedSaleReporting = completedSales.map((row) => getSaleReportingProjection(row, formState));
  // Dec 13 2026: a sale with no known cost has no profit yet. It is left out of the total and the page says so.
  const unknownCostSales = completedSaleReporting.filter((row) => !row.costKnown).length;
  const realizedProfit = completedSaleReporting.reduce((sum, row) => sum + (row.costKnown ? row.effectiveProfit : 0), 0);
  const profitTile = { label: "Profit", value: unknownCostSales && unknownCostSales === completedSales.length ? "Not known" : money(realizedProfit) };
  const realizedCogsAdjustment = completedSaleReporting.reduce((sum, row) => sum + row.cogsAdjustment, 0);
  const months = view === "money" && moneyView === "reports" ? profitByMonth({ sales: allSales, expenses: allExpenses, state: formState }) : [];
  const unallocatedLots = state.lots.map((lot) => ({ lot, reconciliation: reconcileLotAllocations(lot.totalLotCost, state.inventory.filter((item) => item.lotId === lot.id)) })).filter((row) => !row.reconciliation.reconciled);
  const missingInventoryCost = allInventory.filter((row) => acquisitionCost(row, allSales) == null);
  // #32 (Nov 29 2026): profit can only count recorded costs, so say when some are missing.
  const profitNotice = profitCostNotice({ lotsNeedingSplit: unallocatedLots.length, salesMissingCost: view === "sales" ? Math.max(0, unknownCostSales - salesWithoutCost.length) : unknownCostSales });
  // Sales lists the ones that can be fixed just above the notice, so there only lots still need the button.
  const canReviewCosts = unallocatedLots.length > 0 || view !== "sales";
  const reviewCosts = () => { if (unknownCostSales && view !== "sales") changeView("sales"); else if (showOperationalTools) { setMoneyView("reconciliation"); changeView("money"); } else changeView("inventory"); };
  const profitNoticeBlock = profitNotice ? <p className="everyday-profit-notice" role="note" data-profit-cost-notice="true">{profitNotice} {canReviewCosts ? <QuietButton onClick={reviewCosts}>Review costs</QuietButton> : null}</p> : null;
  const draftSales = allSales.filter((row) => String(row.status || "").trim().toLowerCase() === "draft");
  const missingReceipts = allExpenses.filter((row) => !row.receiptReference);
  const businessAttention = [
    { label: "Lots needing allocation", count: unallocatedLots.length, view: "purchases" },
    { label: "Inventory missing cost", count: missingInventoryCost.length, view: "inventory" },
    { label: "Sales drafts", count: draftSales.length, view: "sales" },
    { label: "Expenses missing receipts", count: missingReceipts.length, view: "money", moneyView: "expenses" },
  ].filter((row) => row.count > 0 && (showOperationalTools || row.view === "sales"));
  const recordCard = (type, facts) => (record) => <RecordListCard key={record.id} resolveItemImage={type === "sale" ? (row) => resolveItemImage(itemsById.get(String(row.inventoryItemId)) || row) : resolveItemImage} record={type === "sale" ? { ...record, title: saleName(record) } : record} eyebrow={{ purchase: "Purchase", lot: "Purchase lot", inventory: record.productClassification || "Inventory", sale: record.salesChannel || "Sale", expense: record.category || "Expense", mileage: "Mileage" }[type]} status={type === "lot" ? reconcileLotAllocations(record.totalLotCost, state.inventory.filter((item) => item.lotId === record.id)).reconciled ? "Reconciled" : "Needs allocation" : record.status || "Recorded"} statusTone={type === "lot" && !reconcileLotAllocations(record.totalLotCost, state.inventory.filter((item) => item.lotId === record.id)).reconciled ? "warning" : "neutral"} facts={facts(record)} onOpen={(row) => openDetail(type, row)} />;
  const recordCards = (type, records, facts) => <RevealMoreList key={type} records={records} label={{ purchase: "purchases", lot: "lots", sale: "sales", expense: "expenses", mileage: "trips" }[type]}>{(rows) => rows.map(recordCard(type, facts))}</RevealMoreList>;
  return <main className={`everyday-workspace everyday-business-records${view === "inventory" ? " business-inventory-view" : ""}`} data-testid="business-workspace">
    <PageHeader
      eyebrow={["inventory", "sales"].includes(view) ? "Sell" : showOperationalTools ? "Business" : "From your collection"}
      title={view === "overview" ? workspaceTitle : primaryDestinations.find((item) => item.key === view)?.label || businessDestinations.find((item) => item.key === view)?.label || workspaceTitle}
      description={view === "overview"
        ? showOperationalTools ? "From a good find to a completed sale. Your records, in one place." : "Keep track of the items you sell and your completed sales."
        : view === "inventory"
          ? "Stock, costs, and where to find it."
          : view === "sales" ? "Your completed sales and unfinished drafts. A draft doesn't change your stock." : ""}
      actions={view === "inventory"
        // Nov 28 2026 (simpler app): an empty inventory shows its own Add inventory, so the header waits.
        ? <>{allInventory.length ? <PrimaryButton onClick={openAddInventory}>Add inventory</PrimaryButton> : null}{onAddInventory && showOperationalTools ? <QuietButton onClick={() => setForm({ type: "inventory", seed: {} })}>Add with purchase details</QuietButton> : null}</>
        : view === "sales" ? <PrimaryButton onClick={() => setForm({ type: "sale", seed: {} })}>Record sale</PrimaryButton> : null}
    />
    {view === "overview" ? <><nav className="business-destination-grid" aria-label={showOperationalTools ? "Business destinations" : "Selling destinations"}>{primaryDestinations.map((item, index) => <button key={item.key} type="button" onClick={() => changeView(item.key)}><span className="business-destination-icon" aria-hidden="true"><AppNavIcon kind={({ purchases: "clipboard", inventory: "inventory", sales: "sell", money: "business", compliance: "admin" })[item.key]} /></span><span className="business-destination-copy"><strong>{item.label}</strong><span>{item.detail}</span></span><span className="business-destination-arrow" aria-hidden="true">↗</span>{showOperationalTools && !onOpenSell && index < 3 ? <small className="business-destination-step"><span className="business-destination-index" aria-hidden="true">0{index + 1}</span>{["Receive & record", "Prepare & organize", "Sell & track"][index]}</small> : null}</button>)}</nav>{showOperationalTools && onOpenSell ? <p className="business-sell-pointer">Your items for sale and your sales are under Sell. <QuietButton onClick={onOpenSell}>Open Sell</QuietButton></p> : null}{savedRecordDestinations.length ? <div className="everyday-secondary-navigation"><WorkspaceMoreMenu label="More saved records" items={savedRecordDestinations} active={view} onChange={changeView} /></div> : null}{businessAttention.length ? <section className="business-attention-section"><SectionHeader title="Needs Attention" /><div className="business-attention-list">{businessAttention.map((item) => <button key={item.label} type="button" onClick={() => { if (item.moneyView) setMoneyView(item.moneyView); changeView(item.view); }}><span>{item.label}</span><strong>{item.count}</strong><span aria-hidden="true">›</span></button>)}</div></section> : null}</> : ["inventory", "sales"].includes(view) && onOpenSell ? <button type="button" className="everyday-back-button" onClick={onOpenSell}>Back to Sell</button> : <button type="button" className="everyday-back-button" onClick={() => changeView("overview")}>Back to {workspaceTitle}</button>}
    {error ? <p className="compatibility-note" role="alert">{error}</p> : null}
    {view === "purchases" ? <><section className="everyday-action-section"><SectionHeader title="Purchases" description="Acquisitions, lots, and cost allocation." actions={<PrimaryButton onClick={() => setForm({ type: "purchase", seed: {} })}>Record Purchase</PrimaryButton>} /></section>{unallocatedLots.length ? <section className="everyday-attention"><SectionHeader title="Needs attention" description={`${unallocatedLots.length} purchase lot${unallocatedLots.length === 1 ? " has" : "s have"} unreconciled cost.`} actions={<PrimaryButton onClick={() => openDetail("lot", unallocatedLots[0].lot)}>Review Allocation</PrimaryButton>} /></section> : null}<MetricRow items={[{ label: "Purchases", value: allPurchases.length }, { label: "Capital recorded", value: money(purchaseCost), numeric: true }, { label: "Purchase lots", value: state.lots.length }, { label: "Unallocated lots", value: unallocatedLots.length, tone: unallocatedLots.length ? "warning" : "neutral" }]} /><section><SectionHeader title="Recent purchases" description="Open a purchase to process its lots and related inventory." />{allPurchases.length ? recordCards("purchase", allPurchases, (row) => [{ label: "Cost", value: money(row.totalPurchaseCost) }, { label: "Date", value: dateLabel(row.purchaseDate) }, { label: "Source", value: row.source || "Not recorded" }]) : <EmptyState title="No purchases recorded" action={<PrimaryButton onClick={() => setForm({ type: "purchase", seed: {} })}>Record Purchase</PrimaryButton>}>Record a real acquisition when inventory is purchased.</EmptyState>}</section><section><SectionHeader title="Lot processing" description="Split purchases and reconcile cost without changing the original purchase." actions={<QuietButton onClick={() => setForm({ type: "lot", seed: {} })}>Create Lot</QuietButton>} />{state.lots.length ? recordCards("lot", state.lots, (row) => { const result = reconcileLotAllocations(row.totalLotCost, state.inventory.filter((item) => item.lotId === row.id)); return [{ label: "Lot cost", value: money(result.totalCost) }, { label: "Allocated", value: money(result.allocatedCost) }, { label: "Unallocated", value: money(result.unallocatedCost) }]; }) : <EmptyState title="No purchase lots">Create a lot only when a purchase must be split into multiple inventory records.</EmptyState>}</section></> : null}
    {view === "inventory" ? <InventoryBrowser viewState={inventoryBrowseState} onViewStateChange={setInventoryBrowseState} onUpdateStorage={updateStorage} canUpdateStorage={row=>row.provenanceManaged!==true&&(row._recordOrigin!=="legacy"||Boolean(onUpdateLegacyInventoryStorage))} records={allInventory} available={browseAvailable} cost={browseCost} onOpen={row => openDetail("inventory", row)} onAdd={openAddInventory} resolveItemImage={resolveItemImage} totals={<details className="business-inventory-totals"><summary><span>All inventory totals</span><span>{allInventory.length} purchase records</span></summary><div role="group" aria-label="All inventory totals"><p className="business-inventory-filter-help">Availability uses the quantity remaining after recorded sales and inspected returns. Filters do not change these totals.</p><MetricRow items={[{ label: "Purchase records", value: allInventory.length }, { label: "Units on hand", value: unitsOnHand.missing ? unitsOnHand.total + ' (+' + unitsOnHand.missing + ' without a saved quantity)' : unitsOnHand.total }, { label: "Recorded cost", value: money(inventoryCost), numeric: true }, { label: "Projected resale", value: projectedResale.hasEstimates ? money(projectedResale.total) : "Not enough data", helper: projectedResaleTotalNote(projectedResale), numeric: true }]} /></div></details>} /> : null}
    {view === "sales" ? <>{saleReceipt?<SaleSavedReceipt sale={saleReceipt.sale} count={saleReceipt.count} onAnother={()=>{setSaleReceipt(null);setForm({type:"sale",seed:{saleDate:saleReceipt.sale.saleDate,salesChannel:saleReceipt.sale.salesChannel}});}} item={itemsById.get(String(saleReceipt.sale.inventoryItemId))} remaining={(()=>{const row=itemsById.get(String(saleReceipt.sale.inventoryItemId));return row?browseAvailable(row):null;})()} onOpen={sale=>{openDetail('sale',sale);setSaleReceipt(null);}} onDismiss={()=>setSaleReceipt(null)}/>:null}
      {/* Nov 28 2026 (simpler app): the money totals wait for the first completed sale. */}
      {completedSales.length ? <details className="precise-section sales-summary"><summary><span><strong>Sales totals</strong><small>{completedSales.length} completed · sold for</small></span><span className="precise-section__count">{money(grossSales)}</span></summary><div className="precise-section__body"><MetricRow items={[{ label: "Completed sales", value: completedSales.length }, { label: "Sold for", value: money(grossSales) }, profitTile, ...(realizedCogsAdjustment ? [{ label: "Cost adjustments", value: money(realizedCogsAdjustment) }] : [])]} /><p>Drafts never remove inventory. Confirmed reconciliations adjust reporting without changing original sale records.</p></div></details> : null}
      <SaleCostReview rows={salesWithoutCost} nameFor={saleName} dateFor={(sale) => dateLabel(sale.saleDate)} onSave={addSaleCost} />
      {completedSales.length ? profitNoticeBlock : null}
      {draftSales.length ? <details className="everyday-attention"><summary>{draftSales.length} sale draft{draftSales.length === 1 ? "" : "s"} to review</summary><div className="inventory-lots">{draftSales.map(row => <QuietButton key={row.id} onClick={() => openDetail("sale", row)}>{saleName(row)} · {dateLabel(row.saleDate)} · Qty {row.quantitySold}</QuietButton>)}</div></details> : null}
      <section><SectionHeader title="Sales history" description={completedSales.length ? "Search your saved sales. Totals above include all completed sales." : "Search your saved sales."} />
      <div className="sales-history-filters"><SearchField label="Search sales" value={saleFilters.query} onChange={query => setSaleFilters(current => ({ ...current, query }))} placeholder="Item or where it sold" /></div>
      <details className="precise-section"><summary><span><strong>Filter sales</strong><small>{[saleFilters.status !== "all" ? saleFilters.status : "All statuses", saleFilters.from ? "From " + saleFilters.from : "", saleFilters.to ? "Through " + saleFilters.to : ""].filter(Boolean).join(" · ")}</small></span><span className="precise-section__count">{[saleFilters.status !== 'all', Boolean(saleFilters.from), Boolean(saleFilters.to)].filter(Boolean).length ? 'Filters active' : 'All sales'}</span></summary><div className="sales-history-filters precise-section__body"><SelectField label="Sale status" value={saleFilters.status} onChange={status => setSaleFilters(current => ({ ...current, status }))} options={[{ value: "all", label: "All statuses" }, ...SALE_STATUSES.map(label => ({ value: label.toLowerCase(), label }))]} /><TextField label="From date" type="date" value={saleFilters.from} onChange={from => setSaleFilters(current => ({ ...current, from }))} /><TextField label="Through date" type="date" value={saleFilters.to} onChange={to => setSaleFilters(current => ({ ...current, to }))} /></div></details>
      <p role="status">{visibleSales.length} of {allSales.length} sales shown</p>{Object.values(saleFilters).some(value => value && value !== "all") ? <QuietButton onClick={() => setSaleFilters({ query: "", status: "all", from: "", to: "" })}>Clear sales filters</QuietButton> : null}
      {visibleSales.length ? recordCards("sale", visibleSales, row => [{ label: "Date", value: dateLabel(row.saleDate) }, { label: "Quantity", value: row.quantitySold }, { label: "Sold for", value: money(row.grossSalePrice) }, { label: "Profit", value: saleProfitText(row, formState) }]) : <EmptyState title={allSales.length ? "No matching sales" : "No sales recorded"}>{allSales.length ? "Try another search, date range or status. Your saved sales are unchanged." : "Record a sale when an item sells."}</EmptyState>}</section>
    </> : null}
    {view === "money" ? <><div className="everyday-money-navigation"><WorkspaceTabs id={moneyTabsId} label="Money sections" tabs={moneyTabs} active={moneyView} onChange={setMoneyView} /><WorkspaceMoreMenu label="More" items={[{ key: "reconciliation", label: "Reconciliation" }]} active={moneyView} onChange={setMoneyView} /></div><WorkspaceTabPanel id={moneyTabsId} value="expenses" active={moneyView}><section className="everyday-action-section"><SectionHeader title="Expenses" description="Business records and bookkeeping estimates, not tax conclusions." actions={<PrimaryButton onClick={() => setForm({ type: "expense", seed: {} })}>Add Expense</PrimaryButton>} /></section>{missingReceipts.length ? <section className="everyday-attention"><SectionHeader title="Needs attention" description={`${missingReceipts.length} expense${missingReceipts.length === 1 ? " is" : "s are"} missing a receipt reference.`} actions={<PrimaryButton onClick={() => openDetail("expense", missingReceipts[0])}>Review Expense</PrimaryButton>} /></section> : null}<MetricRow items={[{ label: "Expenses", value: allExpenses.length }, { label: "Recorded amount", value: money(allExpenses.reduce((sum, row) => sum + number(row.amount), 0)), numeric: true }, { label: "Missing receipts", value: missingReceipts.length }]} /><section><SectionHeader title="Recent expenses" />{allExpenses.length ? recordCards("expense", allExpenses, (row) => [{ label: "Amount", value: money(row.amount) }, { label: "Merchant", value: row.merchant || "Not recorded" }, { label: "Date", value: dateLabel(row.date) }]) : <EmptyState title="No expenses recorded" action={<PrimaryButton onClick={() => setForm({ type: "expense", seed: {} })}>Add Expense</PrimaryButton>}>Add actual business expenses and receipt references.</EmptyState>}</section></WorkspaceTabPanel><WorkspaceTabPanel id={moneyTabsId} value="mileage" active={moneyView}><section className="everyday-action-section"><SectionHeader title="Mileage" description="Factual trip records for bookkeeping review." actions={<PrimaryButton onClick={() => setForm({ type: "mileage", seed: {} })}>Add Mileage</PrimaryButton>} /></section><MetricRow items={[{ label: "Trips", value: allMileage.length }, { label: "Recorded miles", value: `${allMileage.reduce((sum, row) => sum + number(row.miles), 0).toFixed(1)} mi`, numeric: true }]} /><section><SectionHeader title="Recent trips" />{allMileage.length ? recordCards("mileage", allMileage, (row) => [{ label: "Miles", value: `${number(row.miles)} mi` }, { label: "Date", value: dateLabel(row.date) }, { label: "Destination", value: row.destination || "Not recorded" }]) : <EmptyState title="No mileage recorded" action={<PrimaryButton onClick={() => setForm({ type: "mileage", seed: {} })}>Add Mileage</PrimaryButton>}>Record sourcing, pickup, delivery, or other business trips.</EmptyState>}</section></WorkspaceTabPanel><WorkspaceTabPanel id={moneyTabsId} value="reports" active={moneyView}><section className="everyday-action-section"><SectionHeader title="Reports" description="All-time totals, from your completed sales and saved expenses." /></section><MetricRow items={[{ label: "Cost of stock on hand", value: money(inventoryCost) }, { label: "Sold for", value: money(grossSales) }, profitTile, { label: "Expenses", value: money(allExpenses.reduce((sum, row) => sum + number(row.amount), 0)) }]} />{profitNoticeBlock}<MonthlyProfit months={months} /><BoothStatement state={state} /></WorkspaceTabPanel>{moneyView === "reconciliation" ? <section className="everyday-money-region" role="region" aria-label="Reconciliation" tabIndex={0}><section className="everyday-action-section"><SectionHeader title="Reconciliation" description="Resolve cost and receipt gaps before relying on reports." /></section>{unallocatedLots.length || missingInventoryCost.length || missingReceipts.length ? <div className="reconciliation-list">{unallocatedLots.map(({ lot }) => <RecordCard key={lot.id}><h3>{lot.title}</h3><p>Lot allocation does not reconcile.</p><PrimaryButton onClick={() => openDetail("lot", lot)}>Review Lot</PrimaryButton></RecordCard>)}{missingInventoryCost.length ? <RevealMoreList records={missingInventoryCost} label="items with no cost">{(rows) => rows.map((row) => <RecordCard key={row.id}><h3>{recordTitle(row)}</h3><p>Inventory cost is missing.</p><PrimaryButton onClick={() => openDetail("inventory", row)}>Review Item</PrimaryButton></RecordCard>)}</RevealMoreList> : null}{missingReceipts.map((row) => <RecordCard key={row.id}><h3>{recordTitle(row)}</h3><p>Receipt reference is missing.</p><PrimaryButton onClick={() => openDetail("expense", row)}>Review Expense</PrimaryButton></RecordCard>)}</div> : <EmptyState title="Nothing to reconcile">Recorded lot allocations, inventory costs, and receipt references reconcile.</EmptyState>}</section> : null}</> : null}
  </main>;
}
