// #72: remembers which cloud-saving notice the person dismissed, per signed-in account, for this
// browser tab (sessionStorage). The key holds the account, the kind of notice, the saved revision
// and the sorted conflict list, so the same unchanged conflict stays quiet after a reload while a
// new revision or a different conflict shows the notice again. Nothing about the records is stored.

const STORAGE_PREFIX = "code3-sync-notice-dismissed:";

export function syncNoticeKey({ ownerId, kind, revision, conflicts } = {}) {
  return JSON.stringify([ownerId ?? null, kind ?? null, revision ?? null, [...(conflicts || [])].map(String).sort()]);
}

function storage(store) {
  if (store) return store;
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

export function readDismissedSyncNotice(ownerId, store) {
  if (!ownerId) return null;
  try {
    return storage(store)?.getItem(STORAGE_PREFIX + ownerId) || null;
  } catch {
    return null;
  }
}

export function rememberDismissedSyncNotice(ownerId, key, store) {
  if (!ownerId || !key) return false;
  try {
    storage(store)?.setItem(STORAGE_PREFIX + ownerId, key);
    return true;
  } catch {
    return false;
  }
}
