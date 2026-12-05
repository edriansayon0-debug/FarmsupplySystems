-- Restore customer-owned Saved Favorites for Organization A.
create table if not exists public.customer_favorites (
  customer_id uuid not null references public.customer_profiles(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint customer_favorites_pkey primary key (customer_id, product_id)
);

alter table public.customer_favorites enable row level security;

drop policy if exists "Customers can view their own favorites" on public.customer_favorites;
create policy "Customers can view their own favorites"
on public.customer_favorites for select
to authenticated
using ((select auth.uid()) = customer_id);

drop policy if exists "Customers can save active Organization A products" on public.customer_favorites;
drop policy if exists "Customers can save their own favorites" on public.customer_favorites;
create policy "Customers can save their own favorites"
on public.customer_favorites for insert
to authenticated
with check (
  (select auth.uid()) = customer_id
  and exists (
    select 1 from public.products p
    where p.id = product_id
      and p.organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid
      and p.is_active = true
  )
);

drop policy if exists "Customers can remove their own favorites" on public.customer_favorites;
create policy "Customers can remove their own favorites"
on public.customer_favorites for delete
to authenticated
using ((select auth.uid()) = customer_id);

grant select, insert, delete on public.customer_favorites to authenticated;
