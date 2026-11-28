create or replace function public.assign_delivery(
  p_delivery_id uuid,
  p_delivery_user_id uuid,
  p_delivery_date timestamptz default null
)
returns void
language plpgsql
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

  if v_delivery_status in ('in_transit', 'delivered', 'cancelled') then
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

create or replace function public.get_admin_delivery_performance_summary(
  p_start_date date,
  p_end_date date
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_from timestamptz;
  v_until timestamptz;
  v_summary jsonb;
begin
  if (select auth.uid()) is null
     or not private.is_active_user()
     or not private.is_admin_or_staff() then
    raise exception 'Only active administrators and staff can view delivery performance.';
  end if;

  if p_start_date is null or p_end_date is null then
    raise exception 'Choose both a report start date and end date.';
  end if;

  if p_end_date < p_start_date then
    raise exception 'The report end date must be on or after the start date.';
  end if;

  if p_end_date - p_start_date > 365 then
    raise exception 'A report period cannot exceed 366 days.';
  end if;

  v_from := p_start_date::timestamp at time zone 'Asia/Manila';
  v_until := (p_end_date + 1)::timestamp at time zone 'Asia/Manila';

  select jsonb_build_object(
    'total_count', count(*),
    'unassigned_count', count(*) filter (
      where d.delivery_status in ('pending','assigned','in_transit')
        and d.user_id is null
    ),
    'overdue_active_count', count(*) filter (
      where d.delivery_status in ('pending','assigned','in_transit')
        and d.delivery_date is not null
        and d.delivery_date < now()
    ),
    'scheduled_count', count(*) filter (where d.delivery_date is not null),
    'delivered_count', count(*) filter (where d.delivery_status = 'delivered'),
    'failed_count', count(*) filter (where d.delivery_status = 'failed'),
    'delivered_with_schedule_count', count(*) filter (
      where d.delivery_status = 'delivered'
        and d.delivery_date is not null
        and completed.first_completed_at is not null
    ),
    'on_time_delivered_count', count(*) filter (
      where d.delivery_status = 'delivered'
        and d.delivery_date is not null
        and completed.first_completed_at is not null
        and completed.first_completed_at <= d.delivery_date
    ),
    'late_delivered_count', count(*) filter (
      where d.delivery_status = 'delivered'
        and d.delivery_date is not null
        and completed.first_completed_at is not null
        and completed.first_completed_at > d.delivery_date
    ),
    'on_time_rate', coalesce(round(
      count(*) filter (
        where d.delivery_status = 'delivered'
          and d.delivery_date is not null
          and completed.first_completed_at is not null
          and completed.first_completed_at <= d.delivery_date
      )::numeric * 100 /
      nullif(count(*) filter (
        where d.delivery_status = 'delivered'
          and d.delivery_date is not null
          and completed.first_completed_at is not null
      ), 0), 1
    ), 0),
    'average_hours_to_completion', (
      select round(avg(
        extract(epoch from (finished.first_completed_at - d2.created_at))/3600.0
      )::numeric, 1)
      from public.deliveries d2
      join lateral (
        select min(h.created_at) as first_completed_at
        from public.delivery_status_history h
        where h.delivery_id = d2.delivery_id
          and h.new_status = 'delivered'
      ) finished on finished.first_completed_at is not null
      where d2.created_at >= v_from and d2.created_at < v_until
    ),
    'status_breakdown', coalesce((
      select jsonb_agg(
        jsonb_build_object('status', status_rows.delivery_status, 'count', status_rows.delivery_count)
        order by status_rows.delivery_status
      )
      from (
        select d2.delivery_status,count(*)::integer as delivery_count
        from public.deliveries d2
        where d2.created_at >= v_from and d2.created_at < v_until
        group by d2.delivery_status
      ) status_rows
    ), '[]'::jsonb)
  )
  into v_summary
  from public.deliveries d
  left join lateral (
    select min(h.created_at) as first_completed_at
    from public.delivery_status_history h
    where h.delivery_id = d.delivery_id
      and h.new_status = 'delivered'
  ) completed on true
  where d.created_at >= v_from and d.created_at < v_until;

  return v_summary;
end;
$$;

revoke all on function public.get_admin_delivery_performance_summary(date,date)
from public, anon;
grant execute on function public.get_admin_delivery_performance_summary(date,date)
to authenticated;

comment on function public.get_admin_delivery_performance_summary(date,date) is
  'Aggregates delivery assignment, overdue schedule, on-time completion and status metrics for active administrators and staff using Philippine-time date ranges.';

