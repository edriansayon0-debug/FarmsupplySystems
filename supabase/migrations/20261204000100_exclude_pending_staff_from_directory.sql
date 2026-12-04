create or replace function public.get_org_a_user_directory()
 returns table(name text, email text, role text, membership_status text)
 language plpgsql stable security definer set search_path to ''
as $function$
declare v_uid uuid; v_allowed boolean := false;
begin
 v_uid := (select auth.uid());
 if v_uid is null then raise exception 'Authentication required.' using errcode = '42501'; end if;
 if not exists (select 1 from public.profiles p where p.id=v_uid and p.is_active=true) then
  raise exception 'Active administrator access required.' using errcode = '42501';
 end if;
 if exists (select 1 from public.profiles p join public.user_roles ur on ur.user_id=p.id where p.id=v_uid and p.is_active=true and p.role='super_admin' and ur.role='super_admin') then v_allowed:=true; end if;
 if exists (select 1 from public.profiles p join public.organization_memberships om on om.user_id=p.id where p.id=v_uid and p.is_active=true and p.role='organization_admin' and om.organization_id='4e762e56-2d6c-468d-a50b-6c009e700064'::uuid and om.role='org_admin' and om.status='active') then v_allowed:=true; end if;
 if not v_allowed then raise exception 'Not authorized to view Organization A users.' using errcode = '42501'; end if;
 return query select p.full_name::text, au.email::text, om.role::text, om.status::text
 from public.organization_memberships om join public.profiles p on p.id=om.user_id join auth.users au on au.id=om.user_id
 where om.organization_id='4e762e56-2d6c-468d-a50b-6c009e700064'::uuid and om.status <> 'pending'
 order by p.full_name asc;
end;
$function$;
