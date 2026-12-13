// #87 (Nov 29 2026): people who turn on "reduce motion" on their device get instant jumps
// instead of smooth scrolling. CSS already stops animations and transitions for them
// (styles/brand-refresh.css), but a script that asks for behavior: "smooth" overrides CSS.
// This wraps the browser's scroll calls once, at start-up, so every caller follows the
// device setting without each one checking it. The setting is read at call time, so
// changing it while the app is open takes effect on the next scroll.

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";

export function prefersReducedMotion(win = globalThis.window) {
  try {
    return Boolean(win?.matchMedia?.(REDUCE_QUERY)?.matches);
  } catch {
    return false;
  }
}

/** Returns the options with a smooth behavior made instant when the device asks for less motion. */
export function calmScrollOptions(options, win = globalThis.window) {
  if (!options || typeof options !== "object") return options;
  if (options.behavior !== "smooth" || !prefersReducedMotion(win)) return options;
  return { ...options, behavior: "auto" };
}

const INSTALLED = Symbol.for("code3.reducedMotionScroll");

function wrap(target, name, win) {
  const original = target?.[name];
  if (typeof original !== "function") return;
  target[name] = function calmScroll(first, ...rest) {
    return original.call(this, calmScrollOptions(first, win), ...rest);
  };
}

/** Installs the wrappers once per window. Safe to call more than once. */
export function installReducedMotionScroll(win = globalThis.window) {
  if (!win || win[INSTALLED]) return false;
  win[INSTALLED] = true;
  wrap(win, "scrollTo", win);
  wrap(win, "scrollBy", win);
  const proto = win.Element?.prototype;
  if (proto) {
    wrap(proto, "scrollIntoView", win);
    wrap(proto, "scrollTo", win);
    wrap(proto, "scrollBy", win);
  }
  return true;
}
