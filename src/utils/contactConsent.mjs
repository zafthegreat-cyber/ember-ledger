// #68 (Nov 29 2026): the contact consent a person ticks is the exact text saved with their
// request, and it says who can see the contact details. Change the words here only.
export const SPONSOR_CONTACT_CONSENT = "Code 3 TCG staff may email or call me about this partnership. My email and phone are not shown to other members.";
export const SPARK_CONTACT_CONSENT = "I am the parent or guardian. Code 3 TCG staff may email me about this request. My email is not shown to other members or families.";
export const DONOR_NAME_NOTE = "Saved with this gift in this workspace. Only people in this workspace can see it.";

/** True only for the exact consent text shown on the form. */
export function contactConsentMatches(saved, shown) {
  return typeof saved === "string" && saved === shown;
}
