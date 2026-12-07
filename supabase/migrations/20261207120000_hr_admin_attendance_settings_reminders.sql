-- HR merge — admin tools: office settings, review / admin attendance entries, check-in reminder.

-- ---------- switches (reminder stays OFF until cutover, so nobody using HRMS gets a wrong reminder) ----
create table if not exists public.hr_switches (
  key text primary key,
  enabled boolean not null default false,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
alter table public.hr_switches enable row level security;
drop policy if exists hr_switches_read on public.hr_switches;
create policy hr_switches_read on public.hr_switches for select to authenticated using (true);
drop policy if exists hr_switches_admin on public.hr_switches;
create policy hr_switches_admin on public.hr_switches for all to authenticated
  using (private.hr_is_admin() and private.hr_unlocked()) with check (private.hr_is_admin() and private.hr_unlocked());
insert into public.hr_switches(key, enabled) values ('checkin_reminders', false) on conflict (key) do nothing;
drop trigger if exists hr_switches_audit on public.hr_switches;
create trigger hr_switches_audit after insert or update or delete on public.hr_switches
  for each row execute function private.hr_audit_row();

-- ---------- office settings: save a version that starts on a date ----------
create or replace function public.hr_admin_save_office_settings(
  p_effective_from date, p_lat double precision, p_lng double precision, p_radius int,
  p_in time, p_out time, p_late int, p_half int, p_absent int,
  p_paid_leaves int, p_reminder int, p_retention int, p_map_url text default null)
returns public.hr_office_settings language plpgsql security definer set search_path = ''
as $$
declare r public.hr_office_settings;
begin
  if not (private.hr_is_admin() and private.hr_unlocked()) then raise exception 'admin only'; end if;
  if p_effective_from is null then raise exception 'Choose the date these settings start from.'; end if;
  if p_radius is null or p_radius < 20 or p_radius > 2000 then raise exception 'Office radius must be between 20 and 2000 metres.'; end if;
  if not (p_late > 0 and p_late < p_half and p_half < p_absent) then raise exception 'Late, half day and absent minutes must go up in that order.'; end if;
  if p_out <= p_in then raise exception 'Office end time must be after the start time.'; end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lng not between -180 and 180) then raise exception 'Office location is not valid.'; end if;
  insert into public.hr_office_settings(effective_from, office_lat, office_lng, office_radius_m, office_in_time, office_out_time,
    late_after_min, half_day_after_min, absent_after_min, default_paid_leaves_per_month, checkin_reminder_after_min,
    selfie_retention_months, map_url, created_by)
  values (p_effective_from, p_lat, p_lng, p_radius, p_in, p_out, p_late, p_half, p_absent,
    coalesce(p_paid_leaves, 4), coalesce(p_reminder, 15), coalesce(p_retention, 6), p_map_url, (select auth.uid()))
  on conflict (effective_from) do update set office_lat = excluded.office_lat, office_lng = excluded.office_lng,
    office_radius_m = excluded.office_radius_m, office_in_time = excluded.office_in_time, office_out_time = excluded.office_out_time,
    late_after_min = excluded.late_after_min, half_day_after_min = excluded.half_day_after_min, absent_after_min = excluded.absent_after_min,
    default_paid_leaves_per_month = excluded.default_paid_leaves_per_month, checkin_reminder_after_min = excluded.checkin_reminder_after_min,
    selfie_retention_months = excluded.selfie_retention_months, map_url = excluded.map_url, created_by = excluded.created_by
  returning * into r;
  return r;
end $$;

-- ---------- review a check-in (admin): count it, optionally with a different status ----------
create or replace function public.hr_admin_review_attendance(p_id uuid, p_status text default null, p_note text default null)
returns public.hr_attendance language plpgsql security definer set search_path = ''
as $$
declare r public.hr_attendance;
begin
  if not (private.hr_is_admin() and private.hr_unlocked()) then raise exception 'admin only'; end if;
  if p_status is not null and p_status not in ('present','late','half_day','paid_leave','absent') then raise exception 'Unknown status'; end if;
  update public.hr_attendance set
    status = coalesce(p_status, status), under_review = false, marked_by = (select auth.uid()),
    notes = nullif(trim(concat_ws(' · ', nullif(notes, ''), 'Reviewed by admin' || coalesce(': ' || nullif(trim(p_note), ''), ''))), ''),
    updated_at = now()
  where id = p_id returning * into r;
  if r.id is null then raise exception 'Attendance not found'; end if;
  return r;
end $$;

-- ---------- admin entry for a person and date (no selfie; marked as admin entry) ----------
create or replace function public.hr_admin_mark_attendance(p_employee_id uuid, p_date date, p_status text, p_note text default null)
returns public.hr_attendance language plpgsql security definer set search_path = ''
as $$
declare r public.hr_attendance;
begin
  if not (private.hr_is_admin() and private.hr_unlocked()) then raise exception 'admin only'; end if;
  if p_status not in ('present','late','half_day','paid_leave','absent','holiday') then raise exception 'Unknown status'; end if;
  if p_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'You can''t mark attendance for a future date.'; end if;
  insert into public.hr_attendance(employee_id, date, status, attendance_type, is_admin_entry, marked_by, under_review, notes, location_label)
  values (p_employee_id, p_date, p_status, 'admin_entry', true, (select auth.uid()), false, nullif(trim(p_note), ''), 'Admin entry')
  on conflict (employee_id, date) do update set status = excluded.status, is_admin_entry = true, marked_by = excluded.marked_by,
    under_review = false, notes = coalesce(excluded.notes, public.hr_attendance.notes), updated_at = now()
  returning * into r;
  return r;
end $$;

-- every change to an attendance row by an admin is kept in the audit log
drop trigger if exists hr_attendance_audit on public.hr_attendance;
create trigger hr_attendance_audit after update or delete on public.hr_attendance
  for each row execute function private.hr_audit_row();

-- ---------- check-in reminder ----------
create table if not exists public.hr_reminder_log (
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  date date not null,
  sent_at timestamptz not null default now(),
  primary key (employee_id, date)
);
alter table public.hr_reminder_log enable row level security;

create or replace function private.hr_send_checkin_reminders()
returns int language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_now time := (now() at time zone 'Asia/Kolkata')::time;
  s public.hr_office_settings; n int := 0; e record;
begin
  if not coalesce((select enabled from public.hr_switches where key = 'checkin_reminders'), false) then return 0; end if;
  if exists (select 1 from public.hr_holidays where holiday_date = v_today) then return 0; end if;
  s := private.hr_settings_on(v_today);
  if s.id is null then return 0; end if;
  if v_now < s.office_in_time + make_interval(mins => coalesce(s.checkin_reminder_after_min, 15)) then return 0; end if;
  if v_now > s.office_in_time + make_interval(mins => coalesce(s.absent_after_min, 151)) then return 0; end if;
  for e in
    select he.id, he.profile_id from public.hr_employees he
    join public.profiles p on p.id = he.profile_id and coalesce(p.is_active, true)
    where he.status = 'active'
      and not exists (select 1 from public.hr_attendance a where a.employee_id = he.id and a.date = v_today)
      and not exists (select 1 from public.hr_leave_requests l where l.employee_id = he.id and l.status in ('approved','pending')
                      and v_today between l.from_date and l.to_date)
      and not exists (select 1 from public.hr_reminder_log r where r.employee_id = he.id and r.date = v_today)
  loop
    insert into public.notifications(user_id, type, title, body, link)
    values (e.profile_id, 'hr_checkin_reminder', 'You haven''t checked in today',
            'Open Sankalp HR and take your selfie to check in.', '/hr/');
    insert into public.hr_reminder_log(employee_id, date) values (e.id, v_today);
    n := n + 1;
  end loop;
  return n;
end $$;

-- every 5 minutes between 9:00 and 13:00 IST (03:30–07:30 UTC); does nothing while the switch is off
select cron.schedule('hr-checkin-reminders', '*/5 3-7 * * *', $$select private.hr_send_checkin_reminders()$$)
where not exists (select 1 from cron.job where jobname = 'hr-checkin-reminders');

revoke all on function public.hr_admin_save_office_settings(date, double precision, double precision, int, time, time, int, int, int, int, int, int, text) from public, anon;
revoke all on function public.hr_admin_review_attendance(uuid, text, text) from public, anon;
revoke all on function public.hr_admin_mark_attendance(uuid, date, text, text) from public, anon;
grant execute on function public.hr_admin_save_office_settings(date, double precision, double precision, int, time, time, int, int, int, int, int, int, text),
  public.hr_admin_review_attendance(uuid, text, text), public.hr_admin_mark_attendance(uuid, date, text, text) to authenticated;
revoke all on function private.hr_send_checkin_reminders() from public, anon, authenticated;
