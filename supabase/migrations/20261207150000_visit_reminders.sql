-- Visit & video-call reminders (phase 3b). OFF until Field Visits goes live (switch 'visit_reminders').
--   * 1 hour before a site visit             -> the people going
--   * 10 minutes before a video call         -> the people attending (with the link)
--   * 30 minutes after start, not started    -> admins and the person's RM
--   * 7 pm, report still due (last 3 days)   -> the person who went
insert into public.hr_switches(key, enabled) values ('visit_reminders', false) on conflict (key) do nothing;

create table if not exists public.schedule_reminder_log (
  schedule_id uuid not null references public.schedules(id) on delete cascade,
  kind text not null,
  user_id uuid not null,
  sent_at timestamptz not null default now(),
  primary key (schedule_id, kind, user_id)
);
alter table public.schedule_reminder_log enable row level security;

create or replace function private.notify_once(p_schedule uuid, p_kind text, p_user uuid, p_title text, p_body text, p_link text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_user is null then return; end if;
  insert into public.schedule_reminder_log(schedule_id, kind, user_id) values (p_schedule, p_kind, p_user) on conflict do nothing;
  if found then
    insert into public.notifications(user_id, type, title, body, link) values (p_user, 'visit_reminder', p_title, p_body, p_link);
  end if;
end $$;

create or replace function private.send_visit_reminders()
returns int language plpgsql security definer set search_path = ''
as $$
declare s record; u uuid; n int := 0; v_now_ist time := (now() at time zone 'Asia/Kolkata')::time;
begin
  if not coalesce((select enabled from public.hr_switches where key = 'visit_reminders'), false) then return 0; end if;

  -- 1 hour before a site visit
  for s in select * from public.schedules where deleted_at is null and category in ('lead_visit','project_visit')
           and status in ('scheduled','confirmed','rescheduled') and visit_started_at is null
           and start_at between now() + interval '50 minutes' and now() + interval '65 minutes' loop
    for u in select distinct x from unnest(array[s.arranged_by] || array(select user_id from public.schedule_participants where schedule_id = s.id)) x loop
      perform private.notify_once(s.id, 'before_1h', u, 'Site visit in 1 hour', s.title || coalesce(' · ' || s.location_address, ''), '/m/visits/' || s.id);
      n := n + 1;
    end loop;
  end loop;

  -- 10 minutes before a video call
  for s in select * from public.schedules where deleted_at is null and category = 'meeting'
           and (meeting_type = 'video_meeting' or mode = 'digital') and status in ('scheduled','confirmed','rescheduled')
           and start_at between now() + interval '5 minutes' and now() + interval '12 minutes' loop
    for u in select distinct x from unnest(array[s.arranged_by] || array(select user_id from public.schedule_participants where schedule_id = s.id)) x loop
      perform private.notify_once(s.id, 'video_10m', u, 'Video call in 10 minutes', s.title || coalesce(' · ' || s.meeting_link, ''), coalesce(s.meeting_link, '/schedule'));
      n := n + 1;
    end loop;
  end loop;

  -- 30 minutes late and not started -> admins + that person's RM
  for s in select sc.*, p.full_name as who from public.schedules sc left join public.profiles p on p.id = sc.arranged_by
           where sc.deleted_at is null and sc.category in ('lead_visit','project_visit') and sc.visit_started_at is null and not sc.is_unplanned
           and sc.status in ('scheduled','confirmed','rescheduled')
           and sc.start_at between now() - interval '3 hours' and now() - interval '30 minutes' loop
    for u in select id from public.profiles where role = 'admin' and coalesce(is_active, true)
             union select rm_id from public.rm_re_assignments where re_id = s.arranged_by and is_active loop
      perform private.notify_once(s.id, 'late_30m', u, 'Visit not started', coalesce(s.who, 'Someone') || ' hasn''t started: ' || s.title, '/field-visits?visit=' || s.id);
      n := n + 1;
    end loop;
  end loop;

  -- 7 pm: report still due (visits from the last 3 days)
  if v_now_ist >= time '19:00' and v_now_ist < time '19:30' then
    for s in select * from public.schedules where deleted_at is null and category in ('lead_visit','project_visit')
             and status not in ('completed','customer_cancelled','team_cancelled','customer_no_show')
             and start_at between now() - interval '3 days' and now()
             and (visit_started_at is not null or start_at < now() - interval '2 hours') loop
      perform private.notify_once(s.id, 'report_due_' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYYMMDD'), coalesce(s.visit_started_by, s.arranged_by),
        'Visit report due', 'Write the report for ' || s.title, '/m/visits/' || s.id);
      n := n + 1;
    end loop;
  end if;
  return n;
end $$;
revoke all on function private.send_visit_reminders() from public, anon, authenticated;
revoke all on function private.notify_once(uuid, text, uuid, text, text, text) from public, anon, authenticated;

select cron.schedule('visit-reminders', '*/5 * * * *', $$select private.send_visit_reminders()$$)
where not exists (select 1 from cron.job where jobname = 'visit-reminders');
