alter table public.staff_invitations
  alter column expires_at set default (now() + interval '1 hour');
