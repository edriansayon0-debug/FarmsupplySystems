-- Keep Phase 3 receiving states unavailable until receiving workflows exist.
create or replace function public.guard_org_a_purchase_order_phase2_status()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'New purchase orders must start as Draft.';
    end if;
  elsif new.status is distinct from old.status then
    if not (
      (old.status = 'draft' and new.status = 'pending')
      or (old.status = 'pending' and new.status = 'draft')
    ) then
      raise exception 'Only Draft and Pending status changes are available in Phase 2. Receiving and approval actions are not enabled yet.';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists guard_org_a_purchase_order_phase2_status on public.purchase_orders;
create trigger guard_org_a_purchase_order_phase2_status
before insert or update of status on public.purchase_orders
for each row execute function public.guard_org_a_purchase_order_phase2_status();

revoke all on function public.guard_org_a_purchase_order_phase2_status() from public, anon, authenticated;
