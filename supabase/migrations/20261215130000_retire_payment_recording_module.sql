-- Retire payment recording from the HPCoTrack application.
-- The empty table is retained for schema compatibility, but browser roles
-- cannot read or write it and the old payment-report RPC is no longer callable.

drop policy if exists order_payments_insert_staff on public.order_payments;
drop policy if exists order_payments_select_authorized on public.order_payments;

revoke all privileges on table public.order_payments from anon, authenticated;

revoke all privileges
on function public.get_admin_payment_reporting_summary(date, date)
from public, anon, authenticated;
