// Restock map maths (src/features/restocks/slippyMap.mjs), Nov 25 2026.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mapStyleSettings, mapTileSettings, mapTileUrl, OPENFREEMAP_STYLE_URL, OSM_CREDIT, OSM_CREDIT_URL, OSM_TILE_URL } from "../src/config/mapTiles.js";
import { busiestPoints, clampZoom, clusterPins, fitView, focusPoints, fromScreen, groupLabel, MAX_ZOOM, milesBetween, MIN_ZOOM, onScreen, panBy, project, storeMapLabel, toScreen, unproject, vectorZoom, visibleTiles, zoomAt, zoomForRadius, zoomTo } from "../src/features/restocks/slippyMap.mjs";
import { SCOUT_MAX_ZOOM, SCOUT_MIN_ZOOM, scoutMapView } from "../src/utils/scoutMapView.mjs";

const MAX_LAT_FOR_TEST = 85.05112878;

const size = { width: 320, height: 360 };
const fredericksburg = { lat: 38.3032, lng: -77.4605 };
const near = (a, b, tolerance = 1e-6) => Math.abs(a - b) <= tolerance;

test("places turn into map pixels and back", () => {
  const world = project(fredericksburg, 12);
  const back = unproject(world, 12);
  assert.ok(near(back.lat, fredericksburg.lat) && near(back.lng, fredericksburg.lng));
  assert.deepEqual(project({ lat: 0, lng: 0 }, 0), { x: 128, y: 128 });
  const view = { center: fredericksburg, zoom: 12 };
  const middle = toScreen(fredericksburg, view, size);
  assert.ok(near(middle.x, 160) && near(middle.y, 180), "The centre of the view is the middle of the map");
  const corner = fromScreen({ x: 0, y: 0 }, view, size);
  assert.ok(corner.lat > fredericksburg.lat && corner.lng < fredericksburg.lng, "Top-left is north-west");
});

test("dragging moves the map freely, any distance", () => {
  const view = { center: fredericksburg, zoom: 12 };
  const dragged = panBy(view, 600, -400);
  const where = toScreen(fredericksburg, dragged, size);
  assert.ok(near(where.x, 160 + 600, 1e-4) && near(where.y, 180 - 400, 1e-4), "The place moves with the finger, well past the old 52 px limit");
  assert.equal(dragged.zoom, 12);
});

test("zooming keeps the place under the fingers where it is", () => {
  const view = { center: fredericksburg, zoom: 10 };
  const anchor = { x: 40, y: 300 };
  const place = fromScreen(anchor, view, size);
  const closer = zoomAt(view, 2, size, anchor);
  assert.equal(closer.zoom, 12);
  const after = toScreen(place, closer, size);
  assert.ok(near(after.x, anchor.x, 1e-3) && near(after.y, anchor.y, 1e-3));
  assert.equal(zoomAt({ center: fredericksburg, zoom: MAX_ZOOM }, 1, size).zoom, MAX_ZOOM);
  assert.equal(zoomAt({ center: fredericksburg, zoom: MIN_ZOOM }, -1, size).zoom, MIN_ZOOM);
  assert.equal(clampZoom(99), MAX_ZOOM);
  assert.equal(clampZoom("x"), MIN_ZOOM);
});

test("the opening view fits the stores, not the whole state", () => {
  const town = [fredericksburg, { lat: 38.29, lng: -77.51 }, { lat: 38.33, lng: -77.49 }, { lat: 38.25, lng: -77.5 }];
  const fitted = fitView(town, size);
  assert.ok(fitted.zoom >= 11, `Stores a few miles apart open close in (zoom ${fitted.zoom})`);
  for (const point of town) assert.ok(onScreen(toScreen(point, fitted, size), size), "Every store is on the map");
  assert.equal(fitView([fredericksburg], size).zoom, 13);
  assert.equal(fitView([], size).zoom, MIN_ZOOM);
  // One store two hours away no longer zooms everything out.
  const withOutlier = [...town, { lat: 37.54, lng: -77.44 }];
  assert.equal(focusPoints(withOutlier).length, 4);
  assert.ok(fitView(focusPoints(withOutlier), size).zoom >= 11);
  assert.ok(fitView(withOutlier, size).zoom <= 9, "Fitting every store is the far-out view the old map opened on");
  assert.equal(focusPoints([fredericksburg, { lat: 37.54, lng: -77.44 }]).length, 2, "Two stores are both shown");
  assert.ok(milesBetween(fredericksburg, { lat: 37.54, lng: -77.44 }) > 45);
  assert.deepEqual([5, 10, 25, 50, 100].map(zoomForRadius), [12, 11, 10, 9, 8]);
});

test("pins that would overlap become one group; the chosen store stands alone", () => {
  const pins = [
    { id: "a", x: 100, y: 100 }, { id: "b", x: 110, y: 104 }, { id: "c", x: 96, y: 120 },
    { id: "d", x: 250, y: 300 },
  ];
  const groups = clusterPins(pins);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].items.map((item) => item.id), ["a", "b", "c"]);
  assert.ok(groups[0].x > 96 && groups[0].x < 110, "A group sits in the middle of its stores");
  assert.equal(groups[1].items[0].id, "d");
  const chosen = clusterPins(pins, { selectedId: "b" });
  assert.equal(chosen.at(-1).key, "pin-b", "The chosen store is drawn last, on top");
  assert.deepEqual(chosen[0].items.map((item) => item.id), ["a", "c"]);
  assert.ok(Math.hypot(chosen[0].x - 110, chosen[0].y - 104) >= 45.9, "Stores under the chosen pin are nudged out so they can be tapped");
  const stacked = clusterPins([{ id: "a", x: 50, y: 50 }, { id: "b", x: 50, y: 50 }], { selectedId: "a" });
  assert.deepEqual([stacked[0].x, stacked[0].y], [96, 50], "Two stores on the very same spot sit side by side");
  assert.equal(clusterPins([]).length, 0);
  // Zoomed in far enough, the same stores are apart.
  assert.equal(clusterPins(pins.map((pin) => ({ ...pin, x: pin.x * 6, y: pin.y * 6 }))).length, 4);
});

test("map pictures cover the whole view wherever it is dragged", () => {
  const view = { center: fredericksburg, zoom: 12 };
  const tiles = visibleTiles(view, size);
  assert.ok(tiles.length >= 4 && tiles.length <= 9);
  assert.ok(Math.min(...tiles.map((tile) => tile.left)) <= 0 && Math.max(...tiles.map((tile) => tile.left + 256)) >= size.width);
  assert.ok(Math.min(...tiles.map((tile) => tile.top)) <= 0 && Math.max(...tiles.map((tile) => tile.top + 256)) >= size.height);
  const moved = visibleTiles(panBy(view, 3000, 0), size);
  assert.notDeepEqual(moved.map((tile) => tile.key), tiles.map((tile) => tile.key), "Dragging far loads new pictures");
  assert.ok(visibleTiles({ center: { lat: 0, lng: 179.9 }, zoom: 4 }, size).every((tile) => tile.x >= 0 && tile.x < 16), "Wraps around the date line");
});

// Nov 27 2026 ("improve the map").
test("two fingers zoom smoothly: any level in between, still keeping the place under them", () => {
  const view = { center: fredericksburg, zoom: 10 };
  const anchor = { x: 60, y: 90 };
  const place = fromScreen(anchor, view, size);
  const between = zoomTo(view, 10.585, size, anchor);
  assert.equal(between.zoom, 10.585);
  const after = toScreen(place, between, size);
  assert.ok(near(after.x, anchor.x, 1e-3) && near(after.y, anchor.y, 1e-3));
  assert.equal(zoomTo(view, 99, size).zoom, MAX_ZOOM);
  assert.equal(zoomTo(view, -3, size).zoom, MIN_ZOOM);
  assert.equal(zoomAt(between, 1, size).zoom, 12, "A button press from in between goes to a whole level");
  // Between levels the nearest level's pictures are drawn larger, still covering the map with no gaps.
  const tiles = visibleTiles(between, size);
  assert.ok(tiles.every((tile) => tile.z === 11 && tile.size >= 191 && tile.size <= 193), "Level 11 pictures, about 192 px each at 10.585");
  assert.ok(Math.min(...tiles.map((tile) => tile.left)) <= 0 && Math.max(...tiles.map((tile) => tile.left + tile.size)) >= size.width);
  assert.ok(Math.min(...tiles.map((tile) => tile.top)) <= 0 && Math.max(...tiles.map((tile) => tile.top + tile.height)) >= size.height);
  const row = tiles.filter((tile) => tile.top === tiles[0].top).sort((a, b) => a.left - b.left);
  for (let index = 1; index < row.length; index += 1) assert.equal(row[index].left, row[index - 1].left + row[index - 1].size, "Neighbouring pictures meet exactly");
  assert.ok(visibleTiles(view, size).every((tile) => tile.size === 256), "At a whole level, pictures are their own size");
});

test("with nothing reported or followed, the map opens on the busiest town", () => {
  const richmond = Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, lat: 37.54 + (i % 6) * 0.01, lng: -77.44 + Math.floor(i / 6) * 0.01 }));
  const roanoke = Array.from({ length: 8 }, (_, i) => ({ id: `n${i}`, lat: 37.27 + i * 0.005, lng: -79.94 }));
  const lone = [{ id: "far", lat: 36.6, lng: -82.2 }];
  // Sorted by name, a far-away store can come first; the opening must not follow it.
  const picked = busiestPoints([...lone, ...roanoke, ...richmond], { miles: 6 });
  assert.equal(picked.length, 30);
  assert.ok(picked.every((point) => point.id.startsWith("r")), "Only the busy town's stores are in the opening view");
  assert.ok(fitView(picked, size).zoom >= 11, "and it opens close enough to tell stores apart");
  assert.equal(busiestPoints([fredericksburg, { lat: 37.54, lng: -77.44 }]).length, 2, "Two stores are both shown");
  assert.equal(busiestPoints([]).length, 0);
});

test("a whole state on the map: groups never overlap, and it stays quick", () => {
  // 2,500 stores scattered over a map 1,000 px wide, the size of a state's directory.
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pins = Array.from({ length: 2500 }, (_, i) => ({ id: `s${i}`, x: random() * 1000, y: random() * 450 }));
  const started = performance.now();
  const groups = clusterPins(pins, { selectedId: "s5" });
  const took = performance.now() - started;
  assert.ok(took < 250, `Grouping 2,500 stores is quick (${Math.round(took)} ms)`);
  assert.equal(groups.reduce((sum, group) => sum + group.items.length, 0), 2500, "Every store is in exactly one pin or group");
  const free = groups.filter((group) => group.key !== "pin-s5");
  for (let a = 0; a < free.length; a += 1) for (let b = a + 1; b < free.length; b += 1) {
    assert.ok(Math.hypot(free[a].x - free[b].x, free[a].y - free[b].y) >= 45.9, "No two groups sit on each other");
  }
  assert.deepEqual([groupLabel(7), groupLabel(999), groupLabel(1000), groupLabel(2480)], ["7", "999", "1k+", "2k+"], "Big numbers fit the circle");
});

test("store names read like a person would say them", () => {
  assert.deepEqual(storeMapLabel({ name: "180 - Trade St. / Central Park Blvd. (Target)", retailer: "Target" }), { title: "Target", place: "Trade St. / Central Park Blvd.", initial: "T" });
  assert.equal(storeMapLabel({ name: "413 - Stafford Complex Ctr. (Walmart / Auto Zone)" }).title, "Walmart");
  assert.deepEqual(storeMapLabel({ name: "Arcanas Video Games" }), { title: "Arcanas Video Games", place: "", initial: "A" });
  assert.equal(storeMapLabel({ name: "The Card Shop" }).initial, "C");
  assert.equal(storeMapLabel({}).title, "Store");
  // The pin's letter is the chain's: every Target is a T (it was "R" for Redmill Target).
  assert.deepEqual(storeMapLabel({ name: "Redmill Target", retailer: "Target" }), { title: "Redmill Target", place: "", initial: "T" });
  assert.equal(storeMapLabel({ name: "Corner Cards", retailer: "Store" }).initial, "C", "A placeholder chain name is not used");
});

test("wiring: the restock page uses the draggable map and keeps the safety rules", () => {
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const card = read("src/features/restocks/RestockMapCard.jsx");
  assert.match(card, /RestockSlippyMap/);
  assert.doesNotMatch(card, /ScoutTileMap\b(?!\.jsx)/, "The fixed picture-map is no longer used here");
  assert.match(card, /buildRestockMapRows\(/, "Still only the latest public report per store");
  assert.doesNotMatch(card, /quantity/i, "No stock quantities");
  const map = read("src/features/restocks/RestockSlippyMap.jsx");
  assert.match(map, /aria-label="Zoom in"/);
  assert.match(map, /aria-label="Show stores near me"/);
  // OpenStreetMap's tile policy (Nov 27 2026): the browser's normal Referer and a linked credit, in both maps.
  for (const file of ["src/features/restocks/RestockSlippyMap.jsx", "src/components/ScoutTileMap.jsx"]) {
    const source = read(file);
    assert.doesNotMatch(source, /referrerPolicy="no-referrer"[^>]*\bsrc=\{[^}]*tile/i, `${file}: tiles send the browser's normal Referer`);
    assert.doesNotMatch(source.replace(/^\s*\/\/.*$/gm, ""), /tile\.openstreetmap\.org/, `${file}: the tile URL comes from src/config/mapTiles.js`);
  }
  const scout = read("src/components/ScoutTileMap.jsx");
  // Dec 12 2026 ("give it sharp streets"): the Scout map's credit also follows whichever base map is drawn.
  assert.match(scout, /RASTER_CREDITS = \[\{ text: MAP_TILE_CREDIT, url: MAP_TILE_CREDIT_URL \}\]/, "Scout map: the OSM pictures keep their own credit and link");
  assert.match(scout, /base === "vector" \? MAP_STYLE_CREDITS : RASTER_CREDITS/, "Scout map: the sharp base map shows its own credit");
  assert.match(scout, /href=\{credit\.url\}/, "Scout map: a linked credit goes to its page");
  // Like the restock map: MapLibre loads only when a Scout map with stores shows, and the OSM pictures are the fallback.
  assert.match(scout, /import\("\.\.\/features\/restocks\/vectorBaseMap\.js"\)/, "Scout map: MapLibre loads only when the map shows");
  assert.match(scout, /\.catch\(toRaster\)/, "Scout map: if MapLibre cannot load, the OSM pictures are drawn");
  assert.match(scout, /onFail: toRaster/, "Scout map: if the base map cannot draw, the OSM pictures are drawn");
  assert.match(scout, /getContext\("webgl2"\)/, "Scout map: no WebGL2, no wait: the OSM pictures are drawn at once");
  assert.match(scout, /tiles: base === "vector" \? \[\] : tileRows/, "Scout map: no OSM pictures load under the sharp map");
  assert.doesNotMatch(map, /referrerPolicy/, "Restock map tiles keep the browser's normal Referer");
  // Nov 28 2026: the restock map's credit follows whichever base map is drawn, each part linked.
  assert.match(map, /RASTER_CREDITS = \[\{ text: MAP_TILE_CREDIT, url: MAP_TILE_CREDIT_URL \}\]/, "The OSM pictures keep their own credit");
  assert.match(map, /base === "vector" \? MAP_STYLE_CREDITS : RASTER_CREDITS/, "The sharp base map shows its own credit");
  assert.match(map, /href=\{credit\.url\}/, "Each credit links to its page");
  // The sharp base map loads only with the restock map, never takes a touch, and keeps the OSM pictures as the fallback.
  assert.match(map, /import\("\.\/vectorBaseMap\.js"\)/, "MapLibre loads only when the restock map opens");
  assert.match(map, /\.catch\(toRaster\)/, "If MapLibre cannot load, the OSM pictures are drawn");
  assert.match(map, /onFail: toRaster/, "If the base map cannot draw, the OSM pictures are drawn");
  assert.match(map, /WebGL2RenderingContext/, "Phones without WebGL2 get the OSM pictures straight away");
  const vector = read("src/features/restocks/vectorBaseMap.js");
  assert.match(vector, /interactive: false/, "The base map never takes a touch; the restock map moves it");
  assert.match(vector, /attributionControl: false/, "The restock map shows the credit itself, where nothing covers it");
  assert.match(vector, /setWorkerUrl\(workerUrl\)/, "MapLibre's worker is the copy the build ships");
  assert.match(vector, /maplibre-gl-worker\.mjs\?url/, "The worker file is shipped by Vite");
  assert.match(vector, /zoom: vectorZoom\(view\.zoom\)/, "The base map is at the same zoom as the pins");
  for (const file of ["src/App.jsx", "src/features/restocks/RestockSlippyMap.jsx", "src/features/restocks/RestockMapCard.jsx", "src/components/ScoutTileMap.jsx"]) {
    assert.doesNotMatch(read(file), /from ["']maplibre-gl["']/, `${file}: MapLibre is never part of the app's first download`);
  }
  assert.match(read("vite.config.js"), /maplibre-gl\/"\)\) return "map-vendor"/, "MapLibre has its own chunk, not the shared vendor one");
  const css = read("src/features/restocks/restock-map-card.css");
  assert.match(css, /touch-action: none/, "One finger drags the map instead of the page");
  assert.doesNotMatch(css, /\b(blue|teal|cyan)\b|#0[0-9a-f]{2}[89a-f][0-9a-f]{2}\b/i, "No blue or teal");
});

// Map tiles (src/config/mapTiles.js), Nov 27 2026: OpenStreetMap by default, exactly as its tile policy
// asks; another provider can be set in the hosting settings without an app update.
test("map tiles default to OpenStreetMap's exact URL and credit", () => {
  assert.equal(OSM_TILE_URL, "https://tile.openstreetmap.org/{z}/{x}/{y}.png");
  assert.deepEqual(mapTileSettings({}), { url: OSM_TILE_URL, credit: "© OpenStreetMap contributors", creditUrl: "https://www.openstreetmap.org/copyright" });
  assert.equal(mapTileUrl(12, 1165, 1574), "https://tile.openstreetmap.org/12/1165/1574.png");
});

test("another tile provider can be set, but only a safe https template", () => {
  const custom = mapTileSettings({ VITE_MAP_TILE_URL: " https://tiles.example.com/v1/{z}/{x}/{y}.png?key=public ", VITE_MAP_TILE_CREDIT: "© Example Maps © OpenStreetMap contributors", VITE_MAP_TILE_CREDIT_URL: "https://example.com/copyright" });
  assert.equal(custom.url, "https://tiles.example.com/v1/{z}/{x}/{y}.png?key=public");
  assert.equal(custom.credit, "© Example Maps © OpenStreetMap contributors");
  assert.equal(custom.creditUrl, "https://example.com/copyright");
  assert.equal(mapTileUrl(3, 2, 1, custom.url), "https://tiles.example.com/v1/3/2/1.png?key=public");
  // Without its own credit, the OpenStreetMap credit stays.
  assert.deepEqual(mapTileSettings({ VITE_MAP_TILE_URL: "https://tiles.example.com/{z}/{x}/{y}.png" }), { url: "https://tiles.example.com/{z}/{x}/{y}.png", credit: OSM_CREDIT, creditUrl: OSM_CREDIT_URL });
  // Plain http, a missing {z}/{x}/{y}, or a credit with no provider fall back to OpenStreetMap.
  for (const env of [{ VITE_MAP_TILE_URL: "http://tiles.example.com/{z}/{x}/{y}.png" }, { VITE_MAP_TILE_URL: "https://tiles.example.com/{z}/{x}.png" }, { VITE_MAP_TILE_URL: "javascript:alert(1)//{z}{x}{y}" }, { VITE_MAP_TILE_CREDIT: "Someone else", VITE_MAP_TILE_CREDIT_URL: "https://example.com" }]) {
    assert.deepEqual(mapTileSettings(env), { url: OSM_TILE_URL, credit: OSM_CREDIT, creditUrl: OSM_CREDIT_URL }, JSON.stringify(env));
  }
  assert.equal(mapTileSettings({ VITE_MAP_TILE_URL: "https://tiles.example.com/{z}/{x}/{y}.png", VITE_MAP_TILE_CREDIT_URL: "javascript:alert(1)" }).creditUrl, OSM_CREDIT_URL, "the credit link must be https");
});

// The sharp base map (Nov 28 2026, "fix the blurry tiles on high-DPI screens"): OpenFreeMap's vector
// style by default, credited "© OpenMapTiles" and "© OpenStreetMap contributors"; switchable or off.
test("the sharp base map defaults to OpenFreeMap with both credits linked", () => {
  assert.equal(OPENFREEMAP_STYLE_URL, "https://tiles.openfreemap.org/styles/liberty");
  assert.deepEqual(mapStyleSettings({}), {
    url: OPENFREEMAP_STYLE_URL,
    credits: [{ text: "© OpenMapTiles", url: "https://www.openmaptiles.org/" }, { text: "© OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright" }],
  });
});

test("the base map style can be switched or turned off, but only to a safe https style", () => {
  for (const off of ["off", "OFF", " none ", "false", "raster"]) assert.deepEqual(mapStyleSettings({ VITE_MAP_STYLE_URL: off }), { url: "", credits: [] }, off);
  const custom = mapStyleSettings({ VITE_MAP_STYLE_URL: " https://maps.example.com/style.json?key=public ", VITE_MAP_STYLE_CREDIT: "© Example Maps", VITE_MAP_STYLE_CREDIT_URL: "https://example.com/terms" });
  assert.equal(custom.url, "https://maps.example.com/style.json?key=public");
  assert.deepEqual(custom.credits, [{ text: "© Example Maps", url: "https://example.com/terms" }, { text: OSM_CREDIT, url: OSM_CREDIT_URL }], "OpenStreetMap's credit always stays");
  assert.equal(mapStyleSettings({ VITE_MAP_STYLE_URL: "https://maps.example.com/style.json", VITE_MAP_STYLE_CREDIT: "© Example Maps", VITE_MAP_STYLE_CREDIT_URL: "javascript:alert(1)" }).credits[0].url, "", "a credit link must be https, or the credit is plain text");
  assert.equal(mapStyleSettings({ VITE_MAP_STYLE_URL: "https://maps.example.com/style.json" }).credits[0].text, "© OpenMapTiles", "without its own credit, the OpenMapTiles credit stays");
  for (const env of [{ VITE_MAP_STYLE_URL: "http://maps.example.com/style.json" }, { VITE_MAP_STYLE_URL: "javascript:alert(1)" }, { VITE_MAP_STYLE_CREDIT: "Someone else" }]) {
    assert.deepEqual(mapStyleSettings(env), mapStyleSettings({}), JSON.stringify(env));
  }
});

test("the base map sits exactly under the pins: MapLibre's zoom is one level below ours", () => {
  assert.equal(vectorZoom(10), 9);
  assert.equal(vectorZoom(12.5), 11.5);
  // MapLibre's world is 512 px squares, ours 256 px ones: the same size at every zoom, so places line up.
  for (const zoom of [MIN_ZOOM, 9.37, MAX_ZOOM]) assert.equal(512 * 2 ** vectorZoom(zoom), project({ lat: -MAX_LAT_FOR_TEST, lng: 180 }, zoom).x);
});

// Dec 12 2026 ("give it sharp streets"): the Scout map's view at true scale (src/utils/scoutMapView.mjs).
// Its old picture grid was stretched to the map's box; the sharp base map never is, so the pins must not be.
test("Scout map: every store fits inside the visible map, clear of the buttons, at true scale", () => {
  const canvas = { width: 319, height: 260 }, viewport = { width: 383, height: 330 };
  const padding = { top: 64, right: 40, bottom: 56, left: 40 };
  const stores = [fredericksburg, { lat: 38.9, lng: -77.35 }, { lat: 37.54, lng: -77.43 }, { lat: 38.03, lng: -78.48 }];
  const view = scoutMapView({ points: stores, canvas, viewport, padding });
  const inset = { x: (viewport.width - canvas.width) / 2, y: (viewport.height - canvas.height) / 2 };
  for (const spot of view.positions) {
    const x = spot.x - inset.x, y = spot.y - inset.y;
    assert.ok(x >= padding.left - 0.5 && x <= canvas.width - padding.right + 0.5, `x ${x} is inside the room the buttons leave`);
    assert.ok(y >= padding.top - 0.5 && y <= canvas.height - padding.bottom + 0.5, `y ${y} is inside the room the buttons leave`);
  }
  // As close as it can be: the stores fill the room in one direction.
  const xs = view.positions.map((spot) => spot.x), ys = view.positions.map((spot) => spot.y);
  const filled = Math.max((Math.max(...xs) - Math.min(...xs)) / (canvas.width - 80), (Math.max(...ys) - Math.min(...ys)) / (canvas.height - 120));
  assert.ok(near(filled, 1, 1e-6), `the stores fill the room (${filled})`);
  // The same place and zoom MapLibre is given: each pin sits where toScreen puts its store.
  stores.forEach((store, index) => {
    const spot = toScreen(store, view, viewport);
    assert.ok(near(spot.x, view.positions[index].x, 1e-6) && near(spot.y, view.positions[index].y, 1e-6), `store ${index} sits on its street`);
  });
  assert.equal(vectorZoom(view.zoom), view.zoom - 1, "MapLibre is told the same zoom in its own units");
});

test("Scout map: a chosen store is centred, the buttons zoom a whole step, and the zoom stays in range", () => {
  const canvas = { width: 658, height: 260 }, viewport = { width: 770, height: 372 };
  const stores = [fredericksburg, { lat: 38.9, lng: -77.35 }, { lat: 37.54, lng: -77.43 }];
  const base = scoutMapView({ points: stores, canvas, viewport });
  const chosen = scoutMapView({ points: stores, canvas, viewport, focusIndex: 2 });
  assert.ok(near(chosen.positions[2].x, viewport.width / 2) && near(chosen.positions[2].y, viewport.height / 2), "the chosen store is in the middle");
  assert.ok(near(chosen.zoom, base.zoom), "choosing a store does not zoom");
  assert.ok(near(scoutMapView({ points: stores, canvas, viewport, zoomAdjustment: 1 }).zoom, base.zoom + 1), "+ zooms in one step");
  assert.ok(near(scoutMapView({ points: stores, canvas, viewport, zoomAdjustment: -2 }).zoom, base.zoom - 2), "- zooms out");
  assert.equal(scoutMapView({ points: [fredericksburg], canvas, viewport }).zoom, 13, "one store opens at street level");
  const twins = [fredericksburg, { lat: fredericksburg.lat + 0.0001, lng: fredericksburg.lng }];
  assert.equal(scoutMapView({ points: twins, canvas, viewport }).zoom, 15, "stores next door do not zoom in past 15");
  const coasts = [{ lat: 40.71, lng: -74 }, { lat: 34.05, lng: -118.24 }];
  assert.equal(scoutMapView({ points: coasts, canvas, viewport, zoomAdjustment: -2 }).zoom, SCOUT_MIN_ZOOM, "never further out than the whole country");
  assert.equal(scoutMapView({ points: [fredericksburg], canvas, viewport, zoomAdjustment: 9 }).zoom, SCOUT_MAX_ZOOM, "never closer than street level allows");
  assert.deepEqual(scoutMapView({ points: [], canvas, viewport }).positions, [], "no stores, no pins");
});

test("the busiest town is the same one a plain count of every store finds", () => {
  // Dec 13 2026: each square is counted once now, not once per store in it.
  const plain = (points, miles) => {
    const step = miles / 69, middle = points.reduce((sum, point) => sum + point.lat, 0) / points.length;
    const wide = step / Math.max(0.2, Math.cos((middle * Math.PI) / 180));
    const cell = (point) => [Math.floor(point.lat / step), Math.floor(point.lng / wide)];
    let best = null, most = -1;
    for (const point of points) {
      const [row, column] = cell(point);
      const count = points.filter((other) => { const [r, c] = cell(other); return Math.abs(r - row) <= 1 && Math.abs(c - column) <= 1; }).length;
      if (count > most) { best = point; most = count; }
    }
    const near = points.filter((point) => milesBetween(best, point) <= miles);
    return near.length >= 2 ? near : points;
  };
  let seed = 11;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let round = 0; round < 12; round += 1) {
    const towns = Array.from({ length: 6 }, () => ({ lat: 36.6 + random() * 2.8, lng: -83 + random() * 7 }));
    const points = Array.from({ length: 400 }, (_, index) => { const town = towns[Math.floor(random() * 6)]; return { id: index, lat: town.lat + (random() - 0.5) * 0.4, lng: town.lng + (random() - 0.5) * 0.4 }; });
    assert.deepEqual(busiestPoints(points, { miles: 6 }).map((point) => point.id), plain(points, 6).map((point) => point.id), `round ${round}`);
  }
});
