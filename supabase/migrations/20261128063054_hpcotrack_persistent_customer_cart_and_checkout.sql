create table public.customer_carts (
  cart_id uuid primary key default gen_random_uuid(),
  customer_id uuid not null unique
    references public.customers(customer_id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.customer_cart_items (
  cart_item_id uuid primary key default gen_random_uuid(),
  cart_id uuid not null
    references public.customer_carts(cart_id) on delete cascade,
  product_id uuid not null
    references public.products(product_id) on delete restrict,
  quantity integer not null
    check (quantity between 1 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_cart_items_cart_product_key unique (cart_id, product_id)
);

create index customer_cart_items_product_id_idx
  on public.customer_cart_items(product_id);

create trigger customer_cart_items_touch_updated_at
before update on public.customer_cart_items
for each row execute function private.touch_updated_at();

alter table public.customer_carts enable row level security;
alter table public.customer_cart_items enable row level security;

grant select, insert on public.customer_carts to authenticated;
grant select, insert, update, delete on public.customer_cart_items to authenticated;

create policy customer_carts_select_own
on public.customer_carts for select to authenticated
using (
  (select private.is_active_user())
  and (select private.current_user_role()) = 'customer'
  and customer_id = (select private.current_customer_id())
);

create policy customer_carts_insert_own
on public.customer_carts for insert to authenticated
with check (
  (select private.is_active_user())
  and (select private.current_user_role()) = 'customer'
  and customer_id = (select private.current_customer_id())
);

create policy customer_cart_items_select_own
on public.customer_cart_items for select to authenticated
using (
  (select private.is_active_user())
  and (select private.current_user_role()) = 'customer'
  and exists (
    select 1
    from public.customer_carts c
    where c.cart_id = customer_cart_items.cart_id
      and c.customer_id = (select private.current_customer_id())
  )
);

create policy customer_cart_items_insert_own_available
on public.customer_cart_items for insert to authenticated
with check (
  (select private.is_active_user())
  and (select private.current_user_role()) = 'customer'
  and exists (
    select 1
    from public.customer_carts c
    where c.cart_id = customer_cart_items.cart_id
      and c.customer_id = (select private.current_customer_id())
  )
  and exists (
    select 1
    from public.products p
    join public.inventory i on i.product_id = p.product_id
    where p.product_id = customer_cart_items.product_id
      and p.status = true
      and i.current_stock >= customer_cart_items.quantity
  )
);

create policy customer_cart_items_update_own_available
on public.customer_cart_items for update to authenticated
using (
  (select private.is_active_user())
  and (select private.current_user_role()) = 'customer'
  and exists (
    select 1
    from public.customer_carts c
    where c.cart_id = customer_cart_items.cart_id
      and c.customer_id = (select private.current_customer_id())
  )
)
with check (
  (select private.is_active_user())
  and (select private.current_user_role()) = 'customer'
  and exists (
    select 1
    from public.customer_carts c
    where c.cart_id = customer_cart_items.cart_id
      and c.customer_id = (select private.current_customer_id())
  )
  and exists (
    select 1
    from public.products p
    join public.inventory i on i.product_id = p.product_id
    where p.product_id = customer_cart_items.product_id
      and p.status = true
      and i.current_stock >= customer_cart_items.quantity
  )
);

create policy customer_cart_items_delete_own
on public.customer_cart_items for delete to authenticated
using (
  (select private.is_active_user())
  and (select private.current_user_role()) = 'customer'
  and exists (
    select 1
    from public.customer_carts c
    where c.cart_id = customer_cart_items.cart_id
      and c.customer_id = (select private.current_customer_id())
  )
);

create or replace function public.get_or_create_customer_cart()
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_cart_id uuid;
begin
  if (select auth.uid()) is null
     or not private.is_active_user()
     or private.current_user_role() <> 'customer' then
    raise exception 'Only active customer accounts can access a shopping cart.';
  end if;

  v_customer_id := private.current_customer_id();
  if v_customer_id is null then
    raise exception 'Customer profile was not found.';
  end if;

  select c.cart_id
  into v_cart_id
  from public.customer_carts c
  where c.customer_id = v_customer_id;

  if v_cart_id is null then
    insert into public.customer_carts(customer_id)
    values (v_customer_id)
    on conflict (customer_id) do nothing;

    select c.cart_id
    into v_cart_id
    from public.customer_carts c
    where c.customer_id = v_customer_id;
  end if;

  if v_cart_id is null then
    raise exception 'Unable to initialize your shopping cart. Please try again.';
  end if;

  return v_cart_id;
end;
$$;

revoke all on function public.get_or_create_customer_cart() from public, anon;
grant execute on function public.get_or_create_customer_cart() to authenticated;

create or replace function public.set_customer_cart_item(
  p_product_id uuid,
  p_quantity integer
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_cart_id uuid;
  v_stock integer;
  v_active boolean;
begin
  if p_product_id is null then
    raise exception 'Select a valid product.';
  end if;

  if p_quantity is null or p_quantity < 0 or p_quantity > 10000 then
    raise exception 'Cart quantity must be between 0 and 10,000.';
  end if;

  v_cart_id := public.get_or_create_customer_cart();

  if p_quantity = 0 then
    delete from public.customer_cart_items
    where cart_id = v_cart_id
      and product_id = p_product_id;
    return;
  end if;

  select p.status, i.current_stock
  into v_active, v_stock
  from public.products p
  join public.inventory i on i.product_id = p.product_id
  where p.product_id = p_product_id
  for update of p, i;

  if not found or v_active is not true then
    raise exception 'This product is no longer available.';
  end if;

  if v_stock < p_quantity then
    raise exception 'Only % unit(s) are currently available.', v_stock;
  end if;

  insert into public.customer_cart_items(cart_id, product_id, quantity)
  values (v_cart_id, p_product_id, p_quantity)
  on conflict (cart_id, product_id)
  do update set quantity = excluded.quantity;
end;
$$;

revoke all on function public.set_customer_cart_item(uuid,integer) from public, anon;
grant execute on function public.set_customer_cart_item(uuid,integer) to authenticated;

drop function public.create_customer_order(jsonb,text);

create function public.create_customer_order(
  p_items jsonb,
  p_delivery_address text,
  p_delivery_date date default null,
  p_delivery_notes text default null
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
  v_delivery_date timestamptz;
begin
  if (select auth.uid()) is null
     or coalesce(private.current_user_role(), '') <> 'customer' then
    raise exception 'Only active customer accounts can place orders.';
  end if;

  v_customer_id := private.current_customer_id();
  if v_customer_id is null then
    raise exception 'Customer profile was not found.';
  end if;

  if p_delivery_address is null or length(btrim(p_delivery_address)) < 8
     or length(btrim(p_delivery_address)) > 500 then
    raise exception 'Enter a complete delivery address.';
  end if;

  if p_delivery_date is not null
     and p_delivery_date < (now() at time zone 'Asia/Manila')::date then
    raise exception 'Requested delivery date cannot be in the past.';
  end if;

  if p_delivery_notes is not null and length(btrim(p_delivery_notes)) > 1000 then
    raise exception 'Delivery notes must be 1,000 characters or fewer.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 50 then
    raise exception 'Add at least one product to your order.';
  end if;

  if p_delivery_date is not null then
    v_delivery_date := p_delivery_date::timestamp at time zone 'Asia/Manila';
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

  insert into public.deliveries (
    order_id,
    delivery_address,
    delivery_date,
    remarks
  )
  values (
    v_order_id,
    btrim(p_delivery_address),
    v_delivery_date,
    nullif(btrim(coalesce(p_delivery_notes, '')), '')
  );

  return v_order_id;
end;
$$;

revoke all on function public.create_customer_order(jsonb,text,date,text)
from public, anon;
grant execute on function public.create_customer_order(jsonb,text,date,text)
to authenticated;

create or replace function public.checkout_customer_cart(
  p_recipient_name text,
  p_contact_number text,
  p_address_line text,
  p_city text,
  p_province text,
  p_requested_delivery_date date,
  p_delivery_notes text default null,
  p_confirmed boolean default false
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_cart_id uuid;
  v_items jsonb;
  v_full_address text;
  v_order_id uuid;
begin
  if (select auth.uid()) is null
     or not private.is_active_user()
     or private.current_user_role() <> 'customer' then
    raise exception 'Only active customer accounts can check out.';
  end if;

  v_customer_id := private.current_customer_id();
  if v_customer_id is null then
    raise exception 'Customer profile was not found.';
  end if;

  if p_recipient_name is null
     or length(btrim(p_recipient_name)) < 2
     or length(btrim(p_recipient_name)) > 100 then
    raise exception 'Enter the recipient name.';
  end if;

  if p_contact_number is null
     or length(btrim(p_contact_number)) < 7
     or length(btrim(p_contact_number)) > 30 then
    raise exception 'Enter a valid contact number.';
  end if;

  if p_address_line is null
     or length(btrim(p_address_line)) < 5
     or length(btrim(p_address_line)) > 255 then
    raise exception 'Enter a complete delivery address.';
  end if;

  if p_city is null or length(btrim(p_city)) < 2 or length(btrim(p_city)) > 100 then
    raise exception 'Enter your city or municipality.';
  end if;

  if p_province is null or length(btrim(p_province)) < 2 or length(btrim(p_province)) > 100 then
    raise exception 'Enter your province.';
  end if;

  if p_requested_delivery_date is null
     or p_requested_delivery_date < (now() at time zone 'Asia/Manila')::date then
    raise exception 'Choose a delivery date that is today or later.';
  end if;

  if p_delivery_notes is not null and length(btrim(p_delivery_notes)) > 1000 then
    raise exception 'Delivery notes must be 1,000 characters or fewer.';
  end if;

  if p_confirmed is not true then
    raise exception 'Confirm that your order and delivery details are correct.';
  end if;

  v_full_address := concat_ws(', ',
    btrim(p_address_line),
    btrim(p_city),
    btrim(p_province)
  );

  v_cart_id := public.get_or_create_customer_cart();

  select jsonb_agg(
    jsonb_build_object(
      'product_id', i.product_id,
      'quantity', i.quantity
    )
    order by i.product_id
  )
  into v_items
  from public.customer_cart_items i
  where i.cart_id = v_cart_id;

  if v_items is null or jsonb_array_length(v_items) = 0 then
    raise exception 'Your cart is empty. Add products before checking out.';
  end if;

  update public.customers
  set customer_name = btrim(p_recipient_name),
      contact_number = btrim(p_contact_number),
      address = v_full_address,
      updated_at = now()
  where customer_id = v_customer_id;

  if not found then
    raise exception 'Customer profile was not found.';
  end if;

  v_order_id := public.create_customer_order(
    v_items,
    v_full_address,
    p_requested_delivery_date,
    p_delivery_notes
  );

  delete from public.customer_cart_items
  where cart_id = v_cart_id;

  return v_order_id;
end;
$$;

revoke all on function public.checkout_customer_cart(text,text,text,text,text,date,text,boolean)
from public, anon;
grant execute on function public.checkout_customer_cart(text,text,text,text,text,date,text,boolean)
to authenticated;

comment on table public.customer_carts is
  'One persistent shopping cart per customer. The cart and items survive browser refreshes and re-authentication.';
comment on table public.customer_cart_items is
  'Persistent customer cart line items. RLS enforces ownership and prevents quantities above current available stock.';
comment on function public.checkout_customer_cart(text,text,text,text,text,date,text,boolean) is
  'Atomically validates customer delivery details, creates an order using current prices and inventory, reserves stock, and clears the saved cart only after a successful order.';

