-- Customer conversion v2 (agreed with Subhendu 2026-12-02).
--   * A lead becomes a customer only through conversion, and only after a booking
--     advance (Token or Advance receipt) has been received.
--   * Conversion is ONE database transaction: customer + project + receipts + lead lock
--     (+ approvals via the existing trigger). One lead = one customer.
--   * Customer money (project value, collected, outstanding, receipts) is visible only
--     to admin, the customer's owner and its co-assignees (not RM by hierarchy).

-- 1) Turn the customer triggers back on (disabled during the 2026-09-26 incident).
alter table public.customers enable trigger trg_audit_customers;
alter table public.customers enable trigger trg_customer_default_owner;
alter table public.customers enable trigger trg_notify_customer_delete;

-- 2) One live customer per lead.
create unique index if not exists customers_one_per_lead
  on public.customers (linked_lead_id)
  where linked_lead_id is not null and deleted_at is null;

-- 3) Who may see a customer's money.
create or replace function private.can_see_customer_money(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin' and coalesce(is_active, true))
    or exists (select 1 from public.customers c where c.id = p_customer_id and c.assigned_to = (select auth.uid()))
    or exists (select 1 from public.customer_assignees ca where ca.customer_id = p_customer_id and ca.user_id = (select auth.uid()))
  );
$$;
revoke all on function private.can_see_customer_money(uuid) from public, anon, authenticated;

-- 4) Money summary for one customer (Customer details page, Payments tab).
create or replace function public.get_customer_money(p_customer_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lead uuid;
  v_result jsonb;
begin
  if not private.can_access_customer(p_customer_id) or not private.can_see_customer_money(p_customer_id) then
    return jsonb_build_object('allowed', false);
  end if;
  select linked_lead_id into v_lead from public.customers where id = p_customer_id;

  with r as (
    select r.* from public.receipts r
    where r.deleted_at is null
      and (r.customer_id = p_customer_id or (v_lead is not null and r.lead_id = v_lead and r.customer_id is null))
  ), p as (
    select coalesce(sum(total_value), 0) v from public.projects
    where customer_id = p_customer_id and deleted_at is null
  )
  select jsonb_build_object(
    'allowed', true,
    'project_value', (select v from p),
    'collected', coalesce((select sum(amount) from r), 0),
    'outstanding', greatest((select v from p) - coalesce((select sum(amount) from r), 0), 0),
    'receipts', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'receipt_no', r.receipt_no, 'amount', r.amount, 'payment_mode', r.payment_mode,
        'payment_purpose', r.payment_purpose, 'project_id', r.project_id, 'note', r.note,
        'transaction_ref', r.transaction_ref, 'created_at', r.created_at) order by r.created_at desc) from r), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.get_customer_money(uuid) from public, anon;
grant execute on function public.get_customer_money(uuid) to authenticated;

-- 5) KPI cards for the Customers page. Counts cover customers the user can see;
--    money covers only customers whose money the user may see.
create or replace function public.get_customer_kpis()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with vis as (
    select c.id, private.can_see_customer_money(c.id) as money_ok
    from public.customers c
    where c.deleted_at is null and private.can_access_customer(c.id)
  ),
  proj as (
    select p.customer_id, sum(coalesce(p.total_value, 0)) as value,
           count(*) filter (where p.status::text in ('planning', 'in_progress')) as running
    from public.projects p where p.deleted_at is null group by p.customer_id
  ),
  rec as (
    select c.id as customer_id, sum(r.amount) as collected
    from public.customers c
    join public.receipts r on r.deleted_at is null
      and (r.customer_id = c.id or (c.linked_lead_id is not null and r.lead_id = c.linked_lead_id and r.customer_id is null))
    group by c.id
  )
  select jsonb_build_object(
    'customers', (select count(*) from vis),
    'running_projects', coalesce((select sum(proj.running) from vis join proj on proj.customer_id = vis.id), 0),
    'money_customers', (select count(*) from vis where money_ok),
    'collected', coalesce((select sum(rec.collected) from vis join rec on rec.customer_id = vis.id where vis.money_ok), 0),
    'outstanding', coalesce((select sum(greatest(coalesce(proj.value, 0) - coalesce(rec.collected, 0), 0))
                             from vis left join proj on proj.customer_id = vis.id left join rec on rec.customer_id = vis.id
                             where vis.money_ok), 0)
  );
$$;
revoke all on function public.get_customer_kpis() from public, anon;
grant execute on function public.get_customer_kpis() to authenticated;

-- 6) Convert a lead to a customer in one transaction.
--    p_customer: {name, phone, address, project_details}
--    p_project:  {create (default true), name, location, start_date, total_value}
create or replace function public.convert_lead_to_customer(p_lead_id uuid, p_customer jsonb default '{}'::jsonb, p_project jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_lead public.leads;
  v_name text;
  v_phone text;
  v_customer uuid;
  v_project uuid;
  v_receipts int := 0;
  v_coassignees int := 0;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles where id = v_user and coalesce(is_active, true)) then
    raise exception 'Active employee account required';
  end if;

  select * into v_lead from public.leads where id = p_lead_id and deleted_at is null for update;
  if not found then raise exception 'Lead not found'; end if;
  if not private.can_access_lead(p_lead_id) then raise exception 'You do not have access to this lead'; end if;
  if v_lead.status = 'converted' or exists (
       select 1 from public.customers c where c.linked_lead_id = p_lead_id and c.deleted_at is null) then
    raise exception 'This lead is already a customer';
  end if;
  if v_lead.status = 'lost' then raise exception 'Revive or claim this lost lead before converting'; end if;
  if v_lead.assigned_to is null then raise exception 'Claim or assign this lead before converting'; end if;

  if not exists (
    select 1 from public.receipts r
    where r.lead_id = p_lead_id and r.deleted_at is null and r.payment_purpose in ('token', 'advance')
  ) then
    raise exception 'A booking advance is required: create a Token or Advance receipt for this lead first';
  end if;

  v_name := coalesce(nullif(btrim(p_customer->>'name'), ''), v_lead.name);
  v_phone := coalesce(nullif(btrim(p_customer->>'phone'), ''), v_lead.phone);
  if v_phone is null or btrim(v_phone) = '' then raise exception 'Customer phone number is required'; end if;

  insert into public.customers (name, phone, address, project_details, linked_lead_id, created_by, assigned_to)
  values (
    v_name, v_phone,
    coalesce(nullif(btrim(p_customer->>'address'), ''), v_lead.location),
    coalesce(nullif(btrim(p_customer->>'project_details'), ''),
             nullif(btrim(concat_ws(' — ', v_lead.project_type, v_lead.requirement)), '')),
    p_lead_id, v_user, v_lead.assigned_to)
  returning id into v_customer;

  -- Lead co-assignees (active people only) become customer co-assignees.
  with ins as (
    insert into public.customer_assignees (customer_id, user_id, assigned_by, added_at)
    select v_customer, la.user_id, v_user, now()
    from public.lead_assignees la
    join public.profiles p on p.id = la.user_id and coalesce(p.is_active, true)
    where la.lead_id = p_lead_id and la.removed_at is null and la.user_id <> v_lead.assigned_to
    on conflict do nothing
    returning 1
  ) select count(*) into v_coassignees from ins;

  if coalesce((p_project->>'create')::boolean, true) then
    insert into public.projects (customer_id, project_name, location, start_date, total_value, created_by)
    values (
      v_customer,
      coalesce(nullif(btrim(p_project->>'name'), ''), upper(btrim(v_name)) || ' - DREAM HOME'),
      coalesce(nullif(btrim(p_project->>'location'), ''), v_lead.location),
      nullif(p_project->>'start_date', '')::date,
      coalesce(nullif(p_project->>'total_value', '')::numeric, 0),
      v_user)
    returning id into v_project;
  end if;

  -- Every receipt taken while this was a lead now belongs to the customer; booking
  -- receipts (token / advance) also go to the new project.
  with upd as (
    update public.receipts r
    set customer_id = v_customer,
        project_id = case when r.project_id is null and r.payment_purpose in ('token', 'advance') then v_project else r.project_id end
    where r.lead_id = p_lead_id and r.deleted_at is null and r.customer_id is null
    returning 1
  ) select count(*) into v_receipts from upd;

  -- Lock the lead; the existing trigger re-links digital approvals.
  update public.leads set status = 'converted', is_locked = true, updated_at = now() where id = p_lead_id;

  insert into public.lead_activities (lead_id, type, content, meta, created_by)
  values (p_lead_id, 'note',
          format('Converted to customer%s — %s receipt(s) linked', case when v_project is not null then ' with a new project' else '' end, v_receipts),
          jsonb_build_object('action', 'convert_lead_to_customer', 'customer_id', v_customer, 'project_id', v_project,
                             'receipts_linked', v_receipts, 'coassignees_copied', v_coassignees),
          v_user);

  return jsonb_build_object('customer_id', v_customer, 'project_id', v_project,
                            'receipts_linked', v_receipts, 'coassignees_copied', v_coassignees);
end;
$$;
revoke all on function public.convert_lead_to_customer(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.convert_lead_to_customer(uuid, jsonb, jsonb) to authenticated;
