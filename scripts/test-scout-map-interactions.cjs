// Dec 12 2026 ("give it sharp streets"): the Scout map draws its streets with MapLibre, like the restock map.
// The phone (2x) checks the streets are drawn for the screen's real pixels, sit exactly under the pins as the
// map zooms, and carry their two-part credit on top of the map. The desktop makes the street style fail, so
// the OSM pictures come back with their own credit. Map requests are answered locally: no map server is called.
const fs = require("node:fs");
const path = require("node:path");
const { chromium, expect } = require("@playwright/test");

const appUrl = new URL(process.env.APP_URL || "http://127.0.0.1:5203/");
const artifactDir = path.join(process.cwd(), "artifacts", "qa", "scout-map-interactions");
const mapSelector = ".scout-command-real-map";
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
// A one-layer style: enough for MapLibre to draw, with nothing fetched from the internet.
const STYLE = JSON.stringify({ version: 8, sources: {}, layers: [{ id: "land", type: "background", paint: { "background-color": "#d8d2c8" } }] });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// style "ok": the sharp base map can load; "down": its style fails, so the OSM pictures are the fallback.
async function answerMapRequests(context, style) {
  const seen = { tiles: 0 };
  await context.route("https://tile.openstreetmap.org/**", (route) => {
    seen.tiles += 1;
    return route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
  });
  await context.route("https://tiles.openfreemap.org/**", (route) => {
    if (route.request().url() !== STYLE_URL) return route.fulfill({ status: 404, body: "" });
    return style === "ok"
      ? route.fulfill({ status: 200, contentType: "application/json", body: STYLE })
      : route.fulfill({ status: 503, body: "Down for the test" });
  });
  return seen;
}

// The credit is on the map, readable and on top: OSM's tile policy and OpenFreeMap's terms.
async function checkCredit(page, parts) {
  const credit = page.locator(`${mapSelector} .scout-tile-map-attribution`);
  await credit.scrollIntoViewIfNeeded();
  await expect(credit).toBeVisible();
  const shown = await credit.locator(":scope > *").allTextContents();
  assert(JSON.stringify(shown) === JSON.stringify(parts), `Map credit reads ${JSON.stringify(shown)}, expected ${JSON.stringify(parts)}`);
  const onTop = await credit.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(box.left + 8, box.top + box.height / 2));
  });
  assert(onTop, "The map credit is drawn on top of the map, not under it.");
}

// The sharp base map shows the same place at the same zoom as the pins (MapLibre's zoom counts 512 px tiles).
async function checkStreetsUnderPins(page, when) {
  const map = page.locator(mapSelector);
  const vectorMap = page.locator(`${mapSelector} .scout-tile-map-vector-map`);
  await expect.poll(async () => {
    const ours = { zoom: Number(await map.getAttribute("data-zoom")), center: await map.getAttribute("data-center") };
    const theirs = { zoom: Number(await vectorMap.getAttribute("data-zoom")) + 1, center: await vectorMap.getAttribute("data-center") };
    return Math.abs(ours.zoom - theirs.zoom) < 0.01 && ours.center === theirs.center ? "same" : JSON.stringify({ ours, theirs });
  }, { message: `${when}: the streets sit under the pins`, timeout: 5000 }).toBe("same");
}

async function selectFirstStore(page, pins) {
  const selectedStore = page.locator(".scout-command-selected");
  await pins.nth(0).click();
  await page.waitForTimeout(150);
  if (await selectedStore.count() === 0) {
    await pins.nth(0).click();
    await page.waitForTimeout(150);
  }
  const selectedCount = await selectedStore.count();
  if (!selectedCount) {
    const pinState = await pins.nth(0).evaluate((element) => ({
      ariaLabel: element.getAttribute("aria-label"),
      className: element.className,
      panX: element.closest(".scout-tile-map-canvas")?.dataset.panX,
      panY: element.closest(".scout-tile-map-canvas")?.dataset.panY,
    }));
    throw new Error(`Scout pin did not select a store after reset: ${JSON.stringify(pinState)}`);
  }
  const selectedVisible = await selectedStore.isVisible();
  if (!selectedVisible) {
    const selectedState = await selectedStore.evaluate((element) => ({
      rect: element.getBoundingClientRect().toJSON(),
      display: getComputedStyle(element).display,
      visibility: getComputedStyle(element).visibility,
      text: element.textContent.trim(),
    }));
    throw new Error(`Scout selected-store actions are not visible: ${JSON.stringify(selectedState)}`);
  }
  return selectedStore;
}

async function main() {
  fs.mkdirSync(artifactDir, { recursive: true });
  // Software WebGL where a CI machine has no graphics card, so the sharp base map is checked there too.
  const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const desktopMaps = await answerMapRequests(context, "down");
  const page = await context.newPage();
  const browserErrors = [];

  page.on("console", (message) => {
    // The street style is down on purpose here; the browser logs that failed request.
    if (String(message.location()?.url || "").startsWith("https://tiles.openfreemap.org/")) return;
    if (message.type() === "error" && !/favicon|ResizeObserver loop/i.test(message.text())) {
      browserErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => browserErrors.push(error.message));

  try {
    const url = new URL("/scout", appUrl);
    url.searchParams.set("betaLocalMode", "true");
    url.searchParams.set("themeInspect", "light");
    // "load", not "networkidle": the street style is down, so the base map is removed while MapLibre's worker
    // script may still be loading. Chromium never finishes that cut-off request, so a fresh dev server
    // (the first time it serves the worker, as on a CI shard) never reaches network idle (Dec 12 2026, PR #60).
    // The waits below are what this step needs.
    await page.goto(url.toString(), { waitUntil: "load" });
    await page.locator(mapSelector).waitFor({ state: "visible", timeout: 15000 });

    const tiles = page.locator(`${mapSelector} .scout-tile-map-tile`);
    const pins = page.locator(`${mapSelector} .scout-tile-map-pin`);
    // The street style cannot load, so the OSM pictures stand in, with their own credit.
    await expect(page.locator(mapSelector)).toHaveAttribute("data-base", "raster", { timeout: 20000 });
    await expect(tiles.first()).toBeAttached({ timeout: 10000 });
    assert(await tiles.count() > 0, "Scout map did not render OpenStreetMap tiles.");
    await expect.poll(() => desktopMaps.tiles, { message: "The OSM pictures were requested.", timeout: 10000 }).toBeGreaterThan(0);
    assert(await page.locator(`${mapSelector} .scout-tile-map-vector`).count() === 0, "The base map that could not draw is gone.");
    assert(await pins.count() > 0, "Scout map did not render store pins.");
    await checkCredit(page, ["© OpenStreetMap contributors"]);

    const selectedStore = await selectFirstStore(page, pins);
    assert(await selectedStore.getByRole("button", { name: "Open Store" }).isVisible(), "Selected store did not expose Open Store.");
    assert(await selectedStore.getByRole("button", { name: "Add Report" }).isVisible(), "Selected store did not expose Add Report.");
    await page.screenshot({ path: path.join(artifactDir, "desktop-selected-store.png"), fullPage: false });

    const zoomIn = page.getByRole("button", { name: "Zoom map in" });
    const resetZoom = page.getByRole("button", { name: "Reset map zoom" });
    assert(await zoomIn.isVisible(), "Scout zoom-in control is not visible.");
    await zoomIn.click();
    assert(await resetZoom.isEnabled(), "Scout zoom reset did not activate after zooming.");
    await resetZoom.click();

    const mapCanvas = page.locator(`${mapSelector} .scout-tile-map-canvas`);
    await mapCanvas.focus();
    await page.keyboard.press("ArrowLeft");
    assert(Number(await mapCanvas.getAttribute("data-pan-x")) > 0, "Scout map did not respond to keyboard panning.");
    await page.keyboard.press("Home");
    assert(await mapCanvas.getAttribute("data-pan-x") === "0", "Scout map Home key did not reset its position.");
    const mapBounds = await mapCanvas.boundingBox();
    assert(mapBounds, "Scout map canvas bounds are unavailable.");
    const pinBeforeDrag = await pins.nth(0).boundingBox();
    await page.mouse.move(mapBounds.x + mapBounds.width * 0.46, mapBounds.y + mapBounds.height * 0.54);
    await page.mouse.down();
    await page.mouse.move(mapBounds.x + mapBounds.width * 0.57, mapBounds.y + mapBounds.height * 0.65, { steps: 8 });
    await page.mouse.up();
    const draggedPan = await mapCanvas.evaluate((element) => ({
      x: Number(element.dataset.panX || 0),
      y: Number(element.dataset.panY || 0),
    }));
    assert(Math.abs(draggedPan.x) > 8 || Math.abs(draggedPan.y) > 8, "Scout map did not retain pointer-drag pan state.");
    const pinAfterDrag = await pins.nth(0).boundingBox();
    assert(
      pinBeforeDrag && pinAfterDrag && (Math.abs(pinAfterDrag.x - pinBeforeDrag.x) > 8 || Math.abs(pinAfterDrag.y - pinBeforeDrag.y) > 8),
      "Scout store pins did not move with the dragged map layer."
    );
    assert(await resetZoom.isEnabled(), "Scout map reset did not activate after panning.");
    await page.screenshot({ path: path.join(artifactDir, "desktop-dragged-map.png"), fullPage: false });
    await resetZoom.click();
    assert(await mapCanvas.getAttribute("data-pan-x") === "0" && await mapCanvas.getAttribute("data-pan-y") === "0", "Scout map reset did not clear pan state.");
    await page.waitForTimeout(200);

    const storeList = page.getByRole("button", { name: "Store list" });
    await storeList.click();
    await page.locator(".scout-command-map-list").waitFor({ state: "visible" });
    assert(await page.locator(".scout-command-map-list > button").count() > 0, "Store list view did not render mapped stores.");
    await page.screenshot({ path: path.join(artifactDir, "desktop-store-list.png"), fullPage: false });

    const mapButton = page.getByRole("button", { name: "Map", exact: true });
    await mapButton.click();
    await page.locator(mapSelector).waitFor({ state: "visible" });

    await page.getByRole("button", { name: "Open Store", exact: true }).click();
    await page.waitForTimeout(250);
    const storeDetailText = await page.locator("body").innerText();
    if (!/Restocks > Stores >/i.test(storeDetailText)) {
      await page.screenshot({ path: path.join(artifactDir, "desktop-store-open-failure.png"), fullPage: true });
    }
    assert(/Restocks > Stores >/i.test(storeDetailText), `Open Store did not navigate to a store detail surface. Visible route text: ${storeDetailText.slice(-500)}`);
    await page.screenshot({ path: path.join(artifactDir, "desktop-store-detail.png"), fullPage: false });
    const desktopLayout = await page.evaluate(() => ({ width: window.innerWidth, scrollWidth: document.documentElement.scrollWidth }));
    assert(desktopLayout.scrollWidth <= desktopLayout.width + 2, "Scout store detail overflows horizontally on desktop.");

    assert(browserErrors.length === 0, `Scout map emitted browser errors:\n${browserErrors.join("\n")}`);

    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const mobileMaps = await answerMapRequests(mobileContext, "ok");
    const mobilePage = await mobileContext.newPage();
    await mobilePage.goto(url.toString(), { waitUntil: "networkidle" });
    await mobilePage.locator(mapSelector).waitFor({ state: "visible", timeout: 15000 });
    const mobilePins = mobilePage.locator(`${mapSelector} .scout-tile-map-pin`);
    assert(await mobilePins.count() > 0, "Scout map did not render mobile store pins.");
    // The sharp base map, or the OSM pictures on a machine with no WebGL2 at all.
    const webgl2 = await mobilePage.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")));
    await expect(mobilePage.locator(mapSelector)).toHaveAttribute("data-base", webgl2 ? "vector" : "raster", { timeout: 20000 });
    if (webgl2) {
      await expect(mobilePage.locator(`${mapSelector} .scout-tile-map-vector.is-ready`)).toBeAttached({ timeout: 20000 });
      const drawn = await mobilePage.locator(`${mapSelector} .scout-tile-map-vector-map canvas`).evaluate((element) => ({ width: element.width, height: element.height, cssWidth: element.clientWidth, cssHeight: element.clientHeight }));
      assert(Math.abs(drawn.width - drawn.cssWidth * 2) <= 1 && Math.abs(drawn.height - drawn.cssHeight * 2) <= 1, `The streets are drawn for the screen's real pixels, so they are sharp (${drawn.width}x${drawn.height} for ${drawn.cssWidth}x${drawn.cssHeight} at 2x).`);
      assert(await mobilePage.locator(`${mapSelector} .scout-tile-map-tile`).count() === 0 && mobileMaps.tiles === 0, "No stretched OSM pictures are loaded under the sharp map.");
      assert(await mobilePage.locator(`${mapSelector} .scout-tile-map-vector [tabindex]:not([tabindex="-1"])`).count() === 0, "The base map adds nothing to tab through.");
      await checkStreetsUnderPins(mobilePage, "Opened");
      await mobilePage.getByRole("button", { name: "Zoom map in" }).click();
      await checkStreetsUnderPins(mobilePage, "Zoomed in");
      await mobilePage.getByRole("button", { name: "Reset map zoom" }).click();
      await checkStreetsUnderPins(mobilePage, "Reset");
      await checkCredit(mobilePage, ["© OpenMapTiles", "© OpenStreetMap contributors"]);
      await mobilePage.screenshot({ path: path.join(artifactDir, "mobile-sharp-map.png"), fullPage: false });
    }
    await selectFirstStore(mobilePage, mobilePins);
    if (webgl2) await checkStreetsUnderPins(mobilePage, "A store chosen");
    const mobileCanvas = mobilePage.locator(`${mapSelector} .scout-tile-map-canvas`);
    const mobileMapBounds = await mobileCanvas.boundingBox();
    assert(mobileMapBounds, "Mobile Scout map canvas bounds are unavailable.");
    await mobilePage.mouse.move(mobileMapBounds.x + mobileMapBounds.width * 0.46, mobileMapBounds.y + mobileMapBounds.height * 0.5);
    await mobilePage.mouse.down();
    await mobilePage.mouse.move(mobileMapBounds.x + mobileMapBounds.width * 0.57, mobileMapBounds.y + mobileMapBounds.height * 0.42, { steps: 6 });
    await mobilePage.mouse.up();
    const mobilePan = await mobileCanvas.evaluate((element) => Number(element.dataset.panX || 0));
    assert(Math.abs(mobilePan) > 8, "Scout map did not support pointer-drag panning at mobile width.");
    await mobilePage.screenshot({ path: path.join(artifactDir, "mobile-dragged-map.png"), fullPage: false });
    const mobileReset = mobilePage.getByRole("button", { name: "Reset map zoom" });
    assert(await mobileReset.isVisible(), "Mobile Scout map reset is not visible after panning.");
    await mobileReset.click();
    await mobilePage.getByRole("button", { name: "Open Store", exact: true }).click();
    await mobilePage.waitForTimeout(250);
    assert(/Restocks > Stores >/i.test(await mobilePage.locator("body").innerText()), "Open Store did not reach mobile store detail.");
    const mobileLayout = await mobilePage.evaluate(() => ({ width: window.innerWidth, scrollWidth: document.documentElement.scrollWidth }));
    assert(mobileLayout.scrollWidth <= mobileLayout.width + 2, "Scout store detail overflows horizontally on mobile.");
    await mobilePage.screenshot({ path: path.join(artifactDir, "mobile-store-detail.png"), fullPage: false });
    await mobileContext.close();

    console.log(`Scout map interaction test passed: ${webgl2 ? "sharp streets under the pins on a 2x phone, " : ""}the OSM pictures when the street style fails, credits, pointer drag, keyboard-ready pan, pins, zoom, selection, actions, list, and map restore.`);
    console.log(`Screenshots: ${artifactDir}`);
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
