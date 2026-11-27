-- Keep public RPC entry points invoker-scoped. Privileged table maintenance is
-- performed only by trigger functions in the non-exposed private schema.

create policy orders_insert_own_pending
on public.customer_orders for insert to authenticated
with check (
  customer_id = (select private.current_customer_id())
  and order_status = 'pending'
  and total_amount = 0
);

create policy orders_update_staff
on public.customer_orders for update to authenticated
using ((select private.is_admin_or_staff()))
with check ((select private.is_admin_or_staff()));

create policy order_details_insert_own_pending
on public.order_details for insert to authenticated
with check (
  exists (
    select 1
    from public.customer_orders o
    where o.order_id = order_details.order_id
      and o.customer_id = (select private.current_customer_id())
      and o.order_status = 'pending'
  )
);

create policy stock_transactions_insert_staff
on public.stock_transactions for insert to authenticated
with check (
  (select private.is_admin_or_staff())
  and user_id = (select auth.uid())
);

create policy deliveries_insert_own_pending
on public.deliveries for insert to authenticated
with check (
  (select private.owns_order(order_id))
  and user_id is null
  and delivery_status = 'pending'
);

create policy deliveries_update_staff_or_assignee
on public.deliveries for update to authenticated
using (
  (select private.is_admin_or_staff())
  or (
    user_id = (select auth.uid())
    and (select private.current_user_role()) = 'delivery'
  )
)
with check (
  (select private.is_admin_or_staff())
  or (
    user_id = (select auth.uid())
    and (select private.current_user_role()) = 'delivery'
  )
);

grant insert (customer_id, total_amount, order_status)
  on public.customer_orders to authenticated;
grant update (order_status)
  on public.customer_orders to authenticated;
grant insert (order_id, product_id, quantity, unit_price)
  on public.order_details to authenticated;
grant insert (product_id, user_id, transaction_type, quantity, remarks)
  on public.stock_transactions to authenticated;
grant insert (order_id, delivery_address)
  on public.deliveries to authenticated;
grant update (user_id, delivery_date, delivery_status, remarks)
  on public.deliveries to authenticated;

create or replace function private.apply_stock_transaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stock integer;
begin
  select i.current_stock into v_stock
  from public.inventory i
  where i.product_id = new.product_id
  for update;

  if not found then
    raise exception 'Inventory record was not found for this product.';
  end if;

  if new.transaction_type = 'stock_out' and v_stock < new.quantity then
    raise exception 'Stock-out quantity exceeds available inventory.';
  end if;

  update public.inventory
  set current_stock = case
      when new.transaction_type = 'stock_in' then current_stock + new.quantity
      else current_stock - new.quantity
    end,
    last_updated = now()
  where product_id = new.product_id;

  return new;
end;
$$;

revoke all on function private.apply_stock_transaction() from public, anon, authenticated;
drop trigger if exists stock_transaction_apply_inventory on public.stock_transactions;
create trigger stock_transaction_apply_inventory
after insert on public.stock_transactions
for each row execute function private.apply_stock_transaction();

create or replace function private.apply_order_detail()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_price numeric(12,2);
  v_active boolean;
begin
  select p.unit_price, p.status
  into v_price, v_active
  from public.products p
  where p.product_id = new.product_id
  for update;

  if not found or v_active is not true then
    raise exception 'One or more selected products are unavailable.';
  end if;

  if v_price is distinct from new.unit_price then
    raise exception 'A product price changed. Refresh the catalog and try again.';
  end if;

  insert into public.stock_transactions (
    product_id, user_id, transaction_type, quantity, remarks
  )
  values (
    new.product_id,
    (select auth.uid()),
    'stock_out',
    new.quantity,
    'Reserved for order ' || new.order_id::text
  );

  update public.customer_orders
  set total_amount = total_amount + new.subtotal
  where order_id = new.order_id;

  return new;
end;
$$;

revoke all on function private.apply_order_detail() from public, anon, authenticated;
drop trigger if exists order_detail_apply_stock on public.order_details;
create trigger order_detail_apply_stock
after insert on public.order_details
for each row execute function private.apply_order_detail();

create or replace function private.restock_cancelled_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item record;
  v_delivery_status text;
begin
  if new.order_status = 'cancelled'
     and old.order_status is distinct from new.order_status then
    select d.delivery_status into v_delivery_status
    from public.deliveries d
    where d.order_id = new.order_id;

    if v_delivery_status in ('in_transit', 'delivered') then
      raise exception 'An order already in transit cannot be cancelled.';
    end if;

    for v_item in
      select od.product_id, od.quantity
      from public.order_details od
      where od.order_id = new.order_id
    loop
      insert into public.stock_transactions (
        product_id, user_id, transaction_type, quantity, remarks
      )
      values (
        v_item.product_id,
        (select auth.uid()),
        'stock_in',
        v_item.quantity,
        'Restocked from cancelled order ' || new.order_id::text
      );
    end loop;

    update public.deliveries
    set delivery_status = 'cancelled',
        remarks = coalesce(nullif(remarks, '') || E'\n', '') || 'Order cancelled'
    where order_id = new.order_id
      and delivery_status not in ('delivered', 'cancelled');
  end if;

  return new;
end;
$$;

revoke all on function private.restock_cancelled_order() from public, anon, authenticated;
drop trigger if exists orders_restock_on_cancel on public.customer_orders;
create trigger orders_restock_on_cancel
after update of order_status on public.customer_orders
for each row execute function private.restock_cancelled_order();

create or replace function private.sync_order_from_delivery()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.delivery_status is distinct from old.delivery_status then
    if new.delivery_status = 'in_transit' then
      update public.customer_orders
      set order_status = 'out_for_delivery'
      where order_id = new.order_id
        and order_status = 'processing';
    elsif new.delivery_status = 'delivered' then
      update public.customer_orders
      set order_status = 'delivered'
      where order_id = new.order_id
        and order_status <> 'cancelled';
    elsif new.delivery_status = 'failed' then
      update public.customer_orders
      set order_status = 'processing'
      where order_id = new.order_id
        and order_status = 'out_for_delivery';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.sync_order_from_delivery() from public, anon, authenticated;
drop trigger if exists delivery_sync_order_status on public.deliveries;
create trigger delivery_sync_order_status
after update of delivery_status on public.deliveries
for each row execute function private.sync_order_from_delivery();

create or replace function public.create_customer_order(
  p_items jsonb,
  p_delivery_address text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_order_id uuid;
  v_item record;
  v_price numeric(12,2);
  v_active boolean;
begin
  if (select auth.uid()) is null
     or coalesce(private.current_user_role(), '') <> 'customer' then
    raise exception 'Only active customer accounts can place orders.';
  end if;

  v_customer_id := private.current_customer_id();
  if v_customer_id is null then
    raise exception 'Customer profile was not found.';
  end if;

  if p_delivery_address is null or length(btrim(p_delivery_address)) < 8 then
    raise exception 'Enter a complete delivery address.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 50 then
    raise exception 'Add at least one product to your order.';
  end if;

  insert into public.customer_orders (customer_id, total_amount, order_status)
  values (v_customer_id, 0, 'pending')
  returning order_id into v_order_id;

  for v_item in
    select x.product_id, sum(x.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer)
    group by x.product_id
    order by x.product_id
  loop
    if v_item.product_id is null or v_item.quantity is null
       or v_item.quantity < 1 or v_item.quantity > 10000 then
      raise exception 'The order contains an invalid product quantity.';
    end if;

    select p.unit_price, p.status
    into v_price, v_active
    from public.products p
    where p.product_id = v_item.product_id;

    if not found or v_active is not true then
      raise exception 'One or more selected products are unavailable.';
    end if;

    insert into public.order_details (order_id, product_id, quantity, unit_price)
    values (v_order_id, v_item.product_id, v_item.quantity, v_price);
  end loop;

  if not exists (
    select 1 from public.order_details od where od.order_id = v_order_id
  ) then
    raise exception 'Add at least one product to your order.';
  end if;

  insert into public.deliveries (order_id, delivery_address)
  values (v_order_id, btrim(p_delivery_address));

  return v_order_id;
end;
$$;

create or replace function public.record_stock_transaction(
  p_product_id uuid,
  p_transaction_type text,
  p_quantity integer,
  p_remarks text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not private.is_admin_or_staff() then
    raise exception 'You are not authorized to update inventory.';
  end if;

  if p_transaction_type not in ('stock_in', 'stock_out')
     or p_quantity is null or p_quantity < 1 or p_quantity > 1000000 then
    raise exception 'Enter a valid stock transaction.';
  end if;

  insert into public.stock_transactions (
    product_id, user_id, transaction_type, quantity, remarks
  )
  values (
    p_product_id,
    (select auth.uid()),
    p_transaction_type,
    p_quantity,
    left(nullif(btrim(p_remarks), ''), 250)
  );
end;
$$;

create or replace function public.update_order_status(
  p_order_id uuid,
  p_new_status text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_current_status text;
  v_delivery_status text;
begin
  if (select auth.uid()) is null or not private.is_admin_or_staff() then
    raise exception 'You are not authorized to update orders.';
  end if;

  if p_new_status not in ('confirmed', 'processing', 'cancelled') then
    raise exception 'Invalid order status.';
  end if;

  select o.order_status into v_current_status
  from public.customer_orders o
  where o.order_id = p_order_id
  for update;

  if not found then
    raise exception 'Order was not found.';
  end if;

  if v_current_status in ('delivered', 'cancelled') then
    raise exception 'This order can no longer be changed.';
  end if;

  if p_new_status = 'confirmed' and v_current_status <> 'pending' then
    raise exception 'Only pending orders can be confirmed.';
  end if;

  if p_new_status = 'processing' and v_current_status not in ('pending', 'confirmed', 'processing') then
    raise exception 'This order cannot be moved to processing.';
  end if;

  if p_new_status = 'cancelled' then
    select d.delivery_status into v_delivery_status
    from public.deliveries d
    where d.order_id = p_order_id;

    if v_delivery_status in ('in_transit', 'delivered') then
      raise exception 'An order already in transit cannot be cancelled.';
    end if;
  end if;

  update public.customer_orders
  set order_status = p_new_status
  where order_id = p_order_id;
end;
$$;

create or replace function public.assign_delivery(
  p_delivery_id uuid,
  p_delivery_user_id uuid,
  p_delivery_date timestamptz default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_order_status text;
begin
  if (select auth.uid()) is null or not private.is_admin_or_staff() then
    raise exception 'You are not authorized to assign deliveries.';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_delivery_user_id
      and p.role = 'delivery'
      and p.status = true
  ) then
    raise exception 'Select an active delivery personnel account.';
  end if;

  select d.order_id into v_order_id
  from public.deliveries d
  where d.delivery_id = p_delivery_id
  for update;

  if not found then
    raise exception 'Delivery record was not found.';
  end if;

  select o.order_status into v_order_status
  from public.customer_orders o
  where o.order_id = v_order_id
  for update;

  if v_order_status in ('cancelled', 'delivered') then
    raise exception 'This order is already closed.';
  end if;

  update public.deliveries
  set user_id = p_delivery_user_id,
      delivery_date = coalesce(p_delivery_date, delivery_date),
      delivery_status = 'assigned'
  where delivery_id = p_delivery_id;

  update public.customer_orders
  set order_status = 'processing'
  where order_id = v_order_id
    and order_status in ('pending', 'confirmed');
end;
$$;

create or replace function public.update_delivery_status(
  p_delivery_id uuid,
  p_new_status text,
  p_remarks text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_assigned_user_id uuid;
  v_current_status text;
  v_role text;
begin
  v_role := private.current_user_role();
  if (select auth.uid()) is null
     or coalesce(v_role, '') not in ('admin', 'staff', 'delivery') then
    raise exception 'You are not authorized to update delivery status.';
  end if;

  if p_new_status not in ('in_transit', 'delivered', 'failed') then
    raise exception 'Invalid delivery status.';
  end if;

  select d.order_id, d.user_id, d.delivery_status
  into v_order_id, v_assigned_user_id, v_current_status
  from public.deliveries d
  where d.delivery_id = p_delivery_id
  for update;

  if not found then
    raise exception 'Delivery record was not found.';
  end if;

  if v_role = 'delivery' and v_assigned_user_id <> (select auth.uid()) then
    raise exception 'This delivery is not assigned to your account.';
  end if;

  if v_current_status in ('delivered', 'cancelled', 'failed') then
    raise exception 'This delivery is already closed.';
  end if;

  if p_new_status = 'delivered' and v_current_status <> 'in_transit' then
    raise exception 'A delivery must be in transit before it can be completed.';
  end if;

  if p_new_status = 'in_transit' and v_current_status not in ('assigned', 'in_transit') then
    raise exception 'Assign this delivery before marking it in transit.';
  end if;

  update public.deliveries
  set delivery_status = p_new_status,
      remarks = case
        when nullif(btrim(p_remarks), '') is null then remarks
        else left(btrim(p_remarks), 1000)
      end
  where delivery_id = p_delivery_id;
end;
$$;

revoke all on function public.create_customer_order(jsonb, text) from public, anon;
revoke all on function public.record_stock_transaction(uuid, text, integer, text) from public, anon;
revoke all on function public.update_order_status(uuid, text) from public, anon;
revoke all on function public.assign_delivery(uuid, uuid, timestamptz) from public, anon;
revoke all on function public.update_delivery_status(uuid, text, text) from public, anon;
grant execute on function public.create_customer_order(jsonb, text) to authenticated;
grant execute on function public.record_stock_transaction(uuid, text, integer, text) to authenticated;
grant execute on function public.update_order_status(uuid, text) to authenticated;
grant execute on function public.assign_delivery(uuid, uuid, timestamptz) to authenticated;
grant execute on function public.update_delivery_status(uuid, text, text) to authenticated;

