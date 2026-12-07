-- Field Visits & Meetings — data foundation (HR merge, phase 3).
-- Additive: one new column on schedules (category, filled automatically), visit check-in columns,
-- two new purposes, visit reports, snag list, and a link from visit to its Drive files.

-- ---------- new purposes ----------
alter table public.schedules drop constraint if exists schedules_meeting_type_check;
alter table public.schedules add constraint schedules_meeting_type_check check (meeting_type = any (array[
  'site_visit','customer_home','office_meeting','measurement_visit','project_review','material_discussion','video_meeting',
  'design_presentation','estimate_discussion','phone_discussion','whatsapp_discussion','follow_up','other',
  'material_check','handover_snag']));

-- ---------- category: lead_visit / project_visit / meeting / call ----------
alter table public.schedules add column if not exists category text;
create or replace function private.schedule_category(p_type text, p_customer uuid, p_project uuid)
returns text language sql immutable
as $$
  select case
    when p_type in ('phone_discussion','whatsapp_discussion') then 'call'
    when p_type in ('project_review','material_check','handover_snag') then 'project_visit'
    when p_type in ('site_visit','measurement_visit') then case when p_customer is not null or p_project is not null then 'project_visit' else 'lead_visit' end
    else 'meeting' end;
$$;
create or replace function private.set_schedule_category()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.category := private.schedule_category(new.meeting_type, new.customer_id, new.project_id);
  return new;
end $$;
drop trigger if exists trg_schedules_category on public.schedules;
create trigger trg_schedules_category before insert or update of meeting_type, customer_id, project_id on public.schedules
  for each row execute function private.set_schedule_category();
alter table public.schedules disable trigger trg_schedules_updated_at;
update public.schedules set category = private.schedule_category(meeting_type, customer_id, project_id) where category is distinct from private.schedule_category(meeting_type, customer_id, project_id);
alter table public.schedules enable trigger trg_schedules_updated_at;
create index if not exists schedules_category_start_idx on public.schedules(category, start_at) where deleted_at is null;

-- ---------- visit check-in (selfie + GPS at the site) ----------
alter table public.schedules
  add column if not exists visit_started_at timestamptz,
  add column if not exists visit_started_by uuid references public.profiles(id),
  add column if not exists visit_lat double precision,
  add column if not exists visit_lng double precision,
  add column if not exists visit_accuracy_m double precision,
  add column if not exists visit_distance_m double precision,
  add column if not exists is_unplanned boolean not null default false;

-- files that belong to a visit (they live in the lead/customer Drive folder; this says which visit they came from)
create table if not exists public.schedule_visit_files (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedules(id) on delete cascade,
  bms_file_id uuid not null references public.bms_files(id) on delete cascade,
  kind text not null check (kind in ('selfie','site_photo','floor_plan','measurement','before','after','snag','other')),
  snag_id uuid,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  unique (schedule_id, bms_file_id)
);
create index if not exists schedule_visit_files_sched_idx on public.schedule_visit_files(schedule_id);

-- one report per visit; draft until submitted
create table if not exists public.schedule_visit_reports (
  schedule_id uuid primary key references public.schedules(id) on delete cascade,
  kind text not null check (kind in ('lead_visit','project_visit')),
  data jsonb not null default '{}'::jsonb,   -- lead: rooms[], budget, measurement, requirement, notes | project: progress_pct, stage, checked, material_needed, workers, notes
  next_visit_date date,
  status text not null default 'draft' check (status in ('draft','submitted')),
  submitted_at timestamptz,
  updated_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- project visit snag list
create table if not exists public.schedule_snags (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedules(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  title text not null,
  owner_text text,              -- who fixes it (vendor / mistri / team)
  due_date date,
  status text not null default 'open' check (status in ('open','fixed')),
  fixed_at timestamptz,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists schedule_snags_project_idx on public.schedule_snags(project_id, status);

alter table public.schedule_visit_files enable row level security;
alter table public.schedule_visit_reports enable row level security;
alter table public.schedule_snags enable row level security;
drop policy if exists svf_all on public.schedule_visit_files;
create policy svf_all on public.schedule_visit_files for all to authenticated
  using (private.can_access_schedule(schedule_id)) with check (private.can_access_schedule(schedule_id));
drop policy if exists svr_all on public.schedule_visit_reports;
create policy svr_all on public.schedule_visit_reports for all to authenticated
  using (private.can_access_schedule(schedule_id)) with check (private.can_access_schedule(schedule_id));
drop policy if exists snags_all on public.schedule_snags;
create policy snags_all on public.schedule_snags for all to authenticated
  using (private.can_access_schedule(schedule_id)) with check (private.can_access_schedule(schedule_id));

-- attendance row created by a site visit points back at it
alter table public.hr_attendance add column if not exists schedule_id uuid references public.schedules(id) on delete set null;

-- ---------- start a visit: selfie + GPS; counts as field attendance if not checked in today ----------
create or replace function public.start_visit(p_schedule_id uuid, p_lat double precision, p_lng double precision, p_accuracy double precision, p_selfie_file_id uuid)
returns public.schedules language plpgsql security definer set search_path = ''
as $$
declare
  s public.schedules; v_dist double precision; v_emp uuid; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  o public.hr_office_settings; v_min numeric; v_status text;
begin
  if not private.can_access_schedule(p_schedule_id) then raise exception 'You can''t open this visit.'; end if;
  select * into s from public.schedules where id = p_schedule_id and deleted_at is null for update;
  if s.id is null then raise exception 'Visit not found.'; end if;
  if s.category not in ('lead_visit','project_visit') then raise exception 'Only site visits are started with a selfie.'; end if;
  if s.visit_started_at is not null then raise exception 'This visit has already been started.'; end if;
  if s.status in ('completed','customer_cancelled','team_cancelled','customer_no_show') then raise exception 'This visit is closed.'; end if;
  if p_selfie_file_id is null or not exists (select 1 from public.bms_files f where f.id = p_selfie_file_id and f.uploaded_by = (select auth.uid()) and f.deleted_at is null) then
    raise exception 'Selfie missing. Take the selfie again.';
  end if;
  if p_lat is not null and s.location_lat is not null and s.location_lng is not null then
    v_dist := round(2 * 6371000 * asin(sqrt(power(sin(radians(p_lat - s.location_lat::float8) / 2), 2)
              + cos(radians(s.location_lat::float8)) * cos(radians(p_lat)) * power(sin(radians(p_lng - s.location_lng::float8) / 2), 2))));
  end if;
  update public.schedules set status = 'in_progress', visit_started_at = now(), visit_started_by = (select auth.uid()),
    visit_lat = p_lat, visit_lng = p_lng, visit_accuracy_m = p_accuracy, visit_distance_m = v_dist,
    updated_by = (select auth.uid()), updated_at = now()
  where id = p_schedule_id returning * into s;
  insert into public.schedule_visit_files(schedule_id, bms_file_id, kind) values (p_schedule_id, p_selfie_file_id, 'selfie')
    on conflict (schedule_id, bms_file_id) do nothing;

  -- field attendance: only if this person has not checked in today
  v_emp := private.hr_my_employee_id();
  if v_emp is not null and not exists (select 1 from public.hr_attendance where employee_id = v_emp and date = v_today) then
    o := private.hr_settings_on(v_today);
    v_min := extract(epoch from ((now() at time zone 'Asia/Kolkata') - (v_today + coalesce(o.office_in_time, time '09:30')))) / 60;
    v_status := case when v_min < coalesce(o.late_after_min, 60) then 'present' when v_min < coalesce(o.half_day_after_min, 90) then 'late'
                     when v_min < coalesce(o.absent_after_min, 151) then 'half_day' else 'absent' end;
    insert into public.hr_attendance(employee_id, date, status, check_in_at, attendance_type, latitude, longitude, distance_m,
      location_label, schedule_id, under_review, notes)
    values (v_emp, v_today, v_status, now(), 'field', p_lat, p_lng, v_dist, 'Site visit — ' || coalesce(s.title, 'visit'), p_schedule_id,
      (p_lat is null or v_status = 'absent'), 'Checked in by starting a site visit')
    on conflict (employee_id, date) do nothing;
  end if;
  return s;
end $$;

-- ---------- link an uploaded Drive file to a visit ----------
create or replace function public.link_visit_file(p_schedule_id uuid, p_bms_file_id uuid, p_kind text, p_snag_id uuid default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.can_access_schedule(p_schedule_id) then raise exception 'You can''t open this visit.'; end if;
  if not exists (select 1 from public.bms_files where id = p_bms_file_id and uploaded_by = (select auth.uid())) then raise exception 'File not found.'; end if;
  insert into public.schedule_visit_files(schedule_id, bms_file_id, kind, snag_id) values (p_schedule_id, p_bms_file_id, p_kind, p_snag_id)
    on conflict (schedule_id, bms_file_id) do update set kind = excluded.kind, snag_id = excluded.snag_id;
end $$;

-- ---------- submit the report: closes the visit ----------
create or replace function public.submit_visit_report(p_schedule_id uuid, p_outcome text, p_next_action text, p_next_action_date date, p_lead_stage_after text default null)
returns public.schedules language plpgsql security definer set search_path = ''
as $$
declare s public.schedules;
begin
  if not private.can_access_schedule(p_schedule_id) then raise exception 'You can''t open this visit.'; end if;
  if not exists (select 1 from public.schedule_visit_reports where schedule_id = p_schedule_id) then raise exception 'Fill in the report first.'; end if;
  update public.schedule_visit_reports set status = 'submitted', submitted_at = now(), updated_by = (select auth.uid()), updated_at = now()
   where schedule_id = p_schedule_id;
  update public.schedules set status = 'completed', completed_at = coalesce(completed_at, now()), outcome = nullif(trim(p_outcome), ''),
    next_action = nullif(trim(p_next_action), ''), next_action_date = p_next_action_date,
    lead_stage_after = nullif(p_lead_stage_after, ''), updated_by = (select auth.uid()), updated_at = now()
  where id = p_schedule_id returning * into s;
  return s;
end $$;

revoke all on function public.start_visit(uuid, double precision, double precision, double precision, uuid) from public, anon;
revoke all on function public.link_visit_file(uuid, uuid, text, uuid) from public, anon;
revoke all on function public.submit_visit_report(uuid, text, text, date, text) from public, anon;
grant execute on function public.start_visit(uuid, double precision, double precision, double precision, uuid),
  public.link_visit_file(uuid, uuid, text, uuid), public.submit_visit_report(uuid, text, text, date, text) to authenticated;
