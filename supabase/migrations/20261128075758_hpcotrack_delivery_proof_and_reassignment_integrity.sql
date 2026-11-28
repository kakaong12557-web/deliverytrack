create or replace function private.validate_delivery_proof_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_role text;
  v_assigned_user_id uuid;
  v_delivery_status text;
begin
  v_role := private.current_user_role();

  if v_user_id is null
     or not private.is_active_user()
     or coalesce(v_role, '') not in ('admin', 'staff', 'delivery') then
    raise exception 'Only active delivery personnel, staff, or administrators can record proof of delivery.';
  end if;

  if new.recorded_by is distinct from v_user_id then
    raise exception 'The proof recorder must match the signed-in user.';
  end if;

  select d.user_id, d.delivery_status
  into v_assigned_user_id, v_delivery_status
  from public.deliveries d
  where d.delivery_id = new.delivery_id
  for update;

  if not found then
    raise exception 'Delivery record was not found.';
  end if;

  if v_delivery_status <> 'in_transit' then
    raise exception 'Proof can only be recorded for an in-transit delivery.';
  end if;

  if v_role = 'delivery'
     and v_assigned_user_id is distinct from v_user_id then
    raise exception 'This delivery is not assigned to your account.';
  end if;

  if new.photo_path is not null then
    if (storage.foldername(new.photo_path))[1] <> new.delivery_id::text
       or (storage.foldername(new.photo_path))[2] <> v_user_id::text
       or not exists (
         select 1
         from storage.objects o
         where o.bucket_id = 'delivery-proofs'
           and o.name = new.photo_path
       ) then
      raise exception 'The proof photo must be an uploaded file for this delivery and user.';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.validate_delivery_proof_insert()
from public, anon, authenticated;

drop trigger if exists delivery_proofs_validate_before_insert
  on public.delivery_proofs;
create trigger delivery_proofs_validate_before_insert
before insert on public.delivery_proofs
for each row execute function private.validate_delivery_proof_insert();

create or replace function public.assign_delivery(
  p_delivery_id uuid,
  p_delivery_user_id uuid,
  p_delivery_date timestamptz default null
)
returns void
language plpgsql
set search_path = ''
as $function$
declare
  v_order_id uuid;
  v_order_status text;
  v_delivery_status text;
begin
  if (select auth.uid()) is null
     or not private.is_active_user()
     or not private.is_admin_or_staff() then
    raise exception 'You are not authorized to assign deliveries.';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_delivery_user_id
      and p.role = 'delivery'
      and p.status = true
  ) then
    raise exception 'Select an active delivery personnel account.';
  end if;

  if p_delivery_date is not null and p_delivery_date < now() then
    raise exception 'A delivery cannot be assigned to a time in the past.';
  end if;

  select d.order_id, d.delivery_status
  into v_order_id, v_delivery_status
  from public.deliveries d
  where d.delivery_id = p_delivery_id
  for update;

  if not found then
    raise exception 'Delivery record was not found.';
  end if;

  if v_delivery_status in ('in_transit', 'delivered', 'failed', 'cancelled') then
    raise exception 'A delivery cannot be reassigned after it has started or closed.';
  end if;

  select o.order_status into v_order_status
  from public.customer_orders o
  where o.order_id = v_order_id
  for update;

  if v_order_status in ('cancelled', 'delivered') then
    raise exception 'This order is already closed.';
  end if;

  update public.deliveries
  set user_id = p_delivery_user_id,
      delivery_date = coalesce(p_delivery_date, delivery_date),
      delivery_status = 'assigned'
  where delivery_id = p_delivery_id;

  update public.customer_orders
  set order_status = 'processing'
  where order_id = v_order_id
    and order_status in ('pending', 'confirmed');
end;
$function$;

