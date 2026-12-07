-- hr-drive: HR files in Google Drive (check-in selfies, CVs, old HRMS visit files). Owner approved 8 Dec 2026.
create table if not exists private.hr_drive_config (id int primary key default 1 check (id = 1), internal_key text not null);
insert into private.hr_drive_config(id, internal_key) values (1, '<generated at deploy time; stored only in the database>') on conflict (id) do update set internal_key = excluded.internal_key;

insert into public.hr_switches(key, enabled) values ('selfie_retention', false) on conflict (key) do nothing;

alter table public.hr_job_applications add column if not exists cv_file_name text;

-- Copies of old HRMS visit files (photos + selfie) in Drive.
create table if not exists private.hr_legacy_visit_files (
  legacy_hrms_id text not null,
  kind text not null check (kind in ('photo','selfie')),
  idx int not null,
  source_url text not null,
  drive_file_id text,
  bms_file_id uuid,
  error text,
  copied_at timestamptz,
  primary key (legacy_hrms_id, kind, idx)
);

-- Who may open which file (called by hr-drive with the caller's own login).
create or replace function public.hr_can_open_attendance(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hr_attendance a where a.id = p_id and (
    a.employee_id = private.hr_my_employee_id() or (private.hr_unlocked() and private.hr_can_see_people(a.employee_id))));
$$;
create or replace function public.hr_can_open_cv(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.hr_is_admin() and private.hr_unlocked() and exists (select 1 from public.hr_job_applications where id = p_id);
$$;
create or replace function public.can_open_old_visit(p_legacy_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.old_field_visits() v where v.id = p_legacy_id);
$$;
revoke all on function public.hr_can_open_attendance(uuid), public.hr_can_open_cv(uuid), public.can_open_old_visit(text) from public, anon;
grant execute on function public.hr_can_open_attendance(uuid), public.hr_can_open_cv(uuid), public.can_open_old_visit(text) to authenticated;

-- Nightly at 01:30 IST: move new check-in selfies and CVs from Supabase storage to Drive (+ 6-month rule when switched on).
create or replace function private.hr_drive_sweep() returns bigint language sql security definer set search_path = '' as $$
  select net.http_post(url := 'https://tbfzxmbvzpszjldupycy.supabase.co/functions/v1/hr-drive',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hr-drive-key', (select internal_key from private.hr_drive_config where id = 1)),
    body := '{"action":"sweep"}'::jsonb, timeout_milliseconds := 120000);
$$;
revoke all on function private.hr_drive_sweep() from public, anon, authenticated;
select cron.schedule('hr-drive-sweep', '0 20 * * *', $c$select private.hr_drive_sweep()$c$)
where not exists (select 1 from cron.job where jobname = 'hr-drive-sweep');
