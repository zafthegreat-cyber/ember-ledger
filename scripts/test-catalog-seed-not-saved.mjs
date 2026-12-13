// Built-in catalog rows are never saved to a person's local data; rows people
// add or edit still are. Nov 29 2026: 24 bundled sealed rows carry
// "sourceType": "manual_csv", and the old rule saved any /manual/ source, so
// saved data changed while someone only browsed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  LOCAL_CATALOG_SEED_FLAG,
  LOCAL_CATALOG_SEED_SOURCE,
  catalogRowHasLocalEdits,
  editCatalogRow,
  filterPersistableCatalogProducts,
  isLocalCatalogSeedRow,
  markLocalCatalogSeedRows,
  replaceUneditedSeedCopies,
  shouldPersistLocalCatalogProduct,
} from '../src/utils/catalogSeedRows.mjs';

const bundledSealed = JSON.parse(fs.readFileSync(new URL('../src/data/generated/sealedProducts.json', import.meta.url), 'utf8'));
const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const source = (row) => String(row.sourceType || row.source_type || row.source || '');
const isManual = (row) => /manual/.test(source(row));
// The daily data job rewrites the bundled file; if it ever has fewer manual rows,
// two rows shaped like today's keep these checks meaningful.
const fallbackManualRows = ['sealed-test-generic-tin-assorted', 'sealed-test-generic-blister-assorted'].map((id) => ({
  id, catalogType: 'sealed', name: id, productName: id, setName: 'Assorted', lastUpdated: '', marketLastUpdated: '', sourceType: 'manual_csv', source: 'manual_csv',
}));
const sealed = bundledSealed.filter(isManual).length >= 2 ? bundledSealed : [...bundledSealed, ...fallbackManualRows];
const manualSeedRows = sealed.filter(isManual);

// Same keying as mergeCatalogProductLists in App.jsx, enough for these rows.
function merge(...lists) {
  const seen = new Set();
  return lists.flat().filter(Boolean).filter((row) => {
    const key = String(row.id).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

test('built-in rows with a manual source of their own would pass the source rule alone', () => {
  assert.ok(manualSeedRows.length >= 2);
  assert.ok(manualSeedRows.every((row) => shouldPersistLocalCatalogProduct(row)), 'why the tag is needed');
});

test('no built-in row is saved once tagged at load, including the manual_csv ones', () => {
  const tagged = markLocalCatalogSeedRows(sealed);
  assert.equal(tagged.length, sealed.length);
  assert.ok(tagged.every(isLocalCatalogSeedRow));
  assert.deepEqual(filterPersistableCatalogProducts(tagged), []);
  for (const row of markLocalCatalogSeedRows(manualSeedRows)) {
    assert.equal(shouldPersistLocalCatalogProduct(row), false, `${row.id} is not saved`);
  }
});

test('tagging keeps the shared source fields and does not change the bundled rows', () => {
  const input = [{ id: 'own-source', sourceType: 'manual_csv', source: 'manual_csv' }, { id: 'no-source', name: 'Plain row' }];
  const before = JSON.stringify(input);
  const [own, plain] = markLocalCatalogSeedRows(input);
  assert.equal(JSON.stringify(input), before);
  assert.equal(own.sourceType, 'manual_csv');
  assert.equal(own.source, 'manual_csv');
  assert.equal(plain.sourceType, LOCAL_CATALOG_SEED_SOURCE);
  assert.equal(plain.source, LOCAL_CATALOG_SEED_SOURCE);
  assert.equal(own[LOCAL_CATALOG_SEED_FLAG], true);
  assert.deepEqual(markLocalCatalogSeedRows(null), []);
});

test('rows people add are saved by source, as before', () => {
  for (const sourceType of ['manual', 'manual_csv', 'user_custom', 'admin_created', 'approved_user_suggestion', 'phase2_catalog', 'smoke']) {
    assert.equal(shouldPersistLocalCatalogProduct({ id: `own-${sourceType}`, sourceType }), true, sourceType);
  }
  assert.equal(shouldPersistLocalCatalogProduct({ id: 'own-source-only', source: 'manual' }), true);
  for (const sourceType of ['', 'supabase', LOCAL_CATALOG_SEED_SOURCE, 'tcgcsv', 'generated_catalog', 'catalog_recovery', 'official_release', 'pokemon_tcg_api', 'watchlist']) {
    assert.equal(shouldPersistLocalCatalogProduct({ id: `other-${sourceType}`, sourceType }), false, sourceType || '(none)');
  }
});

test('an edit makes a built-in row the person\'s own; a plain copy does not', () => {
  const [seedRow] = markLocalCatalogSeedRows(manualSeedRows);
  // Spreads that only carry the row along (search mapping, price refresh) keep the tag.
  assert.equal(shouldPersistLocalCatalogProduct({ ...seedRow, marketPrice: 12 }), false);
  const edited = editCatalogRow(seedRow, { imageUrl: 'https://example.test/own-photo.jpg', lastUpdated: '2026-11-29T12:00:00.000Z' });
  assert.equal(isLocalCatalogSeedRow(edited), false);
  assert.equal(edited.imageUrl, 'https://example.test/own-photo.jpg');
  assert.equal(edited.sourceType, 'manual_csv');
  assert.equal(shouldPersistLocalCatalogProduct(edited), true);
  assert.equal(isLocalCatalogSeedRow(seedRow), true, 'the built-in row itself is untouched');
  // A tag inside the changes is dropped too.
  assert.equal(isLocalCatalogSeedRow(editCatalogRow({ id: 'x', sourceType: 'manual' }, { [LOCAL_CATALOG_SEED_FLAG]: true })), false);
  // Rows from the TCGCSV feed stay unsaved after an edit, exactly as before this change.
  const [feedRow] = markLocalCatalogSeedRows(sealed.filter((row) => row.sourceType === 'tcgcsv').slice(0, 1));
  assert.equal(shouldPersistLocalCatalogProduct(editCatalogRow(feedRow, { updatedAt: '2026-11-29T12:00:00.000Z' })), false);
});

test('read-only browsing: loading the catalog leaves saved catalog rows unchanged', () => {
  const saved = { catalogProducts: [] };
  const before = JSON.stringify(saved);
  const seeded = markLocalCatalogSeedRows(sealed);
  const state = merge(replaceUneditedSeedCopies(filterPersistableCatalogProducts(saved.catalogProducts), seeded), seeded);
  assert.equal(state.length, sealed.length);
  assert.equal(JSON.stringify({ catalogProducts: filterPersistableCatalogProducts(state) }), before);
});

test('a person\'s own rows survive the catalog load and are still saved', () => {
  const ownRow = { id: 'own-binder', name: 'My binder', sourceType: 'manual', createdAt: '2026-11-01T00:00:00.000Z' };
  const seeded = markLocalCatalogSeedRows(sealed);
  const state = merge(replaceUneditedSeedCopies([ownRow], seeded), seeded);
  assert.equal(state[0], ownRow);
  assert.deepEqual(filterPersistableCatalogProducts(state), [ownRow]);
});

test('copies saved by older versions are dropped once the catalog loads, unless edited', () => {
  // What older versions wrote: plain JSON copies of the manual_csv rows, no tag.
  const legacy = JSON.parse(JSON.stringify(manualSeedRows));
  const editedId = legacy[0].id;
  legacy[0] = { ...legacy[0], imageUrl: 'https://example.test/fixed.jpg', imageLastUpdated: '2026-11-20T10:00:00.000Z', lastUpdated: '2026-11-20T10:00:00.000Z' };
  const ownRow = { id: 'own-row', name: 'Own row', sourceType: 'user_custom' };
  const savedRows = filterPersistableCatalogProducts([...legacy, ownRow]);
  assert.equal(savedRows.length, manualSeedRows.length + 1, 'old copies pass the source rule when read back');

  const seeded = markLocalCatalogSeedRows(sealed);
  const state = merge(replaceUneditedSeedCopies(savedRows, seeded), seeded);
  const kept = filterPersistableCatalogProducts(state);
  assert.deepEqual(kept.map((row) => row.id), [editedId, 'own-row']);
  assert.equal(kept[0].imageUrl, 'https://example.test/fixed.jpg');
  const uneditedId = manualSeedRows[1].id;
  assert.equal(isLocalCatalogSeedRow(state.find((row) => row.id === uneditedId)), true, 'the built-in row takes the old copy\'s place');
  assert.equal(state.filter((row) => row.id === uneditedId).length, 1);
});

test('the old-copy check: same id and source, and no edit time of its own', () => {
  const [seedRow] = markLocalCatalogSeedRows([{ id: 'seed-a', name: 'Seed A', sourceType: 'manual_csv', lastUpdated: '2026-10-01T00:00:00.000Z' }]);
  const copy = { id: 'seed-a', name: 'Seed A', sourceType: 'manual_csv', lastUpdated: '2026-10-01T00:00:00.000Z' };
  assert.equal(replaceUneditedSeedCopies([copy], [seedRow])[0], seedRow);
  // The search mapper copies lastUpdated into imageLastUpdated; that is not an edit.
  const mapped = { ...copy, imageLastUpdated: '2026-10-01T00:00:00.000Z', marketLastUpdated: '', updatedAt: undefined };
  assert.equal(catalogRowHasLocalEdits(mapped, seedRow), false);
  assert.equal(replaceUneditedSeedCopies([mapped], [seedRow])[0], seedRow);
  for (const field of ['updatedAt', 'lastUpdated', 'imageLastUpdated', 'marketLastUpdated', 'lastVerifiedAt', 'createdAt']) {
    const touched = { ...copy, [field]: '2026-11-29T09:00:00.000Z' };
    assert.equal(catalogRowHasLocalEdits(touched, seedRow), true, field);
    assert.equal(replaceUneditedSeedCopies([touched], [seedRow])[0], touched, field);
  }
  const otherSource = { ...copy, sourceType: 'approved_user_suggestion' };
  assert.equal(replaceUneditedSeedCopies([otherSource], [seedRow])[0], otherSource);
  const noSource = { id: 'seed-a', name: 'Seed A' };
  assert.equal(replaceUneditedSeedCopies([noSource], [seedRow])[0], noSource);
  const unknown = { id: 'not-built-in', sourceType: 'manual_csv' };
  const rows = [unknown];
  assert.equal(replaceUneditedSeedCopies(rows, [seedRow]), rows, 'nothing to swap returns the same list');
  assert.deepEqual(replaceUneditedSeedCopies([], [seedRow]), []);
  assert.equal(replaceUneditedSeedCopies([copy], [])[0], copy);
});

test('App.jsx uses the shared rule everywhere a catalog row is loaded, mapped, edited or saved', () => {
  assert.match(app, /from "\.\/utils\/catalogSeedRows\.mjs"/);
  assert.doesNotMatch(app, /\nfunction shouldPersistLocalCatalogProduct\(/, 'one copy of the saving rule');
  assert.match(app, /function normalizeLocalCatalogSeedProducts\(products = \[\]\) \{\s*return markLocalCatalogSeedRows\(products\);/);
  assert.match(app, /mergeCatalogProductLists\(replaceUneditedSeedCopies\(current, seededProducts\), seededProducts\)/);
  assert.match(app, /saved\.catalogProducts\.filter\(shouldPersistLocalCatalogProduct\)/);
  assert.match(app, /catalogProducts: catalogProducts\.filter\(shouldPersistLocalCatalogProduct\)/);
  const mapper = app.slice(app.indexOf('function mapCatalog(row) {'), app.indexOf('\n}\n', app.indexOf('function mapCatalog(row) {')));
  assert.match(mapper, /row\.localCatalogSeed === true \? \{ localCatalogSeed: true \} : \{\}/, 'search mapping keeps the tag');
  // In-place edits go through editCatalogRow so the tag is dropped.
  assert.doesNotMatch(app, /\{ \.\.\.item, \.\.\.nextProduct \}/);
  assert.doesNotMatch(app, /\{ \.\.\.product, \.\.\.submitted, lastUpdated: now \}/);
  assert.doesNotMatch(app, /\{ \.\.\.product, \.\.\.updates, imageLastUpdated:/);
  assert.ok((app.match(/editCatalogRow\(/g) || []).length >= 9, 'every in-place catalog edit uses editCatalogRow');
  // Browser tests can no longer watch saved data for the seed, so the app shell says when it is loaded.
  assert.match(app, /<AppShell className=\{`app app-command-shell[^\n]*data-catalog-seed=\{localCatalogSeedStatus\}/);
});
