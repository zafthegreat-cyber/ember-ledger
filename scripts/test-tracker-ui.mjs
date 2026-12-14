// Rendered checks for improvement-tracker items (docs/APP_IMPROVEMENTS_100_2026_10_25.md) that
// need a DOM. Plain logic lives in test-tracker-improvements.mjs. One test per item number.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

registerHooks({ load(url, context, next) {
  if (url.endsWith(".css")) return { format: "module", shortCircuit: true, source: "export default {};" };
  if (url.endsWith(".jsx")) return { format: "module", shortCircuit: true, source: transformSync(readFileSync(new URL(url), "utf8"), { loader: "jsx", format: "esm", jsx: "automatic" }).code };
  return next(url, context);
} });

const { MemberAccessNotice } = await import("../src/features/auth/CommunityWelcome.jsx");

let dom, root;
function environment() {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: "https://code3tcg.app/" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  root = createRoot(document.getElementById("root"));
}
afterEach(async () => { if (root) await act(() => root.unmount()); root = null; dom?.window.close(); });
const retryButton = () => [...document.querySelectorAll("button")].find((item) => item.textContent === "Retry account check");
const statusText = () => document.querySelector('[role="status"]').textContent;

test("#51 a hanging profile check says it is slow and lets the person retry", async (t) => {
  environment();
  // A controlled clock: on a busy machine the first draw alone can outlast a real 30 ms.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pass = (ms) => act(() => t.mock.timers.tick(ms));
  let retries = 0;
  const render = (checking) => root.render(React.createElement(MemberAccessNotice, { checking, restricted: false, onRetry: () => { retries += 1; }, onSignOut: () => {}, slowAfterMs: 30 }));
  await act(() => render(true));
  assert.equal(retryButton().disabled, true, "Retry waits while the first check runs");
  assert.match(statusText(), /Checking your confirmed sign-in/);
  await pass(29);
  assert.equal(retryButton().disabled, true, "Retry waits until the check runs long");
  await pass(1);
  assert.equal(retryButton().disabled, false, "Retry is offered once the check runs long");
  assert.match(statusText(), /taking longer than usual/);
  await act(() => retryButton().dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })));
  assert.equal(retries, 1);
  assert.equal(retryButton().disabled, true, "A retry restarts the wait");
  await pass(30);
  assert.equal(retryButton().disabled, false);
  await act(() => render(false));
  assert.match(statusText(), /needs a confirmed sign-in/, "A finished check shows its result, not the slow note");
});

test("#51 the account check screen offers a safe retry after ten seconds", () => {
  const boundary = readFileSync(new URL("../src/features/persistence/CloudWorkspaceBoundary.jsx", import.meta.url), "utf8");
  assert.ok(boundary.includes('{screen.phase === "checking" ? <SlowAccountCheck /> : null}'));
  assert.ok(boundary.includes("This is taking longer than usual. Your records and drafts on this device are safe."));
  const hook = readFileSync(new URL("../src/components/useSlowWait.js", import.meta.url), "utf8");
  assert.ok(hook.includes("export const SLOW_WAIT_MS = 10000;"));
});

test("#66 a community link shows the site it goes to, and a bad link isn't a link", async () => {
  environment();
  const { default: ExternalWebLink } = await import("../src/components/ExternalWebLink.jsx");
  await act(() => root.render(React.createElement("div", null,
    React.createElement(ExternalWebLink, { href: "https://www.pokemon.com/us/pokemon-tcg", showHost: true }, "Publisher source ↗"),
    React.createElement(ExternalWebLink, { href: "javascript:alert(1)", showHost: true }, "Bad source"))));
  const link = document.querySelector("a");
  assert.equal(link.getAttribute("href"), "https://www.pokemon.com/us/pokemon-tcg");
  assert.equal(link.querySelector(".external-web-link__host").textContent, " · pokemon.com");
  assert.equal(link.textContent, "Publisher source ↗ · pokemon.com (opens a new tab)");
  assert.equal(document.querySelectorAll("a").length, 1, "the javascript: link is not rendered as a link");
  assert.match(document.body.textContent, /Bad source \(link unavailable\)/);
});
