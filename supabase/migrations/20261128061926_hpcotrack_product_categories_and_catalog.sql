create table public.product_categories (
  category_id uuid primary key default gen_random_uuid(),
  category_name varchar(80) not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_categories_name_nonblank
    check (length(btrim(category_name)) between 1 and 80)
);

create unique index product_categories_name_lower_uidx
  on public.product_categories (lower(btrim(category_name)));

alter table public.products
  add column category_id uuid
  references public.product_categories(category_id)
  on delete set null;

create index products_category_id_idx
  on public.products(category_id);

alter table public.product_categories enable row level security;
grant select on public.product_categories to authenticated;
grant insert, update on public.product_categories to authenticated;

create policy product_categories_select_authorized
on public.product_categories for select to authenticated
using (
  (select private.is_active_user())
  and (is_active or (select private.is_admin_or_staff()))
);

create policy product_categories_staff_insert
on public.product_categories for insert to authenticated
with check (
  (select private.is_active_user())
  and (select private.is_admin_or_staff())
);

create policy product_categories_staff_update
on public.product_categories for update to authenticated
using (
  (select private.is_active_user())
  and (select private.is_admin_or_staff())
)
with check (
  (select private.is_active_user())
  and (select private.is_admin_or_staff())
);

create or replace function public.create_product_with_stock_and_category(
  p_product_name text,
  p_description text,
  p_unit_price numeric,
  p_reorder_level integer,
  p_initial_stock integer,
  p_image_path text,
  p_category_id uuid
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_product_id uuid;
begin
  if (select auth.uid()) is null
     or not private.is_active_user()
     or not private.is_admin_or_staff() then
    raise exception 'You are not authorized to create products.';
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

  if p_initial_stock is null or p_initial_stock < 0 or p_initial_stock > 1000000 then
    raise exception 'Initial stock must be between 0 and 1,000,000.';
  end if;

  if p_image_path is not null
     and p_image_path !~ '^products/[0-9a-f-]+\.(jpg|jpeg|png|webp|avif)$' then
    raise exception 'Invalid product image path.';
  end if;

  if p_category_id is not null
     and not exists (
       select 1 from public.product_categories c
       where c.category_id = p_category_id and c.is_active = true
     ) then
    raise exception 'Select an active product category.';
  end if;

  insert into public.products (
    product_name, description, unit_price, reorder_level, image_path, category_id
  )
  values (
    btrim(p_product_name), coalesce(p_description, ''), p_unit_price,
    p_reorder_level, p_image_path, p_category_id
  )
  returning product_id into v_product_id;

  if p_initial_stock > 0 then
    insert into public.stock_transactions (
      product_id, user_id, transaction_type, quantity, remarks
    )
    values (
      v_product_id, (select auth.uid()), 'stock_in',
      p_initial_stock, 'Initial stock recorded when product was created'
    );
  end if;

  return v_product_id;
end;
$$;

revoke all on function public.create_product_with_stock_and_category(
  text,text,numeric,integer,integer,text,uuid
) from public, anon;
grant execute on function public.create_product_with_stock_and_category(
  text,text,numeric,integer,integer,text,uuid
) to authenticated;

create or replace function public.update_product_and_add_stock_with_category(
  p_product_id uuid,
  p_product_name text,
  p_description text,
  p_unit_price numeric,
  p_reorder_level integer,
  p_additional_stock integer,
  p_category_id uuid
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

  if p_category_id is not null
     and not exists (
       select 1 from public.product_categories c
       where c.category_id = p_category_id
     ) then
    raise exception 'The selected product category does not exist.';
  end if;

  update public.products
  set product_name = btrim(p_product_name),
      description = coalesce(p_description, ''),
      unit_price = p_unit_price,
      reorder_level = p_reorder_level,
      category_id = p_category_id
  where product_id = p_product_id
  returning product_id into v_updated_product_id;

  if v_updated_product_id is null then
    raise exception 'Product was not found or could not be updated.';
  end if;

  if p_additional_stock > 0 then
    insert into public.stock_transactions (
      product_id, user_id, transaction_type, quantity, remarks
    )
    values (
      p_product_id, (select auth.uid()), 'stock_in',
      p_additional_stock, 'Additional stock recorded while updating product'
    );
  end if;
end;
$$;

revoke all on function public.update_product_and_add_stock_with_category(
  uuid,text,text,numeric,integer,integer,uuid
) from public, anon;
grant execute on function public.update_product_and_add_stock_with_category(
  uuid,text,text,numeric,integer,integer,uuid
) to authenticated;

