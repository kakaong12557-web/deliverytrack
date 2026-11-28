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
  where p.product_id = p_product_id;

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

