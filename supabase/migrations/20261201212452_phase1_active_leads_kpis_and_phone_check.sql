-- Phase 1 (2026-12-02): Active Leads performance + data correctness.
-- Additive only: two new functions. Nothing is dropped or changed.
-- (The one-row LD5 data fix was run separately; see supabase/data-fixes/20261202_phase1_ld5_restore_converted_lead.sql.)

-- 1) KPI counts for the Active Leads page, computed in the database instead of
--    downloading every lead to the browser. SECURITY INVOKER so the caller's
--    normal RLS visibility applies (an RE only counts leads they can see).
--    "Today" is the India calendar date, matching how the team reads follow-ups.
create or replace function public.get_active_lead_kpis()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with d as (select (now() at time zone 'Asia/Kolkata')::date as today),
  l as (
    select l.status::text as s, l.next_followup_date as f
    from public.leads l
    where l.deleted_at is null
      and l.status::text <> 'lost'
  )
  select jsonb_build_object(
    'active',     count(*) filter (where l.s <> 'converted'),
    'today',      count(*) filter (where l.s <> 'converted' and l.f = d.today),
    'next3',      count(*) filter (where l.s <> 'converted' and l.f >= d.today and l.f < d.today + 3),
    'next7',      count(*) filter (where l.s <> 'converted' and l.f >= d.today and l.f < d.today + 7),
    'overdue',    count(*) filter (where l.s <> 'converted' and l.f < d.today),
    'nofollowup', count(*) filter (where l.s <> 'converted' and l.f is null),
    'converted',  count(*) filter (where l.s = 'converted'),
    'today_date', d.today
  )
  from l cross join d
  group by d.today;
$$;

revoke all on function public.get_active_lead_kpis() from public, anon;
grant execute on function public.get_active_lead_kpis() to authenticated;

-- 2) Duplicate-phone check for CSV import. Compares the last 10 digits of the
--    primary and secondary phone across ALL non-deleted leads (an RE importing
--    cannot see other people's leads through RLS, so this runs as definer).
--    Returns only the matching 10-digit keys, never lead data.
create or replace function public.find_existing_lead_phones(p_phones text[])
returns table(phone_key text)
language sql
stable
security definer
set search_path = ''
as $$
  with wanted as (
    select distinct right(regexp_replace(x, '\D', '', 'g'), 10) as k
    from unnest(coalesce(p_phones, '{}'::text[])) as x
    where length(regexp_replace(coalesce(x, ''), '\D', '', 'g')) >= 10
  ),
  existing as (
    select right(regexp_replace(l.phone, '\D', '', 'g'), 10) as k
    from public.leads l
    where l.deleted_at is null and l.phone is not null
    union
    select right(regexp_replace(l.phone_secondary, '\D', '', 'g'), 10)
    from public.leads l
    where l.deleted_at is null and l.phone_secondary is not null
  )
  select w.k
  from wanted w
  where auth.uid() is not null
    and exists (select 1 from existing e where e.k = w.k);
$$;

revoke all on function public.find_existing_lead_phones(text[]) from public, anon;
grant execute on function public.find_existing_lead_phones(text[]) to authenticated;
