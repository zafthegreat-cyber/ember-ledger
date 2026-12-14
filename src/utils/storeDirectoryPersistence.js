// Directory stores ship with the app (one JSON file per state), so saved Restocks
// data only needs the stores a person added or changed. Saving every directory
// row filled the browser's ~5 MB storage on first visit and made later saves fail.
//
// Directory stores are registered as they load (both as the loader returns them
// and as the Restocks page normalizes them); before saving, any store that is
// exactly a registered directory row is left out. A store that differs in any
// field (status, favorite, notes, admin edits) is kept, and nothing is dropped
// for a state whose directory has not loaded yet.
//
// Dec 13 2026 (speeds): registering keeps the store itself and writes it out as text only
// when a saved store with the same id is compared. Writing out all 2,300 at once held up
// opening Find, and the text was kept in memory. So directory stores must be replaced,
// never edited in place.

const directoryStores = new Map(); // id -> [{ store, text }]; text is filled in on first use

function storeKey(store = {}) {
  return String(store.id ?? store.storeId ?? store.store_id ?? "");
}

function matchesAny(known, store) {
  if (known.some((entry) => entry.store === store)) return true;
  const text = JSON.stringify(store);
  return known.some((entry) => (entry.text ||= JSON.stringify(entry.store)) === text);
}

export function registerDirectoryStores(stores = []) {
  for (const store of stores) {
    const key = storeKey(store);
    if (!key) continue;
    const known = directoryStores.get(key);
    if (!known) directoryStores.set(key, [{ store, text: "" }]);
    else if (!matchesAny(known, store)) known.push({ store, text: "" });
  }
}

export function isUnchangedDirectoryStore(store = {}) {
  const known = directoryStores.get(storeKey(store));
  return Boolean(known && matchesAny(known, store));
}

export function compactSavedStores(stores) {
  if (!Array.isArray(stores) || !directoryStores.size) return stores;
  return stores.filter((store) => !isUnchangedDirectoryStore(store));
}

export function clearDirectoryStoreRegistry() {
  directoryStores.clear();
}
