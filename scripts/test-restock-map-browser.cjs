// The restock map, in a real browser (Nov 25 2026, owner: "the map is terrible").
// Checks what was wrong with the old one: it opens close in on the stores, pins do
// not sit on top of each other, it drags any distance, zooms, groups open when
// tapped, a tapped store shows its card, the list follows the map, and "near me" works.
// Nov 27 2026: the state's store directory is on the map (not five hand-typed stores),
// two fingers and Ctrl + wheel zoom smoothly and settle on a whole level, and the pins
// follow the map to wherever "near me" takes it.
// Nov 28 2026 ("fix the blurry tiles on high-DPI screens"): the streets are drawn with MapLibre for the
// screen's real pixels (checked on a 2x phone) and sit exactly under the pins; when the style cannot load,
// the OSM pictures come back with their Referer and credit.
// Dec 13 2026: reports that load after the map opened re-center it once, unless the map is already in use.
// Map pictures and the map style are answered locally so the test never calls a map server.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, expect } = require("@playwright/test");

const output = path.resolve(process.env.QA_OUTPUT_DIR || "artifacts/qa/restock-map");
fs.mkdirSync(output, { recursive: true });
const appUrl = new URL(process.env.APP_URL || "http://127.0.0.1:5242");
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(appUrl.hostname), "Synthetic map checks are loopback only");
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
// A one-layer style: enough for MapLibre to draw, with nothing fetched from the internet.
const STYLE = JSON.stringify({ version: 8, sources: {}, layers: [{ id: "land", type: "background", paint: { "background-color": "#d8d2c8" } }] });
// Reports come from the server a moment after the stores, and the app's local test mode never asks it. So the
// card is drawn alone on an empty page of the app's own server, with reports handed to it late.
// Two towns about 170 miles apart: the map opens on the busier one (Norfolk); the late report is in Fairfax.
async function checkLateReports(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", serviceWorkers: "block" });
  await context.route("https://tile.openstreetmap.org/**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }));
  await context.route("https://tiles.openfreemap.org/**", (route) => (route.request().url() === STYLE_URL ? route.fulfill({ status: 200, contentType: "application/json", body: STYLE }) : route.fulfill({ status: 404, body: "" })));
  await context.route("**/__qa/late-reports", (route) => route.fulfill({ status: 200, contentType: "text/html", body: '<!doctype html><html><body><main id="root" class="app" data-theme="light"></main></body></html>' }));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto(`${appUrl.origin}/__qa/late-reports`, { waitUntil: "load" });
    await page.evaluate(async () => {
      // What the app's page sets up for the dev server's React plugin.
      Object.assign(window, { $RefreshReg$: () => {}, $RefreshSig$: () => (type) => type, __vite_plugin_react_preamble_installed__: true });
      // The app's own copy of React, at the address its entry file uses.
      const entry = await (await fetch("/src/main.jsx")).text();
      const address = (name) => new RegExp('"([^"]*/' + name + '\\.js[^"]*)"').exec(entry)[1];
      const load = (url) => import(url).then((module) => module.default || module);
      const React = await load(address("react"));
      const { createRoot } = await load(address("react-dom_client"));
      await import("/src/index.css");
      await import("/src/App.css");
      const { default: RestockMapCard } = await import("/src/features/restocks/RestockMapCard.jsx");
      const town = (prefix, count, lat, lng, city) => Array.from({ length: count }, (_, index) => ({ id: prefix + index, name: city + " Store " + index, retailer: "Target", city, state: "VA", latitude: lat + index * 0.004, longitude: lng + index * 0.004 }));
      const stores = [...town("n", 12, 36.85, -76.28, "Norfolk"), ...town("f", 4, 38.85, -77.3, "Fairfax")];
      const report = (storeId) => ({ storeId, status: "confirmed", productName: "Booster box", observedAt: new Date(Date.now() - 3600000).toISOString() });
      let root = null;
      const show = (props) => root.render(React.createElement(RestockMapCard, { stores, stateCode: "VA", isFollowed: () => false, onReportAtStore: () => {}, ...props }));
      window.qaOpen = () => { root?.unmount(); root = createRoot(document.getElementById("root")); show({ reports: [], reportsLoading: true }); };
      window.qaReports = (...ids) => show({ reports: ids.map(report), reportsLoading: false });
    });
    const map = page.locator(".restock-slippy");
    const center = async () => (await map.getAttribute("data-center")).split(",").map(Number);
    const storeCard = page.locator(".restock-map-card__store-copy strong");
    const near = (spot, lat, lng) => Math.abs(spot[0] - lat) < 0.3 && Math.abs(spot[1] - lng) < 0.3;
    const open = async () => {
      await page.evaluate(() => window.qaOpen());
      await expect.poll(async () => near(await center(), 36.87, -76.26), { message: "With no reports yet, the map opens on the busiest town", timeout: 15000 }).toBe(true);
      await expect(storeCard).toHaveText(/^Norfolk Store/);
    };

    await open();
    await page.evaluate(() => window.qaReports("f1"));
    await expect.poll(async () => near(await center(), 38.854, -77.296), { message: "Late reports re-center an untouched map on the reported store", timeout: 5000 }).toBe(true);
    await expect(storeCard).toHaveText("Fairfax Store 1");
    await expect(page.locator(".restock-pin.is-selected.is-confirmed")).toBeVisible();

    // Only the first load does that: a report that comes in afterwards leaves the map where it is.
    const settled = await center();
    await page.evaluate(() => window.qaReports("n3", "f1"));
    await expect(page.locator(".restock-map-card__head p")).toHaveText(/^2 stores with a report/);
    await page.waitForTimeout(300);
    assert.deepEqual(await center(), settled, "A later report does not move the map");

    // Someone already using the map keeps their place: a drag, a button on the map, or a button in the card.
    const uses = {
      "a drag": async () => {
        const box = await page.locator(".restock-slippy__canvas").boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 - 30, { steps: 4 });
        await page.mouse.up();
      },
      "the zoom button": () => page.getByRole("button", { name: "Zoom in", exact: true }).click(),
      "an arrow key": async () => { await page.locator(".restock-slippy__canvas").focus(); await page.keyboard.press("ArrowRight"); },
      "a button in the card": () => page.getByRole("button", { name: "Report here", exact: true }).click(),
    };
    for (const [name, use] of Object.entries(uses)) {
      await open();
      await use();
      await page.waitForTimeout(300);
      const kept = await center();
      const shownStore = await storeCard.innerText();
      await page.evaluate(() => window.qaReports("f1"));
      await expect(page.locator(".restock-map-card__head p")).toHaveText(/^1 store with a report/);
      await page.waitForTimeout(300);
      assert.deepEqual(await center(), kept, `After ${name}, late reports leave the map alone`);
      assert.equal(await storeCard.innerText(), shownStore, `After ${name}, the store under the map stays the same`);
    }
    assert.deepEqual(errors, [], "No page errors");
    console.log("PASS restock map late reports");
  } catch (error) {
    await page.screenshot({ path: path.join(output, "late-reports-failure.png") }).catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
}

// style "ok": the sharp base map draws (on the narrowest phone, where its two-part credit is tightest).
// style "down": its style fails, so the OSM pictures are the fallback.
const cases = [{ width: 320, height: 568, theme: "light", scale: 2, style: "ok" }, { width: 390, height: 844, theme: "dark", scale: 3, style: "down" }];

(async () => {
  // Software WebGL where a CI machine has no graphics card, so the sharp base map is checked there too.
  const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
  let step = "start"; let page;
  try {
    step = "late reports";
    await checkLateReports(browser);
    for (const item of cases) {
      const prefix = `${item.width}-${item.theme}`;
      const context = await browser.newContext({ viewport: { width: item.width, height: item.height }, deviceScaleFactor: item.scale, colorScheme: item.theme, reducedMotion: "reduce", serviceWorkers: "block", hasTouch: false, geolocation: { latitude: 38.3032, longitude: -77.4605 }, permissions: ["geolocation"] });
      let tileRequests = 0; const tileReferers = new Set();
      await context.route("https://tile.openstreetmap.org/**", (route) => { tileRequests += 1; tileReferers.add(route.request().headers().referer || ""); route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }); });
      await context.route("https://tiles.openfreemap.org/**", (route) => {
        if (route.request().url() !== STYLE_URL) return route.fulfill({ status: 404, body: "" });
        return item.style === "ok" ? route.fulfill({ status: 200, contentType: "application/json", body: STYLE }) : route.fulfill({ status: 503, body: "Down for the test" });
      });
      page = await context.newPage();
      step = `${prefix}: open the restock map`;
      await page.goto(`${appUrl.origin}/find/restocks?betaLocalMode=true`, { waitUntil: "domcontentloaded" });
      const card = page.locator(".restock-map-card");
      await expect(card).toBeVisible({ timeout: 60000 });
      const map = card.locator(".restock-slippy");
      const canvas = card.locator(".restock-slippy__canvas");
      await expect(canvas).toBeVisible();
      await expect(card.locator(".restock-pin").first()).toBeVisible({ timeout: 30000 });
      // Nov 27 2026: on a phone the map starts on the first screen. The Find header, a one-tab bar and two
      // titles used to push it down: 42% of it showed on a 390px phone, none on a 320px one.
      step = `${prefix}: the map starts on the first screen`;
      const firstScreen = await canvas.evaluate((element) => {
        scrollTo(0, 0);
        const rect = element.getBoundingClientRect();
        const nav = [...document.querySelectorAll(".ops-mobile-nav")].find((bar) => getComputedStyle(bar).display !== "none");
        const bottom = nav ? nav.getBoundingClientRect().top : innerHeight;
        return { top: Math.round(rect.top), height: Math.round(rect.height), shown: Math.round(Math.min(rect.bottom, bottom) - Math.max(rect.top, 0)) };
      });
      assert.ok(firstScreen.shown >= firstScreen.height / 2, `At least half the map shows before scrolling (${firstScreen.shown}px of ${firstScreen.height}px, map top ${firstScreen.top}px)`);
      await canvas.evaluate((element) => element.scrollIntoView({ block: "center" }));
      const zoom = async () => Number(await map.getAttribute("data-zoom"));
      const center = async () => (await map.getAttribute("data-center")).split(",").map(Number);
      // Pins near the edge are drawn half outside the map; a tap goes to one whose middle is well inside.
      const insideMap = async (selector) => {
        const frame = await canvas.boundingBox();
        const pins = card.locator(selector);
        for (let index = 0; index < await pins.count(); index += 1) {
          const pin = await pins.nth(index).boundingBox();
          if (!pin) continue;
          const x = pin.x + pin.width / 2, y = pin.y + pin.height / 2;
          if (x > frame.x + 30 && x < frame.x + frame.width - 70 && y > frame.y + 30 && y < frame.y + frame.height - 60) return pins.nth(index);
        }
        return null;
      };
      // Every store on screen, counting the ones inside group circles.
      const storesInView = () => card.locator(".restock-pin").evaluateAll((pins) => pins.reduce((sum, pin) => sum + (pin.classList.contains("restock-pin--group") ? Number(/^(\d+)/.exec(pin.getAttribute("aria-label"))?.[1] || 0) : 1), 0));

      step = `${prefix}: big enough, and opened on the stores`;
      const box = await canvas.boundingBox();
      assert.ok(box.height >= 300, `The map is tall enough to use (${box.height}px)`);
      assert.ok(box.width >= item.width - 70, `The map uses the width of the screen (${box.width}px of ${item.width})`);
      const openingZoom = await zoom();
      assert.ok(openingZoom >= 9, `Opens on the stores' own area, not on a whole state (zoom ${openingZoom})`);

      // Nov 28 2026: the sharp base map, or the OSM pictures when it cannot draw.
      step = `${prefix}: the base map is sharp (or the OSM pictures stand in)`;
      const webgl2 = await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")));
      const sharp = item.style === "ok" && webgl2;
      if (item.style === "ok" && !webgl2) console.log(`NOTE ${prefix}: this browser has no WebGL2, so the fallback (OSM pictures) is checked instead`);
      await expect(map).toHaveAttribute("data-base", sharp ? "vector" : "raster", { timeout: 20000 });
      const vectorMap = card.locator(".restock-slippy__vector-map");
      // MapLibre reports where it drew; that must be exactly where the pins think the map is.
      const baseUnderPins = async (when) => {
        if (!sharp) return;
        const [ours, theirs] = [{ zoom: await zoom(), center: await center() }, { zoom: Number(await vectorMap.getAttribute("data-zoom")), center: (await vectorMap.getAttribute("data-center")).split(",").map(Number) }];
        assert.ok(Math.abs(theirs.zoom - (ours.zoom - 1)) < 0.002, `${when}: the streets are at the pins' zoom (MapLibre ${theirs.zoom}, map ${ours.zoom})`);
        assert.ok(Math.abs(theirs.center[0] - ours.center[0]) < 0.0002 && Math.abs(theirs.center[1] - ours.center[1]) < 0.0002, `${when}: the streets are centred under the pins (${theirs.center} vs ${ours.center})`);
      };
      if (sharp) {
        await expect(card.locator(".restock-slippy__vector.is-ready")).toBeVisible({ timeout: 20000 });
        const drawn = await vectorMap.locator("canvas").evaluate((element) => ({ width: element.width, height: element.height, cssWidth: element.clientWidth, cssHeight: element.clientHeight, ratio: devicePixelRatio }));
        assert.equal(drawn.ratio, item.scale);
        assert.ok(Math.abs(drawn.width - drawn.cssWidth * item.scale) <= 1 && Math.abs(drawn.height - drawn.cssHeight * item.scale) <= 1, `Drawn for the screen's real pixels, so it is sharp (${drawn.width}x${drawn.height} for ${drawn.cssWidth}x${drawn.cssHeight} at ${item.scale}x)`);
        assert.ok(drawn.cssWidth >= box.width - 1 && drawn.cssHeight >= box.height - 1, "The base map fills the map");
        assert.equal(tileRequests, 0, "No stretched OSM pictures are loaded under the sharp map");
        await baseUnderPins("Opened");
        assert.equal(await card.locator('.restock-slippy__vector [tabindex]:not([tabindex="-1"])').count(), 0, "The base map adds nothing to tab through");
        assert.equal(await card.locator(".restock-slippy__vector").getAttribute("aria-hidden"), "true", "Screen readers hear the map once, not MapLibre's own region");
      } else {
        // The browser asks for the pictures a moment after the map switches to them.
        await expect.poll(() => tileRequests, { message: "Map pictures are requested" }).toBeGreaterThan(0);
        // OpenStreetMap's tile policy (Nov 27 2026): browsers send a Referer with every tile.
        assert.deepEqual([...tileReferers], [`${appUrl.origin}/`], `Every tile request sends the site as its Referer (${[...tileReferers].join(", ")})`);
        assert.equal(await card.locator(".restock-slippy__vector").count(), 0, "The base map that could not draw is gone");
      }
      // The credit is clearly on the map, each part linked, where nothing covers it: "© OpenStreetMap contributors"
      // (OSM's tile policy) and, on the sharp map, "© OpenMapTiles" (OpenFreeMap's terms).
      step = `${prefix}: the map credit`;
      const credits = [...(sharp ? [["© OpenMapTiles", "https://www.openmaptiles.org/"]] : []), ["© OpenStreetMap contributors", "https://www.openstreetmap.org/copyright"]];
      assert.equal(await card.locator(".restock-slippy__credit a").count(), credits.length, "One link per credit");
      for (const [text, href] of credits) {
        const credit = card.getByRole("link", { name: new RegExp(`^${text}`) });
        await expect(credit).toBeVisible();
        assert.equal(await credit.getAttribute("href"), href);
        assert.ok(await credit.evaluate((link) => {
          const rect = link.getBoundingClientRect();
          const points = [[rect.left + 3, rect.top + rect.height / 2], [rect.left + rect.width / 2, rect.top + rect.height / 2], [rect.right - 3, rect.top + rect.height / 2]];
          return points.every(([x, y]) => { const hit = document.elementFromPoint(x, y); return Boolean(hit && link.contains(hit)); });
        }), `Nothing covers "${text}", end to end`);
        const creditFont = await credit.evaluate((link) => parseFloat(getComputedStyle(link).fontSize));
        assert.ok(creditFont >= 12, `"${text}" is readable (${creditFont}px)`);
      }
      // Nov 27 2026: Find > Restocks loads the state's store directory. Before, a fresh visit
      // showed only the five hand-typed Virginia Beach stores, at guessed spots.
      const opened = await storesInView();
      assert.ok(opened >= 20, `The map shows the state's stores, not a handful (${opened} in view)`);

      step = `${prefix}: pins do not sit on top of each other`;
      const pinBoxes = await card.locator(".restock-pin").evaluateAll((pins) => pins.map((pin) => { const rect = pin.getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, width: rect.width, height: rect.height }; }));
      assert.ok(pinBoxes.length >= 1, "There are pins on the map");
      for (let a = 0; a < pinBoxes.length; a += 1) for (let b = a + 1; b < pinBoxes.length; b += 1) {
        assert.ok(Math.hypot(pinBoxes[a].x - pinBoxes[b].x, pinBoxes[a].y - pinBoxes[b].y) >= 40, "Two pins are never stacked");
      }
      await page.screenshot({ path: path.join(output, `${prefix}-open.png`) });

      step = `${prefix}: zoom buttons`;
      for (const name of ["Zoom in", "Zoom out", "Show stores near me"]) {
        const control = await card.getByRole("button", { name, exact: true }).boundingBox();
        assert.ok(control.width >= 44 && control.height >= 44, `${name} is a 44px touch target`);
      }
      await card.getByRole("button", { name: "Zoom in", exact: true }).click();
      assert.equal(await zoom(), openingZoom + 1);
      await baseUnderPins("Zoomed in");
      await card.getByRole("button", { name: "Zoom out", exact: true }).click();
      assert.equal(await zoom(), openingZoom);

      step = `${prefix}: a trackpad pinch (Ctrl + wheel) zooms smoothly, then settles on a whole level`;
      // Read inside the page two frames after the wheel, before the map settles (220 ms later).
      const wheel = (deltaY) => canvas.evaluate(async (element, delta) => {
        const box = element.getBoundingClientRect();
        element.dispatchEvent(new WheelEvent("wheel", { deltaY: delta, ctrlKey: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, bubbles: true, cancelable: true }));
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return Number(element.closest(".restock-slippy").getAttribute("data-zoom"));
      }, deltaY);
      const between = await wheel(-30);
      assert.ok(between > openingZoom && between < openingZoom + 1, `Zooms part of a level with the fingers (zoom ${between})`);
      await expect.poll(zoom, { timeout: 3000 }).toBe(openingZoom);
      await wheel(-80);
      await expect.poll(zoom, { timeout: 3000 }).toBe(openingZoom + 1);
      await card.getByRole("button", { name: "Zoom out", exact: true }).click();
      assert.equal(await zoom(), openingZoom);

      step = `${prefix}: two fingers zoom smoothly with the fingers, then settle on a whole level`;
      const pinchedTo = await canvas.evaluate(async (element) => {
        const box = element.getBoundingClientRect();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        const fire = (type, id, at) => element.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", isPrimary: id === 1, button: 0, clientX: at, clientY: y, bubbles: true, cancelable: true }));
        const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        fire("pointerdown", 1, x - 30); fire("pointerdown", 2, x + 30);
        for (let spread = 1; spread <= 3; spread += 1) { fire("pointermove", 1, x - 30 - spread * 5); fire("pointermove", 2, x + 30 + spread * 5); }
        await frames();
        const during = Number(element.closest(".restock-slippy").getAttribute("data-zoom"));
        fire("pointerup", 1, x - 45); fire("pointerup", 2, x + 45);
        return during;
      });
      // Fingers 60 px apart spread to 90 px: half again as big, a little over half a level.
      assert.ok(Math.abs(pinchedTo - (openingZoom + Math.log2(1.5))) < 0.05, `The map grows with the fingers (zoom ${pinchedTo})`);
      await expect.poll(zoom, { timeout: 3000 }).toBe(openingZoom + 1);
      await card.getByRole("button", { name: "Zoom out", exact: true }).click();
      assert.equal(await zoom(), openingZoom);

      step = `${prefix}: drags any distance`;
      const before = await center();
      const requestsBefore = tileRequests;
      const from = { x: box.x + box.width / 2, y: (await canvas.boundingBox()).y + box.height / 2 };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let moved = 0; moved < 5; moved += 1) await page.mouse.move(from.x - 60 * (moved + 1), from.y - 40 * (moved + 1), { steps: 4 });
      await page.mouse.up();
      const after = await center();
      assert.ok(after[1] > before[1] && after[0] < before[0], "Dragging up and left shows what is to the south-east");
      await card.getByRole("button", { name: "Zoom in", exact: true }).click();
      await card.getByRole("button", { name: "Zoom in", exact: true }).click();
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 260, from.y + 180, { steps: 8 });
      await page.mouse.up();
      if (sharp) await baseUnderPins("Dragged far");
      else await expect.poll(() => tileRequests, { message: "Moving the map loads new map pictures (the old map could only shift about 50 px)" }).toBeGreaterThan(requestsBefore);
      step = `${prefix}: keyboard`;
      const beforeKeys = await center();
      await canvas.focus();
      await page.keyboard.press("ArrowRight");
      assert.notDeepEqual(await center(), beforeKeys, "Arrow keys move the map");
      await page.keyboard.press("-");
      await page.keyboard.press("-");
      assert.equal(await zoom(), openingZoom);

      step = `${prefix}: the list brings a store to the middle and shows its card`;
      const list = card.locator(".restock-map-card__list button");
      await expect(list).toHaveCount(4);
      const more = card.locator(".restock-map-card__more");
      if (await more.count()) {
        await more.click();
        assert.ok(await list.count() > 4, "Show all lists every store");
        await more.click();
        await expect(list).toHaveCount(4);
      }
      // The list follows the map a moment after it stops moving; wait for it to settle, then pick by name.
      await page.waitForTimeout(500);
      const rowTitle = await list.nth(1).locator("strong").innerText();
      await card.locator(".restock-map-card__list button").filter({ has: page.locator("strong", { hasText: rowTitle }) }).first().click();
      await expect(card.locator(".restock-map-card__store-copy strong")).toHaveText(rowTitle);
      await expect(card.locator(".restock-pin.is-selected")).toBeVisible();
      assert.ok(await zoom() >= 13, "A store picked from the list is shown close up");
      const selectedBox = await card.locator(".restock-pin.is-selected").boundingBox();
      const canvasNow = await canvas.boundingBox();
      assert.ok(Math.abs(selectedBox.x + selectedBox.width / 2 - (canvasNow.x + canvasNow.width / 2)) < 6, "The picked store is in the middle of the map");
      await expect(card.locator(".restock-pin__tag")).toHaveText(rowTitle);

      step = `${prefix}: store card actions`;
      const store = card.locator(".restock-map-card__store");
      await expect(store.getByRole("link", { name: "Directions", exact: true })).toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\//);
      for (const control of [store.getByRole("button", { name: "Report here", exact: true }), store.getByRole("link", { name: "Directions", exact: true })]) {
        const controlBox = await control.boundingBox();
        assert.ok(controlBox.height >= 44, "Store actions are 44px touch targets");
      }
      assert.doesNotMatch(await store.innerText(), /^\d+ - /m, "Store names are not shown as directory codes");

      step = `${prefix}: tapping a pin picks that store`;
      const single = await insideMap(".restock-pin:not(.restock-pin--group):not(.is-selected)");
      if (single) {
        const label = await single.getAttribute("aria-label");
        await single.click();
        await expect(card.locator(".restock-pin.is-selected")).toHaveAttribute("aria-label", label);
      }

      step = `${prefix}: a group of stores opens when tapped`;
      for (let out = 0; out < 6 && !(await insideMap(".restock-pin--group")); out += 1) await card.getByRole("button", { name: "Zoom out", exact: true }).click();
      const group = await insideMap(".restock-pin--group");
      if (group) {
        const groupZoom = await zoom();
        await expect(group).toHaveAttribute("aria-label", /^\d+ stores here\. Zoom in to see them\.$/);
        await group.click();
        assert.equal(await zoom(), Math.min(17, groupZoom + 2), "Tapping a group zooms in on it");
      }

      step = `${prefix}: near me`;
      await card.getByRole("button", { name: "Show stores near me", exact: true }).click();
      await expect(card.locator(".restock-slippy__you")).toBeVisible({ timeout: 15000 });
      const here = await center();
      assert.ok(Math.abs(here[0] - 38.3032) < 0.01 && Math.abs(here[1] + 77.4605) < 0.01, "The map moves to where you are");
      assert.equal(await zoom(), 12);
      // The pins follow the map: wherever it goes, that town's stores are there (not a fixed 60).
      await expect.poll(storesInView, { timeout: 5000 }).toBeGreaterThan(3);

      step = `${prefix}: fits the screen`;
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "No sideways scroll");
      await canvas.evaluate((element) => element.scrollIntoView({ block: "start" }));
      await page.screenshot({ path: path.join(output, `${prefix}-near-me.png`) });
      await context.close();
      console.log(`PASS restock map ${prefix}`);
    }
  } catch (error) {
    await page?.screenshot({ path: path.join(output, "failure.png") }).catch(() => {});
    console.error(`FAILED at: ${step}`);
    throw error;
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
