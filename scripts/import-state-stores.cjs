// Builds the per-state Restocks store directory files in src/data/generated
// from OpenStreetMap (Overpass) plus any hand-curated seeds in seeds/stores.
//
//   node --use-system-ca scripts/import-state-stores.cjs --state=MD
//   node --use-system-ca scripts/import-state-stores.cjs --state=VA,MD,DC,NC
//   node --use-system-ca scripts/import-state-stores.cjs --missing --cache=<folder>
//   node --use-system-ca scripts/import-state-stores.cjs --all --dry-run
//
// --missing   only states that have no generated file yet
// --cache=DIR keep each state's raw Overpass answer in DIR/<code>.json and
//             reuse it, so the filters can be re-run without downloading again
// --offline   with --cache: never download; states without a cached answer fail
// --parts=N   ask Overpass for each state in N pieces (a big state's single query
//             can run past Overpass's 300 s limit); with --cache each piece is
//             kept as DIR/<code>.part<i>of<N>.json and, once all are in, merged
//             into DIR/<code>.json
// --near-only no download: add the nearby town ("near") to rows without a city in
//             the state files already written, then refresh the coverage file
//
// OVERPASS_URL picks another Overpass server. overpass-api.de stopped answering
// this project's PC in Nov 2026; the Nov 29 import used VK's public copy with the
// owner's OK. Ask the owner before pointing a refresh at any other server.
//
// A row without a city gets "near": the town of the nearest ZIP (same state,
// within NEAR_TOWN_MAX_MILES), from the Census list the app already ships
// (src/data/usLocationIndex.json). On stores that do list a city it matches 70%
// of the time and is a neighbouring town otherwise, so the app shows it as
// "Near <town>", never as the city.
//
// States and regions come from src/data/storeStates.js. A state whose
// Overpass request fails keeps its existing generated file.
//
// Rows are written compactly (one store per line, only the fields the app
// reads; src/data/storeDirectory.js fills in the rest when a state loads), so
// every state's directory together stays small enough to ship in the app.
const fs = require("node:fs/promises");
const { existsSync } = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { syncStateStores } = require("./sync-catalog-prices-stores.cjs");

const rootDir = path.resolve(__dirname, "..");
const generatedDir = path.join(rootDir, "src", "data", "generated");
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const offline = args.includes("--offline");
const nearOnly = args.includes("--near-only");
const cacheArg = args.find((arg) => arg.startsWith("--cache="));
const cacheDir = cacheArg ? path.resolve(cacheArg.slice("--cache=".length)) : "";
const partsArg = args.find((arg) => arg.startsWith("--parts="));
const QUERY_PARTS = Math.max(1, Math.min(16, Number(partsArg ? partsArg.slice("--parts=".length) : 1) || 1));
const OVERPASS_TIMEOUT_MS = Number(process.env.OVERPASS_TIMEOUT_MS || 330_000);
const OVERPASS_ATTEMPTS = Number(process.env.OVERPASS_ATTEMPTS || 5);
const PAUSE_BETWEEN_STATES_MS = Number(process.env.OVERPASS_PAUSE_MS || 5_000);
const RETRY_WAIT_MS = Number(process.env.OVERPASS_RETRY_WAIT_MS || 30_000);
const OSM_NOTE = "Directory match from OpenStreetMap. Restock days, truck days, and purchase limits stay Unknown until Scout reports verify them.";

function requestedStateCodes(allCodes, missingCodes) {
  if (args.includes("--all")) return allCodes;
  if (args.includes("--missing")) return missingCodes;
  const values = args
    .filter((arg) => arg.startsWith("--state="))
    .flatMap((arg) => arg.slice("--state=".length).split(","))
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean);
  return values.length ? values : ["VA"];
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function roundCoordinate(value) {
  const number = Number(value);
  return Number.isFinite(number) && number !== 0 ? Number(number.toFixed(5)) : undefined;
}

const NEAR_TOWN_MAX_MILES = 10;
let zipTownsByState = null;
function nearTown(stateCode, latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return undefined;
  if (!zipTownsByState) {
    // [zip, placeId, lat, lng, approximate] -> the ZIP's place [id, name, state, lat, lng]
    const index = require("../src/data/usLocationIndex.json");
    const places = new Map(index.places.map((place) => [place[0], place]));
    zipTownsByState = new Map();
    for (const [, placeId, zipLat, zipLng] of index.zips) {
      const place = places.get(placeId);
      if (!place) continue;
      if (!zipTownsByState.has(place[2])) zipTownsByState.set(place[2], []);
      zipTownsByState.get(place[2]).push({ town: place[1], lat: zipLat, lng: zipLng });
    }
  }
  const rad = Math.PI / 180;
  let best;
  let bestMiles = NEAR_TOWN_MAX_MILES;
  for (const zip of zipTownsByState.get(stateCode) || []) {
    const h = Math.sin((zip.lat - lat) * rad / 2) ** 2 + Math.cos(lat * rad) * Math.cos(zip.lat * rad) * Math.sin((zip.lng - lng) * rad / 2) ** 2;
    const miles = 7917.5226 * Math.asin(Math.sqrt(Math.min(1, h)));
    if (miles <= bestMiles) { bestMiles = miles; best = zip.town; }
  }
  return best;
}

// Only what normalizeImportedStore reads; empty values are left out.
function directoryRow(store, state) {
  const aliases = Array.isArray(store.aliases) ? store.aliases.filter(Boolean) : [];
  const row = {
    id: store.id,
    chain: store.chain,
    name: store.name || store.storeName,
    nickname: store.nickname,
    address: store.address,
    city: store.city,
    near: store.city ? undefined : nearTown(state.code, store.latitude, store.longitude),
    state: state.code,
    zip: store.zip || store.zipCode || store.postalCode,
    county: store.county,
    latitude: roundCoordinate(store.latitude),
    longitude: roundCoordinate(store.longitude),
    phone: store.phone,
    storeType: store.storeType && store.storeType !== "Retail" ? store.storeType : undefined,
    region: state.regions.length ? store.region : undefined,
    aliases: aliases.length ? aliases : undefined,
    confidence: store.confidence && store.confidence !== "directory_match" ? store.confidence : undefined,
    source: store.source && store.source !== "OpenStreetMap Overpass" && !/^(OpenStreetMap Overpass( \+ )?)+$/.test(store.source) ? store.source : undefined,
    notes: store.notes && store.notes !== OSM_NOTE ? store.notes : undefined,
  };
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined && value !== null && value !== ""));
}

function directoryFileText(rows) {
  return rows.length ? `[\n${rows.map((row) => JSON.stringify(row)).join(",\n")}\n]\n` : "[]\n";
}

async function fetchOverpass(url, options = {}) {
  let response;
  let text;
  try {
    response = await fetch(url, {
      ...options,
      headers: { "User-Agent": "Code3TCGStoreDirectory/1.0 (public store directory import)", ...(options.headers || {}) },
    });
    text = await response.text();
  } catch (error) {
    // "fetch failed" alone does not say whether the server timed out or dropped the line.
    const cause = error.cause?.code || error.cause?.message || "";
    throw new Error(cause ? `${error.message} (${cause})` : error.message);
  }
  if (!response.ok) throw new Error(`Overpass answered ${response.status}: ${text.replace(/\s+/g, " ").slice(0, 160)}`);
  return { text, json: JSON.parse(text) };
}

// The fetcher syncStateStores calls: the cached answer when there is one,
// otherwise a download that is cached only when it is complete. When a state
// is asked for in parts, each part is cached on its own (an empty part, such as
// open sea, is complete too) and the merged answer is cached once all are in.
function stateFetcher(code) {
  const wholeFile = cacheDir ? path.join(cacheDir, `${code}.json`) : "";
  return async (url, options, _retries, { part = 1, parts = 1 } = {}) => {
    const file = !cacheDir ? "" : parts > 1 ? path.join(cacheDir, `${code}.part${part}of${parts}.json`) : wholeFile;
    if (file && existsSync(file)) return JSON.parse(await fs.readFile(file, "utf8"));
    if (offline) throw new Error(`No cached Overpass answer for ${code}${parts > 1 ? ` part ${part} of ${parts}` : ""} (--offline).`);
    if (parts > 1) console.log(`${code}: part ${part} of ${parts}...`);
    const { text, json } = await fetchOverpass(url, options);
    const complete = Array.isArray(json?.elements) && !json.remark && (parts > 1 || json.elements.length > 0);
    if (file && complete) await fs.writeFile(file, text);
    return json;
  };
}

async function mergePartCaches(code, parts, wholeFile) {
  const elements = new Map();
  for (let part = 1; part <= parts; part += 1) {
    const file = path.join(cacheDir, `${code}.part${part}of${parts}.json`);
    if (!existsSync(file)) return;
    for (const element of JSON.parse(await fs.readFile(file, "utf8")).elements) elements.set(`${element.type}/${element.id}`, element);
  }
  await fs.writeFile(wholeFile, JSON.stringify({ elements: [...elements.values()], parts }));
}

async function main() {
  const {
    STORE_DIRECTORY_STATES,
    getStoreDirectoryState,
    inferStoreRegionForState,
  } = await import(pathToFileURL(path.join(rootDir, "src", "data", "storeStates.js")).href);

  if (cacheDir) await fs.mkdir(cacheDir, { recursive: true });
  const generated = new Set(await fs.readdir(generatedDir));
  const codes = requestedStateCodes(
    STORE_DIRECTORY_STATES.map((state) => state.code),
    STORE_DIRECTORY_STATES.filter((state) => !generated.has(state.file)).map((state) => state.code),
  );
  if (codes.some(code => !getStoreDirectoryState(code))) throw new Error("Every requested state must be a valid US state or DC.");
  if (nearOnly) {
    const results = [];
    for (const code of codes) {
      const state = getStoreDirectoryState(code);
      const file = path.join(generatedDir, state.file);
      if (!existsSync(file)) continue;
      let added = 0;
      const text = await fs.readFile(file, "utf8");
      // The older VA/MD/NC/DC files are pretty-printed full rows; keep each file's layout.
      const compact = /\n\{"/.test(text);
      const rows = JSON.parse(text).map((row) => {
        if (row.city || row.near) return row;
        const near = nearTown(state.code, row.latitude, row.longitude);
        if (!near) return row;
        added += 1;
        // Same field order as directoryRow: "near" sits just before "state".
        const entries = Object.entries(row);
        const at = entries.findIndex(([key]) => key === "state");
        entries.splice(at === -1 ? entries.length : at, 0, ["near", near]);
        return Object.fromEntries(entries);
      });
      if (added && !dryRun) await fs.writeFile(file, compact ? directoryFileText(rows) : `${JSON.stringify(rows, null, 2)}\n`);
      console.log(`${state.code}: nearby town added to ${added} of ${rows.filter((row) => !row.city).length} stores with no city${dryRun ? ", dry run" : ""}`);
      results.push({ state: state.code, added });
    }
    if (!dryRun) {
      const { prepareStoreDirectory } = await import("./prepare-store-directory.mjs");
      await prepareStoreDirectory({ root: rootDir });
    }
    console.log(JSON.stringify({ ok: true, nearOnly: true, dryRun, added: results.reduce((sum, row) => sum + row.added, 0) }));
    return;
  }
  const results = [];
  let downloaded = false;
  for (const code of codes) {
    const state = getStoreDirectoryState(code);
    if (!state) throw new Error(`${code} is not a store directory state. Add it to src/data/storeStates.js first.`);
    const cached = cacheDir && existsSync(path.join(cacheDir, `${state.code}.json`));
    if (downloaded && !cached) await sleep(PAUSE_BETWEEN_STATES_MS);

    let synced = null;
    for (let attempt = 1; attempt <= (cached || offline ? 1 : OVERPASS_ATTEMPTS); attempt += 1) {
      console.log(`${state.code}: ${cached ? "reading the cached OpenStreetMap answer" : `requesting OpenStreetMap stores (try ${attempt})`}...`);
      synced = await syncStateStores(state.name, { timeoutMs: OVERPASS_TIMEOUT_MS, fetcher: stateFetcher(state.code), parts: cached ? 1 : QUERY_PARTS });
      if (!cached) downloaded = true;
      if (!synced.overpassError || cached || offline || attempt === OVERPASS_ATTEMPTS) break;
      const wait = RETRY_WAIT_MS * 2 ** (attempt - 1);
      console.error(`${state.code}: ${synced.overpassError} Waiting ${Math.round(wait / 1000)} s before trying again.`);
      await sleep(wait);
    }
    if (!synced.overpassError && cacheDir && !cached && QUERY_PARTS > 1) {
      await mergePartCaches(state.code, QUERY_PARTS, path.join(cacheDir, `${state.code}.json`));
    }
    if (synced.overpassError) {
      console.error(`${state.code}: Overpass failed, keeping ${state.file}: ${synced.overpassError}`);
      results.push({ state: state.code, file: state.file, written: false, error: synced.overpassError });
      continue;
    }

    const stores = synced.stores.map((store) => ({
      ...store,
      state: state.code,
      region: inferStoreRegionForState(store, state.code),
    }));
    const rows = stores.map((store) => directoryRow(store, state));
    const chainCounts = rows.reduce((counts, row) => ({ ...counts, [row.chain]: (counts[row.chain] || 0) + 1 }), {});
    const text = directoryFileText(rows);
    if (!dryRun) await fs.writeFile(path.join(generatedDir, state.file), text);
    console.log(`${state.code}: ${rows.length} stores (${synced.importedFromOverpass} from Overpass, ${Math.round(Buffer.byteLength(text) / 1024)} KB)${dryRun ? ", dry run" : ` -> ${state.file}`}`);
    results.push({ state: state.code, file: state.file, written: !dryRun, stores: rows.length, fromOverpass: synced.importedFromOverpass, bytes: Buffer.byteLength(text), chainCounts });
  }

  if (!dryRun) {
    const { prepareStoreDirectory } = await import("./prepare-store-directory.mjs");
    await prepareStoreDirectory({ root: rootDir });
  }

  console.log(JSON.stringify({ ok: results.every((row) => !row.error), dryRun, results }, null, 2));
  if (results.some((row) => row.error)) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}

module.exports = { directoryRow, directoryFileText };
