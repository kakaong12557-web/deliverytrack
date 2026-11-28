create table public.order_payments (
  payment_id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.customer_orders(order_id) on delete restrict,
  amount numeric(12,2) not null,
  payment_method varchar(40) not null,
  reference_number varchar(100),
  remarks varchar(250),
  payment_date timestamptz not null default now(),
  recorded_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint order_payments_amount_positive check (amount > 0),
  constraint order_payments_method_valid check (
    length(btrim(payment_method)) between 2 and 40
  ),
  constraint order_payments_reference_length check (
    reference_number is null or length(btrim(reference_number)) <= 100
  ),
  constraint order_payments_remarks_length check (
    remarks is null or length(btrim(remarks)) <= 250
  )
);

create index order_payments_order_date_idx
  on public.order_payments(order_id, payment_date desc);
create index order_payments_payment_date_idx
  on public.order_payments(payment_date desc);

alter table public.order_payments enable row level security;

revoke all on table public.order_payments from public, anon, authenticated;
grant select, insert on table public.order_payments to authenticated;

create policy order_payments_select_authorized
on public.order_payments
for select
to authenticated
using (
  (select private.is_active_user())
  and (
    (select private.is_admin_or_staff())
    or (select private.owns_order(order_payments.order_id))
  )
);

create policy order_payments_insert_staff
on public.order_payments
for insert
to authenticated
with check (
  (select private.is_active_user())
  and (select private.is_admin_or_staff())
  and recorded_by = (select auth.uid())
);

create or replace function private.validate_order_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_total numeric(12,2);
  v_paid numeric(12,2);
  v_status text;
begin
  if (select auth.uid()) is null
     or not private.is_active_user()
     or not private.is_admin_or_staff() then
    raise exception 'Only active administrators and staff can record payments.';
  end if;

  if new.recorded_by is distinct from (select auth.uid()) then
    raise exception 'The payment recorder must match the signed-in user.';
  end if;

  if new.amount is null or new.amount <= 0 then
    raise exception 'Payment amount must be greater than zero.';
  end if;

  if new.payment_method is null
     or length(btrim(new.payment_method)) < 2
     or length(btrim(new.payment_method)) > 40 then
    raise exception 'Enter a valid payment method.';
  end if;

  select o.total_amount, o.order_status
  into v_total, v_status
  from public.customer_orders o
  where o.order_id = new.order_id
  for update;

  if not found then
    raise exception 'The selected order was not found.';
  end if;

  if v_status = 'cancelled' then
    raise exception 'Payments cannot be recorded against a cancelled order.';
  end if;

  select coalesce(sum(p.amount), 0)
  into v_paid
  from public.order_payments p
  where p.order_id = new.order_id;

  if v_paid + new.amount > v_total then
    raise exception 'Payment exceeds the outstanding balance of %.',
      to_char(greatest(v_total - v_paid, 0), 'FM9999999990.00');
  end if;

  return new;
end;
$$;

create trigger order_payments_validate_before_insert
before insert on public.order_payments
for each row execute function private.validate_order_payment();

comment on table public.order_payments is
  'Append-only manual payment receipts recorded by active administrators or staff. Does not process online payments or refunds.';
comment on column public.order_payments.amount is
  'Amount actually received and manually recorded by staff; not an order quotation.';
comment on column public.order_payments.recorded_by is
  'Authenticated staff account that recorded the receipt.';

create or replace function private.apply_stock_transaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_stock integer;
  v_next_stock bigint;
begin
  select i.current_stock
  into v_stock
  from public.inventory i
  where i.product_id = new.product_id
  for update;

  if not found then
    raise exception 'Inventory record was not found for this product.';
  end if;

  if new.quantity is null or new.quantity < 1 then
    raise exception 'Stock transaction quantity must be greater than zero.';
  end if;

  if new.transaction_type not in ('stock_in', 'stock_out') then
    raise exception 'Invalid stock transaction type.';
  end if;

  if new.transaction_type = 'stock_out' and v_stock < new.quantity then
    raise exception 'Stock-out quantity exceeds available inventory.';
  end if;

  v_next_stock := case
    when new.transaction_type = 'stock_in'
      then v_stock::bigint + new.quantity::bigint
    else v_stock::bigint - new.quantity::bigint
  end;

  if v_next_stock > 2147483647 then
    raise exception 'The resulting stock quantity exceeds the maximum supported value.';
  end if;

  if v_next_stock < 0 then
    raise exception 'Stock cannot be negative.';
  end if;

  update public.inventory
  set current_stock = v_next_stock::integer,
      last_updated = now()
  where product_id = new.product_id;

  return new;
end;
$function$;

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
    'total_collected', (
      select coalesce(sum(p.amount), 0)
      from public.order_payments p
      where p.payment_date >= v_from and p.payment_date < v_until
    ),
    'by_method', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'method', method_rows.payment_method,
          'payment_count', method_rows.payment_count,
          'amount_collected', method_rows.amount_collected
        )
        order by method_rows.amount_collected desc
      ), '[]'::jsonb)
      from (
        select
          p.payment_method,
          count(*) as payment_count,
          coalesce(sum(p.amount), 0) as amount_collected
        from public.order_payments p
        where p.payment_date >= v_from and p.payment_date < v_until
        group by p.payment_method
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
        where p.payment_date >= v_from and p.payment_date < v_until
        group by (p.payment_date at time zone 'Asia/Manila')::date
      ) daily on daily.payment_day = g.day_value::date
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

comment on function public.get_admin_payment_reporting_summary(date, date) is
  'Aggregates manually recorded payment receipts by Philippine-time date range for active administrators and staff.';

