import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

// Beta access requests (20261213230000_beta_access_requests_private_review.sql), run on the real
// migrations it builds on, plus the open-beta trigger that is live (docs/sql/open_beta_auto_approve.sql).
// The first half shows what the May rules allowed; the second half proves each new rule.
// Creates and removes only its own uniquely named loopback database.
const database = `code3_test_access_${randomUUID().replaceAll("-", "")}`;
if (!/^code3_test_access_[a-f0-9]{32}$/.test(database)) throw new Error("Unsafe test database name refused");
const connection = { host: "127.0.0.1", port: Number(process.env.CODE3_TEST_PG_PORT || 55439), user: process.env.CODE3_TEST_PG_USER || "code3qa", database: "postgres" };
const repoFile = async (file) => (await readFile(new URL(`../${file}`, import.meta.url), "utf8")).replaceAll("\r", "");
const migration = (file) => repoFile(`supabase/migrations/${file}`);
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

  // The real files, word for word: the profile rules, the whole May access gate that made this
  // table, the admin's own access control, and everything later that changed who gets in.
  await db.query(between(await migration("010_profiles_roles_tiers.sql"), "alter table public.profiles enable row level security;", "create or replace function public.prevent_profile_role_tier_self_update()"));
  await db.query(between(await migration("20260514221852_beta_readiness_foundation_pack.sql"), "create or replace function public.set_beta_readiness_updated_at()", "alter table if exists public.profiles"));
  await db.query(await migration("20260516120000_shoreline_access_gate.sql"));
  await db.query(await migration("20260523124047_admin_beta_user_approval.sql"));
  await db.query(await migration("20261017192845_code3_account_sessions_and_role_protection.sql"));
  await db.query(await migration("20261024234312_code3_account_deletion.sql"));
  await db.query(await migration("20261030155049_code3_open_member_registration.sql"));
  await db.query(await repoFile("docs/sql/open_beta_auto_approve.sql"));

  const names = ["asker", "other", "barred", "quiet", "revoked", "moderator", "admin", "secondadmin", "owner"];
  const people = Object.fromEntries(names.map((name) => [name, {}]));
  const roleOf = { admin: "admin", secondadmin: "admin", moderator: "moderator", owner: "owner" };
  const service = { role: "service_role" };
  async function as(name) {
    const person = people[name];
    const role = name ? "authenticated" : "anon";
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
  async function startOver() {
    await asOperator("delete from public.beta_access_requests; delete from auth.users");
    for (const [name, person] of Object.entries(people)) {
      Object.assign(person, { id: randomUUID(), session: randomUUID(), email: `${name}@example.test` });
      await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [person.id, person.email]);
      if (name !== "revoked") await db.query("insert into auth.sessions values($1,$2,null)", [person.session, person.id]);
      await db.query("insert into public.profiles(id,email,display_name,app_role,user_role) values($1,$2,$3,$4,$5)", [person.id, person.email, name, roleOf[name] || "user", name === "owner" ? "admin" : roleOf[name] || "user"]);
    }
    // "barred" was blocked by an admin with the control in User Management.
    await as("admin");
    await db.query("select public.admin_update_profile_beta_access($1,'denied','Blocked: resale ring')", [people.barred.id]);
  }
  const stored = async (name) => (await asOperator("select * from public.beta_access_requests where user_id=$1", [people[name].id])).rows[0];
  const profile = async (name) => (await asOperator("select * from public.profiles where id=$1", [people[name].id])).rows[0];
  const getsIn = async (name) => { await as(name); return (await db.query("select public.has_full_app_access() as yes")).rows[0].yes; };

  // --- What the May rules allowed.
  const oldSend = (name, values = {}) => db.query(`insert into public.beta_access_requests(user_id,full_name,email,reason,collector_type,status,admin_notes,created_at)
    values($1,'Jo Asker','jo@example.test',$2,$3,$4,$5,$6)
    on conflict(user_id) do update set reason=excluded.reason,collector_type=excluded.collector_type,status=excluded.status,admin_notes=excluded.admin_notes returning *`,
  [people[name].id, values.reason || "First request", values.kind || "parent_family", values.status || "pending", values.notes || null, values.sent || "2026-12-01"]);
  await startOver();
  await as("asker");
  const tried = (await oldSend("asker", { status: "approved", notes: "by the asker", sent: "2020-01-01", reason: "x".repeat(50_000) })).rows[0];
  same([tried.status, tried.admin_notes], ["pending", null], "nobody could approve themselves or write notes");
  same([tried.reason.length, tried.created_at.getFullYear()], [50_000, 2020], "any length and any sent date were accepted");
  const asked = await profile("asker");
  await as("admin");
  await db.query("update public.beta_access_requests set status='denied',admin_notes='Private: called twice' where user_id=$1", [people.asker.id]);
  same([await profile("asker"), await getsIn("asker")], [asked, true], "an admin's answer on the request never changed the person's access");
  const leaked = (await db.query("select * from public.beta_access_requests")).rows[0];
  same([leaked.status, leaked.admin_notes, leaked.reviewed_by], ["denied", "Private: called twice", people.admin.id], "the person who asked could read the private notes and who wrote them");
  same((await db.query("update public.beta_access_requests set full_name='Someone Else',rules_agreed=true returning status")).rows[0].status, "pending", "any change by the person undid the answer");

  // Deleting the account of the admin who answered.
  await as("admin");
  await db.query("update public.beta_access_requests set status='approved' where user_id=$1", [people.asker.id]);
  await asOperator("delete from auth.users where id=$1", [people.admin.id]);
  const undone = await stored("asker");
  same([undone.status, undone.reviewed_by], ["pending", people.admin.id], "the answer was undone, and the deleted admin's id stayed on it");

  // Worse: the request wrote straight to the profile, so it could lift a block.
  await startOver();
  same(await getsIn("barred"), false);
  await as("barred");
  await oldSend("barred");
  same([(await profile("barred")).beta_status, await getsIn("barred")], ["pending", true], "a blocked person got back in by sending a request");
  await startOver();
  await asOperator("insert into public.beta_access_requests(user_id,full_name,email,reason) values($1,'Jo','jo@example.test','Hi')", [people.barred.id]);
  await as("admin");
  await db.query("update public.beta_access_requests set status='denied' where user_id=$1", [people.barred.id]);
  await db.query("select public.admin_update_profile_beta_access($1,'denied',null)", [people.barred.id]);
  same(await getsIn("barred"), false);
  await asOperator("delete from auth.users where id=$1", [people.admin.id]);
  same(await getsIn("barred"), true, "deleting the admin who denied a request let a blocked person back in");
  // --- The new rules. Rows that already exist, and everybody's access, stay as they are.
  await startOver();
  const everyProfile = async () => (await asOperator("select * from public.profiles order by id")).rows;
  const put = (name, values = {}) => asOperator(`insert into public.beta_access_requests(user_id,full_name,email,city_area,collector_type,reason,local_area_answer,social_handle,rules_agreed,status,created_at)
    values($1,'Jo Asker','jo@example.test','Norfolk, VA',$2,'Sent before the change','VA','@jo',true,$3,$4)`, [people[name].id, values.kind || "parent_family", values.status || "pending", values.sent || "2026-10-30"]);
  await put("asker");
  await put("other", { kind: "kid_collector", sent: "2026-10-29" });
  await put("revoked", { sent: "2026-10-28" });
  await as("admin");
  await db.query("update public.beta_access_requests set status='waitlist',admin_notes='Older note' where user_id=$1", [people.other.id]);
  const requestsBefore = (await asOperator("select * from public.beta_access_requests order by id")).rows;
  const before = await everyProfile();
  const access = async () => {
    const found = {};
    for (const name of names) found[name] = await getsIn(name);
    return found;
  };
  const accessBefore = await access();
  same(accessBefore, { asker: true, other: true, barred: false, quiet: true, revoked: false, moderator: true, admin: true, secondadmin: true, owner: true });
  await asOperator(await migration("20261213230000_beta_access_requests_private_review.sql"));
  same((await asOperator("select * from public.beta_access_requests order by id")).rows, requestsBefore, "existing requests are unchanged");
  const nobodyChanged = async (message) => same([await everyProfile(), await access()], [before, accessBefore], message);
  await nobodyChanged("the migration changes nobody's profile or access");

  // Nobody sees or changes a row directly, admins included. Phone builds up to 40 still read the
  // table when they open: they get an empty answer, not an error that fails the whole load.
  same((await asOperator("select policyname from pg_policies where tablename='beta_access_requests' and permissive='PERMISSIVE'")).rows, [], "no rule lets a row through");
  await as("");
  await refuses(db.query("select id from public.beta_access_requests"), /permission denied/);
  for (const name of ["asker", "barred", "moderator", "admin", "owner"]) {
    await as(name);
    same((await db.query("select * from public.beta_access_requests")).rows, [], `${name} reads no rows`);
  }
  for (const name of ["", "asker", "barred", "moderator", "admin", "owner"]) {
    for (const sql of ["insert into public.beta_access_requests(user_id,full_name,email,reason) values(auth.uid(),'a','a@b.co','x')",
      "update public.beta_access_requests set status='approved'", "delete from public.beta_access_requests", "truncate public.beta_access_requests"]) {
      await as(name);
      await refuses(db.query(sql), /permission denied/);
    }
  }
  // Even if someone grants the table again by mistake, the row rules still show and accept nothing.
  await asOperator("begin; grant all on public.beta_access_requests to anon, authenticated");
  for (const name of ["", "asker", "admin"]) {
    await as(name);
    same((await db.query("select * from public.beta_access_requests")).rows.length, 0);
    same((await db.query("update public.beta_access_requests set status='approved'")).rowCount, 0);
  }
  await as("barred");
  await refuses(db.query("insert into public.beta_access_requests(user_id,full_name,email,reason) values(auth.uid(),'a','a@b.co','x')"), /row-level security/);
  await db.query("rollback; reset role");

  const privileges = (await db.query(`select p.proname, n.nspname, has_function_privilege('anon',p.oid,'execute') as guest, has_function_privilege('authenticated',p.oid,'execute') as member
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname ~ 'beta_access_(request|profile$)' order by 1`)).rows;
  same(privileges.map((row) => row.proname), ["admin_list_beta_access_requests", "admin_review_beta_access_request", "beta_access_request_for_admin", "beta_access_request_for_member", "my_beta_access_request"], "nothing else is left, the copy to the profile included");
  same(privileges.filter((row) => row.guest || (row.nspname === "public") !== row.member), [], "guests run none; members run only the public ones");

  const rpc = async (name, args = []) => (await db.query(`select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`, args)).rows[0].value;
  const asked2 = await stored("asker");

  // A person's own request: everything they wrote, never the notes or who answered.
  await as("");
  await refuses(rpc("my_beta_access_request"), /permission denied/);
  await as("revoked");
  same(await rpc("my_beta_access_request"), null, "a sign-in that has ended sees nothing");
  await as("quiet");
  same(await rpc("my_beta_access_request"), null, "null when there is no request");
  await as("other");
  const kid = await rpc("my_beta_access_request");
  same([kid.userId, kid.status, kid.collectorType], [people.other.id, "waitlist", "kid_collector"], "the kid-safe view can still tell");
  same(/Older note|admin|review/i.test(JSON.stringify(kid)), false);
  await as("asker");
  const mine = await rpc("my_beta_access_request");
  same([mine.id, mine.fullName, mine.email, mine.cityArea, mine.reason, mine.localAreaAnswer, mine.socialHandle, mine.rulesAgreed],
    [asked2.id, "Jo Asker", "jo@example.test", "Norfolk, VA", "Sent before the change", "VA", "@jo", true]);

  // The queue and the answers are for the owner and admins, as in the app.
  for (const name of ["asker", "barred", "moderator", "revoked"]) {
    await as(name);
    await refuses(rpc("admin_list_beta_access_requests"), /Admin access is required/);
    await refuses(rpc("admin_review_beta_access_request", [mine.id, "approved", null]), /Admin access is required/);
  }
  await as("");
  await refuses(rpc("admin_list_beta_access_requests"), /permission denied/);
  await refuses(rpc("admin_review_beta_access_request", [mine.id, "approved", null]), /permission denied/);
  for (const name of ["admin", "owner"]) {
    await as(name);
    const queue = await rpc("admin_list_beta_access_requests");
    same(queue.map((entry) => entry.userId), [people.asker.id, people.other.id, people.revoked.id], "newest first");
    same([queue[1].adminNotes, queue[1].reviewedBy, queue[0].adminNotes], ["Older note", people.admin.id, null]);
  }
  await as("admin");
  await refuses(rpc("admin_review_beta_access_request", [mine.id, "paused", null]), /Unknown status/);
  await refuses(rpc("admin_review_beta_access_request", [randomUUID(), "approved", null]), /no longer here/);
  await refuses(rpc("admin_review_beta_access_request", [mine.id, null, "x".repeat(2001)]), /too long/);
  const noted = await rpc("admin_review_beta_access_request", [mine.id, null, " Private: called twice "]);
  same([noted.status, noted.adminNotes, noted.reviewedBy], ["pending", "Private: called twice", people.admin.id]);
  await nobodyChanged("a note changes nobody's access");

  // Every answer: it is kept with its notes, the person sees the status only, and nobody's access moves.
  for (const status of ["denied", "waitlist", "pending", "approved"]) {
    await as("admin");
    const answered = await rpc("admin_review_beta_access_request", [mine.id, status, null]);
    same([answered.status, answered.adminNotes], [status, "Private: called twice"], "answering keeps the notes");
    await nobodyChanged(`"${status}" changes nobody's access`);
    await as("asker");
    const seen = await rpc("my_beta_access_request");
    same([seen.status, /Private|admin|review/i.test(JSON.stringify(seen))], [status, false]);
  }
  await as("admin");
  same((await rpc("admin_review_beta_access_request", [mine.id, null, ""])).adminNotes, null, "an emptied note is removed");
  await rpc("admin_review_beta_access_request", [mine.id, null, "x".repeat(2000)]);

  // A blocked person stays blocked, whatever happens to their request.
  await put("barred");
  await nobodyChanged("a request does not let a blocked person in");
  const barred = await stored("barred");
  for (const status of ["pending", "waitlist", "approved"]) {
    await as("admin");
    await rpc("admin_review_beta_access_request", [barred.id, status, null]);
    same(await getsIn("barred"), false, `"${status}" on a request does not lift a block`);
  }
  // The control in User Management still does what it says, both ways, and leaves the request alone.
  await as("admin");
  await db.query("select public.admin_update_profile_beta_access($1,'approved',null)", [people.barred.id]);
  same(await getsIn("barred"), true);
  await as("admin");
  await db.query("select public.admin_update_profile_beta_access($1,'denied','Blocked: resale ring')", [people.barred.id]);
  same([await getsIn("barred"), (await stored("barred")).status], [false, "approved"]);

  // Deleting the admin who answered keeps the answer, clears their name from it, and lets nobody in or out.
  await as("secondadmin");
  await rpc("admin_review_beta_access_request", [barred.id, "denied", "Second look"]);
  await rpc("admin_review_beta_access_request", [mine.id, "approved", "Fine"]);
  const othersBefore = (await everyProfile()).filter((row) => row.id !== people.secondadmin.id);
  await asOperator("delete from auth.users where id=$1", [people.secondadmin.id]);
  for (const [name, status, note] of [["barred", "denied", "Second look"], ["asker", "approved", "Fine"]]) {
    const kept = await stored(name);
    same([kept.status, kept.reviewed_by, kept.admin_notes], [status, null, note]);
  }
  same(await everyProfile(), othersBefore);
  same([await getsIn("barred"), await getsIn("asker")], [false, true]);

  // The table refuses long text, whoever writes it, and still holds one request per person.
  const limits = { full_name: 120, email: 254, city_area: 120, reason: 2000, local_area_answer: 200, social_handle: 120, admin_notes: 2000 };
  for (const [column, limit] of Object.entries(limits)) {
    await asOperator(`update public.beta_access_requests set ${column}=$2 where user_id=$1`, [people.asker.id, "x".repeat(limit)]);
    same((await stored("asker"))[column].length, limit, `${column} takes ${limit} characters`);
    await refuses(asOperator(`update public.beta_access_requests set ${column}=$2 where user_id=$1`, [people.asker.id, "x".repeat(limit + 1)]), /beta_access_requests_lengths/);
  }
  await refuses(put("asker"), /beta_access_requests_user_unique/);

  // Signing up still gives access without a request.
  const newcomer = people.newcomer = { id: randomUUID(), session: randomUUID(), email: "newcomer@example.test" };
  await asOperator("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [newcomer.id, newcomer.email]);
  await db.query("insert into auth.sessions values($1,$2,null)", [newcomer.session, newcomer.id]);
  await db.query("insert into public.profiles(id,email,beta_access_status) values($1,$2,'not_requested')", [newcomer.id, newcomer.email]);
  same(await getsIn("newcomer"), true);

  // Deleting an account removes its request.
  await asOperator("set role service_role");
  same((await rpc("code3_account_deletion_status", [people.other.id])).blockers, []);
  const job = await rpc("code3_begin_account_deletion", [people.other.id]);
  await rpc("code3_finish_account_data_deletion", [people.other.id, job.lease]);
  same(await stored("other"), undefined);
  await asOperator("delete from auth.users where id=$1", [people.asker.id]);
  same((await asOperator("select user_id from public.beta_access_requests order by created_at")).rows.map((row) => row.user_id), [people.revoked.id, people.barred.id]);

  console.log(`Beta access request database checks: ${checks} passed`);
} finally {
  await db.end().catch(() => {});
  await admin.query(`drop database if exists ${database} with (force)`);
  await admin.end();
}
