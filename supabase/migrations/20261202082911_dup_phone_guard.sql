-- Duplicate-phone guard (agreed with Subhendu 2026-12-02)
-- 1) check_lead_phone(): used by the "New Lead" form to warn when the phone already exists.
--    Returns only what the warning needs (name, where the lead is, who handles it) — even for leads the
--    user cannot open.
-- 2) Website enquiries: still create a new lead in Unassigned Leads, but a repeat number is marked
--    "Website · Repeat" + Hot, carries "Already in BMS: …" in its note, and the earlier lead's handler is told.

create or replace function private.phone10(p text)
returns text language sql immutable set search_path to '' as $$
  select nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 10), '')
$$;

create or replace function private.lead_match_info(p_phone text, p_exclude uuid default null)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(jsonb_agg(m order by (m->>'created_at') desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', l.id,
      'name', trim(l.name),
      'created_at', l.created_at,
      'segment', case when l.status = 'converted' then 'Customer'
                      when l.status = 'lost' then 'Lost'
                      when l.assigned_to is null then 'Unassigned'
                      else 'Active' end,
      'status', l.status,
      'owner', case when l.status = 'converted' then coalesce(cp.full_name, cp.email)
                    when l.status = 'lost' then coalesce(lp.full_name, lp.email)
                    else coalesce(op.full_name, op.email) end,
      'owner_role', upper(case when l.status = 'converted' then cp.role::text
                               when l.status = 'lost' then lp.role::text
                               else op.role::text end),
      'owner_id', case when l.status = 'converted' then c.assigned_to
                       when l.status = 'lost' then l.lost_previous_assigned_to
                       else l.assigned_to end,
      'co_assignees', (select jsonb_agg(coalesce(p.full_name, p.email))
                       from public.lead_assignees la join public.profiles p on p.id = la.user_id
                       where la.lead_id = l.id and la.removed_at is null and la.user_id is distinct from l.assigned_to),
      'customer_id', c.id
    ) as m
    from public.leads l
    left join public.profiles op on op.id = l.assigned_to
    left join public.profiles lp on lp.id = l.lost_previous_assigned_to
    left join public.customers c on c.linked_lead_id = l.id and c.deleted_at is null
    left join public.profiles cp on cp.id = c.assigned_to
    where l.deleted_at is null
      and (p_exclude is null or l.id <> p_exclude)
      and private.phone10(p_phone) is not null
      and (private.phone10(l.phone) = private.phone10(p_phone) or private.phone10(l.phone_secondary) = private.phone10(p_phone))
    order by l.created_at desc
    limit 5
  ) x;
$$;

create or replace function public.check_lead_phone(p_phone text, p_exclude uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if not exists (select 1 from public.profiles where id = (select auth.uid()) and coalesce(is_active, true)) then
    raise exception 'Active employee account required';
  end if;
  return private.lead_match_info(p_phone, p_exclude);
end;
$$;
revoke all on function public.check_lead_phone(text, uuid) from public, anon;
grant execute on function public.check_lead_phone(text, uuid) to authenticated;
revoke all on function private.lead_match_info(text, uuid) from public, anon, authenticated;

-- Website repeat: mark the new lead before it is saved
create or replace function private.mark_website_repeat()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  m jsonb;
  v_who text;
begin
  if new.source = 'Website' and new.created_by is null then
    m := private.lead_match_info(new.phone, new.id) -> 0;
    if m is not null then
      v_who := case m->>'segment'
                 when 'Unassigned' then 'in Unassigned Leads'
                 when 'Lost' then coalesce('was with ' || (m->>'owner'), 'no previous owner')
                 else coalesce('with ' || (m->>'owner') || coalesce(' (' || (m->>'owner_role') || ')', ''), 'no owner') end;
      new.tag := 'Website · Repeat';
      new.priority := 'hot';
      new.reminder_note := format('🔁 Already in BMS: %s — %s — %s (since %s)',
                                  m->>'name', m->>'segment', v_who,
                                  to_char(((m->>'created_at')::timestamptz) at time zone 'Asia/Kolkata', 'DD Mon YYYY'))
                           || coalesce(' · ' || nullif(regexp_replace(coalesce(new.reminder_note, ''), '^🔁 REPEAT ENQUIRY · prior lead on [0-9-]+( · )?', ''), ''), '');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_mark_website_repeat on public.leads;
create trigger trg_mark_website_repeat
  before insert on public.leads
  for each row execute function private.mark_website_repeat();

-- Website repeat: timeline notes on both leads + tell whoever handled the earlier lead
create or replace function private.after_website_repeat()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  m jsonb;
  v_old uuid;
  v_seg text;
  v_date text := to_char(now() at time zone 'Asia/Kolkata', 'DD Mon YYYY');
begin
  if new.source = 'Website' and new.created_by is null and new.tag = 'Website · Repeat' then
    m := private.lead_match_info(new.phone, new.id) -> 0;
    if m is null then return new; end if;
    v_old := (m->>'id')::uuid;
    v_seg := m->>'segment';

    insert into public.lead_activities(lead_id, type, content, meta)
    values (new.id, 'note',
            format('Repeat website enquiry — this number is already in BMS: %s (%s%s)', m->>'name', v_seg,
                   coalesce(', ' || (m->>'owner'), '')),
            jsonb_build_object('action', 'website_repeat', 'earlier_lead_id', v_old)),
           (v_old, 'note',
            format('Enquired again via the website on %s — a new lead was created in Unassigned Leads', v_date),
            jsonb_build_object('action', 'website_repeat', 'new_lead_id', new.id));

    -- the person who handled it before (owner / previous owner / customer owner) + active co-assignees
    insert into public.notifications (user_id, type, title, body, link)
    select distinct u.uid, 'info',
           format('Repeat enquiry: %s', m->>'name'),
           format('%s enquired again on the website (%s). New lead is in Unassigned Leads.', m->>'name', v_seg),
           '/leads/unassigned'
    from (
      select (m->>'owner_id')::uuid as uid
      union
      select la.user_id from public.lead_assignees la where la.lead_id = v_old and la.removed_at is null
    ) u
    join public.profiles p on p.id = u.uid and coalesce(p.is_active, true)
    where u.uid is not null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_after_website_repeat on public.leads;
create trigger trg_after_website_repeat
  after insert on public.leads
  for each row execute function private.after_website_repeat();

revoke all on function private.mark_website_repeat() from public, anon, authenticated;
revoke all on function private.after_website_repeat() from public, anon, authenticated;
