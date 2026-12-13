import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { PRIVACY_SECTIONS } from "../src/config/privacyPolicy.js";
import { sparkRequestPayload } from "../src/utils/contactRequests.mjs";
import { littleSparksNotReady } from "../src/utils/littleSparks.mjs";

// Families ask for help with one form, the Spark form. A Little Sparks request someone already sent
// still has to reach the team and show its answer. The database's rules are in test-little-sparks-postgres.mjs.
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const service = read("src/services/shorelineAccessService.js");
const app = read("src/App.jsx");
const link = read("src/features/contactRequests/FamilyProgramLink.jsx");

describe("one family form", () => {
  it("nothing in the app can send the earlier form", () => {
    const files = readdirSync(new URL("../src", import.meta.url), { recursive: true }).map((file) => String(file).replaceAll("\\", "/")).filter((file) => /\.(jsx?|mjs)$/.test(file));
    assert.ok(files.length > 300 && existsSync(new URL("../src/pages/Spark.jsx", import.meta.url)));
    const senders = files.filter((file) => /submit_little_sparks_application|submitLittleSparksApplication|shorelineSparksForm/.test(read(`src/${file}`)));
    assert.deepEqual(senders, []);
  });
  it("Settings links to the form and has no fields of its own", () => {
    assert.ok(app.includes("{renderFamilyProgramLink()}"));
    assert.ok(app.includes('onOpen={() => setActiveTab("kidsProgram")}'));
    assert.ok(!/<(form|input|textarea|select)\b/.test(link));
  });
  it("shows an earlier request and its answer instead of a second form", () => {
    assert.ok(app.includes("earlierStatus={littleSparksStatus()}"));
    assert.match(link, /The team has answered your request\./);
    assert.match(link, /Your request is with the team\./);
    const earlier = link.slice(link.indexOf("{earlier ? (\n"), link.indexOf(") : (\n"));
    assert.ok(earlier.includes("onEmailSupport") && !earlier.includes("onOpen"));
  });
});

describe("the privacy policy", () => {
  const section = (key) => PRIVACY_SECTIONS.find((entry) => entry.key === key).body;
  it("describes every answer the remaining form sends", () => {
    const said = { parentName: /parent's name/, email: /email/, childAgeRange: /child's age range/, zipCode: /optional ZIP code/, collectingInterest: /what would help them collect/, requestedAccess: /kind of help asked for/, agreesNoResale: /consent/, consentText: /consent/ };
    assert.deepEqual(Object.keys(sparkRequestPayload({})).sort(), Object.keys(said).sort(), "The form's answers changed: update the privacy policy and this list");
    for (const [field, words] of Object.entries(said)) assert.match(section("contact-requests"), words, field);
    assert.match(section("contact-requests"), /does not ask for a child's name or birth date/);
  });
  it("no longer says the family program asks for a child's name", () => {
    assert.match(section("children"), /asks for the child's age range, not a name/);
    assert.match(section("children"), /The Android and iPhone apps do not include this program\./);
    assert.doesNotMatch(section("children"), /first name/);
  });
});

describe("requests already sent", () => {
  it("lets the rest of the account load while the server functions are missing", () => {
    assert.deepEqual([{ code: "PGRST202" }, { code: "42883" }, { code: "42501" }, null].map(littleSparksNotReady), [true, true, false, false]);
  });
  it("are read and answered only through the server, never the table", () => {
    assert.ok(!/from\("little_sparks_applications"\)/.test(service + app));
    for (const name of ["my_little_sparks_application", "admin_list_little_sparks_applications", "admin_review_little_sparks_application"]) {
      assert.ok(service.includes(`supabase.rpc("${name}"`), `${name} is not used`);
    }
  });
  it("still show in the admin queue", () => {
    const queue = read("src/features/deferredViews/BetaReviewContent.jsx");
    assert.match(queue, /shorelineState\.adminLittleSparksApplications\.map\(/);
    assert.match(app, /adminLittleSparksApplications: next\.littleSparksApplications/);
  });
  it("an admin's answer does not overwrite private notes with an older copy", () => {
    assert.ok(app.includes("updateLittleSparksApplicationStatus(entry.id, status);"));
    const review = service.slice(service.indexOf("export async function updateLittleSparksApplicationStatus"));
    assert.ok(!review.slice(0, review.indexOf("\n}\n")).includes("p_admin_notes"));
  });
});
