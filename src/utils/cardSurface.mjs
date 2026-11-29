import { getRecordGame } from "./collectibleGames.mjs";

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = value => Number.isFinite(value) ? value : 0;
const text = value => typeof value === "string" ? value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() : "";

// Where the artwork window sits depends on the card's era (measured on real
// scans, Nov 2026). Unmatched Pokemon sets are mostly recent promos: modern.
const LAYOUT_RULES = [
  ["e-reader", /^(aquapolis|skyridge|expedition|expedition base set|aq|sk|ex|e reader sample cards)$/],
  ["classic", /classic collection|^trading card game classic$|^(base set|base set shadowless|base set 2|jungle|fossil|team rocket|gym heroes|gym challenge|neo genesis|neo discovery|neo revelation|neo destiny|legendary collection|southern islands|wotc promo|best of promos|kids wb promos|burger king promos)$/],
  ["ex", /^ex |^pop series [1-5]$/],
  ["hgss", /heartgold|^hgss|^(unleashed|undaunted|triumphant|call of legends)$/],
  ["dp", /^(diamond and pearl|dp |platinum|mysterious treasures|secret wonders|great encounters|majestic dawn|legends awakened|stormfront|rising rivals|supreme victors|arceus$|pop series [6-9]|black and white|bw |emerging powers|noble victories|next destinies|dark explorers|dragons exalted|dragon vault|boundaries crossed|plasma |legendary treasures|xy|kalos starter set|generations|double crisis|mcdonald s promos 201[1-6])/],
];
const TRAINER = /supporter|item|stadium|tool|trainer/;

// Special foil patterns. Ball and energy-symbol patterns are reverse foils;
// cosmos and cracked ice are holo foils.
const PATTERNS = [
  ["master-ball", /master ?ball/, "reverse"],
  ["poke-ball", /poke ?ball/, "reverse"],
  ["energy", /energy symbol/, "reverse"],
  ["cosmos", /cosmos/, "holo"],
  ["cracked-ice", /cracked ice/, "holo"],
];
// The catalog names these products by their pattern ("Accelgor Poke Ball
// Pattern", "Darkrai Cosmos Holo"). Other name words never decide a finish.
const CATALOG_PATTERN_NAME = /\b(?:(?:master ?ball|poke ?ball|energy symbol) pattern|cosmos holo(?:foil)?|cracked ice(?: holo(?:foil)?)?)$/;
const REGULAR = /non holo|nonholo|non foil|nonfoil|regular|normal/;

function catalogIdentity(product) {
  return Boolean(String(product.tcgplayerProductId ?? "").trim() || /tcgcsv|tcgplayer|pokemon tcg api/.test(text(product.source || product.sourceType)));
}

// Printing names decide the finish: Normal, Holofoil, Reverse Holofoil, the
// special patterns, then the rarity ("Holo Rare") when no printing is saved.
export function cardFoilFinish(product = {}) {
  const printing = [product.finish, product.priceSubtype, product.cardVariant, product.variant, product.printing].map(text).filter(Boolean);
  const rarity = text(product.rarity);
  const name = catalogIdentity(product) ? text(product.name || product.productName || product.cardName) : "";
  const patternName = CATALOG_PATTERN_NAME.test(name) ? name : "";
  const pattern = PATTERNS.find(([, rule]) => printing.some(value => rule.test(value)) || rule.test(patternName));
  const stated = printing.find(value => /reverse|holo|foil/.test(value) || REGULAR.test(value));
  let finish = stated ? /reverse/.test(stated) ? "reverse" : REGULAR.test(stated) ? "regular" : "holo" : "";
  if (pattern && finish !== "regular" && (finish === "" || pattern[2] === "reverse")) finish = pattern[2];
  if (!finish && /holo|foil/.test(rarity)) finish = /reverse/.test(rarity) ? "reverse" : "holo";
  return { finish: finish || "regular", pattern: pattern?.[0] || "", known: Boolean(stated || pattern || /holo|foil/.test(rarity)) };
}

// Layout and material hints affect only the inspector, never a saved variant or value.
export function cardSurfaceProfile(product = {}, { fullArt = false } = {}) {
  const set = text(product.setName || product.expansion || product.setCode);
  const pokemon = getRecordGame(product) === "pokemon";
  const era = LAYOUT_RULES.find(([, rule]) => rule.test(set))?.[0] || "modern";
  const layout = fullArt ? "full" : !pokemon ? "unknown"
    : era === "modern" && TRAINER.test(text(product.cardType || product.card_type || product.supertype)) ? "modern-trainer" : era;
  return { layout, pattern: cardFoilFinish(product).pattern || (era === "e-reader" ? "cosmos" : "smooth") };
}

// The foil area for a finish: holo covers the artwork window, reverse covers
// the card body around it. Normal cards and unverified layouts get none.
export function cardFoilMask(surface = {}, finish = "regular") {
  if (!["holo", "reverse"].includes(finish) || !surface.layout || surface.layout === "unknown") return "none";
  return `url('/assets/inspection/${surface.layout}-${finish}-mask.svg')`;
}

// One studio light above the viewer. Turning or tilting the card slides its
// reflection across the face (about 4.5% of the card per degree near flat);
// the pointer moves the light itself. Values are CSS-ready and bounded.
export function surfaceLighting(yaw = 0, pitch = 0, pointer = { x: 42, y: 38 }) {
  const y = finite(yaw) * Math.PI / 180, p = finite(pitch) * Math.PI / 180;
  const px = clamp(finite(pointer?.x), -20, 120), py = clamp(finite(pointer?.y), -20, 120);
  const facing = Math.max(0, Math.cos(y) * Math.cos(p));
  const x = clamp(50 + (px - 50) * .9 - Math.sin(y) * 260, -60, 160);
  const top = clamp(50 + (py - 50) * .9 + Math.sin(p) * 260, -60, 160);
  // How much of the bright spot still lands on the card.
  const outX = Math.max(0, Math.abs(x - 50) - 46) / 50, outY = Math.max(0, Math.abs(top - 50) - 46) / 50;
  const onCard = Math.exp(-(outX * outX + outY * outY) / .1);
  return {
    x, y: top,
    strength: clamp((.5 + .48 * onCard) * facing, 0, 1),
    sheen: clamp((.05 + .13 * onCard) * facing, 0, .2),
    shade: clamp((1 - onCard) * .2 * facing, 0, .2),
    angle: 116 + finite(yaw) * 1.1 - finite(pitch) * .8,
    shift: clamp((x - 50) * 1.15, -120, 120),
    glint: clamp(.32 + .5 * onCard, 0, .82) * facing,
  };
}

// A phone tilt (x, y from -1 to 1) as the light position used by small card
// tiles, which tilt a little and let the light do most of the travel.
export function tileFoilLight(tilt = {}) {
  const x = clamp(finite(tilt.x), -1, 1), y = clamp(finite(tilt.y), -1, 1);
  return { x: 50 - x * 58, y: 42 - y * 50, shift: -x * 70, angle: 116 + x * 14 + y * 10 };
}
