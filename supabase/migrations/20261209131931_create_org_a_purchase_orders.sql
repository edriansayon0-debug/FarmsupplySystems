-- Organization A internal purchase-order records only.
-- No supplier communication, external ordering, payment, or inventory mutation is performed here.
create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  supplier_id uuid references public.suppliers(id) on delete set null,
  supplier_name_snapshot text not null,
  po_number text not null default (
    'PO-' || to_char(now(), 'YYYYMMDD') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))
  ),
  order_date date not null default current_date,
  expected_delivery_date date,
  status text not null default 'draft'
    check (status in ('draft', 'pending', 'approved', 'partially_received', 'received', 'cancelled')),
  notes text,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  is_demo_record boolean not null default true check (is_demo_record = true),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint purchase_orders_org_po_number_unique unique (organization_id, po_number),
  constraint purchase_orders_expected_date_check check (
    expected_delivery_date is null or expected_delivery_date >= order_date
  )
);

create table public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name_snapshot text not null,
  product_code_snapshot text,
  unit_snapshot text not null,
  quantity integer not null check (quantity > 0),
  unit_cost numeric(12,2) not null check (unit_cost >= 0),
  line_total numeric(14,2) generated always as (quantity::numeric * unit_cost) stored,
  created_at timestamptz not null default now()
);

create index purchase_orders_org_date_idx
  on public.purchase_orders (organization_id, order_date desc);
create index purchase_orders_supplier_idx
  on public.purchase_orders (supplier_id);
create index purchase_order_items_order_idx
  on public.purchase_order_items (purchase_order_id);

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;

revoke all on table public.purchase_orders from anon, authenticated;
revoke all on table public.purchase_order_items from anon, authenticated;
grant select, insert, update on table public.purchase_orders to authenticated;
grant select, insert, update, delete on table public.purchase_order_items to authenticated;

create policy "Organization admins can view purchase orders"
on public.purchase_orders for select to authenticated
using (private.is_super_admin() or private.is_org_admin_of(organization_id));

create policy "Organization admins can create purchase orders"
on public.purchase_orders for insert to authenticated
with check (private.is_super_admin() or private.is_org_admin_of(organization_id));

create policy "Organization admins can update purchase orders"
on public.purchase_orders for update to authenticated
using (private.is_super_admin() or private.is_org_admin_of(organization_id))
with check (private.is_super_admin() or private.is_org_admin_of(organization_id));

create policy "Organization admins can view purchase order items"
on public.purchase_order_items for select to authenticated
using (exists (
  select 1 from public.purchase_orders po
  where po.id = purchase_order_id
    and (private.is_super_admin() or private.is_org_admin_of(po.organization_id))
));

create policy "Organization admins can create purchase order items"
on public.purchase_order_items for insert to authenticated
with check (exists (
  select 1 from public.purchase_orders po
  where po.id = purchase_order_id
    and (private.is_super_admin() or private.is_org_admin_of(po.organization_id))
));

create policy "Organization admins can update purchase order items"
on public.purchase_order_items for update to authenticated
using (exists (
  select 1 from public.purchase_orders po
  where po.id = purchase_order_id
    and (private.is_super_admin() or private.is_org_admin_of(po.organization_id))
))
with check (exists (
  select 1 from public.purchase_orders po
  where po.id = purchase_order_id
    and (private.is_super_admin() or private.is_org_admin_of(po.organization_id))
));

create policy "Organization admins can replace purchase order items"
on public.purchase_order_items for delete to authenticated
using (exists (
  select 1 from public.purchase_orders po
  where po.id = purchase_order_id
    and (private.is_super_admin() or private.is_org_admin_of(po.organization_id))
));

create or replace function public.save_org_a_purchase_order(
  p_purchase_order_id uuid default null,
  p_supplier_id uuid default null,
  p_order_date date default current_date,
  p_expected_delivery_date date default null,
  p_notes text default null,
  p_items jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_org_id constant uuid := '4e762e56-2d6c-468d-a50b-6c009e700064';
  v_user_id uuid := auth.uid();
  v_supplier_name text;
  v_purchase_order_id uuid;
  v_status text;
  v_item jsonb;
  v_product_id uuid;
  v_product_name text;
  v_product_code text;
  v_unit text;
  v_quantity integer;
  v_unit_cost numeric(12,2);
  v_subtotal numeric(14,2) := 0;
begin
  if v_user_id is null or not (private.is_super_admin() or private.is_org_admin_of(v_org_id)) then
    raise exception 'Only an active Organization A administrator can save purchase orders.';
  end if;

  if p_supplier_id is null then
    raise exception 'Select a supplier.';
  end if;

  select s.supplier_name into v_supplier_name
  from public.suppliers s
  where s.id = p_supplier_id
    and s.organization_id = v_org_id
    and s.status = 'active'
    and s.is_demo_record = true;

  if v_supplier_name is null then
    raise exception 'The selected supplier is unavailable or inactive.';
  end if;

  if p_order_date is null then
    raise exception 'Enter an order date.';
  end if;
  if p_expected_delivery_date is not null and p_expected_delivery_date < p_order_date then
    raise exception 'Expected delivery date cannot be earlier than the order date.';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 100 then
    raise exception 'Add between 1 and 100 product lines.';
  end if;

  if p_purchase_order_id is null then
    insert into public.purchase_orders (
      organization_id, supplier_id, supplier_name_snapshot,
      order_date, expected_delivery_date, notes, status,
      is_demo_record, created_by, updated_by
    ) values (
      v_org_id, p_supplier_id, v_supplier_name,
      p_order_date, p_expected_delivery_date, nullif(btrim(coalesce(p_notes, '')), ''),
      'draft', true, v_user_id, v_user_id
    )
    returning id into v_purchase_order_id;
  else
    select po.status into v_status
    from public.purchase_orders po
    where po.id = p_purchase_order_id and po.organization_id = v_org_id
    for update;

    if not found then
      raise exception 'Purchase order not found.';
    end if;
    if v_status not in ('draft', 'pending') then
      raise exception 'Only Draft or Pending purchase orders can be edited.';
    end if;

    update public.purchase_orders
    set supplier_id = p_supplier_id,
        supplier_name_snapshot = v_supplier_name,
        order_date = p_order_date,
        expected_delivery_date = p_expected_delivery_date,
        notes = nullif(btrim(coalesce(p_notes, '')), ''),
        updated_by = v_user_id,
        updated_at = now()
    where id = p_purchase_order_id and organization_id = v_org_id
    returning id into v_purchase_order_id;

    delete from public.purchase_order_items
    where purchase_order_id = v_purchase_order_id;
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    begin
      v_product_id := nullif(v_item->>'product_id', '')::uuid;
      v_quantity := (v_item->>'quantity')::integer;
      v_unit_cost := (v_item->>'unit_cost')::numeric(12,2);
    exception when others then
      raise exception 'Each product line needs a valid product, quantity, and unit cost.';
    end;

    if v_product_id is null or v_quantity is null or v_quantity <= 0
      or v_unit_cost is null or v_unit_cost < 0 then
      raise exception 'Each product line needs a valid product, positive quantity, and non-negative unit cost.';
    end if;

    select p.product_name, p.product_code, p.unit
    into v_product_name, v_product_code, v_unit
    from public.products p
    where p.id = v_product_id
      and p.organization_id = v_org_id
      and p.is_active = true;

    if v_product_name is null then
      raise exception 'One selected product is unavailable or inactive. Refresh the product list.';
    end if;

    insert into public.purchase_order_items (
      purchase_order_id, product_id, product_name_snapshot,
      product_code_snapshot, unit_snapshot, quantity, unit_cost
    ) values (
      v_purchase_order_id, v_product_id, v_product_name,
      v_product_code, v_unit, v_quantity, v_unit_cost
    );

    v_subtotal := v_subtotal + (v_quantity::numeric * v_unit_cost);
  end loop;

  update public.purchase_orders
  set subtotal = v_subtotal,
      total_amount = v_subtotal,
      updated_by = v_user_id,
      updated_at = now()
  where id = v_purchase_order_id and organization_id = v_org_id;

  return v_purchase_order_id;
end;
$function$;

revoke all on function public.save_org_a_purchase_order(uuid, uuid, date, date, text, jsonb) from public, anon;
grant execute on function public.save_org_a_purchase_order(uuid, uuid, date, date, text, jsonb) to authenticated;
