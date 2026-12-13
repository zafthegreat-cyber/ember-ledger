import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { buildNotificationsFromEvents } from "../src/utils/notificationCenterUtils.js";
import { validateSparkApplication } from "../src/utils/kidsProgramSafety.js";
import { sparkRequestProgress } from "../src/utils/sparkProgress.mjs";
import {
  CONTACT_REQUEST_NOT_SENT, contactInboxCounts, contactInboxNotice, contactRequestFailure, createContactRequestsService,
  isSparkRequestWaiting, sparkRequestPayload, sponsorRequestPayload, withOwnSparkRequest, withoutFamilyRequest,
} from "../src/utils/contactRequests.mjs";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const clientAnswering = (answer, calls = []) => ({
  rpc: (name, args) => { calls.push([name, args]); return { abortSignal: async () => (typeof answer === "function" ? answer(name, args) : answer) }; },
});

describe("sending", () => {
  it("only the form's own answers go to the server, never a child's name or a status", () => {
    const spark = sparkRequestPayload({ parentName: " Jo ", email: "jo@example.test", childFirstName: "Sam", childAgeRange: "6_8", status: "invited", userId: "x", requestedAccess: ["events", ""], agreesNoResale: true, consentText: "ok" });
    assert.deepEqual(Object.keys(spark).sort(), ["agreesNoResale", "childAgeRange", "collectingInterest", "consentText", "email", "parentName", "requestedAccess", "zipCode"]);
    assert.equal(spark.parentName, "Jo");
    assert.deepEqual(spark.requestedAccess, ["events"]);
    assert.deepEqual(Object.keys(sponsorRequestPayload({ status: "partnered", adminNotes: "x" })).sort(), ["businessName", "city", "consentText", "email", "message", "name", "partnershipTypes", "phone", "websiteUrl"]);
  });
  it("a request that got through is marked as sent", async () => {
    const calls = [];
    const service = createContactRequestsService(clientAnswering({ data: { id: "r1", status: "interest_submitted" }, error: null }, calls));
    assert.deepEqual(await service.sendSparkRequest({ parentName: "Jo" }), { ok: true, data: { id: "r1", status: "interest_submitted", sentToTeam: true } });
    await service.sendSponsorInterest("id-1", { name: "Pat" });
    assert.deepEqual(calls.map(([name]) => name), ["submit_spark_request", "submit_sponsor_interest"]);
    assert.equal(calls[1][1].p_request_id, "id-1");
    const nothingYet = createContactRequestsService(clientAnswering({ data: null, error: null }));
    assert.deepEqual(await nothingYet.loadMySparkRequest(), { ok: true, data: null });
  });
  it("a refusal keeps the server's reason; anything else counts as not sent", async () => {
    assert.deepEqual(contactRequestFailure({ code: "54000", message: "Too many requests right now." }), { ok: false, kind: "refused", message: "Too many requests right now." });
    for (const error of [{ code: "PGRST202", message: "Could not find the function" }, { code: "42501", message: "permission denied for function submit_spark_request" }, new TypeError("Failed to fetch"), undefined]) {
      assert.deepEqual(contactRequestFailure(error), { ok: false, kind: "unavailable", message: "" });
    }
    const offline = createContactRequestsService({ rpc: () => { throw new TypeError("Failed to fetch"); } });
    assert.equal((await offline.sendSponsorInterest("id", {})).kind, "unavailable");
    assert.equal((await createContactRequestsService(null).loadInbox()).kind, "unavailable");
  });
  it("the app says plainly when a request did not arrive", () => {
    assert.match(CONTACT_REQUEST_NOT_SENT, /didn't reach Code 3 TCG/);
    assert.match(CONTACT_REQUEST_NOT_SENT, /support@code3tcg\.com/);
  });
});

describe("the family's own request", () => {
  const device = { kidsApplications: [{ id: "old", userId: "u1", email: "jo@example.test" }, { id: "sibling", userId: "u2", email: "b@example.test" }], other: 1 };
  it("replaces that family's device copy on screen and leaves the saved records alone", () => {
    const shown = withOwnSparkRequest(device, { id: "r1", userId: "u1", email: "Jo@example.test", sentToTeam: true });
    assert.deepEqual(shown.kidsApplications.map((entry) => entry.id), ["r1", "sibling"]);
    assert.equal(device.kidsApplications.length, 2);
    assert.equal(withOwnSparkRequest(device, null), device);
  });
  it("is matched by account or by email, never by blanks", () => {
    assert.deepEqual(withoutFamilyRequest([{ id: "a", email: "" }, { id: "b", userId: "" }], { userId: "", email: "" }).length, 2);
    assert.deepEqual(withoutFamilyRequest(device.kidsApplications, { userId: "", email: "JO@example.test" }).map((entry) => entry.id), ["sibling"]);
  });
  it("is never saved: App writes device records from storage, not from what it shows", () => {
    const app = read("src/App.jsx");
    assert.ok(app.includes("const betaReadinessData = useMemo(() => withOwnSparkRequest(savedBetaReadinessData, ownSparkRequest)"));
    assert.equal(app.split("saveBetaReadinessData(").length - 1, 1);
    assert.ok(app.includes("const next = saveBetaReadinessData(updater);"));
  });
  it("tells a sent request from one that is only on this device", () => {
    assert.equal(sparkRequestProgress({ status: "interest_submitted", sentToTeam: true }).state, "Sent to Code 3 TCG");
    assert.equal(sparkRequestProgress({ status: "interest_submitted" }).state, "Saved on this device");
    assert.equal(sparkRequestProgress({ status: "invited", sentToTeam: true }).state, "Invited");
  });
});

describe("the Spark form can be finished", () => {
  it("asks for every answer its own check requires", () => {
    const page = read("src/pages/Spark.jsx");
    for (const field of ["parentName", "email", "zipCode", "childAgeRange", "requestedAccess", "collectingInterest", "agreesNoResale", "consentContact"]) {
      assert.ok(page.includes(`updateKidsProgramField("${field}"`), `${field} has no field on the form`);
    }
    assert.ok(!/updateKidsProgramField\("child(First)?Name"/.test(page));
  });
  it("checks a ZIP code the way the server does", () => {
    const form = { parentName: "Jo", email: "jo@example.test", childAgeRange: "6_8", collectingInterest: "Binder", requestedAccess: ["events"], agreesNoResale: true, consentContact: true };
    assert.equal(validateSparkApplication(form), "");
    assert.equal(validateSparkApplication({ ...form, zipCode: "23456" }), "");
    assert.match(validateSparkApplication({ ...form, zipCode: "12 Main St" }), /ZIP code/);
  });
});

describe("the admin inbox", () => {
  const inbox = {
    spark: [{ id: "s1", status: "interest_submitted", createdAt: "2026-12-13T10:00:00Z", parentName: "Jo Parent", email: "jo@example.test" }, { id: "s2", status: "invited" }],
    sponsor: [{ id: "p1", status: "new", createdAt: "2026-12-13T12:00:00Z", name: "Pat" }, { id: "p2", status: "archived" }],
  };
  it("counts only what still needs an answer", () => {
    assert.deepEqual(contactInboxCounts(inbox), { spark: 1, sponsor: 1, total: 2 });
    assert.deepEqual(contactInboxCounts(null), { spark: 0, sponsor: 0, total: 0 });
    assert.deepEqual([{ status: "pending" }, { status: "interest_submitted" }, {}, { status: "invited" }].map(isSparkRequestWaiting), [true, true, true, false]);
  });
  it("gives admins one notice that names nobody, and nobody else sees it", () => {
    const notice = contactInboxNotice(inbox);
    assert.equal(notice.title, "1 Spark family request and 1 partner request waiting for you.");
    assert.ok(!/Jo|Pat|example/.test(JSON.stringify(notice)));
    assert.equal(notice.dedupeKey, "contact-inbox:p1");
    assert.equal(contactInboxNotice({ spark: [], sponsor: [{ id: "p2", status: "archived" }] }), null);
    const rows = (isAdmin) => buildNotificationsFromEvents({ contactInbox: inbox, isAdmin, currentUserId: "u1" }).filter((row) => /waiting for you/.test(row.title));
    assert.equal(rows(true).length, 1);
    assert.equal(rows(true)[0].route, "/admin");
    assert.equal(rows(false).length, 0);
  });
  it("other families' details are kept in memory only", () => {
    const hook = read("src/features/contactRequests/useContactRequests.js");
    assert.ok(!/localStorage|sessionStorage|indexedDB/.test(hook + read("src/features/contactRequests/ContactRequestInbox.jsx")));
  });
});
