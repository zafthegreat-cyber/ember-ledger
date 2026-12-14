import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// The database's own rules are tested in test-beta-access-requests-postgres.mjs.
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const service = read("src/services/shorelineAccessService.js");
const app = read("src/App.jsx");
const queue = read("src/features/deferredViews/BetaReviewContent.jsx");
const users = read("src/features/deferredViews/BetaUsersContent.jsx");
const body = (source, start) => {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `Could not find "${start}"`);
  return source.slice(from, source.indexOf("\n}\n", from));
};

describe("beta access requests in the app", () => {
  it("never read or write the table directly", () => {
    assert.ok(!/from\("beta_access_requests"\)/.test(service + app));
    for (const name of ["my_beta_access_request", "admin_list_beta_access_requests", "admin_review_beta_access_request"]) {
      assert.ok(service.includes(`supabase.rpc("${name}"`), `${name} is not used`);
    }
  });
  it("let the rest of the account load while the server functions are missing", () => {
    const missing = new Function(`${body(service, "function betaRequestsNotReady(error)")}\n}\nreturn betaRequestsNotReady;`)();
    assert.deepEqual([{ code: "PGRST202" }, { code: "42883" }, { code: "42501" }, null].map(missing), [true, true, false, false]);
    assert.ok(service.includes("if (betaResult.error && !missingBetaBackend) throw betaResult.error;"));
    assert.ok(service.includes("if (betaResult.error && !betaRequestsNotReady(betaResult.error)) throw betaResult.error;"));
  });
  it("send private notes only when this admin typed them, so an older copy never replaces newer notes", () => {
    assert.ok(app.includes("updateBetaAccessRequestStatus(entry.id, status, entry.adminNotesEdited ? entry.adminNotes : null);"));
    assert.ok(app.includes("{ ...entry, adminNotes: note, adminNotesEdited: true }"));
    assert.ok(body(service, "export async function updateBetaAccessRequestStatus").includes("adminNotes = null"));
    assert.ok(users.includes('placeholder="Private review note"\n                  maxLength={2000}'));
  });
  it("say plainly that an answer does not block anyone or let anyone in", () => {
    assert.ok(!/blocks normal beta access/.test(app));
    assert.ok(app.includes("It does not block their account. To block someone, use Deny / Revoke in User Management."));
    assert.ok(queue.includes("An answer here is only a record. To block someone or let them back in, use User Management."));
    assert.ok(queue.includes('"Deny / Revoke"') && queue.includes("<h3>User Management</h3>"), "the control it names must exist");
  });
});
