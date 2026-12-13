// Restock notices (tracker #41, #42, #45, #46, #47, #48, #49, Nov 29 2026): say when, how sure, and what's shared.
import { privateDetailList, redactPrivateDetails } from "./privateDetailRedaction.mjs";

const HOUR = 60 * 60 * 1000;
const time = (date) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(date);
const day = (date) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// #41: a readable observation time to sit beside every freshness label.
export function reportTimeLabel(value, now = Date.now()) {
  const date = value instanceof Date ? value : new Date(value || "");
  if (!value || Number.isNaN(date.getTime())) return "";
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (sameDay(date, today)) return `Seen today ${time(date)}`;
  if (sameDay(date, yesterday)) return `Seen yesterday ${time(date)}`;
  return `Seen ${day(date)}, ${time(date)}`;
}

// #42: what the freshness and trust labels on a report mean.
export const RESTOCK_LABEL_MEANINGS = Object.freeze([
  Object.freeze({ term: "Fresh", meaning: "Someone saw it in the store less than 2 hours ago." }),
  Object.freeze({ term: "Aging", meaning: "Seen 2 to 8 hours ago. Stock may have changed, so check before you go." }),
  Object.freeze({ term: "Old", meaning: "Seen more than 8 hours ago. Kept for history, not a sign of stock now." }),
  Object.freeze({ term: "Not verified", meaning: "One person's report. Nobody has confirmed it and no proof has been checked yet." }),
  Object.freeze({ term: "Verified", meaning: "Confirmed by the team or by other people who saw the same thing." }),
]);

// #45: a visit from more than 2 hours ago (a report kept offline, say) is shared as an older
// report. The review step says so before Share, so it isn't taken for stock on the shelf now.
export function staleVisitNote(visitAt, now = Date.now()) {
  const date = visitAt instanceof Date ? visitAt : new Date(visitAt || "");
  if (!visitAt || Number.isNaN(date.getTime())) return "";
  const ageHours = (now - date.getTime()) / HOUR;
  if (ageHours <= 2) return "";
  const ago = ageHours < 48 ? `${Math.floor(ageHours)} hours ago` : `${Math.floor(ageHours / 24)} days ago`;
  return `This visit was ${ago}, so it will show as an older report, not as stock on the shelf now. Check the store, time and items are still right.`;
}

/** The visit date and time typed in the report form, read as local time. */
export function formVisitTime(form = {}) {
  if (!form.reportDate) return null;
  const date = new Date(`${form.reportDate}T${form.reportTime || "00:00"}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

// #46: what is missing or private before a report is shared.
export function reportShareChecks({ hasPhoto = false, note = "", hasItems = true, isPublic = true } = {}) {
  const checks = [];
  if (!hasPhoto) checks.push("No photo: others can't check this report, so it shows as not verified.");
  if (!hasItems) checks.push("No items listed: say what you saw so the report is useful.");
  const found = privateDetailList(redactPrivateDetails(note).removed);
  if (found) checks.push(`Your note looks like it has ${found}. Take it out before sharing${isPublic ? ", because other members can read notes" : ""}.`);
  return checks;
}

// #48: following a store or turning an alert on is not the same as a notification reaching this device.
export const ALERT_DELIVERY_NOTE = "These settings choose which alerts show in the app. Phone or browser notifications only arrive after you turn them on in Alerts and this device confirms it.";

// #47: a range instead of an exact count, so a store's stock levels aren't published.
export function quantityBand(value) {
  const count = Number(value);
  if (!Number.isFinite(count) || count <= 0) return "";
  if (count <= 2) return "1-2 seen";
  if (count <= 5) return "3-5 seen";
  if (count <= 11) return "6-11 seen";
  return "12+ seen";
}

// #49: a recent report for the same store, said plainly, and the draft stays.
export function recentStoreReportNote(rows = [], now = Date.now()) {
  const times = rows.map((row) => new Date(row?.observedAt || row?.observed_at || row?.reportedAt || row?.reported_at || row?.createdAt || row?.created_at || "").getTime()).filter((value) => Number.isFinite(value) && value <= now);
  if (!times.length) return "";
  const minutes = Math.round((now - Math.max(...times)) / 60000);
  if (minutes > 120) return "";
  const ago = minutes < 1 ? "just now" : minutes < 60 ? `${minutes} minute${minutes === 1 ? "" : "s"} ago` : `${Math.round(minutes / 60)} hour${Math.round(minutes / 60) === 1 ? "" : "s"} ago`;
  return `Someone reported this store ${ago}. If you saw the same thing, saving still helps because it confirms that report. Your draft and photo stay here until you save or cancel.`;
}
