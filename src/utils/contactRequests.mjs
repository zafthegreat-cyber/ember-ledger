// Dec 13 2026: partner (sponsor) and Spark family requests go to the team through the server.
// The rules that matter are in supabase/migrations/20261213200000_contact_requests_inbox.sql;
// this file holds what the screens share. Nothing here saves anything.

// The same lengths the server accepts.
export const CONTACT_REQUEST_LIMITS = Object.freeze({
  name: 120, email: 254, businessName: 160, phone: 40, websiteUrl: 300, city: 120,
  message: 2000, collectingInterest: 1000, zipCode: 10, adminNotes: 2000,
});

export const SPARK_INBOX_STATUSES = Object.freeze(["interest_submitted", "waitlisted", "invited", "fulfilled", "not_available_yet"]);
export const SPARK_INBOX_LABELS = Object.freeze({
  interest_submitted: "New", waitlisted: "Waitlisted", invited: "Invited", fulfilled: "Fulfilled",
  not_available_yet: "Not available yet", archived: "Archived",
});
export const SPONSOR_INBOX_STATUSES = Object.freeze(["new", "reviewing", "contacted", "partnered", "rejected"]);
export const SPONSOR_INBOX_LABELS = Object.freeze({
  new: "New", reviewing: "Reviewing", contacted: "Contacted", partnered: "Partnered", rejected: "Not a fit", archived: "Archived",
});
export const SPARK_AGE_RANGE_LABELS = Object.freeze({ under_6: "Under 6", "6_8": "6-8", "9_12": "9-12", "13_17": "13-17" });

export const EMPTY_CONTACT_REQUESTS = Object.freeze({ ownerId: "", mine: null, inbox: null, inboxStatus: "idle", inboxError: "" });

export const CONTACT_REQUEST_SENT = "Sent to Code 3 TCG. The team reads every request and may email you.";
export const CONTACT_REQUEST_NOT_SENT = "This didn't reach Code 3 TCG. It's saved on this device, so you can try again, or email support@code3tcg.com.";

const UNAVAILABLE = Object.freeze({ ok: false, kind: "unavailable", message: "" });
// Codes the server raises on purpose, with a message written for the person.
const REFUSED_CODES = new Set(["22023", "42501", "54000", "55000", "P0002"]);

/** Splits "the server said no, and why" from "it did not get through". */
export function contactRequestFailure(error) {
  const message = String(error?.message || "").trim();
  // "permission denied for ..." is the database's own wording, not a message for people.
  if (REFUSED_CODES.has(String(error?.code || "")) && message && !/^permission denied/i.test(message)) {
    return { ok: false, kind: "refused", message };
  }
  return { ...UNAVAILABLE };
}

/** The six server calls. `client` is the Supabase client, or null when this build has none. */
export function createContactRequestsService(client, { timeoutMs = 12_000 } = {}) {
  async function call(name, args) {
    if (!client) return { ...UNAVAILABLE };
    try {
      const { data, error } = await client.rpc(name, args).abortSignal(AbortSignal.timeout(timeoutMs));
      return error ? contactRequestFailure(error) : { ok: true, data };
    } catch (error) {
      return contactRequestFailure(error);
    }
  }
  const asMine = (result) => (result.ok ? { ...result, data: result.data ? { ...result.data, sentToTeam: true } : null } : result);
  return {
    sendSponsorInterest: (requestId, form) => call("submit_sponsor_interest", { p_request_id: requestId, p_request: sponsorRequestPayload(form) }),
    sendSparkRequest: async (form) => asMine(await call("submit_spark_request", { p_request: sparkRequestPayload(form) })),
    loadMySparkRequest: async () => asMine(await call("my_spark_request", {})),
    loadInbox: () => call("admin_list_contact_requests", {}),
    review: (kind, id, { status = null, adminNotes = null } = {}) =>
      call("admin_review_contact_request", { p_kind: kind, p_id: id, p_status: status, p_admin_notes: adminNotes }),
    remove: (kind, id) => call("admin_delete_contact_request", { p_kind: kind, p_id: id }),
  };
}

const text = (value) => String(value ?? "").trim();
const list = (value) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);

// Only the fields the form asks for are sent. There is no field for a child's name.
export function sponsorRequestPayload(form = {}) {
  return {
    name: text(form.name), businessName: text(form.businessName), email: text(form.email), phone: text(form.phone),
    websiteUrl: text(form.websiteUrl), city: text(form.city), partnershipTypes: list(form.partnershipTypes),
    message: text(form.message), consentText: text(form.consentText),
  };
}

export function sparkRequestPayload(form = {}) {
  return {
    parentName: text(form.parentName), email: text(form.email), childAgeRange: text(form.childAgeRange), zipCode: text(form.zipCode),
    collectingInterest: text(form.collectingInterest), requestedAccess: list(form.requestedAccess),
    agreesNoResale: form.agreesNoResale === true, consentText: text(form.consentText),
  };
}

const sameFamily = (entry, { userId = "", email = "" }) =>
  Boolean((userId && text(entry.userId || entry.user_id) === text(userId))
    || (email && text(entry.email).toLowerCase() === text(email).toLowerCase()));

/** Device copies without this family's, for when the server has the request or a newer copy replaces it. */
export function withoutFamilyRequest(rows, family) {
  return (rows || []).filter((entry) => !sameFamily(entry, family));
}

/**
 * The saved device records with the family's own server request in front. Used for showing only:
 * the result is never saved, so a server request is not copied back into device storage.
 */
export function withOwnSparkRequest(records, mine) {
  if (!mine?.id) return records;
  return { ...records, kidsApplications: [mine, ...withoutFamilyRequest(records?.kidsApplications, mine)] };
}

/** True while a family request still waits for a first answer, from any of the three places one can come from. */
export function isSparkRequestWaiting(entry = {}) {
  return ["pending", "pending_review", "interest_submitted"].includes(entry.status || "pending_review");
}

export function contactInboxCounts(inbox) {
  const spark = (inbox?.spark || []).filter((entry) => entry.status === "interest_submitted").length;
  const sponsor = (inbox?.sponsor || []).filter((entry) => entry.status === "new").length;
  return { spark, sponsor, total: spark + sponsor };
}

const counted = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/** One bell notice for admins. It says how many are waiting and never who they are from. */
export function contactInboxNotice(inbox) {
  const { spark, sponsor, total } = contactInboxCounts(inbox);
  if (!total) return null;
  const waiting = [...(inbox.spark || []).filter((entry) => entry.status === "interest_submitted"), ...(inbox.sponsor || []).filter((entry) => entry.status === "new")]
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  const parts = [spark ? counted(spark, "Spark family request", "Spark family requests") : "", sponsor ? counted(sponsor, "partner request", "partner requests") : ""].filter(Boolean);
  return {
    title: `${parts.join(" and ")} waiting for you.`,
    message: "Open Admin to read and answer.",
    createdAt: waiting[0].createdAt || "",
    // A newer request makes a new notice; reading this one keeps it read.
    dedupeKey: `contact-inbox:${waiting[0].id}`,
  };
}
