// Storage quota early warning (tester reaction A79, 2026-10-31).
// Browsers give a site about 5 MB of localStorage. Instead of learning that
// from a failed save, estimate how full it is after each save and warn at 75%.

export const LOCAL_STORAGE_ASSUMED_LIMIT = 5 * 1024 * 1024;
export const STORAGE_WARN_RATIO = 0.75;
export const STORAGE_CRITICAL_RATIO = 0.9;

export function estimateLocalStorageBytes(storage = globalThis.localStorage) {
  try {
    if (!storage || typeof storage.length !== "number") return 0;
    let bytes = 0;
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key === null) continue;
      const value = storage.getItem(key) || "";
      // UTF-16 storage: two bytes per code unit for key and value.
      bytes += (key.length + value.length) * 2;
    }
    return bytes;
  } catch {
    return 0;
  }
}

// Since Nov 15 (SHOULD 16) every save also goes to IndexedDB, which holds far
// more than 5 MB, and a full quick store no longer loses changes. Where that
// durable store exists the 5 MB figure is not a risk, so no banner is shown;
// the warning stays for the rare browser without IndexedDB.
export function hasDurableStore(scope = globalThis) {
  try { return typeof scope?.indexedDB?.open === "function"; } catch { return false; }
}

export function storageQuotaStatus(storage = globalThis.localStorage, limit = LOCAL_STORAGE_ASSUMED_LIMIT, { durableStore = hasDurableStore() } = {}) {
  if (durableStore) return { level: "ok", bytes: estimateLocalStorageBytes(storage), limit, percent: 0, title: "", message: "" };
  const bytes = estimateLocalStorageBytes(storage);
  const ratio = limit > 0 ? bytes / limit : 0;
  const mb = (value) => `${(value / (1024 * 1024)).toFixed(1)} MB`;
  if (ratio >= STORAGE_CRITICAL_RATIO) {
    return { level: "critical", bytes, limit, percent: Math.round(ratio * 100), title: "Storage almost full", message: `This browser gives Code 3 TCG about ${mb(limit)} and you are using ${mb(bytes)}. The next big save may fail. Download a backup now (Settings > Backup) and turn on cloud sync, or remove items you no longer need.` };
  }
  if (ratio >= STORAGE_WARN_RATIO) {
    return { level: "warn", bytes, limit, percent: Math.round(ratio * 100), title: "Storage getting full", message: `You are using ${mb(bytes)} of about ${mb(limit)} on this device. Before adding a lot more, download a backup (Settings > Backup) or turn on cloud sync.` };
  }
  return { level: "ok", bytes, limit, percent: Math.round(ratio * 100), title: "", message: "" };
}

// #74 (Nov 29 2026): the durable IndexedDB copy has its own limit. Browsers report how much of
// the site's whole allowance is used (navigator.storage.estimate: every store, photos included).
// Warn at the same 75% / 90% marks so a person hears about it before a large save (photos, a big
// import) fails, with the same backup path. Browsers that do not report it get no guess.
const mb = (value) => `${(value / (1024 * 1024)).toFixed(value >= 100 * 1024 * 1024 ? 0 : 1)} MB`;

export function deviceStorageStatus({ usage, quota } = {}) {
  const used = Number(usage);
  const total = Number(quota);
  if (!Number.isFinite(used) || !Number.isFinite(total) || total <= 0 || used < 0) {
    return { level: "ok", bytes: 0, limit: 0, percent: 0, title: "", message: "", source: "device" };
  }
  const ratio = used / total;
  const percent = Math.min(100, Math.round(ratio * 100));
  const left = Math.max(0, total - used);
  if (ratio >= STORAGE_CRITICAL_RATIO) {
    return { level: "critical", bytes: used, limit: total, percent, source: "device", title: "Device storage almost full", message: `This browser has about ${mb(left)} left for Code 3 TCG. The next big save, such as photos or a large import, may not fit. Download a backup now (Settings > Backup) and turn on cloud sync. Removing photos you no longer need frees the most space.` };
  }
  if (ratio >= STORAGE_WARN_RATIO) {
    return { level: "warn", bytes: used, limit: total, percent, source: "device", title: "Device storage getting full", message: `Code 3 TCG is using ${mb(used)} of about ${mb(total)} this browser allows. Before adding many photos or a large import, download a backup (Settings > Backup) or turn on cloud sync.` };
  }
  return { level: "ok", bytes: used, limit: total, percent, title: "", message: "", source: "device" };
}

const LEVEL_RANK = { ok: 0, warn: 1, critical: 2 };

/** The more urgent of two statuses (the quick 5 MB copy and the whole device allowance). */
export function worseStorageStatus(first, second) {
  const a = first || { level: "ok" };
  const b = second || { level: "ok" };
  return (LEVEL_RANK[b.level] || 0) > (LEVEL_RANK[a.level] || 0) ? b : a;
}

/** Reads the browser's estimate; resolves null when the browser does not offer one. */
export async function estimateDeviceStorage(nav = globalThis.navigator) {
  try {
    if (typeof nav?.storage?.estimate !== "function") return null;
    const { usage, quota } = await nav.storage.estimate();
    return { usage, quota };
  } catch {
    return null;
  }
}
