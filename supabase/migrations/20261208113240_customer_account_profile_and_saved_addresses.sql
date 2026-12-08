-- Customer account profile pictures and saved delivery addresses.
-- Each customer can access only records and storage objects owned by their auth user.

alter table public.customers
  add column if not exists profile_picture_path text;

grant update (profile_picture_path) on public.customers to authenticated;

create table if not exists public.customer_saved_addresses (
  address_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  label text not null check (length(btrim(label)) between 1 and 40),
  recipient_name text not null check (length(btrim(recipient_name)) between 2 and 120),
  contact_number text not null check (length(regexp_replace(contact_number, '[^0-9]', '', 'g')) >= 7),
  address_line text not null check (length(btrim(address_line)) >= 5),
  city text not null check (length(btrim(city)) >= 2),
  province text not null check (length(btrim(province)) >= 2),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customer_saved_addresses_user_created_idx
  on public.customer_saved_addresses(user_id, created_at desc);

create unique index if not exists customer_saved_addresses_one_default_idx
  on public.customer_saved_addresses(user_id)
  where is_default = true;

alter table public.customer_saved_addresses enable row level security;

drop policy if exists customer_saved_addresses_select_own on public.customer_saved_addresses;
create policy customer_saved_addresses_select_own
on public.customer_saved_addresses for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists customer_saved_addresses_insert_own on public.customer_saved_addresses;
create policy customer_saved_addresses_insert_own
on public.customer_saved_addresses for insert to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists customer_saved_addresses_update_own on public.customer_saved_addresses;
create policy customer_saved_addresses_update_own
on public.customer_saved_addresses for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists customer_saved_addresses_delete_own on public.customer_saved_addresses;
create policy customer_saved_addresses_delete_own
on public.customer_saved_addresses for delete to authenticated
using (user_id = (select auth.uid()));

grant select, insert, update, delete on public.customer_saved_addresses to authenticated;

-- Carry forward existing customer default addresses into the saved-address list.
with source_addresses as (
  select
    c.user_id,
    c.customer_name,
    c.contact_number,
    c.address,
    string_to_array(c.address, ',') as parts
  from public.customers c
  where length(btrim(coalesce(c.address, ''))) > 0
)
insert into public.customer_saved_addresses (
  user_id, label, recipient_name, contact_number, address_line, city, province, is_default
)
select
  user_id,
  'Home',
  customer_name,
  coalesce(nullif(contact_number, ''), '0000000'),
  case
    when array_length(parts, 1) >= 3
      then btrim(array_to_string(parts[1:array_length(parts, 1) - 2], ', '))
    else btrim(address)
  end,
  case
    when array_length(parts, 1) >= 3 then btrim(parts[array_length(parts, 1) - 1])
    else 'Not specified'
  end,
  case
    when array_length(parts, 1) >= 3 then btrim(parts[array_length(parts, 1)])
    else 'Not specified'
  end,
  true
from source_addresses
where not exists (
  select 1 from public.customer_saved_addresses a where a.user_id = source_addresses.user_id
)
and length(regexp_replace(coalesce(contact_number, ''), '[^0-9]', '', 'g')) >= 7
and (
  array_length(parts, 1) >= 3
  or (length(btrim(address)) >= 5)
);

create or replace function public.set_default_customer_address(p_address_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_address public.customer_saved_addresses%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'You must be signed in to manage saved addresses.';
  end if;

  select *
  into v_address
  from public.customer_saved_addresses
  where address_id = p_address_id
    and user_id = (select auth.uid())
  for update;

  if not found then
    raise exception 'The selected address does not belong to your account.';
  end if;

  update public.customer_saved_addresses
  set is_default = false, updated_at = now()
  where user_id = (select auth.uid())
    and is_default = true
    and address_id <> p_address_id;

  update public.customer_saved_addresses
  set is_default = true, updated_at = now()
  where address_id = p_address_id
    and user_id = (select auth.uid());

  update public.customers
  set address = concat_ws(', ', v_address.address_line, v_address.city, v_address.province),
      contact_number = v_address.contact_number
  where user_id = (select auth.uid());
end;
$function$;

revoke all on function public.set_default_customer_address(uuid) from public, anon;
grant execute on function public.set_default_customer_address(uuid) to authenticated;

insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'customer-profile-pictures',
  'customer-profile-pictures',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']::text[]
)
on conflict (id) do update
set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists customer_profile_pictures_select_own on storage.objects;
create policy customer_profile_pictures_select_own
on storage.objects for select to authenticated
using (
  bucket_id = 'customer-profile-pictures'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists customer_profile_pictures_insert_own on storage.objects;
create policy customer_profile_pictures_insert_own
on storage.objects for insert to authenticated
with check (
  bucket_id = 'customer-profile-pictures'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists customer_profile_pictures_delete_own on storage.objects;
create policy customer_profile_pictures_delete_own
on storage.objects for delete to authenticated
using (
  bucket_id = 'customer-profile-pictures'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
