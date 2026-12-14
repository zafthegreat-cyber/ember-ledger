import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

// App feedback and data requests (20261214030000_feedback_private_notes.sql), run on the real
// migrations it builds on. The first half shows what the May rules allowed; the second half proves
// each new rule. Creates and removes only its own uniquely named loopback database.
const database = `code3_test_feedback_${randomUUID().replaceAll("-", "")}`;
if (!/^code3_test_feedback_[a-f0-9]{32}$/.test(database)) throw new Error("Unsafe test database name refused");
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
      created_at timestamptz default now(),updated_at timestamptz default now(),last_login_at timestamptz);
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

  // The real files, word for word: the two tables and their May rules, then everything later that
  // put a rule or a trigger on them.
  await db.query(between(await migration("010_profiles_roles_tiers.sql"), "alter table public.profiles enable row level security;", "create or replace function public.prevent_profile_role_tier_self_update()"));
  const foundation = await migration("20260514221852_beta_readiness_foundation_pack.sql");
  await db.query(between(foundation, "create or replace function public.set_beta_readiness_updated_at()", "alter table if exists public.profiles"));
  await db.query(between(foundation, "create table if not exists public.beta_feedback (", "create table if not exists public.sponsor_interest ("));
  await db.query(between(foundation, "create table if not exists public.data_requests (", "create table if not exists public.app_error_logs ("));
  await db.query("alter table public.beta_feedback enable row level security; alter table public.data_requests enable row level security");
  await db.query(between(foundation, 'drop policy if exists "beta_feedback_read_own_or_admin"', 'drop policy if exists "sponsor_interest_insert_public"'));
  await db.query(between(foundation, 'drop policy if exists "data_requests_read_own_or_admin"', 'drop policy if exists "app_error_logs_admin_only"'));
  await db.query(await migration("20260516120000_shoreline_access_gate.sql"));
  await db.query(await migration("20261017192845_code3_account_sessions_and_role_protection.sql"));
  await db.query(await migration("20261024234312_code3_account_deletion.sql"));
  await db.query(await migration("20261030155049_code3_open_member_registration.sql"));
  await db.query(await migration("20261114230000_audit_feedback_relay_hardening.sql"));

  const tables = ["beta_feedback", "data_requests"];
  const names = ["sender", "other", "moderator", "admin", "owner"];
  const people = Object.fromEntries(names.map((name) => [name, { id: randomUUID(), session: randomUUID(), email: `${name}@example.test` }]));
  for (const [name, person] of Object.entries(people)) {
    const role = ["sender", "other"].includes(name) ? "user" : name;
    await asServer("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [person.id, person.email]);
    await db.query("insert into auth.sessions values($1,$2,null)", [person.session, person.id]);
    await db.query("insert into public.profiles(id,email,display_name,app_role,user_role) values($1,$2,$3,$4,$4)", [person.id, person.email, name, role]);
  }
  async function as(name) {
    const person = people[name];
    const role = name ? "authenticated" : "anon";
    await db.query("reset role");
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(person
      ? { role, sub: person.id, session_id: person.session, email: person.email, exp: Date.now() / 1000 + 3600 } : { role })]);
    await db.query(`set role ${role}`);
  }
  async function asServer(sql, values) {
    await db.query("reset role");
    await db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");
    return db.query(sql, values);
  }

  // What every app copy sends (QuickFeedback.jsx and App.jsx), in the form the data service gives it:
  // it asks for nothing from the row back.
  const send = async (name, extra = {}) => {
    const row = { id: randomUUID(), user_id: people[name]?.id || null, workspace_id: null, guest_email: name ? null : "guest@example.test", feedback_type: "Bug", page: "/home",
      title: "Something broke", description: "The button does nothing.", expected_result: null, severity: "normal", status: "new", screenshot_url: "", device_info: { kind: "bug" },
      browser_info: "Test browser", app_version: "1", related_entity_type: "quick_feedback", related_entity_id: null, ...extra };
    const keys = Object.keys(row);
    await as(name);
    const saved = await db.query(`with sent as (insert into public.beta_feedback(${keys}) values(${keys.map((_, index) => `$${index + 1}`)}) returning 1) select count(*)::int as n from sent`, Object.values(row));
    assert.equal(saved.rows[0].n, 1);
    return row;
  };
  const ask = async (name, message = "Please send my data") => {
    await as(name);
    await db.query("insert into public.data_requests(user_id,email,request_type,message,status,admin_notes) values($1,'a@b.co','data_export',$2,'completed','by the sender')", [people[name]?.id || null, message]);
  };
  const saved = async (id) => (await asServer("select * from public.beta_feedback where id=$1", [id])).rows[0];
  const teamFields = (row) => [row.status, row.admin_notes, row.reviewed_by, row.reviewed_at, row.archived_at, row.archived_by, row.discord_posted_at];
  const faked = () => ({ status: "fixed", admin_notes: "by the sender", reviewed_by: people.admin.id, reviewed_at: "2020-01-01", archived_at: "2020-01-01", archived_by: people.admin.id, discord_posted_at: "2020-01-01", created_at: "2020-01-01", updated_at: "2020-01-01" });
  const answer = async (name, id) => {
    await as(name);
    return (await db.query("update public.beta_feedback set status='reviewing',admin_notes='Private: third time this week',reviewed_by=$1,reviewed_at=now() where id=$2", [people[name].id, id])).rowCount;
  };

  // --- What the May rules allowed.
  const old = await send("sender");
  same(await answer("admin", old.id), 1);
  await as("sender");
  same((await db.query("select admin_notes,reviewed_by from public.beta_feedback")).rows, [{ admin_notes: "Private: third time this week", reviewed_by: people.admin.id }], "the sender could read the team's notes and who wrote them");
  const oldFake = await saved((await send("sender", faked())).id);
  same([oldFake.status, oldFake.admin_notes, oldFake.reviewed_by, oldFake.created_at.getFullYear()], ["fixed", "by the sender", people.admin.id, 2020], "the sender could fill in the team's fields and the date");
  for (let index = 0; index < 45; index += 1) await send("", { created_at: "2020-01-01" });
  same((await asServer("select count(*)::int as n from public.beta_feedback where user_id is null")).rows[0].n, 45, "guests got past their limit of 40 by choosing an old date");
  await ask("sender");
  await asServer("update public.data_requests set admin_notes='Private: asked twice',reviewed_by=$1", [people.admin.id]);
  await as("sender");
  same((await db.query("select admin_notes,reviewed_by from public.data_requests")).rows, [{ admin_notes: "Private: asked twice", reviewed_by: people.admin.id }], "the same for data requests");
  await ask("", "x".repeat(100_000));
  same((await asServer("select max(length(message))::int as n from public.data_requests")).rows[0].n, 100_000, "a guest could store data requests of any length");

  // --- The new rules.
  const everything = async () => Promise.all(tables.map(async (table) => (await asServer(`select * from public.${table} order by id`)).rows));
  const before = await everything();
  await asServer(await migration("20261214030000_feedback_private_notes.sql"));
  same(await everything(), before, "existing rows are unchanged");

  // Only the team reads, on both tables.
  for (const table of tables) {
    const total = (await asServer(`select count(*)::int as n from public.${table}`)).rows[0].n;
    for (const name of ["sender", "other"]) {
      await as(name);
      same((await db.query(`select * from public.${table}`)).rows, [], `${name} reads no ${table}`);
      same((await db.query(`update public.${table} set status='new'`)).rowCount, 0, `${name} changes no ${table}`);
      for (const sql of [`delete from public.${table}`, `truncate public.${table}`]) { await as(name); await refuses(db.query(sql), /permission denied/); }
    }
    for (const name of ["moderator", "admin", "owner"]) {
      await as(name);
      same((await db.query(`select count(*)::int as n from public.${table}`)).rows[0].n, total, `${name} reads all ${table}`);
      same((await db.query(`update public.${table} set admin_notes=admin_notes`)).rowCount, total, `${name} may update ${table}`);
      await refuses(db.query(`delete from public.${table}`), /permission denied/);
    }
    for (const sql of [`select id from public.${table}`, `update public.${table} set status='new'`, `delete from public.${table}`, `truncate public.${table}`]) { await as(""); await refuses(db.query(sql), /permission denied/); }
  }
  same((await asServer("select tablename,policyname,cmd from pg_policies where tablename=any($1) and permissive='PERMISSIVE' order by 1,2", [tables])).rows.map((row) => Object.values(row).join(" ")), [
    "beta_feedback beta_feedback_admin_update UPDATE", "beta_feedback beta_feedback_insert_anon INSERT", "beta_feedback beta_feedback_insert_auth INSERT", "beta_feedback beta_feedback_staff_read SELECT",
    "data_requests data_requests_admin_update UPDATE", "data_requests data_requests_staff_read SELECT"], "no other rule lets anything through");

  // Feedback is sent as before. The team's fields and the dates are the server's.
  for (const name of ["sender", "admin"]) {
    const { id, ...plain } = await send(name);
    const row = await saved(id);
    same(Object.fromEntries(Object.keys(plain).map((key) => [key, row[key]])), plain, `${name}: everything the app sends is kept`);
    same(teamFields(row), ["new", null, null, null, null, null, null]);
  }
  await asServer("delete from public.beta_feedback where user_id is null");
  for (const name of ["sender", "admin", ""]) {
    const row = await saved((await send(name, faked())).id);
    same(teamFields(row), ["new", null, null, null, null, null, null], `${name || "a guest"} can't fill in the team's fields`);
    same([row.created_at, row.updated_at].every((date) => Math.abs(Date.now() - date) < 60_000), true, "the dates are set here");
  }
  await refuses(send("sender", { user_id: people.other.id }), /row-level security/);
  await refuses(send("", { user_id: people.sender.id }), /row-level security/);
  await refuses(send("sender", { description: "x".repeat(4001) }), /beta_feedback_description_length/);
  for (let index = 0; index < 39; index += 1) await send("", { created_at: "2020-01-01" });
  await refuses(send("", { created_at: "2020-01-01" }), /Too much feedback right now/);
  same((await saved((await send("sender")).id)).status, "new", "members can still send when guests have reached their limit");

  // Nobody sends a data request with the app's public key.
  for (const name of ["", "sender", "admin"]) await refuses(ask(name), /permission denied/);

  // The sender still can't read an answer, and the answer stays when the reviewer's account goes.
  const answered = await send("sender");
  same(await answer("moderator", answered.id), 1);
  await as("sender");
  same((await db.query("select * from public.beta_feedback")).rows, []);
  await asServer("delete from auth.users where id=$1", [people.moderator.id]);
  same(teamFields(await saved(answered.id)).slice(0, 3), ["reviewing", "Private: third time this week", null], "the answer and the notes stay, without the deleted account");

  // The server's own work: the Discord relay claims a message once, and rows it adds keep their fields.
  // On Supabase the server's role skips row rules. The role is shared by every test on this Postgres,
  // so it gets the same reach here through a rule in this database only.
  await db.query("reset role; create policy test_server_reach on public.beta_feedback to service_role using (true) with check (true); set role service_role");
  await db.query("delete from public.beta_feedback where user_id is null");
  const claim = () => db.query("update public.beta_feedback set discord_posted_at=now() where id=$1 and discord_posted_at is null and created_at>=now()-interval '10 minutes' returning id,title,description", [answered.id]);
  same([(await claim()).rowCount, (await claim()).rowCount], [1, 0], "the relay still posts a message once");
  same((await db.query("insert into public.beta_feedback(feedback_type,title,description,status,admin_notes) values('Other','t','d','planned','From the server') returning status,admin_notes")).rows[0], { status: "planned", admin_notes: "From the server" });
  same((await asServer("select has_function_privilege('anon',oid,'execute') or has_function_privilege('authenticated',oid,'execute') as open from pg_proc where proname='beta_feedback_sender_fields'")).rows, [{ open: false }]);

  // Deleting an account still takes the person's feedback and data requests with it, and only theirs.
  await send("other");
  await asServer("insert into public.data_requests(user_id,request_type) values($1,'other')", [people.other.id]);
  const left = async (name) => (await asServer("select (select count(*)::int from public.beta_feedback where user_id=$1) as feedback,(select count(*)::int from public.data_requests where user_id=$1) as requests", [people[name].id])).rows[0];
  const senders = await left("sender");
  same(await left("other"), { feedback: 1, requests: 1 });
  await asServer("set role service_role");
  const job = (await db.query("select public.code3_begin_account_deletion($1) as value", [people.other.id])).rows[0].value;
  await db.query("select public.code3_finish_account_data_deletion($1,$2)", [people.other.id, job.lease]);
  same([await left("other"), await left("sender")], [{ feedback: 0, requests: 0 }, senders]);

  console.log(`Feedback and data request database checks: ${checks} passed`);
} finally {
  await db.end().catch(() => {});
  await admin.query(`drop database if exists ${database} with (force)`);
  await admin.end();
}
