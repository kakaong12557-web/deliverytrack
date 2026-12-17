-- HPCoTrack Supplier & Procurement schema. Applied live as migration 20261217142802.
create table public.suppliers (
  supplier_id uuid primary key default gen_random_uuid(),
  supplier_code varchar(20) not null unique default 'HPCO',
  supplier_name varchar(120) not null unique,
  supplier_slot boolean not null default true unique check (supplier_slot),
  contact_person varchar(120), contact_number varchar(30), email varchar(254), address text, notes varchar(500),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint suppliers_official_name check (supplier_name = 'Hawaiian-Philippine Company'),
  constraint suppliers_official_code check (supplier_code = 'HPCO')
);
insert into public.suppliers (supplier_code,supplier_name) values ('HPCO','Hawaiian-Philippine Company') on conflict (supplier_name) do nothing;
create table public.procurement_orders (
  procurement_order_id uuid primary key default gen_random_uuid(),
  po_number bigint generated always as identity unique,
  supplier_id uuid not null references public.suppliers(supplier_id) on delete restrict,
  order_date timestamptz not null default now(), expected_date date,
  status varchar(24) not null default 'ordered' check (status in ('ordered','partially_received','received','cancelled')),
  remarks varchar(500), created_by uuid not null references public.profiles(id) on delete restrict,
  received_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.procurement_order_items (
  procurement_order_item_id uuid primary key default gen_random_uuid(),
  procurement_order_id uuid not null references public.procurement_orders(procurement_order_id) on delete restrict,
  product_id uuid not null references public.products(product_id) on delete restrict,
  quantity_ordered integer not null check (quantity_ordered between 1 and 1000000),
  quantity_received integer not null default 0 check (quantity_received >= 0 and quantity_received <= quantity_ordered),
  unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (procurement_order_id, product_id)
);
create table public.procurement_receipts (
  procurement_receipt_id uuid primary key default gen_random_uuid(),
  procurement_order_id uuid not null references public.procurement_orders(procurement_order_id) on delete restrict,
  received_by uuid not null references public.profiles(id) on delete restrict,
  received_at timestamptz not null default now(), remarks varchar(500), created_at timestamptz not null default now()
);
create table public.procurement_receipt_items (
  procurement_receipt_item_id uuid primary key default gen_random_uuid(),
  procurement_receipt_id uuid not null references public.procurement_receipts(procurement_receipt_id) on delete restrict,
  procurement_order_item_id uuid not null references public.procurement_order_items(procurement_order_item_id) on delete restrict,
  quantity_received integer not null check (quantity_received between 1 and 1000000),
  unit_cost numeric(12,2) not null check (unit_cost >= 0), created_at timestamptz not null default now()
);
create index procurement_orders_status_date_idx on public.procurement_orders(status,order_date desc);
create index procurement_orders_supplier_date_idx on public.procurement_orders(supplier_id,order_date desc);
create index procurement_order_items_order_idx on public.procurement_order_items(procurement_order_id);
create index procurement_order_items_product_idx on public.procurement_order_items(product_id);
create index procurement_receipts_order_date_idx on public.procurement_receipts(procurement_order_id,received_at desc);
create index procurement_receipt_items_receipt_idx on public.procurement_receipt_items(procurement_receipt_id);
create trigger suppliers_touch_updated_at before update on public.suppliers for each row execute function private.touch_updated_at();
create trigger procurement_orders_touch_updated_at before update on public.procurement_orders for each row execute function private.touch_updated_at();
create trigger procurement_order_items_touch_updated_at before update on public.procurement_order_items for each row execute function private.touch_updated_at();
alter table public.suppliers enable row level security;
alter table public.procurement_orders enable row level security;
alter table public.procurement_order_items enable row level security;
alter table public.procurement_receipts enable row level security;
alter table public.procurement_receipt_items enable row level security;
revoke all on public.suppliers,public.procurement_orders,public.procurement_order_items,public.procurement_receipts,public.procurement_receipt_items from public,anon,authenticated;
grant select on public.suppliers,public.procurement_orders,public.procurement_order_items,public.procurement_receipts,public.procurement_receipt_items to authenticated;
create policy suppliers_select_admin on public.suppliers for select to authenticated using(private.is_active_user() and private.is_admin());
create policy procurement_orders_select_admin on public.procurement_orders for select to authenticated using(private.is_active_user() and private.is_admin());
create policy procurement_order_items_select_admin on public.procurement_order_items for select to authenticated using(private.is_active_user() and private.is_admin());
create policy procurement_receipts_select_admin on public.procurement_receipts for select to authenticated using(private.is_active_user() and private.is_admin());
create policy procurement_receipt_items_select_admin on public.procurement_receipt_items for select to authenticated using(private.is_active_user() and private.is_admin());
create or replace function public.create_procurement_order(p_expected_date date default null,p_remarks text default null,p_items jsonb default '[]'::jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_supplier_id uuid; v_order_id uuid; v_item record; v_count integer:=0;
begin
 if (select auth.uid()) is null or not private.is_active_user() or not private.is_admin() then raise exception 'Only active administrators can create procurement orders.'; end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>50 then raise exception 'Add between 1 and 50 product lines to the purchase order.'; end if;
 select s.supplier_id into v_supplier_id from public.suppliers s where s.supplier_name='Hawaiian-Philippine Company' and s.supplier_code='HPCO' limit 1;
 if v_supplier_id is null then raise exception 'The official Hawaiian-Philippine Company supplier profile is missing.'; end if;
 insert into public.procurement_orders(supplier_id,expected_date,remarks,created_by,status) values(v_supplier_id,p_expected_date,left(nullif(btrim(p_remarks),''),500),(select auth.uid()),'ordered') returning procurement_order_id into v_order_id;
 for v_item in select x.product_id,x.quantity_ordered,x.unit_cost from jsonb_to_recordset(p_items) as x(product_id uuid,quantity_ordered integer,unit_cost numeric) order by x.product_id loop
  v_count:=v_count+1;
  if v_item.product_id is null or v_item.quantity_ordered is null or v_item.quantity_ordered<1 or v_item.quantity_ordered>1000000 or v_item.unit_cost is null or v_item.unit_cost<0 then raise exception 'A purchase order line contains an invalid product, quantity, or unit cost.'; end if;
  if not exists(select 1 from public.products p where p.product_id=v_item.product_id and p.status=true) then raise exception 'One or more selected products are not active.'; end if;
  insert into public.procurement_order_items(procurement_order_id,product_id,quantity_ordered,unit_cost) values(v_order_id,v_item.product_id,v_item.quantity_ordered,v_item.unit_cost);
 end loop;
 if v_count<>jsonb_array_length(p_items) then raise exception 'The purchase order contains invalid product lines.'; end if;
 return v_order_id;
end;
$$;
create or replace function public.receive_procurement_order(p_procurement_order_id uuid,p_items jsonb,p_remarks text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_order public.procurement_orders%rowtype; v_line public.procurement_order_items%rowtype; v_item record; v_receipt_id uuid; v_product_name text; v_count integer:=0; v_all_received boolean;
begin
 if (select auth.uid()) is null or not private.is_active_user() or not private.is_admin() then raise exception 'Only active administrators can receive procurement items.'; end if;
 if p_procurement_order_id is null or p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>50 then raise exception 'Select at least one purchase order line to receive.'; end if;
 select * into v_order from public.procurement_orders po where po.procurement_order_id=p_procurement_order_id for update;
 if not found then raise exception 'The purchase order was not found.'; end if;
 if v_order.status='cancelled' then raise exception 'Cancelled purchase orders cannot receive stock.'; end if;
 if v_order.status='received' then raise exception 'This purchase order has already been fully received.'; end if;
 insert into public.procurement_receipts(procurement_order_id,received_by,remarks) values(p_procurement_order_id,(select auth.uid()),left(nullif(btrim(p_remarks),''),500)) returning procurement_receipt_id into v_receipt_id;
 for v_item in select x.procurement_order_item_id,x.quantity_received from jsonb_to_recordset(p_items) as x(procurement_order_item_id uuid,quantity_received integer) order by x.procurement_order_item_id loop
  v_count:=v_count+1;
  if v_item.procurement_order_item_id is null or v_item.quantity_received is null or v_item.quantity_received<1 then raise exception 'Enter a valid received quantity for each selected line.'; end if;
  select * into v_line from public.procurement_order_items poi where poi.procurement_order_item_id=v_item.procurement_order_item_id and poi.procurement_order_id=p_procurement_order_id for update;
  if not found then raise exception 'A selected product line does not belong to this purchase order.'; end if;
  if v_line.quantity_received+v_item.quantity_received>v_line.quantity_ordered then raise exception 'Received quantity exceeds the remaining quantity for one or more products.'; end if;
  select p.product_name into v_product_name from public.products p where p.product_id=v_line.product_id;
  insert into public.procurement_receipt_items(procurement_receipt_id,procurement_order_item_id,quantity_received,unit_cost) values(v_receipt_id,v_line.procurement_order_item_id,v_item.quantity_received,v_line.unit_cost);
  update public.procurement_order_items set quantity_received=quantity_received+v_item.quantity_received where procurement_order_item_id=v_line.procurement_order_item_id;
  insert into public.stock_transactions(product_id,user_id,transaction_type,quantity,remarks) values(v_line.product_id,(select auth.uid()),'stock_in',v_item.quantity_received,left('Procurement PO #'||v_order.po_number::text||' · '||coalesce(v_product_name,'Product'),250));
 end loop;
 if v_count<>jsonb_array_length(p_items) then raise exception 'The receipt contains invalid product lines.'; end if;
 select bool_and(poi.quantity_received=poi.quantity_ordered) into v_all_received from public.procurement_order_items poi where poi.procurement_order_id=p_procurement_order_id;
 update public.procurement_orders set status=case when v_all_received then 'received' else 'partially_received' end,received_at=case when v_all_received then now() else null end where procurement_order_id=p_procurement_order_id;
 return v_receipt_id;
end;
$$;
create or replace function public.cancel_procurement_order(p_procurement_order_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_order public.procurement_orders%rowtype;
begin
 if (select auth.uid()) is null or not private.is_active_user() or not private.is_admin() then raise exception 'Only active administrators can cancel procurement orders.'; end if;
 select * into v_order from public.procurement_orders po where po.procurement_order_id=p_procurement_order_id for update;
 if not found then raise exception 'The purchase order was not found.'; end if;
 if v_order.status<>'ordered' then raise exception 'Only purchase orders that have not been received can be cancelled.'; end if;
 if exists(select 1 from public.procurement_order_items poi where poi.procurement_order_id=p_procurement_order_id and poi.quantity_received>0) then raise exception 'A purchase order with received stock cannot be cancelled.'; end if;
 update public.procurement_orders set status='cancelled' where procurement_order_id=p_procurement_order_id;
end;
$$;
revoke all on function public.create_procurement_order(date,text,jsonb) from public,anon;
revoke all on function public.receive_procurement_order(uuid,jsonb,text) from public,anon;
revoke all on function public.cancel_procurement_order(uuid) from public,anon;
grant execute on function public.create_procurement_order(date,text,jsonb) to authenticated;
grant execute on function public.receive_procurement_order(uuid,jsonb,text) to authenticated;
grant execute on function public.cancel_procurement_order(uuid) to authenticated;
