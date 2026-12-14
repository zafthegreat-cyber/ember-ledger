-- App feedback and data requests: the team's notes stay with the team
-- (2026-12-14).
--
-- Before, from 20260514221852_beta_readiness_foundation_pack.sql (2 feedback
-- rows and 0 data requests live on 2026-12-14, none with notes):
--   * the person who sent feedback or a data request could read the team's
--     private notes on it, and who handled it;
--   * the sender could fill in the team's own fields while sending: the notes,
--     the status, who reviewed it and when, and that it was already posted to
--     the team's Discord;
--   * the sender could choose the "sent" date. A guest who picked an old one was
--     never counted by the limit of 40 guest messages in 10 minutes;
--   * anyone, signed in or not, could store data requests of any length, although
--     no version of the app has a form for them.
--
-- After:
--   * only owner, admins and moderators read feedback and data requests;
--   * feedback is sent as before, by members and guests, but the team's fields
--     and the dates are always set here;
--   * nobody can send a data request through the app's public key.
--
-- The app only sends feedback. It never reads it back, and neither do the phone
-- builds since 2026-11-14. The Discord relay (feedback-discord) and account
-- deletion use the server's own rights, which stay as they are. No row changes.
begin;

-- 1. Feedback. Guests may only send. Members may send; reading and updating also
--    need the staff rules below. The insert and staff update rules stay.
alter table public.beta_feedback enable row level security;
revoke all on public.beta_feedback from public, anon, authenticated;
grant insert on public.beta_feedback to anon, authenticated;
grant select, update on public.beta_feedback to authenticated;

drop policy if exists "beta_feedback_read_own_or_admin" on public.beta_feedback;
create policy "beta_feedback_staff_read" on public.beta_feedback
for select to authenticated
using (public.is_admin_or_moderator());

-- 2. The team's fields on new feedback. They are reset, not refused, so no older
--    app copy can lose a message over an extra field. Rows the server itself adds
--    keep what it gave.
create or replace function public.beta_feedback_sender_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    new.status = 'new';
    new.admin_notes = null;
    new.reviewed_by = null;
    new.reviewed_at = null;
    new.archived_at = null;
    new.archived_by = null;
    new.discord_posted_at = null;
    new.created_at = now();
    new.updated_at = now();
  end if;
  return new;
end;
$$;

revoke all on function public.beta_feedback_sender_fields() from public, anon, authenticated;

drop trigger if exists beta_feedback_sender_fields on public.beta_feedback;
create trigger beta_feedback_sender_fields
  before insert on public.beta_feedback
  for each row execute function public.beta_feedback_sender_fields();

-- 3. Data requests. Only the team reads and updates them. People ask by email, or
--    delete their account in the app, which does not use this table.
alter table public.data_requests enable row level security;
revoke all on public.data_requests from public, anon, authenticated;
grant select, update on public.data_requests to authenticated;

drop policy if exists "data_requests_insert_auth" on public.data_requests;
drop policy if exists "data_requests_insert_anon" on public.data_requests;
drop policy if exists "data_requests_read_own_or_admin" on public.data_requests;
create policy "data_requests_staff_read" on public.data_requests
for select to authenticated
using (public.is_admin_or_moderator());

notify pgrst, 'reload schema';
commit;
