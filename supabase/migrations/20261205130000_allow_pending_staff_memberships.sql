-- Staff invitations create pending Organization A memberships before email acceptance.
-- Keep active/inactive for existing membership lifecycle and permit pending during onboarding.
alter table public.organization_memberships
  drop constraint if exists organization_memberships_status_check;

alter table public.organization_memberships
  add constraint organization_memberships_status_check
  check (status = any (array['active'::text, 'inactive'::text, 'pending'::text]));
