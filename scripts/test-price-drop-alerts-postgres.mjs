import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

// Price-drop alerts find the product's name by key (supabase/migrations/20261212210000_price_drop_alert_name_lookup.sql).
// The daily price job's insert into product_market_price_current fires code3_queue_price_drop_alerts for each
// price that falls; it used to read the name from catalog_search_lightweight, which no index could serve.
// This plays the same price drops through the real trigger with the function as 20261125090000 defined it,
// then with the new migration applied (twice), and checks the alerts are the same, word for word.
// Needs Postgres on 127.0.0.1:55439 (user code3qa, trust; CODE3_TEST_PG_PORT to change the port), the
// same one scripts/test-catalog-new-sets-postgres.mjs uses. Creates and removes only its own database.
const database = `code3_test_price_drop_${randomUUID().replaceAll("-", "")}`;
const connection = { host: "127.0.0.1", port: Number(process.env.CODE3_TEST_PG_PORT || 55439), user: process.env.CODE3_TEST_PG_USER || "code3qa", database: "postgres" };
const admin = new pg.Client(connection);
await admin.connect();
await admin.query(`create database ${database}`);
const db = new pg.Client({ ...connection, database });
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const equal = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const one = async (sql, parameters) => (await db.query(sql, parameters)).rows[0];
const all = async (sql, parameters) => (await db.query(sql, parameters)).rows;
const migration = (file) => readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8");
const applyFile = async (file) => { await db.query("begin"); await db.query(await migration(file)); await db.query("commit"); };

try {
  await db.connect();
  // The columns the alert reads. catalog_search_lightweight here is the live view stack for the columns the
  // old lookup used (catalog_search_all_games -> catalog_search_all_languages -> catalog_search_lightweight,
  // as 20261130030000_catalog_search_keys_private.sql and 20261130040000 leave them).
  await db.query(`
    do $$ begin create role anon; exception when duplicate_object then null; end $$;
    do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
    create table public.product_catalog(id uuid primary key default gen_random_uuid(), name text not null);
    create table public.master_catalog_items(
      id uuid primary key default gen_random_uuid(), legacy_product_catalog_id uuid unique references public.product_catalog(id),
      name text not null, product_name text, set_name text, game text not null default 'pokemon', language text not null default 'English',
      duplicate_of uuid, archived_at timestamptz);
    create schema catalog_private;
    create table catalog_private.catalog_search_keys(
      id uuid primary key references public.master_catalog_items(id) on update cascade on delete cascade,
      game text, language text, name text, product_name text, set_name text);
    create view public.catalog_search_lightweight as
      select coalesce(mci.legacy_product_catalog_id, mci.id) as id, mci.id as master_catalog_item_id, k.name,
        coalesce(nullif(k.product_name, ''), k.name) as product_name, k.set_name
      from catalog_private.catalog_search_keys k join public.master_catalog_items mci on mci.id = k.id
      where mci.archived_at is null and mci.duplicate_of is null and k.game = 'pokemon' and k.language = 'English';
    create table public.product_market_price_current(
      id uuid primary key default gen_random_uuid(), catalog_product_id uuid references public.product_catalog(id),
      market_price numeric, checked_at timestamptz not null default now());
    create table public.saved_searches(id uuid primary key default gen_random_uuid(), user_id uuid not null, query text not null, query_key text not null);
    create table public.notification_preferences(user_id uuid primary key, wishlist_matches boolean not null default true, inventory_value_changes boolean not null default true);
    create table public.notifications(id uuid primary key default gen_random_uuid(), user_id uuid not null, type text not null, channel text,
      title text, message text, action_url text, related_entity_type text, related_entity_id uuid, created_at timestamptz not null default now());
    -- The matcher and the trigger as 20261115191607_alerts_end_to_end_saved_searches.sql defines them.
    create function public.code3_saved_search_matches(p_text text) returns table (user_id uuid, query text)
      language sql stable security definer set search_path = '' as $$
      select s.user_id, s.query from public.saved_searches s
      where length(s.query_key) >= 3 and not exists (select 1 from regexp_split_to_table(s.query_key, '\\s+') w
        where length(w) > 0 and position(w in lower(coalesce(p_text, ''))) = 0) $$;`);
  // The function as 20261125090000_catalog_price_refresh.sql defines it.
  const before = /create or replace function public\.code3_queue_price_drop_alerts\(\)[\s\S]*?\$function\$;/.exec(await migration("20261125090000_catalog_price_refresh.sql"))[0];
  await db.query(before);
  await db.query(`create trigger product_market_price_current_queue_price_drop_alerts after update of market_price on public.product_market_price_current
    for each row execute function public.code3_queue_price_drop_alerts()`);

  // ---- The catalog: what the view shows, what it leaves out, and every way a name is put together. ----
  const product = async (name, item) => {
    const id = (await one("insert into public.product_catalog(name) values($1) returning id", [name])).id;
    if (item) {
      // An item is found by its legacy id, or (byOwnId) by its own id when it has none.
      const master = (await one(`insert into public.master_catalog_items(id, legacy_product_catalog_id, name, product_name, set_name, game, language, archived_at, duplicate_of)
        values(coalesce($1, gen_random_uuid()), $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [item.byOwnId ? id : null, item.byOwnId ? null : id, item.name ?? name, item.productName ?? null, item.setName ?? null,
          item.game ?? "pokemon", item.language ?? "English", item.archived ? new Date() : null, item.duplicateOf ?? null])).id;
      await db.query(`insert into catalog_private.catalog_search_keys(id, game, language, name, product_name, set_name)
        select id, game, language, name, product_name, set_name from public.master_catalog_items where id = $1`, [master]);
    }
    await db.query("insert into public.product_market_price_current(catalog_product_id, market_price) values($1, 100), ($1, 100)", [id]);
    return id;
  };
  const chewtle = await product("Chewtle", { productName: "", setName: "Shining Fates" });
  await product("Pitch Black Booster Box", { productName: "Pitch Black Booster Box (Display)", setName: "" });
  await product("Pikachu", {});
  await product("Mew ex", { setName: "151", byOwnId: true });
  await product("Farfetch'd", { setName: "Base Set", productName: "Farfetch'd (Shadowless)" });
  await product("Chewtle (archived)", { setName: "Shining Fates", archived: true });
  const duplicateOf = (await one("select id from public.master_catalog_items where legacy_product_catalog_id = $1", [chewtle])).id;
  await product("Chewtle (duplicate)", { setName: "Shining Fates", duplicateOf });
  await product("Pikachu - 025/165", { setName: "SV2a: Pokemon Card 151", language: "Japanese" });
  await product("Dark Magician", { setName: "Legend of Blue Eyes White Dragon", game: "yugioh" });
  await product("No catalog item");
  // Other games: most of the catalog, and most of what the job prices (the old lookup walked all of it).
  await db.query(`with p as (insert into public.product_catalog(name) select 'Card ' || g from generate_series(1, 30000) g returning id, name),
      m as (insert into public.master_catalog_items(legacy_product_catalog_id, name, set_name, game) select id, name, 'Set', 'yugioh' from p returning id, name, set_name, game, language)
    insert into catalog_private.catalog_search_keys(id, game, language, name, set_name) select id, game, language, name, set_name from m`);
  await db.query(`insert into public.product_market_price_current(catalog_product_id, market_price)
    select id, 100 from public.product_catalog where name like 'Card %' order by name limit 500`);
  await db.query("analyze");

  // One person per product, saving a search for exactly the name the view shows (or the item's name).
  await db.query(`insert into public.saved_searches(user_id, query, query_key)
    select gen_random_uuid(), q, q from (
      select lower(coalesce((select coalesce(nullif(c.product_name, ''), nullif(c.name, '')) || coalesce(' — ' || nullif(c.set_name, ''), '')
          from public.catalog_search_lightweight c where c.id = pc.id or c.master_catalog_item_id = pc.id limit 1),
        (select m.name from public.master_catalog_items m where m.legacy_product_catalog_id = pc.id or m.id = pc.id), pc.name)) q
      from public.product_catalog pc where pc.name not like 'Card %') s`);

  // Every price falls by half from a price checked today.
  const dropEveryPrice = async () => {
    await db.query("alter table public.product_market_price_current disable trigger product_market_price_current_queue_price_drop_alerts");
    await db.query("update public.product_market_price_current set market_price = 100, checked_at = now()");
    await db.query("alter table public.product_market_price_current enable trigger product_market_price_current_queue_price_drop_alerts");
    await db.query("delete from public.notifications");
    const started = performance.now();
    await db.query("update public.product_market_price_current set market_price = 50");
    const ms = Math.round(performance.now() - started);
    const alerts = await all(`select n.user_id, n.type, n.channel, n.title, n.message, n.action_url, n.related_entity_type, n.related_entity_id
      from public.notifications n order by n.title, n.user_id`);
    return { alerts, ms };
  };
  const alertSource = async () => (await one("select prosrc from pg_proc where oid = 'public.code3_queue_price_drop_alerts()'::regprocedure")).prosrc;
  ok((await alertSource()).includes("public.catalog_search_lightweight"), "before: the alert reads the name from catalog_search_lightweight");
  const old = await dropEveryPrice();
  equal(old.alerts.map((alert) => [alert.title, alert.message, alert.action_url]), [
    ["Price drop: Chewtle — Shining Fates", "Chewtle — Shining Fates is down 50% to $50.00 (was $100.00).", "/market?q=Chewtle"],
    ["Price drop: Farfetch'd (Shadowless) — Base Set", "Farfetch'd (Shadowless) — Base Set is down 50% to $50.00 (was $100.00).", "/market?q=Farfetch'd+(Shadowless)"],
    ["Price drop: Mew ex — 151", "Mew ex — 151 is down 50% to $50.00 (was $100.00).", "/market?q=Mew+ex"],
    ["Price drop: Pikachu", "Pikachu is down 50% to $50.00 (was $100.00).", "/market?q=Pikachu"],
    ["Price drop: Pitch Black Booster Box (Display)", "Pitch Black Booster Box (Display) is down 50% to $50.00 (was $100.00).", "/market?q=Pitch+Black+Booster+Box+(Display)"],
  ], "before: each English Pokémon product the view shows alerts once, named as the view names it; archived, duplicate, Japanese, other-game and uncatalogued products do not");

  await applyFile("20261212210000_price_drop_alert_name_lookup.sql");
  await applyFile("20261212210000_price_drop_alert_name_lookup.sql");
  ok(!/public\.catalog_search_/.test(await alertSource()), "after: the alert no longer reads the search views");
  const now = await dropEveryPrice();
  equal(now.alerts, old.alerts, "after (and after running it again): the same alerts, word for word, for the same people and products");

  // The name lookup as the function runs it, one plan for every product: each table read by its key.
  const lookup = /select coalesce\(nullif\(k\.product_name[\s\S]*?limit 1/.exec(await alertSource())[0]
    .replace("into v_name", "").replaceAll("new.catalog_product_id", () => "$1");
  await db.query(`prepare price_drop_name_lookup(uuid) as ${lookup}`);
  await db.query("set plan_cache_mode = force_generic_plan");
  const plan = (await one("explain (format json) execute price_drop_name_lookup(gen_random_uuid())"))["QUERY PLAN"][0].Plan;
  await db.query("reset plan_cache_mode");
  await db.query("deallocate price_drop_name_lookup");
  const scans = [];
  const walk = (node) => {
    if (/Scan/.test(node["Node Type"])) scans.push(`${node["Node Type"]} ${node["Relation Name"] || ""} ${node["Index Name"] || ""}`.replace(/\s+/g, " ").trim());
    (node.Plans || []).forEach(walk);
  };
  walk(plan);
  const indexes = scans.map((scan) => scan.split(" ").pop());
  ok(!scans.some((scan) => scan.startsWith("Seq Scan")) && ["master_catalog_items_pkey", "master_catalog_items_legacy_product_catalog_id_key", "catalog_search_keys_pkey"].every((name) => indexes.includes(name)),
    `the name lookup reads the items by id or legacy id and the copy by id (${scans.join("; ")})`);

  console.log(`price drop alerts: ${checks} checks passed (${await one("select count(*)::int n from public.product_market_price_current").then((row) => row.n)} price drops: ${old.ms} ms before, ${now.ms} ms after)`);
} finally {
  await db.end().catch(() => {});
  await admin.query(`drop database if exists ${database} with (force)`).catch(() => {});
  await admin.end().catch(() => {});
}
