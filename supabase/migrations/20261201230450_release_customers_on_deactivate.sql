-- Agreed with Subhendu 2026-12-02: when a user is deactivated, their customers go to Admin.
-- Admin can later re-assign or co-assign from Customers > Edit.
-- NOTE: the first applied version of private.release_user_customers wrote customers.updated_at,
-- which does not exist; the working version lives in 20261201230506_release_customers_on_deactivate_fix.sql.

create or replace function private.default_admin_id()
returns uuid
language sql
stable
security definer
set search_path to ''
as $$
  select p.id
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.role = 'admin' and coalesce(p.is_active, true)
  order by u.last_sign_in_at desc nulls last, p.created_at asc
  limit 1;
$$;

create or replace function private.on_profile_deactivated()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if coalesce(old.is_active, true) and new.is_active = false then
    perform private.release_user_leads(new.id);
    perform private.release_user_customers(new.id);
  end if;
  return new;
end;
$$;

revoke all on function private.default_admin_id() from public, anon, authenticated;
