import { lazy } from "react";

// A lazy screen that can be loaded before it is opened (Dec 13 2026).
//
// After showing a "Loading..." placeholder React holds the real screen back until 0.3 s have
// passed, even when its code arrived at once. A screen that is already loaded never shows the
// placeholder, so it opens straight away. For that React.lazy needs its answer on the spot:
// a promise always answers later, so a loaded screen is handed over through a plain `then`.
//
// const FindPage = lazyWithPreload(() => import("./FindPage"));
// FindPage.preload(); // safe to call more than once; never throws
export function lazyWithPreload(load) {
  let loaded = null;
  let pending = null;
  const start = () => {
    if (!pending) {
      pending = load().then(
        (module) => { loaded = module; return module; },
        (error) => { pending = null; throw error; }, // a failed preload is tried again on opening
      );
    }
    return pending;
  };
  const Screen = lazy(() => (loaded ? { then: (done) => done(loaded) } : start()));
  Screen.preload = () => { start().catch(() => {}); };
  return Screen;
}
