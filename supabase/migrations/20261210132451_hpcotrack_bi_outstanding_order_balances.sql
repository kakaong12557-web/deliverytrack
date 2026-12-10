CREATE OR REPLACE FUNCTION public.get_admin_payment_reporting_summary(p_start_date date, p_end_date date)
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
    raise exception 'Only active administrators can view payment reports.';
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
    'outstanding_balance', (
      select coalesce(sum(balance_rows.outstanding_balance), 0)
      from (
        select greatest(
          o.total_amount
          - coalesce(ledger.total_paid, 0)
          + coalesce(ledger.total_refunded, 0),
          0
        ) as outstanding_balance
        from public.customer_orders o
        left join lateral (
          select
            coalesce(sum(p.amount) filter (where p.entry_type = 'payment'), 0) as total_paid,
            coalesce(sum(p.amount) filter (where p.entry_type = 'refund'), 0) as total_refunded
          from public.order_payments p
          where p.order_id = o.order_id
        ) ledger on true
        where o.order_date >= v_from
          and o.order_date < v_until
          and o.order_status <> 'cancelled'
      ) balance_rows
    ),
    'outstanding_order_count', (
      select count(*)::integer
      from (
        select greatest(
          o.total_amount
          - coalesce(ledger.total_paid, 0)
          + coalesce(ledger.total_refunded, 0),
          0
        ) as outstanding_balance
        from public.customer_orders o
        left join lateral (
          select
            coalesce(sum(p.amount) filter (where p.entry_type = 'payment'), 0) as total_paid,
            coalesce(sum(p.amount) filter (where p.entry_type = 'refund'), 0) as total_refunded
          from public.order_payments p
          where p.order_id = o.order_id
        ) ledger on true
        where o.order_date >= v_from
          and o.order_date < v_until
          and o.order_status <> 'cancelled'
      ) balance_rows
      where balance_rows.outstanding_balance > 0
    ),
    'total_count', (
      select count(*)
      from public.order_payments p
      where p.payment_date >= v_from and p.payment_date < v_until
    ),
    'payment_count', (
      select count(*) from public.order_payments p
      where p.entry_type = 'payment'
        and p.payment_date >= v_from and p.payment_date < v_until
    ),
    'refund_count', (
      select count(*) from public.order_payments p
      where p.entry_type = 'refund'
        and p.payment_date >= v_from and p.payment_date < v_until
    ),
    'total_collected', (
      select coalesce(sum(p.amount), 0)
      from public.order_payments p
      where p.entry_type = 'payment'
        and p.payment_date >= v_from and p.payment_date < v_until
    ),
    'total_refunded', (
      select coalesce(sum(p.amount), 0)
      from public.order_payments p
      where p.entry_type = 'refund'
        and p.payment_date >= v_from and p.payment_date < v_until
    ),
    'net_collected', (
      select coalesce(sum(case when p.entry_type = 'payment' then p.amount else -p.amount end), 0)
      from public.order_payments p
      where p.payment_date >= v_from and p.payment_date < v_until
    ),
    'by_method', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'method', method_rows.payment_method,
          'entry_type', method_rows.entry_type,
          'transaction_count', method_rows.transaction_count,
          'amount', method_rows.amount
        )
        order by method_rows.amount desc
      ), '[]'::jsonb)
      from (
        select p.payment_method,p.entry_type,count(*) as transaction_count,
          coalesce(sum(p.amount),0) as amount
        from public.order_payments p
        where p.payment_date >= v_from and p.payment_date < v_until
        group by p.payment_method,p.entry_type
      ) method_rows
    ),
    'daily_collections', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'date', to_char(g.day_value::date, 'YYYY-MM-DD'),
          'payment_count', coalesce(daily.payment_count, 0),
          'amount_collected', coalesce(daily.amount_collected, 0)
        )
        order by g.day_value
      ), '[]'::jsonb)
      from generate_series(
        p_start_date::timestamp,
        p_end_date::timestamp,
        interval '1 day'
      ) as g(day_value)
      left join (
        select
          (p.payment_date at time zone 'Asia/Manila')::date as payment_day,
          count(*)::integer as payment_count,
          coalesce(sum(p.amount), 0) as amount_collected
        from public.order_payments p
        where p.entry_type = 'payment'
          and p.payment_date >= v_from and p.payment_date < v_until
        group by (p.payment_date at time zone 'Asia/Manila')::date
      ) daily on daily.payment_day = g.day_value::date
    ),
    'daily_refunds', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'date', to_char(g.day_value::date, 'YYYY-MM-DD'),
          'refund_count', coalesce(daily.refund_count, 0),
          'amount_refunded', coalesce(daily.amount_refunded, 0)
        )
        order by g.day_value
      ), '[]'::jsonb)
      from generate_series(
        p_start_date::timestamp,
        p_end_date::timestamp,
        interval '1 day'
      ) as g(day_value)
      left join (
        select
          (p.payment_date at time zone 'Asia/Manila')::date as refund_day,
          count(*)::integer as refund_count,
          coalesce(sum(p.amount), 0) as amount_refunded
        from public.order_payments p
        where p.entry_type = 'refund'
          and p.payment_date >= v_from and p.payment_date < v_until
        group by (p.payment_date at time zone 'Asia/Manila')::date
      ) daily on daily.refund_day = g.day_value::date
    )
  )
  into v_summary;

  return v_summary;
end;
$function$
;
