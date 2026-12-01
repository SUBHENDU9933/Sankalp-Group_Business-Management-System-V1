-- Unassigned Leads pool (agreed with Subhendu 2026-12-02).
--
-- Four places a lead can be, exactly one at a time:
--   Active Leads      status not lost/converted AND assigned_to IS NOT NULL
--   Unassigned Leads  status not lost/converted AND assigned_to IS NULL   (this pool)
--   Lost Leads        status = lost (owner cleared by capture_lost_lead_owner)
--   Customers         status = converted
--
-- Unassigned pool rules:
--   * every active employee can see pool leads and their full timeline;
--   * any active employee can claim a pool lead (it keeps its stage);
--   * admin and RM can assign a pool lead to an active employee;
--   * any active employee can move a pool lead to Lost, with a written reason
--     that is saved to the lead timeline;
--   * when an employee is deactivated, their active leads move to the pool
--     (or to a remaining active co-assignee) and their co-assignments end;
--   * a new website lead (no owner, no creator) notifies every active employee.

-- 1) Visibility: pool leads (and lost pool, as before) are visible to every
--    active employee. Only the LAST clause changed: it used to cover
--    status = 'lost' only; it now covers any non-converted lead with no owner.
create or replace function private.can_view_lead(p_lead_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin' and coalesce(is_active,true))
    or exists (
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
  );
$function$;

-- Shared helper: make p_user the owner of a pool lead, keeping the assignee
-- history (a previously removed assignee row for the same person is revived).
create or replace function private.take_pool_lead(p_lead_id uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.leads
  set assigned_to = p_user, updated_at = now()
  where id = p_lead_id;

  -- sync_lead_primary_assignee inserts (lead, user) ON CONFLICT DO NOTHING, so an
  -- old removed row would stay removed; reactivate it explicitly.
  update public.lead_assignees
  set removed_at = null, added_at = now(), assigned_by = coalesce((select auth.uid()), p_user)
  where lead_id = p_lead_id and user_id = p_user and removed_at is not null;
end;
$function$;
revoke all on function private.take_pool_lead(uuid, uuid) from public, anon, authenticated;

-- 2) Claim a pool lead (any active employee). Stage is kept.
create or replace function public.claim_unassigned_lead(p_lead_id uuid)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_lead public.leads;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles where id = v_user and coalesce(is_active, true)) then
    raise exception 'Active employee account required';
  end if;

  select * into v_lead from public.leads
  where id = p_lead_id and deleted_at is null and assigned_to is null
    and status not in ('lost', 'converted')
  for update;
  if not found then
    raise exception 'This lead is no longer available in Unassigned Leads';
  end if;

  perform private.take_pool_lead(p_lead_id, v_user);

  insert into public.lead_activities(lead_id, type, content, meta, created_by)
  values (p_lead_id, 'lead_assigned', 'Claimed from Unassigned Leads',
          jsonb_build_object('action', 'claim_unassigned_lead', 'user_id', v_user, 'status', v_lead.status),
          v_user);

  select * into v_lead from public.leads where id = p_lead_id;
  return v_lead;
end;
$function$;
revoke all on function public.claim_unassigned_lead(uuid) from public, anon;
grant execute on function public.claim_unassigned_lead(uuid) to authenticated;

-- 3) Assign a pool lead to someone (admin or RM only).
create or replace function public.assign_unassigned_lead(p_lead_id uuid, p_user_id uuid)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_role text;
  v_target_name text;
  v_lead public.leads;
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  select lower(coalesce(role::text, '')) into v_role from public.profiles
  where id = v_actor and coalesce(is_active, true);
  if v_role is null or v_role not in ('admin', 'rm', 'manager') then
    raise exception 'Only admin or RM can assign leads from Unassigned Leads';
  end if;

  select coalesce(full_name, email) into v_target_name from public.profiles
  where id = p_user_id and coalesce(is_active, true);
  if v_target_name is null then raise exception 'Choose an active employee'; end if;

  select * into v_lead from public.leads
  where id = p_lead_id and deleted_at is null and assigned_to is null
    and status not in ('lost', 'converted')
  for update;
  if not found then
    raise exception 'This lead is no longer available in Unassigned Leads';
  end if;

  perform private.take_pool_lead(p_lead_id, p_user_id);

  insert into public.lead_activities(lead_id, type, content, meta, created_by)
  values (p_lead_id, 'lead_assigned', format('Assigned from Unassigned Leads to %s', v_target_name),
          jsonb_build_object('action', 'assign_unassigned_lead', 'user_id', p_user_id, 'status', v_lead.status),
          v_actor);

  select * into v_lead from public.leads where id = p_lead_id;
  return v_lead;
end;
$function$;
revoke all on function public.assign_unassigned_lead(uuid, uuid) from public, anon;
grant execute on function public.assign_unassigned_lead(uuid, uuid) to authenticated;

-- 4) Move a pool lead to Lost with a reason (any active employee).
create or replace function public.lose_unassigned_lead(p_lead_id uuid, p_reason text)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_reason text := btrim(coalesce(p_reason, ''));
  v_lead public.leads;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles where id = v_user and coalesce(is_active, true)) then
    raise exception 'Active employee account required';
  end if;
  if length(v_reason) < 5 then
    raise exception 'Please write why this lead is lost (at least 5 characters)';
  end if;

  select * into v_lead from public.leads
  where id = p_lead_id and deleted_at is null and assigned_to is null
    and status not in ('lost', 'converted')
  for update;
  if not found then
    raise exception 'This lead is no longer available in Unassigned Leads';
  end if;

  -- capture_lost_lead_owner records lost_by / lost_at; the timeline trigger logs
  -- the status change; the reason is saved as its own timeline entry.
  update public.leads set status = 'lost', updated_at = now() where id = p_lead_id;

  insert into public.lead_activities(lead_id, type, content, meta, created_by)
  values (p_lead_id, 'note', format('Moved to Lost from Unassigned Leads — Reason: %s', v_reason),
          jsonb_build_object('action', 'lose_unassigned_lead', 'reason', v_reason, 'from_status', v_lead.status),
          v_user);

  select * into v_lead from public.leads where id = p_lead_id;
  return v_lead;
end;
$function$;
revoke all on function public.lose_unassigned_lead(uuid, text) from public, anon;
grant execute on function public.lose_unassigned_lead(uuid, text) to authenticated;

-- 5) Release a deactivated employee's leads. Leads with another ACTIVE
--    co-assignee go to that person (earliest added); the rest go to the pool.
--    The employee's open co-assignments end (history kept via removed_at).
create or replace function private.release_user_leads(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_name text;
  r record;
  v_next uuid;
  v_next_name text;
  v_pool int := 0;
  v_handed int := 0;
  v_coassign int := 0;
begin
  select coalesce(full_name, email) into v_name from public.profiles where id = p_user_id;

  for r in
    select l.id from public.leads l
    where l.assigned_to = p_user_id and l.deleted_at is null
      and l.status not in ('lost', 'converted')
    for update
  loop
    v_next := null;
    select la.user_id into v_next
    from public.lead_assignees la
    join public.profiles p on p.id = la.user_id and coalesce(p.is_active, true)
    where la.lead_id = r.id and la.removed_at is null and la.user_id <> p_user_id
    order by la.added_at asc nulls last
    limit 1;

    update public.lead_assignees set removed_at = now()
    where lead_id = r.id and user_id = p_user_id and removed_at is null;

    if v_next is not null then
      update public.leads set assigned_to = v_next, updated_at = now() where id = r.id;
      select coalesce(full_name, email) into v_next_name from public.profiles where id = v_next;
      insert into public.lead_activities(lead_id, type, content, meta, created_by)
      values (r.id, 'lead_assigned',
              format('%s was deactivated — lead handed to co-assignee %s', v_name, v_next_name),
              jsonb_build_object('action', 'release_user_leads', 'from_user', p_user_id, 'to_user', v_next),
              (select auth.uid()));
      v_handed := v_handed + 1;
    else
      update public.leads set assigned_to = null, updated_at = now() where id = r.id;
      insert into public.lead_activities(lead_id, type, content, meta, created_by)
      values (r.id, 'lead_assigned',
              format('%s was deactivated — lead moved to Unassigned Leads', v_name),
              jsonb_build_object('action', 'release_user_leads', 'from_user', p_user_id),
              (select auth.uid()));
      v_pool := v_pool + 1;
    end if;
  end loop;

  -- Co-assignments on other people's active leads end too.
  with ended as (
    update public.lead_assignees la set removed_at = now()
    from public.leads l
    where la.lead_id = l.id and la.user_id = p_user_id and la.removed_at is null
      and l.deleted_at is null and l.status not in ('lost', 'converted')
    returning la.lead_id
  ), logged as (
    insert into public.lead_activities(lead_id, type, content, meta, created_by)
    select e.lead_id, 'lead_assigned', format('%s was deactivated — removed as co-assignee', v_name),
           jsonb_build_object('action', 'release_user_leads', 'from_user', p_user_id), (select auth.uid())
    from ended e
    returning 1
  )
  select count(*) into v_coassign from logged;

  return jsonb_build_object('to_pool', v_pool, 'to_coassignee', v_handed, 'coassignments_ended', v_coassign);
end;
$function$;
revoke all on function private.release_user_leads(uuid) from public, anon, authenticated;

-- Runs automatically whenever a profile goes from active to inactive
-- (the admin-set-user-status Edge Function updates profiles.is_active).
create or replace function private.on_profile_deactivated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(old.is_active, true) and new.is_active = false then
    perform private.release_user_leads(new.id);
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_release_leads_on_deactivate on public.profiles;
create trigger trg_release_leads_on_deactivate
after update of is_active on public.profiles
for each row execute function private.on_profile_deactivated();

-- 6) Notify every active employee when a website lead lands in the pool.
create or replace function private.notify_new_pool_lead()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.assigned_to is null and new.created_by is null and new.deleted_at is null
     and new.status not in ('lost', 'converted') then
    insert into public.notifications (user_id, type, title, body, link)
    select p.id, 'info',
           'New website lead — Unassigned',
           format('%s%s is waiting in Unassigned Leads. Claim it to start.',
                  coalesce(new.name, 'A new lead'),
                  case when new.location is not null and new.location <> '' then ' (' || new.location || ')' else '' end),
           '/leads/unassigned'
    from public.profiles p
    where coalesce(p.is_active, true);
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_notify_new_pool_lead on public.leads;
create trigger trg_notify_new_pool_lead
after insert on public.leads
for each row execute function private.notify_new_pool_lead();

-- 7) KPI counts: Active now means "has an owner"; the pool is counted separately.
create or replace function public.get_active_lead_kpis()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with d as (select (now() at time zone 'Asia/Kolkata')::date as today),
  l as (
    select l.status::text as s, l.next_followup_date as f, (l.assigned_to is not null) as owned
    from public.leads l
    where l.deleted_at is null
      and l.status::text <> 'lost'
  )
  select jsonb_build_object(
    'active',     count(*) filter (where l.s <> 'converted' and l.owned),
    'today',      count(*) filter (where l.s <> 'converted' and l.owned and l.f = d.today),
    'next3',      count(*) filter (where l.s <> 'converted' and l.owned and l.f >= d.today and l.f < d.today + 3),
    'next7',      count(*) filter (where l.s <> 'converted' and l.owned and l.f >= d.today and l.f < d.today + 7),
    'overdue',    count(*) filter (where l.s <> 'converted' and l.owned and l.f < d.today),
    'nofollowup', count(*) filter (where l.s <> 'converted' and l.owned and l.f is null),
    'unassigned', count(*) filter (where l.s <> 'converted' and not l.owned),
    'converted',  count(*) filter (where l.s = 'converted'),
    'today_date', d.today
  )
  from l cross join d
  group by d.today;
$$;
revoke all on function public.get_active_lead_kpis() from public, anon;
grant execute on function public.get_active_lead_kpis() to authenticated;
