drop policy if exists delivery_location_records_select_authorized
  on public.delivery_location_records;

create policy delivery_location_records_select_authorized
on public.delivery_location_records
for select
to authenticated
using (
  (select private.is_active_user())
  and exists (
    select 1
    from public.deliveries d
    where d.delivery_id = delivery_location_records.delivery_id
      and (
        (select private.is_admin_or_staff())
        or d.user_id = (select auth.uid())
        or (select private.owns_order(d.order_id))
      )
  )
);

