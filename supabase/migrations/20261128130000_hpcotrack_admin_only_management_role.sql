-- Remove the Staff role and make Administrator the sole management role.
-- Delivery personnel retain only their assigned-delivery workflow.

create or replace function private.is_admin_or_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.is_admin();
$function$;

do $migration$
declare
  v_record record;
  v_definition text;
  v_updated_definition text;
begin
  for v_record in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prokind = 'f'
      and pg_get_functiondef(p.oid) ilike '%staff%'
      and p.proname <> 'is_admin_or_staff'
  loop
    v_definition := pg_get_functiondef(v_record.oid);
    v_updated_definition := replace(
      v_definition,
      $old$'admin', 'staff', 'delivery'$old$,
      $new$'admin', 'delivery'$new$
    );
    v_updated_definition := replace(
      v_updated_definition,
      $old$'admin', 'staff'$old$,
      $new$'admin'$new$
    );
    v_updated_definition := replace(
      v_updated_definition,
      $old$administrators and staff$old$,
      $new$administrators$new$
    );
    v_updated_definition := replace(
      v_updated_definition,
      $old$delivery personnel, staff, or administrators$old$,
      $new$delivery personnel or administrators$new$
    );
    v_updated_definition := replace(
      v_updated_definition,
      $old$staff, or administrators$old$,
      $new$or administrators$new$
    );
    if v_updated_definition is distinct from v_definition then
      execute v_updated_definition;
    end if;
  end loop;
end;
$migration$;

drop policy if exists profiles_update_admin on public.profiles;
create policy profiles_update_admin
on public.profiles
for update
to authenticated
using (private.is_admin())
with check (
  private.is_admin()
  and role = any (array['customer'::text, 'admin'::text, 'delivery'::text])
);

alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check
  check (role = any (array['customer'::text, 'admin'::text, 'delivery'::text]));
