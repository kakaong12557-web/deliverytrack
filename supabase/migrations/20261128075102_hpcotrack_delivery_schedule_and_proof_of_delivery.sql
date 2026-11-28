create table public.delivery_proofs (
  delivery_proof_id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null unique
    references public.deliveries(delivery_id) on delete restrict,
  recipient_name varchar(120) not null,
  proof_notes text,
  photo_path text,
  received_at timestamptz not null default now(),
  recorded_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint delivery_proofs_recipient_name_check
    check (length(btrim(recipient_name)) between 2 and 120),
  constraint delivery_proofs_notes_length_check
    check (proof_notes is null or length(proof_notes) <= 1000),
  constraint delivery_proofs_photo_path_length_check
    check (photo_path is null or length(photo_path) <= 500)
);

create index delivery_proofs_recorded_by_idx
  on public.delivery_proofs(recorded_by);

alter table public.delivery_proofs enable row level security;

revoke all on table public.delivery_proofs from public, anon, authenticated;
grant select, insert on table public.delivery_proofs to authenticated;

create policy delivery_proofs_select_authorized
on public.delivery_proofs
for select
to authenticated
using (
  (select private.is_active_user())
  and exists (
    select 1
    from public.deliveries d
    where d.delivery_id = delivery_proofs.delivery_id
      and (
        (select private.is_admin_or_staff())
        or d.user_id = (select auth.uid())
        or (select private.owns_order(d.order_id))
      )
  )
);

create policy delivery_proofs_insert_authorized
on public.delivery_proofs
for insert
to authenticated
with check (
  (select private.is_active_user())
  and recorded_by = (select auth.uid())
  and exists (
    select 1
    from public.deliveries d
    where d.delivery_id = delivery_proofs.delivery_id
      and d.delivery_status = 'in_transit'
      and (
        (select private.is_admin_or_staff())
        or (
          (select private.current_user_role()) = 'delivery'
          and d.user_id = (select auth.uid())
        )
      )
  )
);

insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'delivery-proofs',
  'delivery-proofs',
  false,
  5242880,
  array['image/jpeg','image/png','image/webp','image/avif']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists delivery_proofs_storage_select
  on storage.objects;
create policy delivery_proofs_storage_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'delivery-proofs'
  and (select private.is_active_user())
  and exists (
    select 1
    from public.deliveries d
    where d.delivery_id::text = (storage.foldername(name))[1]
      and (
        (select private.is_admin_or_staff())
        or d.user_id = (select auth.uid())
        or (select private.owns_order(d.order_id))
      )
  )
);

drop policy if exists delivery_proofs_storage_insert
  on storage.objects;
create policy delivery_proofs_storage_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'delivery-proofs'
  and (select private.is_active_user())
  and (storage.foldername(name))[2] = (select auth.uid())::text
  and exists (
    select 1
    from public.deliveries d
    where d.delivery_id::text = (storage.foldername(name))[1]
      and d.delivery_status = 'in_transit'
      and (
        (select private.is_admin_or_staff())
        or (
          (select private.current_user_role()) = 'delivery'
          and d.user_id = (select auth.uid())
        )
      )
  )
);

drop policy if exists delivery_proofs_storage_delete_orphan
  on storage.objects;
create policy delivery_proofs_storage_delete_orphan
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'delivery-proofs'
  and (select private.is_active_user())
  and (storage.foldername(name))[2] = (select auth.uid())::text
  and exists (
    select 1
    from public.deliveries d
    where d.delivery_id::text = (storage.foldername(name))[1]
      and d.delivery_status = 'in_transit'
      and (
        (select private.is_admin_or_staff())
        or (
          (select private.current_user_role()) = 'delivery'
          and d.user_id = (select auth.uid())
        )
      )
  )
  and not exists (
    select 1
    from public.delivery_proofs dp
    where dp.photo_path = storage.objects.name
  )
);

create or replace function public.update_delivery_schedule(
  p_delivery_id uuid,
  p_delivery_date timestamptz
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
begin
  if (select auth.uid()) is null
     or not private.is_active_user()
     or not private.is_admin_or_staff() then
    raise exception 'Only active administrators and staff can update delivery schedules.';
  end if;

  if p_delivery_id is null or p_delivery_date is null then
    raise exception 'Choose a delivery and a scheduled date and time.';
  end if;

  if p_delivery_date < now() then
    raise exception 'A delivery cannot be scheduled in the past.';
  end if;

  select d.delivery_status
  into v_status
  from public.deliveries d
  where d.delivery_id = p_delivery_id
  for update;

  if not found then
    raise exception 'Delivery record was not found.';
  end if;

  if v_status in ('delivered', 'failed', 'cancelled') then
    raise exception 'A closed delivery cannot be rescheduled.';
  end if;

  update public.deliveries
  set delivery_date = p_delivery_date
  where delivery_id = p_delivery_id;
end;
$$;

revoke all on function public.update_delivery_schedule(uuid,timestamptz)
from public, anon;
grant execute on function public.update_delivery_schedule(uuid,timestamptz)
to authenticated;

create or replace function public.update_delivery_status(
  p_delivery_id uuid,
  p_new_status text,
  p_remarks text default null
)
returns void
language plpgsql
set search_path = ''
as $function$
declare
  v_order_id uuid;
  v_assigned_user_id uuid;
  v_current_status text;
  v_role text;
  v_remarks text := nullif(btrim(p_remarks), '');
begin
  v_role := private.current_user_role();

  if (select auth.uid()) is null
     or not private.is_active_user()
     or coalesce(v_role, '') not in ('admin', 'staff', 'delivery') then
    raise exception 'You are not authorized to update delivery status.';
  end if;

  if p_new_status not in ('in_transit', 'delivered', 'failed') then
    raise exception 'Invalid delivery status.';
  end if;

  if p_new_status = 'failed'
     and (v_remarks is null or length(v_remarks) < 5) then
    raise exception 'Add a clear reason of at least 5 characters for a failed delivery.';
  end if;

  if v_remarks is not null and length(v_remarks) > 1000 then
    raise exception 'Delivery remarks must be 1,000 characters or fewer.';
  end if;

  select d.order_id, d.user_id, d.delivery_status
  into v_order_id, v_assigned_user_id, v_current_status
  from public.deliveries d
  where d.delivery_id = p_delivery_id
  for update;

  if not found then
    raise exception 'Delivery record was not found.';
  end if;

  if v_role = 'delivery'
     and v_assigned_user_id is distinct from (select auth.uid()) then
    raise exception 'This delivery is not assigned to your account.';
  end if;

  if v_current_status in ('delivered', 'cancelled', 'failed') then
    raise exception 'This delivery is already closed.';
  end if;

  if p_new_status = 'delivered' then
    if v_current_status <> 'in_transit' then
      raise exception 'A delivery must be in transit before it can be completed.';
    end if;

    if not exists (
      select 1
      from public.delivery_proofs dp
      where dp.delivery_id = p_delivery_id
    ) then
      raise exception 'Record proof of delivery before completing this delivery.';
    end if;
  end if;

  if p_new_status = 'in_transit'
     and v_current_status not in ('assigned', 'in_transit') then
    raise exception 'Assign this delivery before marking it in transit.';
  end if;

  update public.deliveries
  set delivery_status = p_new_status,
      remarks = case
        when v_remarks is null then remarks
        else v_remarks
      end
  where delivery_id = p_delivery_id;
end;
$function$;

revoke all on function public.update_delivery_status(uuid,text,text)
from public, anon;
grant execute on function public.update_delivery_status(uuid,text,text)
to authenticated;

create or replace function public.complete_delivery_with_proof(
  p_delivery_id uuid,
  p_recipient_name text,
  p_proof_notes text default null,
  p_photo_path text default null,
  p_latitude numeric default null,
  p_longitude numeric default null,
  p_accuracy_m numeric default null,
  p_captured_at timestamptz default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_role text;
  v_assigned_user_id uuid;
  v_status text;
  v_proof_id uuid;
  v_remarks text;
begin
  v_role := private.current_user_role();

  if v_user_id is null
     or not private.is_active_user()
     or coalesce(v_role, '') not in ('admin', 'staff', 'delivery') then
    raise exception 'Only active delivery personnel, staff, or administrators can complete a delivery.';
  end if;

  if p_delivery_id is null then
    raise exception 'Choose a valid delivery.';
  end if;

  if p_recipient_name is null
     or length(btrim(p_recipient_name)) < 2
     or length(btrim(p_recipient_name)) > 120 then
    raise exception 'Enter the name of the person who received the delivery.';
  end if;

  if p_proof_notes is not null and length(btrim(p_proof_notes)) > 1000 then
    raise exception 'Proof notes must be 1,000 characters or fewer.';
  end if;

  if p_photo_path is not null then
    if length(p_photo_path) > 500
       or (storage.foldername(p_photo_path))[1] <> p_delivery_id::text
       or (storage.foldername(p_photo_path))[2] <> v_user_id::text
       or not exists (
         select 1
         from storage.objects o
         where o.bucket_id = 'delivery-proofs'
           and o.name = p_photo_path
       ) then
      raise exception 'The proof photo is missing or does not belong to this delivery upload.';
    end if;
  end if;

  select d.user_id, d.delivery_status
  into v_assigned_user_id, v_status
  from public.deliveries d
  where d.delivery_id = p_delivery_id
  for update;

  if not found then
    raise exception 'Delivery record was not found.';
  end if;

  if v_role = 'delivery'
     and v_assigned_user_id is distinct from v_user_id then
    raise exception 'This delivery is not assigned to your account.';
  end if;

  if v_status <> 'in_transit' then
    raise exception 'Only an in-transit delivery can be completed.';
  end if;

  insert into public.delivery_proofs (
    delivery_id,
    recipient_name,
    proof_notes,
    photo_path,
    recorded_by
  )
  values (
    p_delivery_id,
    btrim(p_recipient_name),
    nullif(btrim(coalesce(p_proof_notes, '')), ''),
    p_photo_path,
    v_user_id
  )
  returning delivery_proof_id into v_proof_id;

  v_remarks := 'Delivered to: ' || btrim(p_recipient_name);
  if nullif(btrim(coalesce(p_proof_notes, '')), '') is not null then
    v_remarks := v_remarks || E'\n' || btrim(p_proof_notes);
  end if;

  perform public.update_delivery_status_with_location(
    p_delivery_id,
    'delivered',
    v_remarks,
    p_latitude,
    p_longitude,
    p_accuracy_m,
    p_captured_at
  );

  return v_proof_id;
end;
$$;

revoke all on function public.complete_delivery_with_proof(uuid,text,text,text,numeric,numeric,numeric,timestamptz)
from public, anon;
grant execute on function public.complete_delivery_with_proof(uuid,text,text,text,numeric,numeric,numeric,timestamptz)
to authenticated;

comment on table public.delivery_proofs is
  'Append-only proof-of-delivery records. Optional photos are stored in a private Supabase Storage bucket.';
comment on column public.delivery_proofs.photo_path is
  'Private delivery-proofs bucket object path. Access is controlled by storage.objects RLS and short-lived signed URLs.';

