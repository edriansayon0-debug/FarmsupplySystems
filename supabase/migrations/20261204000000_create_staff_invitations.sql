create table if not exists public.staff_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  full_name text not null,
  auth_user_id uuid references auth.users(id) on delete set null,
  invited_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending','accepted','cancelled','expired')),
  sent_at timestamptz,
  expires_at timestamptz not null default (now() + interval '1 hour'),
  accepted_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_invitations_email_normalized check (email = lower(btrim(email))),
  constraint staff_invitations_name_valid check (char_length(btrim(full_name)) between 2 and 80)
);
create unique index if not exists staff_invitations_one_pending_email on public.staff_invitations (organization_id, email) where status = 'pending';
create index if not exists staff_invitations_org_created on public.staff_invitations (organization_id, created_at desc);
alter table public.staff_invitations enable row level security;
revoke all on public.staff_invitations from anon, authenticated;
grant select on public.staff_invitations to authenticated;
drop policy if exists "Organization A admins can view staff invitations" on public.staff_invitations;
create policy "Organization A admins can view staff invitations" on public.staff_invitations for select to authenticated
using (organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid and (private.is_super_admin() or private.is_org_admin_of(organization_id)));
comment on table public.staff_invitations is 'Organization A Staff invitation lifecycle; writes are performed only by the staff-invitations Edge Function using the service role.';
