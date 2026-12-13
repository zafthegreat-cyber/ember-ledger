import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  LITTLE_SPARKS_LIMITS, LITTLE_SPARKS_NOT_SENT, littleSparksAnswered, littleSparksNotReady, littleSparksPayload, littleSparksSendMessage,
} from "../src/utils/littleSparks.mjs";

// The database's own rules are tested in test-little-sparks-postgres.mjs.
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const service = read("src/services/shorelineAccessService.js");
const app = read("src/App.jsx");

describe("the Little Sparks form", () => {
  it("sends only its own answers, never a status, a note or an owner", () => {
    const sent = littleSparksPayload({ guardianName: " Jo ", email: "jo@example.test", childNickname: "Sam", childAge: 7, guardianConfirmed: true, antiResaleAck: "yes", status: "approved", adminNotes: "x", userId: "someone" });
    assert.deepEqual(Object.keys(sent).sort(), ["antiResaleAck", "applicationNote", "childAge", "childNickname", "cityArea", "email", "guardianConfirmed", "guardianName", "hopedProducts", "inventoryLimitedAck", "quantityLimitAck"]);
    assert.deepEqual([sent.guardianName, sent.childAge, sent.cityArea, sent.guardianConfirmed, sent.antiResaleAck], ["Jo", "7", "", true, false]);
  });
  it("stops typing at the length the server accepts", () => {
    for (const key of Object.keys(LITTLE_SPARKS_LIMITS)) assert.ok(app.includes(`value={shorelineSparksForm.${key}} maxLength={LITTLE_SPARKS_LIMITS.${key}}`), `${key} has no limit on the form`);
  });
  it("can be corrected until the team answers, then shows the answer instead", () => {
    assert.deepEqual(["pending", "approved", "waitlist", "denied", undefined].map((status) => littleSparksAnswered({ status })), [false, true, true, true, false]);
    assert.equal(littleSparksAnswered(null), false);
    assert.ok(app.includes("if (littleSparksAnswered(shorelineState.littleSparksApplication)) {"));
  });
  it("repeats the server's reason, and says plainly when a request did not arrive", () => {
    assert.equal(littleSparksSendMessage({ code: "55000", message: "The team has already answered this request." }), "The team has already answered this request.");
    for (const error of [{ code: "PGRST202", message: "Could not find the function" }, { code: "42501", message: "permission denied for function submit_little_sparks_application" }, { message: "TypeError: Failed to fetch" }]) {
      assert.equal(littleSparksSendMessage(error), LITTLE_SPARKS_NOT_SENT);
    }
  });
  it("lets the rest of the account load while the server functions are missing", () => {
    assert.deepEqual([{ code: "PGRST202" }, { code: "42883" }, { code: "42501" }, null].map(littleSparksNotReady), [true, true, false, false]);
  });
});

describe("the app and the table", () => {
  it("never reads or writes the table directly", () => {
    assert.ok(!/from\("little_sparks_applications"\)/.test(service + app));
    for (const name of ["submit_little_sparks_application", "my_little_sparks_application", "admin_list_little_sparks_applications", "admin_review_little_sparks_application"]) {
      assert.ok(service.includes(`supabase.rpc("${name}"`), `${name} is not used`);
    }
  });
  it("an admin's answer does not overwrite private notes with an older copy", () => {
    assert.ok(app.includes("updateLittleSparksApplicationStatus(entry.id, status);"));
    const review = service.slice(service.indexOf("export async function updateLittleSparksApplicationStatus"));
    assert.ok(!review.slice(0, review.indexOf("\n}\n")).includes("p_admin_notes"));
  });
});
