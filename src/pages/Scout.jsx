import { PrivateStorageImage } from "../components/PrivateReceipt.jsx";
import { safeExternalWebUrl } from "../utils/externalLink.mjs";
import ListSkeleton from "../components/ListSkeleton";
import ExternalWebLink from "../components/ExternalWebLink.jsx";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import NationwideLocationPicker from '../components/NationwideLocationPicker.jsx';
import { useNearbyPreference } from '../utils/nearbyPreference.mjs';
import { locationScopeMatch } from '../utils/nationwideLocation.mjs';
import { ExperiencePresentationContext } from "../utils/experiencePresentationContext";
import {
  getStores,
  createStore,
  updateStore,

  getReports,
  createReport,
  updateReport,
  deleteReport,
  getTrackedItems,
  createTrackedItem,
  updateTrackedItem,
  deleteTrackedItem,
  searchBestBuyProducts as searchBestBuyProductsApi,
  getBestBuyAvailability as getBestBuyAvailabilityApi,
} from "../api";
import SmartCatalogSearchBox from "../components/SmartCatalogSearchBox";
import OverflowMenu from "../components/OverflowMenu";
import ScoutTileMap from "../components/ScoutTileMap";
import RestockReportBrowser from "../components/RestockReportBrowser.jsx";
import CommunityRestockFeed from "../components/CommunityRestockFeed.jsx";
import RestockReportDetails from "../components/RestockReportDetails.jsx";
import StoreObservationSummary from "../components/StoreObservationSummary.jsx";
import ScoutDeleteReportDialog from "../components/ScoutDeleteReportDialog.jsx";
import { createRestockDetailsHistory } from "../utils/restockDetailsHistory.mjs";
import { restockReportObservedLabel, restockReportObservedTimestamp, restockReportStockGroup, restockReportStockLabel, restockReportTrustLabel } from "../utils/restockFeedPresentation.mjs";
import { hasVerifiedScoutReportStatus } from "../utils/scoutReportVerification.mjs";
import { AppNavIcon, CommandBoardSection, CommandBoardV4, CommandMetricGrid } from "../components/command-system";
import "./scout-reports.css";
import { getStoreGroup, normalizeStoreGroup, STORE_GROUP_ORDER } from "../utils/storeGroupingUtils";
import { dedupeStoresByChainAddress, normalizeImportedStore, normalizeStateLabel, normalizeStoreRegion } from "../utils/storeImportUtils";
import RegionalCommunityBanner from "../components/RegionalCommunityBanner.jsx";
import { compactSavedStores, registerDirectoryStores } from "../utils/storeDirectoryPersistence.js";
import { authorIdOf, blockUser, isBlockedAuthor, useBlockedUsers } from "../utils/blockedUsers.js";
import { storeMatchesSearch, sortStores } from "../utils/storeSearchUtils";
import {
  COMMUNITY_MOTTO_COPY,
  FAMILY_FRIENDLY_SHOP_COPY,
  STORE_FAMILY_FILTER_OPTIONS,
  STORE_LOCATION_TYPES,
  getStoreFamilyFriendlyBadges,
  isStoreActiveForViewer,
  matchesStoreExpansionFilters,
  normalizeStoreExpansionFields,
  normalizeStoreLocationType,
} from "../utils/storeExpansionUtils";
import { buildSuggestedRoute, confidenceLabel, explainRouteChoice, numericDistance } from "../utils/routeUtils";
import { SUGGESTION_TYPES, submitSuggestion } from "../utils/suggestionReviewUtils";
import { safeReadBrowserJson, sanitizeScoutLocalData } from "../utils/betaDataCleanup";
import { POKEMON_STOCK_LIKELIHOOD_OPTIONS, STORE_RETAILERS } from "../data/storeGroups";
import { VIRGINIA_STORES_SEED, VIRGINIA_STORE_SEED_STATUS } from "../data/virginiaStoresSeed";
import { loadStoreDirectories } from "../data/storeDirectory";
import {
  DEFAULT_STORE_STATE_CODE,
  STORE_DIRECTORY_STATES,
  defaultStoreRegionForState,
  getStoreDirectoryState,
  normalizeStoreStateCode,
  storeRegionsForState,
  storeStateForRegion,
  storeStateName,
  storeStatesNear,
} from "../data/storeStates";
import { BEST_BUY_ALERT_TYPES, BEST_BUY_NIGHTLY_DEFAULTS, BEST_BUY_STOCK_STATUSES } from "../data/bestBuyStockSeed";
import { SCOUT_CONFIDENCE_LEVELS, SCOUT_HISTORICAL_INTEL_SEED, SCOUT_SOURCE_TYPES, SCOUT_STORE_ALIASES, SCOUT_VISIBILITY_COPY, buildScoutRestockPatterns } from "../data/scoutRestockIntelSeed";
import { DROP_RADAR_GUESS_LOCKED_MESSAGE, MIN_SCOUT_POINTS_FOR_GUESS, canSubmitScoutGuess, getScoutPoints, shouldUseDropRadarSeed } from "../utils/dropRadarUtils.mjs";
import { matchesRegionalAreaFilters, normalizeCityLabel } from "../utils/regionalBrowsingUtils.js";
import { ALERT_DELIVERY_NOTE, quantityBand, reportTimeLabel } from "../utils/restockNotices.mjs";
const MISSING_STORE_STATES = [...STORE_DIRECTORY_STATES.map((state) => state.name), "Other"];
import {
  cacheBestBuyStockResult,
  createBestBuyStockAlert,
  createTidepoolReportFromBestBuyAvailability,
  generateNightlyBestBuyStockReport,
  normalizeBestBuyStockResult,
  saveBestBuyStockHistory,
  sendNightlyBestBuyStockReport,
  updateStoreStockFromBestBuy,
} from "../services/bestBuyStockService";

const BETA_LOCAL_SCOUT = true;
const SCOUT_STORAGE_KEY = "et-tcg-beta-scout";
const AUTO_OPEN_DROP_WEBSITE_STORAGE_KEY = "autoOpenDropWebsite";
const LOCAL_SCOUT_USER_ID = "local-beta-scout";


const TIDEPOOL_FILTERS = [
  "Latest",
  "Nearby",
  "Verified",
  "Favorite Stores",
  "Online Drops",
  "Deals",
  "Watchlist Items",
  "High Confidence",
  "Needs Verification",
  "My Reports",
];

const REPORT_TYPE_OPTIONS = [
  { key: "in_stock", label: "In stock", reportType: "Store Restock Report", stockStatus: "in_stock", confidence: "possible", sourceType: "user_report" },
  { key: "no_stock", label: "No stock", reportType: "Store Restock Report", stockStatus: "empty", confidence: "possible", sourceType: "user_report" },
  { key: "restock_happening", label: "Restock happening", reportType: "Store Restock Report", stockStatus: "vendor_stocking", confidence: "likely", sourceType: "user_report" },
  { key: "empty_shelves", label: "Empty shelves", reportType: "Store Restock Report", stockStatus: "empty", confidence: "possible", sourceType: "user_report" },
  { key: "locked_up", label: "Product locked up", reportType: "Store Restock Report", stockStatus: "behind_counter", confidence: "possible", sourceType: "user_report" },
  { key: "employee_shipment_day", label: "Employee said shipment day", reportType: "Restock Pattern Suggestion", stockStatus: "unknown", confidence: "likely", sourceType: "employee_tip", needsReview: true },
  { key: "guess_prediction", label: "Community guess / prediction", reportType: "Restock Pattern Suggestion", stockStatus: "unknown", confidence: "guess", sourceType: "manual_prediction", visibility: "private_from_map", needsReview: true },
];

const REPORT_RETAILER_OPTIONS = [
  "Target",
  "Walmart",
  "Best Buy",
  "Pokemon Center",
  "Barnes & Noble",
  "GameStop",
  "Costco",
  "Sam's Club",
  "BJ's",
  "Dollar General",
  "Family Dollar",
  "Dollar Tree",
  "Five Below",
  "DICK'S Sporting Goods",
  "Hobby Lobby",
  "Michaels",
  "Kohl's",
  "Hot Topic",
  "BoxLunch",
  "Meijer",
  "Kroger",
  "Publix",
  "Wegmans",
  "Walgreens",
  "CVS",
  "Local Card Shops",
  "Local Game Stores",
  "Bookstores",
  "Other",
];

const REPORT_VISIBILITY_OPTIONS = [
  { value: "public", label: "Public", helper: "Other users may see this report or guess." },
  { value: "private_from_map", label: "Private from public map", helper: "Private from public map means other users will not see this report publicly, but Code 3 TCG admins may review it for abuse prevention, accuracy, and prediction scoring." },
  { value: "admin_only", label: "Admin review only", helper: "Only you and Code 3 TCG admins can review this report." },
];

const TIDEPOOL_EVENT_TYPES = [
  "Kid-friendly Pokemon meetup",
  "Pack giveaway",
  "Kids pack pickup",
  "Trade day",
  "Learn-to-play event",
  "Card sorting/collecting event",
  "Donation drive",
  "Community sale",
  "Whatnot/live stream event",
  "Local shop event",
  "Restock meetup",
  "Other",
];

const TIDEPOOL_EVENT_FILTERS = [
  "Upcoming",
  "Nearby",
  "Kid-Friendly",
  "Giveaways",
  "Donation Drives",
  "Trade Day",
  "Online",
  "Verified Only",
  "My Events",
];

const ROUTE_GOALS = [
  "Fastest route",
  "Highest restock chance",
  "Best value route",
  "Most reports today",
  "Closest stores first",
  "Custom filters",
];

const BEST_BUY_API_ENV_VARS = [
  "BEST_BUY_API_KEY",
  "BEST_BUY_API_BASE_URL",
  "BEST_BUY_STOCK_SYNC_ENABLED",
];
const SCOUT_LIST_PAGE_SIZE = 12;

// A store's town for display: its city, or "Near <town>" when the directory only knows
// the nearest ZIP's town (OpenStreetMap left the city out).
function storeTownLabel(store = {}) {
  return store.city || (store.nearCity ? `Near ${store.nearCity}` : "");
}

function scoutPageCount(totalCount, pageSize = SCOUT_LIST_PAGE_SIZE) {
  return Math.max(1, Math.ceil(Number(totalCount || 0) / Math.max(1, Number(pageSize || SCOUT_LIST_PAGE_SIZE))));
}

function clampScoutPage(page, pageCount) {
  return Math.min(Math.max(1, Number(page || 1)), Math.max(1, Number(pageCount || 1)));
}

function getScoutPagedItems(items = [], page = 1, pageSize = SCOUT_LIST_PAGE_SIZE) {
  const pageCount = scoutPageCount(items.length, pageSize);
  const currentPage = clampScoutPage(page, pageCount);
  const startIndex = (currentPage - 1) * pageSize;
  return {
    items: items.slice(startIndex, startIndex + pageSize),
    page: currentPage,
    pageCount,
    start: items.length ? startIndex + 1 : 0,
    end: Math.min(startIndex + pageSize, items.length),
    total: items.length,
  };
}

function makeScoutId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// Hand-curated Virginia seeds, used if the Virginia directory file fails to load.
const VIRGINIA_FALLBACK_STORES = VIRGINIA_STORES_SEED;
const STORE_STATE_OPTIONS = ["All", ...STORE_DIRECTORY_STATES.map((state) => state.name)];
// Below this many reports, an area gets the "few reports here yet" note.
const FEW_AREA_REPORTS = 3;
const STORE_REVIEW_QUEUE_LABELS = [
  "Missing store suggestions",
  "Duplicate store reports",
  "Nickname corrections",
  "Wrong city/region corrections",
  "Closed store reports",
  "Pokemon stock likelihood suggestions",
];

function createBlankStoreForm(stateCode = DEFAULT_STORE_STATE_CODE) {
  return {
    country: "United States",
    state: storeStateName(stateCode),
    region: defaultStoreRegionForState(stateCode),
    name: "",
    storeName: "",
    nickname: "",
    chain: "",
    retailer: "",
    storeGroup: "",
    storeType: "Big Box Retailer",
    store_type: "Big Box Retailer",
    type: "Big Box Retailer",
    city: "",
    address: "",
    zip: "",
    zipCode: "",
    phone: "",
    storeNumber: "",
    retailerStoreId: "",
    latitude: "",
    longitude: "",
    active: true,
    pokemonStockLikelihood: "unknown",
    source: "",
    sourceUrl: "",
    lastVerifiedAt: "",
    verifiedBy: "",
    confidence: "unverified",
    mergedIntoStoreId: "",
    merged_into_store_id: "",
    familyFriendlyApproved: false,
    supportsKidsAccess: false,
    supportsMsrpOrReasonablePricing: false,
    agreedToCommunityMotto: false,
    offersKidEvents: false,
    offersTradeNights: false,
    advertisingPartner: false,
    featuredPartner: false,
    partnerNotes: "",
    notes: "",
  };
}

function createDefaultScoutProfile() {
  return {
    userId: LOCAL_SCOUT_USER_ID,
    displayName: "Local Restocks",
    trustScore: 72,
    verifiedReportCount: 0,
    rejectedReportCount: 0,
    disputedReportCount: 0,
    helpfulVotes: 0,
    reportStreak: 0,
    rewardPoints: 0,
    badgeLevel: "New Reporter",
    cooldownUntil: "",
    warningCount: 0,
    lastReportDate: "",
  };
}

function createDefaultAlertSettings() {
  return {
    enabled: true,
    radiusMiles: 15,
    favoriteStoresOnly: false,
    watchlistAlerts: true,
    onlineDropAlerts: false,
    autoOpenDropWebsite: getAutoOpenDropWebsitePreference(),
    verifiedOnly: false,
    quietHours: false,
  };
}

function getAutoOpenDropWebsitePreference() {
  try {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(AUTO_OPEN_DROP_WEBSITE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function getDropWebsiteUrl(drop = {}) {
  // Audit 2026-11-14: only plain http(s) links may leave the app (no javascript:, data:, credentials).
  const url = safeExternalWebUrl(String(drop.url || drop.productUrl || drop.product_url || drop.sourceUrl || drop.source_url || drop.link || ""));
  if (url) return url;
  const sku = drop.bestBuySku || drop.best_buy_sku || drop.sku || "";
  if (sku) return `https://www.bestbuy.com/site/searchpage.jsp?st=${encodeURIComponent(sku)}`;
  return "https://www.bestbuy.com/";
}



function makeTidepoolEvent(overrides = {}) {
  const now = new Date().toISOString();
  return {
    eventId: overrides.eventId || makeScoutId("event"),
    userId: overrides.userId || LOCAL_SCOUT_USER_ID,
    eventTitle: overrides.eventTitle || "",
    eventType: overrides.eventType || "Other",
    eventDescription: overrides.eventDescription || "",
    hostName: overrides.hostName || overrides.organizerName || "Community Host",
    organizerName: overrides.organizerName || overrides.hostName || "Community Host",
    locationName: overrides.locationName || "",
    address: overrides.address || "",
    city: overrides.city || "",
    state: overrides.state || "VA",
    zip: overrides.zip || "",
    onlineEvent: Boolean(overrides.onlineEvent),
    eventLink: overrides.eventLink || "",
    startDate: overrides.startDate || new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    startTime: overrides.startTime || "10:00",
    endDate: overrides.endDate || "",
    endTime: overrides.endTime || "",
    kidFriendly: overrides.kidFriendly !== undefined ? Boolean(overrides.kidFriendly) : true,
    freeEvent: overrides.freeEvent !== undefined ? Boolean(overrides.freeEvent) : true,
    cost: overrides.cost || "",
    donationAccepted: Boolean(overrides.donationAccepted),
    donationDetails: overrides.donationDetails || "",
    itemsProvided: overrides.itemsProvided || "",
    ageRange: overrides.ageRange || "",
    rsvpEnabled: overrides.rsvpEnabled !== undefined ? Boolean(overrides.rsvpEnabled) : true,
    attendeeCount: Number(overrides.attendeeCount || 0),
    maxAttendees: overrides.maxAttendees || "",
    eventStatus: overrides.eventStatus || "pending",
    verificationStatus: overrides.verificationStatus || "pending",
    sourceType: overrides.sourceType || "user",
    saved: Boolean(overrides.saved),
    interested: Boolean(overrides.interested),
    reported: Boolean(overrides.reported),
    createdAt: overrides.createdAt || now,
    updatedAt: overrides.updatedAt || now,
  };
}

function getReportDate(report) {
  return report.reportDate || report.report_date || report.date || "";
}

function getReportTime(report) {
  return report.reportTime || report.report_time || report.time || "";
}

function getReportStoreId(report) {
  return report.storeId || report.store_id || "";
}

function getReportRetailer(store = {}) {
  const locationType = normalizeStoreLocationType(store);
  const group = getStoreGroup(store);
  if (/gamestop|game stop/i.test(`${store.chain || ""} ${store.retailer || ""}`)) return "GameStop";
  if (locationType === "Local Card Shop" || group === "Local Card Shops") return "Local Card Shops";
  if (group === "Local Game Stores" || (locationType === "Game Store" && !store.chain && !store.retailer)) return "Local Game Stores";
  if (locationType === "Bookstore" && !/barnes|b&n/i.test(`${store.chain || ""} ${store.retailer || ""}`)) return "Bookstores";
  return store.chain || store.retailer || store.storeGroup || getStoreGroup(store) || "Other";
}

function readScoutLocalStorage(fallback = {}) {
  if (typeof localStorage === "undefined") return sanitizeScoutLocalData(fallback);
  return sanitizeScoutLocalData(safeReadBrowserJson(localStorage, SCOUT_STORAGE_KEY, fallback));
}

function readScoutStoreEnvelope() {
  const raw = localStorage.getItem(SCOUT_STORAGE_KEY);
  const saved = raw === null ? {} : JSON.parse(raw);
  if (!saved || typeof saved !== "object" || Array.isArray(saved)
    || (saved.stores !== undefined && (!Array.isArray(saved.stores)
      || saved.stores.some((store) => !store || typeof store !== "object" || Array.isArray(store))))) {
    throw new Error("The saved store directory could not be read.");
  }
  return saved;
}

function normalizeStoreDetailRecord(store) {
  const record = normalizeImportedStore(store);
  const active = store.active ?? store.isActive ?? store.is_active;
  return {
    ...record,
    ...(active !== undefined ? { active, isActive: active } : {}),
    ...(store.reviewStatus !== undefined ? { reviewStatus: store.reviewStatus } : {}),
    ...(store.review_status !== undefined ? { review_status: store.review_status } : {}),
  };
}

// A92 (2026-11-01): Store Detail shows only facts that are actually known.
// Empty rows are collapsed into one "help fill this in" line instead of a
// column of "Unknown".
function storeFact(label, value) {
  if (value === "" || value === null || value === undefined) return null;
  return <div className="scout-store-record-fact" style={styles.intelligenceRow}><span>{label}</span><strong>{value}</strong></div>;
}
function countMissingStoreFacts(store = {}) {
  return [store.restockDays || store.stockDays, store.truckDays || store.truckDay, store.purchaseLimits || store.limitPolicy, store.lastVerifiedDate || store.lastVerified].filter((value) => value === "" || value === null || value === undefined).length;
}

function resolveScoutStoreRecord(storeId, stores, detailRecords, adminMode) {
  const id = String(storeId || "");
  if (!id) return undefined;
  const candidates = [...stores, ...detailRecords.map((entry) => entry.record)];
  const exact = candidates.find((store) => String(store.id) === id);
  const caseMatches = exact ? [] : candidates.filter((store) => String(store.id).toLowerCase() === id.toLowerCase());
  const matchedIds = new Set(caseMatches.map((store) => String(store.id)));
  const record = exact || (matchedIds.size === 1 ? caseMatches[0] : undefined);
  const source = record && detailRecords.find((entry) => String(entry.record.id) === String(record.id));
  return record && isStoreActiveForViewer(record, { admin: adminMode })
    && (!source || isStoreActiveForViewer(source.record, { admin: adminMode })) ? record : undefined;
}

function normalizeReportRetailer(value = "") {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) return "Other";
  if (/barnes|b&n/.test(normalized)) return "Barnes & Noble";
  if (/sam/.test(normalized)) return "Sam's Club";
  if (/bj/.test(normalized)) return "BJ's";
  if (/local card|card shop|tcg|collectible|collectibles|comic/.test(normalized)) return "Local Card Shops";
  if (/local game|game store|game shop|tabletop/.test(normalized)) return "Local Game Stores";
  if (/bookstore|book store|bookstores/.test(normalized)) return "Bookstores";
  const matched = REPORT_RETAILER_OPTIONS.find((retailer) => retailer.toLowerCase() === normalized);
  if (matched) return matched;
  return REPORT_RETAILER_OPTIONS.find((retailer) => normalized.includes(retailer.toLowerCase())) || "Other";
}

function storeMatchesReportRetailer(store = {}, retailer = "") {
  const selected = normalizeReportRetailer(retailer);
  const storeRetailer = normalizeReportRetailer(getReportRetailer(store));
  if (selected === "Other") return storeRetailer === "Other";
  return storeRetailer === selected;
}

function reportRetailerInitials(retailer = "") {
  return String(retailer || "Store")
    .replace(/&/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function getStoreDisplayName(store = {}) {
  return store.nickname || store.name || store.storeName || store.store_name || "Unnamed store";
}

function getStoreZip(store = {}) {
  const explicitZip = store.zip || store.postalCode || store.postal_code || "";
  const addressZip = String(store.address || "").match(/\b\d{5}(?:-\d{4})?\b/)?.[0] || "";
  return String(explicitZip || addressZip).slice(0, 5);
}

function getStoreRestockWindow(store = {}) {
  const text = [
    store.bestCheckWindow,
    store.best_check_window,
    store.expectedRestockWindow,
    store.expected_restock_window,
    store.restockWindow,
    store.restock_window,
    store.restockPattern,
    store.restock_pattern,
    store.notes,
  ]
    .filter(Boolean)
    .join(" ");
  const day = String(text).match(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i)?.[0] || "";
  const time = String(text).match(/\b(morning|afternoon|evening|night|open|noon|pm|am)\b/i)?.[0] || "";
  return [day, time].filter(Boolean).join(" ") || "Unknown";
}

function getStoreReportTimestamp(report = {}) {
  const rawDate = report.reportedAt || report.reported_at || report.submittedAt || report.submitted_at || report.createdAt || report.created_at || report.reportDate || report.report_date || "";
  const rawTime = report.reportTime || report.report_time || "";
  const parsed = rawDate
    ? new Date(String(rawDate).includes("T") ? rawDate : `${String(rawDate).slice(0, 10)}T${rawTime || "00:00"}`)
    : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed.getTime() : 0;
}

function getStoreDistanceMiles(store = {}, location = {}, zip = "") {
  const storeLat = Number(store.lat ?? store.latitude);
  const storeLng = Number(store.lng ?? store.longitude);
  const userLat = Number(location.lat);
  const userLng = Number(location.lng);
  const hasStoreCoordinates = [store.lat ?? store.latitude, store.lng ?? store.longitude]
    .every((value) => value !== null && value !== undefined && String(value).trim() !== "");
  const hasUserCoordinates = location.lat !== null && location.lat !== undefined && location.lat !== "" && location.lng !== null && location.lng !== undefined && location.lng !== "";
  if (hasStoreCoordinates && hasUserCoordinates && Number.isFinite(storeLat) && Number.isFinite(storeLng) && Number.isFinite(userLat) && Number.isFinite(userLng)) {
    const toRad = (value) => (value * Math.PI) / 180;
    const deltaLat = toRad(storeLat - userLat);
    const deltaLng = toRad(storeLng - userLng);
    const a =
      Math.sin(deltaLat / 2) ** 2 +
      Math.cos(toRad(userLat)) * Math.cos(toRad(storeLat)) * Math.sin(deltaLng / 2) ** 2;
    return 3958.8 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  const userZip = String(zip || "").replace(/\D/g, "").slice(0, 5);
  const storeZip = getStoreZip(store);
  if (userZip.length === 5 && storeZip.length === 5) {
    if (userZip === storeZip) return 0.5;
    return Math.min(999, Math.abs(Number(userZip) - Number(storeZip)) * 0.025 + 1);
  }
  return null;
}

function getStoreScoutStatus(store = {}, storeReports = []) {
  const latestReport = [...storeReports].sort((a, b) => getStoreReportTimestamp(b) - getStoreReportTimestamp(a))[0] || {};
  const latestStatus = String(latestReport.stockStatus || latestReport.stock_status || store.status || "").toLowerCase();
  const latestType = String(latestReport.reportType || latestReport.report_type || "").toLowerCase();
  const latestTime = getStoreReportTimestamp(latestReport);
  const hoursOld = latestTime ? (Date.now() - latestTime) / 3600000 : Infinity;
  if (latestStatus.includes("in_stock") || latestStatus.includes("vendor") || (latestReport.verified && hoursOld <= 18)) return "Confirmed Drop";
  if (latestType.includes("restock") && latestReport.confidence === "likely") return "Hot";
  if (hoursOld <= 24 || latestReport.confidence === "likely") return "Heating Up";
  if (store.favorite || store.watched) return "Watching";
  return "Cold";
}

function getStoreLastReportLabel(storeReports = []) {
  const latestReport = [...storeReports].sort((a, b) => getStoreReportTimestamp(b) - getStoreReportTimestamp(a))[0];
  return latestReport ? friendlyScoutTimestamp(latestReport) : "No reports yet";
}

function scoutSignalConfidencePercent(report = {}) {
  const rawScore = Number(report.confidenceScore ?? report.confidence_score);
  if (Number.isFinite(rawScore) && rawScore > 0) return Math.max(12, Math.min(98, rawScore));
  const confidence = String(report.confidence || report.confidenceLevel || report.confidence_level || "").toLowerCase();
  const verification = String(report.verificationStatus || report.verification_status || "").toLowerCase();
  if (report.verified || hasVerifiedScoutReportStatus(verification)) return 88;
  if (confidence.includes("strong") || confidence.includes("high") || confidence.includes("likely")) return 76;
  if (confidence.includes("possible") || confidence.includes("moderate")) return 58;
  if (confidence.includes("guess") || confidence.includes("low")) return 36;
  return 48;
}

function scoutSignalConfidenceLabel(score = 0) {
  if (score >= 82) return "Strong";
  if (score >= 64) return "Moderate";
  if (score >= 44) return "Low";
  return "Needs proof";
}

function scoutSignalTone(score = 0) {
  if (score >= 82) return "strong";
  if (score >= 64) return "medium";
  return "low";
}

function dayName(dateString) {
  if (!dateString) return "";
  const date = new Date(`${dateString}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { weekday: "long" });
}

function getMostCommon(values) {
  const counts = values.filter(Boolean).reduce((acc, value) => {
    acc[value] = (acc[value] || 0) + 1;
    return acc;
  }, {});
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0] || ["", 0];
}

const styles = {
  page: {
    minHeight: "auto",
    background: "transparent",
    padding: "0",
    fontFamily:
      'var(--cmd-font-ui, Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif)',
    color: "var(--cmd-text)",
  },
  shell: {
    width: "100%",
    maxWidth: "none",
    margin: "0 auto",
    display: "grid",
    gap: "clamp(14px, 1.55vw, 22px)",
  },
  hero: {
    background: "linear-gradient(135deg, #2a2522 0%, #7c2d12 50%, #0f766e 100%)",
    color: "#fff",
    borderRadius: "20px",
    padding: "18px",
    boxShadow: "0 20px 50px rgba(15, 23, 42, 0.18)",
  },
  heroTitle: {
    margin: 0,
    fontSize: "30px",
    fontWeight: 800,
    letterSpacing: "0",
  },
  heroSub: {
    marginTop: "8px",
    marginBottom: 0,
    color: "rgba(255,255,255,0.82)",
    fontSize: "16px",
  },
  statsRow: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
    gap: "10px",
    marginTop: "14px",
  },
  statCard: {
    background: "var(--cmd-card)",
    border: "1px solid var(--cmd-line)",
    borderRadius: "var(--cmd-radius-md)",
    padding: "12px",
    boxShadow: "var(--cmd-inset)",
  },
  statLabel: {
    fontSize: "12px",
    color: "var(--cmd-muted)",
    marginBottom: "6px",
  },
  statValue: {
    fontSize: "18px",
    fontWeight: 800,
    color: "var(--cmd-heading)",
  },
  mainGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
    gap: "14px",
    alignItems: "start",
  },
  col: {
    display: "grid",
    gap: "20px",
  },
  card: {
    background: "var(--cmd-card)",
    borderRadius: "var(--cmd-radius-lg)",
    padding: "clamp(14px, 1.45vw, 20px)",
    boxShadow: "var(--cmd-shadow-soft), var(--cmd-inset)",
    border: "1px solid var(--cmd-line)",
  },
  sectionTitle: {
    margin: "0 0 14px 0",
    fontSize: "19px",
    fontWeight: 800,
    color: "var(--cmd-heading)",
  },
  formGrid: {
    display: "grid",
    gap: "10px",
  },
  input: {
    width: "100%",
    minHeight: "46px",
    padding: "12px 14px",
    borderRadius: "14px",
    border: "1px solid var(--cmd-line)",
    outline: "none",
    fontSize: "14px",
    background: "var(--cmd-panel-strong)",
    color: "var(--cmd-heading)",
    boxSizing: "border-box",
  },
  textarea: {
    width: "100%",
    padding: "12px 14px",
    borderRadius: "14px",
    border: "1px solid var(--cmd-line)",
    outline: "none",
    fontSize: "16px",
    background: "var(--cmd-panel-strong)",
    color: "var(--cmd-heading)",
    minHeight: "90px",
    resize: "vertical",
    boxSizing: "border-box",
  },
  buttonPrimary: {
    background: "linear-gradient(180deg, var(--cmd-accent-ember-2), var(--cmd-accent-ember))",
    color: "#fff8ec",
    border: "1px solid color-mix(in srgb, var(--cmd-accent-ember) 48%, transparent)",
    borderRadius: "var(--cmd-radius-md)",
    minHeight: "46px",
    padding: "12px 14px",
    fontWeight: 850,
    cursor: "pointer",
    boxShadow: "0 14px 30px color-mix(in srgb, var(--cmd-accent-ember) 22%, transparent)",
  },
  buttonSoft: {
    background: "color-mix(in srgb, var(--cmd-card) 82%, transparent)",
    color: "var(--cmd-heading)",
    border: "1px solid var(--cmd-line)",
    borderRadius: "var(--cmd-radius-md)",
    minHeight: "44px",
    padding: "10px 12px",
    fontWeight: 800,
    cursor: "pointer",
    boxShadow: "var(--cmd-inset)",
  },
  buttonDanger: {
    background: "color-mix(in srgb, var(--cmd-danger) 13%, var(--cmd-card))",
    color: "var(--cmd-heading)",
    border: "1px solid color-mix(in srgb, var(--cmd-danger) 38%, var(--cmd-line))",
    borderRadius: "var(--cmd-radius-md)",
    minHeight: "44px",
    padding: "10px 12px",
    fontWeight: 700,
    cursor: "pointer",
  },
  row: {
    display: "flex",
    gap: "8px",
    flexWrap: "wrap",
    marginTop: "10px",
  },
  badge: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "6px 10px",
    borderRadius: "999px",
    fontSize: "12px",
    fontWeight: 700,
    border: "1px solid var(--cmd-line)",
    background: "color-mix(in srgb, var(--cmd-panel-soft) 84%, transparent)",
    color: "var(--cmd-heading)",
  },
  badgeFound: {
    background: "color-mix(in srgb, var(--cmd-ok) 13%, var(--cmd-card))",
    border: "1px solid color-mix(in srgb, var(--cmd-ok) 35%, var(--cmd-line))",
    color: "var(--cmd-heading)",
  },
  badgeNeutral: {
    background: "color-mix(in srgb, var(--cmd-panel-soft) 84%, transparent)",
    border: "1px solid var(--cmd-line)",
    color: "var(--cmd-heading)",
  },
  listCard: {
    border: "1px solid var(--cmd-line)",
    borderRadius: "var(--cmd-radius-lg)",
    padding: "14px",
    marginBottom: "12px",
    background: "var(--cmd-panel-soft)",
  },
  reportGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
    gap: "12px",
  },
  calloutCard: {
    border: "1px solid var(--cmd-line-cool)",
    borderRadius: "var(--cmd-radius-lg)",
    padding: "14px",
    marginBottom: "12px",
    background: "linear-gradient(145deg, color-mix(in srgb, var(--cmd-accent-teal) 10%, var(--cmd-card)), color-mix(in srgb, var(--cmd-accent-ember) 7%, var(--cmd-card)))",
  },
  alertCard: {
    border: "1px solid var(--cmd-line)",
    borderRadius: "var(--cmd-radius-md)",
    padding: "10px",
    background: "var(--cmd-card)",
    display: "grid",
    gap: "6px",
  },
  toggleRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "14px",
    padding: "12px 0",
    borderBottom: "1px solid var(--cmd-line)",
  },
  switchButton: {
    width: "48px",
    minWidth: "48px",
    height: "28px",
    borderRadius: "999px",
    border: "1px solid var(--cmd-line)",
    padding: "3px",
    background: "color-mix(in srgb, var(--cmd-card) 78%, transparent)",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
  },
  switchButtonOn: {
    background: "var(--cmd-accent-tide)",
    borderColor: "var(--cmd-accent-teal)",
    justifyContent: "flex-end",
  },
  switchKnob: {
    width: "20px",
    height: "20px",
    borderRadius: "999px",
    background: "var(--cmd-heading)",
    boxShadow: "0 1px 4px rgba(0, 0, 0, 0.28)",
  },
  storeChoiceCard: {
    border: "1px solid var(--cmd-line)",
    borderRadius: "var(--cmd-radius-lg)",
    padding: "12px",
    background: "var(--cmd-card)",
    cursor: "pointer",
  },
  storeRow: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    gap: "10px",
    alignItems: "center",
  },
  storeRowActions: {
    display: "flex",
    gap: "8px",
    alignItems: "center",
    justifyContent: "flex-end",
    flexWrap: "wrap",
  },
  iconButton: {
    width: "40px",
    height: "40px",
    borderRadius: "999px",
    border: "1px solid var(--cmd-line)",
    background: "var(--cmd-card)",
    color: "var(--cmd-heading)",
    fontWeight: 900,
    cursor: "pointer",
  },
  intelligenceRow: {
    display: "flex",
    justifyContent: "space-between",
    gap: "12px",
    padding: "9px 0",
    borderBottom: "1px solid var(--cmd-line)",
  },
  inlineFormRow: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1.4fr) minmax(0, 1fr) minmax(110px, 0.7fr) auto",
    gap: "10px",
    alignItems: "center",
  },
  storeGroup: {
    border: "1px solid var(--cmd-line)",
    borderRadius: "var(--cmd-radius-lg)",
    overflow: "hidden",
    marginBottom: "12px",
    background: "var(--cmd-card)",
  },
  storeGroupHeader: {
    width: "100%",
    minHeight: "48px",
    border: "none",
    background: "color-mix(in srgb, var(--cmd-panel-soft) 88%, transparent)",
    padding: "12px 14px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
    fontWeight: 800,
    cursor: "pointer",
    color: "var(--cmd-heading)",
  },
  storeGroupBody: {
    padding: "12px",
    display: "grid",
    gap: "10px",
  },
  tiny: {
    fontSize: "12px",
    color: "var(--cmd-muted)",
    marginTop: "6px",
  },
  empty: {
    color: "var(--cmd-muted)",
    fontSize: "16px",
    padding: "18px 0 6px 0",
  },
  previewImage: {
    display: "block",
    width: "100%",
    maxHeight: "260px",
    objectFit: "contain",
    borderRadius: "16px",
    border: "1px solid #e5e7eb",
    background: "#f8fafc",
  },
  subTabs: {
    display: "flex",
    gap: "8px",
    overflowX: "auto",
    paddingBottom: "4px",
  },
  pageHeader: {
    background: "#fff",
    borderRadius: "16px",
    padding: "12px",
    border: "1px solid #e5e7eb",
    boxShadow: "0 12px 32px rgba(15, 23, 42, 0.08)",
    display: "grid",
    gap: "10px",
  },
  modalBackdrop: {
    position: "fixed",
    inset: 0,
    zIndex: 90,
    display: "grid",
    placeItems: "center",
    padding: "16px",
    background: "rgba(15, 23, 42, 0.46)",
  },
  modalCard: {
    width: "min(100%, 460px)",
    maxHeight: "88vh",
    overflow: "auto",
    background: "#fff",
    border: "1px solid #e5e7eb",
    borderRadius: "18px",
    padding: "16px",
    boxShadow: "0 24px 60px rgba(15, 23, 42, 0.22)",
    display: "grid",
    gap: "12px",
  },
};


function Metric({ label, value }) {
  return (
    <article className="command-metric-card scout-metric-card">
      <span className="scout-metric-label">{label}</span>
      <strong className="scout-metric-value">{value}</strong>
    </article>
  );
}

function ScoutPagination({ label = "stores", page, pageCount, total, onPageChange }) {
  if (Number(total || 0) <= SCOUT_LIST_PAGE_SIZE) return null;
  const currentPage = clampScoutPage(page, pageCount);
  const start = (currentPage - 1) * SCOUT_LIST_PAGE_SIZE + 1;
  const end = Math.min(currentPage * SCOUT_LIST_PAGE_SIZE, total);
  return (
    <div className="pagination-controls pagination-controls--compact scout-pagination-controls" style={{ marginTop: "12px" }}>
      <div className="pagination-count">Showing {start}-{end} of {total} {label}</div>
      <div className="pagination-actions">
        <button type="button" style={styles.buttonSoft} disabled={currentPage <= 1} onClick={() => onPageChange(currentPage - 1)}>Previous</button>
        <span className="pagination-mobile-current" style={{ display: "inline-flex" }}>Page {currentPage} of {pageCount}</span>
        <button type="button" style={styles.buttonSoft} disabled={currentPage >= pageCount} onClick={() => onPageChange(currentPage + 1)}>Next</button>
      </div>
    </div>
  );
}

function isUsefulValue(value) {
  if (value === null || value === undefined) return false;
  const text = String(value).trim();
  return Boolean(text) && !["unknown", "not listed", "n/a", "none"].includes(text.toLowerCase());
}

function formatStoreDate(value) {
  if (!isUsefulValue(value)) return "Unknown";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function isRecentlyUpdated(value) {
  if (!isUsefulValue(value)) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const days = (Date.now() - date.getTime()) / 86400000;
  return days >= 0 && days <= 14;
}

function getStoreStatusBadges(store, reportCount) {
  const badges = [];
  const confidence = store.pokemonConfidenceLevel || store.pokemonConfidence || "";
  const updatedAt = store.lastUpdated || store.lastVerified || store.lastReportDate;
  if (reportCount === 0) badges.push("No Reports");
  if (isRecentlyUpdated(updatedAt)) badges.push("Recently Updated");
  if (/high/i.test(String(confidence))) badges.push("High Confidence");
  if (store.favorite) badges.push("Favorite");
  if (!isUsefulValue(store.address) || !isUsefulValue(confidence)) badges.push("Needs Info");
  return badges.slice(0, 4);
}

function getBestBuyDisplayStatus(item) {
  const text = `${item.stockStatus || ""} ${item.onlineAvailability || ""} ${item.shippingAvailability || ""} ${item.pickupAvailability || ""}`.toLowerCase();
  if (/out of stock|sold out|unavailable/.test(text)) return "Out of Stock";
  if (/ship|shipping/.test(text)) return "Shipping Available";
  if (/available|in stock|pickup|limited/.test(text)) return "Available";
  return item.stockStatus || "Unknown";
}

function formatScoutMoney(value) {
  const amount = Number(value || 0);
  if (!Number.isFinite(amount) || amount <= 0) return "Unknown";
  return `$${amount.toFixed(2)}`;
}

function scoutCatalogTitle(product = {}) {
  return product.name || product.productName || product.cardName || product.title || "Catalog product";
}

function scoutCatalogMarketValue(product = {}) {
  return Number(product.marketPrice ?? product.marketValue ?? product.midPrice ?? product.currentMarketValue ?? 0);
}

function scoutCatalogSourceLabel(product = {}) {
  const raw = String(product.marketStatus || product.sourceType || product.sourceName || product.marketSource || "").toLowerCase();
  if (raw.includes("live")) return "Live";
  if (raw.includes("cache")) return "Cached";
  if (raw.includes("manual")) return "Manual";
  if (raw.includes("mock") || raw.includes("demo")) return "Estimated";
  return "Unknown";
}

const SEALED_SCOUT_PRODUCT_TERMS = [
  "elite trainer box",
  "pokemon center etb",
  "booster bundle",
  "booster box",
  "collection box",
  "ex box",
  "premium collection",
  "mini tin",
  "tin",
  "blister",
  "sleeved booster",
  "build battle",
  "build & battle",
  "poster collection",
  "binder collection",
  "ultra premium collection",
  "upc",
  "figure collection",
  "first partner pack",
  "special collection",
  "theme deck",
  "battle deck",
  "starter deck",
  "sealed",
  "pack",
  "display",
  "case",
];

function isSealedScoutCatalogProduct(input = {}) {
  const product = input.product || input;
  const rawType = [
    product.productType,
    product.product_type,
    product.sealedProductType,
    product.sealed_product_type,
    product.category,
    product.catalogType,
    product.catalog_type,
    product.type,
    product.name,
    product.productName,
    product.title,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  const rawKind = String(product.productKind || product.product_kind || product.catalogType || product.catalog_type || product.category || "").toLowerCase();
  if (rawKind.includes("single") || (rawKind === "card" && !rawType.includes("code card"))) return false;
  if (rawKind.includes("sealed")) return true;
  return SEALED_SCOUT_PRODUCT_TERMS.some((term) => rawType.includes(term));
}

function makeBlankReportItem(overrides = {}) {
  return {
    rowId: overrides.rowId || makeScoutId("report-item"),
    productId: overrides.productId || overrides.product_id || "",
    productName: overrides.productName || overrides.product_name || overrides.name || "",
    productType: overrides.productType || overrides.product_type || "",
    quantity: overrides.quantity ?? overrides.quantitySeen ?? overrides.quantity_seen ?? "",
    price: overrides.price ?? "",
    note: overrides.note || overrides.notes || "",
    catalogProductSnapshot: overrides.catalogProductSnapshot || overrides.catalog_product_snapshot || null,
    manualItemEntry: Boolean(overrides.manualItemEntry || overrides.manual_item_entry || !(overrides.productId || overrides.product_id)),
  };
}

function normalizeReportItemsForForm(source = {}) {
  const rawItems = Array.isArray(source.itemsSeen)
    ? source.itemsSeen
    : Array.isArray(source.items_seen)
      ? source.items_seen
      : [];
  const normalizedItems = rawItems.map((item) => makeBlankReportItem(item));
  if (normalizedItems.length) return normalizedItems;

  const productSnapshot = source.catalogProductSnapshot || source.catalog_product_snapshot || null;
  const legacyName = source.itemName || source.item_name || source.productName || source.product_name || source.manualItemName || "";
  if (!legacyName && !productSnapshot) return [makeBlankReportItem()];
  return [
    makeBlankReportItem({
      productId: source.catalogProductId || source.catalog_product_id || productSnapshot?.id || "",
      productName: legacyName || scoutCatalogTitle(productSnapshot),
      productType: source.productType || source.product_type || productSnapshot?.productType || productSnapshot?.product_type || "",
      quantity: source.quantitySeen || source.quantity_seen || "",
      price: source.price || "",
      note: "",
      catalogProductSnapshot: productSnapshot,
      manualItemEntry: !(source.catalogProductId || source.catalog_product_id || productSnapshot?.id),
    }),
  ];
}

function summarizeReportItem(item = {}, money = formatScoutMoney) {
  const parts = [
    item.productName || "No item details added",
    // #47 (Nov 29 2026): a range, not an exact count, so a store's stock levels aren't published.
    quantityBand(item.quantity) || "Amount not added",
    Number(item.price || 0) > 0 ? money(item.price) : "",
  ].filter(Boolean);
  return parts.join(" - ");
}

function scoutReportStatusLabel(report = {}) {
  if (String(report.sourceType || report.source_type || "").toLowerCase() === "historical_import" || report.importedByAdmin || report.imported_by_admin) return "Historical";
  const raw = String(report.verificationStatus || report.verification_status || report.status || "").toLowerCase();
  if (report.verified || raw === "verified") return "Verified";
  if (raw === "pending") return "Pending";
  if (raw.includes("review")) return "Needs Review";
  if (raw === "user_report" || raw === "unverified") return "User Report";
  return report.userId || report.reportedBy || report.reported_by ? "User Report" : "Pending";
}

const SCOUT_STOCK_STATUS_OPTIONS = [
  { value: "in_stock", label: "In stock", storeStatus: "Found" },
  { value: "low_stock", label: "Low stock", storeStatus: "Low" },
  { value: "empty", label: "Empty", storeStatus: "Sold Out", reportType: "Store Restock Report" },
  { value: "vendor_stocking", label: "Vendor stocking", storeStatus: "Found" },
  { value: "stock_seen", label: "Stock seen", storeStatus: "Found" },
  { value: "vendor_seen", label: "Vendor seen", storeStatus: "Found" },
  { value: "leftover_stock", label: "Leftover stock", storeStatus: "Found" },
  { value: "behind_counter", label: "Behind counter", storeStatus: "Found" },
  { value: "customer_service", label: "Customer service", storeStatus: "Found" },
  { value: "limit_posted", label: "Limit posted", storeStatus: "Found", reportType: "Purchase Limit Update" },
  { value: "unknown", label: "Unknown / not sure", storeStatus: "Unknown" },
];

function scoutStockStatusLabel(value = "") {
  const normalized = String(value || "").toLowerCase();
  return SCOUT_STOCK_STATUS_OPTIONS.find((option) => option.value === normalized)?.label || "";
}

function scoutStockStoreStatus(value = "") {
  const normalized = String(value || "").toLowerCase();
  return SCOUT_STOCK_STATUS_OPTIONS.find((option) => option.value === normalized)?.storeStatus || "Found";
}

function getScoutReportPhotoUrls(report = {}) {
  const urls = [
    ...(Array.isArray(report.photoUrls) ? report.photoUrls : []),
    ...(Array.isArray(report.photo_urls) ? report.photo_urls : []),
    report.imageUrl,
    report.image_url,
    report.photoUrl,
    report.photo_url,
  ]
    .map((url) => String(url || "").trim())
    .filter(Boolean);
  return [...new Set(urls)];
}

function getScoutReportNowParts(date = new Date()) {
  return {
    iso: date.toISOString(),
    date: date.toISOString().slice(0, 10),
    time: date.toTimeString().slice(0, 5),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
  };
}

function friendlyScoutTimestamp(report = {}) {
  const rawDate = report.observedAt || report.observed_at || report.reportedAt || report.reported_at || report.submittedAt || report.submitted_at || report.createdAt || report.created_at || report.reportDate || report.report_date || "";
  const rawTime = report.reportTime || report.report_time || "";
  const parsed = rawDate
    ? new Date(String(rawDate).includes("T") ? rawDate : `${String(rawDate).slice(0, 10)}T${rawTime || "00:00"}`)
    : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return "Date not added";
  const diffMinutes = Math.floor((Date.now() - parsed.getTime()) / 60000);
  if (diffMinutes < 1) return "Just now";
  if (diffMinutes < 60) return `${diffMinutes} min ago`;
  const today = new Date();
  if (parsed.toDateString() === today.toDateString()) {
    return `Today at ${parsed.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
  }
  return parsed.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function scoutFreshnessLabel(report = {}) {
  const rawDate = report.observedAt || report.observed_at || report.reportedAt || report.reported_at || report.createdAt || report.created_at || "";
  if (!rawDate) return "Freshness unknown";
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return "Freshness unknown";
  const ageHours = (Date.now() - parsed.getTime()) / 3600000;
  if (ageHours < 2) return "Fresh";
  if (ageHours <= 8) return "Aging";
  return "Old";
}

function scoutSourceTypeLabel(value = "") {
  if (String(value || "").toLowerCase() === "historical_import") return "Historical import";
  return String(value || "user_report")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function scoutVisibilityLabel(value = "") {
  if (value === "public") return "Public";
  if (value === "private_from_map") return "Private from public map";
  if (value === "admin_only") return "Admin review only";
  return SCOUT_VISIBILITY_COPY[value]?.label || scoutSourceTypeLabel(value);
}

function scoutVisibilityHelper(value = "") {
  if (value === "public") return "Other users may see this report or guess.";
  if (value === "private_from_map") return "Private from public map means other users will not see this report publicly, but Code 3 TCG admins may review it for abuse prevention, accuracy, and prediction scoring.";
  if (value === "admin_only") return "Only you and Code 3 TCG admins can review this report.";
  return SCOUT_VISIBILITY_COPY[value]?.helper || "";
}

function isScoutVisibilityPrivateFromUsers(record = {}) {
  const visibility = String(record.visibility || record.visibility_level || record.submittedData?.visibility || "").toLowerCase();
  return visibility === "private" || visibility === "shared_with_team" || visibility === "private_from_map" || visibility === "admin_only";
}

function hasAdminReviewDisclosure(record = {}) {
  return Boolean(
    record.adminReviewVisible === true ||
    record.admin_review_visible === true ||
    record.submittedData?.adminReviewVisible === true ||
    record.submitted_data?.admin_review_visible === true ||
    record.adminVisibilityDisclosedAt ||
    record.admin_visibility_disclosed_at ||
    record.submittedData?.adminVisibilityDisclosedAt ||
    record.submitted_data?.admin_visibility_disclosed_at
  );
}

function addAdminReviewDisclosure(record = {}, disclosedAt = new Date().toISOString()) {
  return {
    ...record,
    adminReviewVisible: true,
    admin_review_visible: true,
    adminVisibilityDisclosedAt: disclosedAt,
    admin_visibility_disclosed_at: disclosedAt,
  };
}

function isUserOwnedScoutReport(report = {}) {
    const owner = String(report.userId || report.user_id || report.reportedBy || report.reported_by || "");
    return !owner || owner.includes(LOCAL_SCOUT_USER_ID) || owner.includes("Local Restocks");
  }

function canViewerSeeScoutReport(report = {}, adminMode = false, ownsReport = isUserOwnedScoutReport) {
    if (!isScoutVisibilityPrivateFromUsers(report)) return true;
    if (ownsReport(report)) return true;
    if (adminMode && hasAdminReviewDisclosure(report)) return true;
    return false;
  }

export default function Scout({
  preferenceScope = "",
  targetSubTab = { tab: "overview", id: 0 },
  compact = false,
  onLocationRequired = () => true,
  adminMode = false,
  supabase = null,
  isSupabaseConfigured = false,
  mapCatalogRow = (row) => row,
  money = formatScoutMoney,
  openBeaconCenter = null,
  openCompassSearch = null,
  onQuickReport = null,
  onEditReport = null,
  isCurrentUserReport = null,
  onFlagReport = null,
  onReturnToReport = null,
  onOpenFlipScout = null,
  storeDirectoryState = DEFAULT_STORE_STATE_CODE,
  onStoreDirectoryStateChange = null,
}) {
  // The user's Restocks state (picked or matched from their home area).
  const homeState = getStoreDirectoryState(storeDirectoryState) || getStoreDirectoryState(DEFAULT_STORE_STATE_CODE);
  const homeStateName = homeState.name;
  const homeRegion = homeState.defaultRegion;
  const homeBrowseRegion = homeState.regions.length ? homeRegion : "All";
  const loadedDirectoryStatesRef = useRef(new Set([homeState.code]));
  const [stores, setStores] = useState([]);
  // A deduped directory can omit a saved record ID that still owns reports and sightings.
  const [storeDetailRecords, setStoreDetailRecords] = useState([]);
  const [scoutSubTab, setScoutSubTab] = useState("overview");
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [selectedStoreTargetId, setSelectedStoreId] = useState("");
  const selectedStore = resolveScoutStoreRecord(selectedStoreTargetId, stores, storeDetailRecords, adminMode);
  const selectedStoreId = selectedStore?.id || selectedStoreTargetId;
  const [selectedMapStoreId, setSelectedMapStoreId] = useState("");
  const [scoutOverviewView, setScoutOverviewView] = useState("map");
  const [nearbyPreference] = useNearbyPreference();
  const [selectedState, setSelectedState] = useState('All');
  const [selectedChain, setSelectedChain] = useState("All");
  const [selectedRegion, setSelectedRegion] = useState('All');
  const matchesOverviewArea = useCallback((store) => locationScopeMatch(store, nearbyPreference) && matchesRegionalAreaFilters(store, { state: selectedState, region: selectedRegion }), [selectedState, selectedRegion, nearbyPreference]);
  const [selectedCity, setSelectedCity] = useState("All");
  const [selectedStoreType, setSelectedStoreType] = useState("All");
  const [storeFamilyFilter, setStoreFamilyFilter] = useState("all");
  const [selectedCounty, setSelectedCounty] = useState("All");
  const [selectedConfidence, setSelectedConfidence] = useState("All");
  const [storeQuickFilter, setStoreQuickFilter] = useState("default");
  const [storeSort, setStoreSort] = useState("nickname");
  const [storeSearch, setStoreSearch] = useState("");
  const [storePage, setStorePage] = useState(1);
  const [storeDirectoryView, setStoreDirectoryView] = useState("landing");
  const [storeMoreFiltersOpen, setStoreMoreFiltersOpen] = useState(false);


  const [reports, setReports] = useState([]);
  const [allReports, setAllReports] = useState([]);
  const [showAllRestockHistory, setShowAllRestockHistory] = useState(false);
  const [tidepoolReports, setTidepoolReports] = useState([]);
  const [tidepoolFilter, setTidepoolFilter] = useState("Latest");
  const [tidepoolEvents, setTidepoolEvents] = useState([]);
  const [tidepoolEventFilter, setTidepoolEventFilter] = useState("Upcoming");
  const [bestBuyStockResults, setBestBuyStockResults] = useState([]);
  const [bestBuyStockHistory, setBestBuyStockHistory] = useState([]);
  const [bestBuyStoreStock, setBestBuyStoreStock] = useState([]);
  const [bestBuyAlerts, setBestBuyAlerts] = useState([]);
  const [bestBuyNightlyReports, setBestBuyNightlyReports] = useState([]);
  const [bestBuyNightlySettings, setBestBuyNightlySettings] = useState(BEST_BUY_NIGHTLY_DEFAULTS);
  const [bestBuyForm, setBestBuyForm] = useState({
    query: "pokemon",
    sku: "",
    zip: "23435",
    stockStatus: "Unknown",
  });
  const [bestBuyMessage, setBestBuyMessage] = useState("");
  const [scoutProfile, setScoutProfile] = useState(createDefaultScoutProfile);
  const scoutGuessPoints = getScoutPoints(scoutProfile);
  const canSubmitLegacyScoutGuess = canSubmitScoutGuess({ scoutPoints: scoutGuessPoints });
  const [alertSettings, setAlertSettings] = useState(createDefaultAlertSettings);

  const [eventForm, setEventForm] = useState({
    eventTitle: "",
    eventType: "Kid-friendly Pokemon meetup",
    eventDescription: "",
    hostName: "Local Restocks",
    locationName: "",
    address: "",
    city: "",
    state: homeState.code,
    zip: "",
    onlineEvent: false,
    eventLink: "",
    startDate: "",
    startTime: "",
    endDate: "",
    endTime: "",
    kidFriendly: true,
    freeEvent: true,
    cost: "",
    donationAccepted: false,
    donationDetails: "",
    itemsProvided: "",
    ageRange: "",
    rsvpEnabled: true,
    maxAttendees: "",
  });
  const [items, setItems] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [routeForm, setRouteForm] = useState({
    routeName: "Suggested Route",
    startingZip: "",
    routeGoal: "Highest restock chance",
    region: "All",
    includedGroups: STORE_GROUP_ORDER,
    maxStops: 5,
    maxDistance: "",
    maxTripTime: "",
    selectedStoreIds: [],
    lockedStoreIds: [],
    completed: false,
    notes: "",
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmNotice, setConfirmNotice] = useState("");
  // MUST-11 (Nov 13): collectors see the map, the report feed and their watched
  // stores; the signal/safety side rail and the metric grid are admin-only.
  const fullBoard = Boolean(useContext(ExperiencePresentationContext)?.showAdminTools);

  const [reportPhoto, setReportPhoto] = useState(null);
  const [isEditingStore, setIsEditingStore] = useState(false);
  const [editingReportId, setEditingReportId] = useState(null);
  const [deleteReportTarget, setDeleteReportTarget] = useState(null);
  const [selectedReportTarget, setSelectedReportTarget] = useState(null);
  const reportDetailsRef = useRef(null);
  const reportDetailsOpenerRef = useRef(null);
  const deleteReportOpenerRef = useRef(null);
  const reportDetailsHandoffRef = useRef(false);
  const reportDetailsHistoryRef = useRef(null);
  const reportDetailsHistoryReportsRef = useRef([]);
  const [editingTrackedItemId, setEditingTrackedItemId] = useState(null);
  const [tipImport, setTipImport] = useState({
    screenshotName: "",
    screenshotPreview: "",
    productName: "",
    productCategory: "Pokemon",
    reportDate: "",
    reportTime: "",
    stockStatus: "in_stock",
    quantitySeen: "",
    price: "",
    quantityRemaining: "",
    limitInfo: "",
    sourceName: "",
    extractionConfidence: "",
    notes: "",
    verified: false,
    keepScreenshot: true,
  });
  const [intelImportText, setIntelImportText] = useState("");
  const [intelImportPreview, setIntelImportPreview] = useState([]);
  const [restockIntel, setRestockIntel] = useState([]);

  const [storeForm, setStoreForm] = useState(createBlankStoreForm);
  const targetSubTabKey = typeof targetSubTab === "string" ? targetSubTab : targetSubTab?.tab;
  const targetSubTabId = typeof targetSubTab === "string" ? targetSubTab : targetSubTab?.id;
  const targetSubTabAction = typeof targetSubTab === "string" ? "" : targetSubTab?.action;
  const targetSubTabProductName = typeof targetSubTab === "string" ? "" : targetSubTab?.productName || "";
  const targetSubTabProductId = typeof targetSubTab === "string" ? "" : targetSubTab?.productId || "";
  const targetSubTabProductSnapshot = typeof targetSubTab === "string" ? null : targetSubTab?.productSnapshot || null;
  const targetSubTabReportId = typeof targetSubTab === "string" ? "" : targetSubTab?.reportId || "";
  const targetSubTabStoreId = typeof targetSubTab === "string" ? "" : targetSubTab?.storeId || "";
  const [handledTargetSubTab, setHandledTargetSubTab] = useState({ token: "", reportPending: false });
  const reportsBrowseMode = scoutSubTab === "reports"
    && typeof onQuickReport === "function"
    && !editingReportId
    && !["editReport", "productSighting", "storeCorrection", "addGuess", "importIntel"].includes(targetSubTabAction);


  const storeFilterKey = JSON.stringify([selectedState, selectedChain, selectedRegion, selectedCity, selectedStoreType, selectedCounty, selectedConfidence, storeQuickFilter, storeSearch, storeSort]);
  const [previousStoreFilterKey, setPreviousStoreFilterKey] = useState(storeFilterKey);
  if (previousStoreFilterKey !== storeFilterKey) {
    setPreviousStoreFilterKey(storeFilterKey);
    setStorePage(1);
  }

  const [scoutNow, setScoutNow] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => setScoutNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const [editStoreForm, setEditStoreForm] = useState(createBlankStoreForm);
  const [editStoreSource, setEditStoreSource] = useState(selectedStore);

  const [reportForm, setReportForm] = useState(() => ({
    reportType: "Store Restock Report",
    itemName: "",
    quantitySeen: "",
    price: "",
    note: "",
    reportDate: getScoutReportNowParts().date,
    reportTime: getScoutReportNowParts().time,
    reportedAt: getScoutReportNowParts().iso,
    submittedAt: "",
    timezone: getScoutReportNowParts().timezone,
    reportTimeManuallyEdited: false,
    reportedBy: "Zena",
    verified: true,
    stockStatus: "",
    sourceType: "user_report",
    confidence: "possible",
    visibility: "public",
    evidence: [],
    lat: null,
    lng: null,
    imageUrl: "",
    photoUrls: [],
    aiDetectedItems: [],
    needsReview: false,
    catalogProductId: "",
    catalogProductSnapshot: null,
    manualItemEntry: false,
    itemsSeen: [makeBlankReportItem()],
  }));
  const [reportProductSearch, setReportProductSearch] = useState("");
  const [reportProductSearchCloseSignal, setReportProductSearchCloseSignal] = useState(0);
  const [reportInputMethod, setReportInputMethod] = useState("Manual");
  const [reportWizardStep, setReportWizardStep] = useState(1);
  const [reportRetailer, setReportRetailer] = useState("");
  const [reportStoreSearch, setReportStoreSearch] = useState("");
  const [reportZip, setReportZip] = useState("");
  const [reportLocationPromptOpen, setReportLocationPromptOpen] = useState(true);
  const [missingStoreModalOpen, setMissingStoreModalOpen] = useState(false);
  const [trackedProductsModalOpen, setTrackedProductsModalOpen] = useState(false);
  const [missingStoreForm, setMissingStoreForm] = useState({
    name: "",
    retailer: "",
    address: "",
    city: "",
    region: homeRegion,
    state: homeStateName,
    zip: "",
    notes: "",
  });
  const [dismissedAlertIds, setDismissedAlertIds] = useState([]);

  const [itemForm, setItemForm] = useState({
    category: "Pokémon",
    name: "",
    retailerItemNumber: "",
    sku: "",
    upc: "",
    productUrl: "",
    sourceType: "manual",
    status: "Unknown",
  });

  function resetTrackedItemForm() {
    setEditingTrackedItemId(null);
    setItemForm({
      category: "Pokemon",
      name: "",
      retailerItemNumber: "",
      sku: "",
      upc: "",
      productUrl: "",
      sourceType: "manual",
      status: "Unknown",
    });
  }

  function startEditingTrackedItem(item) {
    setEditingTrackedItemId(item.id);
    setItemForm({
      category: item.category || "Pokemon",
      name: item.name || "",
      retailerItemNumber: item.retailerItemNumber || item.retailer_item_number || "",
      sku: item.sku || "",
      upc: item.upc || "",
      productUrl: item.productUrl || item.product_url || "",
      sourceType: item.sourceType || item.source_type || "manual",
      status: item.status || "Unknown",
    });
    setTrackedProductsModalOpen(true);
  }

  function resetTipImport() {
    setTipImport({
      screenshotName: "",
      screenshotPreview: "",
      productName: "",
      productCategory: "Pokemon",
      reportDate: "",
      reportTime: "",
      stockStatus: "in_stock",
      quantitySeen: "",
      price: "",
      quantityRemaining: "",
      limitInfo: "",
      sourceName: "",
      extractionConfidence: "",
      notes: "",
      verified: false,
      keepScreenshot: true,
    });
  }

  function updateTipImport(field, value) {
    setTipImport((current) => ({ ...current, [field]: value }));
  }

  function handleTipScreenshotUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      setTipImport((current) => ({
        ...current,
        screenshotName: file.name,
        screenshotPreview: String(reader.result || ""),
      }));
      setReportForm((current) => ({
        ...current,
        imageUrl: String(reader.result || ""),
        photoUrls: [String(reader.result || "")].filter(Boolean),
        needsReview: true,
      }));
    };
    reader.readAsDataURL(file);
  }

  function handleGetLocation() {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported on this device.");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setReportForm((prev) => ({
          ...prev,
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        }));
        setReportLocationPromptOpen(false);
      },
      () => {
        setError("Unable to get your location.");
      }
    );
  }

  async function savePhotoFirstScoutReport(imageUrl, imageName = "") {
    const activeStoreId = selectedStoreId;
    if (!activeStoreId) {
      setError("Select a store before adding a photo report.");
      return;
    }

    const store = findStoreRecord(activeStoreId) || {};
    const now = new Date();
    const reportDate = now.toISOString().slice(0, 10);
    const reportTime = now.toTimeString().slice(0, 5);
    const photoNote = reportForm.note?.trim() || "Photo uploaded. Items not identified yet.";
    const status = reportForm.stockStatus || "unknown";
    const reportPayload = {
      storeId: activeStoreId,
      storeName: store.nickname || store.name || "",
      retailer: store.chain || store.storeGroup || "",
      city: store.city || "",
      region: store.region || "",
      reportType: "Photo shelf report",
      stockStatus: status,
      stock_status: status,
      itemName: "",
      quantitySeen: "",
      price: "",
      note: photoNote,
      reportDate,
      reportTime,
      reportedAt: now.toISOString(),
      reported_at: now.toISOString(),
      submittedAt: now.toISOString(),
      submitted_at: now.toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
      reportedBy: reportForm.reportedBy || "Zena",
      verified: false,
      verificationStatus: "needs_review",
      lat: reportForm.lat,
      lng: reportForm.lng,
      imageUrl,
      photoUrls: [imageUrl],
      photo_urls: [imageUrl],
      photoName: imageName,
      photo_name: imageName,
      itemsSeen: [],
      items_seen: [],
      aiDetectedItems: [],
      ai_detected_items: [],
      needsReview: true,
      needs_review: true,
      reportLevel: "photo",
      sourceType: "photo_report",
      source_type: "photo_report",
      confidence: "confirmed",
      visibility: "public",
      adminReviewVisible: true,
      admin_review_visible: true,
      adminVisibilityDisclosedAt: now.toISOString(),
      admin_visibility_disclosed_at: now.toISOString(),
      evidence: [{
        type: "photo",
        url: imageUrl,
        transcript: "",
        submittedBy: "user",
        private: false,
        adminReviewVisible: true,
      }],
    };

    if (BETA_LOCAL_SCOUT) {
      const saved = readScoutLocalStorage();
      const newReport = {
        ...reportPayload,
        id: makeScoutId("report"),
        createdAt: now.toISOString(),
      };
      const nextReports = [newReport, ...(saved.reports || [])];
      const nextStores = stores.map((candidate) =>
        candidate.id === activeStoreId
          ? { ...candidate, status: scoutStockStoreStatus(status), lastRestock: reportDate }
          : candidate
      );
      saveLocalScout({ stores: nextStores, reports: nextReports });
      setStores(nextStores);
      setAllReports(nextReports);
      setReports(nextReports.filter((report) => getReportStoreId(report) === activeStoreId));
      resetReportForm();
      setError("Photo report saved. Items not identified yet.");
      return;
    }

    try {
      await createReport(activeStoreId, reportPayload);
      resetReportForm();
      await loadStoreDetails(activeStoreId);
      await loadStores();
      setError("Photo report saved. Items not identified yet.");
    } catch (err) {
      setError(err.message || "Failed to save photo report");
    }
  }

  function handlePhotoFirstReportUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const imageUrl = String(reader.result || "");
      setReportPhoto({ name: file.name, preview: imageUrl });
      setReportForm((current) => ({
        ...current,
        imageUrl,
        photoUrls: [imageUrl],
        stockStatus: current.stockStatus || "unknown",
        needsReview: true,
      }));
      savePhotoFirstScoutReport(imageUrl, file.name);
    };
    reader.readAsDataURL(file);
    event.target.value = "";
  }

  async function loadStores() {
    if (BETA_LOCAL_SCOUT) {
      const directoryStates = [...loadedDirectoryStatesRef.current];
      const statewideSeedStores = await loadStoreDirectories(directoryStates)
        .catch(() => (directoryStates.includes("VA") ? VIRGINIA_FALLBACK_STORES : []));
      let storageError = null;
      let envelope = {};
      try { envelope = readScoutStoreEnvelope(); } catch (error) { storageError = error; }
      const saved = sanitizeScoutLocalData(envelope);
      registerDirectoryStores(statewideSeedStores.map((store) => normalizeImportedStore(store)));
      const sourceStores = [...statewideSeedStores, ...(saved.stores || [])];
      const detailRecords = new Map();
      sourceStores.forEach((store, index) => {
        const record = normalizeStoreDetailRecord(store);
        detailRecords.set(String(record.id), { record, saved: index >= statewideSeedStores.length });
      });
      const savedStores = dedupeStoresByChainAddress(sourceStores)
        .map((store) => normalizeImportedStore(store));
      const savedReports = saved.reports || [];
      const savedTidepoolReports = saved.tidepoolReports || [];
      const savedTidepoolEvents = saved.tidepoolEvents || [];
      const savedBestBuyStockResults = saved.bestBuyStockResults || [];
      const savedBestBuyStockHistory = saved.bestBuyStockHistory || [];
      const savedBestBuyStoreStock = saved.bestBuyStoreStock || [];
      const savedBestBuyAlerts = saved.bestBuyAlerts || [];
      const savedBestBuyNightlyReports = saved.bestBuyNightlyReports || [];
      const savedBestBuyNightlySettings = { ...BEST_BUY_NIGHTLY_DEFAULTS, ...(saved.bestBuyNightlySettings || {}) };
      const savedScoutProfile = saved.scoutProfile || createDefaultScoutProfile();
      const savedAlertSettings = { ...createDefaultAlertSettings(), ...(saved.alertSettings || {}) };
      const savedRestockIntel = saved.restockIntel?.length ? saved.restockIntel : shouldUseDropRadarSeed(saved) ? SCOUT_HISTORICAL_INTEL_SEED : [];
      const savedRestockPatterns = saved.restockPatterns?.length ? saved.restockPatterns : buildScoutRestockPatterns(savedRestockIntel);
      try {
      if (!storageError && !saved.stores?.length) {
        localStorage.setItem(
          SCOUT_STORAGE_KEY,
          JSON.stringify({
            ...envelope,
            stores: compactSavedStores(savedStores),
            reports: savedReports,
            tidepoolReports: savedTidepoolReports,
            tidepoolEvents: savedTidepoolEvents,
            bestBuyStockResults: savedBestBuyStockResults,
            bestBuyStockHistory: savedBestBuyStockHistory,
            bestBuyStoreStock: savedBestBuyStoreStock,
            bestBuyAlerts: savedBestBuyAlerts,
            bestBuyNightlyReports: savedBestBuyNightlyReports,
            bestBuyNightlySettings: savedBestBuyNightlySettings,
            scoutProfile: savedScoutProfile,
            alertSettings: savedAlertSettings,
            restockIntel: savedRestockIntel,
            restockPatterns: savedRestockPatterns,
            storeAliases: SCOUT_STORE_ALIASES,
            items: saved.items || [],
            routes: saved.routes || [],
          })
        );
      } else if (!storageError && compactSavedStores(saved.stores).length < saved.stores.length) {
        localStorage.setItem(SCOUT_STORAGE_KEY, JSON.stringify({ ...envelope, stores: compactSavedStores(saved.stores) }));
      } else if (!storageError && shouldUseDropRadarSeed(saved) && (!saved.restockIntel?.length || !saved.restockPatterns?.length)) {
        localStorage.setItem(
          SCOUT_STORAGE_KEY,
          JSON.stringify({
            ...envelope,
            restockIntel: savedRestockIntel,
            restockPatterns: savedRestockPatterns,
            storeAliases: saved.storeAliases?.length ? saved.storeAliases : SCOUT_STORE_ALIASES,
          })
        );
      }
      } catch (error) { storageError = error; }
      setStoreDetailRecords([...detailRecords.values()]);
      setStores(savedStores);
      setAllReports(savedReports);
      setTidepoolReports(savedTidepoolReports);
      setTidepoolEvents(savedTidepoolEvents);
      setBestBuyStockResults(savedBestBuyStockResults);
      setBestBuyStockHistory(savedBestBuyStockHistory);
      setBestBuyStoreStock(savedBestBuyStoreStock);
      setBestBuyAlerts(savedBestBuyAlerts);
      setBestBuyNightlyReports(savedBestBuyNightlyReports);
      setBestBuyNightlySettings(savedBestBuyNightlySettings);
      setScoutProfile(savedScoutProfile);
      setAlertSettings(savedAlertSettings);
      setRestockIntel(savedRestockIntel);
      setRoutes(saved.routes || []);
      setError(storageError ? "Saved restock data could not be loaded or updated. Existing data was left unchanged; the public store directory is still available." : "");
      setLoading(false);

      return;
    }

    try {
      setLoading(true);
      const data = await getStores();
      setStores(data);
      setError("");

    } catch (err) {
      setError(err.message || "Failed to load stores");
    } finally {
      setLoading(false);
    }
  }

  async function loadStoreDetails(storeId) {
    if (!storeId) return;
    if (BETA_LOCAL_SCOUT) {
      const saved = readScoutLocalStorage();
      const savedReports = saved.reports || [];
      setAllReports(savedReports);
      setReports(savedReports.filter((report) => getReportStoreId(report) === storeId));
      setItems((saved.items || []).filter((item) => item.storeId === storeId));
      return;
    }

    try {
      const [reportData, itemData] = await Promise.all([
        getReports(storeId),
        getTrackedItems(storeId),
      ]);
      setReports(reportData);
      setItems(itemData);
    } catch (err) {
      setError(err.message || "Failed to load store details");
    }
  }

  useEffect(() => {
    loadStores();
  }, []);

  // Follow the user's Restocks state when it changes in settings or onboarding.
  const previousHomeStateRef = useRef(homeState.code);
  useEffect(() => {
    if (previousHomeStateRef.current === homeState.code) return;
    previousHomeStateRef.current = homeState.code;
    setSelectedState('All');
    setSelectedRegion('All');
  }, [homeState.code, homeStateName, homeBrowseRegion]);

  // Load a state's directory the first time it is selected.
  useEffect(() => {
    const code = normalizeStoreStateCode(selectedState);
    if (!code || loadedDirectoryStatesRef.current.has(code)) return;
    loadedDirectoryStatesRef.current.add(code);
    loadStores();
  }, [selectedState]);

  // Load the states around the area chosen in Restocks ("near Austin, TX" needs
  // Texas even when home is Virginia), the first time that area is chosen.
  useEffect(() => {
    const area = nearbyPreference.mode === 'nearby' ? nearbyPreference.area : null;
    if (!area) return;
    const missing = storeStatesNear(area.lat, area.lng, nearbyPreference.radius).filter((code) => !loadedDirectoryStatesRef.current.has(code));
    if (!missing.length) return;
    missing.forEach((code) => loadedDirectoryStatesRef.current.add(code));
    loadStores();
  }, [nearbyPreference]);

  useEffect(() => {
    if (selectedStoreId) {
      loadStoreDetails(selectedStoreId);
    }
  }, [selectedStoreId]);

  useEffect(() => {
    function handleScoutEscape(event) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (deleteReportTarget) {
        setDeleteReportTarget(null);
        return;
      }
      if (selectedReportTarget) {
        dismissReportDetails();
      }
    }
    window.addEventListener("keydown", handleScoutEscape);
    return () => window.removeEventListener("keydown", handleScoutEscape);
  }, [deleteReportTarget, selectedReportTarget]);

  useEffect(() => {
    if (!selectedReportTarget) return undefined;
    const dialog = reportDetailsRef.current;
    if (!dialog) return undefined;
    const opener = reportDetailsOpenerRef.current;
    const previousOverflow = document.body.style.overflow;
    reportDetailsHandoffRef.current = false;
    document.body.style.overflow = "hidden";
    dialog.querySelector(".modal-close-button")?.focus({ preventScroll: true });
    const trapFocus = (event) => {
      if (event.key !== "Tab" || document.querySelector(".scout-delete-confirm-sheet")) return;
      const controls = [...dialog.querySelectorAll("button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex='-1'])")]
        .filter((node) => node.getClientRects().length && getComputedStyle(node).visibility !== "hidden");
      const first = controls[0];
      const last = controls.at(-1);
      if (!first) return;
      if (!dialog.contains(document.activeElement) || (!event.shiftKey && document.activeElement === last) || (event.shiftKey && document.activeElement === first)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", trapFocus);
    return () => {
      document.removeEventListener("keydown", trapFocus);
      document.body.style.overflow = previousOverflow;
      if (!reportDetailsHandoffRef.current && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [selectedReportTarget]);

  function openReportDetails(report, trigger = document.activeElement) {
    const menu = trigger?.closest?.(".overflow-menu") || document.querySelector(".overflow-menu.open");
    reportDetailsOpenerRef.current = menu?.querySelector(".overflow-menu-button") || trigger;
    reportDetailsHistoryRef.current?.open(report);
  }

  function dismissReportDetails(after) {
    const controller = reportDetailsHistoryRef.current;
    if (controller) controller.dismiss(after);
    else setSelectedReportTarget(null);
  }

  function findStoreRecord(storeId) {
    return resolveScoutStoreRecord(storeId, stores, storeDetailRecords, adminMode);
  }

  function renderStoreExpansionBadges(store = {}, options = {}) {
    const normalized = normalizeStoreExpansionFields(store);
    const badges = [
      ...(normalized.locationType && normalized.locationType !== "Big Box Retailer"
        ? [{ key: "locationType", label: normalized.locationType, tone: "type" }]
        : []),
      ...getStoreFamilyFriendlyBadges(normalized),
    ];
    if (!badges.length) return null;
    return (
      <div className={`store-expansion-badges ${options.compact ? "compact" : ""}`}>
        {badges.map((badge) => (
          <span key={badge.key} className={`store-expansion-badge store-expansion-badge-${badge.tone || "muted"}`}>
            {badge.label}
          </span>
        ))}
      </div>
    );
  }

  function renderStoreExpansionAdminFields(form, setForm) {
    const toggleRows = [
      ["familyFriendlyApproved", "Family-friendly approved"],
      ["supportsKidsAccess", "Supports kids access"],
      ["supportsMsrpOrReasonablePricing", "Supports reasonable pricing"],
      ["agreedToCommunityMotto", "Agreed to community motto"],
      ["offersKidEvents", "Offers kid events"],
      ["offersTradeNights", "Offers trade nights"],
      ["featuredPartner", "Featured partner"],
      ["advertisingPartner", "Advertising partner"],
    ];
    return (
      <>
        <select
          style={styles.input}
          value={form.storeType || form.store_type || form.type || "Big Box Retailer"}
          onChange={(event) => setForm((current) => ({
            ...current,
            storeType: event.target.value,
            store_type: event.target.value,
            type: event.target.value,
          }))}
        >
          {STORE_LOCATION_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
        </select>
        <div className="store-expansion-admin-grid">
          {toggleRows.map(([field, label]) => (
            <label key={field} className="store-expansion-toggle">
              <input
                type="checkbox"
                checked={Boolean(form[field])}
                onChange={(event) => setForm((current) => ({ ...current, [field]: event.target.checked }))}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <textarea
          style={styles.textarea}
          value={form.partnerNotes || ""}
          onChange={(event) => setForm((current) => ({ ...current, partnerNotes: event.target.value }))}
          placeholder="Partner notes, mission fit, event details, or pricing context"
        />
      </>
    );
  }

  function resetReportForm() {
    const nowParts = getScoutReportNowParts();
    setEditingReportId(null);
    setReportPhoto(null);
    setReportForm({
      reportType: "Store Restock Report",
      itemName: "",
      quantitySeen: "",
      price: "",
      note: "",
      reportDate: nowParts.date,
      reportTime: nowParts.time,
      reportedAt: nowParts.iso,
      submittedAt: "",
      timezone: nowParts.timezone,
      reportTimeManuallyEdited: false,
      reportedBy: "Zena",
      verified: true,
      stockStatus: "",
      sourceType: "user_report",
      confidence: "possible",
      visibility: "public",
      evidence: [],
      lat: null,
      lng: null,
      imageUrl: "",
      photoUrls: [],
      aiDetectedItems: [],
      needsReview: false,
      catalogProductId: "",
      catalogProductSnapshot: null,
      manualItemEntry: false,
      itemsSeen: [makeBlankReportItem()],
    });
    setReportProductSearch("");
    setReportProductSearchCloseSignal((value) => value + 1);
    setReportWizardStep(1);
    setReportRetailer("");
    setReportStoreSearch("");
    setReportZip("");
    setReportLocationPromptOpen(true);
  }

  function startEditingReport(report) {
    // The app owns the canonical saved record and its permission-checked details
    // editor, including manual locations and indirect screenshot provenance.
    if (typeof onEditReport === "function") return onEditReport(report);
    setEditingReportId(report.id);
    setReportPhoto(null);
    const productSnapshot = report.catalogProductSnapshot || report.catalog_product_snapshot || null;
    const itemName = report.itemName || report.item_name || report.manualItemName || "";
    const itemsSeen = normalizeReportItemsForForm(report);
    const reportStoreId = getReportStoreId(report);
    const reportStore = findStoreRecord(reportStoreId);
    if (reportStoreId) setSelectedStoreId(reportStoreId);
    setReportRetailer(normalizeReportRetailer(getReportRetailer(reportStore || report)));
    setReportStoreSearch("");
    setReportWizardStep(5);
    setReportForm({
      reportType: report.reportType || report.report_type || "Restock sighting",
      itemName: itemName || itemsSeen[0]?.productName || "",
      quantitySeen: report.quantitySeen || report.quantity_seen || itemsSeen[0]?.quantity || "",
      price: report.price || itemsSeen[0]?.price || "",
      note: report.note || "",
      reportDate: getReportDate(report),
      reportTime: getReportTime(report),
      reportedAt: report.reportedAt || report.reported_at || report.createdAt || report.created_at || "",
      submittedAt: report.submittedAt || report.submitted_at || "",
      timezone: report.timezone || "",
      reportTimeManuallyEdited: true,
      reportedBy: report.reportedBy || report.reported_by || "Zena",
      verified: Boolean(report.verified),
      stockStatus: report.stockStatus || report.stock_status || "",
      sourceType: report.sourceType || report.source_type || "user_report",
      confidence: report.confidence || "possible",
      visibility: report.visibility || "public",
      evidence: Array.isArray(report.evidence) ? report.evidence : [],
      lat: report.lat || null,
      lng: report.lng || null,
      imageUrl: report.imageUrl || report.image_url || "",
      photoUrls: getScoutReportPhotoUrls(report),
      aiDetectedItems: Array.isArray(report.aiDetectedItems)
        ? report.aiDetectedItems
        : Array.isArray(report.ai_detected_items)
          ? report.ai_detected_items
          : [],
      needsReview: Boolean(report.needsReview || report.needs_review),
      catalogProductId: report.catalogProductId || report.catalog_product_id || productSnapshot?.id || "",
      catalogProductSnapshot: productSnapshot,
      manualItemEntry: !(report.catalogProductId || report.catalog_product_id || productSnapshot?.id),
      itemsSeen,
    });
    setReportProductSearch(itemName || itemsSeen[0]?.productName || "");
  }




  function enableManualReportItem() {
    updateReportItem(0, {
      productId: "",
      productName: reportProductSearch || reportForm.itemsSeen?.[0]?.productName || reportForm.itemName,
      catalogProductSnapshot: null,
      manualItemEntry: true,
    });
    setReportProductSearchCloseSignal((value) => value + 1);
  }

  function selectReportTypeOption(option) {
    setReportForm((current) => ({
      ...current,
      reportType: option.reportType,
      stockStatus: option.stockStatus,
      confidence: option.confidence || current.confidence,
      sourceType: option.sourceType || current.sourceType,
      visibility: option.visibility || current.visibility,
      needsReview: Boolean(option.needsReview) || current.needsReview,
    }));
    setReportWizardStep((step) => Math.max(step, 2));
  }

  function selectReportRetailer(retailer) {
    setReportRetailer(retailer);
    setSelectedStoreId("");
    setReportStoreSearch("");
    setReportWizardStep(3);
  }

  function selectReportStore(store) {
    if (!store?.id) return;
    setSelectedStoreId(store.id);
    setReportRetailer(normalizeReportRetailer(getReportRetailer(store)));
    setReportWizardStep(4);
  }

  function updateReportItem(index, patch) {
    setReportForm((current) => {
      const itemsSeen = (current.itemsSeen?.length ? current.itemsSeen : [makeBlankReportItem()]).map((item, itemIndex) => (
        itemIndex === index ? { ...item, ...patch } : item
      ));
      const firstItem = itemsSeen[0] || makeBlankReportItem();
      return {
        ...current,
        itemsSeen,
        itemName: firstItem.productName || "",
        quantitySeen: firstItem.quantity || "",
        price: firstItem.price || "",
        catalogProductId: firstItem.productId || "",
        catalogProductSnapshot: firstItem.catalogProductSnapshot || null,
        manualItemEntry: Boolean(firstItem.manualItemEntry),
      };
    });
  }

  function addReportItem() {
    setReportForm((current) => ({
      ...current,
      itemsSeen: [...(current.itemsSeen?.length ? current.itemsSeen : [makeBlankReportItem()]), makeBlankReportItem()],
    }));
  }

  function removeReportItem(index) {
    setReportForm((current) => {
      const itemsSeen = (current.itemsSeen || []).filter((_, itemIndex) => itemIndex !== index);
      const nextItems = itemsSeen.length ? itemsSeen : [makeBlankReportItem()];
      const firstItem = nextItems[0] || makeBlankReportItem();
      return {
        ...current,
        itemsSeen: nextItems,
        itemName: firstItem.productName || "",
        quantitySeen: firstItem.quantity || "",
        price: firstItem.price || "",
        catalogProductId: firstItem.productId || "",
        catalogProductSnapshot: firstItem.catalogProductSnapshot || null,
        manualItemEntry: Boolean(firstItem.manualItemEntry),
      };
    });
  }

  function selectReportCatalogProductForItem(index, suggestion) {
    const product = suggestion?.product || null;
    const nextLabel = suggestion?.searchValue || suggestion?.label || "";
    if (!product?.id) {
      updateReportItem(index, {
        productName: nextLabel,
        productId: "",
        productType: "",
        catalogProductSnapshot: null,
        manualItemEntry: true,
      });
      if (index === 0) setReportProductSearch(nextLabel);
      return;
    }

    const title = scoutCatalogTitle(product);
    updateReportItem(index, {
      productId: product.id,
      productName: title,
      productType: product.productType || product.product_type || product.sealedProductType || product.sealed_product_type || "",
      catalogProductSnapshot: product,
      manualItemEntry: false,
    });
    if (index === 0) setReportProductSearch(title);
    setReportProductSearchCloseSignal((value) => value + 1);
  }

function saveLocalScout(next) {
  const saved = readScoutLocalStorage();
  const merged = { ...saved, ...next };
  if (merged.stores) merged.stores = compactSavedStores(merged.stores);
  localStorage.setItem(SCOUT_STORAGE_KEY, JSON.stringify(merged));
}

function saveStoreDetailPatch(storeId, makePatch) {
  try {
    const listed = stores.find((store) => String(store.id) === String(storeId));
    const source = storeDetailRecords.find((entry) => String(entry.record.id) === String(storeId))
      || (listed ? { record: listed, saved: true } : null);
    if (!source || !isStoreActiveForViewer(source.record, { admin: adminMode })) throw new Error("This store is unavailable.");
    const saved = readScoutStoreEnvelope();
    const savedStores = saved.stores || [];
    const matches = savedStores.filter((store) => String(normalizeImportedStore(store).id) === String(storeId));
    if (matches.length > 1) throw new Error("This store has duplicate saved IDs. Review the directory before saving.");
    if (!matches.length && source.saved) throw new Error("This saved store was removed. Reload the directory before saving.");
    const current = matches[0] || source.record;
    if (!isStoreActiveForViewer(current, { admin: adminMode })) throw new Error("This store is unavailable.");
    const nextRecord = { ...current, ...makePatch(current) };
    for (const key of ["id", "storeId", "store_id"]) {
      if (Object.prototype.hasOwnProperty.call(current, key)) nextRecord[key] = current[key];
    }
    const nextStores = matches.length
      ? savedStores.map((store) => store === current ? nextRecord : store)
      : [...savedStores, nextRecord];
    saveLocalScout({ ...saved, stores: nextStores });
    const record = normalizeStoreDetailRecord(nextRecord);
    setStoreDetailRecords((records) => records.some((entry) => String(entry.record.id) === String(storeId))
      ? records.map((entry) => String(entry.record.id) === String(storeId) ? { record, saved: true } : entry)
      : [...records, { record, saved: true }]);
    setStores((records) => records.map((store) => String(store.id) === String(storeId) ? record : store));
    return true;
  } catch (error) {
    setError(`Store changes were not saved. ${error.message || "Please try again."}`);
    return false;
  }
}

function submitSharedDataSuggestion(input, setMessage) {
  const disclosedAt = new Date().toISOString();
  const result = submitSuggestion({
    userId: LOCAL_SCOUT_USER_ID,
    displayName: "Local Restocks",
    source: "scout",
    adminReviewVisible: true,
    admin_review_visible: true,
    adminVisibilityDisclosedAt: disclosedAt,
    admin_visibility_disclosed_at: disclosedAt,
    ...input,
    submittedData: addAdminReviewDisclosure(input.submittedData || {}, disclosedAt),
  });
  if (!result.ok && result.reason === "duplicate") {
    setMessage?.("A similar suggestion is already under review.");
    return null;
  }
  setMessage?.("Suggestion submitted for admin review.");
  return result.suggestion;
}



// Region for a missing-store suggestion: a known region of its directory
// state, or free text for states without a directory.
function missingStoreFormRegion(form = {}) {
  const regions = storeRegionsForState(form.state);
  if (regions.length) return regions.includes(form.region) ? form.region : defaultStoreRegionForState(form.state);
  return storeStateForRegion(form.region) ? "" : (form.region || "");
}

function submitMissingStoreForReview(event) {
  event.preventDefault();
  const name = missingStoreForm.name.trim();
  if (!name) {
    setError("Add a store name before submitting it for review.");
    return;
  }
  const now = new Date().toISOString();
  const reviewStore = normalizeImportedStore({
    id: makeScoutId("store-review"),
    name,
    nickname: name,
    chain: missingStoreForm.retailer || "Needs Review",
    retailer: missingStoreForm.retailer || "Needs Review",
    storeGroup: missingStoreForm.retailer || "Other",
    address: missingStoreForm.address,
    city: missingStoreForm.city,
    // A91 (2026-11-01): stores outside the directory states can be suggested too.
    state: missingStoreForm.state || homeStateName,
    region: missingStoreFormRegion(missingStoreForm),
    zip: missingStoreForm.zip,
    notes: missingStoreForm.notes,
    source: "user-review",
    sourceType: "manual",
    lastUpdated: now,
    lastVerified: "Needs review",
    pokemonConfidence: "unknown",
    pokemonStockLikelihood: "unknown",
    carriesPokemonLikely: false,
    isActive: false,
    userAdded: true,
    reviewStatus: "pending",
  });
  const suggestion = submitSharedDataSuggestion({
    suggestionType: SUGGESTION_TYPES.ADD_MISSING_STORE,
    targetTable: "stores",
    submittedData: reviewStore,
    notes: missingStoreForm.notes || "Submitted from Restocks missing store flow.",
  }, setError);
  if (!suggestion) return;
  setMissingStoreForm({ name: "", retailer: "", address: "", city: "", region: homeRegion, state: homeStateName, zip: "", notes: "" });
  setMissingStoreModalOpen(false);
  setError("Missing store submitted for admin review. It will not appear publicly until approved.");
}

function saveTidepoolReports(nextReports) {
  setTidepoolReports(nextReports);
  saveLocalScout({ tidepoolReports: nextReports });
}

function saveTidepoolEvents(nextEvents) {
  setTidepoolEvents(nextEvents);
  saveLocalScout({ tidepoolEvents: nextEvents });
}

function saveBestBuyStock(next) {
  setBestBuyStockResults(next.results ?? bestBuyStockResults);
  setBestBuyStockHistory(next.history ?? bestBuyStockHistory);
  setBestBuyStoreStock(next.storeStock ?? bestBuyStoreStock);
  setBestBuyAlerts(next.alerts ?? bestBuyAlerts);
  setBestBuyNightlyReports(next.nightlyReports ?? bestBuyNightlyReports);
  setBestBuyNightlySettings(next.nightlySettings ?? bestBuyNightlySettings);
  saveLocalScout({
    bestBuyStockResults: next.results ?? bestBuyStockResults,
    bestBuyStockHistory: next.history ?? bestBuyStockHistory,
    bestBuyStoreStock: next.storeStock ?? bestBuyStoreStock,
    bestBuyAlerts: next.alerts ?? bestBuyAlerts,
    bestBuyNightlyReports: next.nightlyReports ?? bestBuyNightlyReports,
    bestBuyNightlySettings: next.nightlySettings ?? bestBuyNightlySettings,
  });
}

function saveScoutProfile(nextProfile) {
  setScoutProfile(nextProfile);
  saveLocalScout({ scoutProfile: nextProfile });
}

function updateAlertSetting(field, value) {
  const next = { ...alertSettings, [field]: value };
  setAlertSettings(next);
  if (field === "autoOpenDropWebsite") {
    try {
      localStorage.setItem(AUTO_OPEN_DROP_WEBSITE_STORAGE_KEY, value ? "true" : "false");
    } catch (error) {
      console.warn("Unable to save auto-open drop preference", error);
    }
  }
  saveLocalScout({ alertSettings: next });
}

// Audit 2026-11-14: no automatic redirect to a retailer when a drop is detected (too close to
// auto-checkout, and it navigated away without a tap). Opening the site is always a tap.
function openWebsiteWhenDropDetected() {}

function openDropWebsiteFromUserAction(drop) {
  const url = getDropWebsiteUrl(drop);
  window.location.assign(url);
}

function updateBestBuySetting(field, value) {
  const next = { ...bestBuyNightlySettings, [field]: value };
  setBestBuyNightlySettings(next);
  saveLocalScout({ bestBuyNightlySettings: next });
}

function extractBestBuyApiRows(payload) {
  if (!payload || payload.error) return [];
  if (Array.isArray(payload)) return payload.filter((item) => item && !item.error);
  const rows = [];
  if (Array.isArray(payload.products)) rows.push(...payload.products);
  ["local", "online", "product"].forEach((key) => {
    if (payload[key] && !payload[key].error) rows.push(payload[key]);
  });
  if (payload.bestBuySku || payload.sku || payload.productName || payload.name) rows.push(payload);
  return rows.filter((item, index, list) => {
    if (!item || item.error) return false;
    const key = `${item.bestBuySku || item.sku || item.productName || item.name}-${item.storeId || item.zipChecked || ""}`;
    return list.findIndex((candidate) => `${candidate.bestBuySku || candidate.sku || candidate.productName || candidate.name}-${candidate.storeId || candidate.zipChecked || ""}` === key) === index;
  });
}

async function syncBestBuyStock(mode = "search") {
  if (!adminMode) {
    setBestBuyMessage("Best Buy live lookup is not connected yet. No sample stock rows were created.");
    return;
  }
  const zip = bestBuyForm.zip || bestBuyNightlySettings.zip;
  setBestBuyMessage("Checking Best Buy...");
  let pulled = [];
  let liveSourceUsed = false;

  try {
    const payload = mode === "sku" && bestBuyForm.sku
      ? await getBestBuyAvailabilityApi(bestBuyForm.sku, zip)
      : await searchBestBuyProductsApi(bestBuyForm.query || "pokemon tcg");
    pulled = extractBestBuyApiRows(payload);
    liveSourceUsed = pulled.some((item) => item.sourceStatus === "live" || item.sourceType === "bestbuy_api");
  } catch {
    pulled = [];
  }

  if (!pulled.length) {
    setBestBuyMessage("No Best Buy matches returned from the live backend. No sample stock rows were created.");
    return;
  }

  let nextResults = bestBuyStockResults;
  let nextHistory = bestBuyStockHistory;
  let nextStoreStock = bestBuyStoreStock;
  let nextAlerts = bestBuyAlerts;
  let nextTidepoolReports = tidepoolReports;
  let dropToOpen = null;

  pulled.forEach((rawResult) => {
    const previous = bestBuyStockResults.find((item) =>
      String(item.bestBuySku) === String(rawResult.bestBuySku) &&
      String(item.storeId || item.zipChecked) === String(rawResult.storeId || rawResult.zipChecked)
    );
    const cachedResult = cacheBestBuyStockResult(nextResults, rawResult)[0];
    nextResults = cacheBestBuyStockResult(nextResults, cachedResult);
    nextHistory = saveBestBuyStockHistory(nextHistory, cachedResult, previous);
    nextStoreStock = updateStoreStockFromBestBuy(nextStoreStock, cachedResult, nextHistory);
    const alert = createBestBuyStockAlert(cachedResult);
    if (alert) {
      nextAlerts = [alert, ...nextAlerts].slice(0, 25);
      if (!dropToOpen) dropToOpen = { ...cachedResult, ...alert };
    }
    if (/available|in stock|limited|shipping/i.test(`${cachedResult.stockStatus} ${cachedResult.onlineAvailability} ${cachedResult.pickupAvailability}`)) {
      nextTidepoolReports = [createTidepoolReportFromBestBuyAvailability(cachedResult), ...nextTidepoolReports].slice(0, 80);
    }
  });

  saveBestBuyStock({ results: nextResults, history: nextHistory, storeStock: nextStoreStock, alerts: nextAlerts });
  saveTidepoolReports(nextTidepoolReports);
  setBestBuyMessage(liveSourceUsed
    ? `Best Buy API checked ${pulled.length} item(s). Official API data is still treated as availability intel until confirmed.`
    : `Best Buy beta sync checked ${pulled.length} item(s). Live source did not report official API status.`);
  openWebsiteWhenDropDetected(dropToOpen);
}

function addManualBestBuyStock() {
  if (!bestBuyForm.sku && !bestBuyForm.query) return;
  const manual = normalizeBestBuyStockResult({
    bestBuySku: bestBuyForm.sku || makeScoutId("manual-sku"),
    productName: bestBuyForm.query || "Manual Best Buy Pokemon item",
    zipChecked: bestBuyForm.zip || bestBuyNightlySettings.zip,
    stockStatus: bestBuyForm.stockStatus,
    onlineAvailability: bestBuyForm.stockStatus,
    pickupAvailability: bestBuyForm.stockStatus,
    shippingAvailability: bestBuyForm.stockStatus,
    sourceType: "manual",
    sourceStatus: "manual",
  });
  let nextResults = cacheBestBuyStockResult(bestBuyStockResults, manual);
  let nextHistory = saveBestBuyStockHistory(bestBuyStockHistory, manual, bestBuyStockResults.find((item) => item.bestBuySku === manual.bestBuySku));
  let nextStoreStock = updateStoreStockFromBestBuy(bestBuyStoreStock, manual, nextHistory);
  saveBestBuyStock({ results: nextResults, history: nextHistory, storeStock: nextStoreStock });
  setBestBuyMessage("Manual Best Buy stock row saved for beta tracking.");
}

function generateBestBuyNightlyReportNow() {
  const report = generateNightlyBestBuyStockReport({
    results: bestBuyStockResults,
    history: bestBuyStockHistory,
    settings: bestBuyNightlySettings,
  });
  const delivery = sendNightlyBestBuyStockReport(report);
  const nextReports = [delivery.report, ...bestBuyNightlyReports].slice(0, 20);
  const nextAlerts = [
    {
      alertId: makeScoutId("bestbuy-nightly-alert"),
      type: "New nightly report available",
      title: "Best Buy nightly report",
      message: report.summary,
      sourceStatus: report.sourceStatus,
      createdAt: new Date().toISOString(),
    },
    ...bestBuyAlerts,
  ].slice(0, 25);
  saveBestBuyStock({ nightlyReports: nextReports, alerts: nextAlerts });
  setBestBuyMessage(delivery.message);
}


function updateEventForm(field, value) {
  setEventForm((current) => ({ ...current, [field]: value }));
}

function resetEventForm(nextHostName = scoutProfile.displayName || "Local Restocks") {
  setEventForm({
    eventTitle: "",
    eventType: "Kid-friendly Pokemon meetup",
    eventDescription: "",
    hostName: nextHostName,
    locationName: "",
    address: "",
    city: "",
    state: homeState.code,
    zip: "",
    onlineEvent: false,
    eventLink: "",
    startDate: "",
    startTime: "",
    endDate: "",
    endTime: "",
    kidFriendly: true,
    freeEvent: true,
    cost: "",
    donationAccepted: false,
    donationDetails: "",
    itemsProvided: "",
    ageRange: "",
    rsvpEnabled: true,
    maxAttendees: "",
  });
}

function submitTidepoolEvent(event) {
  event.preventDefault();
  if (!eventForm.eventTitle.trim() || !eventForm.eventDescription.trim()) {
    setError("Add an event title and description before submitting.");
    return;
  }
  const newEvent = makeTidepoolEvent({
    ...eventForm,
    userId: LOCAL_SCOUT_USER_ID,
    organizerName: eventForm.hostName,
    eventStatus: "pending",
    verificationStatus: "pending",
    sourceType: "user",
    attendeeCount: 0,
  });
  const nextEvents = [newEvent, ...tidepoolEvents];
  const nextProfile = {
    ...scoutProfile,
    displayName: eventForm.hostName || scoutProfile.displayName,
    rewardPoints: Number(scoutProfile.rewardPoints || 0) + 3,
    lastReportDate: new Date().toISOString(),
  };
  saveTidepoolEvents(nextEvents);
  saveScoutProfile(nextProfile);
  resetEventForm(nextProfile.displayName);
  setTidepoolEventFilter("My Events");
  setError("");
}

function updateTidepoolEvent(eventId, updater) {
  const nextEvents = tidepoolEvents.map((item) =>
    item.eventId === eventId ? updater(item) : item
  );
  saveTidepoolEvents(nextEvents);
}

function rsvpTidepoolEvent(eventId) {
  updateTidepoolEvent(eventId, (item) => ({
    ...item,
    interested: true,
    attendeeCount: Number(item.attendeeCount || 0) + (item.interested ? 0 : 1),
    updatedAt: new Date().toISOString(),
  }));
}

function saveTidepoolEvent(eventId) {
  updateTidepoolEvent(eventId, (item) => ({ ...item, saved: true, updatedAt: new Date().toISOString() }));
}

function reportTidepoolEvent(eventId) {
  updateTidepoolEvent(eventId, (item) => ({ ...item, reported: true, updatedAt: new Date().toISOString() }));
  setError("Event report saved for admin review.");
}

function shareTidepoolEvent(event) {
  const text = `${event.eventTitle} - ${event.startDate || "Date TBD"} ${event.startTime || ""} - ${event.locationName || event.city || "Location TBD"}`;
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).catch(() => {});
  }
  setError("Event share text copied when clipboard is available.");
}

function adminSetTidepoolEventStatus(eventId, eventStatus, verificationStatus = "") {
  updateTidepoolEvent(eventId, (item) => ({
    ...item,
    eventStatus,
    verificationStatus: verificationStatus || item.verificationStatus,
    updatedAt: new Date().toISOString(),
  }));
}


function updateTidepoolReport(reportId, updater) {
  const nextReports = tidepoolReports.map((report) =>
    report.reportId === reportId ? updater(report) : report
  );
  saveTidepoolReports(nextReports);
}

function confirmTidepoolReport(reportId) {
  const report = tidepoolReports.find((item) => item.reportId === reportId);
  if (!report) return;
  if (report.userId === LOCAL_SCOUT_USER_ID) {
    setError("You cannot verify your own report.");
    return;
  }
  updateTidepoolReport(reportId, (current) => {
    const verifiedByCount = Number(current.verifiedByCount || 0) + 1;
    const confidenceScore = Math.min(99, Number(current.confidenceScore || 0) + 12);
    return {
      ...current,
      verifiedByCount,
      helpfulVotes: Number(current.helpfulVotes || 0) + 1,
      confidenceScore,
      verificationStatus: verifiedByCount >= 2 || confidenceScore >= 80 ? "verified" : current.verificationStatus,
      lastUpdated: new Date().toISOString(),
    };
  });
  saveScoutProfile({
    ...scoutProfile,
    rewardPoints: Number(scoutProfile.rewardPoints || 0) + 1,
    helpfulVotes: Number(scoutProfile.helpfulVotes || 0) + 1,
  });
  setError("");
  // A90 (2026-11-01): say what the confirmation did.
  const count = Number(report.verifiedByCount || 0) + 1;
  setConfirmNotice(`Thanks — your confirmation counts. ${count} ${count === 1 ? "person has" : "people have"} confirmed this report${count >= 2 ? "; it is now marked Community-confirmed" : ""}. +1 Daily Point.`);
  window.setTimeout(() => setConfirmNotice(""), 6000);
}

function disputeTidepoolReport(reportId) {
  const report = tidepoolReports.find((item) => item.reportId === reportId);
  if (!report) return;
  if (report.userId === LOCAL_SCOUT_USER_ID) {
    setError("Use edit/delete for your own reports instead of disputing them.");
    return;
  }
  updateTidepoolReport(reportId, (current) => {
    const disputedByCount = Number(current.disputedByCount || 0) + 1;
    const confidenceScore = Math.max(0, Number(current.confidenceScore || 0) - 15);
    return {
      ...current,
      disputedByCount,
      confidenceScore,
      verificationStatus: disputedByCount >= 2 ? "disputed" : "pending",
      lastUpdated: new Date().toISOString(),
    };
  });
  setError("");
}

function adminSetTidepoolStatus(reportId, verificationStatus) {
  updateTidepoolReport(reportId, (current) => ({
    ...current,
    verificationStatus,
    confidenceScore: verificationStatus === "verified" ? 95 : current.confidenceScore,
    sourceType: verificationStatus === "verified" ? "admin" : current.sourceType,
    lastUpdated: new Date().toISOString(),
  }));
}


function updateRouteForm(field, value) {
  setRouteForm((current) => ({ ...current, [field]: value }));
}

function toggleRouteGroup(group) {
  setRouteForm((current) => {
    const included = current.includedGroups || STORE_GROUP_ORDER;
    const next = included.includes(group)
      ? included.filter((item) => item !== group)
      : [...included, group];
    return { ...current, includedGroups: next };
  });
}

function generateSuggestedRoute() {
  if (!onLocationRequired("route-planner")) return;
  if (suggestedRouteStops.length === 0) {
    setError("No stores match those route filters.");
    return;
  }
  setRouteForm((current) => ({
    ...current,
    routeName: current.routeName || `Suggested Route: ${current.routeGoal}`,
    selectedStoreIds: suggestedRouteStops.map((stop) => stop.store.id),
    notes: `Generated for ${current.routeGoal}. Starting ZIP: ${current.startingZip || "not set"}.`,
  }));
  setError("");
}

function removeRouteStop(storeId) {
  setRouteForm((current) => ({
    ...current,
    selectedStoreIds: current.selectedStoreIds.filter((id) => id !== storeId),
    lockedStoreIds: (current.lockedStoreIds || []).filter((id) => id !== storeId),
  }));
}

function toggleLockedRouteStop(storeId) {
  setRouteForm((current) => {
    const locked = current.lockedStoreIds || [];
    return {
      ...current,
      lockedStoreIds: locked.includes(storeId) ? locked.filter((id) => id !== storeId) : [...locked, storeId],
    };
  });
}

function moveRouteStop(storeId, direction) {
  setRouteForm((current) => {
    const selected = [...current.selectedStoreIds];
    const index = selected.indexOf(storeId);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= selected.length) return current;
    [selected[index], selected[nextIndex]] = [selected[nextIndex], selected[index]];
    return { ...current, selectedStoreIds: selected };
  });
}

function routeStopDetails(storeId) {
  return scoredRouteCandidates.find((candidate) => String(candidate.store.id) === String(storeId));
}

function saveRoute(event) {
  event.preventDefault();

  if (!routeForm.routeName || routeForm.selectedStoreIds.length === 0) {
    setError("Add a route name and at least one store.");
    return;
  }

  const saved = readScoutLocalStorage();
  const newRoute = {
    id: makeScoutId("route"),
    routeName: routeForm.routeName,
    startingZip: routeForm.startingZip,
    routeGoal: routeForm.routeGoal,
    region: routeForm.region,
    includedGroups: routeForm.includedGroups,
    maxStops: routeForm.maxStops,
    maxDistance: routeForm.maxDistance,
    maxTripTime: routeForm.maxTripTime,
    selectedStoreIds: routeForm.selectedStoreIds,
    lockedStoreIds: routeForm.lockedStoreIds || [],
    completed: !!routeForm.completed,
    notes: routeForm.notes,
    routeDate: new Date().toISOString().slice(0, 10),
    createdAt: new Date().toISOString(),
  };
  const nextRoutes = [newRoute, ...(saved.routes || [])];
  saveLocalScout({ routes: nextRoutes });
  setRoutes(nextRoutes);
  setRouteForm({
    routeName: "Suggested Route",
    startingZip: routeForm.startingZip,
    routeGoal: routeForm.routeGoal,
    region: routeForm.region,
    includedGroups: routeForm.includedGroups,
    maxStops: routeForm.maxStops,
    maxDistance: routeForm.maxDistance,
    maxTripTime: routeForm.maxTripTime,
    selectedStoreIds: [],
    lockedStoreIds: [],
    completed: false,
    notes: "",
  });
  setError("");
}

function markRouteCompleted(routeId) {
  const saved = readScoutLocalStorage();
  const nextRoutes = (saved.routes || routes).map((route) =>
    route.id === routeId ? { ...route, completed: true, completedAt: new Date().toISOString() } : route
  );
  saveLocalScout({ routes: nextRoutes });
  setRoutes(nextRoutes);
}

function updateRouteStopNote(routeId, storeId, note) {
  const saved = readScoutLocalStorage();
  const nextRoutes = (saved.routes || routes).map((route) =>
    route.id === routeId
      ? { ...route, stopNotes: { ...(route.stopNotes || {}), [storeId]: note } }
      : route
  );
  saveLocalScout({ routes: nextRoutes });
  setRoutes(nextRoutes);
}

function deleteRoute(routeId) {
  const saved = readScoutLocalStorage();
  const nextRoutes = (saved.routes || []).filter((route) => route.id !== routeId);
  saveLocalScout({ routes: nextRoutes });
  setRoutes(nextRoutes);
}

function routeMapUrl(route) {
  const selectedStores = route.selectedStoreIds
    .map((storeId) => stores.find((store) => store.id === storeId))
    .filter(Boolean);
  const query = selectedStores
    .map((store) => `${store.name} ${store.address || ""} ${store.city || ""}`)
    .join("/");
  return `https://www.google.com/maps/dir/${query
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/")}`;
}

  // The draft follows a newly selected saved record, not every render.
  if (editStoreSource !== selectedStore) {
    setEditStoreSource(selectedStore);
    if (selectedStore) {
      const normalizedSelectedStore = normalizeStoreExpansionFields(selectedStore);
      setEditStoreForm({
        ...createBlankStoreForm(homeState.code),
        country: normalizedSelectedStore.country || "United States",
        state: normalizeStateLabel(normalizedSelectedStore.state || homeStateName),
        region: normalizeStoreRegion(normalizedSelectedStore.region || defaultStoreRegionForState(normalizedSelectedStore.state || homeState.code)),
        name: normalizedSelectedStore.name || "",
        storeName: normalizedSelectedStore.storeName || normalizedSelectedStore.store_name || normalizedSelectedStore.name || "",
        nickname: normalizedSelectedStore.nickname || "",
        chain: normalizedSelectedStore.chain || "",
        retailer: normalizedSelectedStore.retailer || normalizedSelectedStore.chain || "",
        storeGroup: normalizedSelectedStore.storeGroup || getStoreGroup(normalizedSelectedStore),
        storeType: normalizedSelectedStore.storeType || normalizedSelectedStore.locationType,
        store_type: normalizedSelectedStore.store_type || normalizedSelectedStore.locationType,
        type: normalizedSelectedStore.type || normalizedSelectedStore.locationType,
        city: normalizedSelectedStore.city || "",
        address: normalizedSelectedStore.address || "",
        zip: normalizedSelectedStore.zip || normalizedSelectedStore.zipCode || normalizedSelectedStore.zip_code || "",
        zipCode: normalizedSelectedStore.zipCode || normalizedSelectedStore.zip_code || normalizedSelectedStore.zip || "",
        phone: normalizedSelectedStore.phone || "",
        storeNumber: normalizedSelectedStore.storeNumber || normalizedSelectedStore.store_number || "",
        retailerStoreId: normalizedSelectedStore.retailerStoreId || normalizedSelectedStore.retailer_store_id || "",
        latitude: normalizedSelectedStore.latitude || normalizedSelectedStore.lat || "",
        longitude: normalizedSelectedStore.longitude || normalizedSelectedStore.lng || "",
        active: normalizedSelectedStore.active ?? normalizedSelectedStore.isActive ?? true,
        pokemonStockLikelihood: normalizedSelectedStore.pokemonStockLikelihood || normalizedSelectedStore.pokemon_stock_likelihood || "unknown",
        source: normalizedSelectedStore.source || "",
        sourceUrl: normalizedSelectedStore.sourceUrl || normalizedSelectedStore.source_url || "",
        lastVerifiedAt: normalizedSelectedStore.lastVerifiedAt || normalizedSelectedStore.last_verified_at || normalizedSelectedStore.lastVerified || "",
        verifiedBy: normalizedSelectedStore.verifiedBy || normalizedSelectedStore.verified_by || "",
        confidence: normalizedSelectedStore.confidence || "unverified",
        mergedIntoStoreId: normalizedSelectedStore.mergedIntoStoreId || normalizedSelectedStore.merged_into_store_id || "",
        merged_into_store_id: normalizedSelectedStore.merged_into_store_id || normalizedSelectedStore.mergedIntoStoreId || "",
        familyFriendlyApproved: normalizedSelectedStore.familyFriendlyApproved,
        supportsKidsAccess: normalizedSelectedStore.supportsKidsAccess,
        supportsMsrpOrReasonablePricing: normalizedSelectedStore.supportsMsrpOrReasonablePricing,
        agreedToCommunityMotto: normalizedSelectedStore.agreedToCommunityMotto,
        offersKidEvents: normalizedSelectedStore.offersKidEvents,
        offersTradeNights: normalizedSelectedStore.offersTradeNights,
        advertisingPartner: normalizedSelectedStore.advertisingPartner,
        featuredPartner: normalizedSelectedStore.featuredPartner,
        partnerNotes: normalizedSelectedStore.partnerNotes || "",
        notes: normalizedSelectedStore.notes || "",
      });
    }

  }

function buildStorePayloadFromForm(form = {}, overrides = {}) {
  const retailer = normalizeImportedStore({
    ...form,
    retailer: form.retailer || form.chain,
    chain: form.chain || form.retailer,
    store_name: form.storeName || form.name,
    zip_code: form.zipCode || form.zip,
    source_url: form.sourceUrl,
    retailer_store_id: form.retailerStoreId,
    store_number: form.storeNumber,
    pokemon_stock_likelihood: form.pokemonStockLikelihood,
    last_verified_at: form.lastVerifiedAt,
    verified_by: form.verifiedBy,
    store_type: form.storeType || form.store_type || form.type,
    type: form.storeType || form.store_type || form.type,
    family_friendly_approved: form.familyFriendlyApproved,
    supports_kids_access: form.supportsKidsAccess,
    supports_msrp_or_reasonable_pricing: form.supportsMsrpOrReasonablePricing,
    agreed_to_community_motto: form.agreedToCommunityMotto,
    offers_kid_events: form.offersKidEvents,
    offers_trade_nights: form.offersTradeNights,
    advertising_partner: form.advertisingPartner,
    featured_partner: form.featuredPartner,
    partner_notes: form.partnerNotes,
    active: form.active,
    ...overrides,
  }, {
    country: "United States",
    state: form.state || homeStateName,
    region: form.region || defaultStoreRegionForState(form.state || homeState.code),
    source: "manual-admin",
  });
  const expandedRetailer = normalizeStoreExpansionFields({ ...retailer, ...overrides });
  return {
    ...expandedRetailer,
    ...overrides,
    country: expandedRetailer.country || "United States",
    state: normalizeStateLabel(expandedRetailer.state || homeStateName),
    region: normalizeStoreRegion(expandedRetailer.region || defaultStoreRegionForState(expandedRetailer.state || homeState.code)),
    name: expandedRetailer.name || expandedRetailer.storeName,
    storeName: expandedRetailer.storeName || expandedRetailer.name,
    chain: expandedRetailer.chain || expandedRetailer.retailer,
    retailer: expandedRetailer.retailer || expandedRetailer.chain,
    zip: expandedRetailer.zip || expandedRetailer.zipCode,
    zipCode: expandedRetailer.zipCode || expandedRetailer.zip,
    active: expandedRetailer.active ?? expandedRetailer.isActive ?? true,
    mergedIntoStoreId: form.mergedIntoStoreId || form.merged_into_store_id || overrides.mergedIntoStoreId || overrides.merged_into_store_id || "",
    merged_into_store_id: form.merged_into_store_id || form.mergedIntoStoreId || overrides.merged_into_store_id || overrides.mergedIntoStoreId || null,
  };
}

async function handleCreateStore(e) {
  e.preventDefault();
  const storePayload = buildStorePayloadFromForm(storeForm, {
    createdAt: new Date().toISOString(),
    reviewStatus: adminMode && !BETA_LOCAL_SCOUT ? "approved" : "pending",
  });
  if (BETA_LOCAL_SCOUT && adminMode) {
    const newStore = normalizeStoreGroup({
      ...storePayload,
      id: makeScoutId("store"),
      status: storePayload.status || "Unknown",
      stockDays: [],
      truckDays: [],
      priority: false,
      isActive: storePayload.active ?? true,
      active: storePayload.active ?? true,
      reviewStatus: "approved",
    });
    const nextStores = dedupeStoresByChainAddress([...stores, newStore]);
    saveLocalScout({ stores: nextStores });
    setStores(nextStores);
    setSelectedStoreId(newStore.id);
    setStoreDirectoryView("detail");
    setStoreForm(createBlankStoreForm(homeState.code));
    setError("Store added to the local admin directory. Apply the statewide store migration/import before using this for production data.");
    return;
  }

  if (!adminMode) {
    const newStore = normalizeStoreGroup({
      ...storePayload,
      id: makeScoutId("store-review"),
      status: "Needs Review",
      stockDays: [],
      truckDays: [],
      priority: false,
      isActive: false,
      active: false,
    });
    const suggestion = submitSharedDataSuggestion({
      suggestionType: SUGGESTION_TYPES.ADD_MISSING_STORE,
      targetTable: "stores",
      submittedData: newStore,
      notes: "Submitted from watched store form.",
    }, setError);
    if (!suggestion) return;
    setStoreForm(createBlankStoreForm(homeState.code));
    setError("Store submitted for admin review. It will not appear publicly until approved.");
    return;
  }

  try {
    await createStore({
      ...storePayload,
      storeGroup: storePayload.storeGroup || getStoreGroup(storePayload),
      type: storePayload.storeType || storePayload.type || "Retail",
      stockDays: [],
      truckDays: [],
      priority: false,
    });

    setStoreForm(createBlankStoreForm(homeState.code));

    await loadStores();
  } catch (err) {
    setError(err.message || "Failed to create store");
  }
}

async function handleUpdateStore(e) {
  e.preventDefault();
  if (!selectedStoreId) return;

  if (BETA_LOCAL_SCOUT && adminMode) {
    const submittedData = normalizeStoreGroup(buildStorePayloadFromForm(editStoreForm, {
      id: selectedStoreId,
      updatedAt: new Date().toISOString(),
      userEdited: true,
    }));
    if (!saveStoreDetailPatch(selectedStoreId, () => submittedData)) return;
    setIsEditingStore(false);
    setError("Store metadata updated locally for admin review.");
    return;
  }

  if (!adminMode) {
    const currentStore = findStoreRecord(selectedStoreId);
    const submittedData = normalizeStoreGroup(buildStorePayloadFromForm({
      ...(currentStore || {}),
      ...editStoreForm,
    }, {
      id: selectedStoreId,
      reviewStatus: "pending",
    }));
    const suggestion = submitSharedDataSuggestion({
      suggestionType: SUGGESTION_TYPES.EDIT_STORE_DETAILS,
      targetTable: "stores",
      targetRecordId: selectedStoreId,
      submittedData,
      currentDataSnapshot: currentStore || null,
      notes: "Submitted from watched store edit form.",
    }, setError);
    if (!suggestion) return;
    setIsEditingStore(false);
    setError("Store edit submitted for admin review. Universal store data was not changed.");
    return;
  }

  try {
    await updateStore(selectedStoreId, buildStorePayloadFromForm(editStoreForm));

    setIsEditingStore(false);
    await loadStores();
    await loadStoreDetails(selectedStoreId);
  } catch (err) {
    setError(err.message || "Failed to update store");
  }
}

  async function handleCreateReport(e) {
    e.preventDefault();
    const activeStoreId = selectedStoreId;
    if (!activeStoreId) {
      setError("Select a store before submitting a restock report.");
      return;
    }
    const isCommunityGuess = reportForm.sourceType === "manual_prediction" || reportForm.confidence === "guess";
    if (isCommunityGuess && !canSubmitLegacyScoutGuess) {
      setError(`${DROP_RADAR_GUESS_LOCKED_MESSAGE} Current restock points: ${scoutGuessPoints}/${MIN_SCOUT_POINTS_FOR_GUESS}.`);
      return;
    }
    const submitMode = e.currentTarget?.dataset?.submitMode || e.nativeEvent?.submitter?.value || "public";
    if (e.currentTarget?.dataset) e.currentTarget.dataset.submitMode = "";
    const submitForReview = submitMode === "review";
    const note = String(reportForm.note || "").trim();
    const photoUrls = [
      ...(Array.isArray(reportForm.photoUrls) ? reportForm.photoUrls : []),
      reportForm.imageUrl,
    ]
      .map((url) => String(url || "").trim())
      .filter(Boolean);
    const uniquePhotoUrls = [...new Set(photoUrls)];
    const itemsSeen = normalizeReportItemsForForm(reportForm)
      .map((item) => ({
        productId: item.productId || "",
        productName: String(item.productName || "").trim(),
        productType: item.productType || "",
        quantity: item.quantity === "" ? "" : item.quantity,
        price: item.price === "" ? "" : item.price,
        note: item.note || "",
        catalogProductSnapshot: item.catalogProductSnapshot || null,
        manualItemEntry: Boolean(item.manualItemEntry || !item.productId),
      }))
      .filter((item) => item.productName);
    const hasQuickReportSignal = Boolean(note || reportForm.stockStatus || uniquePhotoUrls.length || itemsSeen.length || reportForm.itemName);
    const isConfirmedRestockSignal = ["in_stock", "vendor_stocking", "behind_counter"].includes(reportForm.stockStatus);
    if (!hasQuickReportSignal) {
      setError("Add a quick stock status, note, photo, or optional item before submitting.");
      return;
    }
    const firstItem = itemsSeen[0] || makeBlankReportItem();
    const needsReview = submitForReview
      || Boolean(reportForm.needsReview)
      || (uniquePhotoUrls.length > 0 && itemsSeen.length === 0)
      || reportForm.stockStatus === "unknown";
    const verificationStatus = needsReview
      ? (submitForReview ? "pending" : "needs_review")
      : reportForm.verified ? "verified" : "user_report";
    const reportLevel = itemsSeen.length
      ? uniquePhotoUrls.length ? "photo_itemized" : "itemized"
      : uniquePhotoUrls.length ? "photo" : "general";
    const nowParts = getScoutReportNowParts();
    const reportDate = reportForm.reportTimeManuallyEdited ? reportForm.reportDate || nowParts.date : nowParts.date;
    const reportTime = reportForm.reportTimeManuallyEdited ? reportForm.reportTime || nowParts.time : nowParts.time;
    const reportedAt = reportForm.reportTimeManuallyEdited
      ? reportForm.reportedAt || `${reportDate}T${reportTime}:00`
      : nowParts.iso;
    const storeForPayload = findStoreRecord(activeStoreId) || {};
    const visibilityForPayload = reportForm.visibility || "public";
    const adminOnlyReport = reportForm.visibility === "admin_only";
    const evidence = [
      ...(Array.isArray(reportForm.evidence) ? reportForm.evidence : []),
      ...uniquePhotoUrls.map((url) => ({
        type: "photo",
        url,
        transcript: "",
        submittedBy: "user",
        private: visibilityForPayload !== "public",
        adminReviewVisible: true,
      })),
      note ? {
        type: "note",
        url: "",
        transcript: note,
        submittedBy: "user",
        private: visibilityForPayload !== "public",
        adminReviewVisible: true,
      } : null,
    ].filter(Boolean);

    const reportPayload = {
        storeId: activeStoreId,
        storeName: storeForPayload.nickname || storeForPayload.name || "",
        retailer: storeForPayload.chain || storeForPayload.storeGroup || "",
        city: storeForPayload.city || "",
        region: storeForPayload.region || "",
        reportType: reportForm.reportType,
        stockStatus: reportForm.stockStatus,
        stock_status: reportForm.stockStatus,
        itemName: firstItem.productName || (reportForm.reportType === "Store Correction" ? reportForm.itemName : ""),
        quantitySeen: firstItem.quantity || "",
        price: firstItem.price || "",
        note,
        reportDate,
        reportTime,
        reportedAt,
        reported_at: reportedAt,
        submittedAt: nowParts.iso,
        submitted_at: nowParts.iso,
        timezone: reportForm.timezone || nowParts.timezone,
        reportedBy: reportForm.reportedBy,
        verified: needsReview ? false : reportForm.verified,
        verificationStatus,
        recordKind: isCommunityGuess ? "community_guess" : isConfirmedRestockSignal ? "confirmed_restock" : "scout_report",
        shouldTrainPredictions: !isCommunityGuess && isConfirmedRestockSignal,
        sourceType: reportForm.sourceType || (uniquePhotoUrls.length ? "photo_report" : "user_report"),
        source_type: reportForm.sourceType || (uniquePhotoUrls.length ? "photo_report" : "user_report"),
        confidence: reportForm.confidence || (uniquePhotoUrls.length ? "confirmed" : "possible"),
        visibility: visibilityForPayload,
        visibilitySelection: reportForm.visibility || visibilityForPayload,
        visibility_selection: reportForm.visibility || visibilityForPayload,
        adminOnly: adminOnlyReport,
        admin_only: adminOnlyReport,
        adminReviewVisible: true,
        admin_review_visible: true,
        adminVisibilityDisclosedAt: nowParts.iso,
        admin_visibility_disclosed_at: nowParts.iso,
        evidence,
        lat: reportForm.lat,
        lng: reportForm.lng,
        imageUrl: uniquePhotoUrls[0] || "",
        photoUrls: uniquePhotoUrls,
        photo_urls: uniquePhotoUrls,
        catalogProductId: firstItem.productId || reportForm.catalogProductId || "",
        catalogProductSnapshot: firstItem.catalogProductSnapshot || reportForm.catalogProductSnapshot || null,
        manualItemName: firstItem.productId ? "" : firstItem.productName || "",
        itemsSeen,
        items_seen: itemsSeen,
        aiDetectedItems: reportForm.aiDetectedItems || [],
        ai_detected_items: reportForm.aiDetectedItems || [],
        needsReview,
        needs_review: needsReview,
        reportLevel,
        report_level: reportLevel,
      };

    if (BETA_LOCAL_SCOUT) {
      const saved = readScoutLocalStorage();

      if (editingReportId) {
        const nextReports = (saved.reports || []).map((report) =>
          report.id === editingReportId
            ? { ...report, ...reportPayload, updatedAt: new Date().toISOString() }
            : report
        );
        saveLocalScout({ reports: nextReports });
        setAllReports(nextReports);
        setSelectedStoreId(activeStoreId);
        setReports(nextReports.filter((report) => getReportStoreId(report) === activeStoreId));
        resetReportForm();
        setError(submitForReview ? "Report sent for review." : "Report submitted.");
        return;
      }

      const newReport = {
        ...reportPayload,
        id: makeScoutId("report"),
        createdAt: new Date().toISOString(),
      };
      const nextReports = [newReport, ...(saved.reports || [])];
      const nextStores = stores.map((store) =>
        store.id === activeStoreId
          ? { ...store, status: scoutStockStoreStatus(reportForm.stockStatus), lastRestock: reportForm.reportDate || new Date().toISOString().slice(0, 10) }
          : store
      );
      saveLocalScout({ stores: nextStores, reports: nextReports });
      setStores(nextStores);
      setAllReports(nextReports);
      setSelectedStoreId(activeStoreId);
      setReports(nextReports.filter((report) => getReportStoreId(report) === activeStoreId));
      resetReportForm();
      setError(submitForReview ? "Report sent for review." : "Report submitted.");
      return;
    }

    try {
      if (editingReportId) {
        await updateReport(activeStoreId, editingReportId, reportPayload);
      } else {
        await createReport(activeStoreId, reportPayload);
      }

      resetReportForm();

      setSelectedStoreId(activeStoreId);
      await loadStoreDetails(activeStoreId);
      await loadStores();
    } catch (err) {
      setError(err.message || "Failed to save report");
    }
  }

  async function handleDeleteReport(reportId) {
    if (!selectedStoreId) return;

    if (BETA_LOCAL_SCOUT) {
      const saved = readScoutLocalStorage();
      const nextReports = (saved.reports || []).filter((report) => report.id !== reportId);
      saveLocalScout({ reports: nextReports });
      setAllReports(nextReports);
      setReports(nextReports.filter((report) => getReportStoreId(report) === selectedStoreId));
      if (editingReportId === reportId) resetReportForm();
      setError("");
      return;
    }

    try {
      await deleteReport(selectedStoreId, reportId);
      if (editingReportId === reportId) resetReportForm();
      await loadStoreDetails(selectedStoreId);
      await loadStores();
    } catch (err) {
      setError(err.message || "Failed to delete report");
    }
  }


  function applyScreenshotTipToReportForm() {
    const noteParts = [
      tipImport.notes,
      tipImport.quantitySeen ? `Quantity seen: ${tipImport.quantitySeen}` : "",
      tipImport.quantityRemaining ? `Quantity remaining: ${tipImport.quantityRemaining}` : "",
      tipImport.limitInfo ? `Limit: ${tipImport.limitInfo}` : "",
      tipImport.sourceName ? `Source: ${tipImport.sourceName}` : "",
      tipImport.stockStatus ? `Status: ${tipImport.stockStatus}` : "",
      tipImport.extractionConfidence ? `Confidence: ${tipImport.extractionConfidence}%` : "",
    ].filter(Boolean);

    setReportForm((current) => ({
      ...current,
      reportType: current.reportType || "Restock Sighting",
      itemName: tipImport.productName || current.itemName,
      quantitySeen: tipImport.quantitySeen || current.quantitySeen,
      price: tipImport.price || current.price,
      note: noteParts.join(" | ") || current.note,
      reportDate: tipImport.reportDate || current.reportDate,
      reportTime: tipImport.reportTime || current.reportTime,
      reportTimeManuallyEdited: Boolean(tipImport.reportDate || tipImport.reportTime),
      reportedBy: tipImport.sourceName || current.reportedBy || "Screenshot",
      verified: tipImport.verified,
      imageUrl: tipImport.keepScreenshot ? tipImport.screenshotPreview || current.imageUrl : current.imageUrl,
      photoUrls: tipImport.keepScreenshot && tipImport.screenshotPreview ? [tipImport.screenshotPreview] : current.photoUrls || [],
      stockStatus: tipImport.stockStatus || current.stockStatus,
      sourceType: "text_screenshot",
      confidence: tipImport.verified ? "confirmed" : "likely",
      visibility: "private",
      needsReview: true,
      itemsSeen: [
        makeBlankReportItem({
          productName: tipImport.productName || current.itemsSeen?.[0]?.productName || "",
          productType: tipImport.productCategory || "Sealed product",
          quantity: tipImport.quantitySeen || current.itemsSeen?.[0]?.quantity || "",
          price: tipImport.price || current.itemsSeen?.[0]?.price || "",
          note: tipImport.limitInfo ? `Limit: ${tipImport.limitInfo}` : current.itemsSeen?.[0]?.note || "",
          manualItemEntry: true,
        }),
      ],
    }));
    setError("Screenshot fields were copied into the report review form. Review/edit, then submit.");
  }

  function inferIntelSourceType(text = "") {
    const normalized = text.toLowerCase();
    if (normalized.includes("called") || normalized.includes("worker told") || normalized.includes("employee")) return "called_store";
    if (normalized.includes("facebook") || normalized.includes("post")) return "social_media_post";
    if (normalized.includes("planner")) return "planner_guess";
    if (normalized.includes("guess") || normalized.includes("probably")) return "manual_prediction";
    return "text_screenshot";
  }

  function inferIntelConfidence(text = "", sourceType = "text_screenshot") {
    const normalized = text.toLowerCase();
    if (sourceType === "called_store" || normalized.includes("confirmed")) return "confirmed";
    if (normalized.includes("heard") || normalized.includes("apparently")) return "possible";
    if (sourceType === "planner_guess" || sourceType === "manual_prediction") return "guess";
    return "likely";
  }

  function matchStoreAliasFromText(text = "") {
    const normalized = text.toLowerCase();
    const aliasMatch = SCOUT_STORE_ALIASES.find((entry) => normalized.includes(String(entry.alias || "").toLowerCase()));
    if (!aliasMatch) return { storeAlias: "", retailer: "" };
    return {
      storeAlias: aliasMatch.likelyStore || aliasMatch.likelyStoreOptions?.[0] || aliasMatch.likelyArea || aliasMatch.alias,
      retailer: aliasMatch.retailer || (aliasMatch.likelyStore || aliasMatch.likelyStoreOptions?.[0] || "").split(" ").slice(-1)[0] || "",
    };
  }

  function extractIntelProducts(text = "") {
    const productTerms = ["ETB", "box", "boxes", "bundle", "bundles", "tin", "tins", "blister", "blisters", "booster", "First Partner", "One Piece", "OP", "PO", "AH", "pin collection", "poster"];
    return productTerms.filter((term) => text.toLowerCase().includes(term.toLowerCase()));
  }

  function previewIntelImport() {
    const disclosedAt = new Date().toISOString();
    const rows = intelImportText
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, index) => {
        const alias = matchStoreAliasFromText(line);
        const sourceType = inferIntelSourceType(line);
        const productsMentioned = extractIntelProducts(line);
        return {
          id: makeScoutId(`intel-preview-${index}`),
          storeAlias: alias.storeAlias || "Needs store review",
          retailer: alias.retailer || "Needs retailer review",
          sourceText: line,
          rawProductText: productsMentioned.join(", ") || line,
          productsMentioned,
          matchedProducts: [],
          needsCatalogReview: true,
          confidence: inferIntelConfidence(line, sourceType),
          sourceType,
          visibility: "private",
          adminReviewVisible: true,
          admin_review_visible: true,
          adminVisibilityDisclosedAt: disclosedAt,
          admin_visibility_disclosed_at: disclosedAt,
          evidence: [{
            type: sourceType === "called_store" ? "call" : "screenshot",
            url: "",
            transcript: line,
            submittedBy: "user",
            private: true,
            adminReviewVisible: true,
          }],
          createdAt: new Date().toISOString(),
        };
      });
    setIntelImportPreview(rows);
    setError(rows.length ? `Found ${rows.length} possible report${rows.length === 1 ? "" : "s"} for review.` : "Paste or upload restock intel before previewing.");
  }

  function saveIntelImportRows(rows = intelImportPreview) {
    if (!rows.length) {
      setError("Preview restock intel before saving.");
      return;
    }
    const saved = readScoutLocalStorage();
    const nextIntel = [...rows, ...(saved.restockIntel || restockIntel || [])];
    const nextPatterns = buildScoutRestockPatterns(nextIntel);
    saveLocalScout({
      restockIntel: nextIntel,
      restockPatterns: nextPatterns,
      intelImportReviews: rows,
      storeAliases: SCOUT_STORE_ALIASES,
    });
    setRestockIntel(nextIntel);
    setIntelImportPreview([]);
    setIntelImportText("");
    setError("Restock intel saved private from public map for admin review.");
  }

  async function handleCreateItem(e) {
    e.preventDefault();
    const activeStoreId = selectedStoreId || stores[0]?.id;
    if (!activeStoreId) return;

    if (BETA_LOCAL_SCOUT) {
      const saved = readScoutLocalStorage();
      const itemPayload = {
        ...itemForm,
        storeId: activeStoreId,
      };

      if (editingTrackedItemId) {
        const nextItems = (saved.items || []).map((item) =>
          item.id === editingTrackedItemId
            ? { ...item, ...itemPayload, updatedAt: new Date().toISOString() }
            : item
        );
        saveLocalScout({ items: nextItems });
        setSelectedStoreId(activeStoreId);
        setItems(nextItems.filter((item) => item.storeId === activeStoreId));
        resetTrackedItemForm();
        setTrackedProductsModalOpen(false);
        setError("Tracked product saved.");
        return;
      }

      const newItem = {
        ...itemPayload,
        id: makeScoutId("tracked"),
        createdAt: new Date().toISOString(),
      };
      const nextItems = [newItem, ...(saved.items || [])];
      saveLocalScout({ items: nextItems });
      setSelectedStoreId(activeStoreId);
      setItems(nextItems.filter((item) => item.storeId === activeStoreId));
      resetTrackedItemForm();
      setTrackedProductsModalOpen(false);
      setError("Product sighting added.");
      return;
    }

    try {
      if (editingTrackedItemId) {
        await updateTrackedItem(activeStoreId, editingTrackedItemId, itemForm);
      } else {
        await createTrackedItem(activeStoreId, itemForm);
      }
      resetTrackedItemForm();
      setTrackedProductsModalOpen(false);
      setSelectedStoreId(activeStoreId);
      await loadStoreDetails(activeStoreId);
    } catch (err) {
      setError(err.message || "Failed to save tracked item");
    }
  }


  async function handleMarkItemInStock(itemId) {
    if (!selectedStoreId) return;

    if (BETA_LOCAL_SCOUT) {
      const saved = readScoutLocalStorage();
      const nextItems = (saved.items || []).map((item) =>
        item.id === itemId
          ? {
              ...item,
              status: "In Stock",
              inStock: true,
              lastCheckedAt: new Date().toISOString(),
              lastSeenInStockAt: new Date().toISOString(),
            }
          : item
      );
      saveLocalScout({ items: nextItems });
      setItems(nextItems.filter((item) => item.storeId === selectedStoreId));
      return;
    }

    try {
      await updateTrackedItem(selectedStoreId, itemId, {
        status: "In Stock",
        inStock: true,
        lastCheckedAt: new Date().toISOString(),
        lastSeenInStockAt: new Date().toISOString(),
      });
      await loadStoreDetails(selectedStoreId);
      await loadStores();
    } catch (err) {
      setError(err.message || "Failed to update tracked item");
    }
  }

  async function handleDeleteTrackedItem(itemId) {
    if (!selectedStoreId) return;

    if (BETA_LOCAL_SCOUT) {
      const saved = readScoutLocalStorage();
      const nextItems = (saved.items || []).filter((item) => item.id !== itemId);
      saveLocalScout({ items: nextItems });
      setItems(nextItems.filter((item) => item.storeId === selectedStoreId));
      if (editingTrackedItemId === itemId) resetTrackedItemForm();
      setError("");
      return;
    }

    try {
      await deleteTrackedItem(selectedStoreId, itemId);
      if (editingTrackedItemId === itemId) resetTrackedItemForm();
      await loadStoreDetails(selectedStoreId);
      await loadStores();
    } catch (err) {
      setError(err.message || "Failed to delete tracked item");
    }
  }


  const retailerCards = useMemo(() => {
    const preferredRetailers = [
      "Walmart",
      "Target",
      "Best Buy",
      "GameStop",
      "Barnes & Noble",
      "Five Below",
      "Sam's Club",
      "Costco",
      "BJ's",
      "Dollar General",
      "Walgreens",
      "CVS",
      "Local Card Shops",
    ];
    const counts = stores.reduce((acc, store) => {
      if (!isStoreActiveForViewer(store, { admin: adminMode })) return acc;
      const chain = store.chain || store.retailer || getStoreGroup(store) || "Other";
      const normalizedChain = /local card|comic|hobby|game shop/i.test(`${chain} ${store.storeGroup || ""}`) ? "Local Card Shops" : chain;
      acc[normalizedChain] = (acc[normalizedChain] || 0) + 1;
      return acc;
    }, {});
    const preferred = preferredRetailers
      .map((retailer) => ({ retailer, count: counts[retailer] || 0 }))
      .filter((entry) => entry.count > 0);
    const moreCount = Object.entries(counts)
      .filter(([retailer]) => !preferredRetailers.includes(retailer))
      .reduce((sum, [, count]) => sum + count, 0);
    return moreCount > 0 ? [...preferred, { retailer: "More", count: moreCount }] : preferred;
  }, [stores, adminMode]);

  const nearbyFavoriteStores = useMemo(() => {
    return sortStores(stores.filter((store) =>
      isStoreActiveForViewer(store, { admin: adminMode }) && (
      store.favorite ||
      store.watched ||
      store.distanceFromUser ||
      store.distance ||
      store.lastReportDate ||
      store.region === homeRegion
      )
    ), "distance").slice(0, 3);
  }, [stores, adminMode, homeRegion]);

  const regionOptions = useMemo(() => {
    // Regions of the selected state, or of every loaded state for "All".
    const stateStores = selectedState === "All" ? stores : stores.filter((s) => normalizeStateLabel(s.state) === selectedState);
    const knownRegions = selectedState === "All"
      ? [...loadedDirectoryStatesRef.current].flatMap((code) => storeRegionsForState(code))
      : storeRegionsForState(selectedState);
    const regions = Array.from(new Set([...knownRegions, ...stateStores.map((s) => normalizeStoreRegion(s.region)).filter(Boolean)]));
    return ["All", ...regions.filter((region) => region !== "All")];
  }, [stores, selectedState]);

  const stateOptions = useMemo(() => {
    const states = Array.from(new Set([...STORE_STATE_OPTIONS, ...stores.map((s) => normalizeStateLabel(s.state)).filter(Boolean)]));
    return states;
  }, [stores]);

  const cityOptions = useMemo(() => {
    // A97 (2026-11-01): one entry per city regardless of capitalization.
    const cities = Array.from(new Set(stores.map((s) => normalizeCityLabel(s.city)).filter(Boolean)));
    return ["All", ...cities.sort()];
  }, [stores]);



  const storeTypeOptions = useMemo(() => {
    const types = Array.from(new Set([
      ...STORE_LOCATION_TYPES,
      ...stores.map((s) => normalizeStoreLocationType(s)).filter(Boolean),
    ]));
    return ["All", ...types.sort()];
  }, [stores]);

  const filteredStores = useMemo(() => {
    const today = new Date(scoutNow).toISOString().slice(0, 10);
    return sortStores(stores.filter((store) => {
      const normalizedStore = normalizeStoreExpansionFields(store);
      const storeType = normalizedStore.locationType || "";
      const storeGroup = getStoreGroup(normalizedStore);
      const matchesSearch = storeMatchesSearch(normalizedStore, storeSearch);
      const storeState = normalizeStateLabel(normalizedStore.state);
      const storeRegion = normalizeStoreRegion(normalizedStore.region);
      const matchesState = selectedState === "All" || storeState === selectedState;
      const matchesChain = selectedChain === "All" || normalizedStore.chain === selectedChain || normalizedStore.retailer === selectedChain || storeGroup === selectedChain;
      const matchesRegion = selectedRegion === "All" || storeRegion === selectedRegion;
      const matchesCity = selectedCity === "All" || normalizeCityLabel(normalizedStore.city) === selectedCity;
      const matchesType = selectedStoreType === "All" || storeType === selectedStoreType;
      const matchesCounty = selectedCounty === "All" || normalizedStore.county === selectedCounty;
      const storeLikelihood = normalizedStore.pokemonStockLikelihood || normalizedStore.pokemon_stock_likelihood || normalizedStore.pokemonConfidence;
      const matchesConfidence = selectedConfidence === "All" || storeLikelihood === selectedConfidence;
      const matchesExpansion = matchesStoreExpansionFilters(normalizedStore, {
        storeType: selectedStoreType,
        familyStatus: storeFamilyFilter,
        state: selectedState,
        region: selectedRegion,
      }, { admin: adminMode });
      const quickMatch =
        storeQuickFilter === "all" ||
        (storeQuickFilter === "default" && (normalizedStore.favorite || normalizedStore.carriesPokemonLikely || normalizedStore.tidepoolScore || normalizedStore.restockConfidence || normalizedStore.lastReportDate)) ||
        (storeQuickFilter === "favorites" && normalizedStore.favorite) ||
        (storeQuickFilter === "recent" && String(normalizedStore.lastReportDate || "").slice(0, 10) === today) ||
        (storeQuickFilter === "highConfidence" && ["high", "medium/high"].includes(String(storeLikelihood || "").toLowerCase())) ||
        (storeQuickFilter === "strictLimits" && normalizedStore.strictLimits);
      return locationScopeMatch(normalizedStore, nearbyPreference) && matchesSearch && matchesState && matchesChain && matchesRegion && matchesCity && matchesType && matchesCounty && matchesConfidence && matchesExpansion && quickMatch;
    }), storeSort);
  }, [stores, selectedState, selectedChain, selectedRegion, selectedCity, selectedStoreType, selectedCounty, selectedConfidence, storeFamilyFilter, storeQuickFilter, storeSearch, storeSort, adminMode, scoutNow, nearbyPreference]);


  const pagedFilteredStores = useMemo(() => getScoutPagedItems(filteredStores, storePage, SCOUT_LIST_PAGE_SIZE), [filteredStores, storePage]);


  function openRetailerPage(retailer) {
    setSelectedChain(retailer === "More" ? "All" : retailer);
    setSelectedStoreId("");
    setStoreSearch("");
    setSelectedCity("All");
    setSelectedRegion("All");
    setSelectedState(selectedState === "All" ? homeStateName : selectedState);
    setSelectedStoreType("All");
    setStoreFamilyFilter("all");
    setSelectedCounty("All");
    setSelectedConfidence("All");
    setStoreQuickFilter(retailer === "More" ? "all" : "all");
    setStoreDirectoryView("retailer");
  }

  function openStoreDetail(storeId) {
    const canonicalStore = findStoreRecord(storeId);
    setSelectedStoreId(canonicalStore?.id || storeId);
    setStoreDirectoryView("detail");
    setScoutSubTab("stores");
  }

  function openStoreReport(storeId, reportType = "Store Restock Report") {
    const store = findStoreRecord(storeId);
    if (typeof onQuickReport === "function") {
      onQuickReport({ store, storeId, reportType });
      return;
    }
    setSelectedStoreId(storeId);
    setScoutSubTab("reports");
    setReportRetailer(normalizeReportRetailer(getReportRetailer(store || {})));
    setReportWizardStep(1);
    setReportForm((current) => ({
      ...current,
      reportType,
    }));
  }

  function backToStoresLanding() {
    setSelectedStoreId("");
    setSelectedChain("All");
    setStoreSearch("");
    setSelectedRegion(homeBrowseRegion);
    setSelectedState(homeStateName);
    setStoreDirectoryView("landing");
  }

  function toggleSelectedStoreFavorite() {
    if (!selectedStoreId) return;
    toggleStoreFavorite(selectedStoreId);
  }

  function toggleStoreFavorite(storeId) {
    if (!storeId) return;
    if (BETA_LOCAL_SCOUT) {
      if (saveStoreDetailPatch(storeId, (store) => ({ favorite: !(store.favorite || store.watched), watched: !(store.favorite || store.watched), lastUpdated: new Date().toISOString() }))) {
        setError("Favorite saved.");
      }
      return;
    }
    const nextStores = stores.map((store) =>
      store.id === storeId
        ? { ...store, favorite: !store.favorite, watched: !store.favorite, lastUpdated: new Date().toISOString() }
        : store
    );
    setStores(nextStores);
    setError("Favorite saved.");
  }

  const ownsScoutReport = useCallback(
    (report) => (typeof isCurrentUserReport === "function" ? isCurrentUserReport(report) : isUserOwnedScoutReport(report)),
    [isCurrentUserReport]
  );
  const blockedUsers = useBlockedUsers();
  const hiddenAsBlocked = useCallback(
    (report) => !ownsScoutReport(report) && isBlockedAuthor(report, blockedUsers),
    [ownsScoutReport, blockedUsers]
  );
  const canBlockReporter = (report) => Boolean(authorIdOf(report)) && authorIdOf(report) !== "local-beta" && !ownsScoutReport(report);
  const blockReporter = (report) => {
    const label = report.submittedByDisplay || report.submitted_by_display || report.displayName || "this reporter";
    if (!window.confirm(`Block ${label}? You won't see their restock reports or community posts. You can unblock them in Settings.`)) return false;
    blockUser(report, label);
    setError(`${label} is blocked. Use Report on the report too if it breaks the rules.`);
    return true;
  };
  const visibleAllReports = useMemo(
    () => allReports.filter((report) => canViewerSeeScoutReport(report, adminMode, ownsScoutReport) && !hiddenAsBlocked(report)),
    [allReports, adminMode, ownsScoutReport, hiddenAsBlocked]
  );

  useEffect(() => {
    reportDetailsHistoryReportsRef.current = visibleAllReports;
  }, [visibleAllReports]);

  useEffect(() => {
    const controller = createRestockDetailsHistory({
      target: window,
      resolveReport: (candidate) => {
        const id = candidate?.id ?? candidate?.reportId ?? candidate?.report_id;
        return reportDetailsHistoryReportsRef.current.find((report) => report === candidate || (
          id !== undefined && id !== null && String(id) !== "" && String(report.id ?? report.reportId ?? report.report_id ?? "") === String(id)
        ));
      },
      onOpen: setSelectedReportTarget,
      onClose: () => { setDeleteReportTarget(null); setSelectedReportTarget(null); },
    });
    reportDetailsHistoryRef.current = controller;
    return () => {
      controller.destroy();
      if (reportDetailsHistoryRef.current === controller) reportDetailsHistoryRef.current = null;
    };
  }, []);

  const visibleReports = useMemo(
    () => reports.filter((report) => canViewerSeeScoutReport(report, adminMode, ownsScoutReport) && !hiddenAsBlocked(report)),
    [reports, adminMode, ownsScoutReport, hiddenAsBlocked]
  );

  const totals = useMemo(() => {
    const found = stores.filter((s) => s.status === "Found").length;
    return {
      stores: stores.length,
      found,
      reports: visibleReports.length,
      items: items.length,
    };
  }, [stores, visibleReports, items]);

  const directoryStats = useMemo(() => {
    const homeRegionStores = stores.filter((store) => normalizeStoreRegion(store.region) === homeRegion).length;
    const homeStateStores = stores.filter((store) => normalizeStateLabel(store.state) === homeStateName);
    const chains = new Set(stores.map((store) => store.chain || store.storeGroup || store.name).filter(Boolean));
    const militaryStores = stores.filter((store) => /nex|mcx|exchange|commissary|military|base|px|bx/i.test(`${store.chain || ""} ${store.name || ""} ${store.notes || ""}`)).length;
    return {
      totalStores: stores.length,
      homeRegionStores,
      homeStateRegions: new Set(homeStateStores.map((store) => normalizeStoreRegion(store.region)).filter(Boolean)).size,
      retailChains: chains.size,
      militaryStores,
    };
  }, [stores, homeRegion, homeStateName]);

  const reportStoreMap = useMemo(
    () => Object.fromEntries(stores.map((store) => [store.id, store])),
    [stores]
  );


  const getReportStore = useCallback((report = {}) => {
    const storeId = getReportStoreId(report);
    return reportStoreMap[storeId] || {
      name: report.storeName || report.store_name || "",
      chain: report.retailer || report.chain || "",
      city: report.city || "",
      state: report.state || "",
      region: report.region || storeStateName(report.state) || "",
    };
  }, [reportStoreMap]);

  const overviewAreaReports = useMemo(() => visibleAllReports.filter(report => matchesOverviewArea(getReportStore(report))), [visibleAllReports, getReportStore, matchesOverviewArea]);
  const overviewRecentReports = useMemo(() => overviewAreaReports.filter(report => {
    const observed = restockReportObservedTimestamp(report);
    return observed !== null && observed <= scoutNow && observed >= scoutNow - 24 * 60 * 60 * 1000;
  }), [overviewAreaReports, scoutNow]);

  const reportsByStore = useMemo(() => {
    return visibleAllReports.reduce((acc, report) => {
      const storeId = getReportStoreId(report);
      if (!storeId) return acc;
      acc[storeId] = [...(acc[storeId] || []), report];
      return acc;
    }, {});
  }, [visibleAllReports]);

  const trustedShopProfiles = useMemo(() => {
    const sevenDaysAgo = scoutNow - (7 * 24 * 60 * 60 * 1000);
    return stores
      .filter((store) => isStoreActiveForViewer(store, { admin: adminMode }))
      .map((store) => {
        const normalized = normalizeStoreExpansionFields(store);
        const storeReports = reportsByStore[store.id] || [];
        const reportCount = storeReports.length;
        const verifiedCount = storeReports.filter((report) => (
          report.verified ||
          hasVerifiedScoutReportStatus(report.verificationStatus || report.verification_status)
        )).length;
        const proofCount = storeReports.filter((report) => getScoutReportPhotoUrls(report).length || (report.evidence || []).length).length;
        const recentCount = storeReports.filter((report) => getStoreReportTimestamp(report) >= sevenDaysAgo).length;
        const localShop = /local|game|card|comic|collect/i.test(`${normalized.locationType || ""} ${getStoreGroup(normalized)} ${normalized.name || ""}`);
        const familyApproved = Boolean(normalized.familyFriendlyApproved || normalized.supportsKidsAccess);
        const pricingFriendly = Boolean(normalized.supportsMsrpOrReasonablePricing || normalized.strictLimits || normalized.purchaseLimits || normalized.limitPolicy);
        const eventFriendly = Boolean(normalized.hostsEvents || normalized.supportsEvents || normalized.supportsKidsAccess || localShop);
        const donationPartner = Boolean(normalized.supportsKidsAccess || normalized.familyFriendlyApproved || normalized.acceptsDonations || normalized.donationDropoff);
        const baseScore = 32
          + Math.min(reportCount * 4, 20)
          + Math.min(verifiedCount * 6, 18)
          + Math.min(proofCount * 4, 12)
          + (recentCount ? 8 : 0)
          + (familyApproved ? 12 : 0)
          + (pricingFriendly ? 6 : 0)
          + (eventFriendly ? 4 : 0)
          + (normalized.favorite || normalized.watched ? 4 : 0)
          + (localShop ? 4 : 0);
        const trustScore = Math.min(98, Math.max(24, baseScore));
        const confidence = trustScore >= 82 ? "Strong" : trustScore >= 66 ? "Moderate" : trustScore >= 48 ? "Building" : "Low";
        const activity = recentCount ? `${recentCount} recent` : reportCount ? `${reportCount} total` : "Needs reports";
        const trustBadge = familyApproved ? "Trusted family shop" : localShop ? "Local shop candidate" : "Shared store";
        const demandLabel = reportCount >= 5 || recentCount >= 2 ? "Local demand high" : reportCount >= 2 ? "Normal demand" : "Needs signal";
        const lastReportLabel = getStoreLastReportLabel(storeReports);
        return {
          store,
          trustScore,
          confidence,
          reportCount,
          verifiedCount,
          proofCount,
          recentCount,
          activity,
          trustBadge,
          demandLabel,
          lastReportLabel,
          localShop,
          familyApproved,
          eventFriendly,
          donationPartner,
          pricingFriendly,
          locationLabel: [storeTownLabel(normalized) || "Unknown area", normalizeStoreRegion(normalized.region || "") || normalizeStateLabel(normalized.state || homeStateName)].filter(Boolean).join(" / "),
        };
      })
      .sort((a, b) => {
        if (b.trustScore !== a.trustScore) return b.trustScore - a.trustScore;
        if (b.recentCount !== a.recentCount) return b.recentCount - a.recentCount;
        return getStoreDisplayName(a.store).localeCompare(getStoreDisplayName(b.store));
      });
  }, [stores, reportsByStore, adminMode, scoutNow, homeStateName]);

  const topTrustedShopProfiles = useMemo(() => trustedShopProfiles.filter(profile => matchesOverviewArea(profile.store)).slice(0, 4), [trustedShopProfiles, matchesOverviewArea]);

  const scoutReliabilitySummary = useMemo(() => {
    const strong = trustedShopProfiles.filter((profile) => profile.confidence === "Strong").length;
    const moderate = trustedShopProfiles.filter((profile) => profile.confidence === "Moderate").length;
    const familySafe = trustedShopProfiles.filter((profile) => profile.familyApproved).length;
    const proofBacked = trustedShopProfiles.filter((profile) => profile.proofCount > 0).length;
    return [
      { label: "Strong stores", value: strong, detail: "trusted report history" },
      { label: "Moderate stores", value: moderate, detail: "usable but still building" },
      { label: "Family-safe shops", value: familySafe, detail: "approved or kid-supportive" },
      { label: "Proof-backed", value: proofBacked, detail: "photos or evidence saved" },
    ];
  }, [trustedShopProfiles]);

  const selectedTrustedShopProfile = useMemo(() => {
    if (!selectedStore) return null;
    return trustedShopProfiles.find((profile) => String(profile.store.id) === String(selectedStore.id)) || null;
  }, [selectedStore, trustedShopProfiles]);

  const reportRetailerCards = useMemo(() => {
    const counts = stores.reduce((acc, store) => {
      if (!isStoreActiveForViewer(store, { admin: adminMode })) return acc;
      const retailer = normalizeReportRetailer(getReportRetailer(store));
      acc[retailer] = (acc[retailer] || 0) + 1;
      return acc;
    }, {});
    return REPORT_RETAILER_OPTIONS.map((retailer) => ({
      retailer,
      count: counts[retailer] || 0,
      selected: reportRetailer === retailer,
    }));
  }, [stores, reportRetailer, adminMode]);

  const reportSelectedRetailerStores = useMemo(() => {
    if (!reportRetailer) return [];
    const location = { lat: reportForm.lat, lng: reportForm.lng };
    return stores
      .filter((store) => isStoreActiveForViewer(store, { admin: adminMode }))
      .filter((store) => storeMatchesReportRetailer(store, reportRetailer))
      .filter((store) => !reportStoreSearch || storeMatchesSearch(store, reportStoreSearch))
      .map((store) => {
        const storeReports = reportsByStore[store.id] || [];
        const lastReportAt = Math.max(0, ...storeReports.map(getStoreReportTimestamp));
        const distance = getStoreDistanceMiles(store, location, reportZip);
        return {
          store,
          storeReports,
          lastReportAt,
          distance,
          status: getStoreScoutStatus(store, storeReports),
          lastReportLabel: getStoreLastReportLabel(storeReports),
          restockWindow: getStoreRestockWindow(store),
        };
      })
      .sort((a, b) => {
        const aDistance = Number.isFinite(a.distance) ? a.distance : Number.POSITIVE_INFINITY;
        const bDistance = Number.isFinite(b.distance) ? b.distance : Number.POSITIVE_INFINITY;
        if (aDistance !== bDistance) return aDistance - bDistance;
        const aFavorite = a.store.favorite || a.store.watched ? 1 : 0;
        const bFavorite = b.store.favorite || b.store.watched ? 1 : 0;
        if (aFavorite !== bFavorite) return bFavorite - aFavorite;
        if (a.lastReportAt !== b.lastReportAt) return b.lastReportAt - a.lastReportAt;
        const cityCompare = String(a.store.city || "").localeCompare(String(b.store.city || ""));
        if (cityCompare) return cityCompare;
        return getStoreDisplayName(a.store).localeCompare(getStoreDisplayName(b.store));
      });
  }, [stores, reportRetailer, reportStoreSearch, reportsByStore, reportForm.lat, reportForm.lng, reportZip, adminMode]);

  const selectedReportTypeOption = useMemo(() => {
    return REPORT_TYPE_OPTIONS.find((option) => (
      option.reportType === reportForm.reportType &&
      option.stockStatus === reportForm.stockStatus &&
      option.sourceType === reportForm.sourceType
    )) || REPORT_TYPE_OPTIONS.find((option) => (
      option.reportType === reportForm.reportType &&
      option.stockStatus === reportForm.stockStatus
    )) || REPORT_TYPE_OPTIONS[0];
  }, [reportForm.reportType, reportForm.stockStatus, reportForm.sourceType]);

  const selectedReportStoreCard = useMemo(() => {
    const store = selectedStore;
    if (!store) return null;
    const storeReports = reportsByStore[store.id] || [];
    return {
      store,
      storeReports,
      distance: getStoreDistanceMiles(store, { lat: reportForm.lat, lng: reportForm.lng }, reportZip),
      status: getStoreScoutStatus(store, storeReports),
      lastReportLabel: getStoreLastReportLabel(storeReports),
      restockWindow: getStoreRestockWindow(store),
    };
  }, [selectedStore, reportsByStore, reportForm.lat, reportForm.lng, reportZip]);

  const reportReviewItems = useMemo(() => (
    normalizeReportItemsForForm(reportForm).filter((item) => (
      item.productName || item.quantity || item.price || item.note || item.catalogProductSnapshot
    ))
  ), [reportForm]);







  function renderCompactReportCard(report, options = {}) {
    const store = getReportStore(report);
    const status = scoutReportStatusLabel(report);
    const itemsSeen = normalizeReportItemsForForm(report).filter((item) => String(item.productName || "").trim());
    const visibleItems = itemsSeen.slice(0, 3);
    const extraCount = Math.max(0, itemsSeen.length - visibleItems.length);
    const rawStoreName = store.nickname || store.name || report.storeName || report.store_name || "";
    const storeName = rawStoreName && !/unknown store/i.test(rawStoreName) ? rawStoreName : "Store not selected";
    const retailer = store.chain || store.storeGroup || report.retailer || "Retailer not added";
    const area = [store.city || report.city, store.region || report.region].filter(Boolean).join(" / ");
    const note = report.note || report.notes || report.reportText || report.report_text || "";
    const photoUrls = getScoutReportPhotoUrls(report);
    const photo = photoUrls[0] || "";
    const stockStatus = scoutStockStatusLabel(report.stockStatus || report.stock_status || report.reportStatus || report.report_status);
    const aiPending = Boolean(photo && !itemsSeen.length) || report.needsReview || report.needs_review;
    const sourceLabel = scoutSourceTypeLabel(report.sourceType || report.source_type);
    const confidence = report.confidence || "";
    const historicalImport = String(report.sourceType || report.source_type || "").toLowerCase() === "historical_import" || report.importedByAdmin || report.imported_by_admin;
    const submittedByLabel = ownsScoutReport(report) ? "You" : report.submittedByDisplay || report.submitted_by_display || report.displayName || report.reportedBy || report.reported_by || "Restocks user";
    const freshnessLabel = scoutFreshnessLabel(report);
    const trustLabel = restockReportTrustLabel(report, Boolean(photo));
    const primarySummary = visibleItems[0]
      ? summarizeReportItem(visibleItems[0], money)
      : note || stockStatus || status || "Store report";
    const canManageScoutReport = adminMode || ownsScoutReport(report);
    const compactReportActions = [
      { label: "View", onClick: () => openReportDetails(report) },
      ...(canManageScoutReport ? [{ label: adminMode ? "Edit details" : "Add details", onClick: () => startEditingReport(report) }] : []),
      ...(typeof onFlagReport === "function" && !ownsScoutReport(report) ? [{ label: "Report", danger: true, onClick: () => onFlagReport(report) }] : []),
      ...(canBlockReporter(report) ? [{ label: "Block reporter", danger: true, onClick: () => blockReporter(report) }] : []),
    ];
    if (options.feed) {
      const stockGroup = restockReportStockGroup(report);
      return (
        <article className="scout-feed-report-card" key={report.id || report.reportId || `${storeName}-${note}`}>
          <div className="scout-feed-report-card__signal">
            <span className={`scout-feed-stock scout-feed-stock--${stockGroup}`}>{stockStatus || restockReportStockLabel(report)}</span>
            <span>{restockReportObservedLabel(report, scoutNow)}</span>
          </div>
          <div className="scout-feed-report-card__body">
            <div className="scout-feed-report-card__copy">
              <h3>{storeName}</h3>
              <p className="scout-feed-report-card__location">{retailer}{area ? ` · ${area}` : ""}</p>
              <p className="scout-feed-report-card__items">{visibleItems.length ? visibleItems.map((item) => item.productName).join(" · ") : report.productCategory || report.product_category || report.productType || report.product_type || note || "No item details added"}{extraCount ? ` · +${extraCount} more item${extraCount === 1 ? "" : "s"}` : ""}</p>
            </div>
            {photo ? <div className="scout-feed-report-card__photo"><PrivateStorageImage src={photo} alt="Attached observation photo" authorizePrivate /></div> : null}
          </div>
          <div className="scout-feed-report-card__footer">
            <p>{trustLabel}{historicalImport ? " · Not live verified" : photo && trustLabel !== "Photo attached" ? " · Photo attached" : ""}</p>
            <button type="button" className="secondary-button" onClick={(event) => openReportDetails(report, event.currentTarget)}>View details <span aria-hidden="true">→</span></button>
          </div>
        </article>
      );
    }
    return (
      <article className="scout-report-compact-card scout-page-report-card" key={report.id || report.reportId || `${storeName}-${note}`}>
        <div className="scout-report-card-main">
          <div className="scout-report-title-row">
            <div>
              <h3>{storeName}</h3>
              <p>{retailer}{area ? ` | ${area}` : ""}</p>
            </div>
              <span className={`status-badge scout-report-status scout-report-status-${status.toLowerCase().replace(/\s+/g, "-")}`}>{status}</span>
          </div>
          <div className="scout-report-human-summary scout-page-report-summary">
            <strong>{primarySummary}</strong>
            <span>{stockStatus || status}</span>
            <span>Observed {friendlyScoutTimestamp(report)}</span>
          </div>
          <div className="scout-report-meta">
            <span>Visit: {friendlyScoutTimestamp(report)}</span>
            <span>Freshness: {freshnessLabel}</span>
            {stockStatus ? <span>{stockStatus}</span> : null}
            {sourceLabel ? <span>Source: {sourceLabel}</span> : null}
            {confidence ? <span>Signal: {confidence}</span> : null}
            {adminMode && report.visibility ? <span>{scoutVisibilityLabel(report.visibility)}</span> : null}
            <span>Submitted by {submittedByLabel}</span>
          </div>
          <div className="scout-signal-badge-row" aria-label="Restock signal trust">
            <span className="mini-badge">{trustLabel}</span>
            <span className="mini-badge">{freshnessLabel}</span>
            {photo ? <span className="mini-badge">Photo attached</span> : null}
            {historicalImport ? <span className="mini-badge scout-historical-import-badge">Historical import</span> : null}
          </div>
          {historicalImport ? (
            <p className="scout-report-historical-note">Pulled from Facebook groups, friends, or admin notes. Not live verified.</p>
          ) : null}
          <div className="scout-report-items">
            <strong>Items seen</strong>
            {visibleItems.length ? visibleItems.map((item, index) => (
              <p key={`${item.productName}-${index}`}>{summarizeReportItem(item, money)}{item.note ? ` - ${item.note}` : ""}</p>
            )) : (
              <div className="scout-report-general-details">
                {stockStatus ? <p>{stockStatus}</p> : null}
                {photo ? <p>Photo uploaded - Items not identified yet</p> : null}
                {aiPending && !photo ? <p>Items not identified yet</p> : null}
                {note && !stockStatus && !photo ? <p>General store note</p> : null}
                {!stockStatus && !photo && !note ? <p>No item details added</p> : null}
              </div>
            )}
            {extraCount ? <p className="compact-subtitle">+ {extraCount} more item{extraCount === 1 ? "" : "s"}</p> : null}
          </div>
          {!options.compact && (note || (!stockStatus && !photo)) ? <p className="scout-report-notes">{note || "No notes/details added."}</p> : null}
        </div>
        <div className="scout-report-side">
          {photo ? <PrivateStorageImage src={photo} alt="" authorizePrivate /> : <span>No photo attached</span>}
          <OverflowMenu
            actions={compactReportActions}
            onDelete={adminMode ? () => setDeleteReportTarget(report) : null}
          />
        </div>
        {!options.inDetail ? (
          <div className="scout-report-card-action">
            <button type="button" className="secondary-button" onClick={(event) => openReportDetails(report, event.currentTarget)}>View details</button>
          </div>
        ) : null}
      </article>
    );
  }

  const dailyLocalReport = useMemo(() => {
    const today = new Date(scoutNow);
    const todayName = today.toLocaleDateString(undefined, { weekday: "long" });

    return stores
      .map((store) => {
        const storeReports = reportsByStore[store.id] || [];
        const reportDays = storeReports.map((report) => dayName(getReportDate(report)));
        const [commonDay, commonDayCount] = getMostCommon(reportDays);
        const reportTimes = storeReports.map((report) => getReportTime(report).slice(0, 2)).filter(Boolean);
        const [commonHour, commonHourCount] = getMostCommon(reportTimes);
        const lastReport = [...storeReports].sort((a, b) => {
          const aDate = `${getReportDate(a)}T${getReportTime(a) || "00:00"}`;
          const bDate = `${getReportDate(b)}T${getReportTime(b) || "00:00"}`;
          return new Date(bDate) - new Date(aDate);
        })[0];

        let score = 20;
        const reasons = [];

        if (commonDay && commonDay === todayName) {
          score += 35;
          reasons.push(`${todayName} is the most common report day`);
        }

        if (store.status === "Found") {
          score += 20;
          reasons.push("recent report marked this store as found");
        }

        if (lastReport?.verified) {
          score += 15;
          reasons.push("latest tip is verified");
        }

        if (storeReports.length >= 3) {
          score += 10;
          reasons.push(`${storeReports.length} restock reports are logged`);
        }

        if (!reasons.length) {
          reasons.push("needs more local report history");
        }

        return {
          store,
          score: Math.min(score, 95),
          commonDay,
          commonDayCount,
          commonHour,
          commonHourCount,
          lastReport,
          reason: reasons.join("; "),
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  }, [stores, reportsByStore, scoutNow]);

  const routeCandidates = useMemo(() => {
    return stores.map((store) => {
      if (routeForm.region !== "All" && store.region !== routeForm.region) return null;
      const group = getStoreGroup(store);
      const storeReports = reportsByStore[store.id] || [];
      const tidepoolMatches = tidepoolReports.filter((report) => String(report.storeId) === String(store.id));
      const latestReport = [...storeReports].sort((a, b) => {
        const aDate = `${getReportDate(a)}T${getReportTime(a) || "00:00"}`;
        const bDate = `${getReportDate(b)}T${getReportTime(b) || "00:00"}`;
        return new Date(bDate) - new Date(aDate);
      })[0];
      const dailyScore = dailyLocalReport.find((entry) => entry.store.id === store.id)?.score || 20;
      const tidepoolScore = Math.max(...tidepoolMatches.map((report) => Number(report.confidenceScore || 0)), 0);
      const recentConfirmed = tidepoolMatches.some((report) => report.verificationStatus === "verified" || report.verifiedByCount > 0);
      const strictLimit = /limit|one per|1 per|strict/i.test(`${store.limitPolicy || ""} ${store.notes || ""}`);
      const distance = numericDistance(store);
      const reportCountToday = storeReports.filter((report) => getReportDate(report) === new Date(scoutNow).toISOString().slice(0, 10)).length;
      const lastReportTime = latestReport ? `${getReportDate(latestReport)} ${getReportTime(latestReport)}`.trim() : "";
      const valueScore = (recentConfirmed ? 25 : 0) + tidepoolScore + (store.priority || store.favorite ? 12 : 0) - (strictLimit ? 5 : 0);
      return {
        store,
        group,
        distance,
        reportCountToday,
        dailyScore,
        tidepoolScore,
        valueScore,
        recentConfirmed,
        strictLimit,
        lastReportTime,
        latestReport,
      };
    }).filter(Boolean);
  }, [stores, reportsByStore, tidepoolReports, dailyLocalReport, routeForm.region, scoutNow]);

  const suggestedRouteStops = useMemo(() => {
    return buildSuggestedRoute(routeCandidates, {
      includedGroups: routeForm.includedGroups,
      lockedStoreIds: routeForm.lockedStoreIds,
      maxDistance: routeForm.maxDistance,
      maxStops: routeForm.maxStops,
      routeGoal: routeForm.routeGoal,
    });
  }, [routeCandidates, routeForm.includedGroups, routeForm.lockedStoreIds, routeForm.maxDistance, routeForm.maxStops, routeForm.routeGoal]);

  const scoredRouteCandidates = useMemo(() => {
    return buildSuggestedRoute(routeCandidates, {
      includedGroups: routeForm.includedGroups,
      lockedStoreIds: routeForm.lockedStoreIds,
      maxDistance: routeForm.maxDistance,
      maxStops: Math.max(routeCandidates.length, 1),
      routeGoal: routeForm.routeGoal,
    });
  }, [routeCandidates, routeForm.includedGroups, routeForm.lockedStoreIds, routeForm.maxDistance, routeForm.routeGoal]);

  const restockHistory = useMemo(() => {
    return [...visibleAllReports]
      .sort((a, b) => {
        const aDate = `${getReportDate(a)}T${getReportTime(a) || "00:00"}`;
        const bDate = `${getReportDate(b)}T${getReportTime(b) || "00:00"}`;
        return new Date(bDate) - new Date(aDate);
      });
  }, [visibleAllReports]);
  const displayedRestockHistory = showAllRestockHistory ? restockHistory : restockHistory.slice(0, 20);
  const reportDetailsStore = selectedReportTarget ? findStoreRecord(getReportStoreId(selectedReportTarget)) : null;

  const enrichedTidepoolReports = useMemo(() => {
    return tidepoolReports
      .map((report) => {
        const ageHours = (scoutNow - new Date(report.reportTime || report.lastUpdated || scoutNow).getTime()) / 3600000;
        const expired = ageHours > 6 && ["Restock sighting", "Product sighting", "Online drop alert"].includes(report.reportType);
        const status = expired && report.verificationStatus !== "verified" ? "expired" : report.verificationStatus;
        const weightedScore =
          Number(report.confidenceScore || 0) +
          (status === "verified" ? 20 : 0) +
          (report.photoUrl ? 10 : 0) -
          Number(report.disputedByCount || 0) * 12;
        return { ...report, computedStatus: status, weightedScore: Math.max(0, Math.min(100, weightedScore)) };
      })
      .sort((a, b) => new Date(b.reportTime || b.lastUpdated || 0) - new Date(a.reportTime || a.lastUpdated || 0));
  }, [tidepoolReports, scoutNow]);

  const filteredTidepoolReports = useMemo(() => {
    return enrichedTidepoolReports.filter((report) => {
      if (tidepoolFilter === "Verified") return report.computedStatus === "verified";
      if (tidepoolFilter === "Online Drops") return report.reportType === "Online drop alert";
      if (tidepoolFilter === "Deals") return report.reportType === "Price/deal sighting";
      if (tidepoolFilter === "High Confidence") return report.weightedScore >= 75;
      if (tidepoolFilter === "Needs Verification") return report.computedStatus === "pending";
      if (tidepoolFilter === "My Reports") return report.userId === LOCAL_SCOUT_USER_ID;
      if (tidepoolFilter === "Favorite Stores") return report.favoriteStore;
      if (tidepoolFilter === "Watchlist Items") return report.watchlistItem;
      return true;
    });
  }, [enrichedTidepoolReports, tidepoolFilter]);

  const filteredTidepoolEvents = useMemo(() => {
    const today = new Date(scoutNow).toISOString().slice(0, 10);
    return tidepoolEvents
      .filter((event) => {
        if (tidepoolEventFilter === "Upcoming") return !event.startDate || event.startDate >= today;
        if (tidepoolEventFilter === "Nearby") return !event.onlineEvent;
        if (tidepoolEventFilter === "Kid-Friendly") return event.kidFriendly;
        if (tidepoolEventFilter === "Giveaways") return /giveaway|pack/i.test(`${event.eventType} ${event.eventTitle}`);
        if (tidepoolEventFilter === "Donation Drives") return event.donationAccepted || /donation/i.test(event.eventType);
        if (tidepoolEventFilter === "Trade Day") return /trade/i.test(event.eventType);
        if (tidepoolEventFilter === "Online") return event.onlineEvent;
        if (tidepoolEventFilter === "Verified Only") return event.verificationStatus === "verified";
        if (tidepoolEventFilter === "My Events") return event.userId === LOCAL_SCOUT_USER_ID;
        return true;
      })
      .sort((a, b) => `${a.startDate || ""}T${a.startTime || "00:00"}`.localeCompare(`${b.startDate || ""}T${b.startTime || "00:00"}`));
  }, [tidepoolEvents, tidepoolEventFilter, scoutNow]);

  const tidepoolAlerts = useMemo(() => {
    const reportAlerts = enrichedTidepoolReports
      .filter((report) => {
        if (!alertSettings.enabled) return false;
        if (alertSettings.verifiedOnly && report.computedStatus !== "verified") return false;
        if (alertSettings.favoriteStoresOnly && !report.favoriteStore) return false;
        if (!alertSettings.onlineDropAlerts && report.reportType === "Online drop alert") return false;
        if (!alertSettings.watchlistAlerts && report.watchlistItem) return false;
        return report.weightedScore >= 60 || report.computedStatus === "verified";
      })
      .slice(0, 5);
    const eventAlerts = tidepoolEvents
      .filter((event) => {
        if (!alertSettings.enabled) return false;
        if (alertSettings.verifiedOnly && event.verificationStatus !== "verified") return false;
        return event.eventStatus !== "canceled" && (event.kidFriendly || event.donationAccepted || event.saved);
      })
      .slice(0, 3)
      .map((event) => ({
        reportId: event.eventId,
        reportType: event.kidFriendly ? "Kid-friendly event near you" : event.donationAccepted ? "Donation drive posted" : "Saved event reminder",
        storeName: event.locationName || event.city || "Community Events",
        productName: event.eventTitle,
      }));
    return [...reportAlerts, ...eventAlerts].slice(0, 6);
  }, [enrichedTidepoolReports, tidepoolEvents, alertSettings]);

  const bestBuySummary = useMemo(() => {
    const inStock = bestBuyStockResults.filter((item) => /in stock|shipping available/i.test(`${item.stockStatus} ${item.onlineAvailability} ${item.shippingAvailability}`));
    const pickup = bestBuyStockResults.filter((item) => /pickup|limited/i.test(`${item.stockStatus} ${item.pickupAvailability}`));
    const needsReview = bestBuyStockResults.filter((item) => Number(item.matchConfidence || 0) < 70);
    const deadStock = bestBuyStoreStock.filter((item) => Number(item.deadStockScore || 0) >= 40);
    return { inStock, pickup, needsReview, deadStock };
  }, [bestBuyStockResults, bestBuyStoreStock]);
  const isBestBuyRetailerSelected = /best buy/i.test(selectedChain);
  const bestBuyLastChecked = bestBuyStockResults[0]?.lastChecked || bestBuyStockHistory[0]?.checkedAt || "Not checked in beta yet";
  const bestBuySourceStatus = bestBuyStockResults[0]?.sourceStatus || bestBuyStockResults[0]?.sourceType || "unavailable";

  const bestBuySourceReports = useMemo(
    () => enrichedTidepoolReports.filter((report) => /best_buy|Best Buy Source|Best Buy/i.test(`${report.sourceType} ${report.displayName} ${report.storeName}`)),
    [enrichedTidepoolReports]
  );

  const combinedScoutAlerts = useMemo(() => {
    const bestBuyMapped = bestBuyAlerts.slice(0, 4).map((alert) => ({
      reportId: alert.alertId,
      reportType: alert.type,
      storeName: "Best Buy",
      productName: alert.title || alert.message,
      sourceType: alert.sourceStatus || alert.sourceType || "Best Buy",
      createdAt: alert.createdAt || alert.lastChecked || "",
    }));
    const mappedTidepool = tidepoolAlerts.map((alert) => ({
      ...alert,
      sourceType: alert.sourceType || "Restock report",
      createdAt: alert.createdAt || alert.reportTime || alert.lastUpdated || "",
    }));
    const grouped = new Map();
    [...bestBuyMapped, ...mappedTidepool].forEach((alert) => {
      const key = `${alert.reportType || "alert"}-${alert.storeName || ""}-${alert.productName || ""}`.toLowerCase();
      if (!grouped.has(key)) {
        grouped.set(key, { ...alert, duplicateCount: 1 });
        return;
      }
      grouped.set(key, {
        ...grouped.get(key),
        duplicateCount: grouped.get(key).duplicateCount + 1,
      });
    });
    return Array.from(grouped.values()).slice(0, 12);
  }, [bestBuyAlerts, tidepoolAlerts]);

  const scoutBadge =
    scoutProfile.verifiedReportCount >= 30 || scoutProfile.trustScore >= 90
      ? "Verified Reporter"
      : scoutProfile.verifiedReportCount >= 15 || scoutProfile.trustScore >= 82
        ? "Trusted Reporter"
        : scoutProfile.verifiedReportCount >= 5
          ? "Community Helper"
          : scoutProfile.badgeLevel || "New Reporter";
  const visibleScoutAlerts = combinedScoutAlerts.filter((alert) => {
    const id = alert.reportId || alert.alertId || `${alert.reportType}-${alert.productName}-${alert.createdAt}`;
    return !dismissedAlertIds.includes(id);
  });
  const topActiveAlerts = showAllAlerts ? visibleScoutAlerts : visibleScoutAlerts.slice(0, 5);
  const alertPreferenceRows = [
    { key: "enabled", label: "Restock alerts", description: "Turn Restocks alerting on or off." },
    { key: "favoriteStoresOnly", label: "Favorite store alerts", description: "Prioritize reports from stores you care about." },
    { key: "watchlistAlerts", label: "Watchlist product alerts", description: "Notify when watched products appear in reports." },
    { key: "onlineDropAlerts", label: "Online drop alerts", description: "Include online drop and Best Buy source updates." },
    { key: "verifiedOnly", label: "Verified-only alerts", description: "Only surface higher-confidence reports." },
    { key: "quietHours", label: "Quiet hours", description: "Pause non-urgent alerts during quiet time later." },
  ];
  const watchedStoreOverviewRows = sortStores(stores.filter((store) =>
    isStoreActiveForViewer(store, { admin: adminMode }) && (store.favorite || store.watched)
  ), "distance").slice(0, 3);
  const watchedStoreSlotLimit = 3;
  const watchedStoreUsagePercent = Math.min(100, Math.round((watchedStoreOverviewRows.length / watchedStoreSlotLimit) * 100));
  const scoutOverviewReportRows = [...overviewRecentReports]
    .sort((a, b) => restockReportObservedTimestamp(b) - restockReportObservedTimestamp(a))
    .slice(0, 3)
    .map((report, index) => {
      const store = getReportStore(report);
      const reportItems = normalizeReportItemsForForm(report).filter((item) => String(item.productName || "").trim());
      const confidenceScore = scoutSignalConfidencePercent(report);
      const proofCount = getScoutReportPhotoUrls(report).length + (Array.isArray(report.evidence) ? report.evidence.length : 0);
      const stockStatus = scoutStockStatusLabel(report.stockStatus || report.stock_status || report.reportStatus || report.report_status);
      return {
        key: report.id || report.reportId || report.report_id || `scout-overview-report-${index}`,
        storeName: getStoreDisplayName(store) || report.storeName || report.store_name || "Local store",
        retailer: store.chain || store.retailer || report.retailer || getStoreGroup(store) || "Restock signal",
        area: [store.city || report.city, normalizeStoreRegion(store.region || report.region)].filter(Boolean).join(" / "),
        summary: reportItems[0]
          ? summarizeReportItem(reportItems[0], money)
          : report.productName || report.product_name || report.note || report.notes || stockStatus || "Store signal needs details",
        status: stockStatus || scoutReportStatusLabel(report),
        freshness: scoutFreshnessLabel(report),
        // #41 (Nov 29 2026): the label comes with a readable time.
        seenAt: reportTimeLabel(restockReportObservedTimestamp(report) || ""),
        confidenceScore,
        confidenceLabel: scoutSignalConfidenceLabel(confidenceScore),
        confidenceTone: scoutSignalTone(confidenceScore),
        proofLabel: proofCount ? `${proofCount} proof item${proofCount === 1 ? "" : "s"}` : "Proof needed",
      };
    });
  const scoutOverviewLeadReport = scoutOverviewReportRows[0];
  const scoutOverviewTopProfile = topTrustedShopProfiles[0] || null;
  const scoutOverviewMapRows = useMemo(() => {
    const seen = new Set();
    const hasExactCoordinates = (row = {}) => {
      const store = row.store || row.profile?.store || row;
      const lat = store.latitude ?? store.lat ?? row.latitude ?? row.lat;
      const lng = store.longitude ?? store.lng ?? row.longitude ?? row.lng;
      return [lat, lng].every((value) => value !== null && value !== undefined && String(value).trim() !== "" && Number.isFinite(Number(value)));
    };
    const addMapRow = (row = {}, meta = {}) => {
      const store = row.store || meta.store || row.profile?.store || {};
      const id = String(
        meta.id ||
        row.id ||
        row.reportId ||
        row.report_id ||
        store.id ||
        store.storeId ||
        store.store_id ||
        `${meta.name || row.name || store.name || store.storeName || "store"}-${meta.area || store.city || row.city || seen.size}`
      ).trim();
      if (!id || seen.has(id)) return null;
      seen.add(id);
      const name = meta.name || row.name || getStoreDisplayName(store) || row.storeName || row.store_name || "Watched store";
      const retailer = meta.retailer || row.retailer || store.retailer || store.chain || getStoreGroup(store) || "Store";
      const area = meta.area || row.area || [store.city || row.city, normalizeStoreRegion(store.region || row.region)].filter(Boolean).join(" / ") || "Area protected";
      return {
        ...row,
        ...meta,
        id,
        store,
        name,
        retailer,
        area,
        watchlisted: Boolean(meta.watchlisted || row.watchlisted || store.favorite || store.watched),
      };
    };

    const activeStoreRows = sortStores(
      stores.filter((store) => isStoreActiveForViewer(store, { admin: adminMode })),
      "distance"
    );
    const regionalStoreRows = activeStoreRows.filter((store) =>
      matchesOverviewArea(store) &&
      (selectedState === "All" || normalizeStateLabel(store.state) === selectedState) &&
      (selectedRegion === "All" || normalizeStoreRegion(store.region) === selectedRegion)
    );
    const mapDirectoryRows = [...regionalStoreRows].sort((left, right) => {
      const leftHasCoordinates = hasExactCoordinates(left);
      const rightHasCoordinates = hasExactCoordinates(right);
      if (leftHasCoordinates !== rightHasCoordinates) return rightHasCoordinates ? 1 : -1;
      return String(getStoreDisplayName(left)).localeCompare(String(getStoreDisplayName(right)));
    });
    const topProfileStore = scoutOverviewTopProfile?.store || null;
    const mapTopProfile = topProfileStore && matchesOverviewArea(topProfileStore) ? scoutOverviewTopProfile : null;
    const candidateRows = [
      ...watchedStoreOverviewRows.filter(matchesOverviewArea).map((store) => addMapRow(store, {
        id: store.id,
        store,
        watchlisted: true,
        area: [storeTownLabel(store), normalizeStoreRegion(store.region)].filter(Boolean).join(" / "),
      })),
      mapTopProfile ? addMapRow(mapTopProfile.store, {
        id: mapTopProfile.store.id,
        store: mapTopProfile.store,
        trusted: true,
        area: mapTopProfile.areaLabel,
      }) : null,
      ...overviewRecentReports.slice(0, 8).map((report) => {
        const store = getReportStore(report);
        return addMapRow({ ...report, store }, {
          id: report.id || report.reportId || report.report_id || store.id,
          name: getStoreDisplayName(store) || report.storeName || report.store_name,
          retailer: store.chain || store.retailer || report.retailer,
          area: [store.city || report.city, normalizeStoreRegion(store.region || report.region)].filter(Boolean).join(" / "),
          reportStatus: scoutReportStatusLabel(report),
          watchlisted: Boolean(store.favorite || store.watched || report.favoriteStore),
        });
      }),
      ...mapDirectoryRows.slice(0, 16).map((store) => addMapRow(store, {
        id: store.id,
        store,
        area: [storeTownLabel(store), normalizeStoreRegion(store.region)].filter(Boolean).join(" / "),
      })),
    ].filter(Boolean);
    return candidateRows
      .sort((left, right) => {
        const coordinateDifference = Number(hasExactCoordinates(right)) - Number(hasExactCoordinates(left));
        if (coordinateDifference) return coordinateDifference;
        const priorityDifference = Number(Boolean(right.watchlisted || right.trusted)) - Number(Boolean(left.watchlisted || left.trusted));
        if (priorityDifference) return priorityDifference;
        return String(left.name || "").localeCompare(String(right.name || ""));
      })
      .slice(0, 18);
  }, [adminMode, scoutOverviewTopProfile, selectedRegion, selectedState, stores, overviewRecentReports, watchedStoreOverviewRows, getReportStore, matchesOverviewArea]);
  if (selectedMapStoreId && !scoutOverviewMapRows.some((row) => String(row.id) === String(selectedMapStoreId))) {
    setSelectedMapStoreId("");
  }
  const selectedMapStore = scoutOverviewMapRows.find((row) => String(row.id) === String(selectedMapStoreId)) || null;
  const selectedMapStoreCoordinates = selectedMapStore
    ? {
      lat: Number(selectedMapStore.latitude ?? selectedMapStore.lat ?? selectedMapStore.store?.latitude ?? selectedMapStore.store?.lat),
      lng: Number(selectedMapStore.longitude ?? selectedMapStore.lng ?? selectedMapStore.store?.longitude ?? selectedMapStore.store?.lng),
    }
    : null;
  const selectedMapStoreHasCoordinates = Boolean(
    selectedMapStoreCoordinates &&
    Number.isFinite(selectedMapStoreCoordinates.lat) &&
    Number.isFinite(selectedMapStoreCoordinates.lng)
  );
  const scoutOverviewStats = [
    { label: "Current reports", value: overviewRecentReports.length, detail: "selected area · past 24 hours" },
    { label: "Watched stores", value: `${watchedStoreOverviewRows.length}/${watchedStoreSlotLimit}`, detail: "free launch slots" },
    { label: "Trusted shops", value: topTrustedShopProfiles.length, detail: "ranked by proof" },
    { label: "Active alerts", value: visibleScoutAlerts.length, detail: "Restocks and drops" },
  ];
  const scoutOverviewEventRows = filteredTidepoolEvents.slice(0, 3).map((event, index) => {
    const eventDate = event.startDate || event.date || "";
    const eventMs = eventDate ? new Date(`${eventDate}T00:00:00`).getTime() : 0;
    const daysUntil = eventMs ? Math.ceil((eventMs - scoutNow) / 86400000) : null;
    const urgency = daysUntil !== null && daysUntil <= 2 ? "live" : daysUntil !== null && daysUntil <= 14 ? "soon" : "planned";
    return {
      key: event.eventId || event.id || `scout-event-${index}`,
      label: daysUntil === null ? "Calendar" : daysUntil <= 0 ? "Today" : `${daysUntil}d`,
      title: event.eventTitle || event.title || "Local event",
      detail: [event.eventType, event.locationName || event.city || "Restocks calendar"].filter(Boolean).join(" | "),
      urgency,
    };
  });
  const scoutOverviewAlertRows = visibleScoutAlerts.slice(0, 3).map((alert, index) => ({
    key: alert.reportId || alert.alertId || `scout-alert-release-${index}`,
    label: /best buy|online/i.test(`${alert.sourceType} ${alert.storeName}`) ? "Online" : "Alert",
    title: alert.productName || alert.title || alert.reportType || "Saved restock alert",
    detail: [alert.storeName || "Restocks", alert.reportType || alert.sourceType || "Watch signal"].filter(Boolean).join(" | "),
    urgency: index === 0 ? "soon" : "planned",
  }));
  const scoutOverviewReleaseRows = scoutOverviewEventRows.length
    ? scoutOverviewEventRows
    : scoutOverviewAlertRows.length
      ? scoutOverviewAlertRows
      : [{
        key: "scout-release-empty",
        label: "Watch",
        title: "Release calendar ready",
        detail: "Approved drops, shop events, and donation drives will appear here.",
        urgency: "planned",
      }];
  const scoutOverviewStateLabel = selectedState === "All" ? "Nationwide" : (getStoreDirectoryState(selectedState)?.shortName || selectedState);
  const scoutOverviewRegionLabel = nearbyPreference.mode === 'nearby' && nearbyPreference.area ? `near ${nearbyPreference.area.label}` : nearbyPreference.mode === 'online' ? 'Online' : selectedRegion === "All" ? scoutOverviewStateLabel : selectedRegion;
  // Reports tied to a store in the selected state and region; few or none
  // means the area needs more local reporters before signals are useful.
  const scoutAreaReportCount = overviewAreaReports.length;

  // Switches Restocks to another directory state and remembers it as the
  // user's state when the app supports that.
  function chooseDirectoryState(stateCode) {
    const state = getStoreDirectoryState(stateCode);
    if (!state) return;
    if (!loadedDirectoryStatesRef.current.has(state.code)) { loadedDirectoryStatesRef.current.add(state.code); loadStores(); }
    setSelectedState('All');
    setSelectedRegion('All');
    setSelectedCity("All");
    setSelectedCounty("All");
    if (typeof onStoreDirectoryStateChange === "function") onStoreDirectoryStateChange(state.code);
  }

  function renderStoreStatePicker() {
    return (
      <NationwideLocationPicker onAreaSelected={area => chooseDirectoryState(area.state)} />
    );
  }

  function renderFewReportsNote() {
    if (scoutAreaReportCount >= FEW_AREA_REPORTS) return null;
    return (
      <div className="scout-area-empty-note" role="status" style={{ ...styles.listCard, margin: "8px 0" }}>
        <strong>{scoutAreaReportCount ? `Only ${scoutAreaReportCount} report${scoutAreaReportCount === 1 ? "" : "s"} in ${scoutOverviewRegionLabel} so far` : `No reports in ${scoutOverviewRegionLabel} yet`}</strong>
        <p style={{ ...styles.tiny, margin: "4px 0 8px" }}>
          Reports are community observations, not live inventory. Store coverage varies by area; suggest a missing store to help build your local directory.
        </p>
        <button type="button" style={styles.buttonSoft} onClick={() => setScoutSubTab("reports")}>{scoutAreaReportCount ? "Add a report" : "Be the first to report"}</button>
        <button type="button" style={styles.buttonSoft} onClick={() => {
          setMissingStoreForm((current) => ({ ...current, state: selectedState === "All" ? homeStateName : selectedState, region: selectedRegion === "All" ? "" : selectedRegion }));
          setMissingStoreModalOpen(true);
        }}>Suggest a store</button>
      </div>
    );
  }
  const scoutCommandAreaLabel = scoutOverviewRegionLabel.replace(/\s*\/\s*757$/i, "");
  const scoutOverviewLocalStoreCount = scoutOverviewMapRows.length;
  const scoutOverviewMappedStoreCount = Math.min(scoutOverviewLocalStoreCount, 12);
  const scoutCommandStatus = [
    { key: "region", icon: "workspace", label: "Area", value: scoutCommandAreaLabel, detail: "manual location" },
    { key: "stores", icon: "scout", label: "Mapped stores", value: scoutOverviewMappedStoreCount, detail: "coordinate-backed" },
    { key: "reports", icon: "data", label: "Recent reports", value: overviewRecentReports.length, detail: "selected area · past 24 hours" },
    { key: "watched", icon: "bell", label: "Watched stores", value: `${watchedStoreOverviewRows.length}/${watchedStoreSlotLimit}`, detail: "alert priority" },
    { key: "safety", icon: "admin", label: "Family guard", value: "Protected", detail: "area-only location" },
  ];
  const scoutCommandPlan = [
    { key: "map", icon: "scout", label: "Check local map", detail: `${scoutOverviewMappedStoreCount} stores mapped`, action: () => setScoutOverviewView("map") },
    { key: "watch", icon: "bell", label: "Watch stores", detail: `${watchedStoreOverviewRows.length}/${watchedStoreSlotLimit} active`, action: () => setScoutSubTab("stores") },
    { key: "report", icon: "clipboard", label: "Add a report", detail: "Store, product, proof", action: () => setScoutSubTab("reports") },
    { key: "verify", icon: "admin", label: "Review trust", detail: topTrustedShopProfiles.length ? `${topTrustedShopProfiles.length} shop signals` : "Proof needed", action: () => setScoutSubTab("overview") },
  ];
  const scoutCommandRoutes = [
    { key: "overview", icon: "scout", label: "Overview", title: "Radar and proof", detail: "Map, reports, trust", ariaLabel: "Overview", active: scoutSubTab === "overview", action: () => setScoutSubTab("overview") },
    { key: "stores", icon: "workspace", label: "Stores", title: "Store Directory", detail: `${directoryStats.totalStores} saved rows`, ariaLabel: "Stores", active: scoutSubTab === "stores", action: () => setScoutSubTab("stores") },
    { key: "reports", icon: "clipboard", label: "Reports", title: "Submit Report", detail: "Product, time, proof", ariaLabel: "Reports", active: scoutSubTab === "reports", action: () => setScoutSubTab("reports") },
    { key: "route", icon: "map", label: "Route", title: "Route Planner", detail: "Safe store checks", ariaLabel: "Route Planner", active: scoutSubTab === "route", action: () => setScoutSubTab("route") },
    { key: "online", icon: "market", label: "Online", title: "Online Drops", detail: "Retailer source checks", ariaLabel: "Online Drops", active: scoutSubTab === "online", action: () => setScoutSubTab("online") },
    { key: "alerts", icon: "bell", label: "Alerts", title: "Watch Alerts", detail: "Store and product alerts", ariaLabel: "Alerts", active: scoutSubTab === "alerts", action: () => setScoutSubTab("alerts") },
  ];

  function applyTargetSubTab() {
    const nextSubTab = targetSubTabKey === "whatDidISee" ? "reports" : targetSubTabKey;
    setScoutSubTab(nextSubTab);

    if (targetSubTabKey === "reports" && targetSubTabAction === "editReport") {
      const report = targetReport;
      if (report) {
        setSelectedStoreId(report.storeId || report.store_id || selectedStoreId);
        startEditingReport(report);
      }
      return;
    }

    if (targetSubTabKey === "stores") {
      if (targetSubTabStoreId) openStoreDetail(targetSubTabStoreId);
      else setStoreDirectoryView("landing");
    }
    if (targetSubTabKey === "stores" && targetSubTabAction === "missingStore") {
      setMissingStoreModalOpen(true);
    }
    if ((targetSubTabKey === "reports" || targetSubTabKey === "whatDidISee") && targetSubTabAction === "productSighting") {
      const seededItem = makeBlankReportItem({
        rowId: `handoff-${targetToken}`,
        productId: targetSubTabProductId,
        productName: targetSubTabProductName,
        catalogProductSnapshot: targetSubTabProductSnapshot,
        manualItemEntry: !targetSubTabProductId,
      });
      setReportForm((current) => ({
        ...current,
        reportType: "Product Sighting / What Did I See",
        itemName: targetSubTabProductName || current.itemName,
        catalogProductId: targetSubTabProductId,
        catalogProductSnapshot: targetSubTabProductSnapshot,
        manualItemEntry: !targetSubTabProductId,
        itemsSeen: [seededItem],
      }));
      if (targetSubTabProductName) setReportProductSearch(targetSubTabProductName);
    }
    if (targetSubTabKey === "reports" && targetSubTabAction === "storeCorrection") {
      setReportForm((current) => ({ ...current, reportType: "Store Correction" }));
    }
    if (targetSubTabKey === "reports" && targetSubTabAction === "addGuess") {
      if (!canSubmitLegacyScoutGuess) {
        setError(`${DROP_RADAR_GUESS_LOCKED_MESSAGE} Current restock points: ${scoutGuessPoints}/${MIN_SCOUT_POINTS_FOR_GUESS}.`);
        return;
      }
      setReportInputMethod("Manual");
      setReportForm((current) => ({
        ...current,
        reportType: "Restock Pattern Suggestion",
        sourceType: "manual_prediction",
        confidence: "guess",
        visibility: "private",
        stockStatus: current.stockStatus || "unknown",
      }));
    }
    if (targetSubTabKey === "reports" && targetSubTabAction === "importIntel") {
      setReportInputMethod("Import Intel");
    }
  }
  const targetToken = [targetSubTabKey, targetSubTabId, targetSubTabAction, targetSubTabProductId, targetSubTabProductName, targetSubTabReportId, targetSubTabStoreId].join("|");
  const targetReport = targetSubTabKey === "reports" && targetSubTabAction === "editReport"
    ? allReports.find((entry) => String(entry.id || entry.reportId || entry.report_id || "") === String(targetSubTabReportId))
    : null;
  // Apply a new parent handoff once, before committing the view. Report edits
  // wait for the existing data loader without resetting an unrelated draft.
  if (targetSubTabKey && (handledTargetSubTab.token !== targetToken || (handledTargetSubTab.reportPending && targetReport))) {
    setHandledTargetSubTab({ token: targetToken, reportPending: targetSubTabAction === "editReport" && !targetReport });
    applyTargetSubTab();
  }

  return (
    <div className={`scout-route-polish ${!compact ? "scout-command-route-v5" : ""}`.trim()}>
      <div className="scout-route-shell">
        {!compact ? <RegionalCommunityBanner primaryLabel="Report a restock" onPrimary={typeof onQuickReport === "function" ? () => onQuickReport({}) : null} /> : null}
        {reportsBrowseMode ? <CommunityRestockFeed onOpenMap={() => { setScoutSubTab("overview"); setScoutOverviewView("map"); }} /> : null}
        {!compact && scoutSubTab === "overview" ? (
          <CommandBoardV4
            accent="scout"
            className="scout-command-board-v5"
            ariaLabel="Restocks Intelligence"
            label="Restocks"
            title="Restocks Intelligence"
            description="Real store signals, trusted reports, restock targets, and protected family location data."
            primaryAction={{ label: "Add Report", icon: "scout", onClick: () => setScoutSubTab("reports") }}
            secondaryActions={[
              { label: "Store Directory", icon: "search", onClick: () => setScoutSubTab("stores") },
              { label: "Watch Alerts", icon: "bell", onClick: () => setScoutSubTab("alerts") },
              ...(onOpenFlipScout ? [{ label: "Deal Finder", icon: "market", onClick: onOpenFlipScout }] : []),
            ]}
            utilityActions={[
              { label: "Search the app", icon: "search", onClick: () => openCompassSearch?.("scout_compass") },
              { label: "Notifications", icon: "bell", onClick: () => openBeaconCenter?.("scout_beacon") },
            ]}
            statusItems={scoutCommandStatus}
            plan={{
              label: "Restocks Plan",
              title: "Verify signals",
              items: scoutCommandPlan,
              actions: [
                { label: "Add Report", icon: "plus", onClick: () => setScoutSubTab("reports") },
                { label: "Store Directory", icon: "search", onClick: () => setScoutSubTab("stores") },
              ],
            }}
            routes={scoutCommandRoutes}
          >
            <div className="scout-command-workspace" aria-label="Restocks command content">
              <section className="scout-command-radar" aria-label="Local Restocks radar">
                <div className="scout-command-heading">
                  <div>
                    <span>Local Restock Radar</span>
                    <h2>{scoutOverviewRegionLabel} Restock Radar</h2>
                    <p>Recent reports near you. Confirm the ones you see in person.</p>
                  </div>
                  <strong>{scoutOverviewMappedStoreCount} mapped</strong>
                </div>
                {renderStoreStatePicker()}
                {renderFewReportsNote()}
                <div className="scout-command-map-stage">
                  {scoutOverviewView === "map" ? (
                    <ScoutTileMap
                      className="scout-command-real-map scout-command-map"
                      rows={scoutOverviewMapRows}
                      compact={compact}
                      label="Restocks local restock map"
                      mapLabel={`${scoutOverviewRegionLabel} Restocks Radar`}
                      emptyTitle="No coordinate-backed watched stores yet"
                      emptyDetail="Add or import stores with coordinates to plot real pins."
                      maxPins={12}
                      interactive
                      selectedId={selectedMapStoreId}
                      focusFirstPin={!selectedMapStoreId}
                      onPinSelect={(pin) => setSelectedMapStoreId(pin.id)}
                      showFacts={false}
                      showAttributionLink={false}
                    />
                  ) : (
                    <div className="scout-command-map-list" aria-label="Nearby mapped stores">
                      {scoutOverviewMapRows.slice(0, 8).map((row, index) => (
                        <button
                          type="button"
                          className={String(row.id) === String(selectedMapStoreId) ? "is-selected" : ""}
                          key={row.id || `mapped-store-${index}`}
                          onClick={() => setSelectedMapStoreId(row.id)}
                        >
                          <span>{index + 1}</span>
                          <strong>{row.name || getStoreDisplayName(row.store || row)}</strong>
                          <small>{row.area || [row.city, row.region].filter(Boolean).join(" / ") || "Area protected"}</small>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="scout-command-map-tools" role="group" aria-label="Restock map views and filters">
                    <button type="button" className={scoutOverviewView === "map" ? "is-active" : ""} aria-pressed={scoutOverviewView === "map"} onClick={() => setScoutOverviewView("map")}><AppNavIcon kind="scout" />Map</button>
                    <button type="button" className={scoutOverviewView === "list" ? "is-active" : ""} aria-pressed={scoutOverviewView === "list"} onClick={() => setScoutOverviewView("list")}><AppNavIcon kind="data" />Store list</button>
                    <button type="button" onClick={() => setScoutSubTab("stores")}><AppNavIcon kind="bell" />Watched {watchedStoreOverviewRows.length}</button>
                    <button type="button" onClick={() => setScoutSubTab("stores")}><AppNavIcon kind="secure" />Trusted {topTrustedShopProfiles.length}</button>
                  </div>
                </div>
                {selectedMapStore ? (
                  <div className="scout-command-selected" aria-live="polite">
                    <span><b>{selectedMapStore.name || getStoreDisplayName(selectedMapStore.store || selectedMapStore)}</b><small>{selectedMapStore.area || "Area protected"}</small></span>
                    <button type="button" onClick={() => openStoreDetail(selectedMapStore.store?.id || selectedMapStore.id)}>Open Store</button>
                    <button type="button" onClick={() => openStoreReport(selectedMapStore.store?.id || selectedMapStore.id)}>Add Report</button>
                    {selectedMapStoreHasCoordinates ? (
                      <button type="button" onClick={() => {
                        if (!onLocationRequired("external-store-map")) return;
                        window.open(
                          `https://www.openstreetmap.org/?mlat=${selectedMapStoreCoordinates.lat}&mlon=${selectedMapStoreCoordinates.lng}#map=16/${selectedMapStoreCoordinates.lat}/${selectedMapStoreCoordinates.lng}`,
                          "_blank",
                          "noopener,noreferrer"
                        );
                      }}>Open Map</button>
                    ) : null}
                  </div>
                ) : (
                  <div className="scout-command-map-footer">
                    <span>{scoutOverviewRegionLabel} · {scoutOverviewMappedStoreCount} stores on the map</span>
                  </div>
                )}
              </section>

              <aside className="scout-command-side-rail" aria-label="Restocks intelligence rail">
                {fullBoard ? (<article className="scout-command-signal-card">
                  <header><AppNavIcon kind="scout" /><span>Current Signal</span><b>{scoutOverviewLeadReport?.confidenceLabel || "Waiting"}</b></header>
                  <strong>{scoutOverviewLeadReport ? scoutOverviewLeadReport.storeName : "No current report"}</strong>
                  <p>{scoutOverviewLeadReport ? `${scoutOverviewLeadReport.summary} | ${scoutOverviewLeadReport.confidenceLabel} confidence` : "Submit a restock report to start local confidence."}</p>
                  <div className="scout-command-confidence" aria-label={`${scoutOverviewLeadReport?.confidenceScore || 0}% confidence`}><i style={{ width: `${scoutOverviewLeadReport?.confidenceScore || 0}%` }} /></div>
                  <button type="button" onClick={() => setScoutSubTab("reports")}>Submit Report</button>
                </article>) : null}
                <article className="scout-command-watch-card">
                  <header><AppNavIcon kind="bell" /><span>Watched Stores</span><b>{watchedStoreOverviewRows.length}/{watchedStoreSlotLimit}</b></header>
                  <strong>{watchedStoreOverviewRows.length}/{watchedStoreSlotLimit}</strong>
                  <div className="scout-usage-meter-track"><b style={{ width: `${watchedStoreUsagePercent}%` }} /></div>
                  <p>{watchedStoreOverviewRows.length ? "Selected stores are prioritized for alerts." : "Choose stores to turn on local signals."}</p>
                  <button type="button" onClick={() => setScoutSubTab("stores")}>Manage Stores</button>
                </article>
                {fullBoard ? (<article className="scout-command-safety-card">
                  <header><AppNavIcon kind="admin" /><span>Family Safety</span><b>Protected</b></header>
                  <strong>Area-only location</strong>
                  <div className="scout-command-safety-list">
                    <span><AppNavIcon kind="workspace" />Coordinates masked</span>
                    <span><AppNavIcon kind="admin" />No inventory guarantee</span>
                  </div>
                  <p>Directions and precise location remain behind a safety gate.</p>
                  <button type="button" onClick={() => setScoutSubTab("stores")}>Review Safe Stores</button>
                </article>) : null}
              </aside>

              {fullBoard ? (<CommandMetricGrid
                className="scout-command-metrics"
                ariaLabel="Restocks intelligence metrics"
                items={[
                  { key: "reports", label: "Nearby reports", value: totals.reports, detail: "proof-backed signals" },
                  { key: "confidence", label: "Lead confidence", value: scoutOverviewLeadReport?.confidenceLabel || "No data", detail: scoutOverviewLeadReport ? `${scoutOverviewLeadReport.confidenceScore}% signal strength` : "add the first report" },
                  { key: "trusted", label: "Trusted shops", value: topTrustedShopProfiles.length, detail: "reviewed store profiles" },
                  { key: "alerts", label: "Active alerts", value: visibleScoutAlerts.length, detail: "stores and releases" },
                ]}
              />) : null}

              <section className="scout-command-lower" aria-label="Restocks supporting content">
                <article className="scout-command-feed-card">
                  <div className="scout-command-heading compact">
                    <div>
                      <span>Report Feed</span>
                      <h3>Recent proof-backed signals</h3>
                    </div>
                    <button type="button" onClick={() => setScoutSubTab("reports")}>Open Reports</button>
                  </div>
                  <div className="scout-command-feed">
                    {scoutOverviewReportRows.slice(0, 3).map((report) => (
                      <button type="button" key={report.id || report.reportId || `${report.storeName}-${report.summary}`} onClick={() => setScoutSubTab("reports")}>
                        <span>{report.confidenceLabel || "Confidence"}</span>
                        <strong>{report.storeName || "Store report"}</strong>
                        <small>{report.summary || report.productName || "Product spotted"}</small>
                      </button>
                    ))}
                    {!scoutOverviewReportRows.length ? (
                      <p>No current restock reports yet. Add one report to start the local intel trail.</p>
                    ) : null}
                  </div>
                </article>
                <article className="scout-command-trust-card">
                  <div className="scout-command-heading compact">
                    <div>
                      <span>Trusted Shops</span>
                      <h3>Family-safe store profiles</h3>
                    </div>
                    <button type="button" onClick={() => setScoutSubTab("stores")}>Open Stores</button>
                  </div>
                  <div className="scout-command-feed">
                    {topTrustedShopProfiles.slice(0, 3).map((profile, index) => (
                      <button type="button" key={profile.store?.id || profile.id || `trusted-shop-${index}`} onClick={() => openStoreDetail(profile.store?.id || profile.id)}>
                        <span>{profile.trustLabel || "Trust"}</span>
                        <strong>{getStoreDisplayName(profile.store || profile) || "Trusted shop"}</strong>
                        <small>{profile.locationLabel || profile.areaLabel || profile.area || "Area protected"}</small>
                      </button>
                    ))}
                    {!topTrustedShopProfiles.length ? (
                      <p>Trusted shop profiles will appear after stores have enough proof and review history.</p>
                    ) : null}
                  </div>
                </article>
                <article className="scout-command-release-card">
                  <div className="scout-command-heading compact">
                    <div>
                      <span>Release Watch</span>
                      <h3>Upcoming local opportunities</h3>
                    </div>
                    <button type="button" onClick={() => setScoutSubTab("alerts")}>Watch Center</button>
                  </div>
                  <div className="scout-command-release-list">
                    {scoutOverviewReleaseRows.slice(0, 2).map((release) => (
                      <button type="button" key={release.key} onClick={() => setScoutSubTab("alerts")}>
                        <b>{release.label}</b>
                        <span><strong>{release.title}</strong><small>{release.detail}</small></span>
                      </button>
                    ))}
                  </div>
                </article>
              </section>
            </div>
          </CommandBoardV4>
        ) : null}

        {confirmNotice ? (
          <div role="status" style={{ ...styles.card, border: "1px solid #bbf7d0", background: "#f0fdf4", color: "#166534" }}>{confirmNotice}</div>
        ) : null}
        {error ? (
          <div
            style={{
              ...styles.card,
              border: "1px solid #fecaca",
              background: "#fff1f2",
              color: "#9f1239",
            }}
          >
            {error}
          </div>
        ) : null}

        {missingStoreModalOpen ? (
          <div style={styles.modalBackdrop} role="dialog" aria-modal="true" aria-label="Submit Missing Store">
            <form style={styles.modalCard} onSubmit={submitMissingStoreForReview}>
              <div>
                <h2 style={{ ...styles.sectionTitle, marginBottom: "4px" }}>Submit Missing Store</h2>
                <p style={{ ...styles.empty, padding: 0 }}>Send a store to review. It will not become an official directory store until approved.</p>
              </div>
              <input style={styles.input} value={missingStoreForm.name} onChange={(event) => setMissingStoreForm((current) => ({ ...current, name: event.target.value }))} placeholder="Store name" />
              <input style={styles.input} value={missingStoreForm.retailer} onChange={(event) => setMissingStoreForm((current) => ({ ...current, retailer: event.target.value }))} placeholder="Retailer" />
              <input style={styles.input} value={missingStoreForm.address} onChange={(event) => setMissingStoreForm((current) => ({ ...current, address: event.target.value }))} placeholder="Address" />
              <div style={styles.reportGrid}>
                <input style={styles.input} value={missingStoreForm.city} onChange={(event) => setMissingStoreForm((current) => ({ ...current, city: event.target.value }))} placeholder="City" />
                <input style={styles.input} value={missingStoreForm.zip} onChange={(event) => setMissingStoreForm((current) => ({ ...current, zip: event.target.value }))} placeholder="ZIP" />
              </div>
              <select style={styles.input} aria-label="State" value={missingStoreForm.state} onChange={(event) => setMissingStoreForm((current) => ({ ...current, state: event.target.value }))}>
                {MISSING_STORE_STATES.map((state) => <option key={state} value={state}>{state}</option>)}
              </select>
              {getStoreDirectoryState(missingStoreForm.state) ? <select style={styles.input} aria-label={`${missingStoreForm.state} region`} value={missingStoreFormRegion(missingStoreForm)} onChange={(event) => setMissingStoreForm((current) => ({ ...current, region: event.target.value }))}>
                {storeRegionsForState(missingStoreForm.state).map((region) => <option key={region} value={region}>{region}</option>)}
              </select> : <input style={styles.input} value={missingStoreFormRegion(missingStoreForm)} onChange={(event) => setMissingStoreForm((current) => ({ ...current, region: event.target.value }))} placeholder="Area or region (optional)" />}
              <textarea style={styles.textarea} value={missingStoreForm.notes} onChange={(event) => setMissingStoreForm((current) => ({ ...current, notes: event.target.value }))} placeholder="Notes" />
              <div style={styles.row}>
                <button type="submit" style={styles.buttonPrimary}>Submit for Review</button>
                <button type="button" style={styles.buttonSoft} onClick={() => setMissingStoreModalOpen(false)}>Cancel</button>
              </div>
            </form>
          </div>
        ) : null}

        {trackedProductsModalOpen ? (
          <div style={styles.modalBackdrop} role="dialog" aria-modal="true" aria-label="Add Product Sighting">
            <form style={styles.modalCard} onSubmit={handleCreateItem}>
              <div>
                <h2 style={{ ...styles.sectionTitle, marginBottom: "4px" }}>{editingTrackedItemId ? "Edit Product Sighting" : "Add Product Sighting"}</h2>
                <p style={{ ...styles.empty, padding: 0 }}>Track products seen at this store or add UPC/SKU details.</p>
              </div>
              <input style={styles.input} value={itemForm.category} onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })} placeholder="Category" />
              <input style={styles.input} value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} placeholder="Item name" />
              <input style={styles.input} value={itemForm.retailerItemNumber} onChange={(e) => setItemForm({ ...itemForm, retailerItemNumber: e.target.value })} placeholder="Retailer item number" />
              <div style={styles.reportGrid}>
                <input style={styles.input} value={itemForm.sku} onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value })} placeholder="SKU" />
                <input style={styles.input} value={itemForm.upc} onChange={(e) => setItemForm({ ...itemForm, upc: e.target.value })} placeholder="UPC" />
              </div>
              <input style={styles.input} value={itemForm.productUrl} onChange={(e) => setItemForm({ ...itemForm, productUrl: e.target.value })} placeholder="Product URL" />
              <select style={styles.input} value={itemForm.status} onChange={(e) => setItemForm({ ...itemForm, status: e.target.value })}>
                <option value="Unknown">Unknown</option>
                <option value="In Stock">In Stock</option>
                <option value="Out of Stock">Out of Stock</option>
              </select>
              <div style={styles.row}>
                <button type="submit" style={styles.buttonPrimary}>{editingTrackedItemId ? "Save Sighting" : "Add Product Sighting"}</button>
                <button type="button" style={styles.buttonSoft} onClick={() => { resetTrackedItemForm(); setTrackedProductsModalOpen(false); }}>Cancel</button>
              </div>
            </form>
          </div>
        ) : null}

        {scoutSubTab === "overview" && compact ? (
          <>
        <section className="scout-local-command-card scout-overview-intelligence-board" aria-label="Restocks local intelligence">
          <div className="scout-overview-intelligence-header">
            <div>
              <p className="section-kicker">Local Intelligence</p>
              <h2>Local restock intelligence with proof, confidence, and protected timing.</h2>
              <p>
                Restocks shows current area-level signals, trusted shops, watched-store usage, and release/drop context.
                It should help families decide whether a trip is worth it without exposing raw patterns or private location.
              </p>
            </div>
            <div className="scout-overview-safety-banner">
              <strong>Data rules</strong>
              <span>Area-level location</span>
              <span>No inventory guarantee</span>
            </div>
          </div>

          <div className="scout-overview-data-rule-grid" aria-label="Restock data rules">
            <article>
              <span>Source</span>
              <strong>Store and report backed</strong>
              <small>Signals come from saved stores, restock reports, Best Buy source checks, or approved events.</small>
            </article>
            <article>
              <span>Confidence</span>
              <strong>Visible on every signal</strong>
              <small>Reports show freshness, proof status, and confidence instead of pretending stock is guaranteed.</small>
            </article>
            <article>
              <span>Safety</span>
              <strong>Location protected</strong>
              <small>Child and family contexts use store or area-level location, not private coordinates.</small>
            </article>
            <article>
              <span>Action</span>
              <strong>Plan the next check</strong>
              <small>Watch stores, submit proof, open alerts, or review trusted shop profiles.</small>
            </article>
          </div>

          <div className="scout-command-map-shell scout-overview-map-shell">
            <div className="scout-command-map-card scout-command-real-map-card" aria-label="Local restock map">
              <ScoutTileMap
                className="scout-command-real-map scout-overview-real-map"
                rows={scoutOverviewMapRows}
                compact={compact}
                label="Restocks local restock map"
                mapLabel={`${scoutOverviewRegionLabel} Restocks Radar`}
                emptyTitle="No coordinate-backed watched stores yet"
                emptyDetail="Add or import stores with coordinates to plot real pins."
                maxPins={12}
                onPinSelect={(pin) => {
                  if (pin.store?.id) {
                    openStoreDetail(pin.store.id);
                    return;
                  }
                  setScoutSubTab("stores");
                }}
                showFacts={false}
                showAttributionLink={false}
              />
              <div className="scout-command-map-caption">
                <span>Priority signal</span>
                <strong>{scoutOverviewLeadReport ? scoutOverviewLeadReport.storeName : "No current report yet"}</strong>
                <small>{scoutOverviewLeadReport ? `${scoutOverviewLeadReport.summary} | ${scoutOverviewLeadReport.confidenceLabel} confidence` : "Add a restock report to start local intelligence."}</small>
              </div>
            </div>

            <div className="scout-command-side-stack">
              <div className="scout-usage-meter-card" aria-label="Watched stores usage">
                <span>Watched stores</span>
                <strong>{watchedStoreOverviewRows.length}/{watchedStoreSlotLimit}</strong>
                <div className="scout-usage-meter-track"><b style={{ width: `${watchedStoreUsagePercent}%` }} /></div>
                <small>{watchedStoreOverviewRows.length ? "Selected stores are prioritized for alerts." : "Choose stores to turn on local signals."}</small>
              </div>
              <button type="button" className="scout-release-watch-card" onClick={() => setScoutSubTab("alerts")}>
                <span>Release / drop watch</span>
                <strong>{scoutOverviewReleaseRows[0]?.title || "Calendar ready"}</strong>
                <small>{scoutOverviewReleaseRows[0]?.detail || "Approved release rows appear here."}</small>
              </button>
              <button type="button" className="scout-trusted-shop-card" onClick={() => { setScoutSubTab("stores"); if (scoutOverviewTopProfile) openStoreDetail(scoutOverviewTopProfile.store.id); }}>
                <span>Trusted shop</span>
                <strong>{scoutOverviewTopProfile ? getStoreDisplayName(scoutOverviewTopProfile.store) : "Build trust"}</strong>
                <small>{scoutOverviewTopProfile ? `${scoutOverviewTopProfile.confidence} confidence | ${scoutOverviewTopProfile.demandLabel}` : "Proof-backed profiles appear after reports."}</small>
              </button>
            </div>
          </div>

          <div className="scout-overview-stat-grid" aria-label="Restocks local intelligence stats">
            {scoutOverviewStats.map((stat) => (
              <article key={stat.label}>
                <span>{stat.label}</span>
                <strong>{stat.value}</strong>
                <small>{stat.detail}</small>
              </article>
            ))}
          </div>

          <div className="scout-overview-report-grid" aria-label="Current restock signals">
            {scoutOverviewReportRows.length ? scoutOverviewReportRows.map((report) => (
              <article className={`scout-command-report-card scout-command-report-card--${report.confidenceTone}`} key={report.key}>
                <div className="scout-home-report-top">
                  <span className="scout-report-store-mark" aria-hidden="true">{report.retailer.slice(0, 2).toUpperCase()}</span>
                  <span>
                    <strong>{report.storeName}</strong>
                    <span>{report.area || report.retailer}</span>
                  </span>
                  <b>{report.freshness}{report.seenAt ? <small className="scout-report-seen-at"> · {report.seenAt}</small> : null}</b>
                </div>
                <p className="scout-overview-report-summary">{report.summary}</p>
                <div className="scout-command-confidence-row" title={`Confidence comes from how many people confirmed this report and how recent it is${report.verifiedByCount != null ? ` (${report.verifiedByCount} confirmation${Number(report.verifiedByCount) === 1 ? "" : "s"})` : ""}.`}>
                  <span>{report.confidenceLabel}{report.verifiedByCount != null ? ` · ${report.verifiedByCount} confirmed` : ""}</span>
                  <i aria-hidden="true"><b style={{ width: `${report.confidenceScore}%` }} /></i>
                </div>
                <div className="scout-command-status-row">
                  <span>{report.status}</span>
                  <span>{report.proofLabel}</span>
                  <span>Area-level only</span>
                </div>
              </article>
            )) : (
              <div className="small-empty-state scout-overview-empty">
                <strong>No current restock reports yet.</strong>
                <span>Add a report or choose watched stores to start the local signal board.</span>
              </div>
            )}
          </div>

          <div className="scout-release-countdown-strip scout-overview-release-strip" aria-label="Release and drop watch preview">
            {scoutOverviewReleaseRows.map((release) => (
              <button type="button" className={`scout-release-countdown-card scout-release-countdown-card--${release.urgency}`} key={release.key} onClick={() => setScoutSubTab("alerts")}>
                <span>{release.label}</span>
                <strong>{release.title}</strong>
                <small>{release.detail}</small>
              </button>
            ))}
          </div>

          <div className="scout-overview-action-row">
            <button type="button" style={styles.buttonPrimary} onClick={() => setScoutSubTab("reports")}>Submit report</button>
            <button type="button" style={styles.buttonSoft} onClick={() => setScoutSubTab("stores")}>Review stores</button>
            <button type="button" style={styles.buttonSoft} onClick={() => setScoutSubTab("alerts")}>Manage alerts</button>
          </div>
        </section>

        <CommandBoardSection
          className="scout-directory-coverage-card"
          kicker="Directory Coverage"
          title={`${homeState.shortName} store coverage powers the restock map.`}
          detail={`Restocks uses reviewed store rows as the foundation for map pins, watched stores, report history, trusted shops, and family-safe route planning. ${homeRegion} is your home region.`}
          action={<button type="button" className="secondary-button" onClick={() => setScoutSubTab("stores")}>Open directory</button>}
        >
          <CommandMetricGrid
            ariaLabel="Restocks directory coverage"
            items={[
              { key: "stores", label: "Total Stores", value: directoryStats.totalStores, detail: "Saved directory rows" },
              { key: "regions", label: `${homeState.shortName} Regions`, value: `${directoryStats.homeStateRegions}/${storeRegionsForState(homeState.code).length}`, detail: "Area coverage" },
              { key: "home", label: "Home Region", value: directoryStats.homeRegionStores, detail: homeRegion },
              { key: "chains", label: "Retail Chains", value: directoryStats.retailChains, detail: "Retailer groups" },
              { key: "military", label: "Exchange Stores", value: directoryStats.militaryStores, detail: "Military / exchange" },
            ]}
          />
          {adminMode ? (
            <div className="scout-command-callout-card">
              <strong>Admin Review Center queues</strong>
              <div className="scout-command-chip-row">
                {STORE_REVIEW_QUEUE_LABELS.map((label) => <span key={label}>{label}</span>)}
              </div>
            </div>
          ) : null}
          <div className="scout-command-chip-row">
            {homeState.code === "VA" && VIRGINIA_STORE_SEED_STATUS.map((batch) => (
              <span key={batch.source}>{batch.region}: {batch.count}</span>
            ))}
          </div>
        </CommandBoardSection>

        <section className="scout-trusted-shop-command-card" aria-label="Trusted Shop Intelligence">
          <div className="scout-trusted-shop-header">
            <div>
              <p className="section-kicker">Trusted Shop Intelligence</p>
              <h2>Reliable local shops, proof-backed reports, and safer store profiles.</h2>
              <p>
                Restocks ranks stores by recent reports, verification, proof, family-safe signals, and local demand.
                Use this before watching a shop, reporting a restock, or planning a safe family visit.
              </p>
            </div>
            <button type="button" className="secondary-button" onClick={() => setScoutSubTab("stores")}>Open Stores</button>
          </div>
          <div className="scout-reliability-stat-grid" aria-label="Restocks reliability summary">
            {scoutReliabilitySummary.map((stat) => (
              <article key={stat.label}>
                <span>{stat.label}</span>
                <strong>{stat.value}</strong>
                <small>{stat.detail}</small>
              </article>
            ))}
          </div>
          <div className="scout-trusted-shop-grid">
            {topTrustedShopProfiles.map((profile) => (
              <article className="scout-trusted-shop-profile-card" key={profile.store.id}>
                <div className="scout-trusted-shop-card-top">
                  <div>
                    <span>{profile.trustBadge}</span>
                    <strong>{getStoreDisplayName(profile.store)}</strong>
                    <small>{profile.store.chain || profile.store.retailer || getStoreGroup(profile.store)} | {profile.locationLabel}</small>
                  </div>
                  <b>{profile.trustScore}</b>
                </div>
                <div className="scout-trust-meter" aria-label={`${getStoreDisplayName(profile.store)} trust score`}>
                  <i style={{ width: `${profile.trustScore}%` }} />
                </div>
                <div className="scout-trusted-shop-chip-row">
                  <span>{profile.confidence} confidence</span>
                  <span>{profile.demandLabel}</span>
                  <span>{profile.activity}</span>
                </div>
                <div className="scout-trusted-shop-proof-row">
                  <span>Verified {profile.verifiedCount}</span>
                  <span>Proof {profile.proofCount}</span>
                  <span>Last {profile.lastReportLabel}</span>
                </div>
                <div className="scout-trusted-shop-actions">
                  <button type="button" className="secondary-button" onClick={() => { setScoutSubTab("stores"); openStoreDetail(profile.store.id); }}>Open profile</button>
                  <button type="button" className="secondary-button" onClick={() => openStoreReport(profile.store.id)}>Submit report</button>
                </div>
              </article>
            ))}
          </div>
        </section>

        <div className="scout-command-two-column">
          <CommandBoardSection
            className="scout-score-command-card"
            kicker="Restocks Profile"
            title="Trust grows through accurate local help."
            detail={`Current badge: ${scoutBadge}. Verified, useful, proof-supported reports raise confidence while warnings and cooldowns stay transparent.`}
          >
            <CommandMetricGrid
              ariaLabel="Restocks score metrics"
              items={[
                { key: "trust", label: "Trust Score", value: scoutProfile.trustScore, detail: "Report reliability" },
                { key: "verified", label: "Verified", value: scoutProfile.verifiedReportCount, detail: "Confirmed signals" },
                { key: "rewards", label: "Rewards", value: scoutProfile.rewardPoints, detail: "Community points" },
                { key: "streak", label: "Streak", value: scoutProfile.reportStreak, detail: "Helpful activity" },
              ]}
            />
            <div className="scout-command-chip-row">
              <span>Badge: {scoutBadge}</span>
              {scoutProfile.warningCount ? <span>Warnings: {scoutProfile.warningCount}</span> : null}
              {scoutProfile.cooldownUntil ? <span>Cooldown until: {scoutProfile.cooldownUntil}</span> : null}
            </div>
          </CommandBoardSection>

          <CommandBoardSection
            className="scout-rewards-command-card"
            kicker="Reliability"
            title="Rewards reinforce proof, not hype."
            detail="Earn points for verified, helpful, photo-supported, and first-at-store reports. Bad reports use warnings, lower trust, photo review, cooldowns, and admin review first."
          >
            <div className="scout-command-chip-row">
              <span>New Reporter</span>
              <span>Trusted Reporter</span>
              <span>Verified Reporter</span>
              <span>Deal Finder</span>
            </div>
            <div className="scout-command-callout-card">
              <strong>Family-safe rule</strong>
              <small>No automatic permanent bans in beta. No exact child location. No inventory guarantee.</small>
            </div>
          </CommandBoardSection>
        </div>

        <div style={styles.reportGrid}>
          <div style={styles.card}>
            <h2 style={styles.sectionTitle}>Best Buy Source Reports</h2>
            <p style={styles.empty}>Best Buy source rows are pending Community reports until a person confirms or disputes them in store.</p>
            {bestBuySourceReports.length === 0 ? <p style={styles.empty}>No Best Buy source reports yet. Use Restocks &gt; Online Drops to create one.</p> : null}
            {bestBuySourceReports.slice(0, 5).map((report) => (
              <div key={report.reportId} style={styles.listCard}>
                <strong>{report.productName || "Best Buy availability"}</strong>
                <p style={{ margin: "6px 0", color: "var(--cmd-muted)" }}>{report.storeName} | {report.computedStatus} | {report.sourceType}</p>
                <p style={styles.tiny}>{report.reportText}</p>
              </div>
            ))}
          </div>

          <div style={styles.card}>
            <h2 style={styles.sectionTitle}>Nightly Reports</h2>
            <p style={styles.empty}>In-app nightly Best Buy summaries are beta-ready. Email, push, and Discord delivery are not connected yet.</p>
            {bestBuyNightlyReports.length === 0 ? <p style={styles.empty}>No nightly report yet. Generate one from Online Drops for testing.</p> : null}
            {bestBuyNightlyReports.slice(0, 3).map((report) => (
              <div key={report.reportId} style={styles.listCard}>
                <strong>{report.reportDate} Best Buy Nightly Report</strong>
                <p style={{ margin: "6px 0", color: "var(--cmd-muted)" }}>{report.summary}</p>
                <p style={styles.tiny}>Source: {report.sourceStatus} | ZIP {report.zip || "not set"} | Last checked {new Date(report.lastChecked).toLocaleString()}</p>
              </div>
            ))}
          </div>
        </div>

          </>
        ) : null}

        {scoutSubTab === "online" ? (
          <div style={styles.reportGrid}>
            <div style={styles.card}>
              <h2 style={styles.sectionTitle}>Best Buy Stock Checker</h2>
              <p style={styles.empty}>Best Buy live stock lookup is not connected yet. Manual or cached rows will be labeled clearly when available.</p>
              <div style={styles.statsRow}>
                <Metric label="In Stock / Ship" value={bestBuySummary.inStock.length} />
                <Metric label="Pickup / Limited" value={bestBuySummary.pickup.length} />
                <Metric label="Needs Review" value={bestBuySummary.needsReview.length} />
                <Metric label="Still Sitting" value={bestBuySummary.deadStock.length} />
              </div>
              {bestBuyMessage ? <p style={styles.tiny}>{bestBuyMessage}</p> : null}
              <div style={styles.formGrid}>
                <input style={styles.input} value={bestBuyForm.query} onChange={(e) => setBestBuyForm((current) => ({ ...current, query: e.target.value }))} placeholder="Search Best Buy products by name" />
                <input style={styles.input} value={bestBuyForm.sku} onChange={(e) => setBestBuyForm((current) => ({ ...current, sku: e.target.value }))} placeholder="Best Buy SKU" />
                <input style={styles.input} value={bestBuyForm.zip} onChange={(e) => setBestBuyForm((current) => ({ ...current, zip: e.target.value }))} placeholder="ZIP / store area" />
                <select style={styles.input} value={bestBuyForm.stockStatus} onChange={(e) => setBestBuyForm((current) => ({ ...current, stockStatus: e.target.value }))}>
                  {BEST_BUY_STOCK_STATUSES.map((status) => <option key={status}>{status}</option>)}
                </select>
              </div>
              <div style={styles.row}>
                <button type="button" style={styles.buttonPrimary} onClick={() => syncBestBuyStock("search")}>Refresh Best Buy Stock</button>
                <button type="button" style={styles.buttonSoft} onClick={() => syncBestBuyStock("sku")}>Check SKU</button>
                <button type="button" style={styles.buttonSoft} onClick={addManualBestBuyStock}>Add Manual Row</button>
                <button type="button" style={styles.buttonSoft} onClick={generateBestBuyNightlyReportNow}>Generate Nightly Report Now</button>
              </div>
              <p style={styles.tiny}>No auto-checkout, cart automation, queue bypass, login automation, or aggressive scraping. Stock is possible availability, not guaranteed.</p>
            </div>

            <div style={styles.card}>
              <h2 style={styles.sectionTitle}>Best Buy Watchlist & Nearby Availability</h2>
              {bestBuyStockResults.length === 0 ? <p style={styles.empty}>No Best Buy stock rows yet. Live lookup is not connected for private beta.</p> : null}
              <div style={{ display: "grid", gap: "10px" }}>
                {bestBuyStockResults.slice(0, 10).map((item) => (
                  <div key={`${item.bestBuySku}-${item.storeId || item.zipChecked}`} style={styles.listCard}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                      <strong>{item.productName}</strong>
                      <span style={styles.badge}>{item.stockStatus} | {item.sourceStatus}</span>
                    </div>
                    <p style={{ margin: "6px 0", color: "var(--cmd-muted)" }}>
                      SKU {item.bestBuySku || "Unknown"} | ZIP {item.zipChecked || "Not set"} | Price ${Number(item.salePrice || item.price || 0).toFixed(2)}
                    </p>
                    <p style={styles.tiny}>Online: {item.onlineAvailability} | Pickup: {item.pickupAvailability} | Shipping: {item.shippingAvailability}</p>
                    <p style={styles.tiny}>Last checked: {item.lastChecked ? new Date(item.lastChecked).toLocaleString() : "Not checked"} | Match confidence: {item.matchConfidence || 0}%</p>
                    <div style={styles.row}>
                      {item.productUrl ? <ExternalWebLink style={styles.linkButton} href={item.productUrl}>Open Product</ExternalWebLink> : null}
                      <button type="button" style={styles.buttonSoft} onClick={() => {
                        const nextReports = [createTidepoolReportFromBestBuyAvailability(item), ...tidepoolReports].slice(0, 80);
                        saveTidepoolReports(nextReports);
                      }}>Create Community Report</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={styles.card}>
              <h2 style={styles.sectionTitle}>Best Buy Stock History</h2>
              {bestBuyStockHistory.length === 0 ? <p style={styles.empty}>No stock history yet. Refresh or add a manual row to start tracking changes.</p> : null}
              {bestBuyStockHistory.slice(0, 8).map((item) => (
                <div key={item.stockHistoryId} style={styles.listCard}>
                  <strong>{item.bestBuySku}</strong>
                  <p style={{ margin: "6px 0", color: "var(--cmd-muted)" }}>{item.changeType} | {item.previousStatus || "none"} → {item.currentStatus}</p>
                  <p style={styles.tiny}>Checked {new Date(item.checkedAt).toLocaleString()} | Source: {item.sourceType}</p>
                </div>
              ))}
            </div>

            <div style={styles.card}>
              <h2 style={styles.sectionTitle}>Possible Dead Stock / Still Sitting</h2>
              {bestBuySummary.deadStock.length === 0 ? <p style={styles.empty}>No still-sitting items yet. Scores build as the same item appears repeatedly across checks.</p> : null}
              {bestBuySummary.deadStock.map((item) => (
                <div key={item.storeStockId} style={styles.listCard}>
                  <strong>{item.productName}</strong>
                  <p style={{ margin: "6px 0", color: "var(--cmd-muted)" }}>Dead stock score: {item.deadStockScore} | Times seen: {item.timesSeen} | Times unavailable: {item.timesUnavailable}</p>
                  <p style={styles.tiny}>Label means possible “Still Sitting,” not bad stock. Confirm in store before acting.</p>
                </div>
              ))}
            </div>

            <div style={styles.card}>
              <h2 style={styles.sectionTitle}>Best Buy Nightly Report Settings</h2>
              {!adminMode ? <p style={{ ...styles.empty, padding: 0 }}>Best Buy monitoring is paused. These settings are saved for when it turns on; nothing runs yet.</p> : null}
              <div style={styles.formGrid}>
                <label style={styles.tiny}><input type="checkbox" checked={bestBuyNightlySettings.enabled} disabled={!adminMode} onChange={(e) => updateBestBuySetting("enabled", e.target.checked)} /> {adminMode ? "Nightly reports on" : "Nightly reports (paused)"}</label>
                <input style={styles.input} type="time" value={bestBuyNightlySettings.reportTime} onChange={(e) => updateBestBuySetting("reportTime", e.target.value)} />
                <input style={styles.input} value={bestBuyNightlySettings.zip} onChange={(e) => updateBestBuySetting("zip", e.target.value)} placeholder="ZIP for report" />
                <input style={styles.input} type="number" value={bestBuyNightlySettings.radiusMiles} onChange={(e) => updateBestBuySetting("radiusMiles", e.target.value)} placeholder="Radius miles" />
                <label style={styles.tiny}><input type="checkbox" checked={bestBuyNightlySettings.favoriteStoresOnly} onChange={(e) => updateBestBuySetting("favoriteStoresOnly", e.target.checked)} /> Favorite stores only</label>
                <label style={styles.tiny}><input type="checkbox" checked={bestBuyNightlySettings.watchlistOnly} onChange={(e) => updateBestBuySetting("watchlistOnly", e.target.checked)} /> Watchlist only</label>
                <label style={styles.tiny}><input type="checkbox" checked={bestBuyNightlySettings.includePriceChanges} onChange={(e) => updateBestBuySetting("includePriceChanges", e.target.checked)} /> Include price changes</label>
                <label style={styles.tiny}><input type="checkbox" checked={bestBuyNightlySettings.includeDeadStock} onChange={(e) => updateBestBuySetting("includeDeadStock", e.target.checked)} /> Include still-sitting items</label>
                <label style={styles.tiny}><input type="checkbox" checked={bestBuyNightlySettings.includeSoldOutChanges} onChange={(e) => updateBestBuySetting("includeSoldOutChanges", e.target.checked)} /> Include sold-out changes</label>
                <select style={styles.input} value={bestBuyNightlySettings.deliveryMethod} onChange={(e) => updateBestBuySetting("deliveryMethod", e.target.value)}>
                  <option value="in-app">In-app</option>
                  <option value="email-disabled">Email not connected</option>
                  <option value="push-disabled">Push not connected</option>
                  <option value="discord-disabled">Discord/webhook not connected</option>
                </select>
              </div>
              <p style={styles.tiny}>Nightly reports run on demand in beta. A real scheduler should run server-side once API credentials and user notification preferences are ready.</p>
            </div>

            <div style={styles.card}>
              <h2 style={styles.sectionTitle}>Best Buy API Setup</h2>
              <p style={styles.empty}>Live Best Buy product/store availability should run through backend or serverless functions so API keys are not exposed in the frontend.</p>
              <div style={styles.row}>
                {BEST_BUY_API_ENV_VARS.map((name) => <span key={name} style={styles.badge}>{name}</span>)}
              </div>
            </div>
          </div>
        ) : null}

        {scoutSubTab === "tidepool" ? (
          <>
        <div style={styles.card}>
          <h2 style={styles.sectionTitle}>{compact ? "Community Reports" : "Tidepool"}</h2>
          <p style={styles.empty}>{compact ? "Community restock report feed. Use the chips to filter the same feed." : "Community-powered restock reports, events, restocks, products, limits, deals, online drops, and store updates."}</p>
          <div style={styles.statsRow}>
            <Metric label="Reports" value={tidepoolReports.length} />
            {!compact ? <Metric label="Events" value={tidepoolEvents.length} /> : null}
            {!compact ? <Metric label="Kid Events" value={tidepoolEvents.filter((event) => event.kidFriendly).length} /> : null}
            {!compact ? <Metric label="Giveaways" value={tidepoolEvents.filter((event) => /giveaway|pack/i.test(`${event.eventType} ${event.eventTitle}`)).length} /> : null}
          </div>
          <div style={styles.row}>
            {TIDEPOOL_FILTERS.map((filter) => (
              <button
                key={filter}
                type="button"
                style={filter === tidepoolFilter ? styles.buttonPrimary : styles.buttonSoft}
                onClick={() => setTidepoolFilter(filter)}
              >
                {filter}
              </button>
            ))}
          </div>
          <div style={{ marginTop: "16px", display: "grid", gap: "12px" }}>
            {filteredTidepoolReports.length === 0 ? <p style={styles.empty}>No Community reports match this filter yet.</p> : null}
            {filteredTidepoolReports.slice(0, tidepoolFilter === "Latest" ? 8 : 20).map((report) => (
              <div key={report.reportId} style={styles.listCard}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                  <strong>{report.productName || report.reportType}</strong>
                  <span style={styles.badge}>{report.computedStatus} | {report.weightedScore}%</span>
                </div>
                <p style={{ margin: "6px 0", color: "var(--text-secondary)" }}>{report.storeName} - {report.city || "No city"} {report.distanceMiles ? `- ${report.distanceMiles} mi` : ""}</p>
                <p style={{ margin: "6px 0", color: "var(--cmd-muted)" }}>{report.reportText}</p>
                <p style={styles.tiny}>
                  {report.reportType} | {report.displayName} | Source: {report.sourceType} | Helpful: {report.helpfulVotes} | Confirmed: {report.verifiedByCount} | Disputed: {report.disputedByCount}
                </p>
                <div style={styles.row}>
                  <button type="button" style={styles.buttonSoft} onClick={() => confirmTidepoolReport(report.reportId)}>Confirm</button>
                  <button type="button" style={styles.buttonSoft} onClick={() => disputeTidepoolReport(report.reportId)}>Dispute</button>
                  {adminMode ? <button type="button" style={styles.buttonSoft} onClick={() => adminSetTidepoolStatus(report.reportId, "verified")}>Admin Verify</button> : null}
                  {adminMode ? <button type="button" style={styles.buttonSoft} onClick={() => adminSetTidepoolStatus(report.reportId, "expired")}>Expire</button> : null}
                </div>
              </div>
            ))}
          </div>
        </div>

          </>
        ) : null}

        {scoutSubTab === "tidepool" && !compact ? (
          <div style={styles.reportGrid}>
            <div style={styles.card}>
              <h2 style={styles.sectionTitle}>Events</h2>
              <p style={styles.empty}>
                Community Events support community activity, kid-friendly Pokemon meetups, giveaways, donation drives, trade days, local shop events, and online/community sale events.
              </p>
              <div style={styles.row}>
                {TIDEPOOL_EVENT_FILTERS.map((filter) => (
                  <button
                    key={filter}
                    type="button"
                    style={filter === tidepoolEventFilter ? styles.buttonPrimary : styles.buttonSoft}
                    onClick={() => setTidepoolEventFilter(filter)}
                  >
                    {filter}
                  </button>
                ))}
              </div>

              <h3 style={{ marginTop: "16px" }}>Upcoming Events</h3>
              <div style={{ display: "grid", gap: "12px" }}>
                {filteredTidepoolEvents.length === 0 ? (
                  <p style={styles.empty}>No events match this filter yet.</p>
                ) : (
                  filteredTidepoolEvents.map((event) => (
                    <div key={event.eventId} style={styles.listCard}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                        <strong>{event.eventTitle}</strong>
                        <span style={styles.badge}>{event.eventStatus} | {event.verificationStatus}</span>
                      </div>
                      <p style={{ margin: "6px 0", color: "var(--text-secondary)" }}>
                        {event.eventType} | {event.startDate || "Date TBD"} {event.startTime || ""} | {event.onlineEvent ? "Online" : `${event.city || "No city"}, ${event.state || "VA"}`}
                      </p>
                      <p style={{ margin: "6px 0", color: "var(--cmd-muted)" }}>{event.eventDescription}</p>
                      <p style={styles.tiny}>
                        Host: {event.hostName || event.organizerName || "Not listed"} | Location: {event.locationName || "TBD"} | {event.kidFriendly ? "Kid-friendly" : "General audience"} | {event.freeEvent ? "Free" : `Cost: ${event.cost || "Not listed"}`} | Source: {event.sourceType}
                      </p>
                      {event.donationAccepted ? <p style={styles.tiny}>Donations accepted: {event.donationDetails || "Details TBD"}</p> : null}
                      <div style={styles.row}>
                        <button type="button" style={styles.buttonPrimary} onClick={() => saveTidepoolEvent(event.eventId)}>Save Event</button>
                        {event.rsvpEnabled ? <button type="button" style={styles.buttonSoft} onClick={() => rsvpTidepoolEvent(event.eventId)}>RSVP / Interested ({event.attendeeCount || 0})</button> : null}
                        <button type="button" style={styles.buttonSoft} onClick={() => shareTidepoolEvent(event)}>Share Event</button>
                        <button type="button" style={styles.buttonSoft} onClick={() => reportTidepoolEvent(event.eventId)}>Report Event</button>
                        {event.userId === LOCAL_SCOUT_USER_ID ? <button type="button" style={styles.buttonDanger} onClick={() => adminSetTidepoolEventStatus(event.eventId, "canceled")}>Cancel My Event</button> : null}
                        {adminMode ? <button type="button" style={styles.buttonSoft} onClick={() => adminSetTidepoolEventStatus(event.eventId, "approved", event.kidFriendly ? "pending" : "verified")}>Admin Approve</button> : null}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div style={styles.card}>
              <h2 style={styles.sectionTitle}>Submit Event</h2>
              <form onSubmit={submitTidepoolEvent} style={styles.formGrid}>
                <input style={styles.input} value={eventForm.eventTitle} onChange={(e) => updateEventForm("eventTitle", e.target.value)} placeholder="Event title" />
                <select style={styles.input} value={eventForm.eventType} onChange={(e) => updateEventForm("eventType", e.target.value)}>
                  {TIDEPOOL_EVENT_TYPES.map((type) => <option key={type}>{type}</option>)}
                </select>
                <input style={styles.input} value={eventForm.hostName} onChange={(e) => updateEventForm("hostName", e.target.value)} placeholder="Host / organizer name" />
                <input style={styles.input} value={eventForm.locationName} onChange={(e) => updateEventForm("locationName", e.target.value)} placeholder="Location name" />
                <input style={styles.input} value={eventForm.address} onChange={(e) => updateEventForm("address", e.target.value)} placeholder="Address optional" />
                <input style={styles.input} value={eventForm.city} onChange={(e) => updateEventForm("city", e.target.value)} placeholder="City" />
                <input style={styles.input} value={eventForm.zip} onChange={(e) => updateEventForm("zip", e.target.value)} placeholder="ZIP" />
                <input style={styles.input} value={eventForm.eventLink} onChange={(e) => updateEventForm("eventLink", e.target.value)} placeholder="Event link optional" />
                <input style={styles.input} type="date" value={eventForm.startDate} onChange={(e) => updateEventForm("startDate", e.target.value)} />
                <input style={styles.input} type="time" value={eventForm.startTime} onChange={(e) => updateEventForm("startTime", e.target.value)} />
                <input style={styles.input} type="date" value={eventForm.endDate} onChange={(e) => updateEventForm("endDate", e.target.value)} />
                <input style={styles.input} type="time" value={eventForm.endTime} onChange={(e) => updateEventForm("endTime", e.target.value)} />
                <input style={styles.input} value={eventForm.cost} onChange={(e) => updateEventForm("cost", e.target.value)} placeholder="Cost optional" />
                <input style={styles.input} value={eventForm.itemsProvided} onChange={(e) => updateEventForm("itemsProvided", e.target.value)} placeholder="Items provided optional" />
                <input style={styles.input} value={eventForm.ageRange} onChange={(e) => updateEventForm("ageRange", e.target.value)} placeholder="Age range optional" />
                <input style={styles.input} value={eventForm.maxAttendees} onChange={(e) => updateEventForm("maxAttendees", e.target.value)} placeholder="Max attendees optional" />
                <textarea style={styles.textarea} value={eventForm.eventDescription} onChange={(e) => updateEventForm("eventDescription", e.target.value)} placeholder="Event description, supervision details, giveaway rules, or donation notes" />
                <textarea style={styles.textarea} value={eventForm.donationDetails} onChange={(e) => updateEventForm("donationDetails", e.target.value)} placeholder="Donation details optional" />
                <label style={styles.tiny}><input type="checkbox" checked={eventForm.onlineEvent} onChange={(e) => updateEventForm("onlineEvent", e.target.checked)} /> Online event</label>
                <label style={styles.tiny}><input type="checkbox" checked={eventForm.kidFriendly} onChange={(e) => updateEventForm("kidFriendly", e.target.checked)} /> Kid-friendly</label>
                <label style={styles.tiny}><input type="checkbox" checked={eventForm.freeEvent} onChange={(e) => updateEventForm("freeEvent", e.target.checked)} /> Free event</label>
                <label style={styles.tiny}><input type="checkbox" checked={eventForm.donationAccepted} onChange={(e) => updateEventForm("donationAccepted", e.target.checked)} /> Donations accepted</label>
                <label style={styles.tiny}><input type="checkbox" checked={eventForm.rsvpEnabled} onChange={(e) => updateEventForm("rsvpEnabled", e.target.checked)} /> RSVP enabled</label>
                <button type="submit" style={styles.buttonPrimary}>Submit Event for Review</button>
              </form>
              <p style={styles.tiny}>User-submitted events start pending. Kid-friendly events require extra review/verification during beta.</p>
            </div>
          </div>
        ) : null}

        {reportsBrowseMode ? (
          <RestockReportBrowser key={preferenceScope || "anonymous"} preferenceScope={preferenceScope} reports={restockHistory} getStore={getReportStore} renderReport={renderCompactReportCard} now={scoutNow} onReport={() => onQuickReport({})} showLocation={false} initialStoreId={targetSubTab?.storeId || ""} initialFollowedOnly={targetSubTab?.followedOnly === true} followedStoreIds={watchedStoreOverviewRows.map(store => String(store.id))} />
        ) : null}

        {scoutSubTab === "reports" && !reportsBrowseMode ? (
        <div style={styles.reportGrid}>
          <div style={styles.card}>
            <h2 style={styles.sectionTitle}>Submit Store Report</h2>
            <p style={styles.empty}>Share what you saw. Use review if you are unsure or missing details.</p>
            <div style={styles.row}>
              {["Manual", "Screenshot", "Photo", "Import Intel", "Link/Text"].map((method) => (
                <button
                  key={method}
                  type="button"
                  style={reportInputMethod === method ? styles.buttonPrimary : styles.buttonSoft}
                  onClick={() => setReportInputMethod(method)}
                >
                  {method}
                </button>
              ))}
            </div>
            {reportInputMethod === "Screenshot" ? (
              <div style={{ ...styles.calloutCard, marginTop: "14px" }}>
                <h3 style={{ marginTop: 0 }}>Step 4: Screenshot</h3>
                <p style={styles.tiny}>
                  Beta/manual assist: upload a screenshot you are allowed to use, then review the same report fields below before submitting. Private from public map means other users will not see it publicly, but Code 3 TCG admins may review it for abuse prevention, accuracy, and prediction scoring.
                </p>
                <div style={styles.formGrid}>
                  <input type="file" accept="image/*" onChange={handleTipScreenshotUpload} />
                  {tipImport.screenshotPreview ? (
                    <div>
                      <PrivateStorageImage src={tipImport.screenshotPreview} alt="Uploaded tip screenshot preview" authorizePrivate style={styles.previewImage} />
                      <p style={styles.tiny}>Preview: {tipImport.screenshotName}</p>
                    </div>
                  ) : null}
                  <input style={styles.input} value={tipImport.productName} onChange={(e) => updateTipImport("productName", e.target.value)} placeholder="Product name" />
                  <input style={styles.input} value={tipImport.quantitySeen} onChange={(e) => updateTipImport("quantitySeen", e.target.value)} placeholder="Quantity seen" />
                  <input style={styles.input} value={tipImport.price} onChange={(e) => updateTipImport("price", e.target.value)} placeholder="Price if visible" />
                  <input style={styles.input} type="date" value={tipImport.reportDate} onChange={(e) => updateTipImport("reportDate", e.target.value)} />
                  <input style={styles.input} type="time" value={tipImport.reportTime} onChange={(e) => updateTipImport("reportTime", e.target.value)} />
                  <input style={styles.input} value={tipImport.sourceName} onChange={(e) => updateTipImport("sourceName", e.target.value)} placeholder="Source notes / group name" />
                  <textarea style={styles.textarea} value={tipImport.notes} onChange={(e) => updateTipImport("notes", e.target.value)} placeholder="Notes from the screenshot" />
                  <button type="button" style={styles.buttonPrimary} onClick={applyScreenshotTipToReportForm}>Copy to Report Review</button>
                  <button type="button" style={styles.buttonSoft} onClick={resetTipImport}>Clear Screenshot</button>
                </div>
              </div>
            ) : null}
            {reportInputMethod === "Photo" ? (
              <div style={{ ...styles.calloutCard, marginTop: "14px" }}>
                <h3 style={{ marginTop: 0 }}>Step 4: Photo</h3>
                <p style={styles.tiny}>Add a shelf photo and Restocks will save it right away. Product detection can happen later.</p>
                <label className="scout-photo-first-button">
                  <span>Add photo / scan shelf</span>
                  <input type="file" accept="image/*" capture="environment" onChange={handlePhotoFirstReportUpload} />
                </label>
              </div>
            ) : null}
            {reportInputMethod === "Import Intel" ? (
              <div style={{ ...styles.calloutCard, marginTop: "14px" }}>
                <h3 style={{ marginTop: 0 }}>Import restock intel</h3>
                <p style={styles.tiny}>
                  Paste cleaned notes from screenshots, group chats, calls, or planner notes. Imported intel is private from the public map by default; admins may review it for moderation, accuracy, and prediction scoring unless you later publish a cleaned report.
                </p>
                <textarea
                  style={styles.textarea}
                  value={intelImportText}
                  onChange={(event) => setIntelImportText(event.target.value)}
                  placeholder="Example: Redmill has 2 full cases of First Partner. I just called."
                />
                <div style={styles.row}>
                  <button type="button" style={styles.buttonSoft} onClick={previewIntelImport}>Preview Intel</button>
                  <button type="button" style={styles.buttonPrimary} disabled={!intelImportPreview.length} onClick={() => saveIntelImportRows()}>Save private from public map</button>
                </div>
                {intelImportPreview.length ? (
                  <div className="scout-intel-review-list">
                    <p style={styles.tiny}>Found {intelImportPreview.length} possible report{intelImportPreview.length === 1 ? "" : "s"}.</p>
                    {intelImportPreview.map((row, index) => (
                      <div key={row.id} className="scout-intel-review-card">
                        <strong>{index + 1}. {row.storeAlias}</strong>
                        <span>{scoutSourceTypeLabel(row.sourceType)} | {row.confidence}</span>
                        <p>{row.rawProductText || "No product phrase detected"}</p>
                        <small>Visibility: Private from public map | Admin-reviewable before public sharing</small>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            {reportInputMethod === "Link/Text" ? (
              <div style={{ ...styles.calloutCard, marginTop: "14px" }}>
                <h3 style={{ marginTop: 0 }}>Step 4: Link/Text</h3>
                <p style={styles.tiny}>Paste notes or a source link in the same report form. Automatic link reading comes later.</p>
              </div>
            ) : null}
            <form onSubmit={handleCreateReport} className="scout-report-flow">
              <div className="scout-report-stepper" aria-label="Store report steps">
                {["What", "Retailer", "Store", "Details", "Review"].map((label, index) => {
                  const stepNumber = index + 1;
                  return (
                    <button
                      key={label}
                      type="button"
                      className={`scout-report-step-pill ${reportWizardStep === stepNumber ? "active" : ""} ${reportWizardStep > stepNumber ? "complete" : ""}`}
                      onClick={() => setReportWizardStep(stepNumber)}
                    >
                      <span>{stepNumber}</span>
                      {label}
                    </button>
                  );
                })}
              </div>

              <section className={`scout-report-step-card ${reportWizardStep === 1 ? "active" : ""}`}>
                <div className="scout-report-step-header">
                  <span>Step 1</span>
                  <div>
                    <h3>What did you see?</h3>
                    <p>Choose the report type first. You can still add details before submitting.</p>
                  </div>
                </div>
                <div className="scout-report-type-grid" role="group" aria-label="Report type">
                  {REPORT_TYPE_OPTIONS.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      className={`scout-report-choice-card ${selectedReportTypeOption.key === option.key ? "selected" : ""}`}
                      aria-pressed={selectedReportTypeOption.key === option.key}
                      disabled={option.confidence === "guess" && !canSubmitLegacyScoutGuess}
                      onClick={() => selectReportTypeOption(option)}
                    >
                      <strong>{option.label}</strong>
                      <span>{option.confidence === "guess" && !canSubmitLegacyScoutGuess ? `${DROP_RADAR_GUESS_LOCKED_MESSAGE} (${scoutGuessPoints}/${MIN_SCOUT_POINTS_FOR_GUESS})` : option.reportType}</span>
                    </button>
                  ))}
                </div>
              </section>

              <section className={`scout-report-step-card ${reportWizardStep === 2 ? "active" : ""}`}>
                <div className="scout-report-step-header">
                  <span>Step 2</span>
                  <div>
                    <h3>Choose retailer</h3>
                    <p>Pick the retailer first so the next step only shows matching store locations.</p>
                  </div>
                </div>
                <div className="scout-report-retailer-grid">
                  {reportRetailerCards.map((card) => (
                    <button
                      key={card.retailer}
                      type="button"
                      className={`scout-report-retailer-card ${card.selected ? "selected" : ""}`}
                      aria-pressed={card.selected}
                      onClick={() => selectReportRetailer(card.retailer)}
                    >
                      <span className="scout-report-retailer-icon">{reportRetailerInitials(card.retailer)}</span>
                      <strong>{card.retailer}</strong>
                      <small>{card.count ? `${card.count} store${card.count === 1 ? "" : "s"}` : "Suggest location"}</small>
                    </button>
                  ))}
                </div>
              </section>

              <section className={`scout-report-step-card ${reportWizardStep === 3 ? "active" : ""}`}>
                <div className="scout-report-step-header">
                  <span>Step 3</span>
                  <div>
                    <h3>Choose store location</h3>
                    <p>{reportRetailer ? `Showing ${reportRetailer} stores only.` : "Choose a retailer first."}</p>
                  </div>
                </div>
                {!reportRetailer ? (
                  <div className="scout-report-empty-step">
                    <strong>No retailer selected</strong>
                    <p>Choose a retailer to narrow the store list.</p>
                    <button type="button" style={styles.buttonSoft} onClick={() => setReportWizardStep(2)}>Choose retailer</button>
                  </div>
                ) : (
                  <>
                    {reportLocationPromptOpen && !reportForm.lat && !reportZip ? (
                      <div className="scout-report-location-prompt">
                        <div>
                          <strong>Use location to show closest stores first?</strong>
                          <p>Location is optional and only changes sorting. You can submit without it.</p>
                        </div>
                        <div className="scout-report-location-actions">
                          <button type="button" style={styles.buttonSoft} onClick={handleGetLocation}>Open location settings</button>
                          <button type="button" style={styles.buttonSoft} onClick={() => setReportLocationPromptOpen(false)}>Enter ZIP</button>
                          <button type="button" style={styles.buttonSoft} onClick={() => setReportLocationPromptOpen(false)}>Not now</button>
                        </div>
                      </div>
                    ) : null}
                    <div className="scout-report-store-tools">
                      <input
                        style={styles.input}
                        value={reportStoreSearch}
                        onChange={(event) => setReportStoreSearch(event.target.value)}
                        placeholder={`Search ${reportRetailer} stores by city, nickname, or address`}
                      />
                      <input
                        style={styles.input}
                        inputMode="numeric"
                        value={reportZip}
                        onChange={(event) => setReportZip(event.target.value.replace(/[^\d]/g, "").slice(0, 5))}
                        placeholder="ZIP optional"
                      />
                    </div>
                    <div className="scout-report-store-list">
                      {reportSelectedRetailerStores.length ? reportSelectedRetailerStores.map((entry) => {
                        const store = entry.store;
                        const selected = String(store.id) === String(selectedStoreId);
                        return (
                          <article key={store.id} className={`scout-report-store-card ${selected ? "selected" : ""}`}>
                            <div className="scout-report-store-main">
                              <div>
                                <strong>{getStoreDisplayName(store)}</strong>
                                <p>{storeTownLabel(store) || "City not added"}{store.address ? ` | ${store.address}` : ""}</p>
                                {renderStoreExpansionBadges(store, { compact: true })}
                              </div>
                              <span className={`scout-store-temperature scout-store-temperature-${entry.status.toLowerCase().replace(/\s+/g, "-")}`}>{entry.status}</span>
                            </div>
                            <div className="scout-report-store-meta">
                              {entry.distance !== null ? <span>{entry.distance.toFixed(entry.distance < 10 ? 1 : 0)} mi</span> : null}
                              <span>Last report: {entry.lastReportLabel}</span>
                              <span>Best window: {entry.restockWindow}</span>
                              {store.favorite || store.watched ? <span>Watched</span> : null}
                            </div>
                            <div className="scout-report-store-actions">
                              <button type="button" style={styles.buttonSoft} onClick={() => toggleStoreFavorite(store.id)}>{store.favorite || store.watched ? "Watching" : "Watch"}</button>
                              <button type="button" style={styles.buttonPrimary} onClick={() => selectReportStore(store)}>Report here</button>
                              {store.address ? (
                                <a className="secondary-button" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${store.address} ${store.city || ""}`)}`} target="_blank" rel="noreferrer">Directions</a>
                              ) : null}
                            </div>
                          </article>
                        );
                      }) : (
                        <div className="scout-report-empty-step">
                          <strong>No {reportRetailer} stores match that search.</strong>
                          <p>Suggest the missing store and an admin can review it for the universal list.</p>
                          <button type="button" style={styles.buttonSoft} onClick={() => setMissingStoreModalOpen(true)}>Suggest missing store</button>
                        </div>
                      )}
                    </div>
                    <button type="button" style={styles.buttonSoft} onClick={() => setMissingStoreModalOpen(true)}>Suggest missing store</button>
                  </>
                )}
              </section>

              <section className={`scout-report-step-card ${reportWizardStep === 4 ? "active" : ""}`}>
                <div className="scout-report-step-header">
                  <span>Step 4</span>
                  <div>
                    <h3>Report products/items</h3>
                    <p>{selectedReportStoreCard ? `Reporting at ${getStoreDisplayName(selectedReportStoreCard.store)}.` : "Choose a store before adding details."}</p>
                  </div>
                </div>
                <div className="scout-quick-report-panel">
                  <div>
                    <h3>Shelf status</h3>
                    <p>Add what was there, what was missing, or what the employee said.</p>
                  </div>
                  <div className="scout-stock-status-grid" role="group" aria-label="Stock status">
                    {SCOUT_STOCK_STATUS_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className={`scout-stock-status-button ${reportForm.stockStatus === option.value ? "selected" : ""}`}
                        aria-pressed={reportForm.stockStatus === option.value}
                        onClick={() => setReportForm((current) => ({
                          ...current,
                          stockStatus: option.value,
                          reportType: option.reportType || current.reportType,
                          needsReview: option.value === "unknown" ? true : current.needsReview,
                        }))}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <label className="scout-photo-first-button">
                    <span>Add photo / scan shelf</span>
                    <input type="file" accept="image/*" capture="environment" onChange={handlePhotoFirstReportUpload} />
                  </label>
                  {(reportPhoto?.preview || reportForm.imageUrl) ? (
                    <div className="scout-photo-preview">
                      <PrivateStorageImage src={reportPhoto?.preview || reportForm.imageUrl} alt="" authorizePrivate />
                      <div>
                        <strong>Photo uploaded</strong>
                        <span>Items not identified yet. Needs review.</span>
                      </div>
                    </div>
                  ) : null}
                </div>
                {reportForm.reportType === "Store Correction" ? (
                  <input
                    style={styles.input}
                    value={reportForm.itemName}
                    onChange={(e) => setReportForm((current) => ({ ...current, itemName: e.target.value, manualItemEntry: true }))}
                    placeholder="Store detail to correct"
                  />
                ) : (
                  <div className="scout-report-optional-items">
                    <strong>Products/items seen</strong>
                    <p className="compact-subtitle">Add product, quantity, shelf status, price, and notes when available.</p>
                    <div className="scout-report-items-editor">
                      {(reportForm.itemsSeen?.length ? reportForm.itemsSeen : [makeBlankReportItem()]).map((item, index) => {
                        const product = item.catalogProductSnapshot;
                        const productIdLine = product
                          ? [product.upc || product.barcode, product.sku || product.externalProductId || product.tcgplayerProductId].filter(Boolean).join(" / ")
                          : "";
                        return (
                          <div className="scout-report-item-editor" key={item.rowId || index}>
                            <div className="scout-report-item-editor-header">
                              <strong>Item {index + 1}</strong>
                              {(reportForm.itemsSeen || []).length > 1 ? (
                                <button type="button" className="secondary-button" onClick={() => removeReportItem(index)}>Remove</button>
                              ) : null}
                            </div>
                            <label>
                              Product / item seen
                              <SmartCatalogSearchBox
                                value={item.productName || ""}
                                onChange={(value) => {
                                  if (index === 0) setReportProductSearch(value);
                                  updateReportItem(index, {
                                    productName: value,
                                    productId: "",
                                    catalogProductSnapshot: null,
                                    manualItemEntry: true,
                                  });
                                }}
                                onSelectSuggestion={(suggestion) => selectReportCatalogProductForItem(index, suggestion)}
                                supabase={supabase}
                                isSupabaseConfigured={isSupabaseConfigured}
                                mapRow={mapCatalogRow}
                                placeholder="Search product, UPC, SKU"
                                closeSignal={reportProductSearchCloseSignal}
                                maxSuggestions={5}
                                suggestionFilter={isSealedScoutCatalogProduct}
                                money={money}
                              />
                            </label>
                            {product ? (
                              <div className="scout-selected-product-card scout-selected-product-card--small">
                                {product.imageUrl ? <PrivateStorageImage src={product.imageUrl} alt="" /> : <span className="scout-selected-product-thumb">No image</span>}
                                <div className="scout-selected-product-copy">
                                  <strong>{scoutCatalogTitle(product)}</strong>
                                  <small>
                                    {product.productType || product.catalogType || "Sealed product"}
                                    {(product.setName || product.expansion) ? ` | ${product.setName || product.expansion}` : ""}
                                  </small>
                                  {productIdLine ? <small>UPC/SKU: {productIdLine}</small> : null}
                                  <small>Market: {money(scoutCatalogMarketValue(product))}</small>
                                </div>
                                <span className="status-badge">{scoutCatalogSourceLabel(product)}</span>
                                <button type="button" className="secondary-button" onClick={() => updateReportItem(index, {
                                  productId: "",
                                  catalogProductSnapshot: null,
                                  manualItemEntry: true,
                                })}>Clear match</button>
                              </div>
                            ) : null}
                            <div className="scout-report-item-fields">
                              <input style={styles.input} value={item.quantity || ""} onChange={(e) => updateReportItem(index, { quantity: e.target.value })} placeholder="Qty or estimate" />
                              <input style={styles.input} value={item.price || ""} onChange={(e) => updateReportItem(index, { price: e.target.value })} placeholder="Price" />
                            </div>
                            <input style={styles.input} value={item.note || ""} onChange={(e) => updateReportItem(index, { note: e.target.value })} placeholder="Optional item note" />
                          </div>
                        );
                      })}
                      <div className="scout-report-item-actions">
                        <button type="button" style={styles.buttonSoft} onClick={addReportItem}>+ Add another item</button>
                        <button type="button" style={styles.buttonSoft} onClick={enableManualReportItem}>Continue manual entry</button>
                      </div>
                    </div>
                  </div>
                )}
                <textarea
                  style={styles.textarea}
                  value={reportForm.note}
                  onChange={(e) => setReportForm((current) => ({ ...current, note: e.target.value }))}
                  placeholder="Notes, shelf status, employee quote, limit, or context"
                />
                <div className="scout-report-detail-grid">
                  <label>
                    Date seen
                    <input
                      style={styles.input}
                      type="date"
                      value={reportForm.reportDate}
                      onChange={(e) => setReportForm((current) => ({
                        ...current,
                        reportDate: e.target.value,
                        reportedAt: "",
                        reportTimeManuallyEdited: true,
                      }))}
                    />
                  </label>
                  <label>
                    Time seen
                    <input
                      style={styles.input}
                      type="time"
                      value={reportForm.reportTime}
                      onChange={(e) => setReportForm((current) => ({
                        ...current,
                        reportTime: e.target.value,
                        reportedAt: "",
                        reportTimeManuallyEdited: true,
                      }))}
                    />
                  </label>
                  <label>
                    Confidence
                    <select
                      style={styles.input}
                      value={reportForm.confidence}
                      onChange={(e) => setReportForm((current) => ({ ...current, confidence: e.target.value }))}
                    >
                      {SCOUT_CONFIDENCE_LEVELS.map((confidence) => (
                        <option key={confidence} value={confidence}>{confidence[0].toUpperCase() + confidence.slice(1)}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div style={styles.row}>
                  <button type="button" style={styles.buttonPrimary} disabled={!selectedStoreId} onClick={() => setReportWizardStep(5)}>Review report</button>
                  <button type="button" style={styles.buttonSoft} onClick={() => setReportWizardStep(3)}>Change store</button>
                </div>
              </section>

              <section className={`scout-report-step-card scout-report-review-card ${reportWizardStep === 5 ? "active" : ""}`}>
                <div className="scout-report-step-header">
                  <span>Step 5</span>
                  <div>
                    <h3>Review and submit</h3>
                    <p>Nothing is shared until you submit this report.</p>
                  </div>
                </div>
                <div className="scout-report-review-grid">
                  <div>
                    <span>Retailer</span>
                    <strong>{reportRetailer || (selectedReportStoreCard ? normalizeReportRetailer(getReportRetailer(selectedReportStoreCard.store)) : "Not selected")}</strong>
                  </div>
                  <div>
                    <span>Store location</span>
                    <strong>{selectedReportStoreCard ? getStoreDisplayName(selectedReportStoreCard.store) : "Not selected"}</strong>
                  </div>
                  <div>
                    <span>Report type</span>
                    <strong>{selectedReportTypeOption.label}</strong>
                  </div>
                  <div>
                    <span>Shelf status</span>
                    <strong>{scoutStockStatusLabel(reportForm.stockStatus) || "Not added"}</strong>
                  </div>
                  <div>
                    <span>Products/items</span>
                    <strong>{reportReviewItems.length ? `${reportReviewItems.length} item${reportReviewItems.length === 1 ? "" : "s"}` : "No item details"}</strong>
                  </div>
                  <div>
                    <span>Notes</span>
                    <strong>{reportForm.note ? "Added" : "None"}</strong>
                  </div>
                </div>
                {reportReviewItems.length ? (
                  <div className="scout-report-review-items">
                    {reportReviewItems.map((item, index) => (
                      <p key={item.rowId || index}>{summarizeReportItem(item, money)}{item.note ? ` - ${item.note}` : ""}</p>
                    ))}
                  </div>
                ) : null}
                <label className="scout-report-visibility-field">
                  Visibility
                  <select
                    style={styles.input}
                    value={reportForm.visibility}
                    onChange={(e) => setReportForm((current) => ({ ...current, visibility: e.target.value }))}
                  >
                    {REPORT_VISIBILITY_OPTIONS.map((visibility) => (
                      <option key={visibility.value} value={visibility.value}>{visibility.label}</option>
                    ))}
                  </select>
                  <small>{REPORT_VISIBILITY_OPTIONS.find((visibility) => visibility.value === reportForm.visibility)?.helper || scoutVisibilityHelper(reportForm.visibility)}</small>
                </label>
                <details>
                  <summary>Proof / source / advanced details</summary>
                  <div style={{ ...styles.formGrid, marginTop: "12px" }}>
                    <input style={styles.input} value={reportForm.reportedBy} onChange={(e) => setReportForm((current) => ({ ...current, reportedBy: e.target.value }))} placeholder="Reported by" />
                    <select style={styles.input} value={reportForm.sourceType} onChange={(e) => setReportForm((current) => ({ ...current, sourceType: e.target.value }))}>
                      {SCOUT_SOURCE_TYPES.map((sourceType) => (
                        <option key={sourceType} value={sourceType}>{scoutSourceTypeLabel(sourceType)}</option>
                      ))}
                    </select>
                    <input style={styles.input} value={reportForm.imageUrl} onChange={(e) => setReportForm((current) => ({ ...current, imageUrl: e.target.value }))} placeholder="Photo, screenshot, or link/text proof" />
                    <label style={styles.tiny}>
                      <input type="checkbox" checked={reportForm.verified} onChange={(e) => setReportForm((current) => ({ ...current, verified: e.target.checked }))} />{" "}
                      Mark as verified by me
                    </label>
                    <p style={styles.tiny}>Text screenshots, names, phone numbers, and group chats are not shown to other users unless you choose a cleaned public report.</p>
                  </div>
                </details>
                <div style={styles.row}>
                  <button type="submit" value="public" style={styles.buttonPrimary} disabled={!selectedStoreId}>{editingReportId ? "Save Report" : "Submit Report"}</button>
                  <button type="button" style={styles.buttonSoft} disabled={!selectedStoreId} onClick={(event) => {
                    if (event.currentTarget.form) {
                      event.currentTarget.form.dataset.submitMode = "review";
                      event.currentTarget.form.requestSubmit();
                    }
                  }}>Submit for Review</button>
                  <button type="button" style={styles.buttonSoft} onClick={() => setReportWizardStep(4)}>Back to details</button>
                  <button type="button" style={styles.buttonSoft} onClick={resetReportForm}>Cancel / Clear</button>
                </div>
              </section>
            </form>
            <h2 style={{ ...styles.sectionTitle, marginTop: "24px" }}>Recent Store Reports</h2>
            {editingReportId ? (
              <p style={styles.tiny}>Editing mode is open in the report form above.</p>
            ) : null}
            {visibleReports.length === 0 ? (
              <div style={styles.calloutCard}>
                <strong>No reports yet for this store.</strong>
                <p style={{ margin: "6px 0 0", color: "var(--cmd-muted)" }}>Be the first to add a sighting, empty shelf update, price, or limit.</p>
              </div>
            ) : (
              visibleReports.map((report) => renderCompactReportCard(report))
            )}
          </div>
        </div>

        ) : null}

        {scoutSubTab === "alerts" ? (
        <div style={styles.reportGrid}>
          <div style={styles.card}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", alignItems: "start" }}>
              <div>
                <h2 style={styles.sectionTitle}>Alerts</h2>
                <p style={{ ...styles.empty, padding: 0 }}>Important Restocks, store, watchlist, and Best Buy updates.</p>
              </div>
              <span style={styles.badge}>{visibleScoutAlerts.length} active</span>
            </div>

            <div style={{ ...styles.card, boxShadow: "none", marginTop: "14px", padding: "14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", alignItems: "center" }}>
                <h3 style={{ margin: 0 }}>Active Alerts</h3>
                {visibleScoutAlerts.length > 5 ? <button type="button" style={styles.buttonSoft} onClick={() => setShowAllAlerts((value) => !value)}>{showAllAlerts ? "Show fewer" : `View all ${visibleScoutAlerts.length} alerts`}</button> : null}
              </div>
              <div style={{ display: "grid", gap: "10px", marginTop: "12px" }}>
                {topActiveAlerts.length === 0 ? <p style={styles.empty}>No active alerts yet. Favorite stores, add watchlist items, or submit reports to make Restocks smarter.</p> : null}
                {topActiveAlerts.map((alert) => {
                  const alertId = alert.reportId || alert.alertId || `${alert.reportType}-${alert.productName}-${alert.createdAt}`;
                  const sourceBadge = /mock|demo/i.test(`${alert.sourceType}`) ? "Estimated" : /best buy/i.test(`${alert.sourceType} ${alert.storeName}`) ? "Online" : "Restocks Report";
                  const verifyBadge = alert.verified || alert.verificationStatus === "verified" ? "Verified" : alert.verificationStatus === "pending" ? "Needs Review" : "Unverified";
                  return (
                  <div key={alertId} className="scout-alert-card" style={styles.alertCard}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                      <strong>{alert.reportType || "Restock alert"}</strong>
                      <div style={styles.row}>
                        <span style={styles.badge}>{sourceBadge}</span>
                        <span style={styles.badge}>{verifyBadge}</span>
                      </div>
                    </div>
                    <p style={{ margin: 0, color: "var(--cmd-muted)" }}>
                      {alert.storeName || "Restocks"} {alert.productName ? `- ${alert.productName}` : ""}
                      {alert.duplicateCount > 1 ? ` (${alert.duplicateCount} similar)` : ""}
                    </p>
                    <p style={styles.tiny}>Last updated: {alert.createdAt || "Saved on this device"}</p>
                    <div className="scout-alert-actions" style={styles.row}>
                      {getDropWebsiteUrl(alert) ? (
                        <button type="button" style={styles.buttonSoft} onClick={() => openDropWebsiteFromUserAction(alert)}>View Website</button>
                      ) : null}
                      <button type="button" style={styles.buttonSoft} onClick={() => {
                        setDismissedAlertIds((current) => [...new Set([...current, alertId])]);
                        setError("Alert dismissed.");
                      }}>Dismiss</button>
                    </div>
                  </div>
                );})}
              </div>
            </div>

            <details style={{ ...styles.card, boxShadow: "none", marginTop: "14px", padding: "14px" }}>
              <summary style={{ cursor: "pointer", fontWeight: 800 }}>Alert Preferences</summary>
              <div style={{ marginTop: "10px" }}>
                <p className="scout-alert-delivery-note" data-alert-delivery="true">{ALERT_DELIVERY_NOTE}</p>
                {alertPreferenceRows.map((row) => {
                  const active = Boolean(alertSettings[row.key]);
                  return (
                    <div key={row.key} style={styles.toggleRow}>
                      <span>
                        <strong>{row.label}</strong>
                        <p style={{ ...styles.tiny, margin: "4px 0 0 0" }}>{row.description}</p>
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={active}
                        aria-label={row.label}
                        style={{ ...styles.switchButton, ...(active ? styles.switchButtonOn : {}) }}
                        onClick={() => updateAlertSetting(row.key, !active)}
                      >
                        <span style={styles.switchKnob} />
                      </button>
                    </div>
                  );
                })}
                <details style={{ marginTop: "12px" }}>
                  <summary style={{ cursor: "pointer", fontWeight: 800 }}>Best Buy Alert Types</summary>
                  <div style={styles.row}>
                    {BEST_BUY_ALERT_TYPES.map((type) => <span key={type} style={styles.badge}>{type}</span>)}
                  </div>
                </details>
              </div>
            </details>

            <div className="scout-advanced-alerts" style={{ ...styles.calloutCard, marginTop: "14px" }}>
              <strong>Advanced Alerts</strong>
              <p style={{ margin: "6px 0 0 0", color: "var(--cmd-muted)" }}>Advanced Alerts are part of Plus. Upgrade to unlock advanced scouting, alerts, seller tools, mileage, expenses, and deeper deal analysis.</p>
            </div>
          </div>
        </div>

        ) : null}

        {scoutSubTab === "tidepool" && !compact ? (
        <div style={styles.reportGrid}>
          <div style={styles.card}>
            <h2 style={styles.sectionTitle}>Report Guidelines</h2>
            <ul style={{ margin: 0, paddingLeft: "20px", color: "var(--cmd-muted)" }}>
              <li>Do not fake restocks or report old information as current.</li>
              <li>Add photos when possible.</li>
              <li>Include product name, quantity, store, time, and limits.</li>
              <li>Be honest if you are unsure.</li>
              <li>Repeated false reports lower trust and may pause reporting access.</li>
            </ul>
            <h3 style={{ marginTop: "16px" }}>Event Guidelines</h3>
            <ul style={{ margin: 0, paddingLeft: "20px", color: "var(--cmd-muted)" }}>
              <li>Events must be real, current, and clearly described.</li>
              <li>Do not post unsafe meetup details.</li>
              <li>Kid-friendly events should be supervised and require extra review.</li>
              <li>Be clear if the event is free, donation-based, or paid.</li>
              <li>No misleading giveaway claims or fake events.</li>
              <li>Repeated fake or unsafe event posts lower trust and may limit posting.</li>
            </ul>
          </div>
          <div style={styles.card}>
            <h2 style={styles.sectionTitle}>Community Access</h2>
            <p style={styles.empty}>Free users get limited/basic report views. Paid users can unlock fuller real-time feed and alerts later. Trusted users can earn extra access through verified reports.</p>
            <p style={styles.tiny}>Examples: 5 verified reports = extra views, 15 = faster alerts, 30 = Trusted/Verified Reporter path.</p>
          </div>
        </div>

        ) : null}

        {(compact && scoutSubTab === "overview") || (!compact && scoutSubTab === "reports" && !reportsBrowseMode) ? (
        <div style={styles.reportGrid}>
          <div style={styles.card}>
            <h2 style={styles.sectionTitle}>Daily Restocks Report</h2>
            {dailyLocalReport.length === 0 ? (
              <p style={styles.empty}>No store reports yet. Submit a report to help improve Restocks predictions and build today&apos;s local restock picture.</p>
            ) : (
              dailyLocalReport.map(({ store, score, commonDay, commonDayCount, commonHour, reason }) => (
                <div key={store.id} style={styles.calloutCard}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                    <strong>{store.name}</strong>
                    <span style={styles.badge}>{score}% Restocks Score</span>
                  </div>
                  <p style={{ margin: "8px 0", color: "var(--text-secondary)" }}>{reason}</p>
                  <p style={styles.tiny}>
                    {commonDay ? `Most common day: ${commonDay} (${commonDayCount})` : "No common day yet"}
                    {commonHour ? ` · Common time: ${commonHour}:00` : ""}
                  </p>
                  <div style={styles.row}>
                    {store.phone ? <a style={styles.buttonSoft} href={`tel:${store.phone}`}>Call store</a> : null}
                    {store.address ? (
                      <a
                        style={styles.buttonSoft}
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${store.name} ${store.address} ${store.city || ""}`)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open map
                      </a>
                    ) : null}
                    <button type="button" style={styles.buttonPrimary} onClick={() => setSelectedStoreId(store.id)}>
                      Submit report
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div style={styles.card}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
              <h2 style={styles.sectionTitle}>Restock History</h2>
              {restockHistory.length > 20 ? (
                <button type="button" style={styles.buttonSoft} onClick={() => setShowAllRestockHistory((current) => !current)}>
                  {showAllRestockHistory ? "Show recent reports" : "View all reports"}
                </button>
              ) : null}
            </div>
            {restockHistory.length === 0 ? (
              <p style={styles.empty}>No restock history yet. Add a restock report after checking a store so future predictions get smarter.</p>
            ) : (
              displayedRestockHistory.map((report) => renderCompactReportCard(report, { compact: true }))
            )}
          </div>
        </div>

        ) : null}

        {scoutSubTab === "route" ? (
        <div style={styles.card}>
          <h2 style={styles.sectionTitle}>Restocks Route Planner</h2>
          <p style={styles.empty}>Choose a goal and filters. Restocks will suggest the best route automatically, then you can adjust stops before saving.</p>
          <form onSubmit={saveRoute} style={styles.formGrid}>
            <input
              style={styles.input}
              value={routeForm.routeName}
              onChange={(e) => updateRouteForm("routeName", e.target.value)}
              placeholder="Route name"
            />
            <input
              style={styles.input}
              value={routeForm.startingZip}
              onChange={(e) => updateRouteForm("startingZip", e.target.value)}
              placeholder="Starting ZIP or city"
            />
            <select
              style={styles.input}
              value={routeForm.routeGoal}
              onChange={(e) => updateRouteForm("routeGoal", e.target.value)}
            >
              {ROUTE_GOALS.map((goal) => <option key={goal}>{goal}</option>)}
            </select>
            <select
              style={styles.input}
              value={routeForm.region}
              onChange={(e) => updateRouteForm("region", e.target.value)}
            >
              {regionOptions.map((region) => (
                <option key={region} value={region}>{region === "All" ? "All regions" : region}</option>
              ))}
            </select>
            <div style={styles.reportGrid}>
              <input
                style={styles.input}
                type="number"
                min="1"
                max="20"
                value={routeForm.maxStops}
                onChange={(e) => updateRouteForm("maxStops", e.target.value)}
                placeholder="Max stops"
              />
              <input
                style={styles.input}
                type="number"
                min="0"
                value={routeForm.maxDistance}
                onChange={(e) => updateRouteForm("maxDistance", e.target.value)}
                placeholder="Max driving distance"
              />
              <input
                style={styles.input}
                type="number"
                min="0"
                value={routeForm.maxTripTime}
                onChange={(e) => updateRouteForm("maxTripTime", e.target.value)}
                placeholder="Max trip time minutes"
              />
            </div>
            <div>
              <p style={styles.tiny}>Store groups to include</p>
              <div style={styles.row}>
                {STORE_GROUP_ORDER.map((group) => (
                  <button
                    key={group}
                    type="button"
                    style={(routeForm.includedGroups || []).includes(group) ? styles.buttonPrimary : styles.buttonSoft}
                    onClick={() => toggleRouteGroup(group)}
                  >
                    {group}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              style={styles.textarea}
              value={routeForm.notes}
              onChange={(e) => updateRouteForm("notes", e.target.value)}
              placeholder="Route notes"
            />
            <div style={styles.row}>
              <button type="button" style={styles.buttonPrimary} onClick={generateSuggestedRoute}>Generate Suggested Route</button>
              <button type="button" style={styles.buttonSoft} onClick={generateSuggestedRoute}>Regenerate Route</button>
            </div>
            <div style={{ display: "grid", gap: "12px" }}>
              {(routeForm.selectedStoreIds.length ? routeForm.selectedStoreIds.map(routeStopDetails).filter(Boolean) : suggestedRouteStops).map((stop, index) => {
                const store = stop.store;
                const isLocked = (routeForm.lockedStoreIds || []).includes(store.id);
                const confidence = Math.max(stop.dailyScore, stop.tidepoolScore, stop.routeScore / 2);
                return (
                  <div key={store.id} style={styles.calloutCard}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                      <strong>{index + 1}. {store.nickname || store.name}</strong>
                      <span style={styles.badge}>{confidenceLabel(confidence)} confidence</span>
                    </div>
                    {store.nickname ? <p style={{ margin: "6px 0", color: "var(--cmd-muted)" }}>{store.name}</p> : null}
                    <p style={{ margin: "6px 0", color: "var(--cmd-muted)" }}>{stop.group} | {store.address || "No address"} | {store.city || ""}</p>
                    <p style={{ margin: "6px 0", color: "var(--text-secondary)" }}>
                      Reason: {explainRouteChoice(stop, routeForm.routeGoal)}
                    </p>
                    <p style={styles.tiny}>
                      Last reported Pokemon stock: {stop.lastReportTime || "No report yet"} | Estimated distance/time: {stop.distance < 999 ? `${stop.distance} mi` : "Unknown"} / Unknown | Priority: {Math.round(stop.routeScore)}
                    </p>
                    <div style={styles.row}>
                      <button type="button" style={styles.buttonSoft} onClick={() => moveRouteStop(store.id, -1)}>Move Up</button>
                      <button type="button" style={styles.buttonSoft} onClick={() => moveRouteStop(store.id, 1)}>Move Down</button>
                      <button type="button" style={isLocked ? styles.buttonPrimary : styles.buttonSoft} onClick={() => toggleLockedRouteStop(store.id)}>{isLocked ? "Locked" : "Lock Stop"}</button>
                      <button type="button" style={styles.buttonDanger} onClick={() => removeRouteStop(store.id)}>Remove</button>
                    </div>
                  </div>
                );
              })}
            </div>
            <button type="submit" style={styles.buttonPrimary}>Save Route</button>
          </form>

          {routes.length > 0 ? (
            <div style={{ marginTop: "18px" }}>
              <h2 style={styles.sectionTitle}>Saved Routes</h2>
              {routes.map((route) => (
                <div key={route.id} style={styles.listCard}>
                  <strong>{route.routeName}</strong>
                  <p style={styles.tiny}>{route.routeGoal || "Custom route"} | {route.completed ? "Completed" : "Planned"} | Start: {route.startingZip || "Not set"}</p>
                  <p style={{ margin: "6px 0", color: "var(--cmd-muted)" }}>
                    {route.selectedStoreIds
                      .map((storeId) => stores.find((store) => store.id === storeId)?.name)
                      .filter(Boolean)
                      .join(" -> ") || "No stores"}
                  </p>
                  {route.notes ? <p style={{ margin: "6px 0", color: "var(--cmd-muted)" }}>{route.notes}</p> : null}
                  <div style={{ display: "grid", gap: "8px", marginTop: "10px" }}>
                    {(route.selectedStoreIds || []).map((storeId, index) => {
                      const store = stores.find((item) => item.id === storeId);
                      if (!store) return null;
                      return (
                        <div key={storeId} style={styles.listCard}>
                          <strong>{index + 1}. {store.nickname || store.name}</strong>
                          <p style={styles.tiny}>{getStoreGroup(store)} | {store.address || "No address"}</p>
                          <textarea
                            style={styles.textarea}
                            value={route.stopNotes?.[storeId] || ""}
                            onChange={(event) => updateRouteStopNote(route.id, storeId, event.target.value)}
                            placeholder="Add restock notes after visiting this stop"
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div style={styles.row}>
                    <a style={styles.buttonSoft} href={routeMapUrl(route)} target="_blank" rel="noreferrer">
                      Open in Google Maps
                    </a>
                    {!route.completed ? <button type="button" style={styles.buttonPrimary} onClick={() => markRouteCompleted(route.id)}>Mark Completed</button> : null}
                    <OverflowMenu onDelete={() => deleteRoute(route.id)} />
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        ) : null}

        {scoutSubTab === "stores" ? (
          <div className={storeDirectoryView === "detail" ? "scout-store-record" : undefined} style={styles.col}>
            {storeDirectoryView === "landing" ? (
              <>
                <div className="scout-directory-card" style={styles.card}>
                  <h2 style={styles.sectionTitle}>Store Directory</h2>
                  <p style={styles.empty}>Search by city, ZIP, or store. Your nearby area is remembered; nationwide browsing is always available. Store coverage varies by area.</p>
                  {renderStoreStatePicker()}
                  <input
                    style={styles.input}
                    value={storeSearch}
                    onChange={(e) => setStoreSearch(e.target.value)}
                    placeholder="Search store, city, ZIP, nickname, or address"
                  />
                  <div style={styles.row}>
                    <button type="button" style={storeQuickFilter === "all" ? styles.buttonPrimary : styles.buttonSoft} onClick={() => {
                      setStoreQuickFilter("all");
                      setSelectedChain("All");
                      setSelectedState("All");
                      setSelectedRegion("All");
                      setStoreDirectoryView("retailer");
                    }}>Show stores</button>
                    <button type="button" style={storeQuickFilter === "favorites" ? styles.buttonPrimary : styles.buttonSoft} onClick={() => {
                      setStoreQuickFilter("favorites");
                      setSelectedChain("All");
                      setStoreDirectoryView("retailer");
                    }}>Favorites</button>
                    <button type="button" style={styles.buttonSoft} onClick={() => setMissingStoreModalOpen(true)}>Submit Missing Store</button>
                  </div>
                  {adminMode ? (
                    <details style={{ marginTop: "12px" }}>
                      <summary style={{ ...styles.buttonSoft, cursor: "pointer", display: "inline-block" }}>Admin Add Store</summary>
                      <form onSubmit={handleCreateStore} style={{ ...styles.formGrid, marginTop: "12px" }}>
                        <input style={styles.input} value={storeForm.name} onChange={(e) => setStoreForm((current) => ({ ...current, name: e.target.value, storeName: e.target.value }))} placeholder="Store name" />
                        <input style={styles.input} value={storeForm.nickname} onChange={(e) => setStoreForm((current) => ({ ...current, nickname: e.target.value }))} placeholder="Nickname" />
                        <select style={styles.input} value={storeForm.chain || storeForm.retailer} onChange={(e) => setStoreForm((current) => ({ ...current, chain: e.target.value, retailer: e.target.value }))}>
                          <option value="">Retailer</option>
                          {STORE_RETAILERS.map((retailer) => <option key={retailer} value={retailer}>{retailer}</option>)}
                        </select>
                        {renderStoreExpansionAdminFields(storeForm, setStoreForm)}
                        <select style={styles.input} aria-label="State" value={storeForm.state} onChange={(e) => setStoreForm((current) => ({ ...current, state: e.target.value, region: defaultStoreRegionForState(e.target.value) }))}>
                          {STORE_DIRECTORY_STATES.map((state) => <option key={state.code} value={state.name}>{state.shortName}</option>)}
                        </select>
                        <select style={styles.input} value={storeForm.region} onChange={(e) => setStoreForm((current) => ({ ...current, region: e.target.value }))}>
                          {storeRegionsForState(storeForm.state).map((region) => <option key={region} value={region}>{region}</option>)}
                        </select>
                        <input style={styles.input} value={storeForm.city} onChange={(e) => setStoreForm((current) => ({ ...current, city: e.target.value }))} placeholder="City" />
                        <input style={styles.input} value={storeForm.address} onChange={(e) => setStoreForm((current) => ({ ...current, address: e.target.value }))} placeholder="Address" />
                        <input style={styles.input} value={storeForm.zipCode || storeForm.zip} onChange={(e) => setStoreForm((current) => ({ ...current, zip: e.target.value, zipCode: e.target.value }))} placeholder="ZIP code" />
                        <input style={styles.input} value={storeForm.phone} onChange={(e) => setStoreForm((current) => ({ ...current, phone: e.target.value }))} placeholder="Phone optional" />
                        <input style={styles.input} value={storeForm.storeNumber} onChange={(e) => setStoreForm((current) => ({ ...current, storeNumber: e.target.value }))} placeholder="Store number" />
                        <input style={styles.input} value={storeForm.retailerStoreId} onChange={(e) => setStoreForm((current) => ({ ...current, retailerStoreId: e.target.value }))} placeholder="Retailer store ID" />
                        <select style={styles.input} value={storeForm.pokemonStockLikelihood} onChange={(e) => setStoreForm((current) => ({ ...current, pokemonStockLikelihood: e.target.value }))}>
                          {POKEMON_STOCK_LIKELIHOOD_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                        </select>
                        <textarea style={styles.textarea} value={storeForm.notes} onChange={(e) => setStoreForm((current) => ({ ...current, notes: e.target.value }))} placeholder="Admin notes or source context" />
                        <button type="submit" style={styles.buttonPrimary}>Add Store</button>
                      </form>
                    </details>
                  ) : null}
                </div>

                {nearbyFavoriteStores.length ? (
                  <div style={styles.card}>
                    <h2 style={styles.sectionTitle}>Nearby / Favorite Stores</h2>
                    <div style={{ display: "grid", gap: "10px" }}>
                      {nearbyFavoriteStores.map((store) => {
                        const storeReports = reportsByStore[store.id] || [];
                        const statusBadges = getStoreStatusBadges(store, storeReports.length);
                        return (
                          <div key={store.id} className="scout-store-card" style={styles.storeChoiceCard} onClick={() => openStoreDetail(store.id)}>
                            <div className="scout-store-row" style={styles.storeRow}>
                              <div>
                                <strong>{store.nickname || store.name}</strong>
                                <p style={{ ...styles.tiny, margin: "4px 0 0" }}>{store.chain || store.retailer || "Retailer"} | {store.city || "Unknown area"} | {normalizeStoreRegion(store.region || "") || normalizeStateLabel(store.state)}</p>
                                <p style={{ ...styles.tiny, margin: "4px 0 0" }}>{store.address || "No address"}</p>
                                <p style={{ ...styles.tiny, margin: "4px 0 0" }}>{storeReports.length} report{storeReports.length === 1 ? "" : "s"} | Last updated: {formatStoreDate(store.lastUpdated || store.lastVerified || store.lastReportDate)}</p>
                                {renderStoreExpansionBadges(store, { compact: true })}
                                <div style={{ ...styles.row, marginTop: "8px" }}>
                                  {statusBadges.map((badge) => <span key={badge} style={styles.badge}>{badge}</span>)}
                                </div>
                              </div>
                              <div style={styles.storeRowActions}>
                                <button type="button" style={styles.iconButton} aria-label={store.favorite ? "Unfavorite store" : "Favorite store"} onClick={(event) => { event.stopPropagation(); toggleStoreFavorite(store.id); }}>
                                  {store.favorite ? "★" : "☆"}
                                </button>
                                <button type="button" style={styles.buttonSoft} onClick={(event) => { event.stopPropagation(); openStoreReport(store.id); }}>Report</button>
                                <button type="button" style={styles.buttonSoft} onClick={(event) => { event.stopPropagation(); openStoreDetail(store.id); }}>Open Store</button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div style={styles.card}>
                  <h2 style={styles.sectionTitle}>Retailers</h2>
                  <div className="scout-retailer-grid">
                    {retailerCards.map(({ retailer, count }) => (
                      <button key={retailer} type="button" className="scout-retailer-card" onClick={() => openRetailerPage(retailer)}>
                        <strong>{retailer}</strong>
                        <span>{count} store{count === 1 ? "" : "s"}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : null}

            {storeDirectoryView === "retailer" ? (
              <>
                <div style={styles.card}>
                  <p style={styles.tiny}>Restocks &gt; Stores{selectedChain !== "All" ? ` > ${selectedChain}` : ""}</p>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", alignItems: "start" }}>
                    <div>
                      <h2 style={styles.sectionTitle}>{selectedChain === "All" ? "Store Locations" : `${selectedChain} Locations`}</h2>
                      <p style={styles.empty}>Use quick filters, then open one exact store for reports, sightings, and history.</p>
                    </div>
                    <button type="button" style={styles.buttonSoft} onClick={backToStoresLanding}>Back to Retailers</button>
                  </div>
                  <div style={styles.formGrid}>
                    <input
                      style={styles.input}
                      value={storeSearch}
                      onChange={(e) => setStoreSearch(e.target.value)}
                      placeholder={`Search ${selectedChain === "All" ? "stores" : selectedChain} by city, ZIP, nickname, or address`}
                    />
                    <div style={styles.row}>
                      {[
                        ["all", "All"],
                        ["favorites", "Favorites"],
                        ["default", "Nearby"],
                        ["recent", "Recently Updated"],
                        ["highConfidence", "High Confidence"],
                      ].map(([key, label]) => (
                        <button key={key} type="button" style={storeQuickFilter === key ? styles.buttonPrimary : styles.buttonSoft} onClick={() => {
                          if (key === "default" && !onLocationRequired("nearby-stores")) return;
                          setStoreQuickFilter(key);
                        }}>{label}</button>
                      ))}
                      <button type="button" style={styles.buttonSoft} onClick={() => setStoreMoreFiltersOpen((current) => !current)}>More Filters</button>
                    </div>
                    {storeMoreFiltersOpen ? (
                      <div style={styles.formGrid}>
                        <select style={styles.input} value={selectedState} onChange={(e) => setSelectedState(e.target.value)}>
                          {stateOptions.map((state) => <option key={state} value={state}>{state === "All" ? "All states" : state}</option>)}
                        </select>
                        <select style={styles.input} value={selectedCity} onChange={(e) => setSelectedCity(e.target.value)}>
                          {cityOptions.map((city) => <option key={city} value={city}>{city === "All" ? "All cities" : city}</option>)}
                        </select>
                        <select style={styles.input} value={selectedRegion} onChange={(e) => setSelectedRegion(e.target.value)}>
                          {regionOptions.map((region) => <option key={region} value={region}>{region === "All" ? "All regions" : region}</option>)}
                        </select>
                        <select style={styles.input} value={selectedStoreType} onChange={(e) => setSelectedStoreType(e.target.value)}>
                          {storeTypeOptions.map((type) => <option key={type} value={type}>{type === "All" ? "All store types" : type}</option>)}
                        </select>
                        <select style={styles.input} value={storeFamilyFilter} onChange={(e) => setStoreFamilyFilter(e.target.value)}>
                          {STORE_FAMILY_FILTER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                        <select style={styles.input} value={storeSort} onChange={(e) => {
                          if (e.target.value === "distance" && !onLocationRequired("store-distance-sort")) return;
                          setStoreSort(e.target.value);
                        }}>
                          <option value="nickname">Sort by nickname</option>
                          <option value="city">Sort by city</option>
                          <option value="distance">Sort by distance</option>
                          <option value="lastReport">Sort by last report</option>
                          <option value="restockConfidence">Sort by restock confidence</option>
                          <option value="tidepoolScore">Sort by Community score</option>
                        </select>
                      </div>
                    ) : null}
                  </div>
                </div>

                {isBestBuyRetailerSelected ? (
                  <div style={styles.card}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", alignItems: "start" }}>
                      <div>
                        <h2 style={styles.sectionTitle}>Best Buy Stock</h2>
                        <p style={{ ...styles.empty, paddingTop: 0 }}>Check retailer-level stock before selecting a specific Best Buy store.</p>
                      </div>
                      <span style={styles.badge}>{/mock|demo/i.test(String(bestBuySourceStatus)) ? "Estimated data - live Best Buy lookup not connected" : `Source: ${bestBuySourceStatus}`}</span>
                    </div>
                    <p style={styles.tiny}>Last checked: {bestBuyLastChecked}</p>
                    <div style={styles.statsRow}>
                      <Metric label="Tracked SKUs" value={bestBuyStockResults.length} />
                      <Metric label="Available items" value={bestBuySummary.inStock.length || bestBuySummary.pickup.length} />
                      <Metric label="Watchlist matches" value={bestBuyStockResults.length} />
                      <Metric label="Active alerts" value={bestBuyAlerts.length} />
                    </div>
                    <div className="best-buy-stock-form" style={styles.inlineFormRow}>
                      <input style={styles.input} value={bestBuyForm.query} onChange={(e) => setBestBuyForm((current) => ({ ...current, query: e.target.value }))} placeholder="Search term or product name" />
                      <input style={styles.input} value={bestBuyForm.sku} onChange={(e) => setBestBuyForm((current) => ({ ...current, sku: e.target.value }))} placeholder="Best Buy SKU" />
                      <input style={styles.input} value={bestBuyForm.zip} onChange={(e) => setBestBuyForm((current) => ({ ...current, zip: e.target.value }))} placeholder="ZIP code" />
                      <button type="button" style={styles.buttonPrimary} onClick={() => syncBestBuyStock("search")}>Check Stock</button>
                    </div>
                    <div style={styles.row}>
                      <button type="button" style={styles.buttonSoft} onClick={() => submitSharedDataSuggestion({
                        suggestionType: SUGGESTION_TYPES.ADD_BEST_BUY_SKU,
                        targetTable: "retailer_products",
                        submittedData: { retailer: "Best Buy", bestBuySku: bestBuyForm.sku, productName: bestBuyForm.query, zipChecked: bestBuyForm.zip },
                        notes: "Best Buy SKU/watchlist suggestion from retailer stock layer.",
                      }, setError)}>Suggest Best Buy SKU</button>
                      <button type="button" style={styles.buttonSoft} onClick={() => setError("Best Buy alerts are not connected yet. Push/email delivery needs a backend before private beta users can receive alerts.")}>Create Alert</button>
                    </div>
                    {bestBuyMessage ? <p style={styles.tiny}>{bestBuyMessage}</p> : null}
                    {/mock|demo/i.test(String(bestBuySourceStatus)) ? (
                      <p style={styles.tiny}>Live Best Buy lookup is not connected yet. These rows are admin-only testing data.</p>
                    ) : null}
                    <details style={{ marginTop: "12px" }}>
                      <summary style={{ cursor: "pointer", fontWeight: 800 }}>Test Results</summary>
                      <div style={{ display: "grid", gap: "10px", marginTop: "12px" }}>
                        {bestBuyStockResults.slice(0, 3).map((item) => {
                          const displayStatus = getBestBuyDisplayStatus(item);
                          return (
                            <div key={`${item.bestBuySku}-${item.storeId || item.zipChecked || item.productName}`} style={styles.listCard}>
                              <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", alignItems: "start" }}>
                                <div>
                                  <strong>{item.productName}</strong>
                                  <p style={styles.tiny}>Best Buy SKU: {item.bestBuySku || "Unknown"}</p>
                                </div>
                                <div style={styles.row}>
                                  <span style={styles.badge}>{displayStatus}</span>
                                  <span style={styles.badge}>{/mock|demo/i.test(String(item.sourceStatus || item.sourceType || bestBuySourceStatus)) ? "Estimated" : item.sourceStatus || item.sourceType || "Unknown"}</span>
                                </div>
                              </div>
                              <div style={styles.row}>
                                <button type="button" style={styles.buttonSoft} onClick={() => setError("Best Buy alerts are not connected yet. Push/email delivery needs a backend before private beta users can receive alerts.")}>Create Alert</button>
                                <button type="button" style={styles.buttonSoft} onClick={() => submitSharedDataSuggestion({
                                  suggestionType: SUGGESTION_TYPES.ADD_BEST_BUY_SKU,
                                  targetTable: "retailer_products",
                                  submittedData: item,
                                  notes: "Best Buy SKU submitted for shared tracker review.",
                                }, setError)}>Suggest SKU</button>
                              </div>
                            </div>
                          );
                        })}
                        {bestBuyStockResults.length === 0 ? <p style={styles.empty}>No Best Buy stock rows yet. Live lookup is not connected for private beta.</p> : null}
                      </div>
                    </details>
                  </div>
                ) : null}

                <div style={styles.card}>
                  <h2 style={styles.sectionTitle}>Store List</h2>
                  {loading ? (
                    <ListSkeleton rows={4} variant="card" label="Loading stores" />
                  ) : filteredStores.length === 0 ? (
                    <p style={styles.empty}>No stores match those filters.</p>
                  ) : (
                    <div style={{ display: "grid", gap: "10px" }}>
                      {pagedFilteredStores.items.map((store) => {
                        const storeReports = reportsByStore[store.id] || [];
                        const statusBadges = getStoreStatusBadges(store, storeReports.length);
                        return (
                          <div key={store.id} className="scout-store-card compact-store-card" style={styles.storeChoiceCard} onClick={() => openStoreDetail(store.id)}>
                            <div className="scout-store-row" style={styles.storeRow}>
                              <div>
                                <strong>{store.nickname || store.name}</strong>
                                <p style={{ ...styles.tiny, margin: "4px 0 0" }}>{store.chain || store.retailer || "Retailer"} | {store.city || "Unknown area"} | {normalizeStoreRegion(store.region || "") || normalizeStateLabel(store.state)}</p>
                                <p style={{ ...styles.tiny, margin: "4px 0 0" }}>{store.address || "No address"}</p>
                                <p style={{ ...styles.tiny, margin: "4px 0 0" }}>{storeReports.length} report{storeReports.length === 1 ? "" : "s"} | Last updated: {formatStoreDate(store.lastUpdated || store.lastVerified || store.lastReportDate)}</p>
                                {renderStoreExpansionBadges(store, { compact: true })}
                                <div style={{ ...styles.row, marginTop: "8px" }}>
                                  {statusBadges.map((badge) => <span key={badge} style={styles.badge}>{badge}</span>)}
                                </div>
                              </div>
                              <div style={styles.storeRowActions}>
                                <button type="button" style={styles.iconButton} aria-label={store.favorite ? "Unfavorite store" : "Favorite store"} onClick={(event) => { event.stopPropagation(); toggleStoreFavorite(store.id); }}>
                                  {store.favorite ? "★" : "☆"}
                                </button>
                                <button type="button" style={styles.buttonSoft} onClick={(event) => { event.stopPropagation(); openStoreReport(store.id); }}>Report</button>
                                <button type="button" style={styles.buttonSoft} onClick={(event) => { event.stopPropagation(); openStoreDetail(store.id); }}>Open Store</button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <ScoutPagination
                    label="stores"
                    page={pagedFilteredStores.page}
                    pageCount={pagedFilteredStores.pageCount}
                    total={pagedFilteredStores.total}
                    onPageChange={setStorePage}
                  />
                </div>
              </>
            ) : null}

            {storeDirectoryView === "detail" && !selectedStore ? (
              <section style={styles.card} role="status">
                <h2 style={styles.sectionTitle}>{loading ? "Loading store details" : "Store unavailable"}</h2>
                <p style={styles.empty}>{loading ? "Checking the saved store directory." : "This store is not in the current directory. Browse stores to choose another location."}</p>
                {onReturnToReport ? <button type="button" style={styles.buttonSoft} onClick={onReturnToReport}>Return to report</button> : null}
                {!loading ? <button type="button" style={styles.buttonSoft} onClick={backToStoresLanding}>Browse stores</button> : null}
              </section>
            ) : null}

            {storeDirectoryView === "detail" && selectedStore ? (
              <>
                <div className="scout-store-record-header" style={styles.card}>
                  {onReturnToReport ? <button type="button" className="scout-store-action-secondary" style={styles.buttonSoft} onClick={onReturnToReport}>Return to report</button> : null}
                  <p className="scout-store-record-breadcrumb" style={styles.tiny}>Restocks &gt; Stores &gt; {selectedStore.chain || getStoreGroup(selectedStore)} &gt; {selectedStore.nickname || selectedStore.name}</p>
                  <div className="scout-store-record-heading" style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: "12px", flexWrap: "wrap" }}>
                    <div>
                      <h2 style={{ ...styles.sectionTitle, marginBottom: "6px" }}>{selectedStore.nickname || selectedStore.name}</h2>
                      {selectedStore.nickname ? <p style={{ margin: "0 0 6px 0", color: "var(--cmd-muted)" }}>{selectedStore.name}</p> : null}
                      <p style={{ margin: "0 0 6px 0", color: "var(--cmd-heading)", fontWeight: 800 }}>{selectedStore.chain || selectedStore.retailer || getStoreGroup(selectedStore)} | {selectedStore.city || "Unknown area"} | {normalizeStoreRegion(selectedStore.region || "") || normalizeStateLabel(selectedStore.state || homeStateName)}</p>
                      <p style={{ margin: 0, color: "var(--cmd-muted)" }}>{selectedStore.address || "No address"}</p>
                      <p style={{ margin: "4px 0 0 0", color: "var(--cmd-muted)" }}>{normalizeStateLabel(selectedStore.state || homeStateName)} {selectedStore.zipCode || selectedStore.zip ? `${selectedStore.zipCode || selectedStore.zip}` : ""} {selectedStore.phone ? `| ${selectedStore.phone}` : ""}</p>
                      {renderStoreExpansionBadges(selectedStore)}
                    </div>
                    <span style={styles.badge}>{selectedStore.favorite || selectedStore.watched ? "Watching" : `Shared ${getStoreDirectoryState(selectedStore.state)?.shortName || normalizeStateLabel(selectedStore.state)} store`}</span>
                  </div>
                  {normalizeStoreExpansionFields(selectedStore).familyFriendlyApproved || normalizeStoreExpansionFields(selectedStore).agreedToCommunityMotto ? (
                    <div className="store-expansion-mission-card">
                      {normalizeStoreExpansionFields(selectedStore).familyFriendlyApproved ? (
                        <div>
                          <strong>Family-Friendly Card Shop</strong>
                          <p>{FAMILY_FRIENDLY_SHOP_COPY}</p>
                        </div>
                      ) : null}
                      {normalizeStoreExpansionFields(selectedStore).agreedToCommunityMotto ? <p>{COMMUNITY_MOTTO_COPY}</p> : null}
                    </div>
                  ) : null}
                  <div className="scout-store-record-actions" style={styles.row}>
                    <button type="button" className="scout-store-action-primary" style={styles.buttonPrimary} onClick={() => openStoreReport(selectedStore.id)}>Submit Report</button>
                    <button type="button" className="scout-store-action-secondary" aria-pressed={Boolean(selectedStore.favorite || selectedStore.watched)} style={styles.buttonSoft} onClick={toggleSelectedStoreFavorite}>{selectedStore.favorite || selectedStore.watched ? "Unwatch" : "Watch / Favorite"}</button>

                    {selectedStore.address ? (
                      <a className="scout-store-action-secondary" style={styles.buttonSoft} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${selectedStore.name} ${selectedStore.address} ${selectedStore.city || ""} ${selectedStore.state || ""}`)}`} target="_blank" rel="noreferrer">Open Directions</a>
                    ) : null}
                    <button type="button" className="scout-store-action-secondary" style={styles.buttonSoft} onClick={() => {
                      setSelectedStoreId("");
                      setStoreDirectoryView("retailer");
                    }}>Back to Retailer</button>
                  </div>
                  <StoreObservationSummary
                    reports={visibleReports.filter((report) => String(getReportStoreId(report)) === String(selectedStore.id))}
                    now={scoutNow}
                    stockLabel={(report) => scoutStockStatusLabel(report.stockStatus || report.stock_status || report.reportStatus || report.report_status)}
                    onOpenReport={openReportDetails}
                  />
                  <details className="scout-store-facts"><summary>Store information</summary>
                  <div className="scout-store-record-metrics" style={styles.statsRow}>
                    <Metric label="Restock likelihood" value={selectedStore.restockConfidence || (selectedStore.carriesPokemon || selectedStore.carriesPokemonLikely || selectedStore.carriesTCG ? "Likely" : "Unknown")} />
                    <Metric label="Pokemon likelihood" value={selectedStore.pokemonStockLikelihood || selectedStore.pokemon_stock_likelihood || selectedStore.pokemonConfidenceLevel || selectedStore.pokemonConfidence || "Unknown"} />
                    <Metric label="Saved restock date" value={selectedStore.lastRestock || selectedStore.lastReportedStockDate || selectedStore.lastReportDate || reports[0]?.reportDate || "Unknown"} />
                    <Metric label="Store ID" value={selectedStore.retailerStoreId || selectedStore.retailer_store_id || selectedStore.storeNumber || selectedStore.store_number || "Unknown"} />
                  </div>
                    <button type="button" className="scout-store-action-secondary" style={styles.buttonSoft} onClick={() => submitSharedDataSuggestion({
                      suggestionType: SUGGESTION_TYPES.EDIT_STORE_DETAILS,
                      targetTable: "stores",
                      targetRecordId: selectedStore.id,
                      submittedData: { ...selectedStore, needsReview: true },
                      currentDataSnapshot: selectedStore,
                      notes: "Correction requested from Store Detail.",
                    }, setError)}>Suggest Correction</button>
                  </details>
                  {adminMode ? (
                    <details style={{ marginTop: "12px" }} open={isEditingStore}>
                      <summary style={{ ...styles.buttonSoft, cursor: "pointer", display: "inline-block" }} onClick={() => setIsEditingStore((current) => !current)}>Admin Edit Store Metadata</summary>
                      <form onSubmit={handleUpdateStore} style={{ ...styles.formGrid, marginTop: "12px" }}>
                        <input style={styles.input} value={editStoreForm.name} onChange={(e) => setEditStoreForm((current) => ({ ...current, name: e.target.value, storeName: e.target.value }))} placeholder="Store name" />
                        <input style={styles.input} value={editStoreForm.nickname} onChange={(e) => setEditStoreForm((current) => ({ ...current, nickname: e.target.value }))} placeholder="Nickname" />
                        <select style={styles.input} value={editStoreForm.chain || editStoreForm.retailer} onChange={(e) => setEditStoreForm((current) => ({ ...current, chain: e.target.value, retailer: e.target.value }))}>
                          <option value="">Retailer</option>
                          {STORE_RETAILERS.map((retailer) => <option key={retailer} value={retailer}>{retailer}</option>)}
                        </select>
                        {renderStoreExpansionAdminFields(editStoreForm, setEditStoreForm)}
                        <select style={styles.input} aria-label="State" value={editStoreForm.state} onChange={(e) => setEditStoreForm((current) => ({ ...current, state: e.target.value, region: defaultStoreRegionForState(e.target.value) || current.region }))}>
                          {STORE_DIRECTORY_STATES.map((state) => <option key={state.code} value={state.name}>{state.shortName}</option>)}
                        </select>
                        <select style={styles.input} value={editStoreForm.region} onChange={(e) => setEditStoreForm((current) => ({ ...current, region: e.target.value }))}>
                          {(storeRegionsForState(editStoreForm.state).length ? storeRegionsForState(editStoreForm.state) : [editStoreForm.region]).map((region) => <option key={region} value={region}>{region}</option>)}
                        </select>
                        <input style={styles.input} value={editStoreForm.city} onChange={(e) => setEditStoreForm((current) => ({ ...current, city: e.target.value }))} placeholder="City" />
                        <input style={styles.input} value={editStoreForm.address} onChange={(e) => setEditStoreForm((current) => ({ ...current, address: e.target.value }))} placeholder="Address" />
                        <input style={styles.input} value={editStoreForm.zipCode || editStoreForm.zip} onChange={(e) => setEditStoreForm((current) => ({ ...current, zip: e.target.value, zipCode: e.target.value }))} placeholder="ZIP code" />
                        <input style={styles.input} value={editStoreForm.phone} onChange={(e) => setEditStoreForm((current) => ({ ...current, phone: e.target.value }))} placeholder="Phone optional" />
                        <input style={styles.input} value={editStoreForm.storeNumber} onChange={(e) => setEditStoreForm((current) => ({ ...current, storeNumber: e.target.value }))} placeholder="Store number" />
                        <input style={styles.input} value={editStoreForm.retailerStoreId} onChange={(e) => setEditStoreForm((current) => ({ ...current, retailerStoreId: e.target.value }))} placeholder="Retailer store ID" />
                        <select style={styles.input} value={editStoreForm.pokemonStockLikelihood} onChange={(e) => setEditStoreForm((current) => ({ ...current, pokemonStockLikelihood: e.target.value }))}>
                          {POKEMON_STOCK_LIKELIHOOD_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                        </select>
                        <select style={styles.input} value={String(editStoreForm.active ?? true)} onChange={(e) => setEditStoreForm((current) => ({ ...current, active: e.target.value === "true" }))}>
                          <option value="true">Active</option>
                          <option value="false">Inactive / closed</option>
                        </select>
                        <input style={styles.input} value={editStoreForm.source} onChange={(e) => setEditStoreForm((current) => ({ ...current, source: e.target.value }))} placeholder="Source" />
                        <input style={styles.input} value={editStoreForm.sourceUrl} onChange={(e) => setEditStoreForm((current) => ({ ...current, sourceUrl: e.target.value }))} placeholder="Source URL" />
                        <select style={styles.input} value={editStoreForm.mergedIntoStoreId || ""} onChange={(e) => setEditStoreForm((current) => ({ ...current, mergedIntoStoreId: e.target.value, merged_into_store_id: e.target.value || null }))}>
                          <option value="">Not merged</option>
                          {stores.filter((store) => String(store.id) !== String(selectedStoreId)).map((store) => (
                            <option key={store.id} value={store.id}>Merge into: {store.nickname || store.name}</option>
                          ))}
                        </select>
                        <textarea style={styles.textarea} value={editStoreForm.notes} onChange={(e) => setEditStoreForm((current) => ({ ...current, notes: e.target.value }))} placeholder="Notes" />
                        <button type="submit" className="scout-store-action-primary" style={styles.buttonPrimary}>Save Store Metadata</button>
                      </form>
                    </details>
                  ) : null}
                </div>

                {selectedTrustedShopProfile ? (
                  <section className="scout-store-trust-profile-card" aria-label="Trusted Shop Profile">
                    <div className="scout-store-trust-hero">
                      <div>
                        <p className="section-kicker">Trusted Shop Profile</p>
                        <h2>{getStoreDisplayName(selectedTrustedShopProfile.store)}</h2>
                        <p>
                          {selectedTrustedShopProfile.trustBadge} with {selectedTrustedShopProfile.confidence.toLowerCase()} Restocks confidence,
                          {` ${selectedTrustedShopProfile.reportCount}`} report{selectedTrustedShopProfile.reportCount === 1 ? "" : "s"},
                          and {selectedTrustedShopProfile.proofCount} proof-backed signal{selectedTrustedShopProfile.proofCount === 1 ? "" : "s"}.
                        </p>
                      </div>
                      <div className="scout-store-trust-score">
                        <span>Trust score</span>
                        <strong>{selectedTrustedShopProfile.trustScore}</strong>
                        <small>{selectedTrustedShopProfile.demandLabel}</small>
                      </div>
                    </div>
                    <div className="scout-store-trust-grid">
                      <article>
                        <span>Trust status</span>
                        <strong>{selectedTrustedShopProfile.trustBadge}</strong>
                        <p>{selectedTrustedShopProfile.familyApproved ? "Family-friendly signal is approved or kid-supportive." : "Shared store profile; needs more family-safe confirmation."}</p>
                      </article>
                      <article>
                        <span>Report reliability</span>
                        <strong>{selectedTrustedShopProfile.confidence}</strong>
                        <p>{selectedTrustedShopProfile.verifiedCount} verified report{selectedTrustedShopProfile.verifiedCount === 1 ? "" : "s"} and {selectedTrustedShopProfile.proofCount} proof item{selectedTrustedShopProfile.proofCount === 1 ? "" : "s"}.</p>
                      </article>
                      <article>
                        <span>Shop activity</span>
                        <strong>{selectedTrustedShopProfile.activity}</strong>
                        <p>Last signal: {selectedTrustedShopProfile.lastReportLabel}.</p>
                      </article>
                    </div>
                    <div className="scout-store-trust-chip-row">
                      <span>{selectedTrustedShopProfile.eventFriendly ? "Event candidate" : "Event status unknown"}</span>
                      <span>{selectedTrustedShopProfile.donationPartner ? "Donation drop-off candidate" : "Donation status unknown"}</span>
                      <span>{selectedTrustedShopProfile.pricingFriendly ? "Fair-access signal" : "Pricing signal needed"}</span>
                      <span>{selectedTrustedShopProfile.localShop ? "Local shop" : "Retail location"}</span>
                    </div>
                    <div className="scout-store-activity-timeline">
                      <article>
                        <span>1</span>
                        <div>
                          <strong>Recent reports</strong>
                          <p>{selectedTrustedShopProfile.recentCount ? `${selectedTrustedShopProfile.recentCount} recent signal${selectedTrustedShopProfile.recentCount === 1 ? "" : "s"}` : "No recent signal yet"}</p>
                        </div>
                      </article>
                      <article>
                        <span>2</span>
                        <div>
                          <strong>Proof trail</strong>
                          <p>{selectedTrustedShopProfile.proofCount ? "Photos, evidence, or verified reports are helping this profile." : "Add photos or proof with the next restock report."}</p>
                        </div>
                      </article>
                      <article>
                        <span>3</span>
                        <div>
                          <strong>Next safe action</strong>
                          <p>Watch the shop, submit a current report, or suggest corrections before others rely on old intel.</p>
                        </div>
                      </article>
                    </div>
                    <div className="scout-store-trust-actions">
                      <button type="button" className="secondary-button" onClick={() => openStoreReport(selectedStore.id)}>Submit current report</button>
                      <button type="button" className="secondary-button" onClick={toggleSelectedStoreFavorite}>{selectedStore.favorite || selectedStore.watched ? "Watching" : "Watch this shop"}</button>
                    </div>
                  </section>
                ) : null}

                <div className="scout-store-record-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: "16px" }}>
                  <div className="scout-store-record-section scout-store-record-reports" style={styles.card}>
                    <h2 style={styles.sectionTitle}>Recent Reports</h2>
                    {visibleReports.length === 0 ? (
                      <div style={styles.calloutCard}>
                        <p style={{ ...styles.empty, padding: 0 }}>No store reports yet. Submit a report to help improve Restocks predictions.</p>
                        <button type="button" className="scout-store-action-primary" style={styles.buttonPrimary} onClick={() => openStoreReport(selectedStore.id)}>Submit First Report</button>
                      </div>
                    ) : (
                      visibleReports.slice(0, 6).map((report) => renderCompactReportCard(report, { compact: true }))
                    )}
                  </div>

                  <div className="scout-store-record-section scout-store-record-sightings" style={styles.card}>
                    <h2 style={styles.sectionTitle}>Tracked Products / Sightings</h2>
                    <p style={{ ...styles.empty, paddingTop: 0 }}>Track products seen at this store or add UPC/SKU details.</p>
                    <div className="scout-store-record-actions" style={styles.row}>
                      <button type="button" className="scout-store-action-primary" style={styles.buttonPrimary} onClick={() => { resetTrackedItemForm(); setTrackedProductsModalOpen(true); }}>Add Product Sighting</button>
                      <button type="button" className="scout-store-action-secondary" style={styles.buttonSoft} onClick={() => setError("Tracked items are shown below in this beta view.")}>View Tracked Items</button>
                    </div>
                    {items.length === 0 ? <p style={styles.empty}>No tracked Restocks items yet.</p> : null}
                    {items.slice(0, 5).map((item) => (
                      <div key={item.id} className="scout-tracked-item-card" style={styles.listCard}>
                        <strong>{item.name}</strong>
                        <p style={styles.tiny}>Item #: {item.retailerItemNumber || "Unknown"} | SKU: {item.sku || "Unknown"} | UPC: {item.upc || "Unknown"}</p>
                        <div className="scout-store-record-actions" style={styles.row}>
                          <span style={styles.badge}>{item.status}</span>
                          <button type="button" onClick={() => handleMarkItemInStock(item.id)} className="scout-store-action-secondary" style={styles.buttonSoft}>Mark In Stock</button>
                          <button type="button" onClick={() => startEditingTrackedItem(item)} className="scout-store-action-secondary" style={styles.buttonSoft}>Edit</button>
                          <button type="button" onClick={() => handleDeleteTrackedItem(item.id)} className="scout-store-action-danger" style={styles.buttonDanger}>Delete</button>
                          <OverflowMenu onEdit={() => startEditingTrackedItem(item)} onDelete={() => handleDeleteTrackedItem(item.id)} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="scout-store-record-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: "16px" }}>
                  <div className="scout-store-record-section scout-store-record-intelligence" style={styles.card}>
                    <h2 style={styles.sectionTitle}>Store Intelligence</h2>
                    {storeFact("Reported restock days", selectedStore.restockDays || selectedStore.stockDays)}
                    {storeFact("Common report days", getMostCommon(visibleReports.map((report) => dayName(report.reportDate || report.report_date)))[0])}
                    {storeFact("Truck days", selectedStore.truckDays || selectedStore.truckDay)}
                    {storeFact("Purchase limits", selectedStore.purchaseLimits || selectedStore.limitPolicy)}
                    {storeFact("Last verified", selectedStore.lastVerifiedDate || selectedStore.lastVerified)}
                    {countMissingStoreFacts(selectedStore) ? <p style={styles.tiny}>{countMissingStoreFacts(selectedStore)} store fact{countMissingStoreFacts(selectedStore) === 1 ? " is" : "s are"} not recorded yet. Know this store? Use "Suggest store details" below to help fill them in.</p> : null}
                    {selectedStore.stockNotes || selectedStore.userTips || selectedStore.notes ? <p style={styles.tiny}>Notes: {selectedStore.stockNotes || selectedStore.userTips || selectedStore.notes}</p> : null}
                    <div className="scout-store-record-actions" style={styles.row}>
                      <button type="button" className="scout-store-action-secondary" style={styles.buttonSoft} onClick={() => submitSharedDataSuggestion({
                        suggestionType: SUGGESTION_TYPES.SUGGEST_RESTOCK_PATTERN,
                        targetTable: "store_intelligence",
                        targetRecordId: selectedStore.id,
                        submittedData: { storeName: selectedStore.name, restockDays: selectedStore.restockDays || "", restockWindow: selectedStore.restockWindow || "" },
                        currentDataSnapshot: selectedStore,
                        notes: "User suggested restock pattern review.",
                      }, setError)}>Suggest Restock Pattern</button>
                      <button type="button" className="scout-store-action-secondary" style={styles.buttonSoft} onClick={() => submitSharedDataSuggestion({
                        suggestionType: SUGGESTION_TYPES.SUGGEST_PURCHASE_LIMIT,
                        targetTable: "store_intelligence",
                        targetRecordId: selectedStore.id,
                        submittedData: { storeName: selectedStore.name, purchaseLimits: selectedStore.purchaseLimits || selectedStore.limitPolicy || "" },
                        currentDataSnapshot: selectedStore,
                        notes: "User suggested purchase limit review.",
                      }, setError)}>Suggest Purchase Limit</button>
                    </div>
                  </div>
                  <div className="scout-store-record-section scout-store-record-corrections" style={styles.card}>
                    <h2 style={styles.sectionTitle}>Corrections</h2>
                    <p style={{ ...styles.empty, paddingTop: 0 }}>Missing info? Suggest edits, flag duplicates, or update store details.</p>
                    <button type="button" className="scout-store-action-secondary" style={styles.buttonSoft} onClick={() => submitSharedDataSuggestion({
                      suggestionType: SUGGESTION_TYPES.EDIT_STORE_DETAILS,
                      targetTable: "stores",
                      targetRecordId: selectedStore.id,
                      submittedData: { ...selectedStore, needsReview: true },
                      currentDataSnapshot: selectedStore,
                      notes: "User suggested a store correction.",
                    }, setError)}>Suggest Correction</button>
                    <button type="button" className="scout-store-action-secondary" style={styles.buttonSoft} onClick={() => submitSharedDataSuggestion({
                      suggestionType: SUGGESTION_TYPES.FLAG_DUPLICATE_STORE,
                      targetTable: "stores",
                      targetRecordId: selectedStore.id,
                      submittedData: { storeName: selectedStore.name, address: selectedStore.address, city: selectedStore.city },
                      currentDataSnapshot: selectedStore,
                      notes: "User flagged possible duplicate store.",
                    }, setError)}>Flag Duplicate</button>
                    <button type="button" className="scout-store-action-secondary" style={styles.buttonSoft} onClick={() => submitSharedDataSuggestion({
                      suggestionType: SUGGESTION_TYPES.REPORT_CLOSED_STORE,
                      targetTable: "stores",
                      targetRecordId: selectedStore.id,
                      submittedData: { storeName: selectedStore.name, address: selectedStore.address, city: selectedStore.city, active: false },
                      currentDataSnapshot: selectedStore,
                      notes: "User reported this store may be closed.",
                    }, setError)}>Report Closed Store</button>
                    <button type="button" className="scout-store-action-secondary" style={styles.buttonSoft} onClick={() => submitSharedDataSuggestion({
                      suggestionType: SUGGESTION_TYPES.SUGGEST_POKEMON_STOCK_LIKELIHOOD,
                      targetTable: "stores",
                      targetRecordId: selectedStore.id,
                      submittedData: {
                        storeName: selectedStore.name,
                        currentLikelihood: selectedStore.pokemonStockLikelihood || selectedStore.pokemon_stock_likelihood || selectedStore.pokemonConfidence || "unknown",
                      },
                      currentDataSnapshot: selectedStore,
                      notes: "User suggested Pokemon stock likelihood review.",
                    }, setError)}>Suggest Stock Likelihood</button>
                  </div>
                </div>

                <div className="scout-store-record-section scout-store-record-history" style={styles.card}>
                  <h2 style={styles.sectionTitle}>Store History</h2>
                  {visibleReports.length === 0 ? <p style={styles.empty}>No history yet. Reports, corrections, and restock confirmations will appear here.</p> : null}
                  {visibleReports.slice(0, 8).map((report) => renderCompactReportCard(report, { compact: true }))}
                </div>
              </>
            ) : null}
          </div>
        ) : null}

        {selectedReportTarget ? (
          <div className="location-modal-backdrop scout-sheet-backdrop" role="presentation" onClick={() => dismissReportDetails()}>
            <section ref={reportDetailsRef} inert={Boolean(deleteReportTarget)} aria-hidden={deleteReportTarget ? true : undefined} className="location-modal scout-report-detail-sheet" role="dialog" aria-modal="true" aria-labelledby="scout-page-report-detail-title" onClick={(event) => event.stopPropagation()}>
              <div className="modal-title-row modal-sticky-header">
                <div>
                  <p>Restock report</p>
                  <h2 id="scout-page-report-detail-title">{getReportStore(selectedReportTarget).nickname || getReportStore(selectedReportTarget).name || "Store not selected"}</h2>
                </div>
                <button type="button" className="modal-close-button" aria-label="Close report details" onClick={() => dismissReportDetails()}>X</button>
              </div>
              <div className="scout-report-detail-body">
                <RestockReportDetails
                  preferenceScope={preferenceScope} relatedReports={restockHistory} getStore={getReportStore}
                  key={selectedReportTarget.id || selectedReportTarget.reportId}
                  report={selectedReportTarget}
                  store={getReportStore(selectedReportTarget)}
                  items={normalizeReportItemsForForm(selectedReportTarget)}
                  photos={getScoutReportPhotoUrls(selectedReportTarget)}
                  stockLabel={scoutStockStatusLabel(selectedReportTarget.stockStatus || selectedReportTarget.stock_status) || restockReportStockLabel(selectedReportTarget)}
                  stockGroup={restockReportStockGroup(selectedReportTarget)}
                  observedLabel={restockReportObservedLabel(selectedReportTarget, scoutNow)}
                  trustLabel={restockReportTrustLabel(selectedReportTarget, Boolean(getScoutReportPhotoUrls(selectedReportTarget).length))}
                  sourceLabel={scoutSourceTypeLabel(selectedReportTarget.sourceType || selectedReportTarget.source_type)}
                  visibilityLabel={selectedReportTarget.visibility ? scoutVisibilityLabel(selectedReportTarget.visibility) : "Sharing preference not added"}
                  money={money}
                />
              </div>
              <div className="location-modal-actions modal-sticky-footer">
                {reportDetailsStore && typeof onQuickReport === "function" ? (
                  <button type="button" className="scout-report-new-visit" onClick={() => {
                    reportDetailsHandoffRef.current = true;
                    dismissReportDetails(() => openStoreReport(reportDetailsStore.id));
                  }}>Report a new visit</button>
                ) : null}
                {(ownsScoutReport(selectedReportTarget) || adminMode) ? (
                  <button type="button" className="secondary-button" onClick={() => {
                    reportDetailsHandoffRef.current = true;
                    dismissReportDetails(() => startEditingReport(selectedReportTarget));
                  }}>{adminMode ? "Edit details" : "Add details"}</button>
                ) : null}
                {typeof onFlagReport === "function" && !ownsScoutReport(selectedReportTarget) ? (
                  <button type="button" className="secondary-button" onClick={() => {
                    const target = selectedReportTarget;
                    dismissReportDetails(() => onFlagReport(target));
                  }}>Report</button>
                ) : null}
                {canBlockReporter(selectedReportTarget) ? (
                  <button type="button" className="secondary-button" onClick={() => {
                    if (blockReporter(selectedReportTarget)) dismissReportDetails();
                  }}>Block reporter</button>
                ) : null}
                {adminMode ? <button type="button" className="delete-button" onClick={(event) => {
                  deleteReportOpenerRef.current = event.currentTarget;
                  setDeleteReportTarget(selectedReportTarget);
                }}>Delete</button> : null}
                <button type="button" className="secondary-button" onClick={() => dismissReportDetails()}>Close</button>
              </div>
            </section>
          </div>
        ) : null}
        {deleteReportTarget ? (
          <ScoutDeleteReportDialog
            returnFocusRef={deleteReportOpenerRef}
            storeName={getReportStore(deleteReportTarget).nickname || getReportStore(deleteReportTarget).name || "the selected store"}
            onCancel={() => setDeleteReportTarget(null)}
            onConfirm={() => {
              handleDeleteReport(deleteReportTarget.id || deleteReportTarget.reportId || deleteReportTarget.report_id);
              setDeleteReportTarget(null);
              dismissReportDetails();
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

