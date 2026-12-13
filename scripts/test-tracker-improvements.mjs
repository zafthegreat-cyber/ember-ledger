// Tests for the improvement-tracker items finished on Nov 29 2026 and later
// (docs/APP_IMPROVEMENTS_100_2026_10_25.md). One describe block per item number.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

import { calmScrollOptions, installReducedMotionScroll, prefersReducedMotion } from "../src/utils/reducedMotionScroll.mjs";
import { readDismissedSyncNotice, rememberDismissedSyncNotice, syncNoticeKey } from "../src/features/persistence/syncNoticeDismissal.mjs";
import { describeRedactions, publicSafeText, redactPrivateDetails } from "../src/utils/privateDetailRedaction.mjs";
import { publicTidepoolPostSummary } from "../src/utils/tidepoolCommunity.js";
import { buildPublicCommunityProfile } from "../src/utils/communityProfile.js";
import { deviceStorageStatus, estimateDeviceStorage, worseStorageStatus, storageQuotaStatus } from "../src/utils/storageQuota.js";
import { applyBarcodeLookup, chooseBarcodeProduct, tallyBarcode, uniqueBarcodeCandidates } from "../src/utils/scannerExtras.mjs";
import { catalogPrintingChoice, catalogVariantIdForPrinting, wantsSpanSeveralPrintings } from "../src/utils/cardPrintings.mjs";
import { UNSAVED_FORM_PROMPT, quickAddHasDraft, scannedRowsToSave, warnBeforeUnload } from "../src/utils/unsavedDraft.mjs";
import { addDestinationNote } from "../src/utils/addDestination.mjs";
import { createRestockDetailsHistory } from "../src/utils/restockDetailsHistory.mjs";
import { SET_PROGRESS_RULE, buildCollectionSetRows } from "../src/utils/collectionSets.mjs";
import { collectionExportRows, collectionRowsCsv, exportDay } from "../src/utils/collectionNext.mjs";
import { PARENT_CONTROLS, PARENT_CONTROL_STATUS, parentControlsByStatus } from "../src/utils/parentControls.mjs";
import { moderatorReportPreview } from "../src/utils/privateDetailRedaction.mjs";
import { detectTidepoolSafetyReviewReason, unsafeCommunityLink } from "../src/utils/tidepoolCommunity.js";
import { DONOR_NAME_NOTE, SPARK_CONTACT_CONSENT, SPONSOR_CONTACT_CONSENT, contactConsentMatches } from "../src/utils/contactConsent.mjs";
import { COMMUNITY_TRUST_BADGES, trustBadgeReviewNote } from "../src/utils/communityProfile.js";
import { sparkGiftProgress, sparkRequestProgress } from "../src/utils/sparkProgress.mjs";
import { inventoryStatusStep, isReturnedToSeller, linkedQuantityProblem, lotSplitTotalLine, profitCostNotice, unitsLeftOnSale } from "../src/utils/sellNotices.mjs";
import { inventoryStockLabel } from "../src/utils/inventoryBrowse.mjs";
import { INVENTORY_STATUSES } from "../src/features/flipScout/constants.js";
import { returnSaleContext } from "../src/features/manualLifecycles/returnLedger.js";
import { tradeConditionKey, tradeLanguageKey, tradeMismatchNotice } from "../src/utils/tradeValueUtils.js";
import { activeOrderFilterLabel, keepSelectedVisible } from "../src/features/purchaseReceiving/orderBrowser.js";
import { ALERT_DELIVERY_NOTE, RESTOCK_LABEL_MEANINGS, formVisitTime, quantityBand, recentStoreReportNote, reportShareChecks, reportTimeLabel, staleVisitNote } from "../src/utils/restockNotices.mjs";
import { privateDetailList } from "../src/utils/privateDetailRedaction.mjs";
import { RETAILER_DROP_SOURCE_LABELS } from "../src/utils/retailerDropSources.mjs";
import { fetchMarketSourceQuotes } from "../src/services/liveMarketSources.mjs";
import { retryGuidance } from "../src/utils/retryGuidance.mjs";
import { ebayBrowseState, integrationState, soldPricesState } from "../src/features/ownerCenter/integrationStatus.mjs";
import { createSetCatalogLoader } from "../src/services/setCatalogLoader.mjs";
import { catalogClientFiltersActive, catalogCountWords, catalogPickerQueryKey, catalogResultCount, catalogRowFitsLanguageChoice, catalogRowIsOtherGame, catalogSearchModeFor } from "../src/utils/catalogSearchConsistency.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

function fakeWindow(reduce) {
  const calls = [];
  class Element {}
  Element.prototype.scrollIntoView = function scrollIntoView(options) { calls.push(["scrollIntoView", options]); };
  Element.prototype.scrollTo = function scrollTo(options) { calls.push(["element.scrollTo", options]); };
  const win = {
    Element,
    state: { reduce },
    matchMedia: (query) => ({ matches: query === "(prefers-reduced-motion: reduce)" && win.state.reduce }),
    scrollTo(options) { calls.push(["scrollTo", options]); },
    scrollBy(options) { calls.push(["scrollBy", options]); },
  };
  return { win, calls };
}

describe("#87 reduced motion: smooth scrolling", () => {
  it("turns smooth into an instant jump only when the device asks for less motion", () => {
    const { win } = fakeWindow(true);
    assert.equal(prefersReducedMotion(win), true);
    assert.deepEqual(calmScrollOptions({ behavior: "smooth", block: "start" }, win), { behavior: "auto", block: "start" });
    assert.deepEqual(calmScrollOptions({ behavior: "instant" }, win), { behavior: "instant" });
    assert.equal(calmScrollOptions(true, win), true, "the old boolean form of scrollIntoView is left alone");
    win.state.reduce = false;
    assert.deepEqual(calmScrollOptions({ behavior: "smooth" }, win), { behavior: "smooth" });
  });

  it("wraps window and element scroll calls once and reads the setting at call time", () => {
    const { win, calls } = fakeWindow(true);
    assert.equal(installReducedMotionScroll(win), true);
    assert.equal(installReducedMotionScroll(win), false, "a second install does nothing");
    const element = new win.Element();
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    win.scrollTo({ top: 0, behavior: "smooth" });
    win.scrollBy({ top: 10, behavior: "smooth" });
    element.scrollTo({ top: 5, behavior: "smooth" });
    win.state.reduce = false;
    element.scrollIntoView({ behavior: "smooth" });
    assert.deepEqual(calls, [
      ["scrollIntoView", { behavior: "auto", block: "center" }],
      ["scrollTo", { top: 0, behavior: "auto" }],
      ["scrollBy", { top: 10, behavior: "auto" }],
      ["element.scrollTo", { top: 5, behavior: "auto" }],
      ["scrollIntoView", { behavior: "smooth" }],
    ]);
  });

  it("is installed at start-up, and CSS still stops animations for the same setting", () => {
    assert.match(read("src/main.jsx"), /installReducedMotionScroll\(\);/);
    assert.match(read("src/styles/brand-refresh.css"), /prefers-reduced-motion:\s*reduce\)[^}]*animation:\s*none !important;\s*transition:\s*none !important/);
  });
});

function memoryStorage() {
  const map = new Map();
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

describe("#72 dismissed sync notice stays dismissed for the same unchanged conflict", () => {
  it("keys by account, kind, revision and the sorted conflict list", () => {
    const a = syncNoticeKey({ ownerId: "u1", kind: "CONFLICT", revision: 7, conflicts: ["b", "a"] });
    assert.equal(a, syncNoticeKey({ ownerId: "u1", kind: "CONFLICT", revision: 7, conflicts: ["a", "b"] }), "order of conflicts does not matter");
    assert.notEqual(a, syncNoticeKey({ ownerId: "u1", kind: "CONFLICT", revision: 8, conflicts: ["a", "b"] }), "a new revision shows it again");
    assert.notEqual(a, syncNoticeKey({ ownerId: "u1", kind: "CONFLICT", revision: 7, conflicts: ["a"] }), "a different conflict shows it again");
    assert.notEqual(a, syncNoticeKey({ ownerId: "u2", kind: "CONFLICT", revision: 7, conflicts: ["a", "b"] }), "another account shows it again");
  });

  it("remembers the dismissal per account in session storage and never throws", () => {
    const store = memoryStorage();
    const key = syncNoticeKey({ ownerId: "u1", kind: "CONFLICT", revision: 7, conflicts: ["a"] });
    assert.equal(readDismissedSyncNotice("u1", store), null);
    assert.equal(rememberDismissedSyncNotice("u1", key, store), true);
    assert.equal(readDismissedSyncNotice("u1", store), key, "a reload in the same tab reads it back");
    assert.equal(readDismissedSyncNotice("u2", store), null, "other accounts are not affected");
    assert.deepEqual([...store.map.keys()], ["code3-sync-notice-dismissed:u1"], "only the notice key is written, no record data");
    const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
    assert.equal(readDismissedSyncNotice("u1", broken), null);
    assert.equal(rememberDismissedSyncNotice("u1", key, broken), false);
    assert.equal(rememberDismissedSyncNotice("", key, store), false, "no account, nothing saved");
  });

  it("the notice reads and writes through the helper", () => {
    const source = read("src/features/persistence/WorkspaceSyncNotice.jsx");
    assert.match(source, /useState\(\(\) => readDismissedSyncNotice\(ownerId\)\)/);
    assert.match(source, /rememberDismissedSyncNotice\(ownerId, noticeKey\)/);
  });
});

describe("#91 deploy readiness checks the production API routes", () => {
  it("CI and the deploy-readiness script both run the API route check", () => {
    assert.match(read(".github/workflows/ci.yml"), /node --no-warnings scripts\/test-vercel-packaging\.mjs/);
    const readiness = read("scripts/deploy-readiness.cjs");
    const routeCheck = readiness.indexOf("test-vercel-packaging.mjs");
    assert.ok(routeCheck > 0, "deploy readiness runs the route check");
    assert.ok(routeCheck < readiness.indexOf('runNpm("build")'), "before the build, so a missing route stops the candidate early");
  });
});

function sourceFiles(dir, out = []) {
  const root = new URL(`../${dir}/`, import.meta.url);
  for (const entry of readdirSync(root)) {
    if (entry === "node_modules" || entry === "dist") continue;
    const rel = `${dir}/${entry}`;
    const stats = statSync(new URL(`../${rel}`, import.meta.url));
    if (stats.isDirectory()) sourceFiles(rel, out);
    else if (/\.(?:[cm]?js|ts)$/.test(entry)) out.push(rel);
  }
  return out;
}

describe("#92 configuration checks print names and status, never secret values", () => {
  it("the launch-config check returns only booleans and the public origin", async () => {
    const { validateLaunchConfig } = await import("../scripts/check-launch-config.mjs");
    const anon = `x.${Buffer.from(JSON.stringify({ role: "anon", ref: "gxsfququorfczvhrkudl" })).toString("base64url")}.y`;
    const result = validateLaunchConfig({ VITE_SUPABASE_URL: "https://gxsfququorfczvhrkudl.supabase.co", VITE_SUPABASE_ANON_KEY: anon });
    assert.ok(!JSON.stringify(result).includes(anon), "the key itself is never echoed");
    assert.throws(() => validateLaunchConfig({ VITE_SUPABASE_URL: "https://gxsfququorfczvhrkudl.supabase.co", VITE_SUPABASE_ANON_KEY: anon, VITE_STRIPE_SECRET_KEY: "sk_live_example_value" }),
      (error) => /VITE_STRIPE_SECRET_KEY/.test(error.message) && !error.message.includes("sk_live_example_value"));
  });

  it("no script, server or build file interpolates a secret-looking environment value into output", () => {
    const secretName = /(KEY|SECRET|TOKEN|PASSWORD|DB_URL|DATABASE_URL|DSN|WEBHOOK)/;
    const files = [...sourceFiles("scripts"), ...sourceFiles("backend/src"), ...sourceFiles("api"), "vite.config.js"].filter((f) => !/scripts\/test-/.test(f));
    const leaks = [];
    for (const file of files) {
      const text = read(file);
      for (const match of text.matchAll(/\$\{\s*process\.env\.([A-Z0-9_]+)\s*\}/g)) if (secretName.test(match[1])) leaks.push(`${file}: ${match[0]}`);
      for (const match of text.matchAll(/console\.(?:log|info|warn|error)\(\s*process\.env\.([A-Z0-9_]+)\s*\)/g)) if (secretName.test(match[1])) leaks.push(`${file}: ${match[0]}`);
    }
    assert.deepEqual(leaks, []);
  });
});

describe("#62 community previews leave out private child, household and contact details", () => {
  it("hides emails, phone numbers, street addresses and app usernames", () => {
    const result = redactPrivateDetails("Text me at (757) 555-0142 or mom.trades@example.com, pick up at 1234 Oak Hill Dr Apt 5, snap: jake_2014");
    assert.equal(result.text, "Text me at [phone removed] or [email removed], pick up at [address removed], snap [contact removed]");
    assert.deepEqual(result.removed, ["email", "phone", "address", "contact"]);
  });

  it("hides a child's name, school and birth date but keeps ordinary words", () => {
    assert.equal(publicSafeText("My son Jake goes to Lakeside Elementary and his birthday is March 4, 2016."),
      "My son [name removed] goes to [school removed] and his birthday is [date removed].");
    assert.equal(publicSafeText("my daughter and I opened packs"), "my daughter and I opened packs", "no name, nothing removed");
    assert.equal(publicSafeText("Join the Discord server for the league"), "Join the Discord server for the league", "a platform name alone is fine");
    assert.equal(publicSafeText("Charizard 4/102 and a 151 ETB at Target"), "Charizard 4/102 and a 151 ETB at Target", "card numbers and store names stay");
  });

  it("the public post summary uses the cleaned title and body and lists what it hid", () => {
    const summary = publicTidepoolPostSummary({ postId: "p1", title: "Trade night, call 757-555-0142", body: "Bring binders. My daughter Emma will be there.", status: "Published" });
    assert.equal(summary.title, "Trade night, call [phone removed]");
    assert.equal(summary.bodyPreview, "Bring binders. My daughter [name removed] will be there.");
    assert.deepEqual(summary.hiddenDetails.sort(), ["child-name", "phone"]);
    assert.match(describeRedactions(summary.hiddenDetails), /^Others won't see a child's name and a phone number\./);
    assert.equal(describeRedactions([]), "");
  });

  it("a public bio is cleaned, and the community screen and comments use the cleaned text", () => {
    const profile = buildPublicCommunityProfile({ publicUsername: "trainer", publicBio: "Collector dad. Email ash@example.com" });
    assert.equal(profile.publicBio, "Collector dad. Email [email removed]");
    const screen = read("src/features/deferredViews/CommunityContent.jsx");
    assert.match(screen, /<h3>\{publicSummary\.title \|\| postCategory\}<\/h3>/);
    assert.match(screen, /publicSafeText\(comment\.body\)/);
    assert.match(screen, /publicSafeText\(reply\.body\)/);
    assert.match(screen, /publicSafeText\(\[post\.storeReference, post\.productReference\]/);
  });
});

describe("#74 storage guidance before a large save fails", () => {
  it("warns at 75% and 90% of the whole device allowance, with the backup path", () => {
    const MB = 1024 * 1024;
    assert.equal(deviceStorageStatus({ usage: 50 * MB, quota: 100 * MB }).level, "ok");
    const warn = deviceStorageStatus({ usage: 80 * MB, quota: 100 * MB });
    assert.equal(warn.level, "warn");
    assert.match(warn.message, /Settings > Backup/);
    const critical = deviceStorageStatus({ usage: 95 * MB, quota: 100 * MB });
    assert.equal(critical.level, "critical");
    assert.match(critical.message, /about 5\.0 MB left/);
    assert.match(critical.message, /photos/);
    assert.equal(deviceStorageStatus({}).level, "ok", "no estimate, no guess");
    assert.equal(deviceStorageStatus({ usage: 5, quota: 0 }).level, "ok");
  });

  it("the quick 5 MB copy no longer hides a full device: the more urgent status wins", () => {
    const quick = storageQuotaStatus({ length: 0, key: () => null, getItem: () => "" }, 5 * 1024 * 1024, { durableStore: true });
    assert.equal(quick.level, "ok");
    const device = deviceStorageStatus({ usage: 95, quota: 100 });
    assert.equal(worseStorageStatus(quick, device), device);
    assert.equal(worseStorageStatus(device, quick), device);
    assert.equal(worseStorageStatus(null, null).level, "ok");
  });

  it("reads the browser estimate when there is one and never throws", async () => {
    assert.deepEqual(await estimateDeviceStorage({ storage: { estimate: async () => ({ usage: 1, quota: 2, usageDetails: {} }) } }), { usage: 1, quota: 2 });
    assert.equal(await estimateDeviceStorage({}), null);
    assert.equal(await estimateDeviceStorage({ storage: { estimate: async () => { throw new Error("blocked"); } } }), null);
  });

  it("the price cache skips a refused write instead of throwing inside an effect", () => {
    // The service imports extensionless app modules, so its source is checked here.
    assert.match(read("src/services/priceCacheService.js"), /export function savePriceCache\(cache\) \{\s*try \{[\s\S]*?return true;\s*\} catch \{\s*return false;/);
    assert.match(read("src/App.jsx"), /worseStorageStatus\(quickCopy, deviceStorageStatus\(estimate\)\)/);
  });
});

describe("#29 a shared barcode or a card with several printings asks which one", () => {
  const describeProduct = (product) => ({ itemName: product.name, marketValue: product.price || "", detail: product.setName || "" });
  const etb = { id: "p1", name: "Elite Trainer Box", setName: "Surging Sparks", price: 49 };
  const etbCenter = { id: "p2", name: "Elite Trainer Box (Pokemon Center)", setName: "Surging Sparks", price: 89 };

  it("one match is found; none is missing; two or more wait for a pick and carry no product", () => {
    const row = tallyBarcode([], { code: "0820650" })[0];
    assert.equal(applyBarcodeLookup(row, [], describeProduct).status, "missing");
    const found = applyBarcodeLookup(row, [etb, { ...etb }], describeProduct);
    assert.equal(found.status, "found");
    assert.equal(found.product.id, "p1");
    const choose = applyBarcodeLookup(row, [etb, etbCenter], describeProduct);
    assert.equal(choose.status, "choose");
    assert.equal(choose.product, null);
    assert.deepEqual(choose.choices.map((choice) => [choice.id, choice.itemName, choice.marketValue]), [["p1", "Elite Trainer Box", 49], ["p2", "Elite Trainer Box (Pokemon Center)", 89]]);
    assert.deepEqual(uniqueBarcodeCandidates([etb, null, etb, etbCenter]).map((product) => product.id), ["p1", "p2"]);
  });

  it("picking a product settles only that row and keeps its count", () => {
    let batch = tallyBarcode([], { code: "A" });
    batch = tallyBarcode(batch, { code: "A" });
    batch = tallyBarcode(batch, { code: "B" });
    batch = batch.map((row) => (row.code === "A" ? applyBarcodeLookup(row, [etb, etbCenter], describeProduct) : applyBarcodeLookup(row, [etb], describeProduct)));
    const picked = chooseBarcodeProduct(batch, "A", "p2");
    const rowA = picked.find((row) => row.code === "A");
    assert.equal(rowA.status, "found");
    assert.equal(rowA.product.id, "p2");
    assert.equal(rowA.count, 2);
    assert.equal(picked.find((row) => row.code === "B").product.id, "p1");
    assert.deepEqual(chooseBarcodeProduct(batch, "A", "nope"), batch, "an unknown pick changes nothing");
  });

  it("the batch saves only settled rows and the lookup keeps every match", () => {
    const app = read("src/App.jsx");
    assert.ok(app.includes('const ready = scanBatch.filter((row) => row.status === "found" && row.product);'));
    assert.ok(app.includes("uniqueBarcodeCandidates((result.rows || []).map(mapCatalog).filter("));
    assert.ok(!app.includes("findCatalogProductsByBarcode(catalogProducts, code)[0]"));
    const batchUi = read("src/features/scanner/ScannerExtras.jsx");
    assert.ok(batchUi.includes("Which product is this?"));
    assert.match(batchUi, /won't be saved/);
  });

  it("a card with two or more printings asks; one printing (spelled two ways) does not", () => {
    const two = catalogPrintingChoice({ isCard: true, variants: [{ id: "v1", variantName: "Normal" }, { id: "v2", variantName: "reverseHolofoil" }] });
    assert.equal(two.ask, true);
    assert.deepEqual(two.names, ["Normal", "Reverse Holo"]);
    assert.equal(catalogPrintingChoice({ isCard: true, variants: [{ id: "a", variantName: "Holofoil" }], names: ["holofoil"] }).ask, false);
    assert.equal(catalogPrintingChoice({ isCard: false, variants: [{ variantName: "Normal" }, { variantName: "Holo" }] }).ask, false, "sealed products are not asked");
    assert.equal(catalogVariantIdForPrinting(two.ids, "Reverse Holo · Staff stamp"), "v2");
    assert.equal(catalogVariantIdForPrinting(two.ids, "Galaxy holo"), "");
  });

  it("the add form cannot be saved until a printing is picked, and the pick is shown up front", () => {
    const app = read("src/App.jsx");
    assert.ok(app.includes('form.printingChoiceNeeded && printingMatters && !String(form.variant || "").trim()'));
    assert.match(app, /id: "printing",\s*step: "item"/);
    assert.ok(app.includes('variant: printing.ask ? "" : defaultVariant?.variantName'));
    const add = read("src/features/deferredViews/MultiDestinationContent.jsx");
    assert.match(add, /data-validation-field="printing"/);
    assert.match(add, /addFlowIsCard && !quickSave && !printingAsked/);
  });

  it("Mark owned on a set row asks which printing when the wants name more than one", () => {
    assert.equal(wantsSpanSeveralPrintings([{ variant: "Normal" }, { variant: "normal" }]), false);
    assert.equal(wantsSpanSeveralPrintings([{ variant: "Normal" }, { variant: "Reverse Holofoil" }]), true);
    assert.match(read("src/features/deferredViews/VaultWorkspaceContent.jsx"), /if \(wantsSpanSeveralPrintings\(row\.wishlistRecords\)\) \{\s*setSelectedVaultCardGroupKey\(row\.key\);/);
  });
});

describe("#69 switching collection or account leaves no private drafts or selections behind", () => {
  class SessionStore {
    constructor(entries = {}) { this.map = new Map(Object.entries(entries)); }
    get length() { return this.map.size; }
    key(index) { return [...this.map.keys()][index] ?? null; }
    getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
    setItem(key, value) { this.map.set(key, String(value)); }
    removeItem(key) { this.map.delete(key); }
  }

  it("the buy-offer draft is an account-owned tab draft, archived like the other workflow drafts", async () => {
    const { BACKUP_SOURCE_REGISTRY } = await import("../src/features/backup/backupSourceRegistry.js");
    const drafts = BACKUP_SOURCE_REGISTRY.find((source) => source.sourceId === "workflow-drafts");
    assert.ok(drafts.storageKeys.includes("code3.buy-offer-draft.v1"));
    assert.ok(read("src/features/flipScout/screens/BuyOfferScreen.jsx").includes('const DRAFT_KEY = "code3.buy-offer-draft.v1";'));
    const { hasSessionDrafts } = await import("../src/features/persistence/workspaceSessionBinding.js");
    assert.equal(hasSessionDrafts(new SessionStore({ "code3.buy-offer-draft.v1": "{\"version\":1,\"form\":{}}" })), true);
    assert.equal(hasSessionDrafts(new SessionStore({ "sb-auth-token": "x" })), false);
  });

  it("switching, creating or joining a collection closes the last one's open records and drafts", () => {
    const app = read("src/App.jsx");
    const start = app.indexOf("function clearWorkspaceScopedSelections()");
    const body = app.slice(start, app.indexOf("function changeActiveWorkspace", start));
    for (const setter of ["setSelectedVaultDetailId(\"\")", "setSelectedForgeDetailId(\"\")", "setSelectedReceiptId(\"\")", "setSelectedListingId(\"\")", "setReceiptScanDraft(null)", "setBulkImportText(\"\")", "setVaultSearch(\"\")", "setInventorySearch(\"\")", "setScanBatch([])"]) {
      assert.ok(body.includes(setter), `clears ${setter}`);
    }
    const switchBody = app.slice(app.indexOf("function changeActiveWorkspace"), app.indexOf("async function createWorkspace"));
    assert.ok(switchBody.includes("if (String(workspaceId) !== String(activeWorkspaceId)) clearWorkspaceScopedSelections();"));
    assert.equal(app.split("clearWorkspaceScopedSelections();").length - 1, 5, "explicit switch, two create paths and two invite paths");
  });

  it("signing out empties the device's recent-scans list before the reload", () => {
    const app = read("src/App.jsx");
    const body = app.slice(app.indexOf("async function signOut()"), app.indexOf("function clearWorkspaceScopedSelections"));
    assert.ok(body.indexOf("writeRecentScans([]);") > body.indexOf("localStoreSaver.flush();"));
    assert.ok(body.indexOf("writeRecentScans([]);") < body.indexOf('window.location.assign("/")'));
  });
});

describe("#23 and #77 bulk changes show what changes and how to put it back before they apply", () => {
  it("lists a few before-and-after lines and counts the rest", async () => {
    const { boundedPreview, changeLine, previewLines } = await import("../src/utils/bulkChangePreview.mjs");
    const rows = Array.from({ length: 7 }, (_, index) => ({ label: `Item ${index + 1}`, before: "$1.00", after: "$2.00" }));
    assert.deepEqual(boundedPreview(rows), { shown: rows.slice(0, 5), more: 2, total: 7 });
    assert.equal(changeLine(rows[0]), "Item 1: $1.00 → $2.00");
    assert.equal(changeLine({ label: "Card", before: "", after: "Main" }), "Card: none → Main");
    assert.equal(previewLines(rows).more, 2);
  });

  it("a lot cost split names only the items whose cost changes", async () => {
    const { lotAllocationPreview } = await import("../src/utils/bulkChangePreview.mjs");
    const items = [{ id: "a", name: "Box", allocatedItemCost: 40 }, { id: "b", name: "Tin", allocatedItemCost: 10 }, { id: "c", name: "Pack" }];
    const allocated = [{ id: "a", allocatedItemCost: 45 }, { id: "b", allocatedItemCost: 10 }, { id: "c", allocatedItemCost: 5 }];
    const rows = lotAllocationPreview({ items, allocated, money: (value) => `$${value.toFixed(2)}` });
    assert.deepEqual(rows.map((row) => [row.label, row.before, row.after]), [["Box", "$40.00", "$45.00"], ["Pack", "not set", "$5.00"]]);
  });

  it("Apply Allocation asks first, with the change list and how to change it again", () => {
    const page = read("src/pages/EverydayWorkspaces.jsx");
    const body = page.slice(page.indexOf("const allocateLot = useCallback"), page.indexOf("const saveStorage = useCallback"));
    assert.ok(body.indexOf("await confirm(") > 0 && body.indexOf("await confirm(") < body.indexOf("repository.runLocked"), "confirm comes before the write");
    assert.ok(body.includes("if (!ok) return;"));
    assert.ok(body.includes("recovery:"));
    const dialog = read("src/components/ConfirmRecordAction.jsx");
    assert.ok(dialog.includes("ops-dialog__changes") && dialog.includes("ops-dialog__recovery"));
  });

  it("portfolio save says which items join, leave, or move from another portfolio", async () => {
    const { describePortfolioChanges, portfolioMembershipChanges } = await import("../src/utils/bulkChangePreview.mjs");
    const items = [{ id: "1", name: "A" }, { id: "2", name: "B" }, { id: "3", name: "C" }, { id: "4", name: "D" }];
    const changes = portfolioMembershipChanges({
      items,
      memberships: { 2: "trade", 3: "binder" },
      portfolios: [{ id: "main", name: "Main" }, { id: "binder", name: "Binder" }, { id: "trade", name: "Trade pile" }],
      portfolioId: "binder",
      keys: ["1", "2"],
    });
    assert.deepEqual(changes.added.map((row) => row.label), ["A"]);
    assert.deepEqual(changes.moved.map((row) => [row.label, row.before, row.after]), [["B", "Trade pile", "Binder"]]);
    assert.deepEqual(changes.removed.map((row) => [row.label, row.after]), [["C", "Main"]]);
    assert.equal(describePortfolioChanges(changes), "Saving will add 1 item, move 1 item here from other portfolios and return 1 item to Main. Item records are not changed; you can move them back here at any time.");
    assert.equal(describePortfolioChanges({}), "");
    const portfolio = read("src/components/CollectionPortfolio.jsx");
    assert.ok(portfolio.includes("describePortfolioChanges(membershipChanges)"));
    assert.ok(portfolio.includes("will be deleted and cannot be brought back."));
  });

  it("marking a purchase's items returned is reviewed first and can be undone exactly", async () => {
    const { createManualLifecycleService } = await import("../src/features/manualLifecycles/service.js");
    let state = { inventory: [
      { id: "i1", purchaseId: "p1", name: "ETB A", currentStatus: "New", status: "In Stock" },
      { id: "i2", purchaseId: "p1", name: "ETB B", currentStatus: "Listed" },
      { id: "i3", purchaseId: "p1", name: "ETB C", currentStatus: "Sold" },
    ], manualLifecycles: [{ id: "r1", type: "purchaseReturn", purchaseId: "p1", status: "Refunded" }] };
    const repository = { load: () => state, getLastError: () => "", runLocked: (fn) => Promise.resolve(fn()), save: (next) => { state = next; return { state: next }; } };
    const service = createManualLifecycleService(repository, { now: () => "2026-11-29T00:00:00.000Z" });
    assert.equal((await service.markPurchaseReturned("r1")).changed, 2);
    assert.equal(state.inventory[1].currentStatus, "Returned");
    state = { ...state, inventory: state.inventory.map((item) => (item.id === "i2" ? { ...item, currentStatus: "Sold" } : item)) };
    assert.equal((await service.undoPurchaseReturned("r1")).changed, 1, "an item changed since is left alone");
    assert.deepEqual(state.inventory[0], { id: "i1", purchaseId: "p1", name: "ETB A", currentStatus: "New", status: "In Stock", updatedAt: "2026-11-29T00:00:00.000Z" });
    assert.equal(state.inventory[1].currentStatus, "Sold");
    assert.equal(state.inventory[2].currentStatus, "Sold");
    assert.equal((await service.undoPurchaseReturned("r1")).changed, 0);
    const screen = read("src/features/manualLifecycles/ManualLifecycles.jsx");
    assert.ok(screen.includes("to mark returned</QuietButton>"));
    assert.ok(screen.includes("You can undo this here right after."));
    assert.ok(screen.includes("service.undoPurchaseReturned(record.id)"));
  });
});

describe("#54 warn before navigation discards an unsaved form", () => {
  it("counts scanned rows the same way saving them does", () => {
    assert.equal(scannedRowsToSave([{ cardName: "" }, { cardName: " Pikachu " }, { cardNumber: "25/102" }, { matchedProduct: { id: "x" } }, null]).length, 3);
    assert.equal(scannedRowsToSave(undefined).length, 0);
  });
  it("an Add sheet with only navigation or a search is not a draft", () => {
    assert.equal(quickAddHasDraft(null), false);
    assert.equal(quickAddHasDraft({ screen: "search", query: "charizard", cardScanRows: [{ id: "row-1", cardName: "", cardNumber: "" }] }), false);
  });
  it("scanned rows, a typed item, an unsaved receipt or restock screenshot are drafts", () => {
    assert.equal(quickAddHasDraft({ cardScanRows: [{ cardName: "Pikachu" }] }), true);
    assert.equal(quickAddHasDraft({ manualItemName: "Booster box" }), true);
    assert.equal(quickAddHasDraft({ receiptTotal: "12.50" }), true);
    assert.equal(quickAddHasDraft({ scoutScanItems: "Prismatic ETB" }), true);
  });
  it("a receipt or report already saved is not a draft any more", () => {
    assert.equal(quickAddHasDraft({ receiptTotal: "12.50", receiptSaved: { id: "r1" } }), false);
    assert.equal(quickAddHasDraft({ scoutScanItems: "Prismatic ETB", scoutScanSavedReport: { id: "s1" } }), false);
  });
  it("the page-close warning asks the browser to confirm", () => {
    let prevented = false;
    const event = { preventDefault: () => { prevented = true; }, returnValue: undefined };
    warnBeforeUnload(event);
    assert.equal(prevented, true);
    assert.equal(event.returnValue, "");
    assert.doesNotThrow(() => warnBeforeUnload(undefined));
  });
  it("one plain prompt says how to keep editing", () => {
    assert.match(UNSAVED_FORM_PROMPT, /Cancel to keep editing/);
  });
  it("App wiring: Back asks, Cancel puts the history entry back, reload warns, Add sheet counts", () => {
    const app = read("src/App.jsx");
    assert.ok(app.includes("onEffectCloseFlow({ fromBack: true });"));
    assert.ok(!app.includes("onEffectCloseFlow({ force: true });"));
    assert.ok(app.includes("if (options.fromBack && typeof window !== \"undefined\") {"));
    assert.ok(app.includes("emberTideFlowModal: modal.id }, \"\", window.location.href);"));
    assert.ok(app.includes("window.addEventListener(\"beforeunload\", warnBeforeUnload);"));
    assert.ok(app.includes("if (type === \"addActionSheet\") return quickAddHasDraft(quickAddWizard);"));
    assert.ok(!app.includes("window.confirm(\"Discard changes?\")"));
  });
});

describe("#58 global Add shows the workspace and where records go", () => {
  it("collectors see the workspace and that new items go to Collect", () => {
    assert.equal(addDestinationNote({ workspaceName: "Family shelf" }), "Adding to Family shelf. New items go to Collect.");
    assert.equal(addDestinationNote({}), "Adding to your collection. New items go to Collect.");
  });
  it("sellers are told they pick Collect or Sell, and which business gets items to sell", () => {
    assert.equal(addDestinationNote({ workspaceName: "Personal", businessName: "Personal", sellerTools: true }), "Adding to Personal. You pick Collect or Sell for each item.");
    assert.equal(addDestinationNote({ workspaceName: "Personal", businessName: "Card Shop LLC", sellerTools: true }), "Adding to Personal. You pick Collect or Sell for each item; items to sell go to Card Shop LLC.");
  });
  it("the line sits at the top of the Add sheet and the Scan cards screen", () => {
    const sheet = read("src/features/deferredViews/AddAnythingContent.jsx");
    assert.ok(sheet.includes("addDestinationNote({ workspaceName: activeWorkspace?.name, businessName: activeForgeWorkspace?.name, sellerTools: sellerQuickAddActive && Boolean(activeForgeWorkspace) })"));
    assert.equal(sheet.split("{destinationLine}").length - 1, 2);
  });
});

describe("#59 fewer repeated admin notices; the real role stays clear", () => {
  it("the admin bar keeps the actual role and says less", () => {
    const app = read("src/App.jsx");
    assert.ok(app.includes("Actual role: {actualAdminRole}"));
    assert.ok(app.includes("\"Preview only: your role, plan and records don't change.\""));
    assert.ok(!app.includes("Previewing the user experience. Your actual plan, permissions, and records stay unchanged."));
  });
  it("a preview looks different from the real admin view", () => {
    const css = read("src/styles/app/admin-display-controls.css");
    assert.ok(css.includes(".app .admin-mode-control-bar.is-regular {"));
    assert.ok(css.includes("border-style: dashed;"));
    assert.ok(css.includes(".app .admin-mode-control-bar.is-editing {"));
  });
  it("admin-only screens say it once, not on every card", () => {
    const market = read("src/features/deferredViews/MarketSourceControlsContent.jsx");
    assert.equal((market.match(/>[^<]*admin[- ]only/gi) || []).length, 1, "only the badge says it");
    for (const file of ["src/features/deferredViews/BetaReviewContent.jsx", "src/features/deferredViews/BetaUsersContent.jsx"]) {
      assert.ok(!/<p>Admin-only /.test(read(file)), `${file} repeats "Admin-only" in a description`);
    }
  });
});

describe("#60 long titles stay readable at narrow widths and with Larger text", () => {
  const css = read("src/styles/app/20-panel-fixes.css");
  it("titles, eyebrows and the store breadcrumb wrap long words at any width", () => {
    assert.ok(css.includes("html:root body .app[data-theme] :is(.ops-page-header, .ops-section-header) :is(h1, h2, p, .ops-eyebrow),"));
    assert.ok(css.includes("html:root body .app[data-theme] .scout-store-record-breadcrumb {"));
    assert.ok(css.includes("overflow-wrap: anywhere;"));
  });
  it("the page title grows with Larger text (rem, not px)", () => {
    assert.ok(css.includes(":root[data-text-size=\"larger\"] body .app.app-command-shell[data-theme] .ops-page-header h1 {"));
    assert.ok(css.includes("font-size: clamp(1.75rem, 8.4vw, 2.375rem) !important;"));
  });
  it("the new rules outrank the px title rule in 19-holo-tech", () => {
    // :root[attr] body .app.app-command-shell[data-theme] .ops-page-header h1 = (0,6,2)
    // html:root body .app.app-command-shell[data-theme] .ops-page-header h1 = (0,5,3)
    const specificity = (classes, types) => classes * 100 + types;
    assert.ok(specificity(6, 2) > specificity(5, 3));
    assert.ok(read("src/App.css").indexOf("20-panel-fixes.css") > read("src/App.css").indexOf("19-holo-tech.css"));
  });
});

describe("#55 Back from a Collect card returns to the list where it was", () => {
  // Same steps as CollectionWorkspace's two effects and its close handler, run against the real
  // history controller and a browser history whose Back arrives later (as browsers do).
  function collectModel() {
    const entries = [{ state: { emberTideRoute: true }, url: "http://127.0.0.1/vault/collection" }];
    const listeners = new Set(), queue = [];
    let index = 0;
    const target = {
      location: { get href() { return entries[index].url; } },
      crypto: { randomUUID: () => "collect" },
      history: {
        get state() { return entries[index].state; },
        pushState(state, _title, url) { entries.splice(index + 1); entries.push({ state: structuredClone(state), url }); index += 1; },
        replaceState(state, _title, url) { entries[index] = { state: structuredClone(state), url }; },
        back() { queue.push(() => { if (index > 0) { index -= 1; for (const fn of [...listeners]) fn(); } }); },
      },
      addEventListener: (_type, fn) => listeners.add(fn),
      removeEventListener: (_type, fn) => listeners.delete(fn),
      setTimeout: () => 0,
      clearTimeout: () => {},
    };
    const ui = { selected: null, product: null, dismissing: false, navigation: null };
    const isOpen = () => Boolean(ui.selected || ui.product);
    let wasOpen = false;
    let controller = null;
    function sync() {
      const open = isOpen();
      if (open === wasOpen) return;
      wasOpen = open;
      if (open) { controller.open({ type: "collection-detail" }); return; }
      ui.dismissing = true;
      if (!controller.dismiss()) ui.dismissing = false;
    }
    controller = createRestockDetailsHistory({
      target,
      historyKey: "code3CollectionDetail",
      resolveReport: (payload) => (payload?.type === "collection-detail" ? payload : null),
      onOpen: () => {},
      onClose: () => {
        if (ui.dismissing) { ui.dismissing = false; if (isOpen()) controller.open({ type: "collection-detail" }); return; }
        if (!isOpen()) return;
        if (ui.product) ui.navigation = "grid-return";
        ui.selected = null; ui.product = null; sync();
      },
    });
    const flush = () => { while (queue.length) queue.shift()(); };
    const browserBack = () => { target.history.back(); flush(); };
    return { ui, sync, flush, browserBack, entries, get index() { return index; } };
  }

  it("opening a card adds one entry; Back closes it and restores the grid position", () => {
    const m = collectModel();
    m.ui.product = { key: "pikachu" }; m.sync();
    assert.equal(m.entries.length, 2);
    assert.ok(m.entries[1].state.code3CollectionDetail);
    assert.equal(m.entries[1].url, m.entries[0].url, "the URL stays Collect's");
    m.ui.selected = { id: "copy-1" }; m.sync();
    assert.equal(m.entries.length, 2, "a copy opened from a card shares the card's entry");
    m.browserBack();
    assert.equal(m.ui.product, null);
    assert.equal(m.ui.selected, null);
    assert.equal(m.ui.navigation, "grid-return");
    assert.equal(m.index, 0, "still on Collect, not the page before it");
  });

  it("an in-page Back removes the entry, and a card opened right after keeps its own", () => {
    const m = collectModel();
    m.ui.product = { key: "pikachu" }; m.sync();
    m.ui.product = null; m.sync();
    m.ui.product = { key: "eevee" }; m.sync();
    m.flush();
    assert.deepEqual(m.ui.product, { key: "eevee" }, "the new card stays open");
    assert.ok(m.entries[m.index].state.code3CollectionDetail, "the new card has a history entry");
    m.browserBack();
    assert.equal(m.ui.product, null);
    assert.equal(m.index, 0);
  });

  it("CollectionWorkspace wires it for Collect, not for Sets", () => {
    const page = read("src/pages/EverydayWorkspaces.jsx");
    assert.ok(page.includes("const collectionDetailOpen = view !== \"sets\" && Boolean(selected || selectedProduct);"));
    assert.ok(page.includes("historyKey: \"code3CollectionDetail\","));
    assert.ok(page.includes("if (!controller.dismiss()) collectionDetailDismissRef.current = false;"));
  });
});

describe("#21 an empty portfolio offers to add items to that portfolio", () => {
  const page = read("src/components/CollectionPortfolio.jsx");
  it("the empty state opens the portfolio's own item picker with it already chosen", () => {
    assert.ok(page.includes("items.length && selectedId !== \"main\" && selectedId !== \"all\" ? <button type=\"button\" data-add-to-portfolio={selectedId} onClick={() => openForm(selectedId)}>Add items to {activeName}</button>"));
    assert.ok(page.includes("Pick saved items to add to ${activeName}. They stay in your collection; this only groups them."));
  });
  it("Main and a first-time collection keep their own actions", () => {
    assert.ok(page.includes("{items.length ? \"Choose portfolio\" : \"Add item\"}"));
  });
});

describe("#27 set progress says which printings count", () => {
  it("one card number counts once, whatever the printing", () => {
    const card = (variant) => ({ id: variant, name: "Pikachu", setName: "Base Set", cardNumber: "58/102", variant, quantity: 1, language: "English", productClassification: "Single card" });
    const rows = buildCollectionSetRows({ items: [card("Holofoil"), card("Reverse Holofoil")], knownSets: [{ name: "Base Set", total: 102 }] });
    const row = rows.find((entry) => entry.name === "Base Set");
    assert.equal(row.uniqueCardCount, 1);
    assert.match(SET_PROGRESS_RULE, /each card number once/);
    assert.match(SET_PROGRESS_RULE, /printings of the same number count once/);
  });
  it("the open set shows the rule, and the checklist explains its own count", () => {
    assert.ok(read("src/components/CollectionSets.jsx").includes("<p className=\"collection-set-progress-rule\" data-set-progress-rule=\"true\">{SET_PROGRESS_RULE}</p>"));
    const tools = read("src/components/SetMissingTools.jsx");
    assert.ok(tools.includes("The count below counts each known printing (holo, reverse holo and others) separately."));
    assert.ok(!tools.includes("one identity per card"));
  });
});

describe("#30 collection exports are spreadsheet-friendly", () => {
  const item = { name: "Pikachu", setName: "Base Set", quantity: 2, marketValue: 12.5, purchaseDate: "2026-11-02T22:15:00.000Z", unitCost: 4, purchaseCurrency: "CAD", notes: "binder 2" };
  it("dates are written as YYYY-MM-DD", () => {
    assert.equal(exportDay("2026-11-02T22:15:00.000Z"), "2026-11-02");
    assert.equal(exportDay("2026-11-02"), "2026-11-02");
    assert.equal(exportDay("11/02/2026"), "2026-11-02");
    assert.equal(exportDay(""), "");
    assert.equal(exportDay("sometime last fall"), "sometime last fall", "text that isn't a date is kept as written");
  });
  it("an amount column always brings its currency column", () => {
    const estimate = collectionExportRows([item], ["name", "unitEstimate"]);
    assert.deepEqual(estimate.fields, ["name", "unitEstimate", "currency"]);
    const cost = collectionExportRows([item], ["cost", "name"], { privateDetails: true });
    assert.deepEqual(cost.fields, ["name", "cost", "costCurrency"]);
    assert.deepEqual(cost.headers, ["Name", "Recorded cost", "Cost currency"]);
    assert.deepEqual(cost.rows[0], ["Pikachu", 4, "CAD"]);
  });
  it("columns always come in the same order, and the date header says its format", () => {
    const rows = collectionExportRows([item], ["purchaseDate", "notes", "name", "quantity"], { privateDetails: true });
    assert.deepEqual(rows.headers, ["Name", "Quantity", "Purchase date (YYYY-MM-DD)", "Notes"]);
    assert.deepEqual(rows.rows[0], ["Pikachu", 2, "2026-11-02", "binder 2"]);
    assert.match(collectionRowsCsv(rows), /^"Name","Quantity","Purchase date \(YYYY-MM-DD\)","Notes"\r\n/);
  });
  it("hidden values and private columns still stay out", () => {
    assert.deepEqual(collectionExportRows([item], ["name", "cost", "unitEstimate"], { privateDetails: true, hiddenValues: true }).fields, ["name"]);
    assert.deepEqual(collectionExportRows([item], ["name", "cost"]).fields, ["name"]);
  });
  it("the export sheet keeps Currency on while Unit estimate is on, and says why", () => {
    const sheet = read("src/components/CollectionRecordTools.jsx");
    assert.ok(sheet.includes("(key==='currency'&&data.fields.includes('unitEstimate'))"));
    assert.ok(sheet.includes("Each amount column comes with its currency column. Dates are written as YYYY-MM-DD."));
  });
});

describe("#61 Parent Center says which controls work now", () => {
  it("every control has one of three plain statuses, and all three are used", () => {
    const statuses = new Set(PARENT_CONTROLS.map((control) => control.status));
    for (const status of statuses) assert.ok(PARENT_CONTROL_STATUS[status], status);
    assert.deepEqual([...statuses].sort(), ["guidance", "planned", "works"]);
    assert.equal(PARENT_CONTROL_STATUS.works, "Works now");
    assert.equal(parentControlsByStatus("planned").some((control) => control.key === "kid-profiles"), true);
  });
  it("Parent Center and the profile no longer claim approvals that don't exist", () => {
    const center = read("src/features/deferredViews/ParentCenterContent.jsx");
    assert.ok(center.includes("PARENT_CONTROLS.map((control) => ({ ...control, availability: control.status, status: PARENT_CONTROL_STATUS[control.status] }))"));
    assert.ok(!center.includes("Approval first"));
    assert.ok(!center.includes("Enabled as safety copy and mock UI only."));
    const profile = read("src/features/deferredViews/ProfileContent.jsx");
    assert.ok(!profile.includes("Parent approval on<"));
    assert.ok(profile.includes("Parent approval: guidance only"));
  });
});

describe("#63 role-preview controls look different from real access and save actions", () => {
  it("a chosen preview is marked neutrally, not in the gold save color", () => {
    const css = read("src/styles/app/admin-display-controls.css");
    const rule = css.slice(css.lastIndexOf(".app .admin-mode-segment > button[aria-pressed=\"true\"] {"));
    assert.ok(rule.startsWith(".app .admin-mode-segment > button[aria-pressed=\"true\"] {\n  border-color: var(--text-primary);"));
    assert.ok(!rule.split("}")[0].includes("--action-primary"));
  });
  it("both control sets are labelled groups", () => {
    const app = read("src/App.jsx");
    assert.ok(app.includes("role=\"group\" aria-label=\"Viewing mode\""));
    assert.ok(app.includes("role=\"group\" aria-label=\"Edit mode\""));
  });
});

describe("#64 and #65 a community report shows what moderators will see", () => {
  it("the preview takes private details out of the note and says what was removed", () => {
    const preview = moderatorReportPreview("  He posted my son Jake's school, Oak Ridge Elementary, and 757-555-0142 ");
    assert.doesNotMatch(preview.text, /Jake|Oak Ridge|555-0142/);
    assert.match(preview.note, /^Before sending, Code 3 TCG removes /);
    assert.match(preview.note, /a phone number/);
    assert.deepEqual(moderatorReportPreview("Fake listing photos"), { text: "Fake listing photos", removed: [], note: "" });
  });
  it("the report form previews, sends the cleaned note, and works from the keyboard", () => {
    const app = read("src/App.jsx");
    assert.ok(app.includes("<strong>What moderators will see</strong>"));
    assert.ok(app.includes("const note = moderatorReportPreview(tidepoolFlagDetails).text;"));
    assert.ok(app.includes("reason: tidepoolFlagReason, details: note, authorId: target.userId,"));
    assert.ok(app.includes("<select autoFocus value={tidepoolFlagReason}"));
    assert.ok(app.includes("<Field label=\"Details (optional)\">"));
    assert.ok(app.includes("      if (tidepoolFlagTarget) {\n        event.preventDefault();\n        setTidepoolFlagTarget(null);\n        return;\n      }"), "Escape closes the report form");
  });
});

describe("#66 community links are checked and show where they go", () => {
  it("shortened, script, data, user-name and raw-address links wait for review", () => {
    for (const body of ["Restock list at bit.ly/abc123", "javascript:alert(1)", "data:text/html;base64,AAAA", "https://shop.example@evil.test/cards", "http://192.168.0.4/cards"]) {
      assert.equal(unsafeCommunityLink(body), true, body);
      // A user name in a link also looks like an email, so that rule may answer first; either way the post waits.
      assert.match(detectTidepoolSafetyReviewReason({ body }), body.includes("@") ? /Link needs review|private contact/ : /Link needs review/, body);
    }
  });
  it("plain store links and everyday words pass", () => {
    for (const body of ["Pre-orders at https://www.pokemoncenter.com/category/new", "Restock data: 3 boxes at Target", "Check the file: binder sheets"]) {
      assert.equal(unsafeCommunityLink(body), false, body);
      assert.equal(detectTidepoolSafetyReviewReason({ body }), "", body);
    }
  });
  it("the release calendar names the publisher's site on each link", () => {
    assert.ok(read("src/components/CommunityReleaseCalendar.jsx").includes("<ExternalWebLink href={release.source} showHost>Publisher source ↗</ExternalWebLink>"));
  });
});

describe("#68 contact consent is explicit at the step and saved word for word", () => {
  it("the box people tick is the text saved with the request", () => {
    const app = read("src/App.jsx");
    assert.ok(app.includes("consentText: SPARK_CONTACT_CONSENT,"));
    assert.ok(app.includes("consentText: SPONSOR_CONTACT_CONSENT,"));
    assert.ok(read("src/pages/Spark.jsx").includes("<span>{SPARK_CONTACT_CONSENT}</span>"));
    assert.ok(read("src/features/deferredViews/SponsorInterestContent.jsx").includes("<span>{SPONSOR_CONTACT_CONSENT}</span>"));
    assert.equal(contactConsentMatches(SPONSOR_CONTACT_CONSENT, SPONSOR_CONTACT_CONSENT), true);
    assert.equal(contactConsentMatches("I agree Code 3 TCG may contact me about partnership opportunities.", SPONSOR_CONTACT_CONSENT), false);
  });
  it("each says who sees the contact details", () => {
    assert.match(SPONSOR_CONTACT_CONSENT, /not shown to other members/);
    assert.match(SPARK_CONTACT_CONSENT, /parent or guardian/);
    assert.match(DONOR_NAME_NOTE, /Only people in this workspace/);
  });
  it("both forms say whether the request reached the team instead of promising a reply", () => {
    const app = read("src/App.jsx");
    assert.ok(!app.includes("Thank you - we'll reach out soon."));
    assert.equal(app.split("result.ok ? CONTACT_REQUEST_SENT : result.message || CONTACT_REQUEST_NOT_SENT").length - 1, 2);
  });
});

describe("#70 trust badges say what they check", () => {
  it("every badge names its scope and whether it is worked out or set by the team", () => {
    for (const badge of Object.values(COMMUNITY_TRUST_BADGES)) {
      assert.ok(badge.scope && badge.scope.length < 120, badge.key);
      assert.ok(["auto", "set"].includes(badge.kind), badge.key);
    }
    assert.match(COMMUNITY_TRUST_BADGES.LOCAL_SHOP_PARTNER.scope, /advertises/);
  });
  it("the review line gives the activity date and admits team-set badges have none yet", () => {
    const profile = buildPublicCommunityProfile({ username: "pallet_reporter", scoutPoints: 40, verifiedScout: true }, { scoutReports: [{ reporterUserId: "", reportedBy: "pallet_reporter", verificationStatus: "verified", status: "verified", createdAt: "2026-11-12T15:00:00Z" }] });
    const note = trustBadgeReviewNote(profile);
    assert.match(note, /Team-set badges don't show a review date yet\./);
    assert.equal(trustBadgeReviewNote({ badges: [] }), "");
    assert.equal(trustBadgeReviewNote({ badges: [COMMUNITY_TRUST_BADGES.NEW_SCOUT], recentContributionAt: "2026-11-12T15:00:00Z" }), "Activity badges count activity up to Nov 12, 2026.");
  });
  it("post badges no longer claim parent approval or confirmation", () => {
    const community = read("src/features/deferredViews/CommunityContent.jsx");
    assert.ok(!community.includes("\"Parent-Approved\""));
    assert.ok(!community.includes("\"Community confirmed\""));
    assert.ok(read("src/App.jsx").includes("<summary>What these badges mean</summary>"));
  });
});

describe("#67 Spark requests and gifts show where they stand and what to do next", () => {
  it("a request kept on this device says so and gives the next step", () => {
    assert.deepEqual(sparkRequestProgress({ status: "pending" }), { state: "Saved on this device", next: "Code 3 TCG can't see it yet. Submit the form again, or email support@code3tcg.com." });
    assert.equal(sparkRequestProgress({ status: "approved" }).state, "Invited");
    assert.equal(sparkRequestProgress({ status: "denied" }).next, "You can start a new request later.");
    assert.equal(sparkRequestProgress(null).state, "No request yet");
  });
  it("a gift asks for proof, then a thank-you note, then nothing", () => {
    assert.equal(sparkGiftProgress({ giftName: "Booster bundle" }).next, "Add a note or photo that shows what was given.");
    assert.equal(sparkGiftProgress({ giftName: "Booster bundle", quantityAmount: "6 packs" }).state, "Details saved");
    assert.deepEqual(sparkGiftProgress({ quantityAmount: "6 packs", thankYouNote: "Thanks!" }), { state: "Thank-you saved", next: "Nothing else to do." });
  });
  it("The Spark page shows both", () => {
    const spark = read("src/pages/Spark.jsx");
    assert.ok(spark.includes("data-spark-gift-progress=\"true\""));
    assert.ok(spark.includes("data-spark-request-progress=\"true\""));
  });
});

describe("#32 profit says when costs are missing", () => {
  it("names the lots that still need a split and the items with no cost", () => {
    assert.equal(profitCostNotice({ lotsNeedingSplit: 0, itemsMissingCost: 0 }), "");
    assert.equal(profitCostNotice({ lotsNeedingSplit: 1, itemsMissingCost: 0 }), "Profit may be too high: 1 purchase lot still needs its cost split. Profit only counts costs that are recorded.");
    assert.equal(profitCostNotice({ lotsNeedingSplit: 2, itemsMissingCost: 3 }), "Profit may be too high: 2 purchase lots still need their cost split and 3 items have no cost. Profit only counts costs that are recorded.");
  });
  it("the notice sits under the profit tiles in Sales and Reports, with a way to fix it", () => {
    const page = read("src/pages/EverydayWorkspaces.jsx");
    // Dec 13 2026 (seller review): only items that have sold can make the profit wrong, and sales saved with no cost count too.
    assert.ok(page.includes("const soldWithoutCost = missingInventoryCost.filter((row) => soldFor(row) > 0);"));
    assert.ok(page.includes("profitCostNotice({ lotsNeedingSplit: unallocatedLots.length, itemsMissingCost: soldWithoutCost.length, salesMissingCost: view === \"sales\" ? 0 : salesWithoutCost.length })"));
    assert.ok(page.includes("{completedSales.length ? profitNoticeBlock : null}"));
    assert.ok(page.includes("{ label: \"Expenses\", value: money(allExpenses.reduce((sum, row) => sum + number(row.amount), 0)) }]} />{profitNoticeBlock}"));
    assert.ok(page.includes("<QuietButton onClick={reviewCosts}>Review costs</QuietButton>"));
  });
});

describe("#33 return reviews keep the original sale in view", () => {
  const sale = { id: "s1", grossSalePrice: "100.00", shippingChargedToBuyer: "5", discounts: "", refunds: "", quantitySold: 3, returnApplications: [] };
  it("shows quantity sold, what the buyer paid, and the refund left", () => {
    assert.deepEqual({ ...returnSaleContext(sale) }, { quantitySold: 3, returnedUnits: 0, unitsKept: 3, paidMinor: 10500, refundedMinor: 0, refundLeftMinor: 10500, afterThis: false });
    assert.deepEqual({ ...returnSaleContext(sale, { refundedMinor: 2000, returnedUnits: 1, afterThis: true }) }, { quantitySold: 3, returnedUnits: 1, unitsKept: 2, paidMinor: 10500, refundedMinor: 2000, refundLeftMinor: 8500, afterThis: true });
  });
  it("both the return review and the correction review show it", () => {
    assert.ok(read("src/features/manualLifecycles/SaleReturnSettlement.jsx").includes("<ReturnSaleContext context={preview.saleContext} currency={preview.currency} />"));
    assert.ok(read("src/features/manualLifecycles/SaleReturnCorrection.jsx").includes("<ReturnSaleContext context={preview.saleContext} currency={preview.currency} />"));
    assert.match(read("src/features/manualLifecycles/returnSettlement.js"), /saleContext: returnSaleContext\(sale, \{ refundedMinor: exactSum\(\[priorMoney\.refundMinor, record\.refundMinor\]\)/);
    assert.match(read("src/features/manualLifecycles/returnCorrections.js"), /saleContext: returnSaleContext\(sale, \{ refundedMinor: exactSum\(\[returnMoneyProjection\(sale\)\.refundMinor, refundDeltaMinor\]\)/);
  });
});

describe("#34 inventory says pending, available, sold or returned, and what's next", () => {
  it("an item sent back to the seller can't be sold, whatever quantity it lists", () => {
    const returned = { status: "Returned", currentStatus: "Returned", quantity: 2 };
    assert.equal(isReturnedToSeller(returned), true);
    assert.deepEqual(inventoryStatusStep(returned, 2), { label: "Returned to seller", next: "Nothing to do. It went back to the seller, so it can't be sold.", canSell: false });
    assert.equal(inventoryStockLabel([returned], () => 0), "Returned to seller");
    assert.ok(INVENTORY_STATUSES.includes("Returned"));
  });
  it("every other state gets one label and one next step", () => {
    assert.equal(inventoryStatusStep({ status: "In stock" }, 2).next, "Next: list it or record a sale.");
    assert.equal(inventoryStatusStep({ status: "Listed" }, 1).next, "Next: record the sale when it sells.");
    assert.equal(inventoryStatusStep({ status: "Partially sold" }, 1).next, "Next: record a sale for the 1 unit left.");
    assert.equal(inventoryStatusStep({ status: "Pending" }, 1).label, "Pending");
    assert.equal(inventoryStatusStep({ status: "Sold" }, 0).label, "Sold out");
    assert.equal(inventoryStatusStep({ status: "In stock" }, null).label, "Quantity needs review");
    assert.equal(inventoryStatusStep({ status: "Disposed" }, 1).canSell, false);
  });
  it("the item page uses the label, shows the next step, and turns Record sale off when it can't be sold", () => {
    const page = read("src/pages/EverydayWorkspaces.jsx");
    assert.ok(page.includes("if (isReturnedToSeller(record)) return 0;"));
    assert.ok(page.includes("helper: inventoryStep.next"));
    assert.ok(page.includes("<PrimaryButton disabled={!inventoryStep.canSell} onClick={() => onRecordSale(record)}>Record sale</PrimaryButton>"));
  });
});

describe("#35 the lot split says the rounded costs add up", () => {
  it("names the lot total, or the gap", () => {
    const money = (value) => `$${Number(value).toFixed(2)}`;
    assert.equal(lotSplitTotalLine({ totalCost: 10, allocatedCost: 10, reconciled: true }, money), "Each cost is rounded to the cent, and together they add up to $10.00, the lot total.");
    assert.equal(lotSplitTotalLine({ totalCost: 10, allocatedCost: 9.99, reconciled: false }, money), "Together the new costs add up to $9.99, not the lot total of $10.00. Check the items' costs before applying.");
    assert.ok(read("src/pages/EverydayWorkspaces.jsx").includes("lotSplitTotalLine(reconcileLotAllocations(lot.totalLotCost, allocated)"));
  });
});

describe("#36 trades call out different conditions or languages", () => {
  it("reads conditions and languages from the notes people already type", () => {
    assert.equal(tradeConditionKey("NM binder copy"), "near mint");
    assert.equal(tradeConditionKey("PSA 10"), "graded");
    assert.equal(tradeConditionKey("Lightly played, small whitening"), "lightly played");
    assert.equal(tradeLanguageKey("ja"), "Japanese");
    assert.equal(tradeLanguageKey("Japanese promo"), "Japanese");
  });
  it("says what differs, and stays quiet when it can't tell", () => {
    assert.match(tradeMismatchNotice({ outgoingCondition: "Near Mint", receivedCondition: "Lightly played" }), /^Not like for like: different condition \(near mint for what you gave, lightly played for what you got\)\./);
    assert.match(tradeMismatchNotice({ receivedCondition: "NM Japanese" }, { condition: "Near Mint", language: "en" }), /different language \(English for what you gave, Japanese for what you got\)/);
    assert.equal(tradeMismatchNotice({ outgoingCondition: "NM", receivedCondition: "near mint" }), "");
    assert.equal(tradeMismatchNotice({ outgoingCondition: "binder copy", receivedCondition: "box wear" }), "");
    assert.ok(read("src/App.jsx").includes("{tradeMismatch ? <p className=\"trade-mismatch-notice\" role=\"note\" data-trade-mismatch=\"true\">{tradeMismatch}</p> : null}"));
  });
});

describe("#37 a missing receipt file says so and keeps the record", () => {
  it("the Sell expense page opens receipt links through the private check", () => {
    const page = read("src/pages/EverydayWorkspaces.jsx");
    assert.ok(page.includes("{ label: \"Receipt\", value: <ExpenseReceipt reference={record.receiptReference} /> }"));
    assert.ok(page.includes("return <PrivateReceiptLink href={value}>View receipt</PrivateReceiptLink>;"));
  });
  it("the failure message says the file may be gone and the record is kept", () => {
    assert.match(read("src/services/privateReceiptAccess.js"), /It may have been removed, or this account can't see it\. The record itself is kept\./);
  });
});

describe("#38 shipments and returns check the quantity before Save", () => {
  it("counts units left on the sale and explains the limit", () => {
    const sale = { id: "s1", quantitySold: 3 };
    const rows = [{ id: "a", saleId: "s1", quantity: 2, status: "Shipped" }, { id: "b", saleId: "s1", quantity: 1, status: "Cancelled" }, { id: "c", saleId: "s2", quantity: 5 }];
    assert.equal(unitsLeftOnSale({ sale, rows }), 1);
    assert.equal(unitsLeftOnSale({ sale, rows, recordId: "a" }), 3);
    assert.equal(linkedQuantityProblem({ quantity: 2, limit: 1, action: "ship" }), "Only 1 unit is left to ship on this sale. Lower the quantity to 1 or less.");
    assert.equal(linkedQuantityProblem({ quantity: 1, limit: 0, action: "return" }), "No units are left to return on this sale.");
    assert.equal(linkedQuantityProblem({ quantity: 1, limit: 1 }), "");
  });
  it("the problem shows beside Quantity in the form", () => {
    assert.ok(read("src/features/manualLifecycles/ManualLifecycles.jsx").includes("error={key === \"quantity\" ? quantityProblem : undefined}"));
  });
});

describe("#39 order filters stay put and say what they are", () => {
  it("names the active filters and keeps the chosen order in the list", () => {
    const options = { retailers: [{ value: "Target", label: "Target" }], statuses: [{ value: "PARTIALLY_RECEIVED", label: "Partially received" }] };
    assert.equal(activeOrderFilterLabel({ retailer: "Target", status: "PARTIALLY_RECEIVED" }, options), "Target · Partially received");
    assert.equal(activeOrderFilterLabel({}, options), "");
    const rows = [{ id: "a" }, { id: "b" }];
    assert.deepEqual(keepSelectedVisible([rows[1]], rows, "a"), [rows[0], rows[1]]);
    assert.deepEqual(keepSelectedVisible([rows[1]], rows, "b"), [rows[1]]);
  });
  it("each list remembers its filters between sections", () => {
    const browser = read("src/features/purchaseReceiving/PurchaseOrderBrowser.jsx");
    assert.ok(browser.includes("useState(() => savedOrderFilters.get(label) || BLANK_ORDER_FILTERS)"));
    assert.ok(browser.includes("records={keepSelectedVisible(visible, rows, selectedId)}"));
  });
});

describe("#40 seller forms list what to fix, with links to the fields", () => {
  it("the guided form shows a focusable summary whose lines move to the field", () => {
    const form = read("src/components/operations/RecordExperience.jsx");
    assert.ok(form.includes("<div className=\"ops-form-problems\" ref={problemsRef} tabIndex={-1} aria-labelledby={problemsId} data-form-problems=\"true\">"));
    assert.ok(form.includes("onClick={() => goToProblem(problem)}"));
    assert.ok(form.includes("focusProblems.current = true;"));
  });
  it("record forms report the required field and the sale quantity", () => {
    const page = read("src/pages/EverydayWorkspaces.jsx");
    assert.ok(page.includes("label: REQUIRED_FIELD_LABELS[type] || \"Required field\", message: \"This is required.\", step: 0"));
    assert.ok(page.includes("...(quantityError ? [{ label: \"How many?\", message: quantityError, step: 0 }] : [])"));
  });
});

describe("#79 failed uploads offer Try again", () => {
  it("an upload failure retries the same file; a preview-link failure asks for the link again", () => {
    const app = read("src/App.jsx");
    assert.ok(app.includes("onAction: () => handleImageUpload({ target: { files: [file] } }, setter, folder) });"));
    assert.ok(app.includes("return showAppMessage(\"Image uploaded, but the private preview link could not be created.\", { actionLabel: \"Try again\", persist: true, onAction: retryPreview });"));
    assert.ok(app.includes("setVaultToast(String(message || \"Something went wrong.\"), details);"));
  });
});

describe("#41 report labels come with a readable time", () => {
  it("says today, yesterday or the date", () => {
    const now = new Date(2026, 10, 29, 18, 0).getTime();
    assert.match(reportTimeLabel(new Date(2026, 10, 29, 15, 40), now), /^Seen today 3:40\sPM$/);
    assert.match(reportTimeLabel(new Date(2026, 10, 28, 9, 5).toISOString(), now), /^Seen yesterday 9:05\sAM$/);
    assert.match(reportTimeLabel(new Date(2026, 10, 20, 12, 0), now), /^Seen Nov 20, 12:00\sPM$/);
    assert.equal(reportTimeLabel("", now), "");
    assert.equal(reportTimeLabel("not a date", now), "");
  });
  it("the overview report card shows it beside the freshness label", () => {
    const scout = read("src/pages/Scout.jsx");
    assert.ok(scout.includes("seenAt: reportTimeLabel(restockReportObservedTimestamp(report) || \"\"),"));
    assert.ok(scout.includes("{report.seenAt ? <small className=\"scout-report-seen-at\"> · {report.seenAt}</small> : null}"));
  });
});

describe("#42 report details say what the labels mean", () => {
  it("explains fresh, aging, old, not verified and verified", () => {
    assert.deepEqual(RESTOCK_LABEL_MEANINGS.map((row) => row.term), ["Fresh", "Aging", "Old", "Not verified", "Verified"]);
    assert.ok(RESTOCK_LABEL_MEANINGS.every((row) => row.meaning.endsWith(".")));
    assert.ok(read("src/components/RestockReportDetails.jsx").includes("<summary>What these labels mean</summary>"));
  });
});

describe("#45 an older visit is called out before it is shared", () => {
  it("says so only when the visit is more than 2 hours old", () => {
    const now = Date.parse("2026-11-29T18:00:00Z");
    assert.equal(staleVisitNote("2026-11-29T16:30:00Z", now), "");
    assert.equal(staleVisitNote("2026-11-29T19:00:00Z", now), "");
    assert.equal(staleVisitNote("", now), "");
    assert.equal(staleVisitNote(null, now), "");
    assert.match(staleVisitNote("2026-11-29T13:00:00Z", now), /^This visit was 5 hours ago, so it will show as an older report, not as stock on the shelf now./);
    assert.match(staleVisitNote("2026-11-26T18:00:00Z", now), /3 days ago/);
  });
  it("reads the typed date and time as local time", () => {
    assert.equal(formVisitTime({ reportDate: "2026-11-29", reportTime: "09:30" }).getTime(), new Date(2026, 10, 29, 9, 30).getTime());
    assert.equal(formVisitTime({}), null);
    assert.equal(formVisitTime({ reportDate: "not a date" }), null);
  });
  it("the review step lists it first under Before you share", () => {
    assert.ok(read("src/features/deferredViews/ScoutSubmitContent.jsx").includes("const checks = [staleVisitNote(formVisitTime(form)), ...reportShareChecks("));
  });
});

describe("#46 the review step says what is missing or private", () => {
  it("names a missing photo and private details found in the note", () => {
    assert.deepEqual(reportShareChecks({ hasPhoto: true, note: "Two ETBs on the endcap" }), []);
    assert.deepEqual(reportShareChecks({ hasPhoto: false }), ["No photo: others can't check this report, so it shows as not verified."]);
    const [check] = reportShareChecks({ hasPhoto: true, note: "text me at 757-555-0142 or pat@example.com" });
    assert.match(check, /^Your note looks like it has (a phone number and an email address|an email address and a phone number)\. Take it out before sharing, because other members can read notes\.$/);
    assert.equal(privateDetailList([]), "");
    assert.equal(privateDetailList(["email"]), "an email address");
  });
  it("the review step shows the checks before the share button", () => {
    const review = read("src/features/deferredViews/ScoutSubmitContent.jsx");
    assert.ok(review.includes("<strong>Before you share</strong>"));
    assert.ok(review.includes("recentNote={quickScoutRecentReportNote?.(storeSelection) || \"\"}"));
  });
});

describe("#47 report amounts show as a range", () => {
  it("bands counts so a store's stock levels aren't published", () => {
    assert.equal(quantityBand(""), "");
    assert.equal(quantityBand("0"), "");
    assert.equal(quantityBand(1), "1-2 seen");
    assert.equal(quantityBand("4"), "3-5 seen");
    assert.equal(quantityBand(9), "6-11 seen");
    assert.equal(quantityBand(40), "12+ seen");
  });
  it("report cards and details use the range, not the exact count", () => {
    assert.ok(!read("src/pages/Scout.jsx").includes("`Qty ${item.quantity}`"));
    assert.ok(read("src/components/RestockReportDetails.jsx").includes("<dt>Amount seen</dt>"));
    assert.ok(read("src/App.jsx").includes("quantityBand(item.quantity) || \"Amount not added\""));
  });
});

describe("#48 following, a connected feed and a delivered alert read differently", () => {
  it("a connected feed is not called official, and following doesn't promise delivery", () => {
    assert.equal(RETAILER_DROP_SOURCE_LABELS["configured-api"], "Connected retailer feed");
    assert.equal(RETAILER_DROP_SOURCE_LABELS["official-api"], "Official API");
    const map = read("src/features/restocks/RestockMapCard.jsx");
    assert.ok(map.includes("Following · alerts follow your alert settings"));
    assert.ok(!map.includes("you'll get alerts"));
  });
  it("alert preferences say notifications need the device to confirm", () => {
    assert.match(ALERT_DELIVERY_NOTE, /only arrive after you turn them on in Alerts and this device confirms it\./);
    assert.ok(read("src/pages/Scout.jsx").includes("<p className=\"scout-alert-delivery-note\" data-alert-delivery=\"true\">{ALERT_DELIVERY_NOTE}</p>"));
  });
});

describe("#49 a recent report for the same store keeps the draft", () => {
  it("says how recent, and that the draft stays", () => {
    const now = Date.parse("2026-11-29T18:00:00Z");
    assert.equal(recentStoreReportNote([], now), "");
    assert.equal(recentStoreReportNote([{ observedAt: "2026-11-29T14:00:00Z" }], now), "");
    assert.match(recentStoreReportNote([{ observedAt: "2026-11-29T17:35:00Z" }, { createdAt: "2026-11-29T12:00:00Z" }], now), /^Someone reported this store 25 minutes ago\. .* Your draft and photo stay here until you save or cancel\.$/);
    assert.match(recentStoreReportNote([{ reported_at: "2026-11-29T16:30:00Z" }], now), /2 hours ago/);
  });
  it("the review step reads the store's reports through the app", () => {
    assert.ok(read("src/App.jsx").includes("return recentStoreReportNote(storeId ? scoutReportsByStore[String(storeId)] || [] : []);"));
  });
});

describe("#50 moderation buttons use the same words everywhere", () => {
  it("the report card buttons and the report menu read from one list", () => {
    const app = read("src/App.jsx");
    assert.ok(app.includes("{SCOUT_ADMIN_MODERATION_ACTIONS.confirm.label}</button>"));
    assert.ok(app.includes("{SCOUT_ADMIN_MODERATION_ACTIONS.needsReview.label}</button>"));
    assert.ok(app.includes("label: SCOUT_ADMIN_MODERATION_ACTIONS[key].label"));
    assert.ok(!app.includes("queueScoutReportAdminModeration(report, \"needsReview\")}>Needs Review</button>"));
  });
});

describe("#44 the map offers a city or ZIP when location is off", () => {
  it("both location failures show the picker, and choosing an area clears the note", () => {
    const map = read("src/features/restocks/RestockMapCard.jsx");
    assert.equal(map.split("setLocateFailed(true);").length - 1, 2);
    assert.ok(map.includes("<NationwideLocationPicker allowModes={false} allowRadius={false} label=\"Your city or ZIP\" onAreaSelected={() => { setLocateFailed(false); setLocateNote(\"\"); }} />"));
    assert.match(map, /choose your city or ZIP below, or drag the map to your area./);
  });
});

describe("#18 a withheld comparison names every reason", () => {
  const response = (value, init = {}) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json", ...(init.headers || {}) }, status: init.status || 200 });
  const item = { tcgplayerProductId: "451397", groupId: "3170", game: "Pokemon TCG", variant: "Reverse Holofoil", language: "Japanese", catalogType: "card", grade: "PSA 10", gradingCompany: "PSA" };
  it("a graded Japanese card of another printing gets all three reasons", async () => {
    const snapshot = { productId: "451397", quotes: [{ amount: 25, currency: "USD", variant: "Holofoil", kind: "market", priceBasis: "market", observedAt: "2026-10-18T20:00:00.000Z" }] };
    const result = await fetchMarketSourceQuotes(item, { now: "2026-10-19T17:00:00.000Z", fetchImpl: async () => response(snapshot) });
    const note = result.quotes[0]?.matchNote || "";
    assert.equal(result.quotes[0].marketEligible, false);
    assert.match(note, /not a graded-card quote/);
    assert.match(note, /language differs/);
    assert.match(note, /Different printing/);
  });
  it("prices only in another currency say so instead of looking empty", async () => {
    const snapshot = { productId: "451398", quotes: [{ amount: 25, currency: "EUR", variant: "Normal", kind: "market", priceBasis: "market", observedAt: "2026-10-18T20:00:00.000Z" }] };
    const result = await fetchMarketSourceQuotes({ tcgplayerProductId: "451398", game: "Pokemon TCG", catalogType: "card" }, { now: "2026-10-19T17:00:00.000Z", fetchImpl: async () => response(snapshot) });
    const source = result.sources.find((row) => row.id === "tcgplayer");
    assert.match(source.message, /in another currency, so they aren't shown next to dollar values\. No conversion is made\./);
  });
});

describe("#94 busy price services say when to try again", () => {
  it("turns Retry-After into plain words", () => {
    assert.equal(retryGuidance({ retryAfterSeconds: 30 }), " Try again in about 30 seconds.");
    assert.equal(retryGuidance({ retryAfterSeconds: 1 }), " Try again in about 1 second.");
    assert.equal(retryGuidance({ retryAfterSeconds: 300 }), " Try again in about 5 minutes.");
    assert.equal(retryGuidance({ status: 429 }), " The price service has had too many checks. Wait a minute before trying again.");
    assert.equal(retryGuidance({ status: 500 }), "");
    assert.equal(retryGuidance(null), "");
  });
  it("a rate-limited source says it is busy and when to retry", async () => {
    const result = await fetchMarketSourceQuotes({ tcgplayerProductId: "451399", game: "Pokemon TCG", catalogType: "card" }, { now: "2026-10-19T17:00:00.000Z", fetchImpl: async () => new Response("{}", { status: 429, headers: { "content-type": "application/json", "retry-after": "45" } }) });
    const source = result.sources.find((row) => row.id === "tcgplayer");
    assert.equal(source.message, "This source is busy right now. Try again in about 45 seconds. Your saved value is unchanged.");
  });
  it("all three eBay price screens use it", () => {
    assert.ok(read("src/components/MarketSourceComparison.jsx").includes("${retryGuidance(requestError)} Your saved value is unchanged."));
    assert.ok(read("src/components/EbaySoldPriceComparison.jsx").includes("setError(`${requestError.message}${retryGuidance(requestError)}`)"));
    assert.ok(read("src/features/flipScout/screens/EbayDiscoveryScreen.jsx").includes("setError(`${searchError.message}${retryGuidance(searchError)}`)"));
  });
});

describe("#95 failed requests carry a safe request id", () => {
  it("the server gives every request an id and logs only the id, route and error kind", () => {
    const trace = read("backend/src/requestTrace.ts");
    assert.ok(trace.includes("res.setHeader(\"X-Request-Id\", id);"));
    assert.ok(trace.includes("res.statusCode >= 500"));
    assert.ok(trace.includes("console.error(`[request ${requestIdOf(req) || \"untracked\"}] ${req.method} ${route} failed: ${safeErrorSummary(error)}`);"));
    const server = read("backend/src/server.ts");
    assert.ok(server.includes("app.use(assignRequestId);"));
    assert.ok(!server.includes("console.error(error);"));
    assert.ok(!server.includes("details: error instanceof Error ? error.message : String(error)"));
    assert.equal(server.split("logRequestError(").length - 1, 22);
  });
  it("the app keeps the id and shows its first part as a reference", () => {
    const api = read("src/api.js");
    assert.ok(api.includes("Reference: ${requestId.slice(0, 8)}."));
    assert.ok(api.includes("error.status = response.status;"));
  });
});

describe("#93 owner integration status separates set up, working and failing", () => {
  it("a key that is only set up is never called working", () => {
    assert.equal(integrationState({ configured: false }).label, "Not set up");
    assert.equal(integrationState({ configured: true }).label, "Set up, not checked");
    assert.equal(integrationState({ configured: true, verified: true }).label, "Working");
    assert.equal(integrationState({ configured: true, verified: true, failed: true }).label, "Failing");
    assert.equal(integrationState().label, "Not checked");
  });
  it("reads the eBay and sold-price health answers", () => {
    assert.equal(ebayBrowseState({ ok: true, configured: true, healthy: null }).key, "unchecked");
    assert.equal(ebayBrowseState({ ok: true, configured: true, healthy: true }).key, "working");
    assert.equal(ebayBrowseState({ ok: false, configured: false }).key, "missing");
    assert.equal(ebayBrowseState({ ok: false, error: { code: "token_failed" } }).key, "failing");
    assert.equal(ebayBrowseState({ status: "Not Configured", message: "Unavailable here." }).key, "unknown");
    assert.equal(soldPricesState({ ok: true, configured: true }).key, "unchecked");
    assert.equal(soldPricesState({ ok: true, configured: false }).key, "missing");
    assert.equal(soldPricesState({ failed: true }).key, "failing");
    assert.equal(soldPricesState(null).key, "unknown");
  });
  it("the owner Connections section shows the list and reads the server's status field", () => {
    const page = read("src/features/ownerCenter/OwnerCenterPage.jsx");
    assert.ok(page.includes("<IntegrationStatusList ebayHealth={ebayHealth} />"));
    assert.ok(page.includes("status={ebayHealth?.status || ebayHealth?.capabilityStatus || \"Not Configured\"}"));
    assert.ok(read("src/features/ownerCenter/IntegrationStatusList.jsx").includes("it never runs a paid search."));
  });
});

describe("#83 long lists keep keyboard position", () => {
  it("the current page stays focusable and focus never drops when Previous or Next turns off", () => {
    const app = read("src/App.jsx");
    assert.ok(app.includes("                disabled={disabled}\n                onClick={() => goToPage(item)}"));
    assert.ok(app.includes("nav.querySelector('[aria-current=\"page\"]')?.focus({ preventScroll: true });"));
  });
  it("Show more moves focus to the first new item", () => {
    assert.ok(read("src/components/CollectionPortfolioViews.jsx").includes("requestAnimationFrame(() => list?.children?.[first]?.querySelector(\"button\")?.focus({ preventScroll: false }));"));
  });
});

describe("#85 photos hold their place while loading", () => {
  it("a loading photo shows a quiet placeholder in the reserved box", () => {
    assert.match(read("src/components/item-photo.css"), /\.item-photo\[data-photo-state="loading"\] \{ background:/);
  });
});

describe("#88 focus rings are solid and nothing is teal", () => {
  it("focused fields get a solid ring in the theme's main colour", () => {
    const css = read("src/styles/app/20-panel-fixes.css");
    assert.ok(css.includes("outline: 2px solid var(--focus-ring, var(--action-primary)) !important;"));
    assert.ok(css.includes("--cb-teal: var(--accent-teal);"));
  });
  it("no focus ring falls back to teal", () => {
    for (const file of ["src/components/import-copy-review.css", "src/components/market-history-table.css", "src/components/smart-catalog-search.css", "src/pages/market-search-results.css"]) {
      assert.ok(!read(file).includes("#247080"), file);
    }
  });
});

describe("#89 older dialogs fit above the keyboard", () => {
  it("their size follows the visible screen while the keyboard is open", () => {
    const css = read("src/styles/app/20-panel-fixes.css");
    assert.ok(css.includes("html:root body .app[data-keyboard-open=\"true\"][data-theme] :is(.app-confirmation-backdrop, .location-modal-backdrop, .flow-modal-backdrop) > [role=\"dialog\"] {"));
    assert.ok(css.includes("max-height: calc(var(--ops-visual-viewport-height, 100dvh) - 24px) !important;"));
  });
});

describe("#90 Larger text wraps labels instead of cutting them off", () => {
  it("the clipped labels wrap with Larger text", () => {
    assert.ok(read("src/styles/app/20-panel-fixes.css").includes(":root[data-text-size=\"larger\"] body .app[data-theme] :is(.ops-sticky-decision strong, .ops-attention-list strong, .ops-deadline-list strong, .ops-business-strip small) {"));
  });
});

describe("#73 restored drafts say so and can be discarded", () => {
  it("only a draft that differs from a blank form counts as restored", () => {
    const page = read("src/pages/EverydayWorkspaces.jsx");
    assert.ok(page.includes("JSON.stringify({ ...initialValue, ...saved }) !== JSON.stringify(initialValue)"));
    assert.ok(page.includes("const restart = (next) => { clear(); setValue(next); setRestored(false); };"));
    assert.ok(page.includes("const discard = () => restart(initialValue);"));
    assert.ok(page.includes("<QuietButton onClick={discardDraft}>Discard draft</QuietButton>"));
  });
});

describe("#84 catalog caches stay bounded and a changed catalog is fetched again", () => {
  it("the set loader keeps at most its limit and drops the oldest", async () => {
    const fetched = [];
    const manifest = async () => Object.fromEntries(["a", "b", "c"].map((key) => [key, { url: `/assets/set-catalog-${key}-v1.json`, cards: 1, sealed: 0 }]));
    const fetcher = async (url) => { fetched.push(url); const key = url.split("-")[2]; return new Response(JSON.stringify({ schemaVersion: 1, key, products: [{ id: key }] }), { status: 200 }); };
    const load = createSetCatalogLoader({ manifest, fetcher, maxCachedSets: 2 });
    await load("a"); await load("b"); await load("a"); await load("c");
    assert.deepEqual(fetched, ["/assets/set-catalog-a-v1.json", "/assets/set-catalog-b-v1.json", "/assets/set-catalog-c-v1.json"]);
    await load("b");
    assert.equal(fetched.length, 4, "b was the oldest and was dropped, so it loads again");
  });
  it("a set whose content changed has a new file name, so it is never served from the old copy", async () => {
    let version = 1;
    const fetched = [];
    const manifest = async () => ({ a: { url: `/assets/set-catalog-a-v${version}.json`, cards: 1, sealed: 0 } });
    const fetcher = async (url) => { fetched.push(url); return new Response(JSON.stringify({ schemaVersion: 1, key: "a", products: [{ id: url }] }), { status: 200 }); };
    const load = createSetCatalogLoader({ manifest, fetcher });
    assert.equal((await load("a")).products[0].id, "/assets/set-catalog-a-v1.json");
    version = 2;
    assert.equal((await load("a")).products[0].id, "/assets/set-catalog-a-v2.json");
    assert.equal(fetched.length, 2);
  });
  it("the build names each set file by its content, and search answers expire and are capped", () => {
    assert.ok(read("build/setCatalogPlugin.mjs").includes("one content-hashed asset per set"));
    const search = read("src/services/pokemonCatalogSearch.js");
    assert.match(search, /export const CATALOG_SEARCH_CACHE_TTL_MS = [^;]+;/);
    assert.match(search, /const CATALOG_SEARCH_CACHE_MAX_ENTRIES = \d+;/);
    assert.ok(search.includes("pruneMap(catalogRecommendationCache, CATALOG_SEARCH_CACHE_MAX_ENTRIES)"));
    assert.ok(read("src/services/gameCatalog.mjs").includes("while (cache.size > Math.max(1, maxCachedSets))"));
  });
});

describe("#88 no blue or teal colour values in the app's styles (owner: no blue or teal anywhere)", () => {
  const cssFiles = [];
  (function walk(dir) {
    for (const entry of readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { if (!["generated", "data"].includes(entry.name)) walk(rel); }
      else if (entry.name.endsWith(".css")) cssFiles.push(rel);
    }
  })("src");
  const hsl = (r, g, b) => {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    if (!d) return { h: 0, s: 0, l };
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s, l };
  };
  const blueOrTeal = (text) => {
    const found = [];
    for (const m of text.matchAll(/#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/gi)) {
      let rgb;
      if (m[1]) { const x = m[1].length <= 4 ? m[1].split("").map((c) => c + c).join("") : m[1]; rgb = [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)); }
      else rgb = [+m[2], +m[3], +m[4]];
      const c = hsl(...rgb);
      if (c.h >= 165 && c.h <= 245 && c.s >= 0.25 && c.l > 0.06 && c.l < 0.96) found.push(m[0]);
    }
    return found;
  };
  it("checks the whole style tree", () => assert.ok(cssFiles.length > 50, `found ${cssFiles.length} style files`));
  it("no style file has a blue or teal colour", () => {
    const hits = cssFiles.flatMap((file) => blueOrTeal(read(file)).map((value) => `${file}: ${value}`));
    assert.deepEqual(hits, []);
  });
  it("the Find page's inline styles have none either", () => {
    assert.deepEqual(blueOrTeal(read("src/pages/Scout.jsx")), []);
  });
  it("the check itself still catches navy, teal and blue", () => {
    assert.deepEqual(blueOrTeal("a{color:#0b2037;border-color:#48d2d1;background:rgba(47, 149, 177, 0.2)}").length, 3);
    assert.deepEqual(blueOrTeal("a{color:#8A4B1F;background:#17101F;border-color:#F3D987}"), []);
  });
});

describe("#16 catalog search: one count, page and filter rule on every screen that searches", () => {
  const flat = (text) => text.replace(/\s+/g, " ");
  const app = flat(read("src/App.jsx"));
  const loaderStart = app.indexOf("async function loadImportedPokemonCatalog(");
  const loader = app.slice(loaderStart, app.indexOf("function submitUniversalSuggestion(", loaderStart));

  it("another game's rows ignore the Pokémon Language choice (problem 6)", () => {
    assert.equal(catalogRowIsOtherGame({ game: "lorcana" }), true);
    assert.equal(catalogRowIsOtherGame({ game: "pokemon" }), false);
    assert.equal(catalogRowIsOtherGame({}), false, "a row whose game is not recorded counts as Pokémon");
    assert.equal(catalogRowFitsLanguageChoice({ game: "lorcana" }, "Japanese"), true);
    assert.equal(catalogRowFitsLanguageChoice({ game: "pokemon", language: "English" }, "Japanese"), false);
    assert.equal(catalogRowFitsLanguageChoice({ game: "pokemon", language: "Japanese" }, "Japanese"), true);
    assert.match(app, /const matchesLanguage = catalogRowFitsLanguageChoice\(product, catalogLanguageFilter\);/);
    assert.match(loader, /if \(!catalogRowIsOtherGame\(product\)\) \{ if \(!catalogRowFitsSearchLanguage\(product, effectiveLanguage\)\) return false; \}/);
  });

  it("a count says how many of the page the app's own filters kept (problems 4 and 12)", () => {
    const plain = catalogResultCount({ total: 120, loaded: 30, shown: 30, query: "pikachu" });
    assert.equal(plain.headline, "120 catalog results for “pikachu”.");
    assert.equal(plain.filtered, false);
    assert.equal(plain.filterNote, "");
    const narrowed = catalogResultCount({ total: 120, loaded: 30, shown: 12, query: "pikachu" });
    assert.equal(narrowed.filterNote, "12 of the 30 on this page fit your filters.");
    assert.equal(narrowed.allHidden, false);
    const hidden = catalogResultCount({ total: 120, loaded: 30, shown: 0, page: 2 });
    assert.equal(hidden.allHidden, true);
    assert.equal(hidden.emptyTitle, "None of the 30 results on page 2 fit your filters.");
    assert.equal(catalogResultCount({ total: null, loaded: 5, shown: 5, page: 3 }).pageNote, "Showing 5 on page 3.");
    assert.equal(catalogResultCount({ total: null }).headline, "Many catalog results.");
    assert.equal(catalogResultCount({ total: 1, loaded: 1, shown: 4 }).shown, 1, "never more shown than loaded");
    assert.equal(catalogClientFiltersActive({ era: "All", minValue: "" }), false);
    assert.equal(catalogClientFiltersActive({ owned: "Owned" }), true);
    assert.equal(catalogClientFiltersActive({ maxValue: "25" }), true);
  });

  it("the Market and the Catalog page use that count, and the Market says when filters hid the whole page", () => {
    const market = flat(read("src/pages/Market.jsx"));
    assert.match(market, /const marketCount = catalogResultCount\(\{ total: marketResultCount, loaded: catalogPageLoadedCount, shown: catalogPageShownCount, query: submittedQuery, kind: supabaseCatalogStatus\.countKind \}\);/);
    assert.match(market, /catalogSearchHasRun && marketCount\.allHidden \? \(/);
    assert.match(market, /\{catalogFiltersSet && clearCatalogFilters \? <button type="button" onClick=\{clearCatalogFilters\}>Clear filters<\/button> : null\}/);
    assert.match(market, /\(marketPreviewItems\.length \|\| \(catalogSearchHasRun && marketCount\.allHidden\)\)/, "the page buttons stay when the filters hid a page");
    const catalogPage = flat(read("src/features/deferredViews/CatalogWorkspaceContent.jsx"));
    assert.match(catalogPage, /catalogResultCount\(\{ total: catalogResultTotal, loaded: catalogPageLoadedCount, shown: catalogPageShownCount, query: submittedCatalogSearch, page: catalogResultPage, kind: catalogResultCountKind \}\)/);
    assert.match(catalogPage, /onClick=\{\(\) => goToCatalogPage\(catalogResultPage - 1\)\}>Previous page<\/button>/);
    assert.match(catalogPage, /onClick=\{\(\) => goToCatalogPage\(catalogResultPage \+ 1\)\}>Next page<\/button>/);
    assert.doesNotMatch(catalogPage, /paged search results\./);
    assert.match(app, /const catalogPageShownCount = catalogPageLoadedCount \? \(marketCatalogDealFilter === "all" \? tideTradrCatalogRawResults\.length : tideTradrCatalogRawResults\.filter\(\(product\) => catalogProductMatchesMarketDealFilter\(product, marketCatalogDealFilter\)\)\.length\) : 0;/, "the Near Retail tab counts as a filter");
    assert.match(app, /\|\| marketCatalogDealFilter !== "all";/);
  });

  it("every page of a search runs in the mode the first page used (problem 9)", () => {
    assert.equal(catalogSearchModeFor("pikachu"), "general");
    assert.equal(catalogSearchModeFor("4/102"), "cardNumber");
    assert.equal(catalogSearchModeFor("820650851234"), "barcode");
    assert.equal(catalogSearchModeFor("123456"), "barcode", "an id searches like a barcode, as a submit does");
    assert.equal(catalogSearchModeFor("pikachu", "820650851234"), "barcode");
    assert.equal(app.split("mode: catalogSearchModeFor(query, barcode),").length - 1, 3, "both refresh effects and the page buttons");
    assert.ok(!app.includes('mode: barcode ? "barcode" : "general",'));
    assert.match(app, /catalogRarityFilter, catalogLanguageFilter, catalogGame, catalogSort, catalogPageSize, catalogSearchHasRun, catalogRefreshQuery, catalogRefreshBarcode, catalogRefreshCanRun\]\);/, "a game change searches again from the Catalog page too");
  });

  it("changing one of the app's own filters goes back to page 1 (problem 12)", () => {
    assert.match(app, /const catalogClientFilterKey = \[catalogEraFilter, catalogYearFilter, catalogVariantFilter, catalogConditionFilter, catalogGradedFilter, catalogOwnedFilter, catalogWatchlistFilter, catalogHistoryFilter, catalogMinValue, catalogMaxValue, marketCatalogDealFilter\]\.join\("\|"\);/);
    assert.match(app, /if \(\(Number\(supabaseCatalogStatus\.page\) \|\| 1\) <= 1\) return; void goToCatalogPage\(1\);/);
    assert.match(app, /\}, \[catalogClientFilterKey\]\);/);
    const clear = app.slice(app.indexOf("function clearCatalogFilters()"), app.indexOf("function submitCatalogSearch("));
    for (const setter of ["setCatalogKindFilter", "setCatalogSetFilter", "setCatalogEraFilter", "setCatalogOwnedFilter", "setCatalogMinValue", "setCatalogMaxValue", "setMarketCatalogDealFilter"]) {
      assert.ok(clear.includes(`${setter}(`), `Clear filters resets ${setter}`);
    }
    assert.ok(!clear.includes("setCatalogSearch("), "Clear filters keeps the words searched");
  });

  it("every add picker searches on its own, without the Market's hidden filters (problems 10 and 11)", () => {
    assert.match(loader, /const pickerScope = options\.scope === "picker";/);
    for (const [name, rule] of [
      ["type", /options\.productType \?\? \(pickerScope \? "All" : catalogTypeFilter\)/],
      ["set", /options\.setName \?\? \(pickerScope \? "All" : catalogSetFilter\)/],
      ["data", /options\.dataFilter \?\? \(pickerScope \? "All" : catalogDataFilter\)/],
      ["rarity", /options\.rarity \?\? \(pickerScope \? "All" : catalogRarityFilter\)/],
      ["language", /options\.language \?\? \(pickerScope \? CATALOG_SEARCH_LANGUAGE_AUTO : catalogLanguageFilter\)/],
      ["kind", /options\.productGroup \|\| \(pickerScope \? "All" :/],
      ["sort", /sort: pickerScope \? "bestMatch" : catalogSort,/],
    ]) assert.match(loader, rule, `a picker ignores the Market's ${name} filter`);
    assert.match(loader, /const requestRef = pickerScope \? catalogPickerRequestId : supabaseCatalogRequestId;/, "picker and Market searches do not cancel each other");
    assert.match(loader, /if \(pickerScope\) \{ finishPickerSearch\(combinedProducts\); return; \} setCatalogPagedResultIds\(/, "a picker never writes the Market's page");
    assert.match(loader, /product\.sourceType !== "supabase" \|\| catalogPickerIdsRef\.current\.has\(String\(product\.id\)\)/, "the Market's next search keeps an open picker's rows");
    const effect = app.slice(app.indexOf('if (activeFlowModal?.type !== "multiDestinationAdd") return undefined;'));
    assert.match(effect.slice(0, 900), /scope: "picker", \}\); \}, 280\);/);
    assert.match(effect.slice(0, 1100), /\}, \[activeFlowModal\?\.type, multiDestinationStep, multiDestinationMatchSearchOpen, multiDestinationCatalogQuery, catalogPageSize\]\);/, "Market filter changes no longer re-run the picker's search");
    const vaultSearch = app.slice(app.indexOf("function runVaultCatalogSearch("), app.indexOf("function selectVaultCatalogSearchProduct("));
    assert.match(vaultSearch, /scope: "picker",/);
    assert.ok(!vaultSearch.includes("setSubmittedCatalogSearch(") && !vaultSearch.includes("setCatalogSearchHasRun("), "Collect's catalog search leaves the Market's search alone");
    const multi = app.slice(app.indexOf("function runMultiDestinationCatalogSearch("), app.indexOf("function startMultiDestinationManualEntry("));
    assert.match(multi, /scope: "picker", \.\.\.options,/);
    assert.match(flat(read("src/features/deferredViews/AddAnythingContent.jsx")), /forceSearch: true, scope: "picker", \}\);/);
    const picker = app.slice(app.indexOf("function getCatalogPickerResults("), app.indexOf("const scannedMatches = getBestCatalogMatches(cleanQuery, pickerProducts)"));
    assert.match(picker, /catalogPickerQueryKey\(catalogPickerSearch\.query\) === catalogPickerQueryKey\(cleanQuery\)/);
    assert.match(picker, /\(searchedProducts\.length \? searchedProducts : catalogProducts\)\.forEach/);
    assert.ok(!picker.includes("catalogPagedResultIds"), "the picker no longer reads the Market's page");
    assert.equal(catalogPickerQueryKey("  Pikachu   VMAX "), "pikachu vmax");
    const multiView = flat(read("src/features/deferredViews/MultiDestinationContent.jsx"));
    assert.match(multiView, /itemSearchQuery && catalogPickerSearch\.loading \?/);
    assert.ok(!multiView.includes("supabaseCatalogStatus"), "the picker shows its own search's loading state");
    assert.match(app, /\{query && catalogPickerSearch\.loading \? \(/);
  });

  it("the bundled rows and the cached fallback follow the search's filters (problems 5 and 13)", () => {
    assert.match(loader, /const matchingLocalProducts = localMatches\.filter\(fitsLoaderFilters\);/);
    assert.match(loader, /getLocalCatalogSeedMatches\(cleanedSearch \|\| barcode, pageSize, seedProductsForSearch\.filter\(fitsLoaderFilters\)\)/);
    assert.match(loader, /const cachedPool = catalogProducts\.filter\(fitsLoaderFilters\);/);
    assert.match(loader, /totalCount: allCachedMatches\.length, hasMore: page \* pageSize < allCachedMatches\.length,/);
    assert.ok(!loader.includes('catalogDataFilter === "Has image" ? catalogProducts.filter'), "the fallback reads the search's own filters, not the Market's data filter alone");
  });

  it("the Exchange Market Intelligence panel is not on any screen (problem 15)", () => {
    const files = [];
    (function walk(dir) {
      for (const entry of readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })) {
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) { if (!["generated", "data"].includes(entry.name)) walk(rel); }
        else if (/\.(jsx?|mjs)$/.test(entry.name)) files.push(rel);
      }
    })("src");
    assert.ok(files.some((file) => file.endsWith(".jsx")), "the walk reads the screens");
    assert.deepEqual(files.filter((file) => /(?<!function )renderExchangeMarketCatalogSearchSection\(\)/.test(read(file))), []);
  });
});


// #16 (Dec 12 2026): the six search-service problems left after the app's part (problems 1, 2, 3, 7, 8, 14).
// A stand-in database that reads the filters the search sends: eq, neq, gt, ilike, not, in and PostgREST
// or-trees (and(...), not.in, is.null); range and limit cut the rows; count "estimated" is exact under 1,000
// and the planner's guess (estimate) at or above it, as PostgREST does with a 1,000-row cap.
function fakeCatalogDb(tables, { estimate } = {}) {
  const asked = [];
  const likePattern = (value) => new RegExp(`^${String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*")}$`, "i");
  const splitTop = (text) => {
    const parts = [];
    let depth = 0;
    let current = "";
    for (const ch of String(text)) {
      if (ch === "(") depth += 1;
      if (ch === ")") depth -= 1;
      if (ch === "," && depth === 0) { parts.push(current); current = ""; } else current += ch;
    }
    if (current) parts.push(current);
    return parts;
  };
  const cellFits = (row, column, op, value) => {
    const cell = row[column];
    if (op === "eq") return String(cell ?? "") === String(value);
    if (op === "neq") return String(cell ?? "") !== String(value);
    if (op === "gt") return Number(cell) > Number(value);
    if (op === "ilike") return likePattern(value).test(String(cell ?? ""));
    if (op === "is") return value === "null" ? cell === null || cell === undefined : String(cell) === String(value);
    if (op === "in") return splitTop(String(value).replace(/^\(|\)$/g, "")).includes(String(cell ?? ""));
    return true;
  };
  const orItemFits = (row, item) => {
    if (item.startsWith("and(")) return splitTop(item.slice(4, -1)).every((part) => orItemFits(row, part));
    if (item.startsWith("or(")) return splitTop(item.slice(3, -1)).some((part) => orItemFits(row, part));
    const [column, ...rest] = item.split(".");
    const negate = rest[0] === "not";
    if (negate) rest.shift();
    const [op, ...value] = rest;
    const fits = cellFits(row, column, op, value.join("."));
    return negate ? !fits : fits;
  };
  const callFits = (row, [name, ...args]) => {
    if (["eq", "neq", "gt", "ilike"].includes(name)) return cellFits(row, args[0], name, args[1]);
    if (name === "not") return !cellFits(row, args[0], args[1], args[2]);
    if (name === "in") return (args[1] || []).map(String).includes(String(row[args[0]] ?? ""));
    if (name === "or") return splitTop(args[0]).some((item) => orItemFits(row, item));
    return true;
  };
  return {
    asked,
    from(source) {
      const request = { source, calls: [] };
      asked.push(request);
      const query = new Proxy({}, {
        get(_, method) {
          if (method === "then") {
            return (done, fail) => {
              let rows = (tables[source] || []).filter((row) => request.calls.every((call) => callFits(row, call)));
              const options = request.calls.find(([name]) => name === "select")?.[2] || {};
              const total = rows.length;
              const count = !options.count ? null : options.count === "exact" || total < 1000 ? total : estimate ?? total;
              if (options.head) return Promise.resolve({ data: null, error: null, count }).then(done, fail);
              const range = request.calls.find(([name]) => name === "range");
              if (range) rows = rows.slice(range[1], range[2] + 1);
              const limit = request.calls.find(([name]) => name === "limit");
              if (limit) rows = rows.slice(0, limit[1]);
              return Promise.resolve({ data: rows, error: null, count }).then(done, fail);
            };
          }
          return (...args) => { request.calls.push([method, ...args]); return query; };
        },
      });
      return query;
    },
  };
}

describe("#16 the catalog search service: full pages, steady counts, one catalog per search (problems 1, 2, 3, 7, 8, 14)", () => {
  const flat = (text) => text.replace(/\s+/g, " ");
  // Each scenario searches its own words: the search keeps a cache by words, filters and page.
  let service;
  const loadService = async () => {
    if (service) return service;
    const out = new URL("../artifacts/qa/tracker-16/", import.meta.url);
    mkdirSync(out, { recursive: true });
    const outfile = fileURLToPath(new URL("catalog-search.mjs", out));
    await build({ entryPoints: [fileURLToPath(new URL("../src/services/pokemonCatalogSearch.js", import.meta.url))], bundle: true, outfile, format: "esm", platform: "node", define: { "import.meta.env": "{}" }, logLevel: "error" });
    service = await import(`${pathToFileURL(outfile)}?tracker16`);
    return service;
  };
  const pokemon = (id, fields) => ({ id, category: "Pokemon", game: "pokemon", language: "English", set_name: "Test Set", ...fields });
  const viewRequests = (db, view) => db.asked.filter((request) => request.source === view && !request.calls.some(([name, , options]) => name === "select" && options?.head));
  const ids = (result) => result.rows.map((row) => row.id);

  it("Cards, Sealed and Other are filtered in the database, so every page is full and the count is the database's (problem 1)", async () => {
    const { searchPokemonCatalog, CATALOG_SEARCH_VIEW, catalogRowFitsSearchFilters } = await loadService();
    const cards = Array.from({ length: 60 }, (_, index) => pokemon(`card-${index}`, { name: `Pikachu ${index}`, catalog_item_type: "card", card_number: String(index + 1), rarity: "Common" }));
    const sealed = [1, 2, 3].map((index) => pokemon(`box-${index}`, { name: `Pikachu Collection Box ${index}`, catalog_item_type: "sealed", product_type: "Collection Box", is_sealed: true }));
    // Sealed with a rarity: the older rule called it a card and dropped it from a Sealed page.
    const fossil = pokemon("fossil", { name: "Pikachu Fossil Puzzle", catalog_item_type: "sealed", rarity: "None", is_sealed: true });
    const codeCards = [1, 2].map((index) => pokemon(`code-${index}`, { name: `Code Card - Pikachu Tin ${index}`, catalog_item_type: "sealed", is_sealed: true }));
    const db = fakeCatalogDb({ [CATALOG_SEARCH_VIEW]: [...cards, ...sealed, fossil, ...codeCards] });

    const sealedPage1 = await searchPokemonCatalog({ supabase: db, query: "pikachu", productGroup: "Sealed", pageSize: 2, force: true });
    assert.equal(sealedPage1.rows.length, 2, "a full page");
    assert.equal(sealedPage1.count, 4, "three boxes and the fossil; code cards count with cards");
    assert.equal(sealedPage1.hasMore, true);
    const sealedPage2 = await searchPokemonCatalog({ supabase: db, query: "pikachu", productGroup: "Sealed", page: 2, pageSize: 2, force: true });
    assert.equal(sealedPage2.rows.length, 2);
    assert.equal(sealedPage2.hasMore, false);
    assert.deepEqual([...ids(sealedPage1), ...ids(sealedPage2)].sort(), ["box-1", "box-2", "box-3", "fossil"]);

    const cardsPage1 = await searchPokemonCatalog({ supabase: db, query: "pikachu", productGroup: "Cards", pageSize: 50, force: true });
    assert.equal(cardsPage1.rows.length, 50);
    assert.equal(cardsPage1.count, 62, "60 cards and 2 code cards");
    const cardsPage2 = await searchPokemonCatalog({ supabase: db, query: "pikachu", productGroup: "Cards", page: 2, pageSize: 50, force: true });
    assert.equal(cardsPage2.rows.length, 12);
    assert.equal(cardsPage2.hasMore, false);
    const other = await searchPokemonCatalog({ supabase: db, query: "pikachu", productGroup: "Other", pageSize: 50, force: true });
    assert.deepEqual(other.rows, []);
    assert.equal(other.count, 0);

    const filters = viewRequests(db, CATALOG_SEARCH_VIEW).flatMap((request) => request.calls.filter(([name]) => name === "or" || name === "not" || name === "eq").map((call) => call.slice(1).join(" ")));
    assert.ok(filters.includes("catalog_item_type.eq.card,and(catalog_item_type.eq.sealed,name.ilike.%code card%)"), "Cards");
    assert.ok(filters.includes("catalog_item_type sealed") && filters.includes("name ilike %code card%"), "Sealed");
    assert.ok(filters.includes("catalog_item_type.is.null,catalog_item_type.not.in.(card,sealed)"), "Other");

    assert.equal(catalogRowFitsSearchFilters(fossil, { productGroup: "Sealed" }), true);
    assert.equal(catalogRowFitsSearchFilters(codeCards[0], { productGroup: "Cards" }), true);
    assert.equal(catalogRowFitsSearchFilters(codeCards[0], { productGroup: "Sealed" }), false);
  });

  it("a ranked search (several words) ranks one window and pages through it: the same count on every page (problem 2)", async () => {
    const { searchPokemonCatalog, CATALOG_SEARCH_VIEW } = await loadService();
    // "etb" also searches "elite trainer box": two search terms, ranked by the app.
    const rows = Array.from({ length: 200 }, (_, index) => pokemon(`etb-${index}`, { name: `Eevee Elite Trainer Box ${index}`, catalog_item_type: "sealed", product_type: "Elite Trainer Box", is_sealed: true }));
    const db = fakeCatalogDb({ [CATALOG_SEARCH_VIEW]: rows });
    const pages = [];
    for (const page of [1, 2, 3, 4]) pages.push(await searchPokemonCatalog({ supabase: db, query: "eevee etb", mode: catalogSearchModeFor("eevee etb"), page, pageSize: 50, force: true }));
    assert.deepEqual(pages.map((result) => result.count), [180, 180, 180, 180], "before, the window grew with the page and so did the count");
    assert.deepEqual(pages.map((result) => result.countKind), ["atLeast", "atLeast", "atLeast", "atLeast"], "the window was full: at least that many");
    assert.deepEqual(pages.map((result) => result.rows.length), [50, 50, 50, 30]);
    assert.deepEqual(pages.map((result) => result.hasMore), [true, true, true, false]);
    assert.equal(new Set(pages.flatMap(ids)).size, 180, "no row on two pages");
    const ranges = viewRequests(db, CATALOG_SEARCH_VIEW).map((request) => request.calls.find(([name]) => name === "range")).filter(Boolean);
    assert.deepEqual(ranges.map(([, from, to]) => [from, to]), [[0, 179]], "one window, read once, shared by the pages");
  });

  it("a one-word search is paged by the database, and a count of 1,000 or more says it is a guess (problem 3)", async () => {
    const { searchPokemonCatalog, CATALOG_SEARCH_VIEW } = await loadService();
    const few = Array.from({ length: 120 }, (_, index) => pokemon(`ev-${index}`, { name: `Eevee ${index}`, catalog_item_type: "card", card_number: String(index + 1) }));
    let db = fakeCatalogDb({ [CATALOG_SEARCH_VIEW]: few });
    const first = await searchPokemonCatalog({ supabase: db, query: "eevee", pageSize: 50, force: true });
    assert.equal(first.count, 120);
    assert.equal(first.countKind, "exact");
    assert.equal(first.hasMore, true);
    assert.deepEqual(viewRequests(db, CATALOG_SEARCH_VIEW).map((request) => request.calls.find(([name]) => name === "range")?.slice(1)), [[0, 50]], "one row past the page says whether there is another");
    const last = await searchPokemonCatalog({ supabase: db, query: "eevee", page: 3, pageSize: 50, force: true });
    assert.equal(last.rows.length, 20);
    assert.equal(last.hasMore, false);
    assert.equal(last.count, 120);

    const many = Array.from({ length: 1200 }, (_, index) => pokemon(`en-${index}`, { name: `Energy ${index}`, catalog_item_type: "card", card_number: String(index + 1) }));
    db = fakeCatalogDb({ [CATALOG_SEARCH_VIEW]: many }, { estimate: 3400 });
    const guessed = await searchPokemonCatalog({ supabase: db, query: "energy", pageSize: 50, force: true });
    assert.equal(guessed.count, 3400);
    assert.equal(guessed.countKind, "estimate");
    assert.equal(guessed.hasMore, true);
    const end = await searchPokemonCatalog({ supabase: db, query: "energy", page: 24, pageSize: 50, force: true });
    assert.deepEqual([end.rows.length, end.hasMore, end.count, end.countKind], [50, false, 1200, "exact"], "the last page knows the total");
  });

  it("every page of a search reads the catalog its first page read: any language, other games (problem 7)", async () => {
    const { searchPokemonCatalog, CATALOG_SEARCH_VIEW, ALL_GAMES_SEARCH_VIEW } = await loadService();
    const japanese = Array.from({ length: 70 }, (_, index) => pokemon(`jp-${index}`, { name: `Snorlax ${index}`, catalog_item_type: "card", language: "Japanese", card_number: String(index + 1) }));
    let db = fakeCatalogDb({ [CATALOG_SEARCH_VIEW]: japanese });
    const page1 = await searchPokemonCatalog({ supabase: db, query: "snorlax", pageSize: 50, force: true });
    const page2 = await searchPokemonCatalog({ supabase: db, query: "snorlax", page: 2, pageSize: 50, force: true });
    assert.deepEqual([page1.rows.length, page1.searchedLanguage, page1.hasMore], [50, "", true]);
    assert.deepEqual([page2.rows.length, page2.searchedLanguage], [20, ""], "before, page 2 searched English again and came back empty");

    const english = Array.from({ length: 60 }, (_, index) => pokemon(`jig-${index}`, { name: `Jigglypuff ${index}`, catalog_item_type: "card", card_number: String(index + 1) }));
    const japaneseToo = english.map((row) => ({ ...row, id: `jp-${row.id}`, language: "Japanese" }));
    db = fakeCatalogDb({ [CATALOG_SEARCH_VIEW]: [...english, ...japaneseToo] });
    const englishPage2 = await searchPokemonCatalog({ supabase: db, query: "jigglypuff", page: 2, pageSize: 50, force: true });
    assert.deepEqual([englishPage2.rows.length, englishPage2.searchedLanguage], [10, "English"], "English matched: page 2 stays English");

    const luffy = Array.from({ length: 60 }, (_, index) => ({ id: `op-${index}`, name: `Luffy ${index}`, category: "One Piece", game: "one-piece", language: "English", catalog_item_type: "card", card_number: String(index + 1) }));
    db = fakeCatalogDb({ [CATALOG_SEARCH_VIEW]: [], [ALL_GAMES_SEARCH_VIEW]: luffy });
    const othersPage2 = await searchPokemonCatalog({ supabase: db, query: "luffy", page: 2, pageSize: 50, force: true, game: "auto" });
    assert.deepEqual([othersPage2.rows.length, othersPage2.searchedGame], [10, "others"], "Pokémon has nothing on any page: page 2 is the other games' page 2");
  });

  it("a barcode or ID search pages through its matches instead of repeating page 1 (problem 8)", async () => {
    const { searchPokemonCatalog, CATALOG_SEARCH_VIEW } = await loadService();
    const rows = Array.from({ length: 70 }, (_, index) => pokemon(`bc-${index}`, { name: `Shared Barcode Item ${index}`, catalog_item_type: "sealed", barcode: "820650851234", is_sealed: true }));
    const db = fakeCatalogDb({ [CATALOG_SEARCH_VIEW]: rows });
    const first = await searchPokemonCatalog({ supabase: db, query: "820650851234", barcode: "820650851234", mode: "barcode", pageSize: 50, force: true });
    const second = await searchPokemonCatalog({ supabase: db, query: "820650851234", barcode: "820650851234", mode: "barcode", page: 2, pageSize: 50, force: true });
    assert.deepEqual([first.rows.length, first.count, first.hasMore], [50, 70, true]);
    assert.deepEqual([second.rows.length, second.count, second.hasMore], [20, 70, false]);
    assert.equal(ids(first).filter((id) => ids(second).includes(id)).length, 0, "page 2 is not page 1 again");
  });

  it("suggestions search the box's game and language, and its filters reach the bundled suggestions too (problem 14)", async () => {
    const { getCatalogRecommendations, getCachedCatalogRecommendations, catalogRowFitsSearchFilters, ALL_GAMES_SEARCH_VIEW, CATALOG_SEARCH_VIEW } = await loadService();
    const scar = { id: "lor-1", name: "Scar - Mastermind", category: "Disney Lorcana", game: "lorcana", language: "English", catalog_item_type: "card", card_number: "1" };
    const db = fakeCatalogDb({ [CATALOG_SEARCH_VIEW]: [], [ALL_GAMES_SEARCH_VIEW]: [scar] });
    const result = await getCatalogRecommendations({ supabase: db, query: "mastermind", game: "lorcana", limit: 5 });
    assert.ok(result.suggestions.some((suggestion) => suggestion.product?.id === "lor-1"));
    assert.ok(viewRequests(db, ALL_GAMES_SEARCH_VIEW).every((request) => request.calls.some(([name, column, value]) => name === "eq" && column === "game" && value === "lorcana")));
    assert.ok(getCachedCatalogRecommendations({ query: "mastermind", limit: 5, game: "lorcana" }));
    assert.equal(getCachedCatalogRecommendations({ query: "mastermind", limit: 5 }), null, "a Pokémon box does not reuse a Lorcana box's suggestions");

    const englishPikachu = { name: "Pikachu", game: "pokemon", language: "English", catalog_item_type: "card", marketPrice: 2 };
    assert.equal(catalogRowFitsSearchFilters(englishPikachu, { language: "Japanese" }), false);
    assert.equal(catalogRowFitsSearchFilters(scar, { language: "Japanese" }), true, "other games are filed in English and ignore the Language choice");
    assert.equal(catalogRowFitsSearchFilters(englishPikachu, { game: "others" }), false);
    assert.equal(catalogRowFitsSearchFilters(englishPikachu, { game: "auto" }), true);
    assert.equal(catalogRowFitsSearchFilters(englishPikachu, { productGroup: "Sealed" }), false);
    assert.equal(catalogRowFitsSearchFilters(englishPikachu, { dataFilter: "Missing price" }), false);

    const box = flat(read("src/components/SmartCatalogSearchBox.jsx"));
    assert.match(box, /\.filter\(\(result\) => catalogRowFitsSearchFilters\(result\.item \|\| \{\}, \{ productGroup, dataFilter, game, language \}\)\)/);
    assert.match(box, /\.filter\(\(suggestion\) => typeof suggestionFilter !== "function" \|\| suggestionFilter\(suggestion\)\)/, "a box's own filter reaches the bundled suggestions");
    assert.match(box, /dataFilter, game, language, mapRow: mapRowRef\.current,/);
    assert.match(box, /getCachedCatalogRecommendations\(\{ query: deferredValue, productGroup, dataFilter, limit: maxSuggestions, game, language \}\)/);
    assert.match(flat(read("src/App.jsx")), /dataFilter=\{catalogDataFilter\} game=\{catalogGame\} language=\{catalogLanguageFilter\}/, "the Market's box follows its Game and Language choices");
  });

  it("the count says when it is a guess or a floor, on the Market, the Catalog page and the status line (problem 3)", () => {
    assert.equal(catalogCountWords(120), "120");
    assert.equal(catalogCountWords(3400, "estimate"), "about 3400");
    assert.equal(catalogCountWords(180, "atLeast"), "at least 180");
    assert.equal(catalogCountWords(null, "estimate"), "many");
    assert.equal(catalogResultCount({ total: 3400, kind: "estimate", query: "energy" }).headline, "About 3400 catalog results for “energy”.");
    assert.equal(catalogResultCount({ total: 180, kind: "atLeast" }).headline, "At least 180 catalog results.");
    assert.equal(catalogResultCount({ total: 120 }).countLabel, "120");
    const market = flat(read("src/pages/Market.jsx"));
    assert.match(market, /\$\{marketCount\.countLabel\} results/);
    const app = flat(read("src/App.jsx"));
    assert.match(app, /of \$\{catalogCountWords\(totalCount, countKind\)\} catalog matches\./);
    assert.match(app, /catalogResultCountKind: supabaseCatalogStatus\.countKind \|\| "exact",/);
  });
});
