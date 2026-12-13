// Dec 13 2026: the Little Sparks family form in Settings goes through server functions, so a family
// never reads the team's private notes and cannot change its own answer. The rules that matter are in
// supabase/migrations/20261213220000_little_sparks_private_review.sql; this file holds what the app shares.
import { contactRequestFailure } from "./contactRequests.mjs";

// The same lengths the server accepts.
export const LITTLE_SPARKS_LIMITS = Object.freeze({
  guardianName: 120, email: 254, childNickname: 60, cityArea: 120, hopedProducts: 1000, applicationNote: 1000,
});

export const LITTLE_SPARKS_NOT_SENT = "This didn't reach Code 3 TCG. Please try again, or email support@code3tcg.com.";

const text = (value) => String(value ?? "").trim();

// Only the form's own answers are sent. Status, notes and dates are the server's.
export function littleSparksPayload(form = {}) {
  return {
    guardianName: text(form.guardianName), email: text(form.email), childNickname: text(form.childNickname), childAge: text(form.childAge),
    cityArea: text(form.cityArea), hopedProducts: text(form.hopedProducts), applicationNote: text(form.applicationNote),
    guardianConfirmed: form.guardianConfirmed === true, inventoryLimitedAck: form.inventoryLimitedAck === true,
    quantityLimitAck: form.quantityLimitAck === true, antiResaleAck: form.antiResaleAck === true,
  };
}

/** True once the team has answered. From then on only the team can change the request. */
export function littleSparksAnswered(application) {
  return ["approved", "waitlist", "denied"].includes(application?.status);
}

/** True when the server functions are not there yet, so the rest of the account can still load. */
export function littleSparksNotReady(error) {
  return ["42883", "PGRST202"].includes(String(error?.code || ""));
}

/** The server's own reason when it gave one, otherwise a plain "this did not arrive". */
export function littleSparksSendMessage(error) {
  return contactRequestFailure(error).message || LITTLE_SPARKS_NOT_SENT;
}
