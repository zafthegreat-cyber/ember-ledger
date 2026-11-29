// The restock map's base map, drawn from vector tiles (Nov 28 2026: "fix the blurry tiles on high-DPI
// screens"). OSM's raster tiles are 256 px pictures, so a 2x or 3x phone stretched them. MapLibre draws the
// streets and names for the screen's real pixels instead: sharp on every phone, names at their normal size,
// and still sharp halfway through a pinch.
// Loaded only when the restock map opens (its own "map-vendor" chunk, vite.config.js). It never takes a
// touch: RestockSlippyMap moves it with every drag, pinch and button, so pins, gestures and buttons work as
// before. Style and credit: src/config/mapTiles.js.
import { Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { vectorZoom } from "./slippyMap.mjs";

// MapLibre looks for its worker next to its own file, which a bundled app moves; point it at the copy Vite ships.
setWorkerUrl(workerUrl);

// Without a first picture by then, the plain map pictures take over (a very slow connection or a stuck style).
const FIRST_PICTURE_MS = 15000;

const camera = (view) => ({ center: [view.center.lng, view.center.lat], zoom: vectorZoom(view.zoom), bearing: 0, pitch: 0 });

/**
 * Starts the base map in `container` (an empty element the size of the map). onReady runs once the first
 * picture is drawn; onFail runs (once) when it cannot draw: no WebGL2, the style did not load, no picture in
 * time, or the graphics context was lost. Returns { move, resize, remove }, or null when it failed at once.
 */
export function createVectorBaseMap(container, { styleUrl, view, onReady, onFail }) {
  let failed = false, ready = false, map = null;
  const fail = (reason) => {
    if (failed) return;
    failed = true;
    window.clearTimeout(timer);
    onFail?.(reason);
  };
  const timer = window.setTimeout(() => { if (!ready) fail(new Error("The base map did not draw in time")); }, FIRST_PICTURE_MS);
  try {
    map = new MapLibreMap({
      container,
      style: styleUrl,
      ...camera(view),
      interactive: false,
      attributionControl: false,
      renderWorldCopies: true,
      validateStyle: false,
      fadeDuration: 0,
    });
  } catch (error) {
    fail(error);
    return null;
  }
  const report = () => {
    // Read back from MapLibre itself, so a check can see the base map is where the pins are.
    const center = map.getCenter();
    container.dataset.zoom = String(Math.round(map.getZoom() * 1000) / 1000);
    container.dataset.center = `${center.lat.toFixed(4)},${center.lng.toFixed(4)}`;
  };
  map.once("load", () => {
    if (failed) return;
    ready = true;
    window.clearTimeout(timer);
    report();
    onReady?.();
  });
  map.on("error", (event) => {
    // A missing street square is fine; a style that never arrives is not.
    const url = String(event?.error?.url || "");
    if (!ready && url && url.split("?")[0] === String(styleUrl).split("?")[0]) fail(event.error);
  });
  map.on("webglcontextlost", () => fail(new Error("The graphics context was lost")));
  return {
    move(next) {
      if (failed) return;
      map.jumpTo(camera(next));
      // Drawn in the same frame as the pins, so the streets never trail behind them.
      if (ready) map.redraw();
      report();
    },
    resize() {
      if (!failed) map.resize();
    },
    remove() {
      window.clearTimeout(timer);
      failed = true;
      map.remove();
    },
  };
}
