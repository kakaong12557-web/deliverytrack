create table public.order_payments (
  payment_id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.customer_orders(order_id) on delete restrict,
  amount numeric(12,2) not null,
  entry_type varchar(12) not null default 'payment',
  payment_method varchar(40) not null,
  reference_number varchar(100),
  remarks varchar(250),
  payment_date timestamptz not null default now(),
  recorded_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint order_payments_amount_positive check (amount > 0),
  constraint order_payments_entry_type_check check (entry_type in ('payment', 'refund')),
  constraint order_payments_method_valid check (length(btrim(payment_method)) between 2 and 40),
  constraint order_payments_reference_length check (reference_number is null or length(btrim(reference_number)) <= 100),
  constraint order_payments_remarks_length check (remarks is null or length(btrim(remarks)) <= 250)
);

create index order_payments_order_date_idx on public.order_payments(order_id, payment_date desc);
create index order_payments_payment_date_idx on public.order_payments(payment_date desc);
create index order_payments_entry_type_date_idx on public.order_payments(entry_type, payment_date desc);
create index order_payments_recorded_by_idx on public.order_payments(recorded_by);

alter table public.order_payments enable row level security;
revoke all on table public.order_payments from public, anon, authenticated;
grant select, insert on table public.order_payments to authenticated;

create policy order_payments_select_admin on public.order_payments
for select to authenticated
using ((select private.is_active_user()) and (select private.is_admin()));

create policy order_payments_insert_admin on public.order_payments
for insert to authenticated
with check (
  (select private.is_active_user())
  and (select private.is_admin())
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
  v_refunded numeric(12,2);
  v_status text;
begin
  if (select auth.uid()) is null or not private.is_active_user() or not private.is_admin() then
    raise exception 'Only active administrators can record payment entries.';
  end if;
  if new.recorded_by is distinct from (select auth.uid()) then
    raise exception 'The payment recorder must match the signed-in administrator.';
  end if;
  if new.amount is null or new.amount <= 0 then
    raise exception 'Amount must be greater than zero.';
  end if;
  if new.payment_method is null or length(btrim(new.payment_method)) < 2 or length(btrim(new.payment_method)) > 40 then
    raise exception 'Enter a valid payment method.';
  end if;
  if new.entry_type not in ('payment', 'refund') then
    raise exception 'Choose a valid payment entry type.';
  end if;

  select o.total_amount, o.order_status into v_total, v_status
  from public.customer_orders o where o.order_id = new.order_id for update;
  if not found then raise exception 'The selected order was not found.'; end if;

  select
    coalesce(sum(p.amount) filter (where p.entry_type = 'payment'), 0),
    coalesce(sum(p.amount) filter (where p.entry_type = 'refund'), 0)
  into v_paid, v_refunded
  from public.order_payments p where p.order_id = new.order_id;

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

create trigger order_payments_validate_before_insert
before insert on public.order_payments
for each row execute function private.validate_order_payment();
revoke all on function private.validate_order_payment() from public, anon, authenticated;

comment on table public.order_payments is
  'Append-only manual payment and refund ledger. Entries are recorded by active administrators only; no online payments are processed.';
comment on column public.order_payments.amount is
  'Amount actually received or refunded and manually recorded; not an order quotation.';
comment on column public.order_payments.entry_type is
  'Payment receipts or refund entries. Refund entries are allowed only for cancelled orders and cannot exceed receipts not yet refunded.';
comment on column public.order_payments.recorded_by is
  'Authenticated administrator account that recorded the payment entry.';

create or replace function public.get_admin_payment_reporting_summary(p_start_date date, p_end_date date)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_from timestamptz; v_until timestamptz; v_summary jsonb;
begin
  if (select auth.uid()) is null or not private.is_active_user() or not private.is_admin() then
    raise exception 'Only active administrators can view payment reports.';
  end if;
  if p_start_date is null or p_end_date is null then raise exception 'Choose both a report start date and end date.'; end if;
  if p_end_date < p_start_date then raise exception 'The report end date must be on or after the start date.'; end if;
  if p_end_date - p_start_date > 365 then raise exception 'A report period cannot exceed 366 days.'; end if;

  v_from := p_start_date::timestamp at time zone 'Asia/Manila';
  v_until := (p_end_date + 1)::timestamp at time zone 'Asia/Manila';

  select jsonb_build_object(
    'period', jsonb_build_object('start_date', p_start_date, 'end_date', p_end_date),
    'outstanding_balance', (
      select coalesce(sum(greatest(o.total_amount - coalesce(l.paid,0) + coalesce(l.refunded,0),0)),0)
      from public.customer_orders o
      left join lateral (
        select coalesce(sum(p.amount) filter (where p.entry_type='payment'),0) as paid,
               coalesce(sum(p.amount) filter (where p.entry_type='refund'),0) as refunded
        from public.order_payments p where p.order_id=o.order_id
      ) l on true
      where o.order_date >= v_from and o.order_date < v_until and o.order_status <> 'cancelled'
    ),
    'outstanding_order_count', (
      select count(*)::integer from (
        select greatest(o.total_amount - coalesce(l.paid,0) + coalesce(l.refunded,0),0) as balance
        from public.customer_orders o
        left join lateral (
          select coalesce(sum(p.amount) filter (where p.entry_type='payment'),0) as paid,
                 coalesce(sum(p.amount) filter (where p.entry_type='refund'),0) as refunded
          from public.order_payments p where p.order_id=o.order_id
        ) l on true
        where o.order_date >= v_from and o.order_date < v_until and o.order_status <> 'cancelled'
      ) b where b.balance > 0
    ),
    'total_count',(select count(*) from public.order_payments p where p.payment_date >= v_from and p.payment_date < v_until),
    'payment_count',(select count(*) from public.order_payments p where p.entry_type='payment' and p.payment_date >= v_from and p.payment_date < v_until),
    'refund_count',(select count(*) from public.order_payments p where p.entry_type='refund' and p.payment_date >= v_from and p.payment_date < v_until),
    'total_collected',(select coalesce(sum(p.amount),0) from public.order_payments p where p.entry_type='payment' and p.payment_date >= v_from and p.payment_date < v_until),
    'total_refunded',(select coalesce(sum(p.amount),0) from public.order_payments p where p.entry_type='refund' and p.payment_date >= v_from and p.payment_date < v_until),
    'net_collected',(select coalesce(sum(case when p.entry_type='payment' then p.amount else -p.amount end),0) from public.order_payments p where p.payment_date >= v_from and p.payment_date < v_until),
    'by_method',(
      select coalesce(jsonb_agg(jsonb_build_object('method',m.payment_method,'entry_type',m.entry_type,'transaction_count',m.transaction_count,'amount',m.amount) order by m.amount desc),'[]'::jsonb)
      from (select p.payment_method,p.entry_type,count(*) as transaction_count,coalesce(sum(p.amount),0) as amount
            from public.order_payments p where p.payment_date >= v_from and p.payment_date < v_until
            group by p.payment_method,p.entry_type) m
    ),
    'daily_collections',(
      select coalesce(jsonb_agg(jsonb_build_object('date',to_char(g.day_value::date,'YYYY-MM-DD'),'payment_count',coalesce(d.payment_count,0),'amount_collected',coalesce(d.amount_collected,0)) order by g.day_value),'[]'::jsonb)
      from generate_series(p_start_date::timestamp,p_end_date::timestamp,interval '1 day') g(day_value)
      left join (
        select (p.payment_date at time zone 'Asia/Manila')::date as payment_day,count(*)::integer as payment_count,coalesce(sum(p.amount),0) as amount_collected
        from public.order_payments p where p.entry_type='payment' and p.payment_date >= v_from and p.payment_date < v_until
        group by (p.payment_date at time zone 'Asia/Manila')::date
      ) d on d.payment_day=g.day_value::date
    ),
    'daily_refunds',(
      select coalesce(jsonb_agg(jsonb_build_object('date',to_char(g.day_value::date,'YYYY-MM-DD'),'refund_count',coalesce(d.refund_count,0),'amount_refunded',coalesce(d.amount_refunded,0)) order by g.day_value),'[]'::jsonb)
      from generate_series(p_start_date::timestamp,p_end_date::timestamp,interval '1 day') g(day_value)
      left join (
        select (p.payment_date at time zone 'Asia/Manila')::date as refund_day,count(*)::integer as refund_count,coalesce(sum(p.amount),0) as amount_refunded
        from public.order_payments p where p.entry_type='refund' and p.payment_date >= v_from and p.payment_date < v_until
        group by (p.payment_date at time zone 'Asia/Manila')::date
      ) d on d.refund_day=g.day_value::date
    )
  ) into v_summary;
  return v_summary;
end;
$$;

revoke all on function public.get_admin_payment_reporting_summary(date,date) from public, anon;
grant execute on function public.get_admin_payment_reporting_summary(date,date) to authenticated;
comment on function public.get_admin_payment_reporting_summary(date,date) is
  'Aggregates administrator-only manual payment receipts, refunds, and outstanding order balances by Philippine-time date range.';

alter publication supabase_realtime add table public.order_payments;
