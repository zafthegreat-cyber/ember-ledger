-- Partner (sponsor) and Spark family requests reach the team (2026-12-13).
--
-- Before: both forms saved to the person's own device only. The tables below
-- were created in May 2026 and never used (0 rows live on 2026-12-13). Their
-- rules were not safe to switch on as they were:
--   * a family could save its own request as "approved" and could read the
--     private admin notes on it;
--   * anyone could add any number of sponsor rows, of any length;
--   * a member's sponsor request was only removed with their account if they had
--     typed the account's own email on the form.
--
-- After: nobody reads or writes either table directly. Each action is one
-- function that checks who is asking:
--   submit_sponsor_interest        anyone except child accounts, limited
--   submit_spark_request           signed-in parent or guardian account
--   my_spark_request               the family that sent it, without admin notes
--   admin_list_contact_requests    owner and admins
--   admin_review_contact_request   owner and admins
--   admin_delete_contact_request   owner and admins, archived requests only
--
-- The Spark function has no field for a child's name and refuses birthdates.
begin;

-- 1. Close direct access. Row security stays on, so with no policy left that
--    allows anything, a later accidental grant still shows nothing.
alter table public.sponsor_interest enable row level security;
alter table public.kids_program_applications enable row level security;
revoke all on public.sponsor_interest, public.kids_program_applications from public, anon, authenticated;
drop policy if exists "sponsor_interest_insert_public" on public.sponsor_interest;
drop policy if exists "sponsor_interest_admin_read" on public.sponsor_interest;
drop policy if exists "sponsor_interest_admin_update" on public.sponsor_interest;
drop policy if exists "kids_program_user_read_own" on public.kids_program_applications;
drop policy if exists "kids_program_user_insert_own" on public.kids_program_applications;
drop policy if exists "kids_program_admin_update" on public.kids_program_applications;

-- 2. Columns.
alter table public.sponsor_interest
  add column if not exists user_id uuid references auth.users(id) on delete cascade;
create index if not exists sponsor_interest_user_idx
  on public.sponsor_interest (user_id) where user_id is not null;

-- A family's row goes with the account instead of staying behind without an owner.
alter table public.kids_program_applications
  drop constraint if exists kids_program_applications_user_id_fkey;
alter table public.kids_program_applications
  add constraint kids_program_applications_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete cascade;

alter table public.kids_program_applications
  alter column requested_access type jsonb
    using coalesce(to_jsonb(string_to_array(requested_access, ', ')), '[]'::jsonb);
alter table public.kids_program_applications
  alter column requested_access set default '[]'::jsonb,
  alter column requested_access set not null;

-- 3. Use the statuses the app shows. Rows from any older copy are carried over.
alter table public.kids_program_applications
  drop constraint if exists kids_program_applications_status_check;
drop index if exists public.kids_program_one_active_email_idx;
update public.kids_program_applications set status = case status
    when 'pending_review' then 'interest_submitted'
    when 'approved' then 'invited'
    when 'denied' then 'not_available_yet'
    when 'suspended' then 'not_available_yet'
    when 'not_applied' then 'archived'
    else status end
  where status in ('pending_review', 'approved', 'denied', 'suspended', 'not_applied');
alter table public.kids_program_applications
  alter column status set default 'interest_submitted';
alter table public.kids_program_applications
  add constraint kids_program_applications_status_check
  check (status in ('interest_submitted', 'waitlisted', 'invited', 'fulfilled', 'not_available_yet', 'archived'));
-- One open request per family account.
create unique index if not exists kids_program_one_open_request_idx
  on public.kids_program_applications (user_id)
  where status in ('interest_submitted', 'waitlisted', 'invited');

-- 4. Length limits.
alter table public.sponsor_interest
  add constraint sponsor_interest_lengths check (
    char_length(name) <= 120 and char_length(email) <= 254
    and char_length(coalesce(business_name, '')) <= 160
    and char_length(coalesce(phone, '')) <= 40
    and char_length(coalesce(website_url, '')) <= 300
    and char_length(coalesce(city, '')) <= 120
    and char_length(coalesce(message, '')) <= 2000
    and char_length(consent_text) <= 500
    and char_length(coalesce(admin_notes, '')) <= 2000);
alter table public.kids_program_applications
  add constraint kids_program_applications_lengths check (
    char_length(coalesce(parent_name, '')) <= 120 and char_length(email) <= 254
    and char_length(coalesce(child_first_name, '')) <= 60
    and char_length(coalesce(child_age_range, '')) <= 20
    and char_length(coalesce(zip_code, '')) <= 10
    and char_length(coalesce(favorite_pokemon, '')) <= 200
    and char_length(coalesce(collecting_interest, '')) <= 1000
    and char_length(coalesce(reason, '')) <= 1000
    and char_length(consent_text) <= 500
    and char_length(coalesce(admin_notes, '')) <= 2000);

-- 5. Account deletion. The list is the one from 20261024234312 plus
--    sponsor_interest, so a request is found by account as well as by email
--    (finish_account_data_deletion already matches sponsor rows by email).
--    The write guard matches the other listed tables.
create or replace function code3_private.account_deletion_scope()
returns table(table_name text, owner_column text) language sql immutable security invoker set search_path = '' as $$
values
 ('listing_messages','sender_user_id'),('listing_messages','recipient_user_id'),
 ('listing_reports','reporter_user_id'),('seller_reviews','reviewer_user_id'),
 ('marketplace_listings','seller_user_id'),('seller_profiles','user_id'),
 ('saved_listings','user_id'),('sales_records','user_id'),('business_expenses','user_id'),
 ('mileage_trips','user_id'),('receipt_records','user_id'),('deal_finder_sessions','user_id'),
 ('scanner_intake_sessions','user_id'),('marketplace_listing_channels','user_id'),
 ('kid_community_projects','user_id'),('inventory_items','user_id'),('user_inventory','user_id'),
 ('vehicles','user_id'),('app_user_preferences','user_id'),('notification_preferences','user_id'),
 ('notifications','user_id'),('ai_assist_events','user_id'),('store_user_watchlist','user_id'),
 ('store_reports','user_id'),('store_guesses','user_id'),('user_trust_profiles','user_id'),
 ('user_suggestions','user_id'),('store_suggestions','user_id'),('catalog_suggestions','user_id'),
 ('sku_suggestions','user_id'),('retailer_product_suggestions','user_id'),('scout_report_reviews','user_id'),
 ('store_intelligence_suggestions','user_id'),('universal_data_suggestions','user_id'),
 ('beta_access_requests','user_id'),('beta_invites','claimed_by'),('little_sparks_applications','user_id'),('kids_program_applications','user_id'),
 ('sponsor_interest','user_id'),
 ('beta_feedback','user_id'),('data_requests','user_id'),('app_error_logs','user_id'),
 ('app_activity_events','user_id'),('campaign_visits','user_id'),('audit_logs','actor_user_id'),
 ('admin_user_notes','subject_user_id'),('beta_admin_notes','target_user_id'),
 ('workspace_members','user_id'),('workspace_memberships','user_id'),
 ('user_profiles','user_id'),('profiles','id')
$$;
revoke all on function code3_private.account_deletion_scope() from public, anon, authenticated;

drop trigger if exists code3_deletion_write_guard on public.sponsor_interest;
create trigger code3_deletion_write_guard before insert or update on public.sponsor_interest
  for each row execute function code3_private.guard_account_deletion_writes();

-- 6. Shared checks.
create or replace function code3_private.contact_request_choices(p_value jsonb, p_allowed text[])
returns jsonb language plpgsql immutable set search_path = '' as $$
declare result jsonb;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'array' then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(allowed.choice order by allowed.place), '[]'::jsonb) into result
    from unnest(p_allowed) with ordinality as allowed(choice, place)
    where p_value ? allowed.choice;
  return result;
end $$;

create or replace function code3_private.contact_request_text(p_request jsonb, p_key text, p_limit integer, p_label text)
returns text language plpgsql immutable set search_path = '' as $$
declare result text := btrim(coalesce(p_request->>p_key, ''));
begin
  if char_length(result) > p_limit then
    raise exception '% is too long. Please keep it under % characters.', p_label, p_limit using errcode = '22023';
  end if;
  return nullif(result, '');
end $$;

create or replace function code3_private.contact_request_email(p_request jsonb)
returns text language plpgsql immutable set search_path = '' as $$
declare result text := code3_private.contact_request_text(p_request, 'email', 254, 'Email');
begin
  if result is null or result !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'A valid email is required.' using errcode = '22023';
  end if;
  return result;
end $$;

-- What a family may see of its own request. Admin notes are never included.
create or replace function code3_private.spark_request_for_family(p_row public.kids_program_applications)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'id', p_row.id, 'userId', p_row.user_id, 'parentName', p_row.parent_name, 'email', p_row.email,
    'childAgeRange', p_row.child_age_range, 'zipCode', p_row.zip_code,
    'collectingInterest', p_row.collecting_interest, 'requestedAccess', p_row.requested_access,
    'consentText', p_row.consent_text, 'status', p_row.status,
    'createdAt', p_row.created_at, 'updatedAt', p_row.updated_at)
$$;

create or replace function code3_private.spark_request_for_admin(p_row public.kids_program_applications)
returns jsonb language sql immutable set search_path = '' as $$
  select code3_private.spark_request_for_family(p_row) || jsonb_build_object(
    'adminNotes', p_row.admin_notes, 'reviewedAt', p_row.reviewed_at, 'reviewedBy', p_row.reviewed_by)
$$;

create or replace function code3_private.sponsor_interest_for_admin(p_row public.sponsor_interest)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'id', p_row.id, 'userId', p_row.user_id, 'name', p_row.name, 'businessName', p_row.business_name,
    'email', p_row.email, 'phone', p_row.phone, 'websiteUrl', p_row.website_url, 'city', p_row.city,
    'partnershipTypes', p_row.partnership_types, 'message', p_row.message, 'consentText', p_row.consent_text,
    'status', p_row.status, 'adminNotes', p_row.admin_notes, 'reviewedAt', p_row.reviewed_at,
    'reviewedBy', p_row.reviewed_by, 'createdAt', p_row.created_at, 'updatedAt', p_row.updated_at)
$$;

revoke all on function
  code3_private.contact_request_choices(jsonb, text[]),
  code3_private.contact_request_text(jsonb, text, integer, text),
  code3_private.contact_request_email(jsonb),
  code3_private.spark_request_for_family(public.kids_program_applications),
  code3_private.spark_request_for_admin(public.kids_program_applications),
  code3_private.sponsor_interest_for_admin(public.sponsor_interest)
  from public, anon, authenticated;

-- 7. Send a partner request. No account needed. Returns a receipt only, never
--    anyone's details. The same request id sent twice is saved once.
create or replace function public.submit_sponsor_interest(p_request_id uuid, p_request jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  contact_name text;
  contact_email text;
  saved_at timestamptz;
begin
  if p_request_id is null or p_request is null or jsonb_typeof(p_request) <> 'object' then
    raise exception 'The request could not be read.' using errcode = '22023';
  end if;
  if actor is not null and not public.has_full_app_access() then
    raise exception 'Sign in again to send this request.' using errcode = '42501';
  end if;
  if actor is not null and public.current_user_is_minor() then
    raise exception 'A parent or guardian needs to send this from their own account.' using errcode = '42501';
  end if;
  contact_name := code3_private.contact_request_text(p_request, 'name', 120, 'Name');
  contact_email := code3_private.contact_request_email(p_request);
  if contact_name is null then raise exception 'Name is required.' using errcode = '22023'; end if;
  if code3_private.contact_request_text(p_request, 'consentText', 500, 'Consent') is null then
    raise exception 'Please confirm contact consent before sending.' using errcode = '22023';
  end if;

  -- One at a time, so the limits below hold when many arrive together.
  perform pg_advisory_xact_lock(hashtextextended('code3-sponsor-interest', 0));
  select created_at into saved_at from public.sponsor_interest where id = p_request_id;
  if found then return jsonb_build_object('id', p_request_id, 'createdAt', saved_at); end if;
  if (select count(*) from public.sponsor_interest
      where created_at > now() - interval '24 hours'
        and (lower(email) = lower(contact_email) or (actor is not null and user_id = actor))) >= 3
    or (actor is null and (select count(*) from public.sponsor_interest
      where user_id is null and created_at > now() - interval '1 hour') >= 30) then
    raise exception 'Too many requests right now. Please try again later.' using errcode = '54000';
  end if;

  insert into public.sponsor_interest
    (id, user_id, name, business_name, email, phone, website_url, city, partnership_types, message, consent_text)
  values (p_request_id, actor, contact_name,
    code3_private.contact_request_text(p_request, 'businessName', 160, 'Business name'),
    contact_email,
    code3_private.contact_request_text(p_request, 'phone', 40, 'Phone'),
    code3_private.contact_request_text(p_request, 'websiteUrl', 300, 'Website'),
    code3_private.contact_request_text(p_request, 'city', 120, 'City'),
    code3_private.contact_request_choices(p_request->'partnershipTypes', array[
      'Donate product', 'Sponsor kids packs', 'Sponsor giveaway', 'Host an event',
      'Become a card shop partner', 'Offer retail/fair-access product', 'Other']),
    code3_private.contact_request_text(p_request, 'message', 2000, 'Message'),
    btrim(p_request->>'consentText'))
  returning created_at into saved_at;
  return jsonb_build_object('id', p_request_id, 'createdAt', saved_at);
end $$;

-- 8. Send a Spark family request. Signed-in adults only. Sending again before
--    anyone has answered updates the same request.
create or replace function public.submit_spark_request(p_request jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  contact_name text;
  contact_email text;
  interest text;
  zip text;
  choices jsonb;
  saved public.kids_program_applications;
begin
  if actor is null or not public.has_full_app_access() then
    raise exception 'Sign in again to send this request.' using errcode = '42501';
  end if;
  if public.current_user_is_minor() then
    raise exception 'A parent or guardian needs to send this from their own account.' using errcode = '42501';
  end if;
  if p_request is null or jsonb_typeof(p_request) <> 'object' then
    raise exception 'The request could not be read.' using errcode = '22023';
  end if;
  contact_name := code3_private.contact_request_text(p_request, 'parentName', 120, 'Parent or guardian name');
  contact_email := code3_private.contact_request_email(p_request);
  interest := code3_private.contact_request_text(p_request, 'collectingInterest', 1000, 'This answer');
  zip := code3_private.contact_request_text(p_request, 'zipCode', 10, 'ZIP code');
  choices := code3_private.contact_request_choices(p_request->'requestedAccess', array[
    'giveaways', 'kids packs', 'retail/near-retail product opportunities', 'events', 'learning/trading days']);
  if contact_name is null then raise exception 'Parent or guardian name is required.' using errcode = '22023'; end if;
  if interest is null then raise exception 'Tell us what would help them collect.' using errcode = '22023'; end if;
  if jsonb_array_length(choices) = 0 then raise exception 'Choose at least one way The Spark can help.' using errcode = '22023'; end if;
  if coalesce(p_request->>'childAgeRange', '') not in ('under_6', '6_8', '9_12', '13_17') then
    raise exception 'Choose a child age range.' using errcode = '22023';
  end if;
  if zip is not null and zip !~ '^[0-9]{5}(-[0-9]{4})?$' then
    raise exception 'Enter a 5-digit ZIP code or leave it blank.' using errcode = '22023';
  end if;
  if interest ~* '\m(dob|birthdate|birthday|born)\M' or interest ~ '\m[0-9]{1,2}[/-][0-9]{1,2}[/-][0-9]{2,4}\M' then
    raise exception 'Use an age range only. Please remove exact birthdates or sensitive child details.' using errcode = '22023';
  end if;
  if p_request->'agreesNoResale' is distinct from 'true'::jsonb
    or code3_private.contact_request_text(p_request, 'consentText', 500, 'Consent') is null then
    raise exception 'Please agree to The Spark rules and parent contact consent before sending.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('code3-spark-request:' || actor::text, 0));
  select * into saved from public.kids_program_applications
    where user_id = actor and status in ('interest_submitted', 'waitlisted', 'invited') for update;
  if found and saved.status <> 'interest_submitted' then
    raise exception 'The team has already answered this request. Its status is on The Spark page.' using errcode = '55000';
  end if;
  if found then
    update public.kids_program_applications set
      parent_name = contact_name, email = contact_email, child_age_range = p_request->>'childAgeRange',
      zip_code = zip, collecting_interest = interest, requested_access = choices,
      consent_text = btrim(p_request->>'consentText')
      where id = saved.id returning * into saved;
  else
    if (select count(*) from public.kids_program_applications
        where user_id = actor and created_at > now() - interval '30 days') >= 5 then
      raise exception 'Too many requests right now. Please try again later.' using errcode = '54000';
    end if;
    insert into public.kids_program_applications
      (user_id, parent_name, email, child_age_range, zip_code, collecting_interest, requested_access, agrees_no_resale, consent_text)
    values (actor, contact_name, contact_email, p_request->>'childAgeRange', zip, interest, choices, true,
      btrim(p_request->>'consentText'))
    returning * into saved;
  end if;
  return code3_private.spark_request_for_family(saved);
end $$;

-- 9. A family's own latest request. Null when there is none.
create or replace function public.my_spark_request()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare saved public.kids_program_applications;
begin
  if auth.uid() is null or not public.has_full_app_access() then
    raise exception 'Sign in again to see this request.' using errcode = '42501';
  end if;
  select * into saved from public.kids_program_applications
    where user_id = auth.uid() and status <> 'archived' order by created_at desc limit 1;
  if not found then return null; end if;
  return code3_private.spark_request_for_family(saved);
end $$;

-- 10. Owner and admins.
create or replace function public.admin_list_contact_requests()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access is required.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'spark', coalesce((select jsonb_agg(code3_private.spark_request_for_admin(r)
        order by (r.status = 'archived'), r.created_at desc)
      from (select * from public.kids_program_applications
        order by (status = 'archived'), created_at desc limit 300) r), '[]'::jsonb),
    'sponsor', coalesce((select jsonb_agg(code3_private.sponsor_interest_for_admin(r)
        order by (r.status = 'archived'), r.created_at desc)
      from (select * from public.sponsor_interest
        order by (status = 'archived'), created_at desc limit 300) r), '[]'::jsonb));
end $$;

-- Pass null to leave the status or the notes as they are.
create or replace function public.admin_review_contact_request(p_kind text, p_id uuid, p_status text default null, p_admin_notes text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  spark public.kids_program_applications;
  sponsor public.sponsor_interest;
begin
  if not public.is_admin() then raise exception 'Admin access is required.' using errcode = '42501'; end if;
  if char_length(coalesce(p_admin_notes, '')) > 2000 then
    raise exception 'Notes are too long. Please keep them under 2000 characters.' using errcode = '22023';
  end if;
  if p_kind = 'spark' then
    if p_status is not null and p_status not in ('interest_submitted', 'waitlisted', 'invited', 'fulfilled', 'not_available_yet', 'archived') then
      raise exception 'Unknown status.' using errcode = '22023';
    end if;
    begin
      update public.kids_program_applications set
        status = coalesce(p_status, status),
        admin_notes = case when p_admin_notes is null then admin_notes else nullif(btrim(p_admin_notes), '') end,
        reviewed_by = actor, reviewed_at = now(),
        archived_at = case when p_status = 'archived' then now() when p_status is null then archived_at end,
        archived_by = case when p_status = 'archived' then actor when p_status is null then archived_by end
        where id = p_id returning * into spark;
    exception when unique_violation then
      raise exception 'This family already has a newer open request.' using errcode = '55000';
    end;
    if spark.id is null then raise exception 'That request is no longer here.' using errcode = 'P0002'; end if;
    return code3_private.spark_request_for_admin(spark);
  elsif p_kind = 'sponsor' then
    if p_status is not null and p_status not in ('new', 'reviewing', 'contacted', 'partnered', 'rejected', 'archived') then
      raise exception 'Unknown status.' using errcode = '22023';
    end if;
    update public.sponsor_interest set
      status = coalesce(p_status, status),
      admin_notes = case when p_admin_notes is null then admin_notes else nullif(btrim(p_admin_notes), '') end,
      reviewed_by = actor, reviewed_at = now(),
      archived_at = case when p_status = 'archived' then now() when p_status is null then archived_at end,
      archived_by = case when p_status = 'archived' then actor when p_status is null then archived_by end
      where id = p_id returning * into sponsor;
    if sponsor.id is null then raise exception 'That request is no longer here.' using errcode = 'P0002'; end if;
    return code3_private.sponsor_interest_for_admin(sponsor);
  end if;
  raise exception 'Unknown request type.' using errcode = '22023';
end $$;

-- For someone who asks to have their details removed. Archive first, then delete.
create or replace function public.admin_delete_contact_request(p_kind text, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access is required.' using errcode = '42501'; end if;
  if p_kind = 'spark' then
    delete from public.kids_program_applications where id = p_id and status = 'archived';
  elsif p_kind = 'sponsor' then
    delete from public.sponsor_interest where id = p_id and status = 'archived';
  else
    raise exception 'Unknown request type.' using errcode = '22023';
  end if;
  if not found then raise exception 'Archive this request before deleting it.' using errcode = '55000'; end if;
  return true;
end $$;

-- 11. New functions are open to everyone by default here, so close them first.
revoke all on function
  public.submit_sponsor_interest(uuid, jsonb), public.submit_spark_request(jsonb), public.my_spark_request(),
  public.admin_list_contact_requests(), public.admin_review_contact_request(text, uuid, text, text),
  public.admin_delete_contact_request(text, uuid)
  from public, anon, authenticated;
grant execute on function public.submit_sponsor_interest(uuid, jsonb) to anon, authenticated;
grant execute on function
  public.submit_spark_request(jsonb), public.my_spark_request(),
  public.admin_list_contact_requests(), public.admin_review_contact_request(text, uuid, text, text),
  public.admin_delete_contact_request(text, uuid)
  to authenticated;

notify pgrst, 'reload schema';
commit;
