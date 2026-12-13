import assert from "node:assert/strict";
import { plainLanguageText } from "../src/config/plainLanguage.js";

assert.equal(plainLanguageText("Ember & Tide"), "Code 3 TCG");
assert.equal(plainLanguageText("Ember and Tide navigation"), "Code 3 TCG navigation");
assert.equal(plainLanguageText("E&T TCG account"), "Code 3 TCG account");
assert.equal(plainLanguageText("E&amp;T account"), "Code 3 TCG account");
assert.equal(plainLanguageText("Private Business Hub"), "Code 3 TCG");
assert.equal(plainLanguageText("Open Vault"), "Open Collection");
assert.equal(plainLanguageText("Move to Forge"), "Move to Resale Inventory");
assert.equal(plainLanguageText("Ask Ember"), "Business Assistant");
assert.equal(plainLanguageText("Ask Ember Assist"), "Business Assistant", "assistant label must not repeat Assist after rebranding");
assert.equal(plainLanguageText("Open Ask Ember Assist for help"), "Open Business Assistant for help");
assert.equal(plainLanguageText("Flip Scout"), "Deal Finder");
assert.equal(plainLanguageText("Dragon Vault Elite Trainer Box"), "Dragon Vault Elite Trainer Box", "product names are not rebranded");
assert.equal(plainLanguageText("Smoke Personal Vault Item"), "Smoke Personal Vault Item", "owner-entered record titles are not rebranded");
assert.equal(plainLanguageText("Focused Forge Inventory Box"), "Focused Forge Inventory Box", "inventory titles are not rebranded");
assert.equal(plainLanguageText("Obsidian Flames booster"), "Obsidian Flames booster", "Pokémon set names are preserved");

// Audit 2026-11-14: developer notes must not ship as user-facing copy.
{
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const DEV_PHRASES = [/not fully wired/i, /beta\/placeholder/i, /Dynamic release notes/i, /pretend unsupported backends/i, /\bin Phase 1\b/i, /Open Beacon/, /Edit supported/, /UI polish checkpoint/i, /TCGPLAYER_PRODUCT_ID:/];
  const walk = (dir) => readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "data" ? [] : walk(full);
    return /\.(jsx|js)$/.test(name) ? [full] : [];
  });
  const hits = [];
  for (const file of walk("src")) {
    const text = readFileSync(file, "utf8");
    for (const phrase of DEV_PHRASES) if (phrase.test(text)) hits.push(`${file}: ${phrase}`);
  }
  assert.deepEqual(hits, [], "developer notes found in user-facing source");
}

console.log("Plain-language display-copy checks passed.");

// Nov 14: Collect / Find / Sell naming — Wishlist reads as Wants everywhere.
assert.equal(plainLanguageText("Wishlist"), "Wants");
assert.equal(plainLanguageText("Add to Wishlist"), "Add to Wants");
assert.equal(plainLanguageText("Your wishlist is empty"), "Your wants list is empty");
assert.equal(plainLanguageText("Wishlist alerts and saved Market searches"), "Wants alerts and saved Market searches");
assert.equal(plainLanguageText("Open Vault"), "Open Collection");
assert.equal(plainLanguageText("Watchlist"), "Watchlist", "watched stores/products keep their own name");
// Dec 13: labels kept in saved records or used as lookup keys are only renamed on screen.
assert.equal(plainLanguageText("Go to Vault"), "Go to Collection");
assert.equal(plainLanguageText("Vault/Business inventory question"), "Collection/Business inventory question");
assert.equal(plainLanguageText("Moved from The Vault | Binder 2"), "Moved from Collection | Binder 2");
assert.equal(plainLanguageText("Trade Source: Vault"), "Trade Source: Collection");
console.log("Collect / Find / Sell naming checks passed.");

// Dec 13: no copy in src may bring the old names "Vault" and "Harbor" (now Listings) back. Every string is read the way the screen
// shows it, so phrases the rules above already rename are fine.
{
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { parse } = await import("@babel/parser");
  // Saved text and sample data that must keep the old word, plus real card set names (src/data is skipped).
  const KEPT = [
    /^\.\/pages\/Vault$/,
    /^Vault status$/,
    /^QA Receipt Vault Item/,
    /^No Vault updates have been made from this trade yet\.$/,
    /^Received Through Trade added to Vault\.$/,
    /^Given item marked Moved Through Trade\. Vault record was kept\.$/,
    /^Vault Item$/,
  ];
  const walk = (dir) => readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "data" ? [] : walk(full);
    return /\.(jsx|js|mjs)$/.test(name) && name !== "plainLanguage.js" ? [full] : [];
  });
  const OLD_NAMES = /\b(Vault|Harbor)\b/;
  const leftovers = [];
  const visit = (node, file) => {
    if (!node || typeof node.type !== "string") return;
    const raw = node.type === "JSXText" || node.type === "StringLiteral" ? node.value : node.type === "TemplateElement" ? node.value.cooked : "";
    if (raw && OLD_NAMES.test(raw)) {
      const text = raw.replace(/\s+/g, " ").trim();
      if (OLD_NAMES.test(plainLanguageText(text)) && !KEPT.some((kept) => kept.test(text))) leftovers.push(`${file}:${node.loc.start.line} ${text.slice(0, 90)}`);
    }
    for (const [key, child] of Object.entries(node)) {
      if (key === "loc" || key.endsWith("Comments")) continue;
      if (Array.isArray(child)) child.forEach((entry) => visit(entry, file));
      else if (child && typeof child === "object") visit(child, file);
    }
  };
  for (const file of walk("src")) {
    const source = readFileSync(file, "utf8");
    if (OLD_NAMES.test(source)) visit(parse(source, { sourceType: "module", plugins: ["jsx", "importAttributes"] }).program, file);
  }
  assert.deepEqual(leftovers, [], "use Collect or collection instead of Vault, and Listings instead of Harbor");
  console.log("No old Vault or Harbor copy left in src.");
}
