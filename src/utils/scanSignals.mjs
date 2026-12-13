// One decision from every signal the Scan cards camera has for a card (Nov 29 2026).
// Owner: "all different types of matching - relying on one is a good way to fail".
//
// Signals, each naming catalog cards:
//   text     what the reader read (name, number, clues), matched to the catalog
//   picture  the user's own earlier scans that look like this one (picture memory)
//   claude, openai   what each AI read from the photo, matched to the catalog the same way
//
// A signal "settles" on one card (card) and may offer others (choices). It is strong
// unless it says otherwise (a low-confidence AI answer, a picture that only looks similar).
// It may also carry a long list of cards that fit equally (more, Dec 13 2026): those are
// offered last and do not count as the signal naming them, so they never help file a card.
//
// Rules:
//   - A card is filed when two different signals name it and at least one of them settled
//     on it, and no signal settled on a different card.
//   - The reader's own match (text) still files on its own, as before, unless another
//     signal settled on a different card: then nothing is filed and both are offered.
//   - Anything else is offered: cards named by more signals first.

const idOf = (card) => (card && card.id != null && card.id !== "" ? String(card.id) : "");

export const SCAN_SIGNAL_NAMES = {
  text: "the card's text",
  picture: "your earlier scans",
  claude: "AI (Claude)",
  openai: "AI (OpenAI)",
};

/**
 * signals: [{ source, card?, choices?, more?, strong? }]
 * Returns { card, choices, agreedBy, conflict, settledBy }
 *   agreedBy: the signals that named the filed card (or the first choice)
 *   conflict: true when two signals settled on different cards
 */
export function combineScanSignals(signals = []) {
  const byId = new Map();
  let order = 0;
  const vote = (card, source, settled) => {
    const id = idOf(card);
    if (!id) return;
    const entry = byId.get(id) || { card, settled: new Set(), named: new Set(), order: order++ };
    entry.named.add(source);
    if (settled) entry.settled.add(source);
    byId.set(id, entry);
  };
  const list = (Array.isArray(signals) ? signals : []).filter((signal) => signal && signal.source);
  for (const signal of list) {
    const settled = signal.strong !== false;
    if (signal.card) vote(signal.card, signal.source, settled);
    for (const choice of Array.isArray(signal.choices) ? signal.choices : []) if (idOf(choice) !== idOf(signal.card)) vote(choice, signal.source, false);
  }
  for (const signal of list) {
    for (const card of Array.isArray(signal.more) ? signal.more : []) {
      const id = idOf(card);
      if (id && !byId.has(id)) byId.set(id, { card, settled: new Set(), named: new Set(), order: order++ });
    }
  }
  const entries = [...byId.values()];
  const settledOnes = entries.filter((entry) => entry.settled.size);
  const text = list.find((signal) => signal.source === "text");
  const textId = text && text.strong !== false ? idOf(text.card) : "";
  if (settledOnes.length === 1) {
    const only = settledOnes[0];
    if (only.named.size >= 2 || idOf(only.card) === textId) {
      return { card: only.card, choices: [], agreedBy: [...only.named], conflict: false, settledBy: [...only.settled] };
    }
  }
  const ranked = entries.sort((a, b) => b.settled.size - a.settled.size || b.named.size - a.named.size || a.order - b.order);
  return {
    card: null,
    choices: ranked.map((entry) => entry.card),
    agreedBy: ranked[0] ? [...ranked[0].named] : [],
    conflict: settledOnes.length > 1,
    settledBy: [],
  };
}

/** Plain words for which signals agreed, e.g. "the card's text and AI (Claude)". */
export function describeAgreement(sources = []) {
  const names = [...new Set(sources)].map((source) => SCAN_SIGNAL_NAMES[source] || source);
  if (names.length <= 1) return names[0] || "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Whether the AI should be asked about a scanned card: only when the other signals
 * did not settle it, the member may use AI scans, and the photo is still at hand.
 */
export function shouldAskAi({ decision, allowed, hasPhoto }) {
  return Boolean(allowed && hasPhoto && !decision?.card);
}

/** The AI answers worth matching to the catalog: a card was found, with a name or a number. */
export function usableAiAnswers(answers = []) {
  return (Array.isArray(answers) ? answers : [])
    .filter((answer) => answer && answer.found && ["card", "slab"].includes(answer.itemType) && (answer.name || answer.cardNumber))
    .slice(0, 3);
}
