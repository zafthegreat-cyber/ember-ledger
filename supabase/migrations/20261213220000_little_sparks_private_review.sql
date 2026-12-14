-- Little Sparks family applications: private notes stay private (2026-12-13).
--
-- Before, from 20260516120000_shoreline_access_gate.sql (0 rows live on
-- 2026-12-13). A trigger already kept a family from approving itself, but:
--   * a family could read the team's private notes on its own row, and who
--     reviewed it;
--   * sending again turned any answer, "denied" included, back into "pending",
--     and a family could change its answers after it was approved;
--   * a family could choose its own "sent" date;
--   * nothing limited how long an answer could be;
--   * an admin's answer never reached the family's profile, because an admin
--     may not write another person's profile directly;
--   * deleting the account of the admin who answered turned every request they
--     had answered back into "pending".
--
-- After: nobody sees or changes a row directly. Each action is one function
-- that checks who is asking:
--   submit_little_sparks_application         signed-in parent or guardian account
--   my_little_sparks_application             the family that sent it, without notes
--   admin_list_little_sparks_applications    owner and admins
--   admin_review_little_sparks_application   owner and admins
--
-- One request per family account, as before (little_sparks_applications_user_unique).
-- A family can correct it until the team answers. After that only the team can
-- change it; setting it back to "pending" lets the family edit it again.
--
-- Needs 20261213200000_contact_requests_inbox.sql for its shared text checks.
begin;

-- 1. Close direct access. Row security stays on, so with no policy left that
--    allows anything, a later accidental grant still shows nothing.
alter table public.little_sparks_applications enable row level security;
revoke all on public.little_sparks_applications from public, anon, authenticated;
drop policy if exists "little_sparks_user_read_own" on public.little_sparks_applications;
drop policy if exists "little_sparks_user_insert_own" on public.little_sparks_applications;
drop policy if exists "little_sparks_user_update_own" on public.little_sparks_applications;
-- The phone apps carry their own copy of the app. Builds up to 40 read this table
-- when a member opens them, together with the account's access request, and lose
-- both if the read is refused. With the read allowed and no policy that lets a row
-- through, they get an empty answer instead. Take this away once those builds are gone.
grant select on public.little_sparks_applications to authenticated;

-- 2. Length limits. The child's age (0 to 17) already has its own check.
alter table public.little_sparks_applications
  add constraint little_sparks_applications_lengths check (
    char_length(guardian_name) <= 120 and char_length(email) <= 254
    and char_length(child_nickname) <= 60
    and char_length(coalesce(city_area, '')) <= 120
    and char_length(coalesce(hoped_products, '')) <= 1000
    and char_length(coalesce(application_note, '')) <= 1000
    and char_length(coalesce(admin_notes, '')) <= 2000);

-- 3. Same guard as before for signed-in people. New: a change made by the
--    database itself, such as clearing a deleted reviewer, is left alone.
create or replace function public.normalize_little_sparks_review()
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

-- 4. What a family may see of its own request: never the notes or the reviewer.
create or replace function code3_private.little_sparks_for_family(p_row public.little_sparks_applications)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'id', p_row.id, 'userId', p_row.user_id, 'guardianName', p_row.guardian_name, 'email', p_row.email,
    'childNickname', p_row.child_nickname, 'childAge', p_row.child_age, 'cityArea', p_row.city_area,
    'hopedProducts', p_row.hoped_products, 'applicationNote', p_row.application_note,
    'guardianConfirmed', p_row.guardian_confirmed, 'inventoryLimitedAck', p_row.inventory_limited_ack,
    'quantityLimitAck', p_row.quantity_limit_ack, 'antiResaleAck', p_row.anti_resale_ack,
    'status', p_row.status, 'createdAt', p_row.created_at, 'updatedAt', p_row.updated_at)
$$;

create or replace function code3_private.little_sparks_for_admin(p_row public.little_sparks_applications)
returns jsonb language sql immutable set search_path = '' as $$
  select code3_private.little_sparks_for_family(p_row) || jsonb_build_object(
    'adminNotes', p_row.admin_notes, 'reviewedAt', p_row.reviewed_at, 'reviewedBy', p_row.reviewed_by)
$$;

revoke all on function
  code3_private.little_sparks_for_family(public.little_sparks_applications),
  code3_private.little_sparks_for_admin(public.little_sparks_applications)
  from public, anon, authenticated;

-- 5. Send a request. Signed-in adults only. Sending again before the team has
--    answered corrects the same request.
create or replace function public.submit_little_sparks_application(p_application jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  contact_name text;
  contact_email text;
  nickname text;
  age text;
  city text;
  products text;
  note text;
  saved public.little_sparks_applications;
begin
  if actor is null or not public.has_full_app_access() then
    raise exception 'Sign in again to send this request.' using errcode = '42501';
  end if;
  if public.current_user_is_minor() then
    raise exception 'A parent or guardian needs to send this from their own account.' using errcode = '42501';
  end if;
  if p_application is null or jsonb_typeof(p_application) <> 'object' then
    raise exception 'The request could not be read.' using errcode = '22023';
  end if;
  contact_name := code3_private.contact_request_text(p_application, 'guardianName', 120, 'Parent or guardian name');
  contact_email := code3_private.contact_request_email(p_application);
  nickname := code3_private.contact_request_text(p_application, 'childNickname', 60, 'Nickname');
  age := code3_private.contact_request_text(p_application, 'childAge', 10, 'Child age');
  city := code3_private.contact_request_text(p_application, 'cityArea', 120, 'City');
  products := code3_private.contact_request_text(p_application, 'hopedProducts', 1000, 'The list of products');
  note := code3_private.contact_request_text(p_application, 'applicationNote', 1000, 'The note');
  if contact_name is null then raise exception 'Parent or guardian name is required.' using errcode = '22023'; end if;
  if nickname is null then raise exception 'Use a child first name or nickname only.' using errcode = '22023'; end if;
  if age is not null and age !~ '^(1[0-7]|[0-9])$' then
    raise exception 'Enter an age from 0 to 17, or leave it blank.' using errcode = '22023';
  end if;
  if p_application->'guardianConfirmed' is distinct from 'true'::jsonb
    or p_application->'inventoryLimitedAck' is distinct from 'true'::jsonb
    or p_application->'quantityLimitAck' is distinct from 'true'::jsonb
    or p_application->'antiResaleAck' is distinct from 'true'::jsonb then
    raise exception 'Please confirm the Little Sparks parent and program rules.' using errcode = '22023';
  end if;

  -- One at a time per family, so two taps cannot pass each other.
  perform pg_advisory_xact_lock(hashtextextended('code3-little-sparks:' || actor::text, 0));
  select * into saved from public.little_sparks_applications where user_id = actor for update;
  if found and saved.status <> 'pending' then
    raise exception 'The team has already answered this request. To change it, email support@code3tcg.com.' using errcode = '55000';
  end if;
  if found then
    update public.little_sparks_applications set
      guardian_name = contact_name, email = contact_email, child_nickname = nickname, child_age = age::integer,
      city_area = city, hoped_products = products, application_note = note
      where id = saved.id returning * into saved;
  else
    insert into public.little_sparks_applications
      (user_id, guardian_name, email, child_nickname, child_age, city_area, hoped_products, application_note,
       guardian_confirmed, inventory_limited_ack, quantity_limit_ack, anti_resale_ack)
    values (actor, contact_name, contact_email, nickname, age::integer, city, products, note, true, true, true, true)
    returning * into saved;
  end if;
  return code3_private.little_sparks_for_family(saved);
end $$;

-- 6. A family's own request. Null when there is none. A sign-in that is no
--    longer valid also gets null, as the table's own rule gave it no rows: the
--    app loads this together with other account details.
create or replace function public.my_little_sparks_application()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare saved public.little_sparks_applications;
begin
  if auth.uid() is null or not public.code3_current_session_valid() then return null; end if;
  select * into saved from public.little_sparks_applications where user_id = auth.uid();
  if not found then return null; end if;
  return code3_private.little_sparks_for_family(saved);
end $$;

-- 7. Owner and admins. Newest first. If there are ever more than 300, the ones
--    still waiting for an answer are kept in the list.
create or replace function public.admin_list_little_sparks_applications()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access is required.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(code3_private.little_sparks_for_admin(r) order by r.created_at desc)
    from (select * from public.little_sparks_applications
      order by (status = 'pending') desc, created_at desc limit 300) r), '[]'::jsonb);
end $$;

-- Pass null to leave the status or the notes as they are.
create or replace function public.admin_review_little_sparks_application(p_id uuid, p_status text default null, p_admin_notes text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare saved public.little_sparks_applications;
begin
  if not public.is_admin() then raise exception 'Admin access is required.' using errcode = '42501'; end if;
  if p_status is not null and p_status not in ('pending', 'approved', 'waitlist', 'denied') then
    raise exception 'Unknown status.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_admin_notes, '')) > 2000 then
    raise exception 'Notes are too long. Please keep them under 2000 characters.' using errcode = '22023';
  end if;
  update public.little_sparks_applications set
    status = coalesce(p_status, status),
    admin_notes = case when p_admin_notes is null then admin_notes else nullif(btrim(p_admin_notes), '') end,
    reviewed_by = auth.uid(), reviewed_at = now()
    where id = p_id returning * into saved;
  if saved.id is null then raise exception 'That request is no longer here.' using errcode = 'P0002'; end if;
  return code3_private.little_sparks_for_admin(saved);
end $$;

-- 8. New functions are open to everyone by default here, so close them first.
revoke all on function
  public.submit_little_sparks_application(jsonb), public.my_little_sparks_application(),
  public.admin_list_little_sparks_applications(), public.admin_review_little_sparks_application(uuid, text, text)
  from public, anon, authenticated;
grant execute on function
  public.submit_little_sparks_application(jsonb), public.my_little_sparks_application(),
  public.admin_list_little_sparks_applications(), public.admin_review_little_sparks_application(uuid, text, text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
