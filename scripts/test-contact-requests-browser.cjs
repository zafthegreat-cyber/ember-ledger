// A parent sends a Spark request, a shop sends a partner request, and an admin reads and answers
// both, on the real screens. Settings links to the one family form, and a Little Sparks request
// that was already sent still reaches the admin and shows the family its answer.
// The server is a stand-in: no real account, email or database is used. The database's own rules
// are tested in test-contact-requests-postgres.mjs, test-little-sparks-postgres.mjs and
// test-beta-access-requests-postgres.mjs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, expect } = require("@playwright/test");

const out = path.resolve("artifacts/qa/contact-requests");
fs.mkdirSync(out, { recursive: true });
const port = 5272;
const base = `http://127.0.0.1:${port}`;
const cloud = "https://code3-qa.supabase.co";
const PEOPLE = {
  parent: { id: "aaaaaaaa-1111-4ccc-8ddd-eeeeeeeeee01", email: "parent@example.test", role: "user" },
  admin: { id: "aaaaaaaa-1111-4ccc-8ddd-eeeeeeeeee02", email: "admin@example.test", role: "admin" },
};

function createStandInServer() {
  const spark = [], sponsor = [], little = [];
  const familyView = (row) => row && Object.fromEntries(Object.entries(row).filter(([key]) => key !== "adminNotes"));
  const refuse = (code, message) => { throw Object.assign(new Error(message), { code }); };
  // A request for access from before sign-up opened to everyone. The app has no form for these any more.
  const access = [{ id: "dddddddd-1111-4ccc-8ddd-000000000001", userId: PEOPLE.parent.id, fullName: "Early Asker", email: PEOPLE.parent.email, cityArea: "Norfolk, VA", collectorType: "parent_family",
    reason: "Collecting with my kids.", rulesAgreed: true, status: "pending", adminNotes: "Older access note.", createdAt: "2026-10-30T12:00:00Z" }];
  const calls = {
    my_beta_access_request: (person) => familyView(access.find((row) => row.userId === person?.id)) || null,
    admin_list_beta_access_requests: () => access,
    admin_review_beta_access_request: (person, { p_id: id, p_status: status, p_admin_notes: notes }) => Object.assign(access.find((row) => row.id === id), { status }, notes === null ? {} : { adminNotes: notes }),
    submit_sponsor_interest(person, { p_request_id: id, p_request: form }) {
      if (!sponsor.some((row) => row.id === id)) sponsor.push({ ...form, id, userId: person?.id || null, status: "new", adminNotes: "", createdAt: new Date().toISOString() });
      return { id, createdAt: sponsor.find((row) => row.id === id).createdAt };
    },
    submit_spark_request(person, { p_request: form }) {
      const now = new Date().toISOString();
      let row = spark.find((entry) => entry.userId === person.id && entry.status !== "archived");
      if (!row) spark.push(row = { id: `bbbbbbbb-1111-4ccc-8ddd-${String(spark.length).padStart(12, "0")}`, userId: person.id, status: "interest_submitted", adminNotes: "", createdAt: now });
      return familyView(Object.assign(row, form, { updatedAt: now }));
    },
    my_spark_request: (person) => familyView(spark.find((row) => row.userId === person.id && row.status !== "archived")) || null,
    admin_list_contact_requests: () => ({ spark, sponsor }),
    admin_review_contact_request(person, { p_kind: kind, p_id: id, p_status: status, p_admin_notes: notes }) {
      const row = { spark, sponsor }[kind].find((entry) => entry.id === id) || refuse("P0002", "That request is gone. Refresh the list.");
      return Object.assign(row, status === null ? {} : { status }, notes === null ? {} : { adminNotes: notes });
    },
    admin_delete_contact_request(person, { p_kind: kind, p_id: id }) {
      const rows = { spark, sponsor }[kind];
      rows.splice(rows.findIndex((row) => row.id === id), 1);
      return true;
    },
    my_little_sparks_application: (person) => familyView(little.find((row) => row.userId === person?.id)) || null,
    admin_list_little_sparks_applications: () => little,
    admin_review_little_sparks_application: (person, { p_id: id, p_status: status }) => Object.assign(little.find((entry) => entry.id === id), { status }),
  };
  return {
    accessRequest: () => access[0],
    async call(name, args, personName) {
      const person = PEOPLE[personName];
      if (name.startsWith("admin_") && personName !== "admin") refuse("42501", "Only the owner and admins can do this.");
      return calls[name](person, args);
    },
    // A request from before the Little Sparks form was taken out of Settings.
    addEarlierRequest(personName) {
      little.push({ id: "cccccccc-1111-4ccc-8ddd-000000000001", userId: PEOPLE[personName].id, guardianName: "Jo Parent", email: PEOPLE[personName].email, childNickname: "Sunny", childAge: "7", applicationNote: "A first deck and sleeves.", status: "pending", adminNotes: "Private team note.", createdAt: new Date().toISOString() });
    },
    async close() {},
  };
}

const checks = [];
const pass = (text) => { checks.push(text); console.log(`PASS ${text}`); };
let lastPage;

async function main() {
  // A made-up project: never the real project's address, key or network.
  Object.assign(process.env, { VITE_SUPABASE_URL: cloud, VITE_SUPABASE_ANON_KEY: "qa-public-not-a-real-key", VITE_PUBLIC_APP_URL: base, VITE_AUTH_VERIFIED_PROVIDERS: "", VITE_AUTH_ACCOUNT_LINKING_VERIFIED: "false", VITE_BETA_LOCAL_MODE: "false" });
  const { createServer } = await import("vite");
  // CODE3_VITE_CONFIG: a local settings file for PCs whose installed packages lag behind.
  // Its own cache, so it never disturbs the app server the other browser tests share.
  const vite = await createServer({ cacheDir: "node_modules/.vite-contact-requests", configFile: process.env.CODE3_VITE_CONFIG || undefined, server: { host: "127.0.0.1", port, strictPort: true } });
  await vite.listen();
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : "chrome", headless: true });
  const server = createStandInServer();
  const errors = [], inboxCallers = [];
  let offline = false;

  async function open(personName) {
    const person = PEOPLE[personName];
    const now = new Date().toISOString();
    const user = person && { id: person.id, aud: "authenticated", role: "authenticated", email: person.email, email_confirmed_at: now, confirmed_at: now, created_at: now, app_metadata: { provider: "email", providers: ["email"] }, user_metadata: { public_username: `qa_${personName}`, first_name: "QA", last_name: personName, age_confirmed_at: now }, identities: [] };
    const context = await browser.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: "block" });
    await context.route("**/*", async (route) => {
      const request = route.request(), url = new URL(request.url());
      // Vite would answer /api/ with the server's own source and reload the page for its packages.
      if (url.origin === base) return url.pathname.startsWith("/api/") ? route.fulfill({ status: 503, contentType: "application/json", body: "{}" }) : route.continue();
      if (url.origin !== cloud) return route.abort();
      const reply = (body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: JSON.stringify(body) });
      if (request.method() === "OPTIONS") return reply({});
      if (url.pathname === "/auth/v1/settings") return reply({ external: { email: true } });
      if (url.pathname === "/auth/v1/token") {
        const seconds = Math.floor(Date.now() / 1000);
        const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
        return reply({ access_token: `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: person.id, aud: "authenticated", role: "authenticated", exp: seconds + 3600, iat: seconds })}.fixture`, refresh_token: "fixture-refresh", token_type: "bearer", expires_in: 3600, user });
      }
      if (url.pathname === "/auth/v1/user") return reply(user);
      const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/(.+)$/)?.[1];
      if (/contact_request|spark_request|sponsor_interest|little_sparks|beta_access_request/.test(rpc || "")) {
        if (/^admin_list_/.test(rpc)) inboxCallers.push(personName);
        if (offline) return route.abort();
        try { return await reply(await server.call(rpc, request.postDataJSON() || {}, personName)); }
        catch (error) { return reply({ code: error.code, message: error.message }, 400); }
      }
      if (rpc) return reply(["has_full_app_access", "code3_current_session_valid"].includes(rpc) || (rpc === "is_admin" && person?.role === "admin"));
      if (url.pathname === "/rest/v1/profiles") {
        const profile = person && { id: person.id, email: person.email, public_username: `qa_${personName}`, display_name: `QA ${personName}`, first_name: "QA", last_name: personName, user_role: person.role, app_role: person.role, tier: "free", beta_status: "approved" };
        const single = (request.headers().accept || "").includes("vnd.pgrst.object");
        return reply(request.method() === "GET" ? (single ? profile : [profile]) : []);
      }
      if (url.pathname.startsWith("/rest/v1/")) return reply([]);
      if (url.pathname.startsWith("/functions/v1/")) return reply({});
      return route.abort();
    });
    const page = await context.newPage();
    lastPage = page;
    page.setDefaultTimeout(30_000);
    await page.addLocatorHandler(page.locator(".app-tour"), () => page.getByRole("button", { name: "Skip tour" }).click());
    page.on("pageerror", (error) => errors.push(`${personName || "guest"}: ${error.message}`));
    // The first visit waits while Vite builds the app, which takes over 30 s on a busy machine.
    await page.goto(base, { timeout: 120_000 });
    await page.waitForLoadState("networkidle", { timeout: 120_000 });
    await page.getByRole("heading", { name: "Welcome back!", exact: true }).waitFor({ timeout: 90_000 });
    if (person) {
      await page.locator('.auth-form input[type="email"]').fill(person.email);
      await page.locator('.auth-form input[type="password"]').fill("fixture-only-password");
      await page.locator(".auth-form").getByRole("button", { name: "Sign in", exact: true }).click();
      const claim = page.getByRole("button", { name: "These are my records", exact: true });
      const home = page.getByRole("heading", { name: "Start with one collecting task", exact: true });
      await claim.or(home).first().waitFor({ timeout: 60_000 });
      if (await claim.isVisible()) await claim.click();
      await home.waitFor({ timeout: 60_000 });
      const setup = page.locator(".smart-setup-modal");
      if (await setup.isVisible()) await setup.getByRole("button", { name: "Skip for now", exact: true }).click();
    } else {
      await page.getByRole("button", { name: "Look around first" }).click();
    }
    return { page, context };
  }
  // Moves inside the running app, so the signed-in session stays as it is.
  const go = (page, route) => page.evaluate((to) => { history.pushState({}, "", to); dispatchEvent(new PopStateEvent("popstate")); }, route);
  const fits = async (page, text) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${text} is wider than the phone`);
  const onDevice = (page) => page.evaluate(() => JSON.stringify(Object.entries(localStorage)));

  try {
    // A shop, without an account.
    const shop = await open("");
    await go(shop.page, "/settings/partnerships");
    const form = shop.page.locator("form").filter({ has: shop.page.getByRole("button", { name: "Send sponsor interest" }) });
    await form.waitFor();
    await form.getByLabel(/^Name/).fill("Pat Shopkeeper");
    await form.getByLabel(/business/i).first().fill("Corner Cards");
    await form.getByLabel(/^Email/).fill("pat@corner.test");
    await form.locator("textarea").fill("We would like to host a learn-to-play day.");
    await form.getByRole("checkbox").first().check();
    await form.getByRole("checkbox").last().check();
    offline = true;
    await form.getByRole("button", { name: "Send sponsor interest" }).click();
    await expect(form.getByRole("alert")).toContainText("This didn't reach Code 3 TCG");
    await expect(form.getByLabel(/^Name/)).toHaveValue("Pat Shopkeeper");
    assert.ok((await onDevice(shop.page)).includes("pat@corner.test"));
    pass("A partner request that can't be sent says so, keeps the form filled in and stays on the device.");
    offline = false;
    await form.getByRole("button", { name: "Send sponsor interest" }).click();
    await expect(form.getByRole("status")).toContainText("Sent to Code 3 TCG");
    await expect(form.getByLabel(/^Name/)).toHaveValue("");
    assert.ok(!(await onDevice(shop.page)).includes("pat@corner.test"));
    await fits(shop.page, "The partner form");
    assert.ok((await form.getByRole("button", { name: "Send sponsor interest" }).boundingBox()).height >= 44);
    await form.getByRole("status").scrollIntoViewIfNeeded();
    await shop.page.screenshot({ path: path.join(out, "partner-sent.png") });
    pass("Trying again sends it, clears the form and removes the device copy.");
    await shop.context.close();

    // A parent, signed in.
    const family = await open("parent");
    const request = family.page.locator("#spark-request-flow");
    const help = family.page.locator("[data-family-program-link]");
    await go(family.page, "/settings/account");
    await expect(help).toContainText("Your Code 3 account works without it.");
    await expect(help.locator("input, textarea, select, form")).toHaveCount(0);
    await expect(family.page.locator("body")).not.toContainText("Little Sparks");
    const openForm = help.getByRole("button", { name: "Open Kids & Community" });
    assert.ok((await openForm.boundingBox()).height >= 44);
    await fits(family.page, "The family help link");
    await help.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await family.page.screenshot({ path: path.join(out, "settings-family-link.png") });
    await openForm.click();
    await expect(family.page).toHaveURL(/\/kids-community$/);
    pass("Settings has a short link to the Spark page and no second form.");
    const openFamilyRequest = async (buttonName) => {
      await go(family.page, "/kids-community");
      await family.page.getByRole("button", { name: buttonName }).first().click();
      await request.waitFor();
    };
    await openFamilyRequest("Request Access");
    await request.getByRole("button", { name: "Submit request" }).click();
    await expect(request.getByRole("alert")).toBeVisible();
    pass("One press checks the Spark form and shows what is missing next to the button.");
    await request.getByLabel("Parent/guardian name").fill("Jo Parent");
    await request.getByLabel("Home ZIP private").fill("23456");
    await request.getByLabel("Child age range").selectOption("6_8");
    for (const box of await request.locator(".spark-v4-access-options input").all()) assert.ok((await box.locator("xpath=..").boundingBox()).height >= 44);
    await request.locator(".spark-v4-access-options input").first().check();
    await request.locator("textarea").fill("A binder and help learning fair trades.");
    for (const box of await request.locator(".spark-v4-request-actions input").all()) await box.check();
    await fits(family.page, "The Spark form");
    await family.page.screenshot({ path: path.join(out, "spark-form.png"), fullPage: true });
    assert.ok((await request.getByRole("button", { name: "Submit request" }).boundingBox()).height >= 44);
    await request.getByRole("button", { name: "Submit request" }).click();
    await expect(request.getByRole("status")).toContainText("Sent to Code 3 TCG");
    const ownRequest = family.page.locator("[data-spark-own-request]");
    await expect(ownRequest).toContainText("Sent to Code 3 TCG");
    const saved = await onDevice(family.page);
    assert.ok(!saved.includes("Jo Parent") && !saved.includes("A binder and help"));
    await family.page.screenshot({ path: path.join(out, "spark-sent.png"), fullPage: true });
    pass("A parent sends a Spark request; it reaches the server and is not left on the device.");

    // Settings now leads to that request.
    await go(family.page, "/settings/account");
    await expect(help).toContainText("Your family's request and its answer are on the Kids & Community page.");
    await help.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await family.page.screenshot({ path: path.join(out, "settings-family-request.png") });
    await help.getByRole("button", { name: "See your request" }).click();
    await expect(ownRequest).toContainText("Sent to Code 3 TCG");
    pass("After sending, the link in Settings opens the family's request.");

    // The same parent had also sent the earlier Little Sparks form.
    server.addEarlierRequest("parent");
    const reloadSettings = async () => {
      await family.page.reload();
      await family.page.waitForLoadState("networkidle");
      await go(family.page, "/settings/account");
    };
    await reloadSettings();
    await expect(help.locator(".status-badge")).toHaveText("Pending");
    await expect(help).toContainText("Your request is with the team.");
    await expect(help.getByRole("button")).toHaveText(["Email support"]);
    assert.ok(!(await onDevice(family.page)).includes("Sunny"));
    pass("A Little Sparks request sent earlier shows as waiting; the child's nickname is not left on the device.");

    // The admin.
    const admin = await open("admin");
    await go(admin.page, "/admin");
    const queue = admin.page.locator("select, button").filter({ hasText: "Kids Program Applications" }).first();
    await queue.waitFor();
    const openQueue = async (name) => {
      const list = admin.page.locator("select").filter({ has: admin.page.locator("option", { hasText: name }) }).first();
      if (await list.count()) await list.selectOption({ label: name });
      else await admin.page.getByRole("button", { name: new RegExp(name) }).first().click();
    };
    await openQueue("Kids Program Applications");
    const card = admin.page.locator('[data-contact-request="spark"]');
    await expect(card).toContainText("Jo Parent");
    await expect(card).toContainText("6-8");
    await expect(card).not.toContainText("parent@example.test");
    await card.getByRole("button", { name: "Show contact details" }).click();
    await expect(card.getByRole("link", { name: "parent@example.test" })).toHaveAttribute("href", "mailto:parent@example.test");
    await card.getByLabel("Private notes").fill("Call after the weekend.");
    await card.getByRole("button", { name: "Save notes" }).click();
    await expect(card.getByRole("status")).toHaveText("Notes saved.");
    await card.getByRole("button", { name: "Mark Invited" }).click();
    await expect(card.locator(".status-badge")).toHaveText("Invited");
    await fits(admin.page, "The admin inbox");
    for (const button of await card.getByRole("button").all()) assert.ok((await button.boundingBox()).height >= 44, `${await button.textContent()} is too small to tap`);
    await card.evaluate((element) => element.scrollIntoView());
    await admin.page.screenshot({ path: path.join(out, "admin-spark.png") });
    assert.ok(!(await onDevice(admin.page)).includes("Jo Parent"));
    pass("An admin reads the family request, saves a private note and invites them; nothing about the family is saved on the admin's device.");
    const little = admin.page.locator("article").filter({ hasText: "Child: Sunny" });
    await expect(little).toContainText("A first deck and sleeves.");
    await little.getByRole("button", { name: "Approved", exact: true }).click();
    await expect(little.locator(".status-badge")).toHaveText("Approved");
    await little.evaluate((element) => element.scrollIntoView());
    await admin.page.screenshot({ path: path.join(out, "admin-little-sparks.png") });
    pass("An admin sees the Little Sparks request sent earlier and approves it.");
    await openQueue("Sponsor Interest");
    const partner = admin.page.locator('[data-contact-request="sponsor"]');
    await expect(partner).toHaveCount(1);
    await expect(partner).toContainText("Corner Cards");
    await partner.getByRole("button", { name: "Archive", exact: true }).click();
    await admin.page.getByRole("button", { name: "Show archived (1)" }).click();
    await partner.getByRole("button", { name: "Delete", exact: true }).click();
    await partner.evaluate((element) => element.scrollIntoView());
    await admin.page.screenshot({ path: path.join(out, "admin-partner-delete.png") });
    await partner.getByRole("button", { name: "Delete for good" }).click();
    await expect(partner).toHaveCount(0);
    await expect(admin.page.getByText("No partner requests yet")).toBeVisible();
    pass("The retried partner request arrived once; an admin can archive it and then delete it after a second tap.");

    // A request for access. Answering keeps a note nobody retyped, and says it does not block the account.
    await openQueue("Beta Access");
    const asker = admin.page.locator("article").filter({ hasText: "Early Asker" });
    await expect(asker).toContainText("Collecting with my kids.");
    await asker.getByRole("button", { name: "Waitlist", exact: true }).click();
    await expect(asker.locator(".status-badge")).toHaveText("Waitlist");
    assert.deepEqual([server.accessRequest().status, server.accessRequest().adminNotes], ["waitlist", "Older access note."]);
    await openQueue("Beta Users");
    await asker.getByPlaceholder("Private review note").fill("Spoke on the phone.");
    await asker.getByRole("button", { name: "Approve", exact: true }).click();
    await expect.poll(() => [server.accessRequest().status, server.accessRequest().adminNotes]).toEqual(["approved", "Spoke on the phone."]);
    await openQueue("Beta Access");
    await asker.getByRole("button", { name: "Denied", exact: true }).click();
    const confirmDeny = admin.page.getByRole("dialog").filter({ hasText: "Deny this beta request?" });
    await expect(confirmDeny).toContainText("It does not block their account.");
    await fits(admin.page, "The access request queue");
    await admin.page.screenshot({ path: path.join(out, "admin-access-deny.png") });
    await confirmDeny.getByRole("button", { name: "Deny request" }).click();
    await expect(asker.locator(".status-badge")).toHaveText("Denied");
    assert.equal(server.accessRequest().adminNotes, "Spoke on the phone.");
    for (const button of await asker.getByRole("button").all()) assert.ok((await button.boundingBox()).height >= 44, `${await button.textContent()} is too small to tap`);
    await asker.evaluate((element) => element.scrollIntoView());
    await admin.page.screenshot({ path: path.join(out, "admin-access-request.png") });
    assert.ok(!(await onDevice(admin.page)).includes("Early Asker"));
    await expect(admin.page.getByText("To block someone or let them back in, use User Management.")).toBeVisible();
    pass("An admin answers an access request; a note is replaced only when retyped, and the screen says it does not change access.");

    // The answer reaches the family, without the private note.
    await go(family.page, "/settings");
    await openFamilyRequest("View Status");
    await expect(ownRequest).toContainText("Invited");
    await family.page.evaluate(() => scrollTo(0, 0));
    assert.ok((await ownRequest.boundingBox()).y < 500, "The family's answer is below the first screen");
    await family.page.screenshot({ path: path.join(out, "spark-answered.png") });
    assert.ok(!(await family.page.locator("body").innerText()).includes("Call after the weekend."));
    pass("The family sees Invited and never the private note.");
    await reloadSettings();
    await expect(help.locator(".status-badge")).toHaveText("Approved");
    await expect(help).toContainText("The team has answered your request. To change it, email support.");
    await expect(help.getByRole("button")).toHaveText(["Email support"]);
    assert.ok((await help.getByRole("button", { name: "Email support" }).boundingBox()).height >= 44);
    await fits(family.page, "The answered Little Sparks request");
    await help.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await family.page.screenshot({ path: path.join(out, "little-sparks-answered.png") });
    assert.ok(!(await family.page.locator("body").innerText()).includes("Private team note."));
    pass("After the answer the family sees Approved in Settings, and never the private note.");
    assert.ok(!/Older access note|Spoke on the phone/.test(await family.page.locator("body").innerText() + await onDevice(family.page)));
    pass("The person who asked for access never gets the private note.");
    assert.ok(inboxCallers.length && inboxCallers.every((name) => name === "admin"), `Inbox loaded by ${inboxCallers}`);
    pass("Only the admin's app ever asks for the inbox.");
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, "browser-checks.json"), JSON.stringify({ synthetic: true, checks }, null, 2));
    console.log(`Contact request browser checks: ${checks.length} passed`);
  } catch (error) {
    await lastPage?.screenshot({ path: path.join(out, "failure.png"), fullPage: true }).catch(() => {});
    fs.writeFileSync(path.join(out, "failure.txt"), await lastPage?.locator("body").innerText().catch(() => "") || "");
    throw error;
  } finally {
    await browser.close().catch(() => {});
    await vite.close().catch(() => {});
    await server.close();
  }
}
main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
