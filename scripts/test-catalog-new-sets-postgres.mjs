import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

// New sets reach the catalog on their own (supabase/migrations/20261126213000_catalog_new_sets.sql),
// and each single card arrives with its card facts row (20261127040000_catalog_card_details_for_new_cards.sql).
// Japanese sets come from TCGCSV's category 85 and are filed as Japanese (20261127210000_catalog_language.sql,
// 20261127211000_catalog_japanese_cards.sql); the English search view keeps English items only.
// Runs the real migrations in a disposable loopback database and plays TCGCSV's part: the daily
// job asks for the set list, product lists and price files through a stand-in for pg_net, and this
// test answers with small copies of what TCGCSV sends. Needs Postgres on 127.0.0.1:55439 (user
// code3qa, trust), the same one scripts/test-account-sessions-postgres.mjs uses. Creates and
// removes only its own uniquely named database.
const database = `code3_test_catalog_${randomUUID().replaceAll("-", "")}`;
const connection = { host: "127.0.0.1", port: Number(process.env.CODE3_TEST_PG_PORT || 55439), user: process.env.CODE3_TEST_PG_USER || "code3qa", database: "postgres" };
const admin = new pg.Client(connection);
await admin.connect();
await admin.query(`create database ${database}`);
const db = new pg.Client({ ...connection, database });
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const equal = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

// ---- What TCGCSV serves. Real products, trimmed to the fields the catalog reads. ----
const ext = (fields) => Object.entries(fields).map(([name, value]) => ({ name, displayName: name, value }));
const product = (groupId, productId, name, fields = {}) => ({
  productId, name, cleanName: name.replace(/[^A-Za-z0-9 ]/g, ""), groupId, categoryId: 3,
  url: `https://www.tcgplayer.com/product/${productId}`,
  imageUrl: `https://tcgplayer-cdn.tcgplayer.com/product/${productId}_200w.jpg`,
  extendedData: ext(fields),
});
const price = (productId, subTypeName, marketPrice, lowPrice = marketPrice, midPrice = marketPrice, highPrice = marketPrice) =>
  ({ productId, subTypeName, marketPrice, lowPrice, midPrice, highPrice, directLowPrice: null });
const card = (number, rarity, more = {}) => ({ Number: number, Rarity: rarity, "Card Type": "Colorless", HP: "70", Stage: "Basic", ...more });

// Dates are relative to today: a set under a year old is re-read daily, an older one weekly.
const daysAgo = (days) => `${new Date(Date.now() - days * 864e5).toISOString().slice(0, 10)}T00:00:00`;
const PERFECT_ORDER = 24587; // in the catalog already, nothing new
const PITCH_BLACK = 24688; // in the catalog with sealed pre-orders only, filed under the code ME05
const DELTA_REIGN = 24831; // not in the catalog
const MCDONALDS_2026 = 24938; // not in the catalog
const JP_151 = 23599; // Japanese (TCGCSV category 85), not in the catalog
const tcgcsv = {
  // TCGCSV category 85, "Pokemon Japan": English card names, the printed set code, Japanese prices.
  japanGroups: [
    { groupId: JP_151, name: "SV2a: Pokemon Card 151", abbreviation: "SV2a", isSupplemental: false, publishedOn: daysAgo(1000), modifiedOn: "2026-11-20T10:00:00.1", categoryId: 85 },
  ],
  groups: [
    { groupId: PERFECT_ORDER, name: "ME03: Perfect Order", abbreviation: "POR", isSupplemental: false, publishedOn: daysAgo(240), modifiedOn: "2026-11-23T10:00:00.1", categoryId: 3 },
    { groupId: PITCH_BLACK, name: "ME05: Pitch Black", abbreviation: "PBL", isSupplemental: false, publishedOn: daysAgo(130), modifiedOn: "2026-11-20T10:00:00.1", categoryId: 3 },
    { groupId: DELTA_REIGN, name: "ME06: Delta Reign", abbreviation: "DLR", isSupplemental: false, publishedOn: daysAgo(20), modifiedOn: "2026-11-11T10:00:00.1", categoryId: 3 },
    { groupId: MCDONALDS_2026, name: "McDonald's Promos 2026", abbreviation: "M26", isSupplemental: true, publishedOn: daysAgo(-30), modifiedOn: "2026-11-18T10:00:00.1", categoryId: 3 },
  ],
  products: {
    [PERFECT_ORDER]: [
      product(PERFECT_ORDER, 684397, "Spinarak (renamed by the source)", card("001/088", "Common")),
      product(PERFECT_ORDER, 684398, "Ariados", card("002/088", "Uncommon", { HP: "110", Stage: "Stage 1" })),
    ],
    [PITCH_BLACK]: [
      product(PITCH_BLACK, 700001, "Pitch Black Booster Bundle", { UPC: "196214120001" }),
      product(PITCH_BLACK, 704814, "Maschiff", card("057/084", "Common")),
      product(PITCH_BLACK, 704900, "Pitch Black 3-Pack Blister [Binacle]"),
      product(PITCH_BLACK, 704901, "Code Card - Pitch Black Booster Pack", { Rarity: "Code Card" }),
      product(PITCH_BLACK, 704902, "Pitch Black Booster Box Case"),
      product(PITCH_BLACK, 704903, "Pitch Black Booster Box", { UPC: "196214129999" }),
      product(PITCH_BLACK, 704904, "Pitch Black Pokemon Center Elite Trainer Box"),
    ],
    [DELTA_REIGN]: [
      // Names that hold "tin" and "box": single cards all the same.
      product(DELTA_REIGN, 726500, "Giratina", card("061/103", "Rare")),
      product(DELTA_REIGN, 726501, "Mantine", card("029/103", "Uncommon")),
      product(DELTA_REIGN, 726566, "Azurill - 115/103", card("115/103", "Illustration Rare")),
      // No rarity worth the name and no number, but card stats: still a card.
      product(DELTA_REIGN, 726600, "Secret Box - 2026 (Championship Deck)", { Rarity: "None", "Card Type": "Trainer" }),
      product(DELTA_REIGN, 726601, "Delta Reign Mini Tin [Azurill]"),
      // Listed with no price row at all.
      product(DELTA_REIGN, 726602, "Delta Reign Elite Trainer Box"),
    ],
    [MCDONALDS_2026]: [product(MCDONALDS_2026, 730004, "Pikachu", card("004/015", "Promo"))],
    [JP_151]: [
      { ...product(JP_151, 566370, "Pikachu - 025/165", card("025/165", "Common", { "Card Type": "Lightning", HP: "60" })), categoryId: 85 },
      { ...product(JP_151, 566371, "Pikachu - 025/165 (Master Ball Pattern)", card("025/165", "Common", { "Card Type": "Lightning", HP: "60" })), categoryId: 85 },
      { ...product(JP_151, 513001, "Pokemon Card 151 Booster Box"), categoryId: 85 },
    ],
  },
  prices: {
    [PERFECT_ORDER]: [price(684397, "Normal", 0.08), price(684397, "Reverse Holofoil", 0.18)],
    [PITCH_BLACK]: [
      price(700001, "Normal", 31.5), price(704814, "Normal", 0.07, 0.01, 0.1, 5), price(704814, "Reverse Holofoil", 0.21),
      price(704900, "Normal", 14.25), price(704901, "Normal", 0.05), price(704902, "Normal", null), price(704903, "Normal", 160),
      price(704904, "Normal", 95),
    ],
    [DELTA_REIGN]: [
      price(726500, "Holofoil", 1.4), price(726500, "Reverse Holofoil", 1.9), price(726501, "Normal", 0.1),
      price(726566, "Holofoil", 12), price(726600, "Normal", 0.5), price(726601, "Normal", 11),
    ],
    [MCDONALDS_2026]: [price(730004, "Holofoil", 1.25)],
    // A second printing on the first Pikachu so both printing steps run for a Japanese card.
    [JP_151]: [price(566370, "Normal", 0.24), price(566370, "Holofoil", 1.1), price(566371, "Holofoil", 6.5), price(513001, "Normal", 95)],
  },
};

// Other games' set lists, by TCGCSV category (filled in further down, where the game step starts).
tcgcsv.otherGroups = {};
const setList = (category) => category === "3" ? tcgcsv.groups : category === "85" ? tcgcsv.japanGroups : tcgcsv.otherGroups[category] || null;
const categoryOf = (groupId) => {
  for (const category of ["3", "85", ...Object.keys(tcgcsv.otherGroups)]) {
    if (setList(category).some((group) => group.groupId === Number(groupId))) return category;
  }
  return null;
};

// Answers every request the job has made and not yet had an answer to.
const requested = [];
async function serve() {
  const { rows } = await db.query("select r.id, r.url from net.requests r where not exists (select 1 from net._http_response h where h.id = r.id) order by r.id");
  for (const row of rows) {
    requested.push(row.url);
    const groups = /\/tcgplayer\/(\d+)\/groups$/.exec(row.url);
    const match = /\/tcgplayer\/(\d+)\/(\d+)\/(products|prices)$/.exec(row.url);
    // A set is served under its own category only: asking category 3 for a Japanese set is a 404.
    const results = groups ? setList(groups[1])
      : match && categoryOf(match[2]) === match[1] ? tcgcsv[match[3]][match[2]] : null;
    if (!results) {
      await db.query("insert into net._http_response(id, status_code, content) values($1, 404, 'not found')", [row.id]);
    } else {
      await db.query("insert into net._http_response(id, status_code, content) values($1, 200, $2)",
        [row.id, JSON.stringify({ success: true, errors: [], totalItems: results.length, results })]);
    }
  }
  return rows.length;
}
// One daily run from start to finish: a tick of the every-minute job, then TCGCSV's answers.
async function run(startSql) {
  const runId = (await db.query(`select ${startSql} as id`)).rows[0].id;
  for (let tick = 0; tick < 40; tick++) {
    await db.query("select * from public.catalog_price_apply()");
    const finished = (await db.query("select finished_at from public.catalog_price_refresh_runs where id = $1", [runId])).rows[0].finished_at;
    if (finished) return (await db.query("select * from public.catalog_price_refresh_runs where id = $1", [runId])).rows[0];
    await serve();
  }
  const queue = (await db.query("select source, group_id, attempts, request_id, done_at is not null as done, error from public.catalog_price_refresh_queue where run_id = $1 order by source, group_id", [runId])).rows;
  assert.fail(`run ${runId} did not finish: ${JSON.stringify(queue)}`);
}
const one = async (sql, parameters) => (await db.query(sql, parameters)).rows[0];
const all = async (sql, parameters) => (await db.query(sql, parameters)).rows;
const item = (productId) => one(`
  select pc.*, m.id as master_id, m.catalog_item_type, m.set_code as master_set_code, m.product_type as master_product_type,
    m.card_number as master_card_number, m.name as master_name, ms.recommended_market_value
  from public.product_catalog pc
  left join public.master_catalog_items m on m.legacy_product_catalog_id = pc.id
  left join public.master_market_summaries ms on ms.catalog_item_id = m.id
  where pc.market_source = 'TCGCSV' and pc.external_product_id = $1`, [String(productId)]);

try {
  await db.connect();
  // The tables the catalog job writes, with the columns, defaults and unique rules it relies on.
  await db.query(`
    do $$ begin create role anon; exception when duplicate_object then null; end $$;
    do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
    do $$ begin create role service_role; exception when duplicate_object then null; end $$;
    create schema extensions;
    create schema cron;
    create function cron.schedule(text, text, text) returns bigint language sql as 'select 1::bigint';
    create schema net;
    create sequence net.request_ids;
    create table net.requests(id bigint primary key, url text not null);
    create table net._http_response(id bigint primary key, status_code integer, content text, error_msg text, timed_out boolean default false);
    create function net.http_get(url text, timeout_milliseconds integer default 5000) returns bigint language plpgsql as $$
      declare v_id bigint := nextval('net.request_ids');
      begin insert into net.requests values (v_id, url); return v_id; end $$;

    create table public.product_catalog(
      id uuid primary key default gen_random_uuid(), user_id uuid not null, name text not null, category text default 'Pokemon',
      set_name text, product_type text, barcode text, market_source text default 'Manual', external_product_id text,
      tcgplayer_product_id text, market_url text, image_url text, market_price numeric default 0, low_price numeric default 0,
      mid_price numeric default 0, high_price numeric default 0, last_price_checked timestamptz, created_at timestamptz default now(),
      updated_at timestamptz default now(), msrp_price numeric default 0, set_code text default '', expansion text default '',
      product_line text default '', pack_count numeric default 0, source_group_id integer, source_group_name text, price_subtype text,
      is_sealed boolean default false, card_number text, rarity text, raw_source jsonb, card_number_sort integer,
      card_number_prefix text, card_number_suffix text, printed_total integer,
      product_kind text not null default 'unknown' check (product_kind in ('single_card','sealed_product','code_card','accessory','bundle','promo','unknown')),
      sealed_product_type text check (sealed_product_type is null or sealed_product_type in ('elite_trainer_box','pokemon_center_elite_trainer_box','booster_pack','sleeved_booster_pack','booster_bundle','booster_display_box','build_and_battle_box','build_and_battle_stadium','collection_box','premium_collection','poster_collection','tin','mini_tin','blister_pack','league_battle_deck','battle_deck','starter_deck','other')),
      region text not null default 'US', language text not null default 'English',
      is_pokemon_center_exclusive boolean not null default false, contents jsonb not null default '{}');
    create unique index on public.product_catalog(market_source, external_product_id);
    create index on public.product_catalog(tcgplayer_product_id);
    create table public.master_catalog_items(
      id uuid primary key default gen_random_uuid(), legacy_product_catalog_id uuid unique references public.product_catalog(id),
      catalog_item_type text not null check (catalog_item_type in ('card','sealed','slab','accessory')), name text not null,
      set_name text, set_code text, product_type text, product_line text, card_number text, rarity text, image_url text, msrp numeric,
      tcgplayer_product_id text, external_links jsonb not null default '{}', last_verified_at timestamptz,
      data_confidence_score numeric not null default 0.5, source text not null default 'legacy_product_catalog',
      raw_source jsonb not null default '{}', created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
      product_name text, series text, duplicate_of uuid, archived_at timestamptz);
    create table public.master_catalog_identifiers(
      id uuid primary key default gen_random_uuid(), catalog_item_id uuid not null references public.master_catalog_items(id),
      identifier_type text not null check (identifier_type in ('UPC','EAN','GTIN','SKU','RETAILER_SKU','TCGPLAYER_PRODUCT_ID','TCGPLAYER_SKU_ID','CARD_NUMBER','SET_CODE','OTHER')),
      identifier_value text not null, retailer text, source text, source_url text,
      status text not null default 'source_imported', confidence_score numeric);
    create unique index on public.master_catalog_identifiers(catalog_item_id, identifier_type, lower(identifier_value), coalesce(retailer, ''));
    create table public.master_catalog_variants(
      id uuid primary key default gen_random_uuid(), catalog_item_id uuid not null references public.master_catalog_items(id),
      variant_type text not null default 'standard' check (variant_type in ('normal','holo','reverse_holo','first_edition','unlimited','sealed','standard','other')),
      variant_name text not null, finish text, printing text, language text not null default 'English',
      condition_name text not null default '', is_default boolean not null default false, external_ids jsonb not null default '{}',
      market_price numeric, display_order integer not null default 0, updated_at timestamptz not null default now(),
      unique (catalog_item_id, variant_name, language, condition_name));
    create table public.master_market_price_sources(
      id uuid primary key default gen_random_uuid(), catalog_item_id uuid not null references public.master_catalog_items(id),
      source text not null, source_item_id text, source_group_id integer, price_type text, market_price numeric, low_price numeric,
      mid_price numeric, high_price numeric, currency text not null default 'USD', source_url text, last_updated_at timestamptz,
      confidence_score numeric not null default 0.5, status text not null default 'cached', raw_payload jsonb not null default '{}',
      created_at timestamptz not null default now());
    create table public.master_market_summaries(
      id uuid primary key default gen_random_uuid(), catalog_item_id uuid not null unique references public.master_catalog_items(id),
      recommended_market_value numeric, msrp numeric, price_confidence text not null default 'unknown',
      source_count integer not null default 0, sample_size integer, last_updated_at timestamptz, computed_at timestamptz not null default now());
    create table public.product_market_price_current(
      id uuid primary key default gen_random_uuid(), catalog_product_id uuid references public.product_catalog(id),
      source text not null default 'TCGCSV', source_product_id text not null, source_group_id integer,
      price_subtype text not null default 'Default', low_price numeric, mid_price numeric, high_price numeric, market_price numeric,
      direct_low_price numeric, currency text not null default 'USD', raw_source jsonb, checked_at timestamptz not null default now(),
      created_at timestamptz default now(), updated_at timestamptz default now(), unique (source, source_product_id, price_subtype));
    create table public.product_identifiers(
      id uuid primary key default gen_random_uuid(), catalog_product_id uuid not null references public.product_catalog(id),
      identifier_type text not null check (identifier_type in ('UPC','EAN','GTIN','RETAILER_SKU','TCGPLAYER_PRODUCT_ID','TCGPLAYER_SKU_ID','POKEMONTCG_IO_ID','OTHER')),
      identifier_value text not null, source text, source_url text,
      confidence text not null default 'unverified', status text not null default 'needs_review', unique (identifier_type, identifier_value));
    create table public.catalog_product_variants(
      id uuid primary key default gen_random_uuid(), catalog_product_id uuid not null references public.product_catalog(id),
      variant_name text not null, printing text, finish text, language text not null default 'English', condition_name text,
      is_default boolean not null default false, unique (catalog_product_id, variant_name, language, condition_name));
    create table public.tcg_card_details(
      catalog_product_id uuid primary key references public.product_catalog(id) on delete cascade, card_name text not null,
      supertype text, subtypes text[], stage text, evolves_from text, hp integer, types text[],
      abilities jsonb not null default '[]', attacks jsonb not null default '[]', weaknesses jsonb not null default '[]',
      resistances jsonb not null default '[]', retreat_cost text[], converted_retreat_cost integer, card_number text,
      printed_total integer, rarity text, artist text, flavor_text text, regulation_mark text, legalities jsonb not null default '{}',
      national_pokedex_numbers integer[], raw_source jsonb not null default '{}',
      created_at timestamptz not null default now(), updated_at timestamptz not null default now());
    -- What the search view (20261127210000) reads besides the columns above.
    alter table public.master_catalog_items add column upc text, add column sku text, add column retailer_skus jsonb not null default '{}',
      add column contents jsonb not null default '{}', add column related_cards jsonb not null default '[]', add column release_date date,
      add column admin_review_status text, add column is_verified boolean not null default false, add column source_url text;
    alter table public.master_catalog_identifiers add column created_at timestamptz not null default now();
    alter table public.master_market_price_sources add column variant_id uuid, add column sold_average numeric, add column sample_size integer,
      add column updated_at timestamptz not null default now();
  `);
  for (const file of [
    "20261125090000_catalog_price_refresh.sql",
    "20261125093000_catalog_price_refresh_pokemontcg.sql",
    "20261126090000_catalog_single_cards_not_sealed.sql",
    "20261126213000_catalog_new_sets.sql",
    // Later changes edit the same functions in place; the new-set path must hold with them applied.
    "20261127010000_catalog_add_missing_printings.sql",
    "20261127020000_catalog_default_printings_named.sql",
    "20261127030000_catalog_price_pokemontcg_only_unmatched.sql",
    // Single cards the job adds get their card facts row (tcg_card_details).
    "20261127040000_catalog_card_details_for_new_cards.sql",
    // Each item's language, the search views, and the Japanese sets.
    "20261127210000_catalog_language.sql",
    "20261127211000_catalog_japanese_cards.sql",
  ]) {
    await db.query(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
  }

  // ---- The single-card rule: what the product carries decides, never its name. ----
  const isCard = async (fields) => (await one("select public.catalog_tcgcsv_is_card(public.catalog_tcgcsv_extended_data($1::jsonb)) as v", [JSON.stringify({ extendedData: ext(fields) })])).v;
  equal(await isCard({ Number: "061/103", Rarity: "Rare" }), true, "a rarity and a number make a card");
  equal(await isCard({ Rarity: "None", "Card Type": "Trainer" }), true, "card stats make a card when the rarity says nothing");
  equal(await isCard({ Rarity: "None", Number: "007" }), true, "a numbered energy with no rarity is a card");
  equal(await isCard({ Rarity: "Code Card" }), false, "a code card is not a single card");
  equal(await isCard({ UPC: "196214120001" }), false, "a barcode alone is a sealed product");
  equal(await isCard({}), false, "nothing to go on: not a single card");
  const sealedType = async (name) => (await one("select public.catalog_tcgcsv_sealed_type($1) as v", [name])).v;
  equal(await sealedType("Pitch Black Pokémon Center Elite Trainer Box"), "pokemon_center_elite_trainer_box");
  equal(await sealedType("Delta Reign Mini Tin [Azurill]"), "mini_tin");
  equal(await sealedType("Code Card - Pitch Black Booster Box"), "other", "a code card is not the box it came from");
  equal(await sealedType("Chaos Rising Build & Battle Stadium"), "build_and_battle_stadium");
  const packs = async (name) => (await one("select public.catalog_tcgcsv_pack_count($1, public.catalog_tcgcsv_sealed_type($1)) as v", [name])).v;
  equal([await packs("Pitch Black Booster Box"), await packs("Pitch Black Booster Box Case"), await packs("Pitch Black 3-Pack Blister [Binacle]"),
    await packs("Scarlet & Violet 151 Booster Bundle"), await packs("Code Card - Pitch Black Booster Pack"), await packs("Delta Reign Mini Tin")],
    [36, 0, 3, 6, 0, 0], "pack counts come from the name or the kind, and stay 0 when neither settles it");

  // ---- The catalog as the one-time import left it. ----
  const owner = randomUUID();
  const seed = async (row, masterType, variants = []) => {
    const pc = await one(`insert into public.product_catalog(user_id, name, set_name, product_type, market_source, external_product_id,
        tcgplayer_product_id, market_price, set_code, source_group_id, source_group_name, price_subtype, is_sealed, card_number, rarity, product_kind, raw_source)
      values($1,$2,$3,$4,'TCGCSV',$5,$5,$6,$7,$8,$3,$9,$10,$11,$12,$13,$14) returning id`,
      [owner, row.name, row.setName, masterType === "card" ? "Card" : "Sealed Product", String(row.productId), row.marketPrice ?? null,
        row.setCode, row.groupId, row.subtype ?? null, masterType !== "card", row.number ?? null, row.rarity ?? null,
        masterType === "card" ? "single_card" : "sealed_product", row.rawSource ? JSON.stringify(row.rawSource) : null]);
    const master = await one(`insert into public.master_catalog_items(legacy_product_catalog_id, catalog_item_type, name, set_name, set_code, card_number, rarity, tcgplayer_product_id, source)
      values($1,$2,$3,$4,$5,$6,$7,$8,'TCGCSV') returning id`, [pc.id, masterType, row.name, row.setName, row.setCode, row.number ?? null, row.rarity ?? null, String(row.productId)]);
    await db.query("insert into public.master_catalog_identifiers(catalog_item_id, identifier_type, identifier_value, source) values($1,'SET_CODE',$2,'legacy_product_catalog')", [master.id, row.setCode]);
    for (const name of variants) {
      await db.query("insert into public.catalog_product_variants(catalog_product_id, variant_name, condition_name, is_default) values($1,$2,'',true)", [pc.id, name]);
      await db.query("insert into public.master_catalog_variants(catalog_item_id, variant_name, is_default) values($1,$2,true)", [master.id, name]);
    }
    return pc.id;
  };
  // The source record the first import kept on each row, in the shape the job gives new rows.
  const sourceRecord = (groupId, productId, name, fields) => {
    const source = product(groupId, productId, name, fields);
    return { group: tcgcsv.groups.find((group) => group.groupId === groupId), product: source, extendedData: Object.fromEntries(Object.entries(fields).map(([key, value]) => [key.toLowerCase().replace(/[^a-z0-9]+/g, "_"), value])) };
  };
  // Spinarak: an older card that has its source record and no card facts row. It stays that way.
  await seed({ productId: 684397, name: "Spinarak", setName: "ME03: Perfect Order", setCode: "POR", groupId: PERFECT_ORDER, subtype: "Normal", number: "001/088", rarity: "Common", marketPrice: 0.09,
    rawSource: sourceRecord(PERFECT_ORDER, 684397, "Spinarak", card("001/088", "Common")) }, "card", ["Normal"]);
  // Ariados: an older card that has a card facts row already. The job never rewrites it.
  const ariadosId = await seed({ productId: 684398, name: "Ariados", setName: "ME03: Perfect Order", setCode: "POR", groupId: PERFECT_ORDER, subtype: "Normal", number: "002/088", rarity: "Uncommon", marketPrice: 0.12,
    rawSource: sourceRecord(PERFECT_ORDER, 684398, "Ariados", card("002/088", "Uncommon")) }, "card", ["Normal"]);
  await db.query("insert into public.tcg_card_details(catalog_product_id, card_name, hp, rarity, raw_source, created_at, updated_at) values($1,'Ariados (first import)',110,'Uncommon',$2,'2026-05-10T12:00:00Z','2026-05-10T12:00:00Z')",
    [ariadosId, JSON.stringify({ group: { publishedOn: "2026-03-27T00:00:00" }, kept: "as the first import wrote it" })]);
  const factsRow = async (productId) => one(`select to_jsonb(d) as row from public.tcg_card_details d join public.product_catalog pc on pc.id = d.catalog_product_id
    where pc.market_source = 'TCGCSV' and pc.external_product_id = $1`, [String(productId)]).then((found) => found?.row);
  const ariadosFacts = await factsRow(684398);
  equal([ariadosFacts.card_name, ariadosFacts.hp, await factsRow(684397)], ["Ariados (first import)", 110, undefined], "before any run: one older card has card facts, one has none");
  await seed({ productId: 700001, name: "Pitch Black Booster Bundle", setName: "ME05: Pitch Black", setCode: "ME05", groupId: PITCH_BLACK, subtype: "Normal", marketPrice: 30 }, "sealed", ["Normal"]);

  // ---- Run 1: a check for new sets only (no price refresh for sets already in the catalog). ----
  const first = await run("public.catalog_price_refresh(0, false)");
  equal(first.sets_added, 3, "Delta Reign, McDonald's Promos 2026 and the Japanese 151 are new to the catalog");
  equal(first.products_added, 16, "every product the catalog lacked was added");
  equal(first.groups_failed, 0);
  equal(requested.slice(0, 2).sort(), ["https://tcgcsv.com/tcgplayer/3/groups", "https://tcgcsv.com/tcgplayer/85/groups"], "the run reads both of TCGCSV's set lists first");
  for (const groupId of [PERFECT_ORDER, PITCH_BLACK, DELTA_REIGN, MCDONALDS_2026]) {
    ok(requested.includes(`https://tcgcsv.com/tcgplayer/3/${groupId}/products`), `product list read for set ${groupId}`);
  }
  ok(!requested.includes(`https://tcgcsv.com/tcgplayer/3/${PERFECT_ORDER}/prices`), "a set with nothing new is not re-priced by a new-sets check");
  equal((await one("select count(*)::int n from public.catalog_tcgcsv_groups")).n, 5, "the set lists are recorded");
  equal(await all("select category_id, count(*)::int n from public.catalog_tcgcsv_groups group by 1 order by 1"), [{ category_id: 3, n: 4 }, { category_id: 85, n: 1 }], "each set knows its category");
  ok(requested.includes(`https://tcgcsv.com/tcgplayer/85/${JP_151}/products`) && requested.includes(`https://tcgcsv.com/tcgplayer/85/${JP_151}/prices`), "a Japanese set is read from category 85");
  ok(!requested.some((url) => url.includes(`/tcgplayer/3/${JP_151}/`)), "and never asked for under the English category");

  // Japanese: each row says so, in both catalogs and on every printing. English rows say English.
  const jpPikachu = await item(566370);
  const masterLanguage = async (productId) => (await one("select m.language from public.master_catalog_items m join public.product_catalog pc on pc.id = m.legacy_product_catalog_id where pc.external_product_id = $1", [String(productId)])).language;
  equal([jpPikachu.language, await masterLanguage(566370), jpPikachu.set_code, jpPikachu.set_name, jpPikachu.card_number, jpPikachu.catalog_item_type, jpPikachu.price_subtype, Number(jpPikachu.market_price), Number(jpPikachu.recommended_market_value)],
    ["Japanese", "Japanese", "SV2a", "SV2a: Pokemon Card 151", "025/165", "card", "Normal", 0.24, 0.24], "a Japanese card is filed as Japanese, with its set code, number and price");
  equal(await all("select variant_name, language from public.catalog_product_variants where catalog_product_id = $1 order by 1", [jpPikachu.id]),
    [{ variant_name: "Holofoil", language: "Japanese" }, { variant_name: "Normal", language: "Japanese" }], "its printings say Japanese");
  equal(await all("select variant_name, language from public.master_catalog_variants where catalog_item_id = $1 order by 1", [jpPikachu.master_id]),
    [{ variant_name: "Holofoil", language: "Japanese" }, { variant_name: "Normal", language: "Japanese" }], "in the master catalog too (the second printing by catalog_add_missing_printings)");
  const jpBox = await item(513001);
  equal([jpBox.language, await masterLanguage(513001), jpBox.catalog_item_type, jpBox.sealed_product_type, Number(jpBox.market_price)], ["Japanese", "Japanese", "sealed", "booster_display_box", 95], "a Japanese booster box is a Japanese sealed product");
  equal([(await item(566371)).language, Number((await item(566371)).market_price)], ["Japanese", 6.5]);
  equal((await factsRow(566370)).raw_source.product.extendedData.find((entry) => entry.name === "HP").value, "60", "a Japanese card has its card facts");
  equal(await all(`select distinct pc.language as a, m.language as b,
        (select string_agg(distinct v.language, ',') from public.master_catalog_variants v where v.catalog_item_id = m.id) as c,
        (select string_agg(distinct v.language, ',') from public.catalog_product_variants v where v.catalog_product_id = pc.id) as d
      from public.product_catalog pc join public.master_catalog_items m on m.legacy_product_catalog_id = pc.id
      where pc.source_group_id is distinct from $1 and exists (select 1 from public.master_catalog_variants v where v.catalog_item_id = m.id)`, [JP_151]),
    [{ a: "English", b: "English", c: "English", d: "English" }], "every English row and printing still says English");

  // Search: new builds read every language; the view older builds read shows English items only.
  equal(await all("select language, count(*)::int n from public.catalog_search_all_languages group by 1 order by 1"),
    [{ language: "English", n: 16 }, { language: "Japanese", n: 3 }], "the all-languages view has both");
  equal(await all("select language, count(*)::int n from public.catalog_search_lightweight group by 1"), [{ language: "English", n: 16 }], "the older view has the same English rows and nothing else");
  equal((await one("select market_price::float8 as p from public.catalog_search_all_languages where tcgplayer_product_id = '566370'")).p, 0.24, "with its price");
  const columns = async (view) => (await all("select column_name from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position", [view])).map((row) => row.column_name);
  equal(await columns("catalog_search_lightweight"), await columns("catalog_search_all_languages"), "both views have the same columns");
  equal((await columns("catalog_search_all_languages")).at(-1), "language", "language comes last, after the columns older builds know");

  // A new set: its cards arrive as cards, with set code, number, rarity, printings and prices.
  const pikachu = await item(730004);
  equal([pikachu.set_code, pikachu.set_name, pikachu.card_number, pikachu.card_number_sort, pikachu.printed_total, pikachu.rarity, pikachu.source_group_id],
    ["M26", "McDonald's Promos 2026", "004/015", 4, 15, "Promo", MCDONALDS_2026]);
  equal([pikachu.is_sealed, pikachu.product_type, pikachu.product_kind, pikachu.catalog_item_type, pikachu.master_set_code, pikachu.master_card_number],
    [false, "Card", "single_card", "card", "M26", "004/015"]);
  equal([pikachu.user_id, pikachu.price_subtype, Number(pikachu.market_price), Number(pikachu.recommended_market_value)], [owner, "Holofoil", 1.25, 1.25],
    "the new card is owned like the rest of the catalog and priced from the same run");
  equal(pikachu.raw_source.group.abbreviation, "M26", "the source record is kept");
  equal(pikachu.raw_source.extendedData.card_type, "Colorless");

  // Card facts (20261127040000): a single card the job adds gets its tcg_card_details row in the
  // same step, holding what the card scanner reads: the set's release date and the printed stats.
  const releaseDate = (groupId) => tcgcsv.groups.find((group) => group.groupId === groupId).publishedOn;
  const pikachuFacts = await factsRow(730004);
  ok(pikachuFacts, "a card the job adds has a card facts row");
  equal([pikachuFacts.card_name, pikachuFacts.raw_source.group.publishedOn, pikachuFacts.raw_source.product.extendedData.find((entry) => entry.name === "HP").value],
    ["Pikachu", releaseDate(MCDONALDS_2026), "70"], "a new card's facts row carries group.publishedOn and product.extendedData");
  equal(pikachuFacts.raw_source, pikachu.raw_source, "the source record is copied whole");
  equal([pikachuFacts.hp, pikachuFacts.rarity, pikachuFacts.subtypes, pikachuFacts.attacks, pikachuFacts.legalities], [null, null, null, [], {}],
    "the other columns are filled the way the first import filled them for TCGCSV cards");

  // Giratina, Mantine and a trainer called Secret Box are cards, whatever their names hold.
  for (const [productId, number] of [[726500, "061/103"], [726501, "029/103"], [726566, "115/103"], [726600, null]]) {
    const row = await item(productId);
    equal([row.is_sealed, row.product_type, row.product_kind, row.sealed_product_type, row.catalog_item_type, row.card_number, Number(row.pack_count)],
      [false, "Card", "single_card", null, "card", number, 0], `${row.name} is a single card`);
    equal((await factsRow(productId)).raw_source.group.publishedOn, releaseDate(DELTA_REIGN), `${row.name} has its card facts`);
  }
  equal((await item(726566)).printed_total, 103);
  const tin = await item(726601);
  equal([tin.is_sealed, tin.product_type, tin.product_kind, tin.sealed_product_type, tin.catalog_item_type, tin.card_number], [true, "Sealed Product", "sealed_product", "mini_tin", "sealed", null]);

  // Printings: every printing TCGplayer sells, in both tables, the item's own marked as the default
  // (the master catalog gets the others from catalog_add_missing_printings, 20261127010000).
  const maschiff = await item(704814);
  equal([maschiff.set_code, maschiff.card_number, maschiff.price_subtype, Number(maschiff.market_price), Number(maschiff.low_price), Number(maschiff.high_price)],
    ["PBL", "057/084", "Normal", 0.07, 0.01, 5]);
  equal(await all("select variant_name, finish, is_default from public.catalog_product_variants where catalog_product_id = $1 order by variant_name", [maschiff.id]),
    [{ variant_name: "Normal", finish: "Normal", is_default: true }, { variant_name: "Reverse Holofoil", finish: "Reverse Holofoil", is_default: false }]);
  equal(await all("select variant_name, variant_type, is_default, market_price::float8 as market_price from public.master_catalog_variants where catalog_item_id = $1 order by variant_name", [maschiff.master_id]),
    [{ variant_name: "Normal", variant_type: "standard", is_default: true, market_price: 0.07 },
      { variant_name: "Reverse Holofoil", variant_type: "reverse_holo", is_default: false, market_price: 0.21 }]);
  equal((await all("select price_subtype, market_price::float8 as market_price from public.product_market_price_current where catalog_product_id = $1 order by price_subtype", [maschiff.id])),
    [{ price_subtype: "Normal", market_price: 0.07 }, { price_subtype: "Reverse Holofoil", market_price: 0.21 }], "each printing has a current price");
  equal((await all("select price_type, confidence_score::float8 as confidence_score from public.master_market_price_sources where catalog_item_id = $1 order by price_type", [maschiff.master_id])),
    [{ price_type: "Normal", confidence_score: 0.9 }, { price_type: "Reverse Holofoil", confidence_score: 0.8 }]);
  equal((await all("select identifier_type, identifier_value from public.master_catalog_identifiers where catalog_item_id = $1 order by identifier_type", [maschiff.master_id])),
    [{ identifier_type: "CARD_NUMBER", identifier_value: "057/084" }, { identifier_type: "SET_CODE", identifier_value: "PBL" }, { identifier_type: "TCGPLAYER_PRODUCT_ID", identifier_value: "704814" }]);
  equal((await all("select identifier_type, identifier_value, confidence from public.product_identifiers where catalog_product_id = $1", [maschiff.id])),
    [{ identifier_type: "TCGPLAYER_PRODUCT_ID", identifier_value: "704814", confidence: "imported" }]);
  const giratina = await item(726500);
  equal([giratina.price_subtype, (await one("select variant_type from public.master_catalog_variants where catalog_item_id = $1 and is_default", [giratina.master_id])).variant_type], ["Holofoil", "holo"]);

  // Sealed products of a set that was already there.
  const box = await item(704903);
  equal([box.is_sealed, box.sealed_product_type, Number(box.pack_count), box.contents, box.barcode, box.catalog_item_type],
    [true, "booster_display_box", 36, { pack_count_source: "sealed_product_type_default", pack_count_confidence: "unverified_default" }, "196214129999", "sealed"]);
  ok((await one("select 1 as found from public.master_catalog_identifiers where catalog_item_id = $1 and identifier_type = 'UPC' and identifier_value = '196214129999'", [box.master_id]))?.found, "a barcode is searchable");
  const blister = await item(704900);
  equal([blister.sealed_product_type, Number(blister.pack_count), blister.contents.pack_count_source], ["blister_pack", 3, "name"]);
  const pcEtb = await item(704904);
  equal([pcEtb.sealed_product_type, pcEtb.is_pokemon_center_exclusive, Number(pcEtb.pack_count)], ["pokemon_center_elite_trainer_box", true, 11]);
  const codeCard = await item(704901);
  equal([codeCard.is_sealed, codeCard.sealed_product_type, Number(codeCard.pack_count), codeCard.rarity, codeCard.catalog_item_type], [true, "other", 0, "Code Card", "sealed"]);
  const boxCase = await item(704902);
  equal([Number(boxCase.pack_count), boxCase.market_price, boxCase.price_subtype], [0, null, null], "listed with a price row but no price yet: no price is invented");
  const unpriced = await item(726602);
  equal([unpriced.market_price, unpriced.price_subtype, unpriced.sealed_product_type, (await one("select count(*)::int n from public.product_market_price_current where catalog_product_id = $1", [unpriced.id])).n],
    [null, null, "elite_trainer_box", 0], "a product with no price row is in the catalog, unpriced");

  // Card facts go to single cards only: the six cards this run added, next to the one row that was there.
  equal((await all("select pc.name from public.tcg_card_details d join public.product_catalog pc on pc.id = d.catalog_product_id")).map((row) => row.name).sort(),
    ["Ariados", "Azurill - 115/103", "Giratina", "Mantine", "Maschiff", "Pikachu", "Pikachu - 025/165", "Pikachu - 025/165 (Master Ball Pattern)", "Secret Box - 2026 (Championship Deck)"],
    "no card facts row for a sealed product or a code card, and none for the older card that had none");

  // The set's code changed (ME05 -> PBL): the items already there follow, and are otherwise untouched.
  const bundle = await item(700001);
  equal([bundle.set_code, bundle.master_set_code, bundle.name, bundle.barcode], ["PBL", "PBL", "Pitch Black Booster Bundle", null]);
  equal((await all("select identifier_value from public.master_catalog_identifiers where catalog_item_id = $1 and identifier_type = 'SET_CODE' order by 1", [bundle.master_id])).map((row) => row.identifier_value),
    ["ME05", "PBL"], "the old code still finds the item");
  equal(Number(bundle.market_price), 31.5, "its set gained products, so its prices were refreshed too");
  equal((await all("select distinct set_code from public.product_catalog where source_group_id = $1", [PITCH_BLACK])).map((row) => row.set_code), ["PBL"], "one set, one code");

  // A product already in the catalog is not rewritten, and gains no extra printings.
  const spinarak = await item(684397);
  equal([spinarak.name, spinarak.master_name, Number(spinarak.market_price)], ["Spinarak", "Spinarak", 0.09]);
  equal((await one("select count(*)::int n from public.catalog_product_variants where catalog_product_id = $1", [spinarak.id])).n, 1);

  // ---- Run 2: the same answers again. Nothing is added twice. ----
  const before = await one("select (select count(*) from public.product_catalog)::int pc, (select count(*) from public.master_catalog_items)::int m, (select count(*) from public.master_catalog_variants)::int mv, (select count(*) from public.catalog_product_variants)::int cv, (select count(*) from public.product_market_price_current)::int prices, (select count(*) from public.master_market_price_sources)::int sources, (select count(*) from public.master_catalog_identifiers)::int ids, (select count(*) from public.product_identifiers)::int pids, (select count(*) from public.tcg_card_details)::int facts");
  equal([before.pc, before.facts], [19, 9]);
  const second = await run("public.catalog_price_refresh(0, false)");
  equal([second.sets_added, second.products_added, second.groups_failed], [0, 0, 0]);
  equal(await one("select (select count(*) from public.product_catalog)::int pc, (select count(*) from public.master_catalog_items)::int m, (select count(*) from public.master_catalog_variants)::int mv, (select count(*) from public.catalog_product_variants)::int cv, (select count(*) from public.product_market_price_current)::int prices, (select count(*) from public.master_market_price_sources)::int sources, (select count(*) from public.master_catalog_identifiers)::int ids, (select count(*) from public.product_identifiers)::int pids, (select count(*) from public.tcg_card_details)::int facts"), before, "a second run changes no counts");
  equal([await factsRow(730004), await factsRow(684398)], [pikachuFacts, ariadosFacts], "a second run leaves every card facts row as it was");
  equal((await one("select count(*)::int n from (select tcgplayer_product_id from public.product_catalog group by 1 having count(*) > 1) d")).n, 0, "one row per TCGplayer product");
  equal((await one("select count(*)::int n from public.master_catalog_items m join public.product_catalog pc on pc.id = m.legacy_product_catalog_id where m.catalog_item_type = 'sealed' and (pc.card_number is not null or public.catalog_is_single_card(m.card_number, m.rarity))")).n, 0, "no single card is filed as sealed");

  // ---- Run 3: the daily run. An older set gains a card; its price file gives it away. ----
  // An older set is only re-read on its weekly turn, so pick an id whose turn is not today.
  const weekday = (await one("select extract(dow from now())::int d")).d;
  const OLDER_SET = 2800 + ((weekday + 3) % 7);
  tcgcsv.groups.push({ groupId: OLDER_SET, name: "SWSH: Older Set", abbreviation: "OLD", isSupplemental: false, publishedOn: daysAgo(1900), modifiedOn: "2026-01-05T10:00:00.1", categoryId: 3 });
  tcgcsv.products[OLDER_SET] = [product(OLDER_SET, 250001, "Dratini", card("055/203", "Common"))];
  tcgcsv.prices[OLDER_SET] = [price(250001, "Normal", 0.2)];
  const third = await run("public.catalog_price_refresh(null, false)");
  equal([third.sets_added, third.products_added], [1, 1], "a set TCGCSV starts listing is picked up by the daily run");
  equal([(await item(250001)).catalog_item_type, Number((await item(250001)).market_price)], ["card", 0.2]);
  ok(requested.includes(`https://tcgcsv.com/tcgplayer/3/${PERFECT_ORDER}/prices`), "the daily run still refreshes prices for every set in the catalog");
  ok(requested.includes(`https://tcgcsv.com/tcgplayer/85/${JP_151}/prices`), "Japanese sets included, from their own category");
  equal(Number((await item(684397)).market_price), 0.08, "and applies them");

  requested.length = 0;
  tcgcsv.products[OLDER_SET].push(product(OLDER_SET, 250002, "Dragonair", card("056/203", "Uncommon")));
  tcgcsv.products[MCDONALDS_2026].push(product(MCDONALDS_2026, 730015, "Wooloo", card("015/015", "Promo")));
  tcgcsv.prices[MCDONALDS_2026].push(price(730015, "Normal", 0.4));
  const quiet = await run("public.catalog_price_refresh(null, false)");
  ok(!requested.includes(`https://tcgcsv.com/tcgplayer/3/${OLDER_SET}/products`), "an older set with no new price is left for its weekly turn");
  equal([quiet.products_added, Number((await item(730015)).market_price), (await item(730015)).set_code], [1, 0.4, "M26"], "a recent set is re-read every day, so a late card arrives the next run");
  equal(await item(250002), undefined);

  requested.length = 0;
  tcgcsv.prices[OLDER_SET].push(price(250002, "Normal", 0.3), price(250002, "Reverse Holofoil", 0.6));
  const fourth = await run("public.catalog_price_refresh(null, false)");
  ok(requested.includes(`https://tcgcsv.com/tcgplayer/3/${OLDER_SET}/products`), "a price for a product the catalog lacks gets that set's product list read the same run");
  equal(requested.filter((url) => url === `https://tcgcsv.com/tcgplayer/3/${OLDER_SET}/prices`).length, 2, "and its prices asked for again, to price the new card");
  const dragonair = await item(250002);
  equal([fourth.products_added, dragonair.set_code, dragonair.card_number, Number(dragonair.market_price), dragonair.catalog_item_type], [1, "OLD", "056/203", 0.3, "card"]);
  equal((await one("select count(*)::int n from public.product_market_price_current where catalog_product_id = $1", [dragonair.id])).n, 2);

  equal((await one("select count(*)::int n from (select tcgplayer_product_id from public.product_catalog group by 1 having count(*) > 1) d")).n, 0);

  // Card facts after the daily runs: each card a run added has its row, whichever way it was found
  // (a new set, a late card in a recent set, a price for a card the catalog lacked).
  for (const [productId, groupId] of [[250001, OLDER_SET], [730015, MCDONALDS_2026], [250002, OLDER_SET]]) {
    const facts = await factsRow(productId);
    equal([facts.raw_source.group.publishedOn, Array.isArray(facts.raw_source.product.extendedData)], [releaseDate(groupId), true], `card ${productId} has its card facts`);
  }
  // Older cards are as they were: a row that existed is untouched, a card without one still has none.
  equal(await factsRow(684398), ariadosFacts, "a card facts row that was already there is left untouched");
  equal((await all(`select pc.name from public.product_catalog pc where pc.product_kind = 'single_card' and pc.raw_source is not null
    and not exists (select 1 from public.tcg_card_details d where d.catalog_product_id = pc.id)`)).map((row) => row.name), ["Spinarak"],
    "the only card without card facts is the older one that had none: the job fills in what it adds, nothing else");
  equal((await one("select count(*)::int n from public.tcg_card_details d join public.product_catalog pc on pc.id = d.catalog_product_id where pc.product_kind <> 'single_card'")).n, 0,
    "sealed products and code cards have no card facts row");

  // ---- Older sealed products that the first import filed as cards (20261126223000). ----
  // Their names hold none of the old sealed words, so they sat under Cards. Seeded with no set
  // id, the way the runs above would never have met them.
  const misfiled = async (productId, name, fields, { number = null, subtype = null, marketPrice = null, kind = "single_card" } = {}) => {
    const pc = await one(`insert into public.product_catalog(user_id, name, set_name, product_type, market_source, external_product_id,
        tcgplayer_product_id, market_price, price_subtype, is_sealed, card_number, rarity, product_kind, raw_source)
      values($1,$2,'Miscellaneous Cards & Products','Card','TCGCSV',$3,$3,$4,$5,false,$6,$7,$8,$9) returning id`,
      [owner, name, String(productId), marketPrice, subtype, number, fields.Rarity ?? null, kind, JSON.stringify({ product: product(0, productId, name, fields) })]);
    const master = await one(`insert into public.master_catalog_items(legacy_product_catalog_id, catalog_item_type, name, product_type, card_number, rarity, tcgplayer_product_id, source)
      values($1,'card',$2,'Card',$3,$4,$5,'TCGCSV') returning id`, [pc.id, name, number, fields.Rarity ?? null, String(productId)]);
    await db.query("insert into public.master_catalog_variants(catalog_item_id, variant_name, is_default) values($1,$2,true)", [master.id, subtype ?? "Default"]);
  };
  await misfiled(900001, "Fall 2022 Collector Chest", { UPC: "820650850431" }, { subtype: "Normal", marketPrice: 83.77 });
  await misfiled(900002, "Code Card - Holiday Calendar", { Rarity: "Code Card" }, { kind: "code_card" });
  await misfiled(900003, "Unified Minds Prerelease Kit", {});
  await misfiled(900004, "Pikachu", card("058/102", "Common"), { number: "058/102", subtype: "Normal" });
  // The source record says nothing, but someone gave it a card number by hand: it stays a card.
  await misfiled(900005, "Unlisted Promo", {}, { number: "12/34" });
  const refile = await readFile(new URL("../supabase/migrations/20261126223000_catalog_sealed_products_not_cards.sql", import.meta.url), "utf8");
  await db.query(refile);
  const filing = async (productId) => {
    const row = await item(productId);
    const variant = await one("select variant_type, variant_name, finish from public.master_catalog_variants where catalog_item_id = $1", [row.master_id]);
    return [row.is_sealed, row.product_type, row.product_kind, row.sealed_product_type, row.catalog_item_type, row.master_product_type, variant.variant_type, variant.variant_name, variant.finish];
  };
  equal(await filing(900001), [true, "Sealed Product", "sealed_product", "other", "sealed", "Sealed Product", "sealed", "Normal", "Sealed"], "a Collector Chest is a sealed product");
  equal(await filing(900002), [true, "Sealed Product", "sealed_product", "other", "sealed", "Sealed Product", "sealed", "Sealed", "Sealed"], "a code card is filed with sealed products, like the others");
  equal((await filing(900003)).slice(0, 5), [true, "Sealed Product", "sealed_product", "other", "sealed"], "a Prerelease Kit is a sealed product");
  equal(await filing(900004), [false, "Card", "single_card", null, "card", "Card", "standard", "Normal", null], "a card stays a card");
  equal((await filing(900005)).slice(0, 5), [false, "Card", "single_card", null, "card"], "a hand-numbered item stays a card");
  const chest = await item(900001);
  equal([chest.name, Number(chest.market_price), chest.price_subtype, chest.rarity, (await item(900002)).rarity], ["Fall 2022 Collector Chest", 83.77, "Normal", null, "Code Card"], "only the filing changes");
  equal([(await item(726500)).catalog_item_type, (await item(704900)).catalog_item_type, (await item(250001)).catalog_item_type], ["card", "sealed", "card"], "items the daily job added are untouched");
  await db.query(refile);
  equal((await item(900001)).updated_at, chest.updated_at, "running it again changes nothing");
  equal((await one(`select count(*)::int n from public.product_catalog pc join public.master_catalog_items m on m.legacy_product_catalog_id = pc.id
    where pc.market_source = 'TCGCSV' and m.catalog_item_type = 'card' and jsonb_typeof(pc.raw_source->'product') = 'object'
      and not public.catalog_tcgcsv_is_card(public.catalog_tcgcsv_extended_data(pc.raw_source->'product'))
      and not public.catalog_is_single_card(pc.card_number, pc.rarity)`)).n, 0, "no sealed product is left filed as a card");

  // ---- Other games (20261129030000_catalog_games.sql), applied to a catalog that holds Pokémon already. ----
  const counts = async () => one(`select (select count(*) from public.catalog_search_lightweight)::int light,
    (select count(*) from public.catalog_search_all_languages)::int all_languages,
    (select count(*) from public.product_catalog)::int pc, (select count(*) from public.master_catalog_items)::int m`);
  const beforeGames = await counts();
  const lightColumns = await columns("catalog_search_lightweight");
  const languageColumns = await columns("catalog_search_all_languages");
  const lightRows = await all("select * from public.catalog_search_lightweight order by id");
  const gamesMigration = await readFile(new URL("../supabase/migrations/20261129030000_catalog_games.sql", import.meta.url), "utf8");
  await db.query(gamesMigration);
  equal(await counts(), beforeGames, "the migration changes no row and no view's row count");
  equal(await all("select * from public.catalog_search_lightweight order by id"), lightRows, "the older view shows exactly the rows it showed");
  equal([await columns("catalog_search_lightweight"), await columns("catalog_search_all_languages")], [lightColumns, languageColumns], "the older views keep their columns");
  equal(await columns("catalog_search_all_games"), [...languageColumns, "game"], "the new view has the same columns, then game");
  equal(await all("select game, count(*)::int n from public.master_catalog_items group by 1"), [{ game: "pokemon", n: beforeGames.m }], "every item there is Pokémon");
  equal((await all("select category_id from public.catalog_tcgcsv_categories where enabled order by 1")).map((row) => row.category_id), [3, 68, 71, 85],
    "Pokémon's two categories, One Piece and Lorcana are on");
  equal((await one("select count(*)::int n from public.catalog_tcgcsv_categories where not enabled")).n, 10, "the other ten games are listed, off");
  await db.query(gamesMigration);
  equal(await counts(), beforeGames, "running it again changes nothing");

  // What TCGCSV serves for Lorcana (category 71) and One Piece (68): real products, trimmed.
  const LORCANA_1 = 22937; // The First Chapter
  const OP_01 = 3188; // Romance Dawn
  const gameProduct = (categoryId, groupId, productId, name, fields = {}) => ({ ...product(groupId, productId, name, fields), categoryId });
  tcgcsv.otherGroups["71"] = [{ groupId: LORCANA_1, name: "The First Chapter", abbreviation: "1", isSupplemental: false, publishedOn: "2023-08-18T00:00:00", modifiedOn: "2026-11-19T20:46:38.76", categoryId: 71 }];
  tcgcsv.otherGroups["68"] = [{ groupId: OP_01, name: "Romance Dawn", abbreviation: "OP01", isSupplemental: false, publishedOn: "2022-12-02T00:00:00", modifiedOn: "2026-11-25T20:35:31.87", categoryId: 68 }];
  tcgcsv.products[LORCANA_1] = [
    gameProduct(71, LORCANA_1, 485360, "Scar - Mastermind", { Rarity: "Rare", Number: "158/204", InkType: "Sapphire", CardType: "Character", "Cost Ink": "6", Strength: "5", Willpower: "4", "Lore Value": "2" }),
    gameProduct(71, LORCANA_1, 485361, "Stitch - Rock Star", { Rarity: "Super Rare", Number: "23/204", InkType: "Amber", CardType: "Character" }),
    gameProduct(71, LORCANA_1, 485100, "Disney Lorcana: The First Chapter Booster Box"),
    gameProduct(71, LORCANA_1, 485101, "Disney Lorcana: The First Chapter Booster Pack"),
    gameProduct(71, LORCANA_1, 485102, "Disney Lorcana: The First Chapter Illumineer's Trove"),
    gameProduct(71, LORCANA_1, 485103, "Mickey Mouse - Brave Little Tailor Puzzle Insert (Top Left)", { Rarity: "None" }),
  ];
  tcgcsv.prices[LORCANA_1] = [
    price(485360, "Normal", 0.9), price(485360, "Cold Foil", 3.4), price(485361, "Normal", 6.5),
    price(485100, "Normal", 210), price(485101, "Normal", 9.75), price(485102, "Normal", 160),
  ];
  tcgcsv.products[OP_01] = [
    gameProduct(68, OP_01, 453500, "Monkey.D.Luffy (001)", { Rarity: "L", Number: "OP01-001", Color: "Red", CardType: "Leader", Power: "5000" }),
    gameProduct(68, OP_01, 453501, "Romance Dawn Booster Box"),
  ];
  tcgcsv.prices[OP_01] = [price(453500, "Normal", 2.1), price(453500, "Foil", 4.2), price(453501, "Normal", 300)];
  // And a Pokémon box listed on the same day: filed exactly as before.
  tcgcsv.products[DELTA_REIGN].push(product(DELTA_REIGN, 726700, "Delta Reign Booster Box"));
  tcgcsv.prices[DELTA_REIGN].push(price(726700, "Normal", 150));

  requested.length = 0;
  const gamesRun = await run("public.catalog_price_refresh(0, false)");
  equal(requested.filter((url) => url.endsWith("/groups")).sort(),
    ["https://tcgcsv.com/tcgplayer/3/groups", "https://tcgcsv.com/tcgplayer/68/groups", "https://tcgcsv.com/tcgplayer/71/groups", "https://tcgcsv.com/tcgplayer/85/groups"],
    "the run reads the set list of every category that is on, and of no other");
  ok(requested.includes(`https://tcgcsv.com/tcgplayer/71/${LORCANA_1}/products`) && requested.includes(`https://tcgcsv.com/tcgplayer/71/${LORCANA_1}/prices`), "a Lorcana set is read from category 71");
  equal([gamesRun.sets_added, gamesRun.groups_failed], [2, 0], "the Lorcana and One Piece sets are new to the catalog");
  const master = async (productId) => one(`select m.* from public.master_catalog_items m join public.product_catalog pc on pc.id = m.legacy_product_catalog_id
    where pc.market_source = 'TCGCSV' and pc.external_product_id = $1`, [String(productId)]);
  const scar = await item(485360);
  const scarMaster = await master(485360);
  equal([scar.category, scar.product_line, scar.language, scar.set_name, scar.set_code, scar.card_number, scar.rarity, scar.catalog_item_type, scar.price_subtype, Number(scar.market_price), Number(scar.recommended_market_value)],
    ["Disney Lorcana", "Disney Lorcana", "English", "The First Chapter", "1", "158/204", "Rare", "card", "Normal", 0.9, 0.9], "a Lorcana card is filed with its game, set, number and price");
  equal([scarMaster.game, scarMaster.series, scarMaster.language, String(scarMaster.release_date?.toISOString?.().slice(0, 10) ?? scarMaster.release_date)],
    ["lorcana", "Disney Lorcana", "English", "2023-08-18"], "its catalog item says Lorcana and keeps the set's release date");
  equal(await all("select variant_name from public.master_catalog_variants where catalog_item_id = $1 order by 1", [scarMaster.id]), [{ variant_name: "Cold Foil" }, { variant_name: "Normal" }], "with both printings");
  ok(await factsRow(485360), "a Lorcana card has its card facts row like any other card");
  const lorcanaPacks = async (productId) => { const row = await item(productId); return [row.catalog_item_type, row.sealed_product_type, Number(row.pack_count)]; };
  equal([await lorcanaPacks(485100), await lorcanaPacks(485101), await lorcanaPacks(485102), await lorcanaPacks(485103)],
    [["sealed", "booster_display_box", 0], ["sealed", "booster_pack", 1], ["sealed", "other", 0], ["sealed", "other", 0]],
    "a Lorcana box does not borrow Pokémon's 36 packs; a pack is one; a puzzle insert is not a card");
  const luffy = await master(453500);
  equal([luffy.game, luffy.series, luffy.card_number, luffy.catalog_item_type, (await item(453500)).category], ["one-piece", "One Piece", "OP01-001", "card", "One Piece"], "a One Piece card is filed as One Piece");
  const pokemonBox = await item(726700);
  equal([pokemonBox.category, pokemonBox.product_line, (await master(726700)).game, (await master(726700)).series, (await master(726700)).release_date, Number(pokemonBox.pack_count), pokemonBox.language],
    ["Pokemon", "Pokemon", "pokemon", "Pokemon", null, 36, "English"], "a Pokémon product added after the change is filed exactly as before");

  // Search: the older views show Pokémon only; the new one shows every game, and says which.
  const afterGames = await counts();
  equal([afterGames.light, afterGames.all_languages], [beforeGames.light + 1, beforeGames.all_languages + 1], "the older views gained the one Pokémon box and nothing else");
  equal(await all("select distinct category from public.catalog_search_lightweight union select distinct category from public.catalog_search_all_languages"), [{ category: "Pokemon" }], "they show Pokémon only");
  equal((await one("select count(*)::int n from public.catalog_search_all_languages where tcgplayer_product_id in ('485360', '453500')")).n, 0, "a Lorcana or One Piece card never reaches an older build");
  equal(await all("select game, category, count(*)::int n from public.catalog_search_all_games group by 1, 2 order by 1"),
    [{ game: "lorcana", category: "Disney Lorcana", n: 6 }, { game: "one-piece", category: "One Piece", n: 2 }, { game: "pokemon", category: "Pokemon", n: afterGames.all_languages }],
    "the new view has every game, with the game's name as the category");
  equal((await one("select market_price::float8 p, language, set_name from public.catalog_search_all_games where tcgplayer_product_id = '485360'")),
    { p: 0.9, language: "English", set_name: "The First Chapter" }, "a Lorcana card is found with its price");
  equal(await all("select game, game_name, set_name, set_code, release_date::text, card_count, sealed_count from public.catalog_game_sets order by game"),
    [{ game: "lorcana", game_name: "Disney Lorcana", set_name: "The First Chapter", set_code: "1", release_date: "2023-08-18", card_count: 2, sealed_count: 4 },
      { game: "one-piece", game_name: "One Piece", set_name: "Romance Dawn", set_code: "OP01", release_date: "2022-12-02", card_count: 1, sealed_count: 1 }],
    "each game's sets are listed with their counts, Pokémon's are not");

  // A second run adds nothing; the next daily run re-prices every game's sets.
  const gamesBefore = await counts();
  const gamesAgain = await run("public.catalog_price_refresh(0, false)");
  equal([gamesAgain.products_added, gamesAgain.groups_failed, await counts()], [0, 0, gamesBefore], "a second run adds nothing");
  tcgcsv.prices[LORCANA_1][0] = price(485360, "Normal", 1.1);
  requested.length = 0;
  await run("public.catalog_price_refresh(null, false)");
  ok(requested.includes(`https://tcgcsv.com/tcgplayer/71/${LORCANA_1}/prices`) && requested.includes(`https://tcgcsv.com/tcgplayer/3/${PERFECT_ORDER}/prices`), "the daily run prices every game's sets, Pokémon's included");
  equal(Number((await item(485360)).market_price), 1.1, "and applies them");
  ok(!requested.some((url) => url.startsWith("https://tcgcsv.com/tcgplayer/1/")), "a game that is off (Magic) is never asked for");

  // Turning a game on is one line; the next run reads its set list.
  await db.query("update public.catalog_tcgcsv_categories set enabled = true where game = 'magic'");
  const FOUNDATIONS = 23874;
  tcgcsv.otherGroups["1"] = [{ groupId: FOUNDATIONS, name: "Foundations", abbreviation: "FDN", isSupplemental: false, publishedOn: "2024-11-15T00:00:00", modifiedOn: "2026-11-25T20:00:00", categoryId: 1 }];
  tcgcsv.products[FOUNDATIONS] = [gameProduct(1, FOUNDATIONS, 594000, "Llanowar Elves", { Rarity: "C", Number: "0227" })];
  tcgcsv.prices[FOUNDATIONS] = [price(594000, "Normal", 0.25)];
  requested.length = 0;
  await run("public.catalog_price_refresh(0, false)");
  ok(requested.includes("https://tcgcsv.com/tcgplayer/1/groups"), "a game turned on is read by the next run");
  equal([(await master(594000)).game, (await item(594000)).category], ["magic", "Magic: The Gathering"], "and its cards are filed under it");
  equal(await counts().then((c) => [c.light, c.all_languages]), [afterGames.light, afterGames.all_languages], "the older views still show Pokémon only");

  // ---- Search indexes (20261129050000_catalog_search_indexes.sql): the ten fields the app's name search looks in
  // each have an index written as the views write them, so a search never reads the whole items table. ----
  await db.query("create extension if not exists pg_trgm with schema extensions");
  const searchIndexes = await readFile(new URL("../supabase/migrations/20261129050000_catalog_search_indexes.sql", import.meta.url), "utf8");
  const indexesBefore = await counts();
  await db.query(searchIndexes);
  await db.query(searchIndexes);
  equal(await counts(), indexesBefore, "the search indexes change no row, and running them again changes nothing");
  await db.query("analyze public.master_catalog_items");
  const searchFields = ["name", "product_name", "set_name", "series", "expansion", "product_line", "product_type", "catalog_item_type", "set_code", "card_number"];
  const scansOfItems = (node, found = []) => {
    if (node["Relation Name"] === "master_catalog_items") found.push(node["Node Type"]);
    for (const child of node.Plans || []) scansOfItems(child, found);
    return found;
  };
  for (const view of ["catalog_search_all_languages", "catalog_search_all_games"]) {
    await db.query("begin");
    await db.query("set local enable_seqscan = off");
    const plan = (await one(`explain (format json) select id from public.${view} where ${searchFields.map((field) => `${field} ilike '%pikachu%'`).join(" or ")}
      order by last_verified_at desc nulls last, name asc nulls last limit 30`))["QUERY PLAN"][0].Plan;
    await db.query("rollback");
    const scans = scansOfItems(plan);
    ok(scans.length > 0 && !scans.includes("Seq Scan") && JSON.stringify(plan).includes("BitmapOr"), `a name search of ${view} looks the ten fields up in indexes (${scans.join(", ")})`);
  }
  // ---- The newest-first order index (20261129070000_catalog_search_order_index.sql): it holds English Pokémon
  // only, so the start-up list reads its first entries, and a search across games or languages has no
  // ordered index to walk (it combines the trigram indexes and sorts only the matching rows). ----
  await db.query("create index if not exists master_catalog_items_verified_name_idx on public.master_catalog_items (last_verified_at desc nulls last, name)");
  const orderIndex = await readFile(new URL("../supabase/migrations/20261129070000_catalog_search_order_index.sql", import.meta.url), "utf8");
  const orderBefore = await counts();
  await db.query(orderIndex);
  await db.query(orderIndex);
  equal(await counts(), orderBefore, "the order index changes no row, and running it again changes nothing");
  const itemIndexes = (await all("select indexname from pg_indexes where schemaname = 'public' and tablename = 'master_catalog_items'")).map((row) => row.indexname);
  ok(itemIndexes.includes("master_catalog_items_english_pokemon_verified_name_idx") && !itemIndexes.includes("master_catalog_items_verified_name_idx"),
    "the English Pokémon order index replaces the one over every game");
  await db.query("analyze public.master_catalog_items");
  const planOf = async (sql) => {
    await db.query("begin");
    await db.query("set local enable_seqscan = off");
    await db.query("set local enable_sort = off");
    const plan = (await one(`explain (format json) ${sql}`))["QUERY PLAN"][0].Plan;
    await db.query("rollback");
    return plan;
  };
  const newestFirst = "order by last_verified_at desc nulls last, name asc nulls last";
  for (const [label, sql] of [
    ["the start-up list (catalog_search_lightweight)", `select id from public.catalog_search_lightweight ${newestFirst} limit 50`],
    ["an English Pokémon list (catalog_search_all_languages)", `select id from public.catalog_search_all_languages where language = 'English' ${newestFirst} limit 30`],
  ]) {
    const plan = await planOf(sql);
    ok(JSON.stringify(plan).includes("master_catalog_items_english_pokemon_verified_name_idx"), `${label} reads the English Pokémon order index`);
  }
  const nameSearch = (term) => `(${searchFields.map((field) => `${field} ilike '%${term}%'`).join(" or ")})`;
  // Indexes in the list order (last_verified_at first): a search across games must not read any of them in order.
  const orderIndexes = (await all("select indexname from pg_indexes where schemaname = 'public' and tablename = 'master_catalog_items' and indexdef like '%USING btree (last_verified_at%'")).map((row) => row.indexname);
  const indexScansOfItems = (node, found = []) => {
    if (node["Relation Name"] === "master_catalog_items" && node["Index Name"] && /^Index (Only )?Scan$/.test(node["Node Type"])) found.push(node["Index Name"]);
    for (const child of node.Plans || []) indexScansOfItems(child, found);
    return found;
  };
  for (const [label, where] of [
    ["other games", "game <> 'pokemon'"],
    ["all games", "true"],
    ["one game", "game = 'magic'"],
    ["Pokémon in every language", "game = 'pokemon'"],
  ]) {
    const plan = await planOf(`select id from public.catalog_search_all_games where ${where} and ${nameSearch("luffy")} ${newestFirst} limit 30`);
    const walked = indexScansOfItems(plan).filter((name) => orderIndexes.includes(name));
    ok(scansOfItems(plan).length > 0 && walked.length === 0, `a search of ${label} walks no order index (${scansOfItems(plan).join(", ")}${walked.length ? `; walked ${walked.join(", ")}` : ""})`);
  }
  // ---- A set's rows in product_catalog are found by index (20261129080000_catalog_group_lookup_index.sql):
  // the apply functions look them up by source_group_id four times per set file. ----
  const groupIndex = await readFile(new URL("../supabase/migrations/20261129080000_catalog_group_lookup_index.sql", import.meta.url), "utf8");
  const groupBefore = await counts();
  await db.query(groupIndex);
  await db.query(groupIndex);
  equal(await counts(), groupBefore, "the set lookup index changes no row, and running it again changes nothing");
  await db.query("analyze public.product_catalog");
  {
    const plan = await planOf(`select id from public.product_catalog where market_source = 'TCGCSV' and source_group_id = ${FOUNDATIONS}`);
    ok(JSON.stringify(plan).includes("product_catalog_source_group_id_idx"), "a set's product_catalog rows are found with the set lookup index");
  }
  // ---- Searches filter and sort a compact copy of the searched fields (20261130010000_catalog_search_keys.sql),
  // kept by trigger; the views show exactly what they showed. ----
  const keysMigration = await readFile(new URL("../supabase/migrations/20261130010000_catalog_search_keys.sql", import.meta.url), "utf8");
  const applyKeys = async () => { await db.query("begin"); await db.query(keysMigration); await db.query("commit"); };
  const pokemonItems = await all("select id from public.master_catalog_items where game = 'pokemon' order by id limit 2");
  await db.query("update public.master_catalog_items set archived_at = now() where id = $1", [pokemonItems[0].id]);
  await db.query("update public.master_catalog_items set duplicate_of = $2 where id = $1", [pokemonItems[1].id, pokemonItems[0].id]);
  const viewRows = async () => [
    await all("select * from public.catalog_search_all_games order by master_catalog_item_id"),
    await all("select * from public.catalog_search_all_languages order by master_catalog_item_id"),
    await all("select * from public.catalog_search_lightweight order by master_catalog_item_id"),
    await all("select * from public.catalog_game_sets order by game, set_name"),
  ];
  const viewColumns = async () => Promise.all(["catalog_search_all_games", "catalog_search_all_languages", "catalog_search_lightweight", "catalog_game_sets"].map(columns));
  const keysBefore = { counts: await counts(), rows: await viewRows(), columns: await viewColumns() };
  await applyKeys();
  equal(await counts(), keysBefore.counts, "the copy changes no row and no view's row count");
  equal(await viewRows(), keysBefore.rows, "every search view and the Sets tab show exactly the rows they showed");
  equal(await viewColumns(), keysBefore.columns, "and keep their columns");
  let keysTable = "public.catalog_search_keys"; // catalog_private.catalog_search_keys after 20261130030000
  const copyDrift = async () => (await one(`select count(*)::int n from public.master_catalog_items m
    full join ${keysTable} k on k.id = m.id
    where (m.id is not null and m.archived_at is null and m.duplicate_of is null) is distinct from (k.id is not null)
       or (k.id is not null and (k.game, k.language, k.name, k.product_name, k.set_name, k.series, k.product_line, k.product_type,
             k.catalog_item_type, k.set_code, k.card_number, k.release_date, k.last_verified_at)
           is distinct from (m.game, m.language, m.name, m.product_name, m.set_name, m.series, m.product_line, m.product_type,
             m.catalog_item_type, m.set_code, m.card_number, m.release_date, m.last_verified_at))`)).n;
  equal(await copyDrift(), 0, "the copy holds each live item's fields exactly, and no archived or duplicate item");
  ok((await one("select count(*)::int n from public.catalog_search_keys")).n > 0 && (await one("select count(*)::int n from public.catalog_search_keys where id = $1 or id = $2", [pokemonItems[0].id, pokemonItems[1].id])).n === 0,
    "the archived item and the duplicate are left out");
  await applyKeys();
  equal([await counts(), await viewRows(), await copyDrift()], [keysBefore.counts, keysBefore.rows, 0], "running it again changes nothing");

  // The copy follows every change, in the same transaction.
  const findShivan = async (term) => (await all(`select name from public.catalog_search_all_games where ${nameSearch(term)} order by name`)).map((row) => row.name);
  const shivan = (await one(`insert into public.master_catalog_items (catalog_item_type, name, set_name, set_code, card_number, game, language, series, last_verified_at)
    values ('card', 'Shivan Dragon', 'Foundations', 'FDN', '0199', 'magic', 'English', 'Magic: The Gathering', now()) returning id`)).id;
  equal(await findShivan("shivan"), ["Shivan Dragon"], "a new item is found at once");
  const copyStamp = async () => (await one("select xmin::text x from public.catalog_search_keys where id = $1", [shivan]))?.x;
  const stamp = await copyStamp();
  await db.query("update public.master_catalog_items set image_url = 'https://example.test/shivan.jpg', raw_source = '{\"a\": 1}' where id = $1", [shivan]);
  equal(await copyStamp(), stamp, "a change to a field searches do not read leaves the copy alone");
  await db.query("update public.master_catalog_items set name = 'Shivan Hellkite' where id = $1", [shivan]);
  equal([await findShivan("hellkite"), await findShivan("shivan dragon")], [["Shivan Hellkite"], []], "a renamed item is found by its new name only");
  await db.query("update public.master_catalog_items set archived_at = now() where id = $1", [shivan]);
  equal(await findShivan("shivan"), [], "an archived item leaves the search");
  await db.query("update public.master_catalog_items set archived_at = null where id = $1", [shivan]);
  equal(await findShivan("shivan"), ["Shivan Hellkite"], "and comes back when it is restored");
  await db.query("update public.master_catalog_items set duplicate_of = $2 where id = $1", [shivan, pokemonItems[0].id]);
  equal(await findShivan("shivan"), [], "an item marked as a duplicate leaves the search");
  await db.query("update public.master_catalog_items set duplicate_of = null where id = $1", [shivan]);
  await db.query("delete from public.master_catalog_items where id = $1", [shivan]);
  equal([await findShivan("shivan"), (await one("select count(*)::int n from public.catalog_search_keys where id = $1", [shivan])).n], [[], 0], "a deleted item's copy goes with it");
  // Items the daily job adds are copied too.
  tcgcsv.products[FOUNDATIONS].push(gameProduct(1, FOUNDATIONS, 594001, "Ghalta, Primal Hunger", { Rarity: "R", Number: "0130" }));
  tcgcsv.prices[FOUNDATIONS].push(price(594001, "Normal", 0.5));
  // The daily run: a price for a product the catalog lacks gets that set's product list read the same run.
  await run("public.catalog_price_refresh(null, false)");
  equal([await findShivan("ghalta"), await copyDrift()], [["Ghalta, Primal Hunger"], 0], "a card the daily job adds is found, and the copy matches the items exactly");
  equal(await all("select set_name, card_count from public.catalog_game_sets where game = 'magic'"), [{ set_name: "Foundations", card_count: 2 }], "the Sets tab counts it");

  // Searches and lists read the copy's indexes; the wide item is read by its key, for the rows shown only.
  await db.query("analyze public.catalog_search_keys");
  const scansOf = (node, found = []) => {
    if (/Scan/.test(node["Node Type"]) && node["Relation Name"]) found.push(`${node["Node Type"]} ${node["Relation Name"]}${node["Index Name"] ? ` ${node["Index Name"]}` : ""}`);
    for (const child of node.Plans || []) scansOf(child, found);
    return found;
  };
  // A name search may combine the copy's trigram indexes or walk its newest-first index (signed-in
  // reads get no parallel sort, so the order indexes are how they sort before fetching wide rows).
  const nameOrOrder = /_trgm_idx|catalog_search_keys_verified_name_idx/;
  for (const [label, sql, wanted] of [
    ["a name search of every game", `select id from public.catalog_search_all_games where ${nameSearch("dragon")} ${newestFirst} limit 30`, nameOrOrder],
    ["a search of other games", `select id from public.catalog_search_all_games where game <> 'pokemon' and ${nameSearch("luffy")} ${newestFirst} limit 30`, nameOrOrder],
    ["an A-Z search", `select id from public.catalog_search_all_games where ${nameSearch("dragon")} order by name asc nulls last limit 30`, /_trgm_idx|catalog_search_keys_name_order_idx/],
    ["a by-set search", `select id from public.catalog_search_all_games where ${nameSearch("dragon")} order by set_name asc nulls last, card_number asc nulls last, name asc nulls last limit 30`, /_trgm_idx|catalog_search_keys_set_order_idx/],
    ["the start-up list", `select id from public.catalog_search_lightweight ${newestFirst} limit 50`, /catalog_search_keys_english_pokemon_verified_name_idx/],
    ["a card number lookup", `select id from public.catalog_search_lightweight where card_number = any(array['057/084', '158/204'])`, /catalog_search_keys_card_number/],
  ]) {
    const scans = scansOf(await planOf(sql));
    const items = scans.filter((scan) => scan.includes(" master_catalog_items"));
    ok(scans.some((scan) => scan.includes(" catalog_search_keys ") && wanted.test(scan)) && items.every((scan) => scan.includes("master_catalog_items_pkey")),
      `${label} reads the copy's index and each item by its key only (${scans.filter((scan) => /catalog_search_keys|master_catalog_items /.test(scan)).join("; ")})`);
  }
  {
    const scans = scansOf(await planOf("select * from public.catalog_game_sets"));
    ok(scans.some((scan) => scan.includes("catalog_search_keys")) && !scans.some((scan) => scan.includes("master_catalog_items")), `the Sets tab counts the copy, not the items (${scans.join("; ")})`);
  }

  // ---- The access check runs once per query (20261130020000_catalog_access_check_once.sql): same rule, same answer. ----
  const guardTables = ["master_catalog_items", "master_catalog_identifiers", "master_catalog_variants", "master_market_price_sources", "master_market_summaries"];
  await db.query(`
    create function public.has_full_app_access() returns boolean language sql stable as $$ select current_setting('test.full_access', true) = 'on' $$;
    create function public.is_admin_or_moderator() returns boolean language sql stable as $$ select current_setting('test.moderator', true) = 'on' $$;
    grant select on all tables in schema public to anon, authenticated;
    grant usage on schema extensions to anon, authenticated;`);
  for (const table of guardTables) {
    await db.query(`alter table public.${table} enable row level security;
      create policy "Public read ${table}" on public.${table} for select using (true);
      create policy "shoreline_full_access_guard" on public.${table} as restrictive for all to authenticated
        using (public.has_full_app_access() or public.is_admin_or_moderator()) with check (public.has_full_app_access() or public.is_admin_or_moderator());`);
  }
  const seen = async (role, fullAccess, moderator = "off") => {
    await db.query("begin");
    await db.query(`set local test.full_access = '${fullAccess}'; set local test.moderator = '${moderator}'; set local role ${role}`);
    const row = await one(`select (select count(*) from public.catalog_search_all_games)::int games, (select count(*) from public.master_catalog_identifiers)::int ids,
      (select count(*) from public.catalog_search_lightweight where market_price is not null)::int priced`);
    await db.query("rollback");
    return row;
  };
  const access = async () => [await seen("anon", "off"), await seen("authenticated", "on"), await seen("authenticated", "off"), await seen("authenticated", "off", "on")];
  const accessBefore = await access();
  ok(accessBefore[1].games > 0 && accessBefore[2].games === 0 && accessBefore[3].games === accessBefore[1].games && accessBefore[0].games === accessBefore[1].games,
    "before: signed out and full access see the catalog, a signed-in user without access sees none, a moderator sees it");
  const checkOnce = await readFile(new URL("../supabase/migrations/20261130020000_catalog_access_check_once.sql", import.meta.url), "utf8");
  await db.query("begin"); await db.query(checkOnce); await db.query("commit");
  await db.query("begin"); await db.query(checkOnce); await db.query("commit");
  equal(await access(), accessBefore, "after (and after running it again): each caller sees exactly what it saw");
  const guards = await all(`select c.relname, pg_get_expr(p.polqual, p.polrelid) q, pg_get_expr(p.polwithcheck, p.polrelid) wc from pg_policy p
    join pg_class c on c.oid = p.polrelid where p.polname = 'shoreline_full_access_guard' order by 1`);
  ok(guards.length === guardTables.length && guards.every((g) => /\(\s*SELECT (public\.)?has_full_app_access\(\)/.test(g.q) && /\(\s*SELECT (public\.)?is_admin_or_moderator\(\)/.test(g.q) && g.q === g.wc),
    `the five catalog guards ask once per query, for reads and writes (${guards[0]?.q})`);

  // ---- The copy leaves the API schema and its row security, so the planner can read its statistics
  // (20261130030000_catalog_search_keys_private.sql); the price, identifier and printing lookups run for
  // the rows returned only (20261130040000_catalog_search_lookups_after_sort.sql). Same rows for every caller. ----
  const applyFile = async (file) => {
    const sql = await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8");
    await db.query("begin"); await db.query(sql); await db.query("commit");
  };
  const asRole = async (role, sql) => {
    await db.query("begin");
    try { await db.query(`set local role ${role}`); return (await db.query(sql)).rows; } catch (error) { return error.message; } finally { await db.query("rollback"); }
  };
  const asSeen = async () => ({ counts: await counts(), rows: await viewRows(), columns: await viewColumns(), access: await access() });
  const searchBefore = await asSeen();
  await applyFile("20261130030000_catalog_search_keys_private.sql");
  await applyFile("20261130030000_catalog_search_keys_private.sql");
  keysTable = "catalog_private.catalog_search_keys";
  equal(await one(`select to_regclass('public.catalog_search_keys') is null as moved, c.relrowsecurity as row_security,
      (select count(*)::int from pg_policy where polrelid = c.oid) as policies
    from pg_class c where c.oid = 'catalog_private.catalog_search_keys'::regclass`), { moved: true, row_security: false, policies: 0 },
    "the copy sits in catalog_private, without row security, and public has no copy");
  equal([await asSeen(), await copyDrift()], [searchBefore, 0], "after the move (and running it again) every view shows each caller the same rows and columns, and the copy matches the items");
  equal(await asRole("anon", "select count(*) from catalog_private.catalog_search_keys"), "permission denied for schema catalog_private", "no caller can read the copy on its own");
  {
    const estimate = async (role) => {
      const rows = await asRole(role, `explain (format json) select id from public.catalog_search_all_games where ${nameSearch("zzqx")}`);
      const plans = [];
      const walk = (node) => { if (node["Relation Name"] === "catalog_search_keys") plans.push(node["Plan Rows"]); (node.Plans || []).forEach(walk); };
      walk(rows[0]["QUERY PLAN"][0].Plan);
      return plans;
    };
    equal(await estimate("anon"), await estimate("code3qa"), "a signed-out search gets the same estimate as the owner: the copy's statistics are readable");
  }
  const ixalor = (await one(`insert into public.master_catalog_items (catalog_item_type, name, set_name, set_code, card_number, game, language, series, last_verified_at)
    values ('card', 'Ixalan Wayfinder', 'Foundations', 'FDN', '0250', 'magic', 'English', 'Magic: The Gathering', now()) returning id`)).id;
  equal([await findShivan("wayfinder"), await copyDrift()], [["Ixalan Wayfinder"], 0], "the trigger keeps the moved copy: a new item is found at once");
  await db.query("delete from public.master_catalog_items where id = $1", [ixalor]);
  equal([await findShivan("wayfinder"), await copyDrift()], [[], 0], "and a deleted one leaves it");

  await applyFile("20261130040000_catalog_search_lookups_after_sort.sql");
  await applyFile("20261130040000_catalog_search_lookups_after_sort.sql");
  equal(await asSeen(), searchBefore, "with the lookups after the sort (and running it again) every view shows each caller the same rows and columns");
  ok(!(await one("select pg_get_viewdef('public.catalog_search_all_games'::regclass, true) d")).d.includes("LATERAL"), "the search view joins no per-item lookups");
  {
    const underSort = (node, below = false, found = []) => {
      if (below && node["Parent Relationship"] === "SubPlan") found.push(node["Subplan Name"] || node["Node Type"]);
      for (const child of node.Plans || []) underSort(child, below || node["Node Type"] === "Sort", found);
      return found;
    };
    const page = await planOf(`select * from public.catalog_search_all_games where ${nameSearch("dragon")} order by release_date desc nulls last, name limit 30`);
    const text = JSON.stringify(page);
    ok(text.includes('"Node Type":"Sort"') && text.includes('"Parent Relationship":"SubPlan"') && underSort(page).length === 0,
      `a sorted page runs the lookups after the sort, for the rows it returns (under the sort: ${underSort(page).join(", ") || "none"})`);
    const count = await planOf(`select 1 from public.catalog_search_all_games where ${nameSearch("dragon")} limit 1000`);
    ok(!JSON.stringify(count).includes('"Parent Relationship":"SubPlan"'), "the app's capped count runs no lookups");
  }

  // ---- Searches of every game, other games or one game can sort their matches (20261212230000_catalog_search_sort_columns.sql):
  // three columns repeat last_verified_at, name and set_name under names no index holds, the copy's searched
  // fields keep 1,000 samples for the planner, and a card number too long for an integer no longer fails. ----
  {
    const sortColumns = ["sort_last_verified", "sort_name", "sort_set_name"];
    const columnsBefore = await viewColumns();
    const rowsBefore = await viewRows();
    const twoNumbers = async () => (await one(`insert into public.master_catalog_items (catalog_item_type, name, set_name, set_code, card_number, game, language, series, last_verified_at)
      values ('card', 'Darkrai & Cresselia Legend', 'Triumphant', 'TM', '099/102 & 100/102', 'pokemon', 'English', 'HeartGold & SoulSilver', now()) returning id`)).id;
    const sortNumbersOf = (id) => asRole("code3qa", `select card_number_sort, card_number_sort_safe from public.catalog_search_all_games where master_catalog_item_id = '${id}'`);
    let darkrai = await twoNumbers();
    ok(/out of range for type integer/.test(await sortNumbersOf(darkrai)), "before: reading a two-number card's sort number fails");
    await db.query("delete from public.master_catalog_items where id = $1", [darkrai]);

    await applyFile("20261212230000_catalog_search_sort_columns.sql");
    await applyFile("20261212230000_catalog_search_sort_columns.sql");
    const columnsAfter = await viewColumns();
    equal(columnsAfter, [[...columnsBefore[0], ...sortColumns], ...columnsBefore.slice(1)],
      "the all-games view ends with the three sort columns (and running it again changes nothing); the views built on it keep their columns");
    const rowsAfter = await viewRows();
    const time = (value) => (value instanceof Date ? value.getTime() : value);
    ok(rowsAfter[0].length > 0 && rowsAfter[0].every((row) => time(row.sort_last_verified) === time(row.last_verified_at) && row.sort_name === row.name && row.sort_set_name === row.set_name),
      "each sort column holds its column's value");
    equal([rowsAfter[0].map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !sortColumns.includes(key)))), ...rowsAfter.slice(1)], rowsBefore,
      "every search view and the Sets tab show exactly the rows they showed");
    equal(await access(), searchBefore.access, "each caller sees what it saw");
    equal(await copyDrift(), 0, "the copy still matches the items");

    const samples = await all(`select a.attname as field, a.attstattarget::int as samples from pg_attribute a
      where a.attrelid = 'catalog_private.catalog_search_keys'::regclass and a.attnum > 0 and a.attstattarget >= 0
      union all select c.relname, a.attstattarget::int from pg_attribute a join pg_class c on c.oid = a.attrelid
      where c.relname in ('catalog_search_keys_product_name_search_trgm_idx', 'catalog_search_keys_series_search_trgm_idx') and a.attnum = 1
      order by 1`);
    equal(samples, ["card_number", "catalog_item_type", "catalog_search_keys_product_name_search_trgm_idx", "catalog_search_keys_series_search_trgm_idx",
      "name", "product_line", "product_type", "set_code", "set_name"].map((field) => ({ field, samples: 1000 })),
    "the ten searched fields keep 1,000 samples each (the two written as expressions through their indexes)");

    // Ordering by a sort column, Postgres sorts the matches even when told to avoid sorting: no index holds
    // that order. The plain columns can still be read in order from their index (what common words use).
    // (Which index finds the matches is the planner's choice: on these few rows it may read the whole key.)
    const indexScans = (node, found = []) => {
      if (node["Index Name"]) found.push(node["Index Name"]);
      for (const child of node.Plans || []) indexScans(child, found);
      return found;
    };
    for (const [label, order, orderIndex] of [
      ["newest first", "last_verified_at desc nulls last, name asc nulls last", "catalog_search_keys_verified_name_idx"],
      ["A-Z", "name asc nulls last", "catalog_search_keys_name_order_idx"],
      ["by set", "set_name asc nulls last, card_number asc nulls last, name asc nulls last", "catalog_search_keys_set_order_idx"],
    ]) {
      for (const where of ["true", "game <> 'pokemon'", "game = 'magic'"]) {
        const sortedOrder = order.replace(/^last_verified_at/, "sort_last_verified").replace(/^name/, "sort_name").replace(/^set_name/, "sort_set_name");
        const sorted = await planOf(`select id from public.catalog_search_all_games where ${where} and ${nameSearch("luffy")} order by ${sortedOrder} limit 30`);
        const scans = indexScans(sorted);
        ok(JSON.stringify(sorted).includes('"Node Type":"Sort"') && !scans.some((name) => /_(verified_name|name_order|set_order)_idx$/.test(name)),
          `${label} by the sort column (${where}): a sort, and no order index read (${scans.join(", ")})`);
      }
      const plain = await planOf(`select id from public.catalog_search_all_games where ${nameSearch("luffy")} order by ${order} limit 30`);
      ok(indexScans(plain).includes(orderIndex), `${label} by the plain column can still read ${orderIndex} in order`);
    }

    darkrai = await twoNumbers();
    equal(await sortNumbersOf(darkrai), [{ card_number_sort: 2147483647, card_number_sort_safe: 2147483647 }], "a two-number card reads as the largest sort number");
    ok((await all(`select * from public.catalog_search_lightweight where master_catalog_item_id = $1`, [darkrai])).length === 1, "and the views built on it read it whole");
    await db.query("delete from public.master_catalog_items where id = $1", [darkrai]);
    // Every other card's sort number is unchanged: the rows compared above hold them all.
  }
  // ---- Searches count and sort from the copy alone, and barcodes and item ids are looked up by index
  // (20261213230000_catalog_search_copy_answers_alone.sql): the copy also holds each item's app id, rarity and
  // codes, and the view looks up everything else for the rows it returns. Same rows for every caller. ----
  {
    // The identifier kinds the real table allows (20260510190000_master_catalog_market_foundation.sql).
    await db.query(`alter table public.master_catalog_identifiers drop constraint master_catalog_identifiers_identifier_type_check,
      add constraint master_catalog_identifiers_identifier_type_check check (identifier_type in ('UPC', 'EAN', 'GTIN', 'SKU', 'RETAILER_SKU', 'BEST_BUY_SKU', 'TARGET_TCIN',
        'WALMART_ITEM_ID', 'WALMART_SKU', 'GAMESTOP_SKU', 'POKEMON_CENTER_SKU', 'TCGPLAYER_PRODUCT_ID', 'TCGPLAYER_SKU_ID', 'PRICECHARTING_ID', 'POKEMONTCG_IO_ID', 'CARD_NUMBER', 'SET_CODE', 'OTHER'))`);
    // Items with every kind of code: their own, an identifier's, two kinds at once, a rejected one, none.
    const coded = async (name, fields, identifiers = []) => {
      const { id } = await one(`insert into public.master_catalog_items (catalog_item_type, name, set_name, game, language, rarity, upc, sku, tcgplayer_product_id, external_links, last_verified_at)
        values ('sealed', $1, 'Code Test', 'pokemon', 'English', $2, $3, $4, $5, $6, now()) returning id`,
      [name, fields.rarity ?? null, fields.upc ?? null, fields.sku ?? null, fields.tcgplayer ?? null, JSON.stringify(fields.links ?? {})]);
      for (const [i, [type, value, status = "source_imported"]] of identifiers.entries()) await identifier(id, type, value, status, i);
      return id;
    };
    const identifier = async (id, type, value, status = "source_imported", minutes = 0) => (await one(`insert into public.master_catalog_identifiers (catalog_item_id, identifier_type, identifier_value, status, created_at)
      values ($1, $2, $3, $4, now() + make_interval(mins => $5)) returning id`, [id, type, value, status, minutes])).id;
    const own = await coded("Code Test Own", { rarity: "Promo", upc: "0111111111111", sku: "OWN-SKU", tcgplayer: "9100001", links: { external_product_id: "EXT-1" } }, [["UPC", "0999999999999"], ["SKU", "OTHER-SKU"]]);
    const borrowed = await coded("Code Test Borrowed", { upc: "", sku: "" }, [["EAN", "0222222222222"], ["UPC", "0333333333333"], ["TARGET_TCIN", "8800001"], ["TCGPLAYER_PRODUCT_ID", "9100002"]]);
    const rejected = await coded("Code Test Rejected", {}, [["UPC", "0444444444444", "rejected"], ["GTIN", "0555555555555"], ["CARD_NUMBER", "77"]]);
    const bare = await coded("Code Test Bare", {});

    const types = async () => all(`select c.relname, a.attname, format_type(a.atttypid, a.atttypmod) as type from pg_attribute a join pg_class c on c.oid = a.attrelid
      where c.oid in ('public.catalog_search_all_games'::regclass, 'public.catalog_search_all_languages'::regclass, 'public.catalog_search_lightweight'::regclass, 'public.catalog_game_sets'::regclass)
        and a.attnum > 0 order by 1, a.attnum`);
    const grants = async () => all(`select table_schema, table_name, grantee, privilege_type from information_schema.role_table_grants
      where table_name in ('catalog_search_all_games', 'catalog_search_all_languages', 'catalog_search_lightweight', 'catalog_game_sets', 'catalog_search_keys')
        and grantee in ('anon', 'authenticated', 'service_role') order by 1, 2, 3, 4`);
    const indexNames = async () => (await all("select indexname from pg_indexes where schemaname = 'catalog_private' and tablename = 'catalog_search_keys' order by 1")).map((row) => row.indexname);
    const before = { seen: await asSeen(), types: await types(), indexes: await indexNames(), viewGrants: (await grants()).filter((row) => row.table_schema === "public") };
    const codeRow = async (id) => one("select barcode, upc, sku, external_product_id, tcgplayer_product_id from public.catalog_search_all_games where master_catalog_item_id = $1", [id]);
    const codesBefore = [await codeRow(own), await codeRow(borrowed), await codeRow(rejected), await codeRow(bare)];
    equal(codesBefore, [
      { barcode: "0111111111111", upc: "0111111111111", sku: "OWN-SKU", external_product_id: "EXT-1", tcgplayer_product_id: "9100001" },
      { barcode: "0333333333333", upc: "0333333333333", sku: "8800001", external_product_id: "8800001", tcgplayer_product_id: "9100002" },
      { barcode: "0555555555555", upc: "0555555555555", sku: null, external_product_id: null, tcgplayer_product_id: null },
      { barcode: null, upc: null, sku: null, external_product_id: null, tcgplayer_product_id: null },
    ], "before: the view shows each item's own code, else its first identifier that was not rejected");

    const migration = "20261213230000_catalog_search_copy_answers_alone.sql";
    // It stops on a view it does not know, and leaves everything as it was.
    await db.query("begin");
    await db.query("create or replace view public.catalog_search_all_games with (security_invoker = true) as " + (await one("select pg_get_viewdef('public.catalog_search_all_games'::regclass, true) d")).d.replace(/;\s*$/, " AND k.name <> 'nothing'"));
    const refusal = await db.query(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8")).then(() => "applied", (error) => error.message);
    await db.query("rollback");
    ok(/is not as 20261212230000/.test(refusal), `it refuses a search view someone else changed (${refusal.slice(0, 60)}...)`);

    await db.query("begin");
    await db.query("insert into public.catalog_price_refresh_runs (started_at) values (now() - interval '1 hour')");
    const busy = await db.query(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8")).then(() => "applied", (error) => error.message);
    await db.query("rollback");
    equal(busy, "the daily price job is running: try again when it has finished", "it does not start during the daily price job");

    const viewBefore = (await one("select pg_get_viewdef('public.catalog_search_all_games'::regclass, true) d")).d;
    await applyFile(migration);
    const codeDrift = async () => (await one(`select count(*)::int n from catalog_private.catalog_search_keys k join public.master_catalog_items m on m.id = k.id
      cross join lateral catalog_private.catalog_item_codes(m.id) c
      where (k.item_id, k.rarity, k.barcode, k.sku, k.external_product_id, k.tcgplayer_product_id)
        is distinct from (coalesce(m.legacy_product_catalog_id, m.id), m.rarity, c.barcode, c.sku, c.external_product_id, c.tcgplayer_product_id)`)).n;
    const checkSame = async (when) => {
      const now = await asSeen();
      equal(now.rows, before.seen.rows, `${when}: every search view and the Sets tab show exactly the rows they showed`);
      equal([now.counts, now.columns, now.access, await types()], [before.seen.counts, before.seen.columns, before.seen.access, before.types], `${when}: same counts, columns and types, and each caller sees what it saw`);
      equal([await copyDrift(), await codeDrift()], [0, 0], `${when}: the copy matches the items, codes included`);
    };
    await checkSame("rebuilt");
    await db.query("begin");
    await db.query(`create or replace view public.catalog_search_all_games with (security_invoker = true) as ${viewBefore}`);
    equal(await viewRows(), before.seen.rows, "undo: the view from before runs on the rebuilt copy, with the same rows");
    await db.query("rollback");
    const rebuilt = (await one("select 'catalog_private.catalog_search_keys'::regclass::oid::int o")).o;
    await applyFile(migration);
    await checkSame("run again");
    equal((await one("select 'catalog_private.catalog_search_keys'::regclass::oid::int o")).o, rebuilt, "running it again builds no second copy");
    equal(await indexNames(), [...before.indexes, ...["barcode", "external", "item_id", "sku", "tcgplayer"].map((name) => `catalog_search_keys_${name}_idx`)].sort(),
      "the rebuilt copy has the old one's indexes under their old names, and five for ids and codes");
    equal([await grants(), await one("select to_regclass('catalog_private.catalog_search_keys_next') as left_over")],
      [[...["anon", "authenticated"].map((grantee) => ({ table_schema: "catalog_private", table_name: "catalog_search_keys", grantee, privilege_type: "SELECT" })),
        ...["DELETE", "INSERT", "MAINTAIN", "REFERENCES", "SELECT", "TRIGGER", "TRUNCATE", "UPDATE"].map((privilege_type) => ({ table_schema: "catalog_private", table_name: "catalog_search_keys", grantee: "service_role", privilege_type }))]
        .filter((row) => row.privilege_type !== "MAINTAIN").concat(before.viewGrants), { left_over: null }], "same grants on the views, read-only on the copy, and nothing left over");
    equal(await asRole("anon", "select count(*) from catalog_private.catalog_search_keys"), "permission denied for schema catalog_private", "no caller can read the copy on its own");
    equal((await all(`select a.attname as field from pg_attribute a where a.attrelid = 'catalog_private.catalog_search_keys'::regclass and a.attnum > 0 and a.attstattarget = 1000
      union all select c.relname from pg_attribute a join pg_class c on c.oid = a.attrelid
      where c.relname in ('catalog_search_keys_product_name_search_trgm_idx', 'catalog_search_keys_series_search_trgm_idx') and a.attstattarget = 1000 order by 1`)).length, 9, "the searched fields keep their 1,000 samples");

    // The row rules the view asks once must not depend on the row: if this fails, the view has to join the items again.
    const rowRules = await all(`select c.relname, p.polname, pg_get_expr(p.polqual, p.polrelid) q from pg_policy p join pg_class c on c.oid = p.polrelid
      where c.relname = 'master_catalog_items' and p.polcmd in ('r', '*')`);
    const itemColumns = (await columns("master_catalog_items")).filter((name) => name !== "id");
    ok(rowRules.length >= 2 && rowRules.every((rule) => !new RegExp(`\\b(${itemColumns.join("|")}|id)\\b`).test(rule.q || "")), "no read rule on the items looks at a column, so asking it once per query is the same answer");

    // Plans: the items and prices are read for the rows returned only, and codes and ids are found by index.
    const relations = (node, found = [], below = false) => {
      if (node["Relation Name"]) found.push({ table: node["Relation Name"], index: node["Index Name"], initPlan: below });
      for (const child of node.Plans || []) relations(child, found, below || child["Parent Relationship"] === "InitPlan" || child["Parent Relationship"] === "SubPlan");
      return found;
    };
    const readBySearch = (plan) => [...new Set(relations(plan).filter((row) => !row.initPlan).map((row) => row.table))];
    const indexNamesIn = (node, found = []) => {
      if (node["Index Name"]) found.push(node["Index Name"]);
      for (const child of node.Plans || []) indexNamesIn(child, found);
      return found;
    };
    const allGames = "public.catalog_search_all_games";
    for (const [label, sql] of [
      ["a page of a word", `select * from ${allGames} where ${nameSearch("dragon")} order by sort_last_verified desc nulls last, name limit 30`],
      ["the count of a word", `select 1 from ${allGames} where ${nameSearch("dragon")} limit 1000`],
      ["a page of one game", `select * from ${allGames} where game = 'magic' and ${nameSearch("dragon")} order by sort_name limit 30`],
      ["a rarity in a set", `select * from ${allGames} where set_name = 'Foundations' and rarity = 'R' order by sort_name limit 30`],
      ["older builds' view", `select * from public.catalog_search_lightweight where ${nameSearch("dragon")} order by release_date desc nulls last limit 30`],
    ]) equal(readBySearch(await planOf(sql)), ["catalog_search_keys"], `${label} is found, sorted and counted from the copy alone`);
    for (const [label, sql, index] of [
      ["an item by its app id", `select * from public.catalog_search_lightweight where id = '${own}'`, "catalog_search_keys_item_id_idx"],
      ["a barcode", `select * from ${allGames} where barcode = '0111111111111'`, "catalog_search_keys_barcode_idx"],
      ["a SKU", `select * from ${allGames} where sku = 'OWN-SKU'`, "catalog_search_keys_sku_idx"],
      ["an outside id", `select * from ${allGames} where external_product_id = 'EXT-1'`, "catalog_search_keys_external_idx"],
      ["a TCGplayer id", `select * from ${allGames} where tcgplayer_product_id = '9100001'`, "catalog_search_keys_tcgplayer_idx"],
    ]) ok(indexNamesIn(await planOf(sql)).includes(index), `${label} is found with ${index}`);
    const anyCode = (code) => ["barcode", "upc", "sku", "tcgplayer_product_id", "external_product_id", "card_number"].map((field) => `${field} = '${code}'`).join(" or ");
    // (Without the Pokémon and English filters: on these few rows the planner would rather read their small
    // index whole. On the Dec 13 rehearsal's 195,000 items it chose the code indexes with them too.)
    const codePlan = indexNamesIn(await planOf(`select * from ${allGames} where ${anyCode("0111111111111")} limit 30`));
    ok(["barcode", "sku", "tcgplayer", "external"].every((name) => codePlan.includes(`catalog_search_keys_${name}_idx`)), `the app's barcode search uses the code indexes (${[...new Set(codePlan)].join(", ")})`);
    equal((await all(`select name from public.catalog_search_all_languages where category = 'Pokemon' and language = 'English' and (${anyCode("0333333333333")})`)).map((row) => row.name), ["Code Test Borrowed"], "and finds the item");

    // Codes follow every change to the item and to its identifiers.
    const copied = async (id) => one("select barcode, sku, external_product_id, tcgplayer_product_id, rarity from catalog_private.catalog_search_keys where id = $1", [id]);
    const stampOf = async (id) => (await one("select xmin::text x from catalog_private.catalog_search_keys where id = $1", [id])).x;
    const gtin = await identifier(bare, "GTIN", "0666666666666");
    equal((await copied(bare)).barcode, "0666666666666", "a new identifier is searchable at once");
    await identifier(bare, "UPC", "0777777777777", "source_imported", 5);
    equal((await copied(bare)).barcode, "0777777777777", "a better kind replaces it");
    await db.query("update public.master_catalog_identifiers set status = 'rejected' where catalog_item_id = $1 and identifier_type = 'UPC'", [bare]);
    equal((await copied(bare)).barcode, "0666666666666", "a rejected one gives way");
    await db.query("update public.master_catalog_identifiers set catalog_item_id = $2 where id = $1", [gtin, rejected]);
    equal([(await copied(bare)).barcode, await codeDrift()], [null, 0], "one moved to another item leaves the first, and both are right");
    await db.query("delete from public.master_catalog_identifiers where catalog_item_id = $1 and identifier_type = 'TARGET_TCIN'", [borrowed]);
    equal([(await copied(borrowed)).sku, (await copied(borrowed)).external_product_id], [null, null], "a deleted one goes");
    const still = await stampOf(bare);
    await identifier(bare, "CARD_NUMBER", "12");
    await identifier(bare, "POKEMONTCG_IO_ID", "sv1-12");
    equal(await stampOf(bare), still, "an identifier that is no code leaves the copy alone");
    await db.query("update public.master_catalog_items set upc = '0888888888888', sku = 'NEW', rarity = 'Rare', external_links = '{\"external_product_id\": \"EXT-2\"}', tcgplayer_product_id = '9100009' where id = $1", [bare]);
    equal(await copied(bare), { barcode: "0888888888888", sku: "NEW", external_product_id: "EXT-2", tcgplayer_product_id: "9100009", rarity: "Rare" }, "an item's own new codes and rarity follow");
    const steady = await stampOf(bare);
    await db.query("update public.master_catalog_items set image_url = 'https://example.test/code.jpg', external_links = external_links || '{\"shop\": 1}' where id = $1", [bare]);
    equal(await stampOf(bare), steady, "a change to a field the copy does not hold leaves it alone");
    equal([await copyDrift(), await codeDrift()], [0, 0], "after all of it the copy matches");

    // The daily job still adds cards, and their codes are searchable.
    tcgcsv.products[FOUNDATIONS].push(gameProduct(1, FOUNDATIONS, 594002, "Etali, Primal Storm", { Rarity: "R", Number: "0131" }));
    tcgcsv.prices[FOUNDATIONS].push(price(594002, "Normal", 0.75));
    await run("public.catalog_price_refresh(null, false)");
    equal([(await all(`select name from ${allGames} where tcgplayer_product_id = '594002'`)).map((row) => row.name), await findShivan("etali"), await copyDrift(), await codeDrift()],
      [["Etali, Primal Storm"], ["Etali, Primal Storm"], 0, 0], "a card the daily job adds is found by name and by TCGplayer id, and the copy matches");

    // ---- The copy's words stay in memory (20261213233000_catalog_search_copy_preload.sql). ----
    await db.query(`create table cron.calls (name text, schedule text, command text);
      create or replace function cron.schedule(text, text, text) returns bigint language sql as 'insert into cron.calls values ($1, $2, $3); select 1::bigint'`);
    await applyFile("20261213233000_catalog_search_copy_preload.sql");
    await applyFile("20261213233000_catalog_search_copy_preload.sql");
    equal(await all("select distinct * from cron.calls"), [{ name: "catalog-search-preload", schedule: "2-59/5 * * * *", command: "select catalog_private.catalog_search_preload()" }], "it is scheduled every 5 minutes under one name");
    const preload = async () => Number((await one("select catalog_private.catalog_search_preload() n")).n);
    const pages = Number((await one(`select sum(pg_relation_size(c.oid) / 8192) n from pg_class c join pg_am a on a.oid = c.relam left join pg_index i on i.indexrelid = c.oid
      where c.oid = 'catalog_private.catalog_search_keys'::regclass or (i.indrelid = 'catalog_private.catalog_search_keys'::regclass and a.amname = 'gin')`)).n);
    equal([await preload(), pages > 10], [pages, true], `it reads the copy and its word indexes (${pages} pages here)`);
    await db.query("begin");
    await db.query("insert into public.catalog_price_refresh_runs (started_at) values (now() - interval '1 hour')");
    equal(await preload(), 0, "it stands aside while the daily price job runs");
    await db.query("update public.catalog_price_refresh_runs set started_at = now() - interval '7 hours' where finished_at is null");
    equal(await preload(), pages, "a run that never finished does not stop it for good");
    await db.query("rollback");
    for (const role of ["anon", "authenticated"]) ok(/permission denied/.test(await asRole(role, "select catalog_private.catalog_search_preload()")), `${role} cannot call it`);
  }
  console.log(`catalog new sets: ${checks} checks passed`);
} finally {
  await db.end().catch(() => {});
  await admin.query(`drop database if exists ${database} with (force)`).catch(() => {});
  await admin.end().catch(() => {});
}
