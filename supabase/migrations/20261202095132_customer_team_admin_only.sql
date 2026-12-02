-- Customer / project team = Admin's decision (agreed with Subhendu 2026-12-02)
--  * Who sees a customer (and its money, projects, receipts, estimates, timeline): Admin + owner + co-assignees.
--    Removed paths: customer creator, the old lead's people, RM-over-team.
--  * Projects: the customer's team sees all its projects; Admin may add extra project members.
--  * Converting a lead: customer + project go to the lead's main owner only (lead co-assignees are NOT copied).
--  * Only Admin can change a customer's owner or co-assignees. Admin may leave a customer with no owner = Admin-only.

-- 1) customers
create or replace function private.can_access_customer(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin' and coalesce(is_active, true))
    or exists (
      select 1 from public.customers c
      join public.profiles me on me.id = (select auth.uid()) and coalesce(me.is_active, true)
      where c.id = p_customer_id
        and (c.assigned_to = me.id
             or exists (select 1 from public.customer_assignees ca where ca.customer_id = c.id and ca.user_id = me.id))
    )
  );
$$;

-- 2) projects
create or replace function private.can_access_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin' and coalesce(is_active, true))
    or exists (
      select 1 from public.projects p
      where p.id = p_project_id
        and (
          (p.customer_id is not null and private.can_access_customer(p.customer_id))
          or exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = (select auth.uid()))
          or (p.customer_id is null and p.created_by = (select auth.uid()))
        )
    )
  );
$$;

-- 3) a converted lead belongs to its customer's team
create or replace function private.converted_lead_customer(p_lead_id uuid)
returns uuid
language sql
stable
security definer
set search_path to ''
as $$
  select c.id from public.customers c
  join public.leads l on l.id = c.linked_lead_id and l.status = 'converted'
  where c.linked_lead_id = p_lead_id and c.deleted_at is null
  limit 1;
$$;

create or replace function private.can_access_lead(p_lead_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin')
    or case
      when private.converted_lead_customer(p_lead_id) is not null
        then private.can_access_customer(private.converted_lead_customer(p_lead_id))
      else (
        exists (
          select 1 from public.leads l
          where l.id = p_lead_id and (l.created_by = (select auth.uid()) or l.assigned_to = (select auth.uid()))
        )
        or exists (
          select 1 from public.lead_assignees la
          where la.lead_id = p_lead_id and la.user_id = (select auth.uid()) and la.removed_at is null
        )
        or exists (
          select 1 from public.leads l
          join public.profiles me on me.id = (select auth.uid())
          where l.id = p_lead_id
            and lower(coalesce(me.role::text,'')) in ('rm','manager')
            and l.assigned_to is not null
            and private.can_manage_re(l.assigned_to)
        )
        or exists (
          select 1 from public.lead_assignees la
          join public.profiles me on me.id = (select auth.uid())
          where la.lead_id = p_lead_id
            and la.removed_at is null
            and lower(coalesce(me.role::text,'')) in ('rm','manager')
            and private.can_manage_re(la.user_id)
        )
        or exists (
          select 1 from public.leads l
          join public.profiles me on me.id = (select auth.uid())
          where l.id = p_lead_id
            and lower(coalesce(me.role::text,'')) in ('rm','manager')
            and l.assigned_to is null
            and l.created_by is null
        )
      )
    end
  );
$$;

create or replace function private.can_view_lead(p_lead_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin' and coalesce(is_active,true))
    or case
      when private.converted_lead_customer(p_lead_id) is not null
        then private.can_access_customer(private.converted_lead_customer(p_lead_id))
      else (
        exists (
          select 1 from public.leads l
          where l.id = p_lead_id and (l.created_by = (select auth.uid()) or l.assigned_to = (select auth.uid()))
        )
        or exists (
          select 1 from public.lead_assignees la
          where la.lead_id = p_lead_id and la.user_id = (select auth.uid()) and la.removed_at is null
        )
        or exists (
          select 1 from public.leads l
          join public.profiles me on me.id = (select auth.uid())
          where l.id = p_lead_id
            and lower(coalesce(me.role::text,'')) in ('rm','manager')
            and l.assigned_to is not null
            and private.can_manage_re(l.assigned_to)
        )
        or exists (
          select 1 from public.lead_assignees la
          join public.profiles me on me.id = (select auth.uid())
          where la.lead_id = p_lead_id
            and la.removed_at is null
            and lower(coalesce(me.role::text,'')) in ('rm','manager')
            and private.can_manage_re(la.user_id)
        )
        or exists (
          select 1 from public.leads l
          join public.profiles me on me.id = (select auth.uid())
          where l.id = p_lead_id
            and lower(coalesce(me.role::text,'')) in ('rm','manager')
            and l.assigned_to is null
            and l.created_by is null
        )
        or exists (
          select 1 from public.leads l
          join public.profiles me on me.id = (select auth.uid())
          where l.id = p_lead_id
            and l.status <> 'converted'
            and l.assigned_to is null
            and l.deleted_at is null
            and coalesce(me.is_active,true)
        )
      )
    end
  );
$$;

-- 4) receipts: a receipt that belongs to a customer follows the customer's team
create or replace function private.can_access_receipt(p_receipt_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin')
    or exists (
      select 1 from public.receipts r
      where r.id = p_receipt_id and r.deleted_at is null
        and (
          (r.project_id is not null and private.can_access_project(r.project_id))
          or (r.project_id is null and r.customer_id is not null and private.can_access_customer(r.customer_id))
          or (r.project_id is null and r.customer_id is null and r.lead_id is not null and private.can_access_lead(r.lead_id))
          or (r.project_id is null and r.customer_id is null and r.lead_id is null and r.created_by = (select auth.uid()))
        )
    );
$$;

drop policy if exists receipts_select on public.receipts;
create policy receipts_select on public.receipts for select to authenticated
using (
  deleted_at is null and (
    is_admin()
    or (project_id is not null and private.can_access_project(project_id))
    or (project_id is null and customer_id is not null and private.can_access_customer(customer_id))
    or (project_id is null and customer_id is null and lead_id is not null and private.can_access_lead(lead_id))
    or (project_id is null and customer_id is null and lead_id is null and created_by = (select auth.uid()))
  )
);

-- 5) only Admin changes a customer's team
drop policy if exists customer_assignees_insert on public.customer_assignees;
create policy customer_assignees_insert on public.customer_assignees for insert to authenticated with check (is_admin());
drop policy if exists customer_assignees_delete on public.customer_assignees;
create policy customer_assignees_delete on public.customer_assignees for delete to authenticated using (is_admin());

create or replace function private.guard_customer_owner_change()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.assigned_to is distinct from old.assigned_to
     and (select auth.uid()) is not null
     and not exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin') then
    raise exception 'Only Admin can change the customer owner';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_customer_owner_change() from public, anon, authenticated;
drop trigger if exists trg_guard_customer_owner_change on public.customers;
create trigger trg_guard_customer_owner_change
  before update of assigned_to on public.customers
  for each row execute function private.guard_customer_owner_change();

-- 6) convert: main owner only (no co-assignee copy)
create or replace function public.convert_lead_to_customer(p_lead_id uuid, p_customer jsonb default '{}'::jsonb, p_project jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_lead public.leads;
  v_name text;
  v_phone text;
  v_customer uuid;
  v_project uuid;
  v_receipts int := 0;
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

  with upd as (
    update public.receipts r
    set customer_id = v_customer,
        project_id = case when r.project_id is null and r.payment_purpose in ('token', 'advance') then v_project else r.project_id end
    where r.lead_id = p_lead_id and r.deleted_at is null and r.customer_id is null
    returning 1
  ) select count(*) into v_receipts from upd;

  update public.leads set status = 'converted', is_locked = true, updated_at = now() where id = p_lead_id;

  insert into public.lead_activities (lead_id, type, content, meta, created_by)
  values (p_lead_id, 'note',
          format('Converted to customer%s — %s receipt(s) linked. Owner: lead owner; co-assignees only by Admin',
                 case when v_project is not null then ' with a new project' else '' end, v_receipts),
          jsonb_build_object('action', 'convert_lead_to_customer', 'customer_id', v_customer, 'project_id', v_project,
                             'receipts_linked', v_receipts),
          v_user);

  return jsonb_build_object('customer_id', v_customer, 'project_id', v_project,
                            'receipts_linked', v_receipts, 'coassignees_copied', 0,
                            'can_open_customer', private.can_access_customer(v_customer));
end;
$$;

revoke all on function private.converted_lead_customer(uuid) from public, anon, authenticated;
