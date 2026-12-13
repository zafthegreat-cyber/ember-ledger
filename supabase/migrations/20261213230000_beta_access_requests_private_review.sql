-- Beta access requests: private notes stay private, and a request never changes
-- who gets in (2026-12-13).
--
-- Before, from 20260516120000_shoreline_access_gate.sql (1 row live on
-- 2026-12-13, waiting, without notes):
--   * the person who asked could read the team's private notes on their own
--     request, and who wrote them;
--   * any change they made, at any time, turned the team's answer back into
--     "pending", and they could choose their own "sent" date;
--   * nothing limited how long an answer could be;
--   * every change to a request was copied onto the person's profile, which is
--     what decides who gets in. So a person an admin had blocked got back in by
--     sending a request, and deleting the account of the admin who denied a
--     request also let that person back in;
--   * an admin's own answer was the one change that never reached the profile,
--     because an admin may not write another person's profile directly.
--
-- After: nobody sees or changes a row directly. Each action is one function
-- that checks who is asking:
--   my_beta_access_request              the person who asked, without notes
--   admin_list_beta_access_requests     owner and admins
--   admin_review_beta_access_request    owner and admins
-- There is no function to send a request. Sign-up is open and the app has had no
-- form for it since 20261030155049_code3_open_member_registration.sql.
--
-- Access is decided by the profile alone, as before. It is changed with
-- admin_update_profile_beta_access (User Management in the app), by invites and
-- by roles. This file changes no profile.
begin;

-- 1. Close direct access. Row security stays on, so with no policy left that
--    allows anything, a later accidental grant still shows nothing.
alter table public.beta_access_requests enable row level security;
revoke all on public.beta_access_requests from public, anon, authenticated;
drop policy if exists "beta_access_user_read_own" on public.beta_access_requests;
drop policy if exists "beta_access_user_insert_own" on public.beta_access_requests;
drop policy if exists "beta_access_user_update_own" on public.beta_access_requests;
-- The phone apps carry their own copy of the app. Builds up to 40 read this table
-- when a member opens them, and count the whole load as failed if the read is
-- refused. With the read allowed and no policy that lets a row through, they get
-- an empty answer instead. Take this away once those builds are gone.
grant select on public.beta_access_requests to authenticated;

-- 2. Length limits.
alter table public.beta_access_requests
  add constraint beta_access_requests_lengths check (
    char_length(full_name) <= 120 and char_length(email) <= 254
    and char_length(coalesce(city_area, '')) <= 120
    and char_length(reason) <= 2000
    and char_length(coalesce(local_area_answer, '')) <= 200
    and char_length(coalesce(social_handle, '')) <= 120
    and char_length(coalesce(admin_notes, '')) <= 2000);

-- 3. A request no longer writes to the profile.
drop trigger if exists sync_beta_access_profile on public.beta_access_requests;
drop function if exists public.sync_beta_access_profile();

-- 4. Same guard as before for signed-in people. New: a change made by the
--    database itself, such as clearing a deleted reviewer, is left alone.
create or replace function public.normalize_shoreline_request_review()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (select auth.uid()) is null then
    null;
  elsif tg_op = 'INSERT' and not public.is_admin_or_moderator() then
    new.status = 'pending';
    new.admin_notes = null;
    new.reviewed_by = null;
    new.reviewed_at = null;
  elsif not public.is_admin_or_moderator() then
    new.status = 'pending';
    new.admin_notes = old.admin_notes;
    new.reviewed_by = old.reviewed_by;
    new.reviewed_at = old.reviewed_at;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    new.reviewed_by = (select auth.uid());
    new.reviewed_at = now();
  end if;
  new.updated_at = now();
  return new;
end;
$$;

-- 5. What a person may see of their own request: never the notes or the reviewer.
create or replace function code3_private.beta_access_request_for_member(p_row public.beta_access_requests)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'id', p_row.id, 'userId', p_row.user_id, 'fullName', p_row.full_name, 'email', p_row.email,
    'cityArea', p_row.city_area, 'collectorType', p_row.collector_type, 'reason', p_row.reason,
    'localAreaAnswer', p_row.local_area_answer, 'socialHandle', p_row.social_handle,
    'rulesAgreed', p_row.rules_agreed, 'status', p_row.status,
    'createdAt', p_row.created_at, 'updatedAt', p_row.updated_at)
$$;

create or replace function code3_private.beta_access_request_for_admin(p_row public.beta_access_requests)
returns jsonb language sql immutable set search_path = '' as $$
  select code3_private.beta_access_request_for_member(p_row) || jsonb_build_object(
    'adminNotes', p_row.admin_notes, 'reviewedAt', p_row.reviewed_at, 'reviewedBy', p_row.reviewed_by)
$$;

revoke all on function
  code3_private.beta_access_request_for_member(public.beta_access_requests),
  code3_private.beta_access_request_for_admin(public.beta_access_requests)
  from public, anon, authenticated;

-- 6. A person's own request. Null when there is none. A sign-in that is no
--    longer valid also gets null, as the table's own rule gave it no rows: the
--    app loads this together with other account details. The collector type has
--    to stay in it: the app turns on the kid-safe view from it.
create or replace function public.my_beta_access_request()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare saved public.beta_access_requests;
begin
  if auth.uid() is null or not public.code3_current_session_valid() then return null; end if;
  select * into saved from public.beta_access_requests where user_id = auth.uid();
  if not found then return null; end if;
  return code3_private.beta_access_request_for_member(saved);
end $$;

-- 7. Owner and admins. Newest first.
create or replace function public.admin_list_beta_access_requests()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access is required.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(code3_private.beta_access_request_for_admin(r) order by r.created_at desc)
    from public.beta_access_requests r), '[]'::jsonb);
end $$;

-- Pass null to leave the status or the notes as they are. This answers the
-- request only: it does not block anybody or let anybody in.
create or replace function public.admin_review_beta_access_request(p_id uuid, p_status text default null, p_admin_notes text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare saved public.beta_access_requests;
begin
  if not public.is_admin() then raise exception 'Admin access is required.' using errcode = '42501'; end if;
  if p_status is not null and p_status not in ('pending', 'approved', 'waitlist', 'denied') then
    raise exception 'Unknown status.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_admin_notes, '')) > 2000 then
    raise exception 'Notes are too long. Please keep them under 2000 characters.' using errcode = '22023';
  end if;
  update public.beta_access_requests set
    status = coalesce(p_status, status),
    admin_notes = case when p_admin_notes is null then admin_notes else nullif(btrim(p_admin_notes), '') end,
    reviewed_by = auth.uid(), reviewed_at = now()
    where id = p_id returning * into saved;
  if saved.id is null then raise exception 'That request is no longer here.' using errcode = 'P0002'; end if;
  return code3_private.beta_access_request_for_admin(saved);
end $$;

-- 8. New functions are open to everyone by default here, so close them first.
revoke all on function
  public.my_beta_access_request(), public.admin_list_beta_access_requests(),
  public.admin_review_beta_access_request(uuid, text, text)
  from public, anon, authenticated;
grant execute on function
  public.my_beta_access_request(), public.admin_list_beta_access_requests(),
  public.admin_review_beta_access_request(uuid, text, text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
