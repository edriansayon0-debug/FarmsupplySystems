-- Organization A Phase 3 receiving and inventory integration. Internal records only.
create table public.purchase_order_receipts (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 purchase_order_id uuid not null references public.purchase_orders(id) on delete restrict,
 receipt_number text not null default ('RCV-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6))),
 idempotency_key uuid not null, request_fingerprint text not null, received_at timestamptz not null default now(),
 received_by uuid references auth.users(id) on delete set null, received_by_name_snapshot text not null,
 notes text, is_demo_record boolean not null default true check(is_demo_record=true), created_at timestamptz not null default now(),
 constraint purchase_order_receipts_org_number_unique unique(organization_id,receipt_number),
 constraint purchase_order_receipts_idempotency_unique unique(organization_id,idempotency_key)
);
create table public.purchase_order_receipt_items (
 id uuid primary key default gen_random_uuid(),
 receipt_id uuid not null references public.purchase_order_receipts(id) on delete restrict,
 purchase_order_id uuid not null references public.purchase_orders(id) on delete restrict,
 purchase_order_item_id uuid references public.purchase_order_items(id) on delete set null,
 product_id uuid references public.products(id) on delete set null,
 product_name_snapshot text not null, product_code_snapshot text, unit_snapshot text not null,
 quantity_received integer not null check(quantity_received>0),
 stock_before integer not null check(stock_before>=0), stock_after integer not null check(stock_after>=0),
 inventory_movement_id uuid references public.inventory_stock_movements(id) on delete set null,
 created_at timestamptz not null default now(),
 constraint purchase_order_receipt_items_stock_math check(stock_after=stock_before+quantity_received),
 constraint purchase_order_receipt_items_receipt_line_unique unique(receipt_id,purchase_order_item_id)
);
alter table public.inventory_stock_movements add column purchase_order_id uuid references public.purchase_orders(id) on delete set null, add column purchase_order_receipt_id uuid references public.purchase_order_receipts(id) on delete set null;
create index purchase_order_receipts_org_po_date_idx on public.purchase_order_receipts(organization_id,purchase_order_id,received_at desc);
create index purchase_order_receipt_items_po_line_idx on public.purchase_order_receipt_items(purchase_order_item_id);
create index inventory_stock_movements_purchase_order_idx on public.inventory_stock_movements(purchase_order_id,purchase_order_receipt_id);
alter table public.purchase_order_receipts enable row level security;
alter table public.purchase_order_receipt_items enable row level security;
revoke all on table public.purchase_order_receipts from anon,authenticated;
revoke all on table public.purchase_order_receipt_items from anon,authenticated;
grant select on table public.purchase_order_receipts to authenticated;
grant select on table public.purchase_order_receipt_items to authenticated;
create policy "Organization admins can view purchase order receipts" on public.purchase_order_receipts for select to authenticated using(private.is_super_admin() or private.is_org_admin_of(organization_id));
create policy "Organization admins can view purchase order receipt items" on public.purchase_order_receipt_items for select to authenticated using(exists(select 1 from public.purchase_order_receipts r where r.id=receipt_id and (private.is_super_admin() or private.is_org_admin_of(r.organization_id))));
create or replace function private.guard_org_a_purchase_order_items_after_receipt() returns trigger language plpgsql security invoker set search_path='' as $function$
declare v_po uuid;
begin if tg_op='DELETE' then v_po:=old.purchase_order_id; else v_po:=new.purchase_order_id; end if;
if exists(select 1 from public.purchase_order_receipts r where r.purchase_order_id=v_po) then raise exception 'Purchase order product lines cannot be changed after supplies have been received.'; end if;
if tg_op='DELETE' then return old; end if; return new; end;$function$;
drop trigger if exists guard_org_a_purchase_order_items_after_receipt on public.purchase_order_items;
create trigger guard_org_a_purchase_order_items_after_receipt before insert or update or delete on public.purchase_order_items for each row execute function private.guard_org_a_purchase_order_items_after_receipt();
create or replace function private.guard_org_a_purchase_order_header_after_receipt() returns trigger language plpgsql security invoker set search_path='' as $function$
begin if exists(select 1 from public.purchase_order_receipts r where r.purchase_order_id=new.id) then raise exception 'Purchase order details cannot be edited after supplies have been received.'; end if; return new; end;$function$;
drop trigger if exists guard_org_a_purchase_order_header_after_receipt on public.purchase_orders;
create trigger guard_org_a_purchase_order_header_after_receipt before update of supplier_id,supplier_name_snapshot,order_date,expected_delivery_date,notes on public.purchase_orders for each row execute function private.guard_org_a_purchase_order_header_after_receipt();
create or replace function public.guard_org_a_purchase_order_phase2_status() returns trigger language plpgsql security invoker set search_path='' as $function$
declare v_any boolean;v_all boolean;
begin if tg_op='INSERT' then if new.status<>'draft' then raise exception 'New purchase orders must start as Draft.';end if;
elsif new.status is distinct from old.status then
if not ((old.status='draft' and new.status='pending') or (old.status='pending' and new.status='draft') or (old.status='pending' and new.status in('partially_received','received')) or (old.status='partially_received' and new.status='received')) then raise exception 'This purchase order status change is not allowed.';end if;
if new.status in('partially_received','received') then
select coalesce(bool_or(coalesce(x.received_qty,0)>0),false),coalesce(bool_and(coalesce(x.received_qty,0)=i.quantity),false) into v_any,v_all from public.purchase_order_items i left join (select purchase_order_item_id,sum(quantity_received)::integer received_qty from public.purchase_order_receipt_items where purchase_order_id=new.id group by purchase_order_item_id)x on x.purchase_order_item_id=i.id where i.purchase_order_id=new.id;
if new.status='partially_received' and (not v_any or v_all) then raise exception 'Partially Received requires some received and some outstanding quantities.';end if;
if new.status='received' and not v_all then raise exception 'Received status requires every quantity to be fully received.';end if;
end if;end if;return new;end;$function$;
drop trigger if exists guard_org_a_purchase_order_phase2_status on public.purchase_orders;
create trigger guard_org_a_purchase_order_phase2_status before insert or update of status on public.purchase_orders for each row execute function public.guard_org_a_purchase_order_phase2_status();
create or replace function private.receive_org_a_purchase_order_internal(p_purchase_order_id uuid,p_idempotency_key uuid,p_items jsonb,p_notes text default null) returns uuid language plpgsql security definer set search_path='' as $function$
declare
 v_org constant uuid:='4e762e56-2d6c-468d-a50b-6c009e700064';v_user uuid:=auth.uid();v_po_number text;v_status text;
 v_existing uuid;v_existing_po uuid;v_existing_fp text;v_fp text;v_receipt uuid;v_receipt_no text;v_name text;
 v_item jsonb;v_line uuid;v_product uuid;v_product_name text;v_code text;v_unit text;v_ordered integer;v_prior integer;v_qty integer;v_before integer;v_after integer;v_active boolean;v_movement uuid;
 v_seen uuid[]:=array[]::uuid[];v_any boolean;v_all boolean;v_new_status text;
begin
 if v_user is null or not(private.is_super_admin() or private.is_org_admin_of(v_org)) then raise exception 'Only an active Organization A administrator can receive supplies.';end if;
 if p_purchase_order_id is null or p_idempotency_key is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>100 then raise exception 'A purchase order, secure request key, and receipt lines are required.';end if;
 v_fp:=md5(p_items::text||'|'||coalesce(p_notes,''));
 select id,purchase_order_id,request_fingerprint into v_existing,v_existing_po,v_existing_fp from public.purchase_order_receipts where organization_id=v_org and idempotency_key=p_idempotency_key;
 if found then if v_existing_po<>p_purchase_order_id or v_existing_fp<>v_fp then raise exception 'This receipt request key was already used for different details.';end if;return v_existing;end if;
 select po_number,status into v_po_number,v_status from public.purchase_orders where id=p_purchase_order_id and organization_id=v_org and is_demo_record=true for update;
 if not found then raise exception 'Purchase order not found.';end if;
 if v_status not in('pending','partially_received') then raise exception 'Only Pending or Partially Received orders can receive supplies.';end if;
 select coalesce(nullif(btrim(full_name),''),'Organization A Administrator') into v_name from public.profiles where id=v_user;v_name:=coalesce(v_name,'Organization A Administrator');
 insert into public.purchase_order_receipts(organization_id,purchase_order_id,idempotency_key,request_fingerprint,received_by,received_by_name_snapshot,notes,is_demo_record) values(v_org,p_purchase_order_id,p_idempotency_key,v_fp,v_user,v_name,nullif(btrim(coalesce(p_notes,'')),''),true) returning id,receipt_number into v_receipt,v_receipt_no;
 for v_item in select value from jsonb_array_elements(p_items) loop
 begin v_line:=(v_item->>'purchase_order_item_id')::uuid;v_qty:=(v_item->>'quantity_received')::integer;exception when others then raise exception 'Receipt lines require a valid order line and whole-number quantity.';end;
 if v_line is null or v_qty is null or v_qty<=0 or v_line=any(v_seen) then raise exception 'Received quantities must be positive whole numbers and each order line may appear once.';end if;v_seen:=array_append(v_seen,v_line);
 select i.product_id,i.product_name_snapshot,i.product_code_snapshot,i.unit_snapshot,i.quantity,p.stock_quantity,p.is_active into v_product,v_product_name,v_code,v_unit,v_ordered,v_before,v_active from public.purchase_order_items i join public.products p on p.id=i.product_id and p.organization_id=v_org where i.id=v_line and i.purchase_order_id=p_purchase_order_id for update of p;
 if not found or v_product is null then raise exception 'The selected Organization A product no longer exists.';end if;if not v_active then raise exception 'Reactivate the archived product before receiving stock.';end if;
 select coalesce(sum(quantity_received),0)::integer into v_prior from public.purchase_order_receipt_items where purchase_order_item_id=v_line;
 if v_qty>v_ordered-v_prior then raise exception 'Received quantity exceeds the outstanding quantity for %.',v_product_name;end if;
 if v_before>2147483647-v_qty then raise exception 'Resulting stock is too large for %.',v_product_name;end if;
 v_after:=v_before+v_qty;update public.products set stock_quantity=v_after,updated_at=now() where id=v_product and organization_id=v_org;
 insert into public.inventory_stock_movements(organization_id,product_id,movement_type,quantity,quantity_change,stock_before,stock_after,reason_code,reference_number,notes,created_by,product_name_snapshot,product_code_snapshot,unit_snapshot,purchase_order_id,purchase_order_receipt_id) values(v_org,v_product,'stock_in',v_qty,v_qty,v_before,v_after,'Purchase Order Receipt',v_po_number,'Receipt '||v_receipt_no||case when nullif(btrim(coalesce(p_notes,'')),'') is null then '' else ' · '||btrim(p_notes) end,v_user,v_product_name,v_code,v_unit,p_purchase_order_id,v_receipt) returning id into v_movement;
 insert into public.purchase_order_receipt_items(receipt_id,purchase_order_id,purchase_order_item_id,product_id,product_name_snapshot,product_code_snapshot,unit_snapshot,quantity_received,stock_before,stock_after,inventory_movement_id) values(v_receipt,p_purchase_order_id,v_line,v_product,v_product_name,v_code,v_unit,v_qty,v_before,v_after,v_movement);
 end loop;
 select coalesce(bool_or(coalesce(x.received_qty,0)>0),false),coalesce(bool_and(coalesce(x.received_qty,0)=i.quantity),false) into v_any,v_all from public.purchase_order_items i left join(select purchase_order_item_id,sum(quantity_received)::integer received_qty from public.purchase_order_receipt_items where purchase_order_id=p_purchase_order_id group by purchase_order_item_id)x on x.purchase_order_item_id=i.id where i.purchase_order_id=p_purchase_order_id;
 if not v_any then raise exception 'No received quantities were recorded.';elsif v_all then v_new_status:='received';else v_new_status:='partially_received';end if;
 update public.purchase_orders set status=v_new_status,updated_by=v_user,updated_at=now() where id=p_purchase_order_id and organization_id=v_org;
 return v_receipt;
end;$function$;
revoke all on function private.receive_org_a_purchase_order_internal(uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function private.receive_org_a_purchase_order_internal(uuid,uuid,jsonb,text) to authenticated;
create or replace function public.receive_org_a_purchase_order(p_purchase_order_id uuid,p_idempotency_key uuid,p_items jsonb,p_notes text default null) returns uuid language plpgsql security invoker set search_path='' as $function$ begin return private.receive_org_a_purchase_order_internal(p_purchase_order_id,p_idempotency_key,p_items,p_notes);end;$function$;
revoke all on function public.receive_org_a_purchase_order(uuid,uuid,jsonb,text) from public,anon;
grant execute on function public.receive_org_a_purchase_order(uuid,uuid,jsonb,text) to authenticated;
revoke all on function private.guard_org_a_purchase_order_items_after_receipt() from public,anon,authenticated;
revoke all on function private.guard_org_a_purchase_order_header_after_receipt() from public,anon,authenticated;
