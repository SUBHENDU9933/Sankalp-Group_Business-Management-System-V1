-- Phase 2 (approved by Subhendu 2026-12-02): LD7, LD8, LD9

-- LD7: when an estimate (V1 or V2) is Sent/Approved, an early-stage lead moves to "Estimate Given".
-- Never moves a lead backwards (Closing Follow-up / negotiation / converted / lost are left alone).
create or replace function private.advance_lead_on_estimate()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.lead_id is not null
     and new.status in ('sent', 'approved')
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    update public.leads
       set status = 'quotation_given', updated_at = now()
     where id = new.lead_id
       and deleted_at is null
       and coalesce(is_locked, false) = false
       and status in ('new', 'not_contacted', 'contacted', 'site_visit', 'floor_plan_site_info', 'estimate_to_be_created');
  end if;
  return new;
end;
$$;
revoke all on function private.advance_lead_on_estimate() from public, anon, authenticated;

drop trigger if exists trg_advance_lead_on_estimate on public.estimates;
create trigger trg_advance_lead_on_estimate
  after insert or update of status on public.estimates
  for each row execute function private.advance_lead_on_estimate();

drop trigger if exists trg_advance_lead_on_estimate on public.estimates_v2;
create trigger trg_advance_lead_on_estimate
  after insert or update of status on public.estimates_v2
  for each row execute function private.advance_lead_on_estimate();

-- LD9: a lost lead can never carry an owner. Claiming from the Lost pool changes status, so it is unaffected.
-- (Trigger column list widened in 20261201231917.)
create or replace function public.capture_lost_lead_owner()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.status = 'lost' and coalesce(old.status::text,'') <> 'lost' then
    new.lost_by := (select auth.uid());
    new.lost_at := now();
    new.lost_previous_assigned_to := old.assigned_to;
    new.assigned_to := null;

    update public.lead_assignees
    set removed_at = now()
    where lead_id = new.id
      and removed_at is null;
  elsif new.status = 'lost' and new.assigned_to is not null then
    -- e.g. an edit form re-saving the owner on an already-lost lead
    new.assigned_to := null;
  end if;

  return new;
end;
$$;

-- LD8: reminders — only active users; count leads the user owns OR is an active co-assignee on;
-- dates in IST (cron runs in UTC).
create or replace function public.run_reminder_slot(p_slot text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  u record;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_day_start timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
  v_pending_leads int;
  v_pending_approvals int;
  v_pending_agreements int;
  v_touched_today int;
  v_total int;
  v_is_report boolean := (p_slot = '10pm_report');
  v_notif_type text := case when v_is_report then 'daily_report' else 'reminder_chime' end;
  t_pending_leads int;
  t_pending_approvals int;
  t_pending_agreements int;
  t_touched_today int;
  t_new_leads_today int;
  t_converted_today int;
begin
  for u in select id, full_name from public.profiles where coalesce(is_active, true) loop
    select count(*) into v_pending_leads
      from public.leads l
      where l.deleted_at is null
        and l.status not in ('converted','lost')
        and l.next_followup_date is not null and l.next_followup_date <= v_today
        and (l.assigned_to = u.id
             or exists (select 1 from public.lead_assignees la
                        where la.lead_id = l.id and la.user_id = u.id and la.removed_at is null));

    select count(*) into v_pending_approvals
      from public.digital_approvals
      where created_by = u.id and deleted_at is null and status = 'pending';

    select count(*) into v_pending_agreements
      from public.agreements
      where created_by = u.id and deleted_at is null and status in ('draft','sent');

    v_total := v_pending_leads + v_pending_approvals + v_pending_agreements;

    if v_is_report then
      select count(*) into v_touched_today
        from public.lead_activities
        where created_by = u.id and created_at >= v_day_start;

      if v_total > 0 or v_touched_today > 0 then
        insert into public.notifications (user_id, type, title, body, link)
        values (
          u.id, v_notif_type, 'Today''s Summary',
          format('Today: %s lead update(s) logged. Still pending -> %s lead(s), %s approval(s), %s agreement(s). Carried forward to tomorrow.',
                 v_touched_today, v_pending_leads, v_pending_approvals, v_pending_agreements),
          '/leads'
        );
      end if;
    else
      if v_total > 0 then
        insert into public.notifications (user_id, type, title, body, link)
        values (
          u.id, v_notif_type, 'Pending Reminder',
          format('You have %s lead(s), %s approval(s), %s agreement(s) still pending.',
                 v_pending_leads, v_pending_approvals, v_pending_agreements),
          '/leads'
        );
      end if;
    end if;
  end loop;

  if v_is_report then
    select count(*) filter (where status not in ('converted','lost') and next_followup_date is not null and next_followup_date <= v_today)
      into t_pending_leads
      from public.leads where deleted_at is null;

    select count(*) into t_pending_approvals from public.digital_approvals where deleted_at is null and status = 'pending';
    select count(*) into t_pending_agreements from public.agreements where deleted_at is null and status in ('draft','sent');
    select count(*) into t_touched_today from public.lead_activities where created_at >= v_day_start;
    select count(*) into t_new_leads_today from public.leads where created_at >= v_day_start and deleted_at is null;
    select count(*) into t_converted_today from public.leads where status = 'converted' and updated_at >= v_day_start and deleted_at is null;

    insert into public.notifications (user_id, type, title, body, link)
    select id, 'daily_report', 'Team Daily Report',
      format('Team today: %s new lead(s), %s converted, %s activity log(s). Team-wide pending -> %s lead(s), %s approval(s), %s agreement(s).',
             t_new_leads_today, t_converted_today, t_touched_today, t_pending_leads, t_pending_approvals, t_pending_agreements),
      '/leads'
    from public.profiles where role = 'admin' and coalesce(is_active, true);
  end if;
end;
$$;
