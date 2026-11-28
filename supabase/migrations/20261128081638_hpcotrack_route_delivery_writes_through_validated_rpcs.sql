drop policy if exists deliveries_update_staff_only
on public.deliveries;

create or replace function private.assign_delivery_secure(
  p_delivery_id uuid,
  p_delivery_user_id uuid,
  p_delivery_date timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order_id uuid;
  v_order_status text;
  v_delivery_status text;
begin
  if (select auth.uid()) is null
     or not private.is_active_user()
     or not private.is_admin_or_staff() then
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

  if p_delivery_date is not null and p_delivery_date < now() then
    raise exception 'A delivery cannot be assigned to a time in the past.';
  end if;

  select d.order_id, d.delivery_status
  into v_order_id, v_delivery_status
  from public.deliveries d
  where d.delivery_id = p_delivery_id
  for update;

  if not found then
    raise exception 'Delivery record was not found.';
  end if;

  if v_delivery_status in ('in_transit', 'delivered', 'failed', 'cancelled') then
    raise exception 'A delivery cannot be reassigned after it has started or closed.';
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
$function$;

revoke all on function private.assign_delivery_secure(uuid,uuid,timestamptz)
from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.assign_delivery_secure(uuid,uuid,timestamptz)
to authenticated;

create or replace function public.assign_delivery(
  p_delivery_id uuid,
  p_delivery_user_id uuid,
  p_delivery_date timestamptz default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform private.assign_delivery_secure(
    p_delivery_id,
    p_delivery_user_id,
    p_delivery_date
  );
end;
$$;

revoke all on function public.assign_delivery(uuid,uuid,timestamptz)
from public, anon;
grant execute on function public.assign_delivery(uuid,uuid,timestamptz)
to authenticated;

create or replace function private.update_delivery_schedule_secure(
  p_delivery_id uuid,
  p_delivery_date timestamptz
)
returns void
language plpgsql
security definer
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

revoke all on function private.update_delivery_schedule_secure(uuid,timestamptz)
from public, anon, authenticated;
grant execute on function private.update_delivery_schedule_secure(uuid,timestamptz)
to authenticated;

create or replace function public.update_delivery_schedule(
  p_delivery_id uuid,
  p_delivery_date timestamptz
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform private.update_delivery_schedule_secure(
    p_delivery_id,
    p_delivery_date
  );
end;
$$;

revoke all on function public.update_delivery_schedule(uuid,timestamptz)
from public, anon;
grant execute on function public.update_delivery_schedule(uuid,timestamptz)
to authenticated;

comment on table public.deliveries is
  'Delivery assignments and statuses are changed only through validated database RPCs; direct authenticated row updates are not permitted.';

