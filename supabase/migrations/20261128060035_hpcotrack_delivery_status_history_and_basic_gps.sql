create table public.delivery_status_history (
  delivery_status_history_id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.deliveries(delivery_id) on delete restrict,
  previous_status varchar(30),
  new_status varchar(30) not null
    check (new_status in ('pending','assigned','in_transit','delivered','failed','cancelled')),
  remarks text,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.delivery_location_records (
  delivery_location_record_id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.deliveries(delivery_id) on delete restrict,
  delivery_status_history_id uuid references public.delivery_status_history(delivery_status_history_id) on delete set null,
  driver_user_id uuid not null references public.profiles(id) on delete restrict,
  latitude numeric(10,7) not null check (latitude between -90 and 90),
  longitude numeric(10,7) not null check (longitude between -180 and 180),
  accuracy_m numeric(10,2) check (accuracy_m is null or accuracy_m between 0 and 100000),
  captured_at timestamptz not null,
  recorded_at timestamptz not null default now()
);

create index delivery_status_history_delivery_idx
  on public.delivery_status_history(delivery_id, created_at desc);
create index delivery_status_history_actor_idx
  on public.delivery_status_history(updated_by, created_at desc);
create index delivery_location_records_delivery_idx
  on public.delivery_location_records(delivery_id, captured_at desc);
create index delivery_location_records_driver_idx
  on public.delivery_location_records(driver_user_id, captured_at desc);

alter table public.delivery_status_history enable row level security;
alter table public.delivery_location_records enable row level security;

grant select on public.delivery_status_history, public.delivery_location_records
  to authenticated;

create policy delivery_status_history_select_authorized
on public.delivery_status_history for select to authenticated
using (
  (select private.is_active_user())
  and exists (
    select 1
    from public.deliveries d
    where d.delivery_id = delivery_status_history.delivery_id
      and (
        (select private.is_admin_or_staff())
        or (select private.owns_order(d.order_id))
        or d.user_id = (select auth.uid())
      )
  )
);

create policy delivery_location_records_select_authorized
on public.delivery_location_records for select to authenticated
using (
  (select private.is_active_user())
  and exists (
    select 1
    from public.deliveries d
    where d.delivery_id = delivery_location_records.delivery_id
      and (
        (select private.is_admin_or_staff())
        or (select private.owns_order(d.order_id))
        or d.user_id = (select auth.uid())
      )
  )
);

create or replace function private.log_delivery_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.delivery_status_history (
      delivery_id, previous_status, new_status, remarks, updated_by
    )
    values (
      new.delivery_id, null, new.delivery_status, new.remarks, (select auth.uid())
    );
  elsif new.delivery_status is distinct from old.delivery_status then
    insert into public.delivery_status_history (
      delivery_id, previous_status, new_status, remarks, updated_by
    )
    values (
      new.delivery_id, old.delivery_status, new.delivery_status, new.remarks, (select auth.uid())
    );
  end if;

  return new;
end;
$$;

revoke all on function private.log_delivery_status_change() from public, anon, authenticated;
drop trigger if exists deliveries_log_status_history on public.deliveries;
create trigger deliveries_log_status_history
after insert or update of delivery_status on public.deliveries
for each row
execute function private.log_delivery_status_change();

create or replace function private.insert_delivery_location_record(
  p_delivery_id uuid,
  p_latitude numeric,
  p_longitude numeric,
  p_accuracy_m numeric,
  p_captured_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_history_id uuid;
  v_location_id uuid;
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null
     or private.current_user_role() <> 'delivery'
     or not private.is_active_user() then
    raise exception 'Only active delivery personnel can attach a device location.';
  end if;

  if not exists (
    select 1
    from public.deliveries d
    where d.delivery_id = p_delivery_id
      and d.user_id = v_user_id
  ) then
    raise exception 'This delivery is not assigned to your account.';
  end if;

  if p_latitude is null or p_longitude is null
     or p_latitude not between -90 and 90
     or p_longitude not between -180 and 180 then
    raise exception 'The captured latitude or longitude is invalid.';
  end if;

  if p_accuracy_m is not null and (p_accuracy_m < 0 or p_accuracy_m > 100000) then
    raise exception 'The captured location accuracy is invalid.';
  end if;

  if p_captured_at is null
     or p_captured_at > now() + interval '5 minutes'
     or p_captured_at < now() - interval '24 hours' then
    raise exception 'The captured location timestamp is invalid or too old.';
  end if;

  select h.delivery_status_history_id
  into v_history_id
  from public.delivery_status_history h
  where h.delivery_id = p_delivery_id
  order by h.created_at desc, h.delivery_status_history_id desc
  limit 1;

  insert into public.delivery_location_records (
    delivery_id,
    delivery_status_history_id,
    driver_user_id,
    latitude,
    longitude,
    accuracy_m,
    captured_at
  )
  values (
    p_delivery_id,
    v_history_id,
    v_user_id,
    p_latitude,
    p_longitude,
    p_accuracy_m,
    p_captured_at
  )
  returning delivery_location_record_id into v_location_id;

  return v_location_id;
end;
$$;

revoke all on function private.insert_delivery_location_record(uuid,numeric,numeric,numeric,timestamptz)
from public, anon, authenticated;

create or replace function public.update_delivery_status_with_location(
  p_delivery_id uuid,
  p_new_status text,
  p_remarks text default null,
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
  v_location_id uuid := null;
begin
  if (p_latitude is null) <> (p_longitude is null) then
    raise exception 'Both latitude and longitude are required when attaching a location.';
  end if;

  if p_latitude is null and (p_accuracy_m is not null or p_captured_at is not null) then
    raise exception 'Location accuracy and capture time require coordinates.';
  end if;

  perform public.update_delivery_status(p_delivery_id, p_new_status, p_remarks);

  if p_latitude is not null then
    v_location_id := private.insert_delivery_location_record(
      p_delivery_id,
      p_latitude,
      p_longitude,
      p_accuracy_m,
      p_captured_at
    );
  end if;

  return v_location_id;
end;
$$;

revoke all on function public.update_delivery_status_with_location(uuid,text,text,numeric,numeric,numeric,timestamptz)
from public, anon;
grant execute on function public.update_delivery_status_with_location(uuid,text,text,numeric,numeric,numeric,timestamptz)
to authenticated;

comment on table public.delivery_status_history is
  'Auditable status transitions for each delivery. Records are captured automatically by database triggers.';
comment on table public.delivery_location_records is
  'Optional one-time browser geolocation captures submitted with a delivery update. No background or continuous tracking is performed.';

