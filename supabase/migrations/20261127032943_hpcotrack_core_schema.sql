create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  role text not null default 'customer' check (role in ('customer', 'admin', 'staff', 'delivery')),
  status boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.customers (
  customer_id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  customer_name text not null,
  contact_number text,
  email text,
  address text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.products (
  product_id uuid primary key default gen_random_uuid(),
  product_name varchar(120) not null,
  description text not null default '',
  unit_price numeric(12,2) not null check (unit_price >= 0),
  reorder_level integer not null default 5 check (reorder_level >= 0),
  status boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.inventory (
  inventory_id uuid primary key default gen_random_uuid(),
  product_id uuid not null unique references public.products(product_id) on delete restrict,
  current_stock integer not null default 0 check (current_stock >= 0),
  last_updated timestamptz not null default now()
);

create table public.customer_orders (
  order_id uuid primary key default gen_random_uuid(),
  order_no bigint generated always as identity unique,
  customer_id uuid not null references public.customers(customer_id) on delete restrict,
  order_date timestamptz not null default now(),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  order_status text not null default 'pending'
    check (order_status in ('pending', 'confirmed', 'processing', 'out_for_delivery', 'delivered', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.order_details (
  order_detail_id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.customer_orders(order_id) on delete cascade,
  product_id uuid not null references public.products(product_id) on delete restrict,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  subtotal numeric(12,2) generated always as (round(quantity * unit_price, 2)) stored,
  created_at timestamptz not null default now(),
  unique (order_id, product_id)
);

create table public.stock_transactions (
  stock_transaction_id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(product_id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  transaction_type varchar(20) not null check (transaction_type in ('stock_in', 'stock_out')),
  quantity integer not null check (quantity > 0),
  transaction_date timestamptz not null default now(),
  remarks varchar(250)
);

create table public.deliveries (
  delivery_id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.customer_orders(order_id) on delete restrict,
  user_id uuid references public.profiles(id) on delete set null,
  delivery_address text not null,
  delivery_date timestamptz,
  tracking_number varchar(50) not null unique default (
    'HPC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  ),
  delivery_status varchar(30) not null default 'pending'
    check (delivery_status in ('pending', 'assigned', 'in_transit', 'delivered', 'failed', 'cancelled')),
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index customers_user_id_idx on public.customers(user_id);
create index products_status_name_idx on public.products(status, product_name);
create index orders_customer_date_idx on public.customer_orders(customer_id, order_date desc);
create index orders_status_date_idx on public.customer_orders(order_status, order_date desc);
create index order_details_order_idx on public.order_details(order_id);
create index order_details_product_idx on public.order_details(product_id);
create index stock_transactions_product_date_idx on public.stock_transactions(product_id, transaction_date desc);
create index stock_transactions_user_date_idx on public.stock_transactions(user_id, transaction_date desc);
create index deliveries_assignee_status_idx on public.deliveries(user_id, delivery_status);
create index deliveries_order_idx on public.deliveries(order_id);

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch_updated_at
before update on public.profiles
for each row execute function private.touch_updated_at();

create trigger customers_touch_updated_at
before update on public.customers
for each row execute function private.touch_updated_at();

create trigger products_touch_updated_at
before update on public.products
for each row execute function private.touch_updated_at();

create trigger orders_touch_updated_at
before update on public.customer_orders
for each row execute function private.touch_updated_at();

create trigger deliveries_touch_updated_at
before update on public.deliveries
for each row execute function private.touch_updated_at();

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Customer'
  );

  insert into public.profiles (id, username, role, status)
  values (new.id, v_name, 'customer', true);

  insert into public.customers (
    user_id, customer_name, contact_number, email, address
  )
  values (
    new.id,
    v_name,
    nullif(btrim(new.raw_user_meta_data ->> 'contact_number'), ''),
    new.email,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'address'), ''), '')
  );

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.handle_new_user();

create or replace function private.create_inventory_for_product()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.inventory (product_id, current_stock)
  values (new.product_id, 0)
  on conflict (product_id) do nothing;
  return new;
end;
$$;

revoke all on function private.create_inventory_for_product() from public, anon, authenticated;
create trigger products_create_inventory
after insert on public.products
for each row execute function private.create_inventory_for_product();

create or replace function private.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.id = (select auth.uid())
    and p.status = true
  limit 1;
$$;

create or replace function private.current_customer_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.customer_id
  from public.customers c
  where c.user_id = (select auth.uid())
  limit 1;
$$;

create or replace function private.is_admin_or_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.current_user_role() in ('admin', 'staff'), false);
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
    where o.order_id = p_order_id
      and c.user_id = (select auth.uid())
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
    where d.order_id = p_order_id
      and d.user_id = (select auth.uid())
  );
$$;

revoke all on function private.current_user_role() from public, anon;
revoke all on function private.current_customer_id() from public, anon;
revoke all on function private.is_admin_or_staff() from public, anon;
revoke all on function private.owns_order(uuid) from public, anon;
revoke all on function private.is_assigned_delivery(uuid) from public, anon;
grant execute on function private.current_user_role() to authenticated;
grant execute on function private.current_customer_id() to authenticated;
grant execute on function private.is_admin_or_staff() to authenticated;
grant execute on function private.owns_order(uuid) to authenticated;
grant execute on function private.is_assigned_delivery(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.customers enable row level security;
alter table public.products enable row level security;
alter table public.inventory enable row level security;
alter table public.customer_orders enable row level security;
alter table public.order_details enable row level security;
alter table public.stock_transactions enable row level security;
alter table public.deliveries enable row level security;

create policy profiles_select_own_or_staff
on public.profiles for select to authenticated
using (id = (select auth.uid()) or (select private.is_admin_or_staff()));

create policy customers_select_own_or_staff
on public.customers for select to authenticated
using (user_id = (select auth.uid()) or (select private.is_admin_or_staff()));

create policy customers_update_own_or_staff
on public.customers for update to authenticated
using (user_id = (select auth.uid()) or (select private.is_admin_or_staff()))
with check (user_id = (select auth.uid()) or (select private.is_admin_or_staff()));

create policy products_public_select
on public.products for select to anon
using (status = true);

create policy products_authenticated_select
on public.products for select to authenticated
using (status = true or (select private.is_admin_or_staff()));

create policy products_staff_insert
on public.products for insert to authenticated
with check ((select private.is_admin_or_staff()));

create policy products_staff_update
on public.products for update to authenticated
using ((select private.is_admin_or_staff()))
with check ((select private.is_admin_or_staff()));

create policy products_staff_delete
on public.products for delete to authenticated
using ((select private.is_admin_or_staff()));

create policy inventory_authenticated_select
on public.inventory for select to authenticated
using (true);

create policy orders_select_authorized
on public.customer_orders for select to authenticated
using (
  customer_id = (select private.current_customer_id())
  or (select private.is_admin_or_staff())
  or (select private.is_assigned_delivery(order_id))
);

create policy order_details_select_authorized
on public.order_details for select to authenticated
using (
  (select private.owns_order(order_id))
  or (select private.is_admin_or_staff())
  or (select private.is_assigned_delivery(order_id))
);

create policy stock_transactions_select_staff
on public.stock_transactions for select to authenticated
using ((select private.is_admin_or_staff()));

create policy deliveries_select_authorized
on public.deliveries for select to authenticated
using (
  (select private.owns_order(order_id))
  or user_id = (select auth.uid())
  or (select private.is_admin_or_staff())
);

grant usage on schema public to anon, authenticated;
grant select on public.products to anon, authenticated;
grant select on public.profiles, public.customers, public.inventory,
  public.customer_orders, public.order_details, public.stock_transactions,
  public.deliveries to authenticated;
grant update (customer_name, contact_number, email, address)
  on public.customers to authenticated;
grant insert, update, delete on public.products to authenticated;

create or replace function public.create_customer_order(
  p_items jsonb,
  p_delivery_address text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_order_id uuid;
  v_total numeric(12,2) := 0;
  v_item record;
  v_price numeric(12,2);
  v_stock integer;
begin
  if (select auth.uid()) is null then
    raise exception 'You must be signed in to place an order.';
  end if;

  if private.current_user_role() <> 'customer' then
    raise exception 'Only customer accounts can place orders.';
  end if;

  select c.customer_id into v_customer_id
  from public.customers c
  where c.user_id = (select auth.uid());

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

    select p.unit_price, i.current_stock
    into v_price, v_stock
    from public.products p
    join public.inventory i on i.product_id = p.product_id
    where p.product_id = v_item.product_id
      and p.status = true
    for update of p, i;

    if not found then
      raise exception 'One or more selected products are unavailable.';
    end if;

    if v_stock < v_item.quantity then
      raise exception 'There is not enough stock for one or more selected products.';
    end if;

    v_total := v_total + (v_price * v_item.quantity);
  end loop;

  insert into public.customer_orders (customer_id, total_amount, order_status)
  values (v_customer_id, round(v_total, 2), 'pending')
  returning order_id into v_order_id;

  for v_item in
    select x.product_id, sum(x.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer)
    group by x.product_id
    order by x.product_id
  loop
    select p.unit_price into v_price
    from public.products p
    where p.product_id = v_item.product_id;

    insert into public.order_details (order_id, product_id, quantity, unit_price)
    values (v_order_id, v_item.product_id, v_item.quantity, v_price);

    update public.inventory
    set current_stock = current_stock - v_item.quantity,
        last_updated = now()
    where product_id = v_item.product_id;

    insert into public.stock_transactions (
      product_id, user_id, transaction_type, quantity, remarks
    )
    values (
      v_item.product_id,
      (select auth.uid()),
      'stock_out',
      v_item.quantity,
      'Reserved for order ' || v_order_id::text
    );
  end loop;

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
security definer
set search_path = ''
as $$
declare
  v_stock integer;
begin
  if (select auth.uid()) is null or not private.is_admin_or_staff() then
    raise exception 'You are not authorized to update inventory.';
  end if;

  if p_transaction_type not in ('stock_in', 'stock_out')
     or p_quantity is null or p_quantity < 1 or p_quantity > 1000000 then
    raise exception 'Enter a valid stock transaction.';
  end if;

  select i.current_stock into v_stock
  from public.inventory i
  where i.product_id = p_product_id
  for update;

  if not found then
    raise exception 'Inventory record was not found.';
  end if;

  if p_transaction_type = 'stock_out' and v_stock < p_quantity then
    raise exception 'Stock-out quantity exceeds the available inventory.';
  end if;

  update public.inventory
  set current_stock = case
      when p_transaction_type = 'stock_in' then current_stock + p_quantity
      else current_stock - p_quantity
    end,
    last_updated = now()
  where product_id = p_product_id;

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
security definer
set search_path = ''
as $$
declare
  v_current_status text;
  v_delivery_status text;
  v_item record;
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

    for v_item in
      select od.product_id, od.quantity
      from public.order_details od
      where od.order_id = p_order_id
    loop
      update public.inventory
      set current_stock = current_stock + v_item.quantity,
          last_updated = now()
      where product_id = v_item.product_id;

      insert into public.stock_transactions (
        product_id, user_id, transaction_type, quantity, remarks
      )
      values (
        v_item.product_id,
        (select auth.uid()),
        'stock_in',
        v_item.quantity,
        'Restocked from cancelled order ' || p_order_id::text
      );
    end loop;

    update public.deliveries
    set delivery_status = 'cancelled',
        remarks = coalesce(remarks || E'\n', '') || 'Order cancelled'
    where order_id = p_order_id
      and delivery_status <> 'delivered';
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
security definer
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
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_assigned_user_id uuid;
  v_current_status text;
  v_role text;
begin
  v_role := private.current_user_role();
  if (select auth.uid()) is null or v_role not in ('admin', 'staff', 'delivery') then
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

  if p_new_status = 'in_transit' then
    update public.customer_orders
    set order_status = 'out_for_delivery'
    where order_id = v_order_id
      and order_status = 'processing';
  elsif p_new_status = 'delivered' then
    update public.customer_orders
    set order_status = 'delivered'
    where order_id = v_order_id;
  elsif p_new_status = 'failed' then
    update public.customer_orders
    set order_status = 'processing'
    where order_id = v_order_id
      and order_status = 'out_for_delivery';
  end if;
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

comment on table public.profiles is 'Application profile and role for each Supabase Auth user. Passwords remain managed by Supabase Auth.';
comment on table public.customers is 'Customer contact and delivery details linked to a Supabase Auth profile.';
comment on table public.customer_orders is 'Customer orders and their current processing status.';
comment on table public.order_details is 'Product line items and unit-price snapshots for each customer order.';
comment on table public.inventory is 'Current on-hand stock by product.';
comment on table public.stock_transactions is 'Auditable stock-in and stock-out history.';
comment on table public.deliveries is 'Delivery assignments and status; does not store GPS coordinates or external logistics events.';


