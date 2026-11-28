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
  where d.delivery_id = new.delivery_id;

  if not found then
    raise exception 'Delivery record was not found or is not visible to your account.';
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

  new.received_at := now();
  new.created_at := now();

  return new;
end;
$$;

revoke all on function private.validate_delivery_proof_insert()
from public, anon, authenticated;

