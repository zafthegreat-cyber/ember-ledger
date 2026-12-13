// Read-only localStorage size advisory. This is not a measured browser quota.
// UTF-16 text size and quota accounting are not interchangeable across engines.
// navigator.storage.estimate() describes a different storage pool and must not
// be used as localStorage headroom. Never probe capacity by filling storage.
export const LOCAL_STORAGE_ASSUMED_LIMIT = 5 * 1024 * 1024;
export const STORAGE_WARN_RATIO = 0.75;
export const STORAGE_CRITICAL_RATIO = 0.9;

export function estimateLocalStorageBytes(storage) {
  try {
    const target = storage === undefined ? globalThis.localStorage : storage;
    if (!target || typeof target.length !== "number") return null;
    let bytes = 0;
    for (let index = 0; index < target.length; index += 1) {
      const key = target.key(index);
      if (key === null) continue;
      const value = target.getItem(key);
      if (value === null) continue;
      bytes += (key.length + value.length) * 2;
    }
    return bytes;
  } catch {
    return null;
  }
}

// Since Nov 15 (SHOULD 16) every save also goes to IndexedDB, which holds far
// more than 5 MB, and a full quick store no longer loses changes. Where that
// durable store exists the 5 MB figure is not a risk, so no banner is shown;
// the size advisory below stays for the rare browser without IndexedDB.
export function hasDurableStore(scope = globalThis) {
  try { return typeof scope?.indexedDB?.open === "function"; } catch { return false; }
}

export function storageQuotaStatus(storage, advisoryThreshold = LOCAL_STORAGE_ASSUMED_LIMIT, { durableStore = hasDurableStore() } = {}) {
  if (durableStore) return { level: "ok", bytes: estimateLocalStorageBytes(storage), limit: null, percent: null, capacityKnown: false, title: "", message: "" };
  const bytes = estimateLocalStorageBytes(storage);
  const base = { bytes, limit: null, percent: null, capacityKnown: false };
  if (bytes === null) return { ...base, level: "unknown", title: "Storage check unavailable", message: "This app could not read its local storage usage. This does not confirm that saving works or has failed. Open backups and check Cloud saving & recovery before adding more records." };
  const threshold = Number.isFinite(advisoryThreshold) && advisoryThreshold > 0 ? advisoryThreshold : LOCAL_STORAGE_ASSUMED_LIMIT;
  if (bytes >= threshold * STORAGE_WARN_RATIO) {
    const size = (bytes / (1024 * 1024)).toFixed(1);
    const critical = bytes >= threshold * STORAGE_CRITICAL_RATIO;
    return { ...base, level: critical ? "critical" : "warn", title: critical ? "Download a backup now" : "Check your saved-data backup", message: "About " + size + " MiB of local text data is stored on this device. This is a size estimate, not your phone's storage or a measured browser limit. Download a backup and check Cloud saving & recovery for any unsaved changes. Keep the app installed and do not clear its data." };
  }
  return { ...base, level: "ok", title: "", message: "" };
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
