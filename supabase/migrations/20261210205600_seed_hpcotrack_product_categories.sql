-- Seed the standard Hawaiian-Philippine Company product catalog categories.
-- The functional unique index makes this safe to run more than once.
insert into public.product_categories (category_name, is_active)
values
  ('Sugar Cane', true),
  ('Raw Sugar', true),
  ('SRS / Washed Sugar', true),
  ('Muscovado Sugar', true)
on conflict ((lower(btrim(category_name))))
do update set
  category_name = excluded.category_name,
  is_active = true,
  updated_at = now();
