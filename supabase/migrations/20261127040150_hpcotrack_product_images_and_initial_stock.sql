alter table public.products
  add column if not exists image_path text;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'product-images',
  'product-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']::text[]
)
on conflict (id) do update
set
  name = excluded.name,
  public = true,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists product_images_staff_insert on storage.objects;
create policy product_images_staff_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'product-images'
  and (select private.is_active_user())
  and (select private.is_admin_or_staff())
  and (storage.foldername(name))[1] = 'products'
);

drop policy if exists product_images_staff_delete on storage.objects;
create policy product_images_staff_delete
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'product-images'
  and (select private.is_active_user())
  and (select private.is_admin_or_staff())
  and (storage.foldername(name))[1] = 'products'
);

create or replace function public.create_product_with_stock(
  p_product_name text,
  p_description text,
  p_unit_price numeric,
  p_reorder_level integer,
  p_initial_stock integer,
  p_image_path text default null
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

  insert into public.products (
    product_name,
    description,
    unit_price,
    reorder_level,
    image_path
  )
  values (
    btrim(p_product_name),
    coalesce(p_description, ''),
    p_unit_price,
    p_reorder_level,
    p_image_path
  )
  returning product_id into v_product_id;

  if p_initial_stock > 0 then
    insert into public.stock_transactions (
      product_id,
      user_id,
      transaction_type,
      quantity,
      remarks
    )
    values (
      v_product_id,
      (select auth.uid()),
      'stock_in',
      p_initial_stock,
      'Initial stock recorded when product was created'
    );
  end if;

  return v_product_id;
end;
$$;

revoke all on function public.create_product_with_stock(text, text, numeric, integer, integer, text)
from public, anon;
grant execute on function public.create_product_with_stock(text, text, numeric, integer, integer, text)
to authenticated;

comment on column public.products.image_path is
  'Optional path to the public product image in the product-images Supabase Storage bucket.';

