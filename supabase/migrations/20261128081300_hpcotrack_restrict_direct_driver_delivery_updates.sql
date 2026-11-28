drop policy if exists deliveries_update_staff_or_assignee
on public.deliveries;

create policy deliveries_update_staff_only
on public.deliveries
for update
to authenticated
using (
  (select private.is_active_user())
  and (select private.is_admin_or_staff())
)
with check (
  (select private.is_active_user())
  and (select private.is_admin_or_staff())
);

create or replace function private.apply_delivery_status_transition(
  p_delivery_id uuid,
  p_new_status text,
  p_remarks text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order_id uuid;
  v_assigned_user_id uuid;
  v_current_status text;
  v_role text;
  v_remarks text := nullif(btrim(p_remarks), '');
begin
  v_role := private.current_user_role();

  if (select auth.uid()) is null
     or not private.is_active_user()
     or coalesce(v_role, '') not in ('admin', 'staff', 'delivery') then
    raise exception 'You are not authorized to update delivery status.';
  end if;

  if p_new_status not in ('in_transit', 'delivered', 'failed') then
    raise exception 'Invalid delivery status.';
  end if;

  if p_new_status = 'failed'
     and (v_remarks is null or length(v_remarks) < 5) then
    raise exception 'Add a clear reason of at least 5 characters for a failed delivery.';
  end if;

  if v_remarks is not null and length(v_remarks) > 1000 then
    raise exception 'Delivery remarks must be 1,000 characters or fewer.';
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

  if p_new_status = 'delivered' then
    if v_current_status <> 'in_transit' then
      raise exception 'A delivery must be in transit before it can be completed.';
    end if;

    if not exists (
      select 1
      from public.delivery_proofs dp
      where dp.delivery_id = p_delivery_id
    ) then
      raise exception 'Record proof of delivery before completing this delivery.';
    end if;
  end if;

  if p_new_status = 'failed' and v_current_status <> 'in_transit' then
    raise exception 'Mark the delivery in transit before recording a failed attempt.';
  end if;

  if p_new_status = 'in_transit'
     and v_current_status not in ('assigned', 'in_transit') then
    raise exception 'Assign this delivery before marking it in transit.';
  end if;

  update public.deliveries
  set delivery_status = p_new_status,
      remarks = case when v_remarks is null then remarks else v_remarks end
  where delivery_id = p_delivery_id;
end;
$function$;

revoke all on function private.apply_delivery_status_transition(uuid,text,text)
from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.apply_delivery_status_transition(uuid,text,text)
to authenticated;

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
begin
  perform private.apply_delivery_status_transition(
    p_delivery_id,
    p_new_status,
    p_remarks
  );
end;
$$;

revoke all on function public.update_delivery_status(uuid,text,text)
from public, anon;
grant execute on function public.update_delivery_status(uuid,text,text)
to authenticated;

comment on policy deliveries_update_staff_only on public.deliveries is
  'Only active administrators and staff may directly update delivery rows. Drivers must use validated status RPCs.';

