-- Permanently remove the retired HPCoTrack payment ledger.
-- Historical orders, order details, customer records, and deliveries are retained.
drop function if exists public.get_admin_payment_reporting_summary(date, date);
drop table if exists public.order_payments restrict;
