create or replace function public.complete_delivery_with_proof(
  p_delivery_id uuid,
  p_recipient_name text,
  p_proof_notes text default null,
  p_photo_path text default null,
  p_latitude numeric default null,
  p_longitude numeric default null,
  p_accuracy_m numeric default null,
  p_captured_at timestamptz default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_role text;
  v_assigned_user_id uuid;
  v_status text;
  v_proof_id uuid;
  v_remarks text;
begin
  v_role := private.current_user_role();

  if v_user_id is null
     or not private.is_active_user()
     or coalesce(v_role, '') not in ('admin', 'staff', 'delivery') then
    raise exception 'Only active delivery personnel, staff, or administrators can complete a delivery.';
  end if;

  if p_delivery_id is null then
    raise exception 'Choose a valid delivery.';
  end if;

  if p_recipient_name is null
     or length(btrim(p_recipient_name)) < 2
     or length(btrim(p_recipient_name)) > 120 then
    raise exception 'Enter the name of the person who received the delivery.';
  end if;

  if p_proof_notes is not null and length(btrim(p_proof_notes)) > 1000 then
    raise exception 'Proof notes must be 1,000 characters or fewer.';
  end if;

  if p_photo_path is not null then
    if length(p_photo_path) > 500
       or (storage.foldername(p_photo_path))[1] <> p_delivery_id::text
       or (storage.foldername(p_photo_path))[2] <> v_user_id::text
       or not exists (
         select 1
         from storage.objects o
         where o.bucket_id = 'delivery-proofs'
           and o.name = p_photo_path
       ) then
      raise exception 'The proof photo is missing or does not belong to this delivery upload.';
    end if;
  end if;

  -- Read under the existing delivery SELECT policy. The protected status
  -- transition helper obtains the row lock after this proof insert.
  select d.user_id, d.delivery_status
  into v_assigned_user_id, v_status
  from public.deliveries d
  where d.delivery_id = p_delivery_id;

  if not found then
    raise exception 'Delivery record was not found or is not visible to your account.';
  end if;

  if v_role = 'delivery'
     and v_assigned_user_id is distinct from v_user_id then
    raise exception 'This delivery is not assigned to your account.';
  end if;

  if v_status <> 'in_transit' then
    raise exception 'Only an in-transit delivery can be completed.';
  end if;

  insert into public.delivery_proofs (
    delivery_id,
    recipient_name,
    proof_notes,
    photo_path,
    recorded_by
  )
  values (
    p_delivery_id,
    btrim(p_recipient_name),
    nullif(btrim(coalesce(p_proof_notes, '')), ''),
    p_photo_path,
    v_user_id
  )
  returning delivery_proof_id into v_proof_id;

  v_remarks := 'Delivered to: ' || btrim(p_recipient_name);
  if nullif(btrim(coalesce(p_proof_notes, '')), '') is not null then
    v_remarks := v_remarks || E'\n' || btrim(p_proof_notes);
  end if;

  perform public.update_delivery_status_with_location(
    p_delivery_id,
    'delivered',
    v_remarks,
    p_latitude,
    p_longitude,
    p_accuracy_m,
    p_captured_at
  );

  return v_proof_id;
end;
$$;

revoke all on function public.complete_delivery_with_proof(uuid,text,text,text,numeric,numeric,numeric,timestamptz)
from public, anon;
grant execute on function public.complete_delivery_with_proof(uuid,text,text,text,numeric,numeric,numeric,timestamptz)
to authenticated;

