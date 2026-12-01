-- Deactivated user's customers -> Admin (private.default_admin_id()); their customer co-assignments end.
-- A timeline note is written on the customer's linked lead.
create or replace function private.release_user_customers(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_name text;
  v_admin uuid := private.default_admin_id();
  v_admin_name text;
  r record;
  v_owned int := 0;
  v_coas int := 0;
begin
  select coalesce(full_name, email) into v_name from public.profiles where id = p_user_id;
  select coalesce(full_name, email) into v_admin_name from public.profiles where id = v_admin;

  for r in
    select c.id, c.linked_lead_id from public.customers c
    where c.assigned_to = p_user_id and c.deleted_at is null
    for update
  loop
    update public.customers set assigned_to = v_admin where id = r.id;
    if r.linked_lead_id is not null then
      insert into public.lead_activities(lead_id, type, content, meta, created_by)
      values (r.linked_lead_id, 'lead_assigned',
              format('%s was deactivated — customer moved to Admin %s', v_name, coalesce(v_admin_name, '')),
              jsonb_build_object('action', 'release_user_customers', 'customer_id', r.id, 'from_user', p_user_id, 'to_user', v_admin),
              (select auth.uid()));
    end if;
    v_owned := v_owned + 1;
  end loop;

  with gone as (
    delete from public.customer_assignees ca
    using public.customers c
    where ca.customer_id = c.id and ca.user_id = p_user_id and c.deleted_at is null
    returning c.linked_lead_id
  ), logged as (
    insert into public.lead_activities(lead_id, type, content, meta, created_by)
    select g.linked_lead_id, 'lead_assigned', format('%s was deactivated — removed as customer co-assignee', v_name),
           jsonb_build_object('action', 'release_user_customers', 'from_user', p_user_id), (select auth.uid())
    from gone g where g.linked_lead_id is not null
    returning 1
  )
  select count(*) into v_coas from gone;

  return jsonb_build_object('customers_to_admin', v_owned, 'customer_coassignments_ended', v_coas, 'admin', v_admin);
end;
$$;
revoke all on function private.release_user_customers(uuid) from public, anon, authenticated;
