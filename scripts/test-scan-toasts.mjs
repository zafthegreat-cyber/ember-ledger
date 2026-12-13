// The pop-up over the Scan cards camera (src/utils/scanToasts.mjs, Nov 29 2026).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SCAN_TOAST, scanToastExpired, scanToastView, scannedNamesText } from "../src/utils/scanToasts.mjs";

const money = (value) => `$${Number(value).toFixed(2)}`;
const added = { kind: "added", key: "pikachu|025/165", title: "Pikachu · 025/165", at: 1000 };
const row = (extra = {}) => ({ id: "r1", cardName: "Pikachu", cardNumber: "025/165", scanned: true, ...extra });
const card = { id: "p", name: "Pikachu", cardName: "Pikachu", setName: "151", cardNumber: "025/165" };

test("a scanned card's pop-up names it, then its set and price once it is matched", () => {
  const before = scanToastView(added, null, { money });
  assert.equal(before.title, "Pikachu · 025/165", "what was read shows straight away");
  assert.equal(before.detail, "Finding its price…");
  assert.equal(before.waiting, true);
  const finding = scanToastView(added, row(), { money });
  assert.equal(finding.tone, "added");
  assert.equal(finding.label, "Scanned");
  assert.equal(finding.waiting, true);
  const matched = scanToastView(added, row({ matchState: "matched", matchedFor: "Pikachu|025/165", matchedProduct: card, matchedValue: 4 }), { money });
  assert.equal(matched.title, "Pikachu · 025/165");
  assert.equal(matched.detail, "151");
  assert.equal(matched.price, "$4.00");
  assert.equal(matched.waiting, false);
  const copies = scanToastView(added, row({ quantity: 3, matchState: "matched", matchedFor: "Pikachu|025/165", matchedProduct: card, matchedValue: 4 }), { money });
  assert.equal(copies.label, "Another copy · ×3", "another copy says how many there are now");
});

test("a card to check, a card offered, and the other pop-ups", () => {
  const review = scanToastView(added, row({ matchState: "review", matchedFor: "Pikachu|025/165", matchedChoices: [] }), { money });
  assert.equal(review.tone, "check");
  assert.equal(review.detail, "Check it in the list below");
  assert.equal(review.waiting, false);
  const offered = scanToastView(added, row({ matchState: "review", matchedFor: "Pikachu|025/165", matchedChoices: [{ product: card, name: "Pikachu", short: "151 · 025/165", value: 3.5 }] }), { money });
  assert.equal(offered.detail, "Is this Pikachu? Tap Yes below");
  assert.equal(offered.price, "$3.50");
  const stale = scanToastView(added, row({ matchState: "matched", matchedFor: "Raichu|026/165", matchedProduct: card }), { money });
  assert.equal(stale.waiting, true, "a match for an older name and number is not this card's");
  const noNumber = scanToastView({ ...added, key: "pikachu|" }, row({ cardNumber: "", scanNote: "Number not read" }), { money });
  assert.equal(noNumber.waiting, false, "a row the list cannot match does not keep the pop-up waiting");
  assert.equal(noNumber.tone, "check");
  const warn = scanToastView({ kind: "warn", label: "Not read", title: "Couldn't read that card", detail: "Try brighter light", at: 0 });
  assert.deepEqual(warn, { tone: "warn", label: "Not read", title: "Couldn't read that card", detail: "Try brighter light", price: "", waiting: false });
  assert.equal(scanToastView({ kind: "info", title: "That's the same card", at: 0 }).tone, "info");
  assert.equal(scanToastView(null), null);
  assert.equal(scanToastView(added, row({ matchState: "matched", matchedFor: "Pikachu|025/165", matchedProduct: card, matchedValue: 4 })).price, "", "no price without a way to show money");
});

test("the pop-up stays about 3 seconds, longer while the price is found", () => {
  assert.equal(scanToastExpired(added, added.at + SCAN_TOAST.life - 1), false);
  assert.equal(scanToastExpired(added, added.at + SCAN_TOAST.life), true);
  assert.equal(scanToastExpired(added, added.at + SCAN_TOAST.life, true), false, "still finding its price");
  assert.equal(scanToastExpired(added, added.at + SCAN_TOAST.waitLife, true), true, "but not for ever");
  assert.equal(scanToastExpired(null, 0), true);
});

test("a binder page says which cards it read", () => {
  assert.equal(scannedNamesText([]), "");
  assert.equal(scannedNamesText([{ cardName: "Pikachu" }]), "Pikachu");
  assert.equal(scannedNamesText([{ cardName: "Pikachu" }, { cardName: "Raichu" }]), "Pikachu and Raichu");
  assert.equal(scannedNamesText([{ cardName: "A" }, { cardName: "B" }, { cardName: "C" }]), "A, B and C");
  assert.equal(scannedNamesText(["A", "B", "C", "D", "E", "F"].map((cardName) => ({ cardName }))), "A, B, C, D and 2 more");
  assert.equal(scannedNamesText([{ cardName: "" }]), "a card with no name read");
});

test("wiring: the scanner shows the pop-up over the camera for each result", () => {
  const scanner = readFileSync(new URL("../src/components/MultiCardScanner.jsx", import.meta.url), "utf8").replace(/\s+/g, " ");
  const has = (piece, why) => assert.ok(scanner.includes(piece), `${why}: missing "${piece}"`);
  has('showToast({ kind: "added", key, title: [row.cardName, row.cardNumber].filter(Boolean).join(" · ") });', "a card read goes in the pop-up");
  has('<div className="multi-card-scanner__camera"> <CardCameraFrame', "the pop-up sits over the camera picture");
  has("{toastCard} </div>", "the pop-up is inside the camera box");
  has('aria-hidden="true"', "the pop-up is not read aloud twice (the status lines say the same)");
  has("setToast(null); }}>Undo</button>", "Undo takes the pop-up away");
  has("from the page: ${scannedNamesText(rows)}.", "a binder page names its cards");
  const styles = readFileSync(new URL("../src/components/multi-card-scanner.css", import.meta.url), "utf8");
  assert.match(styles, /\.multi-card-scanner__toast \{[^}]*pointer-events: none/, "the pop-up never blocks a tap on the camera");
  assert.match(styles, /prefers-reduced-motion: reduce\) \{ \.multi-card-scanner__toast \{ animation: none/, "no slide-in for people who turn motion off");
});
