// #62 (Nov 29 2026): community previews hide private child, household and contact details.
// Posts with these details already go to review instead of straight out (tidepoolCommunity.js
// detectTidepoolSafetyReviewReason), but once a moderator publishes one, the raw text used to show
// in every preview. This replaces the private part with a short marker at display time; the saved
// post is not changed, so moderators can still read what was written.

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const CHILD_WORD = "(?:son|daughter|kid|child|boy|girl|grandson|granddaughter|nephew|niece|stepson|stepdaughter)";
const NAME_STOP = new Set(["And", "Is", "Was", "Has", "Had", "Will", "Can", "Just", "Loves", "Likes", "Wants", "Got", "The", "A", "An", "I", "He", "She", "They"]);

const RULES = [
  {
    kind: "email",
    pattern: /\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b/gi,
    replace: () => "[email removed]",
  },
  {
    kind: "phone",
    pattern: /(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\b\d{3})[-.\s]?\d{3}[-.\s]?\d{4}\b/g,
    replace: () => "[phone removed]",
  },
  {
    kind: "address",
    pattern: /\b\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s+){1,4}(?:street|st|avenue|ave|road|rd|drive|dr|lane|ln|court|ct|circle|cir|place|pl|way|boulevard|blvd|parkway|pkwy|terrace|ter|trail|trl)\b\.?(?:,?\s*(?:apt|apartment|unit|suite|ste|#)\s*[\w-]+)?/gi,
    replace: () => "[address removed]",
  },
  {
    kind: "contact",
    // "snap: jake_2014", "my insta is @jake", "discord - jake#1234". A platform name on its own
    // ("the Discord server") is left alone; it needs a separator and a handle after it.
    pattern: /\b(snap(?:chat)?|insta(?:gram)?|ig|discord|telegram|whatsapp|kik|tiktok|signal)\b(\s*(?::|-|=|\bis\b)\s*@?|\s+@)([A-Za-z0-9._#$-]{3,})/gi,
    replace: (match, platform) => `${platform} [contact removed]`,
  },
  {
    kind: "birthdate",
    pattern: new RegExp(`\\b(birthday|born|dob|date of birth)\\b([^.\\n]{0,20}?)\\b(\\d{1,2}[/-]\\d{1,2}(?:[/-]\\d{2,4})?|${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?)`, "gi"),
    replace: (match, word, between) => `${word}${between}[date removed]`,
  },
  {
    kind: "school",
    pattern: /\b(?:[A-Z][\w'.-]*\s+){1,4}(?:Elementary|Middle|High|Primary|Intermediate|Junior High|Academy)(?:\s+School)?\b/g,
    replace: () => "[school removed]",
  },
  {
    kind: "child-name",
    pattern: new RegExp(`\\b((?:my|our)\\s+(?:little\\s+|youngest\\s+|oldest\\s+)?${CHILD_WORD}s?)(\\s*,?\\s+)([A-Za-z][a-z]{1,15})\\b`, "gi"),
    replace: (match, relation, gap, name) => (/^[A-Z]/.test(name) && !NAME_STOP.has(name) ? `${relation}${gap}[name removed]` : match),
  },
];

const KIND_WORDS = {
  email: "an email address",
  phone: "a phone number",
  address: "a street address",
  contact: "an app username",
  birthdate: "a birth date",
  school: "a school name",
  "child-name": "a child's name",
};

/** Returns the text with private details replaced, and which kinds were found. */
export function redactPrivateDetails(value = "") {
  let text = String(value ?? "");
  const removed = [];
  for (const rule of RULES) {
    let changed = false;
    text = text.replace(rule.pattern, (...args) => {
      const next = rule.replace(...args);
      if (next !== args[0]) changed = true;
      return next;
    });
    if (changed) removed.push(rule.kind);
  }
  return { text, removed };
}

/** Display helper: just the cleaned text. */
export function publicSafeText(value = "") {
  return redactPrivateDetails(value).text;
}

/** Plain sentence naming what a preview hid, or "" when nothing was hidden. */
export function describeRedactions(kinds = []) {
  const words = [...new Set(kinds)].map((kind) => KIND_WORDS[kind]).filter(Boolean);
  if (!words.length) return "";
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  return `Others won't see ${list}. It is hidden in public views.`;
}

/** #64: the report note moderators will get, and a sentence naming what was taken out of it. */
export function moderatorReportPreview(value = "") {
  const { text, removed } = redactPrivateDetails(String(value ?? "").trim());
  const words = [...new Set(removed)].map((kind) => KIND_WORDS[kind]).filter(Boolean);
  const list = words.length <= 1 ? words[0] || "" : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  return { text, removed, note: list ? `Before sending, Code 3 TCG removes ${list} from your note.` : "" };
}
/** #46 (Nov 29 2026): "a phone number and an email address" for the kinds found, or "". */
export function privateDetailList(kinds = []) {
  const words = [...new Set(kinds)].map((kind) => KIND_WORDS[kind]).filter(Boolean);
  return words.length <= 1 ? words[0] || "" : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}
