-- Audit log, phase 2 (2026-12-03): Daily Activity for Admin.
-- One call returns, for a date range (IST) and optionally one user:
--   users:  per-user counts by kind + first/last activity time
--   events: the activity timeline in plain words (newest first, max 1500)
-- Sources: lead timeline (calls, follow-ups, notes, status, assign, meetings, files),
--          audit_log (receipts, estimates, customers, projects, vendors, payments, deletes, edits),
--          estimates_v2 (not audited).

create index if not exists idx_lead_activities_created_at on public.lead_activities (created_at desc);
create index if not exists idx_lead_activities_created_by on public.lead_activities (created_by, created_at desc);
drop index if exists public.idx_lead_activities_lead_created_at;  -- exact duplicate of idx_lead_activities_lead

create or replace function public.get_daily_activity(p_from date, p_to date, p_user uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_start timestamptz := (p_from::timestamp at time zone 'Asia/Kolkata');
  v_end   timestamptz := ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin only';
  end if;
  if p_to < p_from or p_to - p_from > 31 then
    raise exception 'Pick a range of up to 31 days';
  end if;

  with ev as (
    -- 1. Lead timeline
    select la.created_at as at, la.created_by as user_id,
      case
        when la.type = 'call' then 'call'
        when la.type = 'followup' then 'followup'
        when la.type = 'note' then 'note'
        when la.type = 'status_change' then 'status'
        when la.type = 'lead_created' then 'lead_new'
        when la.type = 'lead_assigned' then 'assign'
        when la.type = 'file_added' then 'file'
        when la.type = 'lead_updated' then 'edit'
        when la.type like 'schedule%' then 'meeting'
        else 'other'
      end as kind,
      coalesce(l.name, 'Lead') as title,
      trim(both ' ' from coalesce(la.content, '') ||
        case when la.type = 'followup' and coalesce(la.meta->>'reminder_note', '') <> ''
             then ' — ' || (la.meta->>'reminder_note') else '' end) as detail,
      'leads'::text as entity_type, la.lead_id as entity_id
    from public.lead_activities la
    left join public.leads l on l.id = la.lead_id
    where la.created_at >= v_start and la.created_at < v_end
      and la.created_by is not null
      and (p_user is null or la.created_by = p_user)

    union all
    -- 2. Audit log (everything the lead timeline does not already cover)
    select a.created_at, a.actor_id,
      case
        when a.action in ('soft_delete', 'delete') then 'delete'
        when a.action = 'restore' then 'restore'
        when a.action = 'create' and a.entity_type = 'receipts' then 'receipt'
        when a.action = 'create' and a.entity_type = 'estimates' then 'estimate'
        when a.action = 'create' and a.entity_type = 'customers' then 'customer'
        when a.action = 'create' and a.entity_type = 'projects' then 'project'
        when a.action = 'create' and a.entity_type in ('expenses', 'vendor_payments', 'vendor_bills') then 'expense'
        when a.action = 'create' and a.entity_type in ('agreements', 'digital_approvals') then 'agreement'
        when a.action = 'create' and a.entity_type = 'vendors' then 'vendor'
        else 'edit'
      end,
      coalesce(a.entity_label, initcap(replace(a.entity_type, '_', ' '))),
      case
        when a.action = 'create' and a.changes ? 'amount' then
          initcap(replace(a.entity_type, '_', ' ')) || ' created · ₹' || to_char((a.changes->>'amount')::numeric, 'FM99,99,99,990')
        when a.action = 'create' then initcap(replace(a.entity_type, '_', ' ')) || ' created'
        when a.action = 'soft_delete' then initcap(replace(a.entity_type, '_', ' ')) || ' moved to Trash'
        when a.action = 'delete' then initcap(replace(a.entity_type, '_', ' ')) || ' deleted forever'
        when a.action = 'restore' then initcap(replace(a.entity_type, '_', ' ')) || ' restored'
        else initcap(replace(a.entity_type, '_', ' ')) || ' edited: ' ||
          coalesce((select string_agg(replace(k, '_', ' '), ', ') from jsonb_object_keys(a.changes) k), '')
      end,
      a.entity_type, a.entity_id
    from public.audit_log a
    where a.created_at >= v_start and a.created_at < v_end
      and a.actor_id is not null
      and (p_user is null or a.actor_id = p_user)
      and not (a.entity_type = 'leads' and a.action = 'create')            -- timeline has "lead created"
      and not (a.entity_type = 'leads' and a.action = 'update' and not exists (
            select 1 from jsonb_object_keys(a.changes) k
            where k not in ('status', 'assigned_to', 'lost_at', 'lost_by', 'lost_previous_assigned_to',
                            'last_contact_date', 'next_followup_date', 'reminder_note',
                            'estimate_count', 'estimate_status', 'last_estimate_id', 'updated_at')))

    union all
    -- 3. Estimates V2 (not covered by audit triggers)
    select e.created_at, e.created_by, 'estimate',
      coalesce(e.estimate_no, 'Estimate'),
      'Estimate V2 created' || coalesce(' · ' || l.name, ''),
      'estimates_v2', e.id
    from public.estimates_v2 e
    left join public.leads l on l.id = e.lead_id
    where e.created_at >= v_start and e.created_at < v_end
      and e.created_by is not null
      and (p_user is null or e.created_by = p_user)
  ),
  per_kind as (select user_id, kind, count(*) as n from ev group by 1, 2),
  per_user as (
    select k.user_id, sum(k.n)::int as total, jsonb_object_agg(k.kind, k.n) as counts,
           (select min(e.at) from ev e where e.user_id = k.user_id) as first_at,
           (select max(e.at) from ev e where e.user_id = k.user_id) as last_at
    from per_kind k group by k.user_id
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'users', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', u.user_id, 'name', coalesce(p.full_name, p.email, 'Unknown'), 'role', p.role,
        'total', u.total, 'first_at', u.first_at, 'last_at', u.last_at, 'counts', u.counts)
        order by u.total desc)
      from per_user u
      left join public.profiles p on p.id = u.user_id), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(x order by x.at desc) from (
        select ev.at, ev.user_id, coalesce(p.full_name, p.email) as user_name, ev.kind, ev.title, ev.detail,
               ev.entity_type, ev.entity_id
        from ev left join public.profiles p on p.id = ev.user_id
        order by ev.at desc limit 1500) x), '[]'::jsonb),
    'event_total', (select count(*) from ev)
  ) into v_result;

  return v_result;
end $$;

revoke all on function public.get_daily_activity(date, date, uuid) from public, anon;
grant execute on function public.get_daily_activity(date, date, uuid) to authenticated;
