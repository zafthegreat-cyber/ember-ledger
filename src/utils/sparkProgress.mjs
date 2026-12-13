// #67 (Nov 29 2026): a Spark request or gift says where it stands and the one next thing to do.
// Requests are kept on this device only (nothing sends them to Code 3 TCG yet), so the first state
// says that and points to the support email.
const REQUEST_STEPS = {
  interest_submitted: { state: "Saved on this device", next: "Code 3 TCG can't see it yet. Email support@code3tcg.com to reach the team." },
  invited: { state: "Invited", next: "Look for an email from Code 3 TCG with the next step." },
  waitlisted: { state: "Waitlisted", next: "Nothing to do now. Your request stays saved." },
  fulfilled: { state: "Fulfilled", next: "Nothing else to do." },
  not_available_yet: { state: "Not available yet", next: "You can start a new request later." },
  suspended: { state: "Restricted", next: "Email support@code3tcg.com about this request." },
};
const REQUEST_ALIASES = { pending: "interest_submitted", pending_review: "interest_submitted", approved: "invited", waitlist: "waitlisted", denied: "not_available_yet" };

export function sparkRequestProgress(application) {
  if (!application) return { state: "No request yet", next: "A parent or guardian can start a request when ready." };
  const raw = String(application.status || "interest_submitted").trim().toLowerCase();
  return REQUEST_STEPS[REQUEST_ALIASES[raw] || raw] || REQUEST_STEPS.interest_submitted;
}

const filled = (value) => (typeof value === "number" ? value > 0 : String(value ?? "").trim() !== "");

export function sparkGiftProgress(gift = {}) {
  const proof = [gift.sponsorNote, gift.quantityAmount, gift.photoUrl].some(filled) || (Array.isArray(gift.photos) && gift.photos.length > 0);
  if (filled(gift.thankYouNote)) return { state: "Thank-you saved", next: "Nothing else to do." };
  if (!proof) return { state: "Logged", next: "Add a note or photo that shows what was given." };
  return { state: "Details saved", next: "Add a thank-you note once it is delivered." };
}
