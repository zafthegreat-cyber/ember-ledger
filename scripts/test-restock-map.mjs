// Restock map rows (src/features/restocks/restockMapRows.js): which stores get
// pins, in what order, and that only the latest recent public report is used.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRestockMapRows, describeLatestReport, RESTOCK_MAP_RECENT_HOURS } from "../src/features/restocks/restockMapRows.js";
import { CITY_ONLY_ZOOM, openingAfterReports, openingView } from "../src/features/restocks/restockMapOpening.mjs";

const now = Date.parse("2026-11-17T18:00:00Z");
const hoursAgo = (h) => new Date(now - h * 3600000).toISOString();
const stores = [
  { id: "a", name: "Alpha Target", city: "Norfolk", state: "VA", latitude: 36.85, longitude: -76.28 },
  { id: "b", name: "Beta Games", city: "Chesapeake", state: "VA" },
  { id: "c", name: "Gamma Walmart", city: "Suffolk", state: "VA", latitude: 36.72, longitude: -76.58 },
  { id: "d", name: "No place" },
  { id: "a", name: "Duplicate" },
];

test("stores with a recent report come first, then followed, then exact, then by-city", () => {
  const rows = buildRestockMapRows({ stores, now, isFollowed: (s) => s.id === "b",
    reports: [{ storeId: "c", status: "confirmed", productName: "Booster box", observedAt: hoursAgo(3) }] });
  assert.deepEqual(rows.map((r) => r.id), ["c", "b", "a"]);
  assert.equal(rows[0].report.productName, "Booster box");
  assert.equal(rows[1].exact, false);
  assert.equal(rows[1].latitude, undefined, "no invented coordinates; the map places by city");
  assert.equal(rows.some((r) => r.id === "d"), false, "a store with no coordinates and no city is left off");
});

test("only the latest public report inside the window is used", () => {
  const rows = buildRestockMapRows({ stores, now, reports: [
    { storeId: "a", productName: "Old", observedAt: hoursAgo(RESTOCK_MAP_RECENT_HOURS + 1) },
    { storeId: "a", productName: "Private", observedAt: hoursAgo(1), visibility: "private" },
    { storeId: "a", productName: "Archived", observedAt: hoursAgo(1), archivedAt: hoursAgo(0.5) },
    { storeId: "a", productName: "Earlier", observedAt: hoursAgo(20) },
    { storeId: "a", productName: "Latest", observedAt: hoursAgo(5) },
    { storeId: "a", productName: "Future", observedAt: hoursAgo(-5) },
  ] });
  assert.equal(rows.find((r) => r.id === "a").report.productName, "Latest");
  const none = buildRestockMapRows({ stores, now, reports: [{ storeId: "a", productName: "Old", observedAt: hoursAgo(72) }] });
  assert.equal(none.find((r) => r.id === "a").report, null);
});

test("pin limit and report wording", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, name: `Store ${i}`, city: "Norfolk" }));
  assert.equal(buildRestockMapRows({ stores: many, now }).length, 12);
  assert.match(describeLatestReport(null).headline, /No report/);
  assert.match(describeLatestReport({ status: "confirmed", productName: "ETB", observedAt: hoursAgo(2) }, now).headline, /^Confirmed/);
  const empty = describeLatestReport({ reportType: "no_stock", productName: "ETB", observedAt: hoursAgo(2) }, now);
  assert.equal(empty.tone, "empty");
  assert.doesNotMatch(JSON.stringify(describeLatestReport({ status: "reported", productName: "ETB", quantity: 14, observedAt: hoursAgo(2) }, now)), /14/, "no stock quantities");
});

test("competitive wiring: follow from the map, wants become alerts, value on Home", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const card = read("src/features/restocks/RestockMapCard.jsx");
  assert.match(card, /Follow for free alerts/);
  assert.match(card, /onFollowStore\(selected\.store\)/);
  const app = read("src/App.jsx");
  assert.match(app, /onFollowStore: \(store\) => favoriteSearchStore\(store\)/);
  assert.match(app, /addSavedSearch\(savedSearches, product\.name, \{ label: "From your wants" \}\)/);
  const home = read("src/pages/OperationsHome.jsx");
  assert.match(home, /!kidSafeView && collectionWorth\.knownCount > 0/, "no money shown in the kid-safe view");
});

test("wiring: Find > Restocks loads the state's store directory and the map waits for it", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const app = read("src/App.jsx");
  // Nov 27 2026: a fresh visit showed only five hand-typed stores, at guessed spots.
  assert.match(app, /\(activeTab === "flipScout" && flipScoutView === "restocks"\) \|\|/, "the directory loads on Find > Restocks");
  assert.match(app, /storesLoading: storeDirectorySeedStatus === "idle" \|\| storeDirectorySeedStatus === "loading"/);
  assert.match(read("src/features/flipScout/screens/RestocksScreen.jsx"), /storesLoading=\{Boolean\(restockMap\.storesLoading\)\}/);
  const card = read("src/features/restocks/RestockMapCard.jsx");
  assert.match(card, /pins=\{storesLoading \? \[\] : pins\}/, "no guessed pins while the directory loads");
  assert.match(read("src/features/restocks/restockMapOpening.mjs"), /busiestPoints\(/, "with nothing reported or followed it opens on the busiest town");
  assert.doesNotMatch(card, /maxPins: 60\b/, "pins follow the map instead of a fixed 60");
});

const pin = (id, lat, lng, extra = {}) => ({ id, lat, lng, estimated: false, followed: false, ...extra, row: { report: extra.report || null } });
const norfolk = [pin("n1", 36.85, -76.28), pin("n2", 36.86, -76.27), pin("n3", 36.84, -76.29)];

test("opening view: the chosen area, else reported or followed stores, else the busiest town", () => {
  const area = { lat: 33.4, lng: -111.9 };
  assert.deepEqual(openingView(norfolk, { area, radius: 10 }), { center: area, zoom: 11, firstId: "n1" });
  const quiet = openingView([pin("f1", 38.85, -77.3), ...norfolk]);
  assert.deepEqual(quiet.fit.map((item) => item.id).sort(), ["n1", "n2", "n3"], "nothing reported: the busiest town");
  const reported = openingView([pin("f1", 38.85, -77.3, { report: {} }), ...norfolk]);
  assert.deepEqual([reported.fit.map((item) => item.id), reported.firstId], [["f1"], "f1"]);
  const followed = openingView([pin("f1", 38.85, -77.3, { followed: true, estimated: true }), ...norfolk]);
  assert.deepEqual([followed.firstId, followed.maxZoom], ["f1", CITY_ONLY_ZOOM], "a store placed by city opens on the town, not closer");
  assert.equal(openingView([]).firstId, "");
});

test("reports that load after the map opened change where it opens, once there is one to show", () => {
  const opening = { ...openingView(norfolk), key: "stores:ready" };
  assert.deepEqual(openingAfterReports(opening, norfolk), {}, "no reported or followed store: nothing changes");
  assert.deepEqual(openingAfterReports(opening, []), {});
  const late = [pin("f1", 38.85, -77.3, { report: {} }), ...norfolk];
  const moved = openingAfterReports(opening, late);
  assert.deepEqual([moved.firstId, moved.fit.map((item) => item.id)], ["f1", ["f1"]]);
  assert.notEqual(moved.key, opening.key, "a new key is what moves the map");
  const known = { ...openingView(late), key: "stores:ready" };
  assert.deepEqual(openingAfterReports(known, late), {}, "already opened there: the map stays put");
  const area = { lat: 36.85, lng: -76.28 };
  const inArea = openingAfterReports({ ...openingView(norfolk, { area }), key: "area:x" }, [pin("n2", 36.86, -76.27, { report: {} }), norfolk[0]], { area });
  assert.deepEqual(inArea, { firstId: "n2" }, "with an area chosen only the store shown changes; the map stays on the area");
});

test("wiring: Find > Restocks loads reports and tells the map when they are in", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const app = read("src/App.jsx");
  // Dec 13 2026: reports and followed stores loaded only on Scout, so a fresh visit to the map had neither.
  assert.match(app, /const restockMapOpen = activeTab === "flipScout" && flipScoutView === "restocks";/);
  assert.match(app, /const scoutDataNeeded = activeTab === "scout" \|\| restockMapOpen \|\|/);
  assert.match(app, /\}, \[activeTab, flipScoutView, adminToolsVisible,/, "switching to Restocks inside Find loads them too");
  // From the moment you are signed in: an admin sees the map before the profile (and so the load) is ready.
  assert.match(app, /reportsLoading: signedInWithSupabase && !guestPreviewActive && !scoutBackendSync\.loaded && !scoutBackendSync\.error/);
  assert.match(read("src/features/flipScout/screens/RestocksScreen.jsx"), /reportsLoading=\{Boolean\(restockMap\.reportsLoading\)\}/);
});

test("with a chosen area, only nearby stores show, nearest first, followed stores kept", () => {
  const austin = { lat: 30.2672, lng: -97.7431, city: "Austin", state: "TX" };
  const stores = [
    { id: "far", name: "Virginia Beach Target", city: "Virginia Beach", state: "VA", latitude: 36.85, longitude: -75.98 },
    { id: "near", name: "Round Rock Target", city: "Round Rock", state: "TX", latitude: 30.5083, longitude: -97.6789 },
    { id: "closer", name: "Austin Walmart", city: "Austin", state: "TX", latitude: 30.30, longitude: -97.74 },
    { id: "nocoords", name: "Austin GameStop", city: "Austin", state: "TX" },
    { id: "followed-far", name: "Richmond Best Buy", city: "Richmond", state: "VA", latitude: 37.54, longitude: -77.43 },
  ];
  const rows = buildRestockMapRows({ stores, isFollowed: (store) => store.id === "followed-far", area: austin, radius: 25 });
  const ids = rows.map((row) => row.id);
  assert.ok(!ids.includes("far"), "stores outside the radius are left off");
  assert.ok(ids.includes("followed-far"), "followed stores always stay");
  assert.ok(ids.includes("nocoords"), "a store in the chosen city counts as nearby");
  assert.ok(ids.indexOf("closer") < ids.indexOf("near"), "nearest first");
  assert.equal(buildRestockMapRows({ stores: [stores[0]], area: austin }).length, 0, "nothing nearby gives an empty map, not far-away pins");
  assert.equal(buildRestockMapRows({ stores: [stores[0]] }).length, 1, "with no area chosen every store can show");
});

test("with no area, the map keeps to the Restocks state, so states viewed earlier never crowd it out", () => {
  const stores = [
    { id: "va", name: "Norfolk Target", city: "Norfolk", stateCode: "VA", state: "Virginia", latitude: 36.85, longitude: -76.28 },
    { id: "tx", name: "Austin Walmart", city: "Austin", stateCode: "TX", state: "Texas", latitude: 30.3, longitude: -97.74 },
    { id: "tx-followed", name: "Dallas Best Buy", city: "Dallas", state: "TX", latitude: 32.78, longitude: -96.8 },
    { id: "unknown", name: "Saved shop", city: "Somewhere", latitude: 37, longitude: -77 },
  ];
  const isFollowed = (store) => store.id === "tx-followed";
  const ids = buildRestockMapRows({ stores, isFollowed, stateCode: "VA", maxPins: 50 }).map((row) => row.id);
  assert.deepEqual(ids.sort(), ["tx-followed", "unknown", "va"], "other states' stores stay off; followed stores and stores with no state stay on");
  assert.equal(buildRestockMapRows({ stores, stateCode: "va", maxPins: 50 }).length, 2, "the state code is not case-sensitive");
  const austin = { lat: 30.2672, lng: -97.7431, city: "Austin", state: "TX" };
  assert.deepEqual(buildRestockMapRows({ stores, area: austin, stateCode: "VA", maxPins: 50 }).map((row) => row.id), ["tx"], "a chosen area wins over the state: nearby stores in any state show");
  // 7,000 stores in two states: the cut never drops the picked state's stores.
  const many = [
    ...Array.from({ length: 4000 }, (_, i) => ({ id: `t${i}`, name: `A Texas store ${i}`, city: "Austin", state: "TX", latitude: 30.3, longitude: -97.7 })),
    ...Array.from({ length: 3000 }, (_, i) => ({ id: `v${i}`, name: `Z Virginia store ${i}`, city: "Norfolk", state: "VA", latitude: 36.8, longitude: -76.3 })),
  ];
  const picked = buildRestockMapRows({ stores: many, stateCode: "VA", maxPins: 6000 });
  assert.equal(picked.length, 3000);
  assert.ok(picked.every((row) => row.id.startsWith("v")));
});

test("a store with no city shows the nearby town as \"Near <town>\", never as its city", async () => {
  const { storeAreaLabel } = await import("../src/features/restocks/restockMapRows.js");
  assert.equal(storeAreaLabel({ city: "Mesa", state: "AZ", nearCity: "Gilbert" }), "Mesa, AZ");
  assert.equal(storeAreaLabel({ state: "AZ", nearCity: "Gilbert" }), "Near Gilbert, AZ");
  assert.equal(storeAreaLabel({ state: "AZ" }), "AZ");
  const [row] = buildRestockMapRows({ stores: [{ id: "g", name: "Target", state: "AZ", nearCity: "Gilbert", latitude: 33.35, longitude: -111.79 }] });
  assert.equal(row.area, "Near Gilbert, AZ");
  assert.equal(row.city, "", "the row's city stays empty");
  const { readFileSync } = await import("node:fs");
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  assert.match(read("src/features/flipScout/screens/RestocksScreen.jsx"), /stateCode=\{restockMap\.stateCode/);
  assert.match(read("src/App.jsx"), /stateCode: storeDirectoryState \}/);
});

test("wiring: the map's stores stay the same between renders, and Find opens with Restocks in it", async () => {
  // Dec 13 2026: the follow check and the store list were new on every render, so folding the header
  // away while scrolling rebuilt all 2,300 stores on the map.
  const { readFileSync } = await import("node:fs");
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const app = read("src/App.jsx");
  assert.match(app, /^function isWatchedEmberStore\(/m, "defined outside App");
  assert.match(app, /const restockMapStores = useMemo\(/);
  assert.match(app, /restockMap=\{flipScoutView === "restocks" \? \{ stores: restockMapStores, reports: scoutSnapshot\.reports \|\| NO_REPORTS, isFollowed: isWatchedEmberStore,/);
  assert.match(app, /const FlipScoutPage = lazyWithPreload\(/);
  assert.match(read("src/features/flipScout/FlipScoutPage.jsx"), /^import RestocksScreen from "\.\/screens\/RestocksScreen\.jsx";/m, "no second placeholder inside Find");
  assert.match(read("src/features/restocks/RestockSlippyMap.jsx"), /if \(base === "vector"\) import\("\.\/vectorBaseMap\.js"\)/, "the map's code loads alongside the stores");
});
