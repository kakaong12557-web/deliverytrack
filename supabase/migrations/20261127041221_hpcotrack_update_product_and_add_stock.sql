create or replace function public.update_product_and_add_stock(
  p_product_id uuid,
  p_product_name text,
  p_description text,
  p_unit_price numeric,
  p_reorder_level integer,
  p_additional_stock integer default 0
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_updated_product_id uuid;
begin
  if (select auth.uid()) is null
     or not private.is_active_user()
     or not private.is_admin_or_staff() then
    raise exception 'You are not authorized to update products or inventory.';
  end if;

  if p_product_id is null then
    raise exception 'Select a valid product.';
  end if;

  if p_product_name is null
     or length(btrim(p_product_name)) < 1
     or length(btrim(p_product_name)) > 120 then
    raise exception 'Product name must contain between 1 and 120 characters.';
  end if;

  if p_unit_price is null or p_unit_price < 0 or p_unit_price > 9999999999.99 then
    raise exception 'Enter a valid non-negative product price.';
  end if;

  if p_reorder_level is null or p_reorder_level < 0 then
    raise exception 'Reorder level cannot be negative.';
  end if;

  if p_additional_stock is null
     or p_additional_stock < 0
     or p_additional_stock > 1000000 then
    raise exception 'Additional stock must be between 0 and 1,000,000.';
  end if;

  update public.products
  set product_name = btrim(p_product_name),
      description = coalesce(p_description, ''),
      unit_price = p_unit_price,
      reorder_level = p_reorder_level
  where product_id = p_product_id
  returning product_id into v_updated_product_id;

  if v_updated_product_id is null then
    raise exception 'Product was not found or could not be updated.';
  end if;

  if p_additional_stock > 0 then
    insert into public.stock_transactions (
      product_id,
      user_id,
      transaction_type,
      quantity,
      remarks
    )
    values (
      p_product_id,
      (select auth.uid()),
      'stock_in',
      p_additional_stock,
      'Additional stock recorded while updating product'
    );
  end if;
end;
$$;

revoke all on function public.update_product_and_add_stock(uuid, text, text, numeric, integer, integer)
from public, anon;
grant execute on function public.update_product_and_add_stock(uuid, text, text, numeric, integer, integer)
to authenticated;

