// Map pictures (raster tiles) for the restock map and the Scout map (Nov 27 2026).
//
// The default is OpenStreetMap's own tile server. Its tile usage policy
// (https://operations.osmfoundation.org/policies/tiles/) allows apps like this one as long as they:
// - use exactly https://tile.openstreetmap.org/{z}/{x}/{y}.png;
// - show "© OpenStreetMap contributors" clearly on the map, linked to the copyright page, never
//   hidden under buttons;
// - let the browser send its normal Referer (never referrerPolicy="no-referrer" on tiles);
// - leave browser caching alone and fetch only the tiles in view (no saving areas for offline use).
//
// OSM promises no uptime and can block heavy or commercial use without notice. The policy also asks
// apps not to hard-code the URL. To switch provider, set these in the hosting settings and redeploy.
// That changes the website only. The Android app carries its own copy of this code, so it needs the same
// settings in .github/workflows/android-release.yml and a new build; until then it keeps the old provider.
// Its pages load from https://localhost, so a key limited to code3tcg.app does not work there.
// - VITE_MAP_TILE_URL: an https template with {z}, {x} and {y}. Any key is the provider's public browser
//   key, restricted to this site's domain in the provider's dashboard;
// - VITE_MAP_TILE_CREDIT and VITE_MAP_TILE_CREDIT_URL: the provider's credit text and link.
//   Without them, the OpenStreetMap credit stays (most providers draw OSM data; many also want their own name).

export const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_CREDIT = "© OpenStreetMap contributors";
export const OSM_CREDIT_URL = "https://www.openstreetmap.org/copyright";

const text = (value) => String(value ?? "").trim();
const isHttpsUrl = (value) => /^https:\/\/\S+$/i.test(value);

// Settings from an env object (import.meta.env in the app; a plain object in tests).
export function mapTileSettings(env = {}) {
  const custom = text(env.VITE_MAP_TILE_URL);
  const useCustom = isHttpsUrl(custom) && ["{z}", "{x}", "{y}"].every((part) => custom.includes(part));
  const creditUrl = text(env.VITE_MAP_TILE_CREDIT_URL);
  return {
    url: useCustom ? custom : OSM_TILE_URL,
    credit: (useCustom && text(env.VITE_MAP_TILE_CREDIT)) || OSM_CREDIT,
    creditUrl: useCustom && isHttpsUrl(creditUrl) ? creditUrl : OSM_CREDIT_URL,
  };
}

const settings = mapTileSettings(import.meta.env || {});
export const MAP_TILE_URL = settings.url;
export const MAP_TILE_CREDIT = settings.credit;
export const MAP_TILE_CREDIT_URL = settings.creditUrl;

export function mapTileUrl(z, x, y, template = MAP_TILE_URL) {
  return template.replaceAll("{z}", String(z)).replaceAll("{x}", String(x)).replaceAll("{y}", String(y));
}

// The restock map's sharp base map (Nov 28 2026, "fix the blurry tiles on high-DPI screens").
// OSM's tiles are 256 px pictures with the names drawn in, so a 2x or 3x phone screen stretches them and
// OSM offers no sharper ones. The restock map now draws streets and names itself from vector tiles with
// MapLibre (src/features/restocks/vectorBaseMap.js): sharp on any screen, names at their normal size.
// The Scout map (src/components/ScoutTileMap.jsx) draws its streets the same way since Dec 12 2026.
// The default is OpenFreeMap (https://openfreemap.org): free for commercial apps, no key or sign-up,
// no limit on map views, but no uptime promise. Its credit is "© OpenMapTiles" and
// "© OpenStreetMap contributors". The raster tiles above stay as the fallback: phones without WebGL2,
// a style that fails to load, or the setting below turned off.
// - VITE_MAP_STYLE_URL: a MapLibre style (https). "off" draws the raster tiles instead.
// - VITE_MAP_STYLE_CREDIT and VITE_MAP_STYLE_CREDIT_URL: that style provider's credit, shown in place of
//   "© OpenMapTiles"; the OpenStreetMap credit always stays.
export const OPENFREEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
export const OPENMAPTILES_CREDIT = "© OpenMapTiles";
export const OPENMAPTILES_CREDIT_URL = "https://www.openmaptiles.org/";

export function mapStyleSettings(env = {}) {
  const raw = text(env.VITE_MAP_STYLE_URL);
  if (/^(off|none|false|raster)$/i.test(raw)) return { url: "", credits: [] };
  const custom = isHttpsUrl(raw);
  const creditText = custom ? text(env.VITE_MAP_STYLE_CREDIT) : "";
  const creditUrl = text(env.VITE_MAP_STYLE_CREDIT_URL);
  return {
    url: custom ? raw : OPENFREEMAP_STYLE_URL,
    credits: [
      creditText ? { text: creditText, url: isHttpsUrl(creditUrl) ? creditUrl : "" } : { text: OPENMAPTILES_CREDIT, url: OPENMAPTILES_CREDIT_URL },
      { text: OSM_CREDIT, url: OSM_CREDIT_URL },
    ],
  };
}

const styleSettings = mapStyleSettings(import.meta.env || {});
export const MAP_STYLE_URL = styleSettings.url;
export const MAP_STYLE_CREDITS = styleSettings.credits;
