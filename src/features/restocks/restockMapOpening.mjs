// Where the restock map opens (RestockMapCard.jsx), as plain rules so they can be tested.
// Moved out of the card on Dec 13 2026, when reports that load after the map opened got their own rule.
import { busiestPoints, focusPoints, milesBetween, zoomForRadius } from "./slippyMap.mjs";

// A pin placed by its city could be miles off: the map never opens closer than the town.
export const CITY_ONLY_ZOOM = 11;

/**
 * The opening view: the chosen area; else the reported or followed stores; else the busiest town in the
 * directory (never a whole state, never a store picked by its name). Pins come in the map's order,
 * newest report first. firstId is the store shown under the map.
 */
export function openingView(pins = [], { area = null, radius = 25 } = {}) {
  if (area) return { center: { lat: area.lat, lng: area.lng }, zoom: zoomForRadius(radius), firstId: pins[0]?.id || "" };
  const anchors = pins.filter((pin) => pin.row.report || pin.followed);
  const exact = pins.filter((pin) => !pin.estimated);
  const fit = anchors.length ? focusPoints(anchors) : busiestPoints(exact.length >= 2 ? exact : pins, { miles: 6 });
  const middle = fit.length ? { lat: fit.reduce((sum, pin) => sum + pin.lat, 0) / fit.length, lng: fit.reduce((sum, pin) => sum + pin.lng, 0) / fit.length } : null;
  const first = anchors[0] || (middle ? fit.reduce((best, pin) => (milesBetween(middle, pin) < milesBetween(middle, best) ? pin : best), fit[0]) : null);
  return { fit, maxZoom: fit.length && fit.every((pin) => pin.estimated) ? CITY_ONLY_ZOOM : undefined, firstId: first?.id || "" };
}

/**
 * Reports (and followed stores) come from the server, often after the map has opened. Once that first load is
 * done, this is what changes: the view it would have opened on had it known, or nothing when there is no
 * reported or followed store. With an area chosen the map stays there, and only the store shown changes.
 */
export function openingAfterReports(opening, pins = [], { area = null, radius = 25 } = {}) {
  const best = pins[0];
  if (!best || !(best.row.report || best.followed) || best.id === opening.firstId) return {};
  const next = openingView(pins, { area, radius });
  return area ? { firstId: next.firstId } : { ...next, key: `${opening.key}:reports` };
}
