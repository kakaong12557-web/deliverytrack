CREATE OR REPLACE FUNCTION public.get_admin_reporting_summary(p_start_date date, p_end_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_from timestamptz;
  v_until timestamptz;
  v_summary jsonb;
begin
  if (select auth.uid()) is null
     or not private.is_active_user()
     or not private.is_admin_or_staff() then
    raise exception 'Only active administrators can view management reports.';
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
    'period', jsonb_build_object('start_date', p_start_date, 'end_date', p_end_date),
    'customers', (select count(*)::integer from public.customers),
    'orders', (
      select jsonb_build_object(
        'total_count', count(*),
        'non_cancelled_count', count(*) filter (where o.order_status <> 'cancelled'),
        'cancelled_count', count(*) filter (where o.order_status = 'cancelled'),
        'order_value', coalesce(sum(o.total_amount) filter (where o.order_status <> 'cancelled'), 0),
        'all_status_order_value', coalesce(sum(o.total_amount), 0),
        'average_order_value', coalesce(avg(o.total_amount) filter (where o.order_status <> 'cancelled'), 0),
        'delivered_count', count(*) filter (where o.order_status = 'delivered'),
        'delivered_order_value', coalesce(sum(o.total_amount) filter (where o.order_status = 'delivered'), 0),
        'status_breakdown', coalesce((
          select jsonb_agg(
            jsonb_build_object('status', order_status, 'count', order_count, 'order_value', order_value)
            order by order_status
          )
          from (
            select o2.order_status,count(*)::integer as order_count,
              coalesce(sum(o2.total_amount),0) as order_value
            from public.customer_orders o2
            where o2.order_date >= v_from and o2.order_date < v_until
            group by o2.order_status
          ) status_rows
        ), '[]'::jsonb)
      )
      from public.customer_orders o
      where o.order_date >= v_from and o.order_date < v_until
    ),
    'daily_order_values', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'date',to_char(g.day_value::date,'YYYY-MM-DD'),
          'order_count',coalesce(daily.order_count,0),
          'order_value',coalesce(daily.order_value,0)
        ) order by g.day_value
      ),'[]'::jsonb)
      from generate_series(p_start_date::timestamp,p_end_date::timestamp,interval '1 day') as g(day_value)
      left join (
        select (o.order_date at time zone 'Asia/Manila')::date as order_day,
          count(*) filter (where o.order_status <> 'cancelled')::integer as order_count,
          coalesce(sum(o.total_amount) filter (where o.order_status <> 'cancelled'),0) as order_value
        from public.customer_orders o
        where o.order_date >= v_from and o.order_date < v_until
        group by (o.order_date at time zone 'Asia/Manila')::date
      ) daily on daily.order_day=g.day_value::date
    ),
    'daily_delivered_sales', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'date', to_char(g.day_value::date, 'YYYY-MM-DD'),
          'transaction_count', coalesce(daily.transaction_count, 0),
          'sales_value', coalesce(daily.sales_value, 0)
        )
        order by g.day_value
      ), '[]'::jsonb)
      from generate_series(p_start_date::timestamp, p_end_date::timestamp, interval '1 day') as g(day_value)
      left join (
        select
          (o.order_date at time zone 'Asia/Manila')::date as sale_day,
          count(*)::integer as transaction_count,
          coalesce(sum(o.total_amount), 0) as sales_value
        from public.customer_orders o
        where o.order_date >= v_from
          and o.order_date < v_until
          and o.order_status = 'delivered'
        group by (o.order_date at time zone 'Asia/Manila')::date
      ) daily on daily.sale_day = g.day_value::date
    ),
    'category_sales', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'category_id', category_rows.category_id,
          'category_name', category_rows.category_name,
          'quantity_sold', category_rows.quantity_sold,
          'transaction_count', category_rows.transaction_count,
          'sales_value', category_rows.sales_value
        )
        order by category_rows.sales_value desc, category_rows.category_name
      ), '[]'::jsonb)
      from (
        select
          coalesce(pc.category_id::text, 'uncategorized') as category_id,
          coalesce(pc.category_name, 'Uncategorized') as category_name,
          sum(od.quantity)::bigint as quantity_sold,
          count(distinct o.order_id)::integer as transaction_count,
          coalesce(sum(coalesce(od.subtotal, od.unit_price * od.quantity)), 0) as sales_value
        from public.order_details od
        join public.customer_orders o on o.order_id = od.order_id
        join public.products p on p.product_id = od.product_id
        left join public.product_categories pc on pc.category_id = p.category_id
        where o.order_date >= v_from
          and o.order_date < v_until
          and o.order_status = 'delivered'
        group by pc.category_id, pc.category_name
      ) category_rows
    ),
    'top_products', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'product_id',product_rows.product_id,
        'product_name',product_rows.product_name,
        'quantity_sold',product_rows.quantity_sold,
        'order_value',product_rows.order_value
      ) order by product_rows.quantity_sold desc,product_rows.order_value desc),'[]'::jsonb)
      from (
        select p.product_id,p.product_name,
          sum(od.quantity)::bigint as quantity_sold,
          coalesce(sum(coalesce(od.subtotal,od.unit_price*od.quantity)),0) as order_value
        from public.order_details od
        join public.customer_orders o on o.order_id=od.order_id
        join public.products p on p.product_id=od.product_id
        where o.order_date >= v_from and o.order_date < v_until
          and o.order_status <> 'cancelled'
        group by p.product_id,p.product_name
        order by sum(od.quantity) desc,
          sum(coalesce(od.subtotal,od.unit_price*od.quantity)) desc
        limit 5
      ) product_rows
    ),
    'deliveries', (
      select jsonb_build_object(
        'total_count',count(*),
        'delivered_count',count(*) filter (where d.delivery_status='delivered'),
        'failed_count',count(*) filter (where d.delivery_status='failed'),
        'active_count',count(*) filter (where d.delivery_status in ('pending','assigned','in_transit')),
        'cancelled_count',count(*) filter (where d.delivery_status='cancelled'),
        'completion_rate',coalesce(round(
          count(*) filter (where d.delivery_status='delivered')::numeric*100/nullif(count(*),0),1
        ),0),
        'average_hours_to_completion',(
          select round(avg(
            extract(epoch from (completed.first_completed_at-d2.created_at))/3600.0
          )::numeric,1)
          from public.deliveries d2
          join lateral (
            select min(h.created_at) as first_completed_at
            from public.delivery_status_history h
            where h.delivery_id=d2.delivery_id and h.new_status='delivered'
          ) completed on completed.first_completed_at is not null
          where d2.created_at >= v_from and d2.created_at < v_until
        ),
        'status_breakdown',coalesce((
          select jsonb_agg(jsonb_build_object('status',delivery_status,'count',delivery_count) order by delivery_status)
          from (
            select d2.delivery_status,count(*)::integer as delivery_count
            from public.deliveries d2
            where d2.created_at >= v_from and d2.created_at < v_until
            group by d2.delivery_status
          ) delivery_rows
        ),'[]'::jsonb)
      )
      from public.deliveries d
      where d.created_at >= v_from and d.created_at < v_until
    ),
    'inventory', (
      select jsonb_build_object(
        'active_product_count',count(*) filter (where p.status=true),
        'total_stock_units',coalesce(sum(i.current_stock) filter (where p.status=true),0),
        'low_stock_count',count(*) filter (where p.status=true and i.current_stock <= p.reorder_level),
        'out_of_stock_count',count(*) filter (where p.status=true and i.current_stock=0)
      )
      from public.products p
      left join public.inventory i on i.product_id=p.product_id
    ),
    'stock_movements', (
      select jsonb_build_object(
        'stock_in_transactions',count(*) filter (where st.transaction_type='stock_in'),
        'stock_in_quantity',coalesce(sum(st.quantity) filter (where st.transaction_type='stock_in'),0),
        'stock_out_transactions',count(*) filter (where st.transaction_type='stock_out'),
        'stock_out_quantity',coalesce(sum(st.quantity) filter (where st.transaction_type='stock_out'),0)
      )
      from public.stock_transactions st
      where st.transaction_date >= v_from and st.transaction_date < v_until
    )
  ) into v_summary;

  return v_summary;
end;
$function$
;

alter publication supabase_realtime
  add table public.customer_orders, public.order_details, public.order_payments;
