// The Scout map's view at true scale (Dec 12 2026, "give it sharp streets").
// The street pictures were a fixed grid of 256 px tiles stretched to the map's box (on a phone each tile
// came out about 48 x 110 px), so the pins only lined up with a squashed map. The sharp base map
// (MapLibre, src/features/restocks/vectorBaseMap.js) is never stretched, so the view is worked out from
// the map's real size instead: the zoom that fits every store inside the visible map, clear of the
// buttons, and each pin's place in pixels. Zoom levels count 256 px tiles, as in slippyMap.mjs.
import { project, unproject } from "../features/restocks/slippyMap.mjs";

export const SCOUT_MIN_ZOOM = 3;
export const SCOUT_MAX_ZOOM = 17;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * points: [{ lat, lng }], in pin order.
 * canvas: { width, height } of the visible map. viewport: { width, height } of the drawn area, which is the
 * canvas plus the room kept for panning, centred on it.
 * focusIndex: the pin to centre on, or -1 to centre the stores. zoomAdjustment: the +/- buttons' steps.
 * padding: { top, right, bottom, left } kept clear of stores inside the canvas (the buttons sit there).
 * maxZoom: the closest the map opens on several stores; lone: the zoom for a single store.
 * Returns { center: { lat, lng }, zoom, positions: [{ x, y }] }, positions in pixels from the viewport's
 * top-left corner, in the order of points.
 */
export function scoutMapView({ points = [], canvas, viewport, focusIndex = -1, zoomAdjustment = 0, padding = {}, maxZoom = 15, lone = 13 } = {}) {
  const pad = { top: 36, right: 36, bottom: 36, left: 36, ...padding };
  const worlds = points.map((point) => project(point, 0));
  if (!worlds.length) return { center: { lat: 39.5, lng: -98.35 }, zoom: SCOUT_MIN_ZOOM, positions: [] };
  const xs = worlds.map((world) => world.x), ys = worlds.map((world) => world.y);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  const room = { width: Math.max(40, canvas.width - pad.left - pad.right), height: Math.max(40, canvas.height - pad.top - pad.bottom) };
  const spread = Math.min(right - left > 0 ? room.width / (right - left) : Infinity, bottom - top > 0 ? room.height / (bottom - top) : Infinity);
  const fit = Number.isFinite(spread) ? Math.min(maxZoom, Math.log2(spread)) : lone;
  const zoom = clamp(fit + zoomAdjustment, SCOUT_MIN_ZOOM, SCOUT_MAX_ZOOM);
  const scale = 2 ** zoom;
  // Centred on the chosen store, or on the middle of the room the buttons leave (not under them).
  const middle = worlds[focusIndex] || {
    x: (left + right) / 2 - (pad.left - pad.right) / 2 / scale,
    y: (top + bottom) / 2 - (pad.top - pad.bottom) / 2 / scale,
  };
  return {
    center: unproject(middle, 0),
    zoom,
    positions: worlds.map((world) => ({ x: viewport.width / 2 + (world.x - middle.x) * scale, y: viewport.height / 2 + (world.y - middle.y) * scale })),
  };
}
