create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.current_user_role() = 'admin', false);
$$;

create or replace function private.can_view_delivery_customer(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.deliveries d
    join public.customer_orders o on o.order_id = d.order_id
    where o.customer_id = p_customer_id
      and d.user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_admin() from public, anon;
revoke all on function private.can_view_delivery_customer(uuid) from public, anon;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.can_view_delivery_customer(uuid) to authenticated;

create policy profiles_update_admin
on public.profiles for update to authenticated
using ((select private.is_admin()))
with check (
  (select private.is_admin())
  and role in ('customer', 'admin', 'staff', 'delivery')
);

create policy customers_select_assigned_delivery
on public.customers for select to authenticated
using ((select private.can_view_delivery_customer(customer_id)));

grant update (username, role, status) on public.profiles to authenticated;

revoke all on function private.touch_updated_at() from public, anon, authenticated;

