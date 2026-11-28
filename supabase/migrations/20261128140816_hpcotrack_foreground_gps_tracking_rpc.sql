create or replace function public.record_delivery_location(
  p_delivery_id uuid,
  p_latitude numeric,
  p_longitude numeric,
  p_accuracy_m numeric default null,
  p_captured_at timestamptz default now()
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (p_latitude is null) <> (p_longitude is null) then
    raise exception 'Both latitude and longitude are required.';
  end if;

  return private.insert_delivery_location_record(
    p_delivery_id,
    p_latitude,
    p_longitude,
    p_accuracy_m,
    p_captured_at
  );
end;
$$;

revoke all on function public.record_delivery_location(uuid,numeric,numeric,numeric,timestamptz)
from public, anon;
grant execute on function public.record_delivery_location(uuid,numeric,numeric,numeric,timestamptz)
to authenticated;

comment on function public.record_delivery_location(uuid,numeric,numeric,numeric,timestamptz)
is 'Records a delivery personnel GPS point for an assigned delivery. The private helper validates the active driver, assignment, coordinates, accuracy, and capture timestamp.';