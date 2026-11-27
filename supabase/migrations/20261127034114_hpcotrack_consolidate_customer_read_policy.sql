drop policy if exists customers_select_assigned_delivery on public.customers;
drop policy if exists customers_select_own_or_staff on public.customers;

create policy customers_select_authorized
on public.customers for select to authenticated
using (
  user_id = (select auth.uid())
  or (select private.is_admin_or_staff())
  or (select private.can_view_delivery_customer(customer_id))
);

