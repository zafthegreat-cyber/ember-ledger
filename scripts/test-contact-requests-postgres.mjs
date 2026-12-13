import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

// Sponsor and Spark requests (20261213200000_contact_requests_inbox.sql), run on the real
// migrations it builds on. Creates and removes only its own uniquely named loopback database.
const database = `code3_test_contact_${randomUUID().replaceAll("-", "")}`;
if (!/^code3_test_contact_[a-f0-9]{32}$/.test(database)) throw new Error("Unsafe test database name refused");
const connection = { host: "127.0.0.1", port: Number(process.env.CODE3_TEST_PG_PORT || 55439), user: process.env.CODE3_TEST_PG_USER || "code3qa", database: "postgres" };
const migration = async (file) => (await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8")).replaceAll("\r", "");
const between = (text, start, end) => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, `Could not find "${start}"`);
  return text.slice(from, to);
};

const admin = new pg.Client(connection);
await admin.connect();
await admin.query(`create database ${database}`);
const db = new pg.Client({ ...connection, database });
let checks = 0;
const check = (run) => { run(); checks += 1; };
const refuses = async (promise, pattern) => { await assert.rejects(promise, pattern); checks += 1; };

try {
  await db.connect();
  await db.query(`
    do $$ begin create role anon; exception when duplicate_object then null; end $$;
    do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
    do $$ begin create role service_role; exception when duplicate_object then null; end $$;
    create schema auth; create schema storage; create schema code3_sync_private;
    -- Supabase opens every new table and function in public to these roles, so do the same here.
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users on delete cascade,not_after timestamptz);
    create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
    create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
    grant usage on schema auth to authenticated,anon,service_role;
    create table public.profiles(id uuid primary key references auth.users on delete cascade,display_name text,app_role text default 'user',user_role text default 'user',tier text default 'free',plan_tier text default 'free',beta_status text default 'not_requested',beta_access_status text default 'approved',app_access boolean default false,is_minor boolean not null default false,updated_at timestamptz default now());
    create function public.current_app_role() returns text language sql stable security definer set search_path='' as $$select coalesce((select app_role from public.profiles where id=auth.uid()),'user')$$;
    create function public.normalized_app_role(value text) returns text language sql stable as $$select case when value in ('owner','admin','moderator','beta_user') then value else 'user' end$$;
    create function public.is_admin() returns boolean language sql stable as $$select public.current_app_role() in ('owner','admin')$$;
    create function public.is_admin_or_moderator() returns boolean language sql stable as $$select public.current_app_role() in ('owner','admin','moderator')$$;
    create function public.prevent_profile_role_tier_self_update() returns trigger language plpgsql as $$begin return new; end$$;
    create table public.workspaces(id uuid primary key,owner_user_id uuid not null references auth.users on delete cascade,name text,created_by uuid references auth.users on delete set null);
    create table public.workspace_members(id uuid primary key,workspace_id uuid references public.workspaces on delete cascade,user_id uuid references auth.users on delete cascade,status text);
    create table public.workspace_memberships(id uuid primary key,workspace_id uuid references public.workspaces on delete cascade,user_id uuid references auth.users on delete cascade,email text,status text);
    create table public.workspace_invites(id uuid primary key,workspace_id uuid references public.workspaces on delete cascade,email text,status text);
    create table public.inventory_items(id uuid primary key,user_id uuid references auth.users on delete set null,workspace_id uuid references public.workspaces on delete set null,name text);
    create table code3_sync_private.workspaces(owner_id uuid primary key references auth.users,snapshot jsonb);
    create table code3_sync_private.workspace_revisions(id uuid primary key,owner_id uuid references auth.users,snapshot jsonb);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,owner_id text,owner uuid,name text);
    alter table storage.objects enable row level security;
    alter table public.profiles enable row level security;
    create policy own_profile on public.profiles for all to authenticated using(id=auth.uid()) with check(id=auth.uid());
  `);

  // The two tables and their original rules, word for word from the May migration.
  const foundation = await migration("20260514221852_beta_readiness_foundation_pack.sql");
  await db.query("create function public.set_beta_readiness_updated_at() returns trigger language plpgsql set search_path = public as $$ begin new.updated_at = now(); return new; end $$");
  await db.query(between(foundation, "create table if not exists public.kids_program_applications (", "create table if not exists public.beta_feedback ("));
  await db.query(between(foundation, "create table if not exists public.sponsor_interest (", "alter table if exists public.notification_preferences"));
  await db.query(between(foundation, 'drop policy if exists "kids_program_user_read_own"', 'drop policy if exists "beta_feedback_read_own_or_admin"'));
  await db.query(between(foundation, 'drop policy if exists "sponsor_interest_insert_public"', 'drop policy if exists "roadmap_items_admin_only"').replace(/drop policy if exists "(?!sponsor_interest)[\s\S]*$/, ""));
  await db.query("alter table public.kids_program_applications enable row level security; alter table public.sponsor_interest enable row level security");
  await db.query(await migration("20261017192845_code3_account_sessions_and_role_protection.sql"));
  await db.query(await migration("20261024234312_code3_account_deletion.sql"));
  await db.query(await migration("20261030155049_code3_open_member_registration.sql"));
  await db.query(between(await migration("20261115010000_kid_safety_server.sql"), "create or replace function public.current_user_is_minor()", "-- The app calls this when"));

  const people = Object.fromEntries(["parent", "other", "kid", "blocked", "moderator", "admin", "revoked"].map((name) => [name, { id: randomUUID(), session: randomUUID(), email: `${name}@example.test` }]));
  const service = { role: "service_role" };
  async function as(name, role = name ? "authenticated" : "anon") {
    const person = people[name];
    await db.query("reset role");
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(person
      ? { role, sub: person.id, session_id: person.session, email: person.email, exp: Date.now() / 1000 + 3600 } : { role })]);
    await db.query(`set role ${role}`);
  }
  async function asOperator(sql, values) {
    await db.query("reset role");
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(service)]);
    return db.query(sql, values);
  }
  await asOperator("select 1");
  for (const [name, person] of Object.entries(people)) {
    await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [person.id, person.email]);
    if (name !== "revoked") await db.query("insert into auth.sessions values($1,$2,null)", [person.session, person.id]);
    await db.query("insert into public.profiles(id,display_name,app_role,user_role,beta_access_status,is_minor) values($1,$2,$3,$4,$5,$6)",
      [person.id, name, ["admin", "moderator"].includes(name) ? name : "user", ["admin", "moderator"].includes(name) ? name : "user", name === "blocked" ? "suspended" : "approved", name === "kid"]);
  }

  // Why the old rules could not simply be switched on.
  await as("parent");
  await db.query("insert into public.kids_program_applications(user_id,email,consent_text,status,admin_notes) values($1,'parent@example.test','x','approved','written by the family')", [people.parent.id]);
  await asOperator("select 1");

  // Every older status is carried over, including a row that already exists.
  for (const status of ["pending_review", "denied", "suspended", "not_applied", "waitlisted", "archived"]) {
    await db.query("insert into public.kids_program_applications(email,consent_text,status,requested_access) values($1,'x',$2,'events, kids packs')", [`${status}@old.test`, status]);
  }
  const scopeBefore = (await db.query("select table_name||'.'||owner_column as entry from code3_private.account_deletion_scope()")).rows.map((row) => row.entry);
  await db.query(await migration("20261213200000_contact_requests_inbox.sql"));
  const carried = Object.fromEntries((await db.query("select email,status,requested_access from public.kids_program_applications")).rows.map((row) => [row.email, row]));
  check(() => assert.deepEqual(["parent@example.test", "pending_review@old.test", "denied@old.test", "suspended@old.test", "not_applied@old.test", "waitlisted@old.test", "archived@old.test"].map((email) => carried[email].status),
    ["invited", "interest_submitted", "not_available_yet", "not_available_yet", "archived", "waitlisted", "archived"]));
  check(() => assert.deepEqual(carried["denied@old.test"].requested_access, ["events", "kids packs"]));
  await db.query("delete from public.kids_program_applications");

  // Account deletion keeps its whole list and gains one entry.
  const scopeAfter = (await db.query("select table_name||'.'||owner_column as entry from code3_private.account_deletion_scope()")).rows.map((row) => row.entry);
  check(() => assert.deepEqual(scopeAfter.filter((entry) => entry !== "sponsor_interest.user_id"), scopeBefore));
  check(() => assert.equal(scopeAfter.length, scopeBefore.length + 1));

  // Nobody touches either table directly, admins included.
  for (const name of ["", "parent", "moderator", "admin"]) {
    for (const table of ["sponsor_interest", "kids_program_applications"]) {
      for (const sql of [`select * from public.${table}`, `insert into public.${table}(email,consent_text) values('a@b.co','x')`, `update public.${table} set admin_notes='x'`, `delete from public.${table}`, `truncate public.${table}`]) {
        await as(name);
        await refuses(db.query(sql), /permission denied/);
      }
    }
  }
  // Even if someone grants the tables again by mistake, the row rules still show nothing.
  await asOperator("insert into public.sponsor_interest(name,email,consent_text) values('Hidden','hidden@example.test','x')");
  await db.query("begin; grant all on public.sponsor_interest, public.kids_program_applications to anon, authenticated");
  for (const name of ["", "admin"]) {
    await as(name);
    const seen = await db.query("select * from public.sponsor_interest");
    check(() => assert.equal(seen.rows.length, 0));
  }
  await db.query("rollback; reset role; delete from public.sponsor_interest");

  const privileges = (await db.query(`select p.proname, n.nspname, has_function_privilege('anon',p.oid,'execute') as guest, has_function_privilege('authenticated',p.oid,'execute') as member
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where p.proname ~ '^(submit_sponsor_interest|submit_spark_request|my_spark_request|admin_(list|review|delete)_contact_request|contact_request_|spark_request_for|sponsor_interest_for)'`)).rows;
  check(() => assert.equal(privileges.length, 12));
  check(() => assert.deepEqual(privileges.filter((row) => row.guest).map((row) => row.proname), ["submit_sponsor_interest"]));
  check(() => assert.ok(privileges.every((row) => row.nspname === "public" ? row.member : !row.member && !row.guest)));

  const rpc = async (name, args = []) => (await db.query(`select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`, args)).rows[0].value;
  const sponsor = (changes = {}) => JSON.stringify({ name: "Pat Shop", email: "Pat@Shop.test", businessName: "Pat's Cards", phone: "757 555 0100", city: "Norfolk", partnershipTypes: ["Host an event", "Not a real choice"], message: "Saturday table", consentText: "Staff may contact me.", ...changes });
  const spark = (changes = {}) => JSON.stringify({ parentName: "Jo Parent", email: "parent@example.test", childAgeRange: "6_8", zipCode: "23456", collectingInterest: "A binder and a starter deck", requestedAccess: ["kids packs", "events"], agreesNoResale: true, consentText: "I am the parent or guardian.", ...changes });

  // --- Sponsor form, no account.
  await as("");
  const firstId = randomUUID();
  const receipt = await rpc("submit_sponsor_interest", [firstId, sponsor({ status: "partnered", adminNotes: "set by sender", userId: people.admin.id })]);
  check(() => assert.deepEqual(Object.keys(receipt).sort(), ["createdAt", "id"]));
  const again = await rpc("submit_sponsor_interest", [firstId, sponsor({ message: "changed" })]);
  check(() => assert.deepEqual(again, receipt));
  for (const [changes, message] of [
    [{ name: " " }, /Name is required/], [{ email: "nope" }, /valid email/], [{ consentText: "" }, /contact consent/],
    [{ message: "x".repeat(2001) }, /Message is too long/], [{ phone: "1".repeat(41) }, /Phone is too long/],
  ]) await refuses(rpc("submit_sponsor_interest", [randomUUID(), sponsor(changes)]), message);
  await refuses(rpc("submit_sponsor_interest", [randomUUID(), "[]"]), /could not be read/);
  await refuses(rpc("submit_sponsor_interest", [null, sponsor()]), /could not be read/);
  for (const name of ["submit_spark_request", "admin_list_contact_requests", "my_spark_request"]) {
    await refuses(rpc(name, name === "submit_spark_request" ? [spark()] : []), /permission denied/);
  }
  await asOperator("select 1");
  const stored = (await db.query("select * from public.sponsor_interest")).rows;
  check(() => assert.equal(stored.length, 1));
  check(() => assert.deepEqual([stored[0].status, stored[0].admin_notes, stored[0].user_id, stored[0].message, stored[0].email], ["new", null, null, "Saturday table", "Pat@Shop.test"]));
  check(() => assert.deepEqual(stored[0].partnership_types, ["Host an event"]));

  // Limits: three a day from one email, thirty an hour from guests overall.
  await as("");
  await rpc("submit_sponsor_interest", [randomUUID(), sponsor()]);
  await rpc("submit_sponsor_interest", [randomUUID(), sponsor({ email: "PAT@shop.test" })]);
  await refuses(rpc("submit_sponsor_interest", [randomUUID(), sponsor()]), /Too many requests/);
  for (let index = 0; index < 27; index += 1) await rpc("submit_sponsor_interest", [randomUUID(), sponsor({ email: `shop${index}@example.test` })]);
  await refuses(rpc("submit_sponsor_interest", [randomUUID(), sponsor({ email: "late@example.test" })]), /Too many requests/);
  await as("other");
  await rpc("submit_sponsor_interest", [randomUUID(), sponsor({ email: "business@example.test" })]);
  checks += 1; // a signed-in person is not held up by a flood of guests
  for (const name of ["blocked", "revoked"]) {
    await as(name);
    await refuses(rpc("submit_sponsor_interest", [randomUUID(), sponsor({ email: `${name}@example.test` })]), /Sign in again/);
    await refuses(rpc("submit_spark_request", [spark()]), /Sign in again/);
    await refuses(rpc("my_spark_request"), /Sign in again/);
  }

  // --- Spark form.
  await as("kid");
  await refuses(rpc("submit_spark_request", [spark()]), /parent or guardian needs to send this/);
  await refuses(rpc("submit_sponsor_interest", [randomUUID(), sponsor({ email: "kid@example.test" })]), /parent or guardian needs to send this/);
  await as("parent");
  const none = await rpc("my_spark_request");
  check(() => assert.equal(none, null));
  for (const [changes, message] of [
    [{ parentName: "" }, /guardian name is required/], [{ email: "" }, /valid email/], [{ childAgeRange: "7" }, /age range/],
    [{ requestedAccess: [] }, /at least one way/], [{ requestedAccess: ["something else"] }, /at least one way/],
    [{ collectingInterest: "" }, /what would help/], [{ collectingInterest: "Born 05/14/2019" }, /exact birthdates/], [{ collectingInterest: "Turned 7 on 5-14-19" }, /exact birthdates/],
    [{ agreesNoResale: "true" }, /Spark rules/], [{ agreesNoResale: false }, /Spark rules/], [{ consentText: " " }, /Spark rules/],
    [{ zipCode: "12 Main St" }, /ZIP code/], [{ collectingInterest: "x".repeat(1001) }, /too long/],
  ]) await refuses(rpc("submit_spark_request", [spark(changes)]), message);
  const sent = await rpc("submit_spark_request", [spark({ status: "invited", adminNotes: "mine", userId: people.other.id, childFirstName: "Sam", childName: "Sam" })]);
  check(() => assert.deepEqual([sent.status, sent.userId, sent.requestedAccess], ["interest_submitted", people.parent.id, ["kids packs", "events"]]));
  check(() => assert.ok(!Object.keys(sent).some((key) => /note|review|child(First)?Name/i.test(key))));
  const updated = await rpc("submit_spark_request", [spark({ zipCode: "" })]);
  check(() => assert.deepEqual([updated.id, updated.zipCode], [sent.id, null]));
  await as("other");
  const othersView = await rpc("my_spark_request");
  check(() => assert.equal(othersView, null));
  await asOperator("select 1");
  const family = (await db.query("select * from public.kids_program_applications")).rows;
  check(() => assert.equal(family.length, 1));
  check(() => assert.deepEqual([family[0].child_first_name, family[0].admin_notes, family[0].reason], [null, null, null]));

  // --- Admin inbox.
  for (const name of ["parent", "moderator", "kid"]) {
    await as(name);
    await refuses(rpc("admin_list_contact_requests"), /Admin access is required/);
    await refuses(rpc("admin_review_contact_request", ["spark", sent.id, "invited", null]), /Admin access is required/);
    await refuses(rpc("admin_delete_contact_request", ["spark", sent.id]), /Admin access is required/);
  }
  await as("admin");
  const inbox = await rpc("admin_list_contact_requests");
  check(() => assert.deepEqual([inbox.spark.length, inbox.sponsor.length], [1, 31]));
  check(() => assert.deepEqual([inbox.spark[0].email, inbox.sponsor.find((row) => row.id === firstId).phone], ["parent@example.test", "757 555 0100"]));
  const noted = await rpc("admin_review_contact_request", ["spark", sent.id, null, "Called on Monday"]);
  check(() => assert.deepEqual([noted.status, noted.adminNotes], ["interest_submitted", "Called on Monday"]));
  const invited = await rpc("admin_review_contact_request", ["spark", sent.id, "invited", null]);
  check(() => assert.deepEqual([invited.status, invited.adminNotes, invited.reviewedBy], ["invited", "Called on Monday", people.admin.id]));
  for (const [kind, id, status, message] of [["spark", sent.id, "approved", /Unknown status/], ["sponsor", firstId, "planned", /Unknown status/], ["other", firstId, "new", /Unknown request type/], ["spark", randomUUID(), "invited", /no longer here/], ["sponsor", randomUUID(), "new", /no longer here/]]) {
    await refuses(rpc("admin_review_contact_request", [kind, id, status, null]), message);
  }
  await refuses(rpc("admin_review_contact_request", ["spark", sent.id, null, "x".repeat(2001)]), /too long/);
  await refuses(rpc("admin_delete_contact_request", ["sponsor", firstId]), /Archive this request/);

  // The family sees the answer, not the notes, and cannot rewrite an answered request.
  await as("parent");
  const mine = await rpc("my_spark_request");
  check(() => assert.equal(mine.status, "invited"));
  check(() => assert.ok(!JSON.stringify(mine).includes("Called on Monday")));
  await refuses(rpc("submit_spark_request", [spark()]), /already answered/);
  await as("admin");
  await rpc("admin_review_contact_request", ["spark", sent.id, "archived", null]);
  await as("parent");
  const cleared = await rpc("my_spark_request");
  check(() => assert.equal(cleared, null));
  const second = await rpc("submit_spark_request", [spark()]);
  check(() => assert.notEqual(second.id, sent.id));
  await as("admin");
  await refuses(rpc("admin_review_contact_request", ["spark", sent.id, "invited", null]), /newer open request/);
  const archivedLast = await rpc("admin_list_contact_requests");
  check(() => assert.deepEqual(archivedLast.spark.map((row) => row.status), ["interest_submitted", "archived"]));
  await rpc("admin_delete_contact_request", ["spark", sent.id]);
  await rpc("admin_review_contact_request", ["sponsor", firstId, "archived", null]);
  await rpc("admin_delete_contact_request", ["sponsor", firstId]);
  const after = await rpc("admin_list_contact_requests");
  check(() => assert.ok(!after.spark.some((row) => row.id === sent.id) && !after.sponsor.some((row) => row.id === firstId)));

  // --- Deleting an account removes its requests, whichever email they were sent with, and one sent before signing up.
  await as("other");
  await rpc("submit_spark_request", [spark({ email: "other@example.test" })]);
  await asOperator("insert into public.sponsor_interest(name,email,consent_text) values('Before sign-up','OTHER@example.test','x'),('Someone else','someone@example.test','x')");
  await as("other", "service_role");
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(service)]);
  const ready = await rpc("code3_account_deletion_status", [people.other.id]);
  check(() => assert.deepEqual(ready.blockers, []));
  const job = await rpc("code3_begin_account_deletion", [people.other.id]);
  await as("other");
  await refuses(rpc("submit_spark_request", [spark()]), /Sign in again/);
  await as("other", "service_role");
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(service)]);
  await rpc("code3_finish_account_data_deletion", [people.other.id, job.lease]);
  await asOperator("select 1");
  const left = (await db.query("select name,email,user_id from public.sponsor_interest")).rows;
  check(() => assert.ok(!left.some((row) => row.user_id === people.other.id || row.name === "Before sign-up")));
  check(() => assert.ok(left.some((row) => row.name === "Someone else")));
  check(() => assert.ok(!left.some((row) => row.email === "business@example.test")));
  const familiesLeft = (await db.query("select user_id from public.kids_program_applications")).rows.map((row) => row.user_id);
  check(() => assert.deepEqual(familiesLeft, [people.parent.id]));
  await db.query("delete from auth.users where id=$1", [people.other.id]);
  // Removing an account straight from the auth screen leaves no family row without an owner.
  await db.query("delete from auth.users where id=$1", [people.parent.id]);
  const orphans = (await db.query("select count(*)::int as n from public.kids_program_applications")).rows[0].n;
  check(() => assert.equal(orphans, 0));

  console.log(`Contact request database checks: ${checks} passed`);
} finally {
  await db.end().catch(() => {});
  await admin.query(`drop database if exists ${database} with (force)`);
  await admin.end();
}
