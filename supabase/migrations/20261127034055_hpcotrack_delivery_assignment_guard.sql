create or replace function public.update_delivery_status(
  p_delivery_id uuid,
  p_new_status text,
  p_remarks text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_assigned_user_id uuid;
  v_current_status text;
  v_role text;
begin
  v_role := private.current_user_role();

  if (select auth.uid()) is null
     or coalesce(v_role, '') not in ('admin', 'staff', 'delivery') then
    raise exception 'You are not authorized to update delivery status.';
  end if;

  if p_new_status not in ('in_transit', 'delivered', 'failed') then
    raise exception 'Invalid delivery status.';
  end if;

  select d.order_id, d.user_id, d.delivery_status
  into v_order_id, v_assigned_user_id, v_current_status
  from public.deliveries d
  where d.delivery_id = p_delivery_id
  for update;

  if not found then
    raise exception 'Delivery record was not found.';
  end if;

  if v_role = 'delivery'
     and v_assigned_user_id is distinct from (select auth.uid()) then
    raise exception 'This delivery is not assigned to your account.';
  end if;

  if v_current_status in ('delivered', 'cancelled', 'failed') then
    raise exception 'This delivery is already closed.';
  end if;

  if p_new_status = 'delivered' and v_current_status <> 'in_transit' then
    raise exception 'A delivery must be in transit before it can be completed.';
  end if;

  if p_new_status = 'in_transit' and v_current_status not in ('assigned', 'in_transit') then
    raise exception 'Assign this delivery before marking it in transit.';
  end if;

  update public.deliveries
  set delivery_status = p_new_status,
      remarks = case
        when nullif(btrim(p_remarks), '') is null then remarks
        else left(btrim(p_remarks), 1000)
      end
  where delivery_id = p_delivery_id;
end;
$$;

