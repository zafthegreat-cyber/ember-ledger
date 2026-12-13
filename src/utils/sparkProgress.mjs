// #67 (Nov 29 2026): a Spark request or gift says where it stands and the one next thing to do.
// Since Dec 13 2026 a request goes to the team (sentToTeam). One that did not get through is still
// only on this device, and says so.
const NOT_SENT = { state: "Saved on this device", next: "Code 3 TCG can't see it yet. Submit the form again, or email support@code3tcg.com." };
const REQUEST_STEPS = {
  interest_submitted: { state: "Sent to Code 3 TCG", next: "The team reads it. Any answer shows here, and they may email you." },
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
  if (!application.sentToTeam && (REQUEST_ALIASES[raw] || raw) === "interest_submitted") return NOT_SENT;
  return REQUEST_STEPS[REQUEST_ALIASES[raw] || raw] || REQUEST_STEPS.interest_submitted;
}

const filled = (value) => (typeof value === "number" ? value > 0 : String(value ?? "").trim() !== "");

export function sparkGiftProgress(gift = {}) {
  const proof = [gift.sponsorNote, gift.quantityAmount, gift.photoUrl].some(filled) || (Array.isArray(gift.photos) && gift.photos.length > 0);
  if (filled(gift.thankYouNote)) return { state: "Thank-you saved", next: "Nothing else to do." };
  if (!proof) return { state: "Logged", next: "Add a note or photo that shows what was given." };
  return { state: "Details saved", next: "Add a thank-you note once it is delivered." };
}
