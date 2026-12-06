-- =====================================================================
-- HR merge — Phase 1: database foundation (Dec 2026)
-- Brings HRMS (emp.sankalpdesign.com) data model into BMS.
-- Additive only: creates hr_* tables, private.hr_* helpers and RPCs.
-- Does NOT change any existing BMS table.
--
-- Access rules (agreed plan):
--   * Roles: admin, rm, re (BMS profiles.role).
--   * Money data (salary, bank, payroll, khata, expenses) -> admin + the employee themself only.
--     RM never sees payment info of team members.
--   * RM sees attendance / leave of their own REs (rm_re_assignments via private.can_manage_re).
--   * Every HR read except "my own check-in today" needs an HR PIN unlock (5-minute server window).
--   * Salary views are logged; only admin can read the log.
-- =====================================================================

-- ---------- helpers ----------------------------------------------------
create or replace function private.hr_is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles
                 where id = (select auth.uid()) and role = 'admin' and coalesce(is_active, true));
$$;

create or replace function private.hr_is_rm()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles
                 where id = (select auth.uid()) and role = 'rm' and coalesce(is_active, true));
$$;

-- ---------- employees ---------------------------------------------------
create table if not exists public.hr_employees (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,
  employee_code text unique,
  full_name text not null,
  email text,
  phone text,
  designation text,
  department text,
  joining_date date,
  address text,
  photo_drive_file_id text,
  photo_url text,
  documents jsonb not null default '[]'::jsonb,
  status text not null default 'active' check (status in ('active','inactive')),
  legacy_hrms_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hr_employees_profile_idx on public.hr_employees(profile_id);

create or replace function private.hr_my_employee_id()
returns uuid language sql stable security definer set search_path = ''
as $$ select id from public.hr_employees where profile_id = (select auth.uid()) limit 1; $$;

-- admin, or the employee themself
create or replace function private.hr_is_self_or_admin(p_employee_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.hr_is_admin()
      or exists (select 1 from public.hr_employees e
                 where e.id = p_employee_id and e.profile_id = (select auth.uid()));
$$;

-- admin, self, or the RM of this RE (attendance / leave only — never money)
create or replace function private.hr_can_see_people(p_employee_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.hr_is_self_or_admin(p_employee_id)
      or (private.hr_is_rm() and exists (
            select 1 from public.hr_employees e
            where e.id = p_employee_id and e.profile_id is not null
              and private.can_manage_re(e.profile_id)));
$$;

-- ---------- HR PIN ------------------------------------------------------
create table if not exists public.hr_pins (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  pin_hash text,
  must_reset boolean not null default true,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  pin_set_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.hr_pin_reset_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  code_hash text not null,
  kind text not null default 'one_time' check (kind in ('one_time','recovery')),
  expires_at timestamptz,
  used_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists hr_pin_reset_codes_user_idx on public.hr_pin_reset_codes(user_id) where used_at is null;

-- server-side unlock window (5 minutes, extended by activity)
create table if not exists public.hr_unlock_sessions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  unlocked_at timestamptz not null default now()
);

create or replace function private.hr_unlocked()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.hr_unlock_sessions
                 where user_id = (select auth.uid()) and expires_at > now());
$$;

create table if not exists public.hr_access_log (
  id bigint generated always as identity primary key,
  viewer_id uuid references public.profiles(id),
  employee_id uuid references public.hr_employees(id) on delete set null,
  action text not null,            -- salary_view, bank_view, payroll_view, khata_view, pin_unlock, pin_failed, pin_reset_issued ...
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists hr_access_log_created_idx on public.hr_access_log(created_at desc);

-- ---------- money: compensation + bank (direct read blocked; via logged RPC) ----
create table if not exists public.hr_compensation (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  salary_type text not null default 'monthly' check (salary_type in ('monthly','daily')),
  monthly_salary numeric(12,2),
  daily_rate numeric(12,2),
  working_days int,
  paid_leaves_per_month int not null default 4,
  effective_from date not null default current_date,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists hr_compensation_emp_idx on public.hr_compensation(employee_id, effective_from desc);

create table if not exists public.hr_bank_details (
  employee_id uuid primary key references public.hr_employees(id) on delete cascade,
  bank_name text,
  account_number text,
  ifsc text,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

-- ---------- office & attendance settings (effective-dated + audit) --------
create table if not exists public.hr_office_settings (
  id uuid primary key default gen_random_uuid(),
  effective_from date not null,
  office_lat double precision,
  office_lng double precision,
  office_radius_m int not null default 100,
  office_in_time time not null default '09:30',
  office_out_time time not null default '18:30',
  late_after_min int not null default 60,
  half_day_after_min int not null default 90,
  absent_after_min int not null default 151,
  default_paid_leaves_per_month int not null default 4,
  checkin_reminder_after_min int not null default 15,
  selfie_retention_months int not null default 6,
  map_url text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (effective_from)
);

create table if not exists public.hr_settings_audit (
  id bigint generated always as identity primary key,
  table_name text not null,
  row_id text,
  changed_by uuid,
  old_data jsonb,
  new_data jsonb,
  changed_at timestamptz not null default now()
);

create or replace function private.hr_audit_row()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.hr_settings_audit(table_name, row_id, changed_by, old_data, new_data)
  values (tg_table_name,
          coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id',
                   (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'employee_id'),
          (select auth.uid()),
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

drop trigger if exists hr_office_settings_audit on public.hr_office_settings;
create trigger hr_office_settings_audit after insert or update or delete on public.hr_office_settings
  for each row execute function private.hr_audit_row();
drop trigger if exists hr_compensation_audit on public.hr_compensation;
create trigger hr_compensation_audit after insert or update or delete on public.hr_compensation
  for each row execute function private.hr_audit_row();
drop trigger if exists hr_bank_details_audit on public.hr_bank_details;
create trigger hr_bank_details_audit after insert or update or delete on public.hr_bank_details
  for each row execute function private.hr_audit_row();

-- ---------- attendance ----------------------------------------------------
create table if not exists public.hr_attendance (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  date date not null,
  status text not null check (status in ('present','late','half_day','absent','leave','holiday')),
  check_in_at timestamptz,
  attendance_type text,                 -- office / field / admin_entry ...
  is_admin_entry boolean not null default false,
  marked_by uuid references public.profiles(id),
  latitude double precision,
  longitude double precision,
  distance_m double precision,
  location_label text,
  location_address text,
  selfie_drive_file_id text,
  selfie_thumb_url text,
  selfie_fallback_path text,            -- compressed copy in Supabase when Drive was down; moved later
  selfie_deleted_at timestamptz,        -- auto-deleted after retention period; record kept
  under_review boolean not null default false,
  notes text,
  legacy_hrms_id text unique,
  legacy_selfie_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, date)
);
create index if not exists hr_attendance_date_idx on public.hr_attendance(date desc);

-- ---------- leave ----------------------------------------------------------
create table if not exists public.hr_leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  from_date date not null,
  to_date date not null,
  days numeric(4,1) not null,
  leave_type text not null default 'paid',
  reason text,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  check (to_date >= from_date)
);
create index if not exists hr_leave_emp_idx on public.hr_leave_requests(employee_id, from_date desc);

create table if not exists public.hr_holidays (
  id uuid primary key default gen_random_uuid(),
  holiday_date date not null unique,
  title text not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- ---------- payroll / khata / expenses (money) -----------------------------
create table if not exists public.hr_payroll (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  month int not null check (month between 1 and 12),
  year int not null,
  present_days numeric(5,1),
  half_days numeric(5,1),
  absent_days numeric(5,1),
  paid_leave_used numeric(5,1),
  base_salary numeric(12,2),
  incentive numeric(12,2) not null default 0,
  bonus numeric(12,2) not null default 0,
  overtime numeric(12,2) not null default 0,
  deductions numeric(12,2) not null default 0,
  advance numeric(12,2) not null default 0,
  net_salary numeric(12,2),
  status text not null default 'generated' check (status in ('draft','generated','paid')),
  notes text,
  generated_by uuid references public.profiles(id),
  generated_at timestamptz,
  legacy_hrms_id text unique,
  created_at timestamptz not null default now(),
  unique (employee_id, year, month)
);

create table if not exists public.hr_ledger (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  entry_date date not null default current_date,
  entry_type text not null,            -- advance / deduction / incentive / bonus / overtime / salary_paid ...
  category text,
  amount numeric(12,2) not null,
  payment_mode text,
  transfer_ref text,
  paid_for_month int,
  paid_for_year int,
  description text,
  created_by uuid references public.profiles(id),
  legacy_hrms_id text unique,
  created_at timestamptz not null default now()
);
create index if not exists hr_ledger_emp_idx on public.hr_ledger(employee_id, entry_date desc);

create table if not exists public.hr_expenses (
  id uuid primary key default gen_random_uuid(),
  expense_date date not null,
  category text,
  amount numeric(12,2) not null,
  description text,
  paid_by text,
  receipt_drive_file_id text,
  receipt_url text,
  created_by uuid references public.profiles(id),
  legacy_hrms_id text unique,
  created_at timestamptz not null default now()
);

-- ---------- recruitment ----------------------------------------------------
create table if not exists public.hr_job_openings (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  title text not null,
  department text,
  description text,
  responsibilities text,
  eligibility text,
  skills text,
  employment_type text,
  work_type text,
  compensation_type text,
  experience_required text,
  salary_range text,
  location text,
  status text not null default 'open',
  created_by uuid references public.profiles(id),
  legacy_hrms_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hr_job_applications (
  id uuid primary key default gen_random_uuid(),
  application_number text unique,
  job_opening_id uuid references public.hr_job_openings(id) on delete set null,
  name text not null,
  email text,
  phone text,
  experience_years numeric,
  current_company text,
  education text,
  current_address text,
  expected_salary numeric,
  cover_note text,
  cv_drive_file_id text,
  cv_url text,
  photo_drive_file_id text,
  photo_url text,
  latitude double precision,
  longitude double precision,
  location_accuracy numeric,
  status text not null default 'applied',
  interview_date date,
  interview_time time,
  interview_mode text,
  interviewer text,
  interview_feedback text,
  interview_rating int,
  hr_notes text,
  joining_date date,
  last_email_status text,
  last_emailed_kind text,
  last_email_sent_at timestamptz,
  last_email_error text,
  converted_employee_id uuid references public.hr_employees(id) on delete set null,
  converted_at timestamptz,
  legacy_hrms_id text unique,
  applied_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hr_application_status_history (
  id bigint generated always as identity primary key,
  application_id uuid not null references public.hr_job_applications(id) on delete cascade,
  old_status text,
  new_status text,
  note text,
  changed_by uuid references public.profiles(id),
  changed_at timestamptz not null default now()
);

create table if not exists public.hr_application_counters (
  year int primary key,
  last_seq int not null default 0
);

-- ---------- archived HRMS visits (read-only history; new visits live in Schedule) ----
create table if not exists public.hr_legacy_visits (
  id uuid primary key default gen_random_uuid(),
  legacy_hrms_id text unique,
  employee_id uuid references public.hr_employees(id) on delete set null,
  data jsonb not null,
  created_at timestamptz not null default now()
);

-- =====================================================================
-- Row level security
-- =====================================================================
alter table public.hr_employees              enable row level security;
alter table public.hr_pins                   enable row level security;
alter table public.hr_pin_reset_codes        enable row level security;
alter table public.hr_unlock_sessions        enable row level security;
alter table public.hr_access_log             enable row level security;
alter table public.hr_compensation           enable row level security;
alter table public.hr_bank_details           enable row level security;
alter table public.hr_office_settings        enable row level security;
alter table public.hr_settings_audit         enable row level security;
alter table public.hr_attendance             enable row level security;
alter table public.hr_leave_requests         enable row level security;
alter table public.hr_holidays               enable row level security;
alter table public.hr_payroll                enable row level security;
alter table public.hr_ledger                 enable row level security;
alter table public.hr_expenses               enable row level security;
alter table public.hr_job_openings           enable row level security;
alter table public.hr_job_applications       enable row level security;
alter table public.hr_application_status_history enable row level security;
alter table public.hr_application_counters   enable row level security;
alter table public.hr_legacy_visits          enable row level security;

-- PIN / unlock / reset codes / compensation / bank / counters: no direct client access at all
-- (only via security-definer RPCs below). No policies = deny.

-- employees: basic profile (no money columns live here)
drop policy if exists hr_employees_read on public.hr_employees;
create policy hr_employees_read on public.hr_employees for select to authenticated
  using (private.hr_unlocked() and private.hr_can_see_people(id));
drop policy if exists hr_employees_admin_write on public.hr_employees;
create policy hr_employees_admin_write on public.hr_employees for all to authenticated
  using (private.hr_is_admin() and private.hr_unlocked())
  with check (private.hr_is_admin() and private.hr_unlocked());

-- attendance: own row for today is always visible (check-in badge, no PIN);
-- everything else needs PIN + (admin | self | RM of this RE). Writes go through RPCs.
drop policy if exists hr_attendance_read on public.hr_attendance;
create policy hr_attendance_read on public.hr_attendance for select to authenticated
  using (
    (date = (now() at time zone 'Asia/Kolkata')::date and employee_id = private.hr_my_employee_id())
    or (private.hr_unlocked() and private.hr_can_see_people(employee_id))
  );
drop policy if exists hr_attendance_admin_write on public.hr_attendance;
create policy hr_attendance_admin_write on public.hr_attendance for all to authenticated
  using (private.hr_is_admin() and private.hr_unlocked())
  with check (private.hr_is_admin() and private.hr_unlocked());

-- leave: read with PIN (admin | self | RM); employee creates own; decisions via RPC
drop policy if exists hr_leave_read on public.hr_leave_requests;
create policy hr_leave_read on public.hr_leave_requests for select to authenticated
  using (private.hr_unlocked() and private.hr_can_see_people(employee_id));
drop policy if exists hr_leave_insert_own on public.hr_leave_requests;
create policy hr_leave_insert_own on public.hr_leave_requests for insert to authenticated
  with check (private.hr_unlocked() and employee_id = private.hr_my_employee_id()
              and status = 'pending' and decided_by is null);

-- holidays: everyone signed in can read; admin writes
drop policy if exists hr_holidays_read on public.hr_holidays;
create policy hr_holidays_read on public.hr_holidays for select to authenticated using (true);
drop policy if exists hr_holidays_admin on public.hr_holidays;
create policy hr_holidays_admin on public.hr_holidays for all to authenticated
  using (private.hr_is_admin()) with check (private.hr_is_admin());

-- office settings: read by all signed in (needed for check-in radius); admin writes
drop policy if exists hr_office_settings_read on public.hr_office_settings;
create policy hr_office_settings_read on public.hr_office_settings for select to authenticated using (true);
drop policy if exists hr_office_settings_admin on public.hr_office_settings;
create policy hr_office_settings_admin on public.hr_office_settings for all to authenticated
  using (private.hr_is_admin() and private.hr_unlocked())
  with check (private.hr_is_admin() and private.hr_unlocked());

-- audit + access log: admin only
drop policy if exists hr_settings_audit_admin on public.hr_settings_audit;
create policy hr_settings_audit_admin on public.hr_settings_audit for select to authenticated
  using (private.hr_is_admin() and private.hr_unlocked());
drop policy if exists hr_access_log_admin on public.hr_access_log;
create policy hr_access_log_admin on public.hr_access_log for select to authenticated
  using (private.hr_is_admin() and private.hr_unlocked());

-- money tables: admin | self only, PIN required. RM never.
drop policy if exists hr_payroll_read on public.hr_payroll;
create policy hr_payroll_read on public.hr_payroll for select to authenticated
  using (private.hr_unlocked() and private.hr_is_self_or_admin(employee_id));
drop policy if exists hr_payroll_admin on public.hr_payroll;
create policy hr_payroll_admin on public.hr_payroll for all to authenticated
  using (private.hr_is_admin() and private.hr_unlocked())
  with check (private.hr_is_admin() and private.hr_unlocked());

drop policy if exists hr_ledger_read on public.hr_ledger;
create policy hr_ledger_read on public.hr_ledger for select to authenticated
  using (private.hr_unlocked() and private.hr_is_self_or_admin(employee_id));
drop policy if exists hr_ledger_admin on public.hr_ledger;
create policy hr_ledger_admin on public.hr_ledger for all to authenticated
  using (private.hr_is_admin() and private.hr_unlocked())
  with check (private.hr_is_admin() and private.hr_unlocked());

drop policy if exists hr_expenses_admin on public.hr_expenses;
create policy hr_expenses_admin on public.hr_expenses for all to authenticated
  using (private.hr_is_admin() and private.hr_unlocked())
  with check (private.hr_is_admin() and private.hr_unlocked());

-- recruitment: open jobs are public (careers page); applications admin only.
drop policy if exists hr_job_openings_public on public.hr_job_openings;
create policy hr_job_openings_public on public.hr_job_openings for select to anon
  using (status = 'open');
drop policy if exists hr_job_openings_read on public.hr_job_openings;
create policy hr_job_openings_read on public.hr_job_openings for select to authenticated
  using (status = 'open' or private.hr_is_admin());
drop policy if exists hr_job_openings_admin on public.hr_job_openings;
create policy hr_job_openings_admin on public.hr_job_openings for all to authenticated
  using (private.hr_is_admin() and private.hr_unlocked())
  with check (private.hr_is_admin() and private.hr_unlocked());
drop policy if exists hr_job_applications_admin on public.hr_job_applications;
create policy hr_job_applications_admin on public.hr_job_applications for all to authenticated
  using (private.hr_is_admin() and private.hr_unlocked())
  with check (private.hr_is_admin() and private.hr_unlocked());
drop policy if exists hr_app_history_admin on public.hr_application_status_history;
create policy hr_app_history_admin on public.hr_application_status_history for all to authenticated
  using (private.hr_is_admin() and private.hr_unlocked())
  with check (private.hr_is_admin() and private.hr_unlocked());

drop policy if exists hr_legacy_visits_read on public.hr_legacy_visits;
create policy hr_legacy_visits_read on public.hr_legacy_visits for select to authenticated
  using (private.hr_unlocked() and (employee_id is null and private.hr_is_admin()
         or employee_id is not null and private.hr_can_see_people(employee_id)));

-- =====================================================================
-- RPCs — PIN
-- =====================================================================
-- status for the lock screen
create or replace function public.hr_pin_status()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'has_pin', coalesce(p.pin_hash is not null, false),
    'must_reset', coalesce(p.must_reset, true),
    'locked_until', p.locked_until,
    'unlocked_until', (select s.expires_at from public.hr_unlock_sessions s
                       where s.user_id = (select auth.uid()) and s.expires_at > now()))
  from (select 1) x
  left join public.hr_pins p on p.user_id = (select auth.uid());
$$;

-- unlock for 5 minutes
create or replace function public.hr_unlock(p_pin text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); r public.hr_pins;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  select * into r from public.hr_pins where user_id = v_uid for update;
  if r.user_id is null or r.pin_hash is null or r.must_reset then
    return jsonb_build_object('ok', false, 'reason', 'set_pin_required');
  end if;
  if r.locked_until is not null and r.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'locked_until', r.locked_until);
  end if;
  if extensions.crypt(p_pin, r.pin_hash) <> r.pin_hash then
    update public.hr_pins set failed_attempts = failed_attempts + 1,
      locked_until = case when failed_attempts + 1 >= 5 then now() + interval '15 minutes' end,
      updated_at = now() where user_id = v_uid;
    insert into public.hr_access_log(viewer_id, action) values (v_uid, 'pin_failed');
    return jsonb_build_object('ok', false, 'reason',
      case when r.failed_attempts + 1 >= 5 then 'locked' else 'wrong_pin' end,
      'attempts_left', greatest(0, 4 - r.failed_attempts));
  end if;
  update public.hr_pins set failed_attempts = 0, locked_until = null, updated_at = now() where user_id = v_uid;
  insert into public.hr_unlock_sessions(user_id, expires_at, unlocked_at)
    values (v_uid, now() + interval '5 minutes', now())
    on conflict (user_id) do update set expires_at = excluded.expires_at, unlocked_at = excluded.unlocked_at;
  insert into public.hr_access_log(viewer_id, action) values (v_uid, 'pin_unlock');
  return jsonb_build_object('ok', true, 'unlocked_until', now() + interval '5 minutes');
end $$;

-- activity inside the HR section keeps the window open (max 5 min from last activity)
create or replace function public.hr_touch()
returns timestamptz language sql security definer set search_path = ''
as $$
  update public.hr_unlock_sessions set expires_at = now() + interval '5 minutes'
  where user_id = (select auth.uid()) and expires_at > now()
  returning expires_at;
$$;

create or replace function public.hr_lock()
returns void language sql security definer set search_path = ''
as $$ delete from public.hr_unlock_sessions where user_id = (select auth.uid()); $$;

-- set a new PIN using a one-time / recovery code (first time or after reset)
create or replace function public.hr_set_pin_with_code(p_code text, p_new_pin text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_code public.hr_pin_reset_codes;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if p_new_pin !~ '^[0-9]{6}$' then return jsonb_build_object('ok', false, 'reason', 'pin_must_be_6_digits'); end if;
  if p_new_pin in ('000000','111111','222222','333333','444444','555555','666666','777777','888888','999999','123456','654321') then
    return jsonb_build_object('ok', false, 'reason', 'pin_too_simple');
  end if;
  select * into v_code from public.hr_pin_reset_codes c
   where c.user_id = v_uid and c.used_at is null
     and (c.expires_at is null or c.expires_at > now())
     and extensions.crypt(upper(p_code), c.code_hash) = c.code_hash
   limit 1;
  if v_code.id is null then
    insert into public.hr_access_log(viewer_id, action) values (v_uid, 'pin_code_failed');
    return jsonb_build_object('ok', false, 'reason', 'invalid_code');
  end if;
  update public.hr_pin_reset_codes set used_at = now() where id = v_code.id;
  insert into public.hr_pins(user_id, pin_hash, must_reset, failed_attempts, locked_until, pin_set_at, updated_at)
    values (v_uid, extensions.crypt(p_new_pin, extensions.gen_salt('bf', 8)), false, 0, null, now(), now())
    on conflict (user_id) do update set pin_hash = excluded.pin_hash, must_reset = false,
      failed_attempts = 0, locked_until = null, pin_set_at = now(), updated_at = now();
  insert into public.hr_access_log(viewer_id, action, detail) values (v_uid, 'pin_set', v_code.kind);
  return jsonb_build_object('ok', true);
end $$;

-- change PIN with the current PIN
create or replace function public.hr_change_pin(p_old_pin text, p_new_pin text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); r public.hr_pins;
begin
  if p_new_pin !~ '^[0-9]{6}$' then return jsonb_build_object('ok', false, 'reason', 'pin_must_be_6_digits'); end if;
  select * into r from public.hr_pins where user_id = v_uid;
  if r.pin_hash is null or extensions.crypt(p_old_pin, r.pin_hash) <> r.pin_hash then
    return jsonb_build_object('ok', false, 'reason', 'wrong_pin');
  end if;
  update public.hr_pins set pin_hash = extensions.crypt(p_new_pin, extensions.gen_salt('bf', 8)),
    pin_set_at = now(), updated_at = now() where user_id = v_uid;
  return jsonb_build_object('ok', true);
end $$;

-- admin issues an 8-character one-time code (24 h) for a user; old PIN is cleared
create or replace function public.hr_admin_issue_pin_code(p_user_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_code text; v_alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; i int;
begin
  if not private.hr_is_admin() then raise exception 'admin only'; end if;
  if p_user_id = (select auth.uid()) then raise exception 'use your recovery codes for your own PIN'; end if;
  v_code := '';
  for i in 1..8 loop
    v_code := v_code || substr(v_alpha, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % length(v_alpha)), 1);
  end loop;
  update public.hr_pin_reset_codes set used_at = now() where user_id = p_user_id and used_at is null and kind = 'one_time';
  insert into public.hr_pin_reset_codes(user_id, code_hash, kind, expires_at, created_by)
    values (p_user_id, extensions.crypt(v_code, extensions.gen_salt('bf', 8)), 'one_time', now() + interval '24 hours', (select auth.uid()));
  insert into public.hr_pins(user_id, pin_hash, must_reset) values (p_user_id, null, true)
    on conflict (user_id) do update set pin_hash = null, must_reset = true, failed_attempts = 0, locked_until = null, updated_at = now();
  delete from public.hr_unlock_sessions where user_id = p_user_id;
  insert into public.hr_access_log(viewer_id, action, detail) values ((select auth.uid()), 'pin_reset_issued', p_user_id::text);
  return v_code;
end $$;

-- admin generates 8 recovery codes for their own account (replaces older unused ones)
create or replace function public.hr_admin_generate_recovery_codes()
returns text[] language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_codes text[] := '{}'; v_code text;
        v_alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; i int; j int;
begin
  if not private.hr_is_admin() then raise exception 'admin only'; end if;
  -- first-time generation is allowed; regenerating needs an unlocked session
  if exists (select 1 from public.hr_pin_reset_codes where user_id = v_uid and kind = 'recovery')
     and not private.hr_unlocked() then
    raise exception 'unlock HR with your PIN first';
  end if;
  update public.hr_pin_reset_codes set used_at = now() where user_id = v_uid and kind = 'recovery' and used_at is null;
  for j in 1..8 loop
    v_code := '';
    for i in 1..8 loop
      v_code := v_code || substr(v_alpha, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % length(v_alpha)), 1);
    end loop;
    v_codes := v_codes || v_code;
    insert into public.hr_pin_reset_codes(user_id, code_hash, kind, expires_at, created_by)
      values (v_uid, extensions.crypt(v_code, extensions.gen_salt('bf', 8)), 'recovery', null, v_uid);
  end loop;
  insert into public.hr_access_log(viewer_id, action) values (v_uid, 'recovery_codes_generated');
  return v_codes;
end $$;

-- =====================================================================
-- RPCs — money reads (logged)
-- =====================================================================
create or replace function public.hr_get_compensation(p_employee_id uuid)
returns setof public.hr_compensation language plpgsql security definer set search_path = ''
as $$
begin
  if not (private.hr_unlocked() and private.hr_is_self_or_admin(p_employee_id)) then
    raise exception 'not allowed';
  end if;
  insert into public.hr_access_log(viewer_id, employee_id, action) values ((select auth.uid()), p_employee_id, 'salary_view');
  return query select * from public.hr_compensation where employee_id = p_employee_id order by effective_from desc;
end $$;

create or replace function public.hr_get_bank_details(p_employee_id uuid)
returns setof public.hr_bank_details language plpgsql security definer set search_path = ''
as $$
begin
  if not (private.hr_unlocked() and private.hr_is_self_or_admin(p_employee_id)) then
    raise exception 'not allowed';
  end if;
  insert into public.hr_access_log(viewer_id, employee_id, action) values ((select auth.uid()), p_employee_id, 'bank_view');
  return query select * from public.hr_bank_details where employee_id = p_employee_id;
end $$;

create or replace function public.hr_admin_set_compensation(
  p_employee_id uuid, p_salary_type text, p_monthly_salary numeric, p_daily_rate numeric,
  p_paid_leaves int, p_effective_from date, p_working_days int default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not (private.hr_is_admin() and private.hr_unlocked()) then raise exception 'admin only'; end if;
  insert into public.hr_compensation(employee_id, salary_type, monthly_salary, daily_rate, working_days,
                                     paid_leaves_per_month, effective_from, created_by)
  values (p_employee_id, p_salary_type, p_monthly_salary, p_daily_rate, p_working_days,
          coalesce(p_paid_leaves, 4), coalesce(p_effective_from, current_date), (select auth.uid()))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.hr_admin_set_bank_details(p_employee_id uuid, p_bank_name text, p_account text, p_ifsc text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not (private.hr_is_admin() and private.hr_unlocked()) then raise exception 'admin only'; end if;
  insert into public.hr_bank_details(employee_id, bank_name, account_number, ifsc, updated_by, updated_at)
  values (p_employee_id, p_bank_name, p_account, upper(p_ifsc), (select auth.uid()), now())
  on conflict (employee_id) do update set bank_name = excluded.bank_name, account_number = excluded.account_number,
    ifsc = excluded.ifsc, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- =====================================================================
-- RPCs — leave decision (admin, or RM for own team)
-- =====================================================================
create or replace function public.hr_decide_leave(p_leave_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_emp uuid; v_profile uuid;
begin
  select l.employee_id, e.profile_id into v_emp, v_profile
  from public.hr_leave_requests l join public.hr_employees e on e.id = l.employee_id
  where l.id = p_leave_id and l.status = 'pending';
  if v_emp is null then raise exception 'leave request not found or already decided'; end if;
  if not private.hr_unlocked() then raise exception 'unlock HR with your PIN first'; end if;
  if v_profile = (select auth.uid()) then raise exception 'you cannot decide your own leave'; end if;
  if not (private.hr_is_admin() or (private.hr_is_rm() and v_profile is not null and private.can_manage_re(v_profile))) then
    raise exception 'not allowed';
  end if;
  update public.hr_leave_requests
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = (select auth.uid()), decided_at = now(), decision_note = p_note
   where id = p_leave_id;
end $$;

-- =====================================================================
-- Grants
-- =====================================================================
revoke all on function public.hr_pin_status() from public, anon;
revoke all on function public.hr_unlock(text) from public, anon;
revoke all on function public.hr_touch() from public, anon;
revoke all on function public.hr_lock() from public, anon;
revoke all on function public.hr_set_pin_with_code(text, text) from public, anon;
revoke all on function public.hr_change_pin(text, text) from public, anon;
revoke all on function public.hr_admin_issue_pin_code(uuid) from public, anon;
revoke all on function public.hr_admin_generate_recovery_codes() from public, anon;
revoke all on function public.hr_get_compensation(uuid) from public, anon;
revoke all on function public.hr_get_bank_details(uuid) from public, anon;
revoke all on function public.hr_admin_set_compensation(uuid, text, numeric, numeric, int, date, int) from public, anon;
revoke all on function public.hr_admin_set_bank_details(uuid, text, text, text) from public, anon;
revoke all on function public.hr_decide_leave(uuid, boolean, text) from public, anon;
grant execute on function public.hr_pin_status(), public.hr_unlock(text), public.hr_touch(), public.hr_lock(),
  public.hr_set_pin_with_code(text, text), public.hr_change_pin(text, text),
  public.hr_admin_issue_pin_code(uuid), public.hr_admin_generate_recovery_codes(),
  public.hr_get_compensation(uuid), public.hr_get_bank_details(uuid),
  public.hr_admin_set_compensation(uuid, text, numeric, numeric, int, date, int),
  public.hr_admin_set_bank_details(uuid, text, text, text),
  public.hr_decide_leave(uuid, boolean, text) to authenticated;

-- private helpers: callable by policies only
revoke all on function private.hr_is_admin(), private.hr_is_rm(), private.hr_my_employee_id(),
  private.hr_is_self_or_admin(uuid), private.hr_can_see_people(uuid), private.hr_unlocked() from public, anon;
grant execute on function private.hr_is_admin(), private.hr_is_rm(), private.hr_my_employee_id(),
  private.hr_is_self_or_admin(uuid), private.hr_can_see_people(uuid), private.hr_unlocked() to authenticated;
