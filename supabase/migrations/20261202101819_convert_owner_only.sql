-- Subhendu 2026-12-02: only the lead's main owner (or Admin) can convert a lead to a customer.
create or replace function private.guard_convert_owner_only()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_owner uuid;
begin
  -- runs on customer insert that comes from a lead conversion
  if new.linked_lead_id is null or (select auth.uid()) is null then return new; end if;
  if exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin') then return new; end if;
  select assigned_to into v_owner from public.leads where id = new.linked_lead_id;
  if v_owner is distinct from (select auth.uid()) then
    raise exception 'Only the lead owner or Admin can convert this lead to a customer';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_convert_owner_only() from public, anon, authenticated;

drop trigger if exists trg_guard_convert_owner_only on public.customers;
create trigger trg_guard_convert_owner_only
  before insert on public.customers
  for each row execute function private.guard_convert_owner_only();
