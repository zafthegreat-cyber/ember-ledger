import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, readdir, mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { parse } from "espree";
import { validateLaunchConfig } from "./check-launch-config.mjs";
import { storeDirectoryManifest, prepareStoreDirectory } from "./prepare-store-directory.mjs";
import { US_STATES } from "../src/data/usStates.js";
import { createStockScreenshotPatch } from "../src/utils/stockScreenshotDraft.mjs";
const { syncStateStores, storeChainForTags, osmStoreFromElement, dedupeNearbyStores } = createRequire(import.meta.url)("./sync-catalog-prices-stores.cjs");
const publicConfig = { VITE_SUPABASE_URL: "https://gxsfququorfczvhrkudl.supabase.co", VITE_SUPABASE_ANON_KEY: "sb_publishable_synthetic_test_value" };

test("screenshot review accepts a manual store in every state without inventing a directory ID or stock confirmation", () => {
  const now = new Date(2026, 10, 8, 12).getTime();
  const choices = { platform: "discord", reportDate: "2026-11-08", reportTime: "10:00", observedTimeConfirmed: true, reportType: "no_stock", productName: "Pokemon booster packs", productCategory: "Pokemon TCG", storeId: "" };
  for (const state of US_STATES) {
    const result = createStockScreenshotPatch({}, { ...choices, manualStore: { name: "Synthetic manual shop", city: "Richmond", state: state.code } }, { stores: [], now });
    assert.equal(result.ok, true, state.code);
    assert.equal(result.patch.storeId, "");
    assert.equal(result.patch.state, state.code);
    assert.equal(result.patch.city, "Richmond");
    assert.equal(result.patch.visibility, "private_from_map");
    assert.equal(result.patch.storeConfirmed, false);
    assert.equal(result.patch.verified, false);
    assert.equal(result.patch.sourceType, "text_screenshot");
    assert.equal(result.patch.marketPrice, undefined);
  }
  for (const manualStore of [{ name: "", city: "Austin", state: "TX" }, { name: "Shop", city: "", state: "TX" }, { name: "Shop", city: "Austin", state: "ZZ" }]) assert.equal(createStockScreenshotPatch({}, { ...choices, manualStore }, { now }).ok, false);
  const draft = Object.freeze({ storeId: "original", state: "VA", city: "Norfolk", storeName: "Keep this shop", manualLocation: "", marketPrice: 81.05 });
  const options = { stores: [{ id: "original", name: "Keep this shop", state: "VA", city: "Norfolk" }], now };
  const selected = { ...choices, manualStore: { name: "New shop", city: "Austin", state: "TX" } };
  const kept = createStockScreenshotPatch(draft, selected, options);
  assert.ok(kept.ok); assert.equal(kept.patch.storeId, undefined);
  const replaced = createStockScreenshotPatch(draft, { ...selected, replaceEnteredFields: true }, options);
  assert.ok(replaced.ok); assert.equal(replaced.patch.storeId, ""); assert.equal(replaced.patch.state, "TX");
  assert.equal(draft.marketPrice, 81.05);
});

test("release configuration accepts public app config and rejects missing accounts, other origins, secrets and QA bypasses", () => {
  assert.equal(validateLaunchConfig(publicConfig).testBypassesDisabled, true);
  for (const change of [{ VITE_SUPABASE_URL: "" }, { VITE_SUPABASE_URL: "http://gxsfququorfczvhrkudl.supabase.co" }, { VITE_SUPABASE_URL: "https://other.supabase.co" }, { VITE_SUPABASE_ANON_KEY: "sb_secret_never-print" }, { VITE_SUPABASE_ANON_KEY: "" }, { VITE_SUPABASE_SERVICE_ROLE_KEY: "never-print" }, { VITE_API_BASE_URL: "http://localhost:3000" }, { VITE_BETA_LOCAL_MODE: "true" }, { VITE_CODE3_LOCAL_AUTH_ENABLED: "true" }, { VITE_QA_UNLOCK_PAID_FEATURES: "true" }]) assert.throws(() => validateLaunchConfig({ ...publicConfig, ...change }));
  const jwt = role => `x.${Buffer.from(JSON.stringify({ role, ref: "gxsfququorfczvhrkudl" })).toString("base64url")}.x`;
  assert.equal(validateLaunchConfig({ ...publicConfig, VITE_SUPABASE_ANON_KEY: jwt("anon") }).publicCredentialsOnly, true);
  assert.throws(() => validateLaunchConfig({ ...publicConfig, VITE_SUPABASE_ANON_KEY: jwt("service_role") }));
});

test("production and non-loopback previews cannot activate the actual App QA unlock expression", async () => {
  const source = await readFile("src/App.jsx", "utf8");
  const ast = parse(source, { ecmaVersion: "latest", sourceType: "module", ecmaFeatures: { jsx: true }, range: true });
  const declaration = ast.body.flatMap(n => n.declarations || []).find(n => n.id?.name === "QA_UNLOCK_PAID_FEATURES");
  assert.ok(declaration);
  const expression = source.slice(...declaration.init.range).replaceAll("import.meta.env", "env");
  const evaluate = new Function("env", "runtimeParams", "isLocalDevelopmentIdentityEnabled", `return ${expression};`);
  for (const development of [true, false]) for (const loopback of [true, false]) {
    const enabled = evaluate({ DEV: development, VITE_QA_UNLOCK_PAID_FEATURES: "true" }, new URLSearchParams("qaUnlockPaid=true"), () => development && loopback);
    assert.equal(Boolean(enabled), development && loopback);
  }
});

test("every national importer query uses the exact US state code, never a name prefix", async () => {
  for (const state of US_STATES) {
    let request;
    const result = await syncStateStores(state.name, { fetcher: async (_url, options) => {
      request = options.body.get("data");
      return { elements: [{ type: "node", id: 101, lat: 40, lon: -90, tags: { name: "Target", brand: "Target", "addr:city": "Synthetic City", "addr:state": state.code } }] };
    } });
    assert.ok(request.includes(`US-${state.code}`), state.name);
    assert.equal(result.importedFromOverpass, 1);
    assert.equal(result.overpassError, "");
  }
});

test("a big state can be asked for in parts that cover it, and a store two parts return is kept once", async () => {
  const requests = [];
  const target = { type: "node", id: 7, lat: 31, lon: -99, tags: { name: "Target", brand: "Target", shop: "department_store" } };
  const result = await syncStateStores("Texas", { parts: 4, fetcher: async (_url, options, _retries, part) => {
    requests.push({ query: options.body.get("data"), ...part });
    // Every part answers with the same store, as a store on a line between parts would.
    return { elements: part.part === 2 ? [] : [target] };
  } });
  assert.equal(requests.length, 4);
  assert.deepEqual(requests.map((request) => `${request.part}/${request.parts}`), ["1/4", "2/4", "3/4", "4/4"]);
  for (const { query } of requests) {
    assert.ok(query.includes('area["ISO3166-2"="US-TX"]'));
    assert.equal((query.match(/\(area\.searchArea\)\(-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+\)/g) || []).length, 6, "each of the six filters is limited to the part");
  }
  assert.equal(result.overpassError, "");
  assert.equal(result.importedFromOverpass, 1);
  // The parts together cover the state's box with room to spare.
  const { stateQueryBoxes } = createRequire(import.meta.url)("./sync-catalog-prices-stores.cjs");
  const { US_STATE_BOUNDS } = await import("../src/data/usStates.js");
  for (const [code, [south, west, north, east]] of Object.entries(US_STATE_BOUNDS)) {
    const boxes = stateQueryBoxes(US_STATE_BOUNDS[code], 4);
    assert.equal(boxes.length, 4, code);
    assert.ok(Math.min(...boxes.map((box) => box[0])) <= south - 1 && Math.max(...boxes.map((box) => box[2])) >= north + 1, code);
    assert.ok(Math.min(...boxes.map((box) => box[1])) <= west - 1 && Math.max(...boxes.map((box) => box[3])) >= east + 1, code);
  }
  assert.deepEqual(stateQueryBoxes(US_STATE_BOUNDS.TX, 1), [null]);
});

test("failed, incomplete and empty importer responses retain cached-data fallback and cannot masquerade as coverage", async () => {
  for (const data of [{}, { elements: [] }, { elements: [], remark: "runtime error" }]) {
    const result = await syncStateStores("New York", { fetcher: async () => data });
    assert.ok(result.overpassError);
    assert.equal(result.importedFromOverpass, 0);
  }
  await assert.rejects(() => syncStateStores("Not a US state", { fetcher: () => { throw new Error("Must not fetch"); } }));
});

test("bundled directory coverage matches real files and hashes without changing prices or data", async () => {
  const manifest = await storeDirectoryManifest();
  assert.ok(manifest.directories.VA.count > 0);
  assert.equal(Boolean(manifest.directories.CA), (await readdir("src/data/generated")).includes("californiaStores.json"), "Unimported states must not claim a populated directory");
  for (const entry of Object.values(manifest.directories)) assert.match(entry.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(await prepareStoreDirectory({ check: true }), manifest);
});

test("every state and DC has a populated store directory, and the coverage file says so", async () => {
  const manifest = await storeDirectoryManifest();
  const coverage = JSON.parse(await readFile("src/data/storeDirectoryCoverage.json", "utf8"));
  assert.deepEqual(Object.keys(coverage.directories).sort(), US_STATES.map((state) => state.code).sort(), "coverage lists all 50 states and DC");
  for (const state of US_STATES) {
    const entry = coverage.directories[state.code];
    assert.ok(entry.count > 0, `${state.code} has stores`);
    assert.deepEqual(entry, manifest.directories[state.code], `${state.code} coverage matches its file`);
    const rows = JSON.parse(await readFile(`src/data/generated/${entry.file}`, "utf8"));
    assert.ok(rows.some((row) => row.chain && row.chain !== "Local Game / Card Store"), `${state.code} has chain stores`);
    // Rows are filed under the state whose file they are in, and every store has a place on the map.
    for (const row of rows) {
      assert.ok([state.code, state.name].includes(row.state), `${state.code}: ${row.id} says ${row.state}`);
      assert.ok(row.name && row.chain, `${state.code}: ${row.id} has a name and chain`);
      assert.ok((Number(row.latitude) && Number(row.longitude)) || row.address, `${state.code}: ${row.id} can be located`);
    }
  }
});

test("the importer keeps chain stores and card shops and drops places that are not shops", () => {
  const chainFor = (tags) => storeChainForTags(tags);
  assert.equal(chainFor({ name: "Target", brand: "Target", shop: "department_store" }), "Target");
  assert.equal(chainFor({ name: "Target", brand: "Target" }), "Target");
  assert.equal(chainFor({ name: "Walmart Supercenter", brand: "Walmart", shop: "supermarket" }), "Walmart");
  assert.equal(chainFor({ name: "CVS Pharmacy", brand: "CVS Pharmacy", amenity: "pharmacy" }), "CVS");
  assert.equal(chainFor({ name: "Kohl’s", shop: "department_store" }), "Kohl's");
  assert.equal(chainFor({ name: "Sam's Club", brand: "Sam's Club", shop: "wholesale" }), "Sam's Club");
  assert.equal(chainFor({ name: "GameStop", brand: "GameStop", shop: "video_games" }), "GameStop");
  assert.equal(chainFor({ name: "Barnes & Noble", brand: "Barnes & Noble", shop: "books" }), "Barnes & Noble");
  // Store formats that go by another name keep their chain.
  assert.equal(chainFor({ name: "Neighborhood Market", brand: "Walmart", shop: "supermarket" }), "Walmart");
  assert.equal(chainFor({ name: "SuperTarget", brand: "Target", shop: "department_store" }), "Target");
  assert.equal(chainFor({ name: "DG Market", brand: "Dollar General", shop: "variety_store" }), "Dollar General");
  assert.equal(chainFor({ name: "Longs Drugs", brand: "CVS Pharmacy", operator: "CVS", shop: "chemist" }), "CVS");
  // Card, game and comic shops, but not supermarkets or dance shops that happen to match a few letters.
  assert.equal(chainFor({ name: "Heroes Sports Cards", shop: "collector" }), "Local Game / Card Store");
  assert.equal(chainFor({ name: "The Guild Game & Hobby", shop: "games" }), "Local Game / Card Store");
  assert.equal(chainFor({ name: "Third Eye Comics", shop: "comics" }), "Local Game / Card Store");
  assert.equal(chainFor({ name: "Hobby Town USA", shop: "hobby" }), "Local Game / Card Store");
  assert.equal(chainFor({ name: "Cardenas Markets", shop: "supermarket" }), "");
  assert.equal(chainFor({ name: "Sam's Deli", shop: "supermarket" }), "");
  assert.equal(chainFor({ name: "Upstage Dance Supply", shop: "hobby" }), "");
  // Departments of a chain store and chain sites that are not stores.
  for (const tags of [
    { name: "Walmart Pharmacy", brand: "Walmart", amenity: "pharmacy" },
    { name: "Walmart Garden Center", brand: "Walmart", shop: "garden_centre" },
    { name: "Costco Gasoline", brand: "Costco", amenity: "fuel" },
    { name: "Costco Tire Center", brand: "Costco", shop: "tyres" },
    { name: "Target Optical", brand: "Target Optical", shop: "optician" },
    { name: "Target Sports USA", shop: "sports" },
    { name: "Best Buy Distribution Center" },
    { name: "CVS Distribution" },
    { name: "Saint Michaels Church", amenity: "place_of_worship" },
    // A chain's brand tag on a shop that goes by another name (seen in AZ, CA and WA).
    { name: "Paper Source", brand: "Barnes & Noble", shop: "stationery" },
    { name: "Edmonds College Bookstore", operator: "Barnes & Noble College", shop: "books" },
    { name: "Community Pharmacy", brand: "Walgreens", amenity: "pharmacy" },
    { name: "Harkins Norterra Backlot", brand: "Best Buy", shop: "electronics" },
  ]) assert.equal(chainFor(tags), "", tags.name);
  for (const tags of [{ name: "Walmart Way", highway: "residential" }, { name: "180 - Trade St. (Target)", highway: "bus_stop" }, { name: "Target Road", highway: "secondary" }]) {
    assert.equal(osmStoreFromElement({ type: "way", id: 1, center: { lat: 37, lon: -77 }, tags }).chain, "", tags.name);
  }
});

test("one store mapped as a point and as its building is one row, and neighbours stay apart", () => {
  const row = (id, chain, lat, lon, extra = {}) => ({ id, chain, name: chain, latitude: lat, longitude: lon, ...extra });
  const kept = dedupeNearbyStores([
    row("a", "CVS", 37.5, -77.4),
    row("b", "CVS", 37.50008, -77.40005, { address: "1 Main Street" }),
    row("c", "CVS", 37.51, -77.4),
    row("d", "Walgreens", 37.50001, -77.40001),
    row("e", "Local Game / Card Store", 37.5, -77.4, { name: "Shop One" }),
    row("f", "Local Game / Card Store", 37.5, -77.4, { name: "Shop Two" }),
  ]);
  assert.deepEqual(kept.map((store) => store.id).sort(), ["b", "c", "d", "e", "f"]);
});

test("store directory rows are compact and the loader fills in the rest", async () => {
  const { directoryRow, directoryFileText } = createRequire(import.meta.url)("./import-state-stores.cjs");
  const store = osmStoreFromElement({ type: "node", id: 7, lat: 30.123456789, lon: -97.987654321, tags: { name: "Target", brand: "Target", shop: "department_store", "addr:city": "Austin", "addr:postcode": "78701" } }, "Texas");
  const row = directoryRow({ ...store, region: "Texas" }, { code: "TX", name: "Texas", regions: [] });
  assert.deepEqual(row, { id: "osm-node-7", chain: "Target", name: "Target", city: "Austin", state: "TX", zip: "78701", latitude: 30.12346, longitude: -97.98765, storeType: "department_store" });
  assert.equal(directoryFileText([row, row]).split("\n").length, 5);
  const { normalizeImportedStore } = await import("../src/utils/storeImportUtils.js");
  const loaded = normalizeImportedStore({ confidence: "directory_match", ...row }, { state: "Texas", source: "openstreetmap-overpass-cache" });
  assert.equal(loaded.stateCode, "TX");
  assert.equal(loaded.state, "Texas");
  assert.equal(loaded.sourceConfidence, "directory_match");
  assert.equal(loaded.carriesPokemonLikely, true);
  assert.equal(loaded.region, "Texas");
});

test("a store row with no city gets the nearest ZIP's town as \"near\", kept apart from the city", async () => {
  const { directoryRow } = createRequire(import.meta.url)("./import-state-stores.cjs");
  const tx = { code: "TX", name: "Texas", regions: [] };
  const downtown = directoryRow({ id: "a", chain: "Target", name: "Target", latitude: 30.2672, longitude: -97.7431 }, tx);
  assert.equal(downtown.near, "Austin");
  assert.equal(downtown.city, undefined, "the town is never written as the city");
  assert.deepEqual(Object.keys(downtown), ["id", "chain", "name", "near", "state", "latitude", "longitude"]);
  const withCity = directoryRow({ id: "b", chain: "Target", name: "Target", city: "Round Rock", latitude: 30.5083, longitude: -97.6789 }, tx);
  assert.equal(withCity.near, undefined, "a listed city needs no nearby town");
  const offshore = directoryRow({ id: "c", chain: "Target", name: "Target", latitude: 27, longitude: -94 }, tx);
  assert.equal(offshore.near, undefined, "nothing within 10 miles: no town");
  const { normalizeImportedStore } = await import("../src/utils/storeImportUtils.js");
  const loaded = normalizeImportedStore({ confidence: "directory_match", ...downtown }, { state: "Texas", source: "openstreetmap-overpass-cache" });
  assert.equal(loaded.nearCity, "Austin");
  assert.equal(loaded.city, "");
  assert.equal(normalizeImportedStore({ ...withCity, near: "Austin" }, { state: "Texas" }).nearCity, "", "a store with its own city shows only that");
});

test("release directory checks accept equivalent Windows and Linux checkouts without rewriting data", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "code3-directory-eol-"));
  const text = `${JSON.stringify([{ id: "synthetic-dc", name: "Synthetic shop", state: "DC" }], null, 2)}\n`;
  const manifests = [];
  for (const style of ["lf", "crlf"]) {
    const checkout = resolve(root, style);
    await mkdir(resolve(checkout, "src/data/generated"), { recursive: true });
    const bytes = Buffer.from(style === "crlf" ? text.replaceAll("\n", "\r\n") : text);
    const source = resolve(checkout, "src/data/generated/dcStores.json");
    await writeFile(source, bytes);
    const manifest = await storeDirectoryManifest(checkout);
    manifests.push(manifest);
    const json = `${JSON.stringify(manifest, null, 2)}\n`;
    await writeFile(resolve(checkout, "src/data/storeDirectoryCoverage.json"), style === "crlf" ? json.replaceAll("\n", "\r\n") : json);
    assert.deepEqual(await prepareStoreDirectory({ root: checkout, check: true }), manifest);
    assert.deepEqual(await readFile(source), bytes);
  }
  assert.deepEqual(manifests[0], manifests[1]);
});
