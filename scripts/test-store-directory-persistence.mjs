import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  clearDirectoryStoreRegistry,
  compactSavedStores,
  isUnchangedDirectoryStore,
  registerDirectoryStores,
} from "../src/utils/storeDirectoryPersistence.js";

const walmart = { id: "osm-1", name: "Walmart Supercenter", city: "Suffolk", state: "Virginia", favorite: false };
const target = { id: "osm-2", name: "Target", city: "Norfolk", state: "Virginia", favorite: false };

test("nothing is dropped before a directory loads", () => {
  clearDirectoryStoreRegistry();
  assert.deepEqual(compactSavedStores([walmart, target]), [walmart, target]);
});

test("unchanged directory rows are left out of saved data; edited and added stores stay", () => {
  clearDirectoryStoreRegistry();
  registerDirectoryStores([walmart, target]);
  const favorited = { ...walmart, favorite: true };
  const added = { id: "store-mine", name: "My card shop", city: "Suffolk", state: "Virginia" };
  assert.deepEqual(compactSavedStores([walmart, favorited, target, added]), [favorited, added]);
  assert.equal(isUnchangedDirectoryStore(target), true);
  assert.equal(isUnchangedDirectoryStore({ ...target, status: "In stock" }), false);
});

test("a store registered in two shapes matches either one", () => {
  clearDirectoryStoreRegistry();
  const normalized = { ...walmart, stateCode: "VA", region: "Hampton Roads / 757" };
  registerDirectoryStores([walmart]);
  registerDirectoryStores([normalized]);
  assert.deepEqual(compactSavedStores([walmart, normalized]), []);
});

test("a full directory no longer fits the old way but compacts to almost nothing", () => {
  clearDirectoryStoreRegistry();
  const directory = Array.from({ length: 2300 }, (_, index) => ({ id: `osm-${index}`, name: `Store ${index}`, notes: "x".repeat(2000) }));
  registerDirectoryStores(directory);
  assert.ok(JSON.stringify(directory).length > 4_500_000, "the directory alone is near the browser's storage limit");
  const saved = compactSavedStores([...directory, { ...directory[5], favorite: true }]);
  assert.equal(saved.length, 1);
  assert.ok(JSON.stringify(saved).length < 5_000);
});

test("every Restocks save goes through the compaction", () => {
  const scout = readFileSync(new URL("../src/pages/Scout.jsx", import.meta.url), "utf8");
  assert.match(scout, /stores: compactSavedStores\(savedStores\)/, "first-visit save leaves directory rows out");
  assert.match(scout, /if \(merged\.stores\) merged\.stores = compactSavedStores\(merged\.stores\);/, "saveLocalScout compacts");
  assert.match(scout, /compactSavedStores\(saved\.stores\)\.length < saved\.stores\.length/, "existing oversized saves shrink on load");
  assert.doesNotMatch(scout, /\(saved\.stores \|\| stores\)\.map/, "report saves start from the full list, not the compacted save");
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /stores: compactSavedStores\(nextStores\)/, "favorite-store save compacts");
});

// Dec 13 2026 (speeds): opening Find wrote all 2,300 stores out as text in case one was saved later.
test("registering a directory writes nothing out; only a saved store with the same id is compared", () => {
  clearDirectoryStoreRegistry();
  let written = 0;
  const rows = Array.from({ length: 50 }, (_, index) => ({ id: `osm-${index}`, name: `Store ${index}`, toJSON() { written += 1; return { id: this.id, name: this.name }; } }));
  registerDirectoryStores(rows);
  assert.equal(written, 0);
  assert.equal(isUnchangedDirectoryStore({ id: "osm-7", name: "Store 7" }), true);
  assert.equal(isUnchangedDirectoryStore({ id: "osm-7", name: "Renamed" }), false);
  assert.equal(isUnchangedDirectoryStore({ id: "mine", name: "Store 7" }), false);
  assert.equal(written, 1, "one directory store, written out once");
});

test("a directory store cleaned once is already clean: every state's file and Virginia's hand-made list", async () => {
  // The loaders pass { alreadyClean: true } to dedupeStoresByChainAddress because of this.
  const { build } = await import("esbuild");
  const root = fileURLToPath(new URL("..", import.meta.url));
  const bundled = await build({
    stdin: { contents: 'export { dedupeStoresByChainAddress, normalizeImportedStore } from "./src/utils/storeImportUtils"; export { STORE_DIRECTORY_STATES } from "./src/data/storeStates"; export { VIRGINIA_STORE_SEED_BATCHES } from "./src/data/virginiaStoresSeed";', resolveDir: root },
    bundle: true, format: "esm", platform: "node", write: false, loader: { ".js": "jsx", ".json": "json" }, logLevel: "error",
    plugins: [{ name: "asset-url", setup(api) { api.onResolve({ filter: /\?url$/ }, (args) => ({ path: args.path, namespace: "asset-url" })); api.onLoad({ filter: /.*/, namespace: "asset-url" }, () => ({ contents: 'export default ""' })); } }],
  });
  const { dedupeStoresByChainAddress, normalizeImportedStore, STORE_DIRECTORY_STATES, VIRGINIA_STORE_SEED_BATCHES } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`);
  const lists = STORE_DIRECTORY_STATES.map((state) => [
    state.name,
    JSON.parse(readFileSync(new URL(`../src/data/generated/${state.file}`, import.meta.url), "utf8")).map((row) => ({ confidence: "directory_match", ...row })),
    { ...(state.code === "VA" ? { region: "Virginia statewide" } : {}), state: state.name, source: "openstreetmap-overpass-cache" },
  ]);
  for (const batch of VIRGINIA_STORE_SEED_BATCHES) lists.push([batch.source, batch.stores || [], { region: batch.region, state: batch.state || "Virginia", source: batch.source, sourceUrl: batch.sourceUrl || "" }]);
  let checked = 0;
  for (const [name, rows, defaults] of lists) {
    const clean = rows.map((row) => normalizeImportedStore(row, defaults));
    assert.equal(JSON.stringify(dedupeStoresByChainAddress(clean, { alreadyClean: true })), JSON.stringify(dedupeStoresByChainAddress(clean)), name);
    checked += rows.length;
  }
  assert.ok(checked > 50_000, `${checked} stores checked`);
});

test("a screen that was loaded ahead opens without the loading placeholder", async () => {
  // React holds a screen back for 0.3 s after showing a placeholder, however fast its code arrives.
  const { lazyWithPreload } = await import("../src/utils/lazyWithPreload.js");
  const { createElement, Suspense } = await import("react");
  const { renderToString } = await import("react-dom/server");
  const page = (Screen) => renderToString(createElement(Suspense, { fallback: "Loading..." }, createElement(Screen)));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  let loads = 0;
  const load = () => { loads += 1; return Promise.resolve({ default: () => "Find page" }); };
  assert.match(page(lazyWithPreload(load)), /Loading\.\.\./, "not loaded yet: the placeholder shows");
  const Ahead = lazyWithPreload(load);
  loads = 0;
  Ahead.preload(); Ahead.preload();
  await settle();
  assert.match(page(Ahead), /Find page/);
  assert.equal(loads, 1, "loaded once, however often it is asked for");
  // No connection when it was fetched ahead: opening the screen tries again.
  let tries = 0;
  const Flaky = lazyWithPreload(() => { tries += 1; return tries === 1 ? Promise.reject(new Error("offline")) : Promise.resolve({ default: () => "Find page" }); });
  Flaky.preload();
  await settle();
  page(Flaky);
  await settle();
  assert.equal(tries, 2);
});
