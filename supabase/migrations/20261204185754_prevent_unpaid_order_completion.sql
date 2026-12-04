create or replace function private.prevent_unpaid_order_completion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.order_status = 'completed'
     and new.payment_status is distinct from 'paid' then
    raise exception 'Unpaid orders cannot be marked completed. An administrator must confirm payment first.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.prevent_unpaid_order_completion() from public, anon, authenticated;

drop trigger if exists prevent_unpaid_order_completion on public.customer_orders;

create trigger prevent_unpaid_order_completion
before update of order_status, payment_status
on public.customer_orders
for each row
execute function private.prevent_unpaid_order_completion();
