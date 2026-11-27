create or replace function private.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.status = true
  );
$$;

revoke all on function private.is_active_user() from public, anon;
grant execute on function private.is_active_user() to authenticated;

create or replace function private.current_customer_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.customer_id
  from public.customers c
  join public.profiles p on p.id = c.user_id
  where c.user_id = (select auth.uid())
    and p.status = true
  limit 1;
$$;

create or replace function private.owns_order(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.customer_orders o
    join public.customers c on c.customer_id = o.customer_id
    join public.profiles p on p.id = c.user_id
    where o.order_id = p_order_id
      and c.user_id = (select auth.uid())
      and p.status = true
  );
$$;

create or replace function private.is_assigned_delivery(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.deliveries d
    join public.profiles p on p.id = d.user_id
    where d.order_id = p_order_id
      and d.user_id = (select auth.uid())
      and p.status = true
  );
$$;

create or replace function private.can_view_delivery_customer(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.deliveries d
    join public.customer_orders o on o.order_id = d.order_id
    join public.profiles p on p.id = d.user_id
    where o.customer_id = p_customer_id
      and d.user_id = (select auth.uid())
      and p.status = true
  );
$$;

drop policy if exists customers_select_authorized on public.customers;
create policy customers_select_authorized
on public.customers for select to authenticated
using (
  (select private.is_active_user())
  and (
    user_id = (select auth.uid())
    or (select private.is_admin_or_staff())
    or (select private.can_view_delivery_customer(customer_id))
  )
);

drop policy if exists customers_update_own_or_staff on public.customers;
create policy customers_update_own_or_staff
on public.customers for update to authenticated
using (
  (select private.is_active_user())
  and (
    user_id = (select auth.uid())
    or (select private.is_admin_or_staff())
  )
)
with check (
  (select private.is_active_user())
  and (
    user_id = (select auth.uid())
    or (select private.is_admin_or_staff())
  )
);

drop policy if exists inventory_authenticated_select on public.inventory;
create policy inventory_authenticated_select
on public.inventory for select to authenticated
using ((select private.is_active_user()));

drop policy if exists orders_select_authorized on public.customer_orders;
create policy orders_select_authorized
on public.customer_orders for select to authenticated
using (
  (select private.is_active_user())
  and (
    customer_id = (select private.current_customer_id())
    or (select private.is_admin_or_staff())
    or (select private.is_assigned_delivery(order_id))
  )
);

drop policy if exists order_details_select_authorized on public.order_details;
create policy order_details_select_authorized
on public.order_details for select to authenticated
using (
  (select private.is_active_user())
  and (
    (select private.owns_order(order_id))
    or (select private.is_admin_or_staff())
    or (select private.is_assigned_delivery(order_id))
  )
);

drop policy if exists deliveries_select_authorized on public.deliveries;
create policy deliveries_select_authorized
on public.deliveries for select to authenticated
using (
  (select private.is_active_user())
  and (
    (select private.owns_order(order_id))
    or user_id = (select auth.uid())
    or (select private.is_admin_or_staff())
  )
);

create or replace function private.ensure_order_has_lines_and_delivery()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.order_details od
    where od.order_id = new.order_id
  ) then
    raise exception 'An order must contain at least one product.';
  end if;

  if not exists (
    select 1
    from public.deliveries d
    where d.order_id = new.order_id
  ) then
    raise exception 'An order must have a delivery record.';
  end if;

  return null;
end;
$$;

revoke all on function private.ensure_order_has_lines_and_delivery() from public, anon, authenticated;
drop trigger if exists customer_orders_require_details_and_delivery on public.customer_orders;
create constraint trigger customer_orders_require_details_and_delivery
after insert on public.customer_orders
deferrable initially deferred
for each row
execute function private.ensure_order_has_lines_and_delivery();

