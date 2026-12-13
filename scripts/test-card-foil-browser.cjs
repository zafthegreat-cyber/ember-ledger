const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, expect } = require("@playwright/test");

// Holo and reverse holo shine in the real app: the right foil area per printing,
// none on normal cards, light that follows phone tilt, and nothing when the
// device asks for reduced motion. Synthetic local cards only.
const base = new URL(process.env.APP_URL || "http://127.0.0.1:5217").origin;
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(base).hostname), "Foil checks use disposable local data");
const output = path.resolve(process.env.QA_OUTPUT_DIR || "artifacts/qa/card-foil-browser");
const appKey = "et-tcg-beta-data";
const cardImage = `${base}/__qa/foil/card.svg`;
// A plain synthetic card: warm frame, an artwork window, dark text lines.
const cardSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="630" height="880" viewBox="0 0 630 880"><rect width="630" height="880" rx="30" fill="#e8c86b"/><rect x="24" y="24" width="582" height="832" rx="18" fill="#efe4d6"/><rect x="47" y="86" width="536" height="334" fill="#b05a7a"/><circle cx="315" cy="250" r="110" fill="#f3d987"/>' + Array.from({ length: 8 }, (_, line) => `<rect x="60" y="${470 + line * 44}" width="${380 + (line % 3) * 50}" height="16" fill="#2a1418"/>`).join("") + "</svg>";
const shared = { workspaceId: "workspace-personal-local-beta", ownedItemPurpose: "PERSONAL_COLLECTION", status: "Personal Collection", productType: "Card", productClassification: "Raw card", catalogType: "card", game: "Pokemon TCG", language: "English", setName: "SV01: Scarlet & Violet Base Set", quantity: 1, condition: "Near Mint", purchaseDate: "2026-10-01", allocatedItemCost: 1, marketPrice: 2, imageUrl: cardImage, catalogImageUrl: cardImage };
const records = [
  { ...shared, id: "qa-foil-holo", name: "QA Holo Card", cardName: "QA Holo Card", cardNumber: "001/198", variant: "Holofoil", finish: "Holofoil" },
  { ...shared, id: "qa-foil-reverse", name: "QA Reverse Card", cardName: "QA Reverse Card", cardNumber: "002/198", variant: "Reverse Holofoil", finish: "Reverse Holofoil" },
  { ...shared, id: "qa-foil-normal", name: "QA Normal Card", cardName: "QA Normal Card", cardNumber: "003/198", variant: "Normal", finish: "Normal" },
];
const tilt = (page, beta, gamma) => page.evaluate(([b, g]) => window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: 0, beta: b, gamma: g })), [beta, gamma]);

async function setup(browser, reducedMotion, desktop = false) {
  const device = desktop ? { viewport: { width: 1280, height: 860 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  const context = await browser.newContext({ ...device, reducedMotion, serviceWorkers: "block" });
  const safety = { writes: [], external: [], errors: [] };
  await context.route("**/*", route => {
    const request = route.request(); const url = new URL(request.url());
    if (!["GET", "HEAD"].includes(request.method())) { safety.writes.push(`${request.method()} ${url.pathname}`); return route.abort(); }
    if (url.origin !== base) { safety.external.push(url.hostname); return route.abort(); }
    if (url.pathname === "/__qa/foil/card.svg") return route.fulfill({ contentType: "image/svg+xml", body: cardSvg });
    if (url.pathname.startsWith("/api/")) return route.fulfill({ contentType: "application/json", body: '{"configured":false}' });
    return route.continue();
  });
  await context.routeWebSocket("**/*", socket => socket.close());
  await context.addInitScript(({ appKey, records }) => {
    if (localStorage.getItem("__qa_card_foil_seeded")) return;
    localStorage.setItem("__qa_card_foil_seeded", "true");
    localStorage.setItem("et-tcg-app-theme", "dark");
    localStorage.setItem(appKey, JSON.stringify({ userType: "collector", dashboardPreset: "simple", appThemeChoice: "dark", profile: { userId: "local-beta", email: "foil-qa@example.test", displayName: "Synthetic foil collector", appRole: "user", appAccess: "approved" }, subscriptionProfile: { tier: "collector", featureTier: "collector", subscriptionPlan: "collector", subscriptionStatus: "active" }, appSetupPersonalization: { experiencePersona: "collector", optionalTools: { community: false, family: false, assistant: false } }, activeWorkspaceId: "workspace-personal-local-beta", items: records }));
  }, { appKey, records });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => safety.errors.push(error.message));
  await page.goto(`${base}/collection?betaLocalMode=true`, { timeout: 60000 });
  const portfolio = page.getByRole("region", { name: "Collection portfolio", exact: true });
  await expect(portfolio).toBeVisible({ timeout: 45000 });
  return { context, page, portfolio, safety };
}

const tile = (portfolio, name) => portfolio.locator(".collection-portfolio-item").filter({ hasText: name }).locator(".catalog-item-display__surface").first();

async function openInspector(page, name) {
  await page.getByRole("region", { name: "Collection portfolio", exact: true }).getByText(name, { exact: true }).first().click();
  await page.getByRole("button", { name: `Inspect ${name} in 3D` }).first().click();
  const object = page.locator(".product-inspect__object").first();
  await expect(object).toHaveAttribute("data-art-ready", "true", { timeout: 20000 });
  return object;
}
const lightX = object => object.evaluate(node => parseFloat(node.style.getPropertyValue("--reflection-x")));

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    const { context, page, portfolio, safety } = await setup(browser, "no-preference");
    const before = await page.evaluate(key => JSON.stringify(JSON.parse(localStorage.getItem(key)).items), appKey);

    // Grid tiles: holo on the artwork window, reverse on the body, none on normal.
    for (const [name, foil, mask] of [["QA Holo Card", "holo", "modern-holo-mask"], ["QA Reverse Card", "reverse", "modern-reverse-mask"]]) {
      const surface = tile(portfolio, name);
      await expect(surface).toHaveAttribute("data-foil", foil);
      assert.match(await surface.evaluate(node => node.style.getPropertyValue("--foil-mask")), new RegExp(mask));
      await expect(surface.locator(".catalog-item-display__foil")).toHaveCount(1);
    }
    await expect(tile(portfolio, "QA Normal Card")).toHaveAttribute("data-foil", "regular");
    await expect(tile(portfolio, "QA Normal Card").locator(".catalog-item-display__foil")).toHaveCount(0);
    const tileLight = () => tile(portfolio, "QA Holo Card").evaluate(node => parseFloat(node.style.getPropertyValue("--tile-light-x") || "50"));
    await tilt(page, 45, 0); await tilt(page, 45, 20);
    await expect.poll(tileLight).toBeLessThan(30);
    // A card tile itself turns further than the old 12 degrees.
    await expect.poll(() => tile(portfolio, "QA Holo Card").evaluate(node => parseFloat(node.style.getPropertyValue("--item-yaw")))).toBeGreaterThan(12.5);
    // Each card tile has its own soft shadow beside the clipped card, sized to the card.
    const tileShadow = await portfolio.locator(".collection-portfolio-item").filter({ hasText: "QA Normal Card" }).locator(".catalog-item-display__shadow").first().evaluate(node => ({ opacity: Number(getComputedStyle(node).opacity), width: node.getBoundingClientRect().width, card: node.nextElementSibling.getBoundingClientRect().width }));
    assert.ok(tileShadow.opacity > .2 && tileShadow.width > tileShadow.card * .8, `card tile shadow ${JSON.stringify(tileShadow)}`);
    await tilt(page, 45, -20);
    await expect.poll(tileLight).toBeGreaterThan(70);
    await tile(portfolio, "QA Holo Card").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(output, "tiles-tilted.png") });

    // Inspector: tilt sweeps the light across the holo window.
    const object = await openInspector(page, "QA Holo Card");
    await expect(object).toHaveAttribute("data-finish", "holo");
    await expect(object.locator(".product-inspect__card-shadow")).toHaveCount(1);
    await expect.poll(() => object.locator(".product-inspect__card-shadow").evaluate(node => Number(getComputedStyle(node).opacity))).toBeGreaterThan(.4);
    assert.match(await object.evaluate(node => node.style.getPropertyValue("--foil-mask")), /modern-holo-mask/);
    await tilt(page, 45, 0);
    await expect(object).toHaveAttribute("data-foil-motion", "tilt");
    await expect.poll(() => lightX(object)).toBeGreaterThan(35);
    const flat = await lightX(object);
    await tilt(page, 45, 20);
    await expect.poll(() => lightX(object)).toBeLessThan(flat - 25);
    // The card itself turns and slides with the phone, well past the light's angle.
    await expect.poll(() => object.evaluate(node => parseFloat(node.style.getPropertyValue("--inspect-yaw")))).toBeGreaterThan(20);
    assert.ok(await object.evaluate(node => parseFloat(node.style.getPropertyValue("--inspect-drift-x"))) > 8, "the card slides toward the side tipped down");
    await tilt(page, 45, -20);
    await expect.poll(() => lightX(object)).toBeGreaterThan(flat + 25);
    const foil = await object.locator(".product-inspect__foil").evaluate(node => ({ opacity: Number(getComputedStyle(node).opacity), blend: getComputedStyle(node).mixBlendMode }));
    assert.ok(foil.opacity > .5, `the holo foil is clearly visible (${foil.opacity})`);
    assert.equal(foil.blend, "color-dodge");
    await page.locator(".product-inspect__stage").first().screenshot({ path: path.join(output, "inspector-holo-tilted.png") });
    assert.equal(await page.evaluate(key => JSON.stringify(JSON.parse(localStorage.getItem(key)).items), appKey), before, "looking at foil never changes saved records");
    assert.deepEqual(safety.writes, []); assert.deepEqual(safety.external, []); assert.deepEqual(safety.errors, []);
    await context.close();

    // Reduced motion: the foil stays, but nothing moves.
    const still = await setup(browser, "reduce");
    const stillObject = await openInspector(still.page, "QA Reverse Card");
    await expect(stillObject).toHaveAttribute("data-finish", "reverse");
    assert.match(await stillObject.evaluate(node => node.style.getPropertyValue("--foil-mask")), /modern-reverse-mask/);
    const resting = await lightX(stillObject);
    await tilt(still.page, 45, 0); await tilt(still.page, 45, 20); await still.page.waitForTimeout(400);
    assert.equal(await lightX(stillObject), resting, "reduced motion ignores phone tilt");
    await expect(stillObject).not.toHaveAttribute("data-foil-motion", "tilt");
    assert.deepEqual(still.safety.writes, []); assert.deepEqual(still.safety.external, []); assert.deepEqual(still.safety.errors, []);
    await still.context.close();
    // On a computer a card tile leans toward the mouse and settles when it leaves.
    const desk = await setup(browser, "no-preference", true);
    for (const name of ["QA Holo Card", "QA Normal Card"]) {
      const host = desk.portfolio.locator(".collection-portfolio-item").filter({ hasText: name }).locator(".catalog-item-display").first();
      const yaw = () => tile(desk.portfolio, name).evaluate(node => parseFloat(node.style.getPropertyValue("--item-yaw") || "0"));
      await host.scrollIntoViewIfNeeded(); const box = await host.boundingBox();
      await desk.page.mouse.move(box.x + box.width * .95, box.y + box.height / 2, { steps: 4 });
      await expect.poll(yaw).toBeGreaterThan(10);
      await desk.page.mouse.move(box.x + box.width * .05, box.y + box.height / 2, { steps: 4 });
      await expect.poll(yaw).toBeLessThan(-10);
      await desk.page.mouse.move(2, 2);
      await expect.poll(yaw).toBe(0);
    }
    assert.deepEqual(desk.safety.writes, []); assert.deepEqual(desk.safety.external, []); assert.deepEqual(desk.safety.errors, []);
    await desk.context.close();
    console.log("Card foil browser checks passed.");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
