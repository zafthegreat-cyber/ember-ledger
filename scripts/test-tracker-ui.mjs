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
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const retryButton = () => [...document.querySelectorAll("button")].find((item) => item.textContent === "Retry account check");
const statusText = () => document.querySelector('[role="status"]').textContent;

test("#51 a hanging profile check says it is slow and lets the person retry", async () => {
  environment();
  let retries = 0;
  const render = (checking) => root.render(React.createElement(MemberAccessNotice, { checking, restricted: false, onRetry: () => { retries += 1; }, onSignOut: () => {}, slowAfterMs: 30 }));
  await act(() => render(true));
  assert.equal(retryButton().disabled, true, "Retry waits while the first check runs");
  assert.match(statusText(), /Checking your confirmed sign-in/);
  await act(() => wait(60));
  assert.equal(retryButton().disabled, false, "Retry is offered once the check runs long");
  assert.match(statusText(), /taking longer than usual/);
  await act(() => retryButton().dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })));
  assert.equal(retries, 1);
  assert.equal(retryButton().disabled, true, "A retry restarts the wait");
  await act(() => wait(60));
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
