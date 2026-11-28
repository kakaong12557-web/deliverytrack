alter table public.order_payments
  add column entry_type varchar(12) not null default 'payment';

alter table public.order_payments
  add constraint order_payments_entry_type_check
  check (entry_type in ('payment', 'refund'));

create index order_payments_entry_type_date_idx
  on public.order_payments(entry_type, payment_date desc);

create or replace function private.validate_order_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_total numeric(12,2);
  v_paid numeric(12,2);
  v_refunded numeric(12,2);
  v_status text;
begin
  if (select auth.uid()) is null
     or not private.is_active_user()
     or not private.is_admin_or_staff() then
    raise exception 'Only active administrators and staff can record payment entries.';
  end if;

  if new.recorded_by is distinct from (select auth.uid()) then
    raise exception 'The payment recorder must match the signed-in user.';
  end if;

  if new.amount is null or new.amount <= 0 then
    raise exception 'Amount must be greater than zero.';
  end if;

  if new.payment_method is null
     or length(btrim(new.payment_method)) < 2
     or length(btrim(new.payment_method)) > 40 then
    raise exception 'Enter a valid payment method.';
  end if;

  if new.entry_type not in ('payment', 'refund') then
    raise exception 'Choose a valid payment entry type.';
  end if;

  select o.total_amount, o.order_status
  into v_total, v_status
  from public.customer_orders o
  where o.order_id = new.order_id
  for update;

  if not found then
    raise exception 'The selected order was not found.';
  end if;

  select
    coalesce(sum(p.amount) filter (where p.entry_type = 'payment'), 0),
    coalesce(sum(p.amount) filter (where p.entry_type = 'refund'), 0)
  into v_paid, v_refunded
  from public.order_payments p
  where p.order_id = new.order_id;

  if new.entry_type = 'payment' then
    if v_status = 'cancelled' then
      raise exception 'Payments cannot be recorded against a cancelled order.';
    end if;

    if v_paid - v_refunded + new.amount > v_total then
      raise exception 'Payment exceeds the outstanding balance of %.',
        to_char(greatest(v_total - (v_paid - v_refunded), 0), 'FM9999999990.00');
    end if;
  else
    if v_status <> 'cancelled' then
      raise exception 'Refunds can only be recorded after an order has been cancelled.';
    end if;

    if v_refunded + new.amount > v_paid then
      raise exception 'Refund exceeds the amount previously received and not yet refunded.';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.get_admin_payment_reporting_summary(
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
    raise exception 'Only active administrators and staff can view payment reports.';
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
$$;

revoke all on function public.get_admin_payment_reporting_summary(date, date)
from public, anon;
grant execute on function public.get_admin_payment_reporting_summary(date, date)
to authenticated;

