import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

// What the Little Sparks form sent, and the lengths it allowed. The app has no such form any more, but copies
// opened or installed before Dec 14 2026 still send this, so the server's rules are tested against it.
const LITTLE_SPARKS_LIMITS = { guardianName: 120, email: 254, childNickname: 60, cityArea: 120, hopedProducts: 1000, applicationNote: 1000 };
const littleSparksPayload = (form) => Object.fromEntries(Object.entries(form).map(([key, value]) => [key, typeof value === "boolean" ? value : String(value ?? "").trim()]));

// Little Sparks family applications (20261213220000_little_sparks_private_review.sql), run on the
// real migrations it builds on. The first half shows what the May rules allowed; the second half
// proves each new rule. Creates and removes only its own uniquely named loopback database.
const database = `code3_test_sparks_${randomUUID().replaceAll("-", "")}`;
if (!/^code3_test_sparks_[a-f0-9]{32}$/.test(database)) throw new Error("Unsafe test database name refused");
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
const same = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks += 1; };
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
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users on delete cascade,not_after timestamptz);
    create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
    create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
    grant usage on schema auth to authenticated,anon,service_role;
    create table public.profiles(id uuid primary key references auth.users on delete cascade,email text,first_name text,last_name text,full_name text,display_name text,
      app_role text default 'user',user_role text default 'user',tier text default 'free',plan_tier text default 'free',
      beta_access_status text default 'approved',beta_access_requested_at timestamptz,beta_access_approved_at timestamptz,beta_access_approved_by uuid,beta_access_notes text,
      is_minor boolean not null default false,updated_at timestamptz default now());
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
  `);

  // The real files, word for word: the profile rules, the whole May access gate that made this
  // table, and everything later that changed who may reach it.
  await db.query(between(await migration("010_profiles_roles_tiers.sql"), "alter table public.profiles enable row level security;", "create or replace function public.prevent_profile_role_tier_self_update()"));
  const foundation = await migration("20260514221852_beta_readiness_foundation_pack.sql");
  await db.query(between(foundation, "create or replace function public.set_beta_readiness_updated_at()", "alter table if exists public.profiles"));
  await db.query(between(foundation, "create table if not exists public.kids_program_applications (", "create table if not exists public.beta_feedback ("));
  await db.query(between(foundation, "create table if not exists public.sponsor_interest (", "alter table if exists public.notification_preferences"));
  await db.query(await migration("20260516120000_shoreline_access_gate.sql"));
  await db.query(await migration("20261017192845_code3_account_sessions_and_role_protection.sql"));
  await db.query(await migration("20261024234312_code3_account_deletion.sql"));
  await db.query(await migration("20261030155049_code3_open_member_registration.sql"));
  await db.query(between(await migration("20261115010000_kid_safety_server.sql"), "create or replace function public.current_user_is_minor()", "-- The app calls this when"));
  await db.query(await migration("20261213200000_contact_requests_inbox.sql"));

  const people = Object.fromEntries(["parent", "other", "third", "kid", "blocked", "moderator", "admin", "secondadmin", "revoked"].map((name) => [name, { id: randomUUID(), session: randomUUID(), email: `${name}@example.test` }]));
  const roleOf = { admin: "admin", secondadmin: "admin", moderator: "moderator" };
  const service = { role: "service_role" };
  async function as(name) {
    const person = people[name];
    const role = name ? "authenticated" : "anon";
    await db.query("reset role");
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(person
      ? { role, sub: person.id, session_id: person.session, email: person.email, exp: Date.now() / 1000 + 3600 } : { role })]);
    await db.query(`set role ${role}`);
  }
  async function asService() {
    await db.query("reset role");
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(service)]);
    await db.query("set role service_role");
  }
  async function asOperator(sql, values) {
    await db.query("reset role");
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(service)]);
    return db.query(sql, values);
  }
  async function addPeople() {
    await asOperator("select 1");
    for (const [name, person] of Object.entries(people)) {
      await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [person.id, person.email]);
      if (name !== "revoked") await db.query("insert into auth.sessions values($1,$2,null)", [person.session, person.id]);
      await db.query("insert into public.profiles(id,email,display_name,app_role,user_role,beta_access_status,is_minor) values($1,$2,$3,$4,$4,$5,$6)",
        [person.id, person.email, name, roleOf[name] || "user", name === "blocked" ? "denied" : "approved", name === "kid"]);
    }
  }
  const stored = async (name) => (await asOperator("select * from public.little_sparks_applications where user_id=$1", [people[name].id])).rows[0];
  const profileStatus = async (name) => (await asOperator("select little_sparks_status as status from public.profiles where id=$1", [people[name].id])).rows[0].status;
  await addPeople();

  // --- What the May rules allowed. Rolled back by deleting everyone again.
  const oldSend = (name, values = {}) => db.query(`insert into public.little_sparks_applications(user_id,guardian_name,email,child_nickname,application_note,status,admin_notes,created_at)
    values($1,'Jo','jo@example.test','Sam',$2,$3,$4,$5)
    on conflict(user_id) do update set application_note=excluded.application_note,status=excluded.status,admin_notes=excluded.admin_notes returning *`,
  [people[name].id, values.note || "", values.status || "pending", values.notes || null, values.sent || "2026-12-01"]);
  await as("parent");
  const tried = (await oldSend("parent", { status: "approved", notes: "by the family", sent: "2020-01-01", note: "x".repeat(50_000) })).rows[0];
  same([tried.status, tried.admin_notes], ["pending", null], "a family could not approve itself or write notes");
  same([tried.application_note.length, tried.created_at.getFullYear()], [50_000, 2020], "any length and any sent date were accepted");
  await as("admin");
  await db.query("update public.little_sparks_applications set status='denied',admin_notes='Private: called twice' where user_id=$1", [people.parent.id]);
  same(await profileStatus("parent"), "pending", "the answer never reached the family's profile");
  await as("parent");
  const leaked = (await db.query("select * from public.little_sparks_applications")).rows[0];
  same([leaked.status, leaked.admin_notes, leaked.reviewed_by], ["denied", "Private: called twice", people.admin.id], "a family could read the private notes");
  same((await oldSend("parent")).rows[0].status, "pending", "a family could undo a denial by sending again");
  await as("admin");
  await db.query("update public.little_sparks_applications set status='approved' where user_id=$1", [people.parent.id]);
  await as("admin");
  await db.query("update public.little_sparks_applications set admin_notes='Second look' where user_id=$1", [people.parent.id]);
  await asOperator("delete from auth.users where id=$1", [people.admin.id]);
  same((await stored("parent")).status, "pending", "removing the admin who answered undid the answer");
  await db.query("delete from public.little_sparks_applications; delete from auth.users");
  for (const person of Object.values(people)) { person.id = randomUUID(); person.session = randomUUID(); }
  await addPeople();

  // --- The new rules. A row that already exists is kept as it is.
  await as("third");
  await oldSend("third", { note: "Sent before the change" });
  const before = await stored("third");
  await db.query(await migration("20261213220000_little_sparks_private_review.sql"));
  same(await stored("third"), before, "an existing request is unchanged");

  // Nobody sees or changes a row directly, admins included. Phone builds up to 40 still read the
  // table when they open: they get an empty answer, not an error that would drop the rest they load.
  same((await asOperator("select policyname from pg_policies where tablename='little_sparks_applications' and permissive='PERMISSIVE'")).rows, [], "no rule lets a row through");
  await as("");
  await refuses(db.query("select id from public.little_sparks_applications"), /permission denied/);
  for (const name of ["parent", "third", "moderator", "admin"]) {
    await as(name);
    same((await db.query("select * from public.little_sparks_applications")).rows, [], `${name} reads no rows`);
    await refuses(oldSend(name), /permission denied/);
  }
  for (const name of ["", "parent", "third", "moderator", "admin"]) {
    for (const sql of ["insert into public.little_sparks_applications(user_id,guardian_name,email,child_nickname) values(gen_random_uuid(),'a','a@b.co','x')",
      "update public.little_sparks_applications set status='approved'", "delete from public.little_sparks_applications", "truncate public.little_sparks_applications"]) {
      await as(name);
      await refuses(db.query(sql), /permission denied/);
    }
  }
  // Even if someone grants the table again by mistake, the row rules still show and accept nothing.
  await asOperator("begin; grant all on public.little_sparks_applications to anon, authenticated");
  for (const name of ["", "third", "admin"]) {
    await as(name);
    same((await db.query("select * from public.little_sparks_applications")).rows.length, 0);
    same((await db.query("update public.little_sparks_applications set status='approved'")).rowCount, 0);
  }
  await db.query("rollback; reset role");

  const privileges = (await db.query(`select p.proname, n.nspname, has_function_privilege('anon',p.oid,'execute') as guest, has_function_privilege('authenticated',p.oid,'execute') as member
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname ~ 'little_sparks_(application|for_)' order by 1`)).rows;
  same(privileges.map((row) => row.proname), ["admin_list_little_sparks_applications", "admin_review_little_sparks_application", "little_sparks_for_admin", "little_sparks_for_family", "my_little_sparks_application", "submit_little_sparks_application"]);
  same(privileges.filter((row) => row.guest || (row.nspname === "public") !== row.member), [], "guests run none; members run only the public ones");

  const rpc = async (name, args = []) => (await db.query(`select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`, args)).rows[0].value;
  const send = (form) => rpc("submit_little_sparks_application", [JSON.stringify(form)]);
  const form = (changes = {}) => littleSparksPayload({ guardianName: " Jo Parent ", email: "jo@example.test", childNickname: "Sam", childAge: "7", cityArea: "Norfolk", hopedProducts: "A starter deck", applicationNote: "First deck",
    guardianConfirmed: true, inventoryLimitedAck: true, quantityLimitAck: true, antiResaleAck: true, ...changes });

  // Who may send.
  await as("");
  await refuses(send(form()), /permission denied/);
  await refuses(rpc("my_little_sparks_application"), /permission denied/);
  for (const name of ["blocked", "revoked"]) {
    await as(name);
    await refuses(send(form()), /Sign in again/);
    same(await rpc("my_little_sparks_application"), null);
  }
  await as("kid");
  await refuses(send(form()), /parent or guardian needs to send this/);

  // What a request needs, and how long each answer may be.
  await as("parent");
  same(await rpc("my_little_sparks_application"), null);
  for (const [changes, message] of [
    [{ guardianName: " " }, /guardian name is required/], [{ email: "nope" }, /valid email/], [{ childNickname: "" }, /nickname only/],
    [{ childAge: "18" }, /age from 0 to 17/], [{ childAge: "-1" }, /age from 0 to 17/], [{ childAge: "7.5" }, /age from 0 to 17/], [{ childAge: "05/14/2019" }, /age from 0 to 17/],
    [{ guardianConfirmed: false }, /confirm the Little Sparks/], [{ inventoryLimitedAck: false }, /confirm the Little Sparks/],
    [{ quantityLimitAck: false }, /confirm the Little Sparks/], [{ antiResaleAck: false }, /confirm the Little Sparks/],
  ]) await refuses(send(form(changes)), message);
  await refuses(send({ ...form(), guardianConfirmed: "true" }), /confirm the Little Sparks/);
  await refuses(rpc("submit_little_sparks_application", ["[]"]), /could not be read/);
  await refuses(rpc("submit_little_sparks_application", [null]), /could not be read/);
  for (const [key, limit] of Object.entries(LITTLE_SPARKS_LIMITS)) {
    const filler = (length) => (key === "email" ? `${"x".repeat(length - 5)}@b.co` : "x".repeat(length));
    await refuses(send(form({ [key]: filler(limit + 1) })), /too long/);
    await db.query("begin");
    same((await send(form({ [key]: filler(limit) })))[key].length, limit, `${key} takes exactly ${limit} characters`);
    await db.query("rollback");
    await as("parent");
  }
  same(await stored("parent"), undefined, "nothing was saved by a refused request");
  // The table refuses long text too, whoever writes it.
  await refuses(asOperator("insert into public.little_sparks_applications(user_id,guardian_name,email,child_nickname,application_note) values($1,'Jo','jo@example.test','Sam',$2)", [people.parent.id, "x".repeat(1001)]), /little_sparks_applications_lengths/);

  // A family cannot choose its status, notes, reviewer, owner or sent date.
  await as("parent");
  const sent = await send({ ...form(), status: "approved", adminNotes: "mine", admin_notes: "mine", reviewedBy: people.parent.id, userId: people.other.id, id: randomUUID(), createdAt: "2020-01-01" });
  same([sent.status, sent.userId, sent.guardianName, sent.childAge], ["pending", people.parent.id, "Jo Parent", 7]);
  same(Object.keys(sent).filter((key) => /admin|review/i.test(key)), []);
  const row = await stored("parent");
  same([row.id, row.admin_notes, row.reviewed_by, row.reviewed_at, Date.now() - row.created_at < 60_000], [sent.id, null, null, null, true]);
  same(await profileStatus("parent"), "pending");

  // One request per family: sending again corrects it, and the database refuses a second row.
  await as("parent");
  const corrected = await send(form({ childAge: "", applicationNote: "Corrected", cityArea: "" }));
  same([corrected.id, corrected.childAge, corrected.cityArea, corrected.applicationNote, corrected.createdAt], [sent.id, null, null, "Corrected", sent.createdAt]);
  await refuses(asOperator("insert into public.little_sparks_applications(user_id,guardian_name,email,child_nickname) values($1,'Jo','jo@example.test','Sam')", [people.parent.id]), /little_sparks_applications_user_unique/);
  // Two taps at the same moment still make one request.
  const twin = new pg.Client({ ...connection, database });
  await twin.connect();
  await as("other");
  await twin.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role: "authenticated", sub: people.other.id, session_id: people.other.session, exp: Date.now() / 1000 + 3600 })]);
  await twin.query("set role authenticated");
  await db.query("begin");
  const firstTap = await send(form({ childNickname: "Max" }));
  const secondTap = twin.query("select public.submit_little_sparks_application($1) as value", [JSON.stringify(form({ childNickname: "Max B" }))]);
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  await db.query("commit");
  same((await secondTap).rows[0].value.id, firstTap.id);
  await twin.end();
  same((await asOperator("select count(*)::int as n from public.little_sparks_applications")).rows[0].n, 3);

  // --- The admin queue. The app shows it to the owner and admins, so the server does the same.
  for (const name of ["parent", "moderator", "kid", "revoked"]) {
    await as(name);
    await refuses(rpc("admin_list_little_sparks_applications"), /Admin access is required/);
    await refuses(rpc("admin_review_little_sparks_application", [sent.id, "approved", null]), /Admin access is required/);
  }
  await as("admin");
  const queue = await rpc("admin_list_little_sparks_applications");
  same(queue.map((entry) => entry.userId), [people.other.id, people.parent.id, people.third.id], "newest first");
  same([queue[1].guardianName, queue[1].childNickname, queue[1].email, queue[1].adminNotes], ["Jo Parent", "Sam", "jo@example.test", null]);
  const noted = await rpc("admin_review_little_sparks_application", [sent.id, null, " Private: called twice "]);
  same([noted.status, noted.adminNotes, noted.reviewedBy], ["pending", "Private: called twice", people.admin.id]);
  await refuses(rpc("admin_review_little_sparks_application", [sent.id, "invited", null]), /Unknown status/);
  await refuses(rpc("admin_review_little_sparks_application", [randomUUID(), "approved", null]), /no longer here/);
  await refuses(rpc("admin_review_little_sparks_application", [sent.id, null, "x".repeat(2001)]), /too long/);

  // Every answer: the family sees the status, never the notes, and cannot change it or its answers.
  for (const status of ["denied", "waitlist", "approved"]) {
    await as("admin");
    const answered = await rpc("admin_review_little_sparks_application", [sent.id, status, null]);
    same([answered.status, answered.adminNotes], [status, "Private: called twice"], "answering keeps the notes");
    same(await profileStatus("parent"), status, "the answer reaches the family's profile");
    await as("parent");
    const mine = await rpc("my_little_sparks_application");
    same([mine.status, mine.applicationNote], [status, "Corrected"]);
    same(/Private|admin|review/i.test(JSON.stringify(mine)), false);
    await refuses(send(form({ applicationNote: "Please look again" })), /already answered/);
    await db.query("update public.profiles set little_sparks_status='not_applied' where id=$1", [people.parent.id]);
    same([(await stored("parent")).status, await profileStatus("parent")], [status, status], "the profile copy cannot be changed either");
  }
  await as("other");
  const others = await rpc("my_little_sparks_application");
  same([others.userId, JSON.stringify(others).includes("Jo Parent") && others.childNickname === "Sam"], [people.other.id, false], "a family sees only its own");

  // Setting it back to pending lets the family correct it again, and the notes stay.
  await as("admin");
  await rpc("admin_review_little_sparks_application", [sent.id, "pending", null]);
  await as("parent");
  same((await send(form({ applicationNote: "Second version" }))).applicationNote, "Second version");
  same((await stored("parent")).admin_notes, "Private: called twice");

  // Removing the admin who answered keeps the answer and clears their name from it.
  await as("secondadmin");
  await rpc("admin_review_little_sparks_application", [sent.id, "approved", null]);
  await asOperator("delete from auth.users where id=$1", [people.secondadmin.id]);
  const kept = await stored("parent");
  same([kept.status, kept.reviewed_by, kept.admin_notes], ["approved", null, "Private: called twice"]);

  // The list holds 300; requests still waiting are never the ones left out.
  await asOperator(`with made as (insert into auth.users(id,email) select gen_random_uuid(),'many'||n||'@example.test' from generate_series(1,300) n returning id)
    insert into public.little_sparks_applications(user_id,guardian_name,email,child_nickname,status,created_at) select id,'Many','many@example.test','M','denied',now()+interval '1 day' from made`);
  await as("admin");
  const long = await rpc("admin_list_little_sparks_applications");
  same([long.length, long.filter((entry) => entry.status === "pending").length], [300, 2]);
  await asOperator("delete from auth.users where email like 'many%'");

  // Deleting an account removes its request, and a half-deleted account cannot send one.
  await asService();
  same((await rpc("code3_account_deletion_status", [people.other.id])).blockers, []);
  const job = await rpc("code3_begin_account_deletion", [people.other.id]);
  await as("other");
  await refuses(send(form()), /Sign in again|deletion is pending/);
  await asService();
  await rpc("code3_finish_account_data_deletion", [people.other.id, job.lease]);
  same(await stored("other"), undefined);
  await asOperator("delete from auth.users where id=$1", [people.parent.id]);
  same((await asOperator("select user_id from public.little_sparks_applications")).rows, [{ user_id: people.third.id }]);

  console.log(`Little Sparks database checks: ${checks} passed`);
} finally {
  await db.end().catch(() => {});
  await admin.query(`drop database if exists ${database} with (force)`);
  await admin.end();
}
