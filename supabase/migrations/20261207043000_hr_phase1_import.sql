-- HR merge — Phase 1b: repeatable import from an HRMS export payload (private.hr_import_staging).
-- Upserts on legacy_hrms_id, so it can be re-run for the final cutover copy.

alter table public.hr_attendance drop constraint if exists hr_attendance_status_check;
alter table public.hr_attendance add constraint hr_attendance_status_check
  check (status in ('present','late','half_day','absent','leave','paid_leave','holiday'));

create or replace function private.hr_import_from_staging(p_staging_id bigint)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare p jsonb; r jsonb := '{}'::jsonb; n int;
begin
  select payload into p from private.hr_import_staging where id = p_staging_id;
  if p is null then raise exception 'staging row % not found', p_staging_id; end if;

  -- employees -> matched to BMS profiles by email, then by name
  insert into public.hr_employees(profile_id, employee_code, full_name, email, phone, designation, department,
    joining_date, address, photo_url, documents, status, legacy_hrms_id, created_at, updated_at)
  select (select pr.id from public.profiles pr
           where lower(pr.email) = lower(e->>'email')
              or upper(trim(pr.full_name)) = upper(trim(e->>'name'))
           order by (lower(pr.email) = lower(e->>'email')) desc limit 1),
         nullif(e->>'employee_code',''), e->>'name', lower(e->>'email'), e->>'phone', e->>'designation', e->>'department',
         (e->>'joining_date')::date, e->>'address', e->>'photo_url', coalesce(e->'documents','[]'::jsonb),
         case when e->>'status' = 'inactive' then 'inactive' else 'active' end,
         e->>'id', coalesce((e->>'created_at')::timestamptz, now()), coalesce((e->>'updated_at')::timestamptz, now())
  from jsonb_array_elements(p->'employees') e
  on conflict (legacy_hrms_id) do update set
    profile_id = coalesce(public.hr_employees.profile_id, excluded.profile_id),
    employee_code = excluded.employee_code, full_name = excluded.full_name, email = excluded.email,
    phone = excluded.phone, designation = excluded.designation, department = excluded.department,
    joining_date = excluded.joining_date, address = excluded.address, photo_url = excluded.photo_url,
    documents = excluded.documents, status = excluded.status, updated_at = excluded.updated_at;
  get diagnostics n = row_count; r := r || jsonb_build_object('employees', n);

  -- compensation (one row per employee, effective from joining date or 2020-01-01)
  delete from public.hr_compensation c using public.hr_employees he
   where c.employee_id = he.id and he.legacy_hrms_id is not null and c.created_by is null;
  insert into public.hr_compensation(employee_id, salary_type, monthly_salary, daily_rate, working_days,
                                     paid_leaves_per_month, effective_from)
  select he.id, coalesce(nullif(e->>'salary_type',''), 'monthly'), (e->>'monthly_salary')::numeric,
         (e->>'daily_rate')::numeric, (e->>'working_days')::int, coalesce((e->>'paid_leaves_per_month')::int, 4),
         coalesce((e->>'joining_date')::date, date '2020-01-01')
  from jsonb_array_elements(p->'employees') e join public.hr_employees he on he.legacy_hrms_id = e->>'id';
  get diagnostics n = row_count; r := r || jsonb_build_object('compensation', n);

  -- bank
  insert into public.hr_bank_details(employee_id, bank_name, account_number, ifsc)
  select he.id, nullif(e->>'bank_name',''), nullif(e->>'bank_account',''), upper(nullif(e->>'bank_ifsc',''))
  from jsonb_array_elements(p->'employees') e join public.hr_employees he on he.legacy_hrms_id = e->>'id'
  where coalesce(e->>'bank_account', e->>'bank_name', e->>'bank_ifsc') is not null
  on conflict (employee_id) do update set bank_name = excluded.bank_name,
    account_number = excluded.account_number, ifsc = excluded.ifsc, updated_at = now();
  get diagnostics n = row_count; r := r || jsonb_build_object('bank', n);

  -- office settings (effective from 2020-01-01 for the imported baseline)
  insert into public.hr_office_settings(effective_from, office_lat, office_lng, office_radius_m, office_in_time,
    office_out_time, late_after_min, half_day_after_min, absent_after_min, map_url)
  select date '2020-01-01', (s->>'office_lat')::float8, (s->>'office_lng')::float8,
         coalesce((s->>'office_radius_m')::int, 100), coalesce((s->>'office_in_time')::time, '09:30'),
         coalesce((s->>'office_out_time')::time, '18:30'), coalesce((s->>'late_after_min')::int, 60),
         coalesce((s->>'half_day_after_min')::int, 90), coalesce((s->>'absent_after_min')::int, 151), s->>'map_url'
  from jsonb_array_elements(p->'company_settings') s limit 1
  on conflict (effective_from) do update set office_lat = excluded.office_lat, office_lng = excluded.office_lng,
    office_radius_m = excluded.office_radius_m, office_in_time = excluded.office_in_time,
    office_out_time = excluded.office_out_time, late_after_min = excluded.late_after_min,
    half_day_after_min = excluded.half_day_after_min, absent_after_min = excluded.absent_after_min,
    map_url = excluded.map_url;

  -- attendance
  insert into public.hr_attendance(employee_id, date, status, check_in_at, attendance_type, is_admin_entry, marked_by,
    latitude, longitude, distance_m, location_label, location_address, under_review, notes,
    legacy_hrms_id, legacy_selfie_url, created_at, updated_at)
  select he.id, (a->>'date')::date, a->>'status', (a->>'check_in_time')::timestamptz, a->>'attendance_type',
         coalesce(a->>'marked_by','') <> '' and a->>'marked_by' <> a->>'employee_id',
         (select me.profile_id from public.hr_employees me where me.legacy_hrms_id = a->>'marked_by'),
         (a->>'latitude')::float8, (a->>'longitude')::float8, (a->>'distance_m')::float8,
         a->>'location_label', a->>'location_address', coalesce((a->>'under_review')::boolean, false), a->>'notes',
         a->>'id', nullif(a->>'selfie_url',''),
         coalesce((a->>'created_at')::timestamptz, now()), coalesce((a->>'updated_at')::timestamptz, now())
  from jsonb_array_elements(p->'attendance') a join public.hr_employees he on he.legacy_hrms_id = a->>'employee_id'
  on conflict (legacy_hrms_id) do update set status = excluded.status, check_in_at = excluded.check_in_at,
    attendance_type = excluded.attendance_type, is_admin_entry = excluded.is_admin_entry, marked_by = excluded.marked_by,
    latitude = excluded.latitude, longitude = excluded.longitude, distance_m = excluded.distance_m,
    location_label = excluded.location_label, location_address = excluded.location_address,
    under_review = excluded.under_review, notes = excluded.notes, legacy_selfie_url = excluded.legacy_selfie_url,
    updated_at = excluded.updated_at;
  get diagnostics n = row_count; r := r || jsonb_build_object('attendance', n);

  -- payroll
  insert into public.hr_payroll(employee_id, month, year, present_days, half_days, absent_days, base_salary,
    incentive, bonus, overtime, deductions, net_salary, status, notes, generated_at, legacy_hrms_id, created_at)
  select he.id, (x->>'month')::int, (x->>'year')::int, (x->>'present_days')::numeric, (x->>'half_days')::numeric,
         (x->>'absent_days')::numeric, (x->>'base_salary')::numeric, coalesce((x->>'incentive')::numeric,0),
         coalesce((x->>'bonus')::numeric,0), coalesce((x->>'overtime')::numeric,0), coalesce((x->>'deductions')::numeric,0),
         (x->>'net_salary')::numeric, 'generated', x->>'notes', (x->>'generated_at')::timestamptz, x->>'id',
         coalesce((x->>'created_at')::timestamptz, now())
  from jsonb_array_elements(p->'payroll') x join public.hr_employees he on he.legacy_hrms_id = x->>'employee_id'
  on conflict (legacy_hrms_id) do update set present_days = excluded.present_days, half_days = excluded.half_days,
    absent_days = excluded.absent_days, base_salary = excluded.base_salary, incentive = excluded.incentive,
    bonus = excluded.bonus, overtime = excluded.overtime, deductions = excluded.deductions,
    net_salary = excluded.net_salary, notes = excluded.notes, generated_at = excluded.generated_at;
  get diagnostics n = row_count; r := r || jsonb_build_object('payroll', n);

  -- ledger (khata)
  insert into public.hr_ledger(employee_id, entry_date, entry_type, category, amount, payment_mode, transfer_ref,
    paid_for_month, paid_for_year, description, created_by, legacy_hrms_id, created_at)
  select he.id, coalesce((x->>'entry_date')::date, current_date), x->>'entry_type', x->>'category',
         (x->>'amount')::numeric, x->>'payment_mode', x->>'transfer_ref', (x->>'paid_for_month')::int,
         (x->>'paid_for_year')::int, x->>'description',
         (select me.profile_id from public.hr_employees me where me.legacy_hrms_id = x->>'created_by'),
         x->>'id', coalesce((x->>'created_at')::timestamptz, now())
  from jsonb_array_elements(p->'ledger') x join public.hr_employees he on he.legacy_hrms_id = x->>'employee_id'
  on conflict (legacy_hrms_id) do update set entry_date = excluded.entry_date, entry_type = excluded.entry_type,
    category = excluded.category, amount = excluded.amount, payment_mode = excluded.payment_mode,
    transfer_ref = excluded.transfer_ref, paid_for_month = excluded.paid_for_month,
    paid_for_year = excluded.paid_for_year, description = excluded.description;
  get diagnostics n = row_count; r := r || jsonb_build_object('ledger', n);

  -- expenses
  insert into public.hr_expenses(expense_date, category, amount, description, paid_by, receipt_url, legacy_hrms_id, created_at)
  select (x->>'expense_date')::date, x->>'category', (x->>'amount')::numeric, x->>'description', x->>'paid_by',
         x->>'receipt_url', x->>'id', coalesce((x->>'created_at')::timestamptz, now())
  from jsonb_array_elements(p->'expenses') x
  on conflict (legacy_hrms_id) do nothing;
  get diagnostics n = row_count; r := r || jsonb_build_object('expenses', n);

  -- job openings
  insert into public.hr_job_openings(code, title, department, description, responsibilities, eligibility, skills,
    employment_type, work_type, compensation_type, experience_required, salary_range, location, status,
    legacy_hrms_id, created_at, updated_at)
  select nullif(x->>'code',''), x->>'title', x->>'department', x->>'description', x->>'responsibilities',
         x->>'eligibility', x->>'skills', x->>'employment_type', x->>'work_type', x->>'compensation_type',
         x->>'experience_required', x->>'salary_range', x->>'location', coalesce(x->>'status','open'), x->>'id',
         coalesce((x->>'created_at')::timestamptz, now()), coalesce((x->>'updated_at')::timestamptz, now())
  from jsonb_array_elements(p->'job_openings') x
  on conflict (legacy_hrms_id) do update set code = excluded.code, title = excluded.title,
    department = excluded.department, description = excluded.description, responsibilities = excluded.responsibilities,
    eligibility = excluded.eligibility, skills = excluded.skills, employment_type = excluded.employment_type,
    work_type = excluded.work_type, compensation_type = excluded.compensation_type,
    experience_required = excluded.experience_required, salary_range = excluded.salary_range,
    location = excluded.location, status = excluded.status, updated_at = excluded.updated_at;
  get diagnostics n = row_count; r := r || jsonb_build_object('job_openings', n);

  -- job applications
  insert into public.hr_job_applications(application_number, job_opening_id, name, email, phone, experience_years,
    current_company, education, current_address, expected_salary, cover_note, cv_url, photo_url, latitude, longitude,
    location_accuracy, status, interview_date, interview_time, interview_mode, interviewer, interview_feedback,
    interview_rating, hr_notes, joining_date, last_email_status, last_emailed_kind, last_email_sent_at,
    last_email_error, converted_employee_id, converted_at, legacy_hrms_id, applied_at, updated_at)
  select nullif(x->>'application_number',''),
         (select o.id from public.hr_job_openings o where o.legacy_hrms_id = x->>'job_opening_id'),
         x->>'name', x->>'email', x->>'phone', (x->>'experience_years')::numeric, x->>'current_company',
         x->>'education', x->>'current_address', (x->>'expected_salary')::numeric, x->>'cover_note',
         x->>'cv_url', x->>'photo_url', (x->>'latitude')::float8, (x->>'longitude')::float8,
         (x->>'location_accuracy')::numeric, coalesce(x->>'status','new'), (x->>'interview_date')::date,
         (x->>'interview_time')::time, x->>'interview_mode', x->>'interviewer', x->>'interview_feedback',
         (x->>'interview_rating')::int, x->>'hr_notes', (x->>'joining_date')::date, x->>'last_email_status',
         x->>'last_emailed_kind', (x->>'last_email_sent_at')::timestamptz, x->>'last_email_error',
         (select me.id from public.hr_employees me where me.legacy_hrms_id = x->>'converted_employee_id'),
         (x->>'converted_at')::timestamptz, x->>'id',
         coalesce((x->>'applied_at')::timestamptz, now()), coalesce((x->>'updated_at')::timestamptz, now())
  from jsonb_array_elements(p->'job_applications') x
  on conflict (legacy_hrms_id) do update set status = excluded.status, interview_date = excluded.interview_date,
    interview_time = excluded.interview_time, interview_mode = excluded.interview_mode,
    interviewer = excluded.interviewer, interview_feedback = excluded.interview_feedback,
    interview_rating = excluded.interview_rating, hr_notes = excluded.hr_notes, joining_date = excluded.joining_date,
    last_email_status = excluded.last_email_status, last_emailed_kind = excluded.last_emailed_kind,
    last_email_sent_at = excluded.last_email_sent_at, last_email_error = excluded.last_email_error,
    converted_employee_id = excluded.converted_employee_id, converted_at = excluded.converted_at,
    cv_url = excluded.cv_url, photo_url = excluded.photo_url, updated_at = excluded.updated_at;
  get diagnostics n = row_count; r := r || jsonb_build_object('job_applications', n);

  -- application status history (replace imported history)
  delete from public.hr_application_status_history h using public.hr_job_applications a
   where h.application_id = a.id and a.legacy_hrms_id is not null;
  insert into public.hr_application_status_history(application_id, old_status, new_status, note, changed_by, changed_at)
  select a.id, x->>'old_status', x->>'new_status', x->>'note',
         (select me.profile_id from public.hr_employees me where me.legacy_hrms_id = x->>'changed_by'),
         coalesce((x->>'changed_at')::timestamptz, now())
  from jsonb_array_elements(p->'application_status_history') x
  join public.hr_job_applications a on a.legacy_hrms_id = x->>'application_id';
  get diagnostics n = row_count; r := r || jsonb_build_object('application_history', n);

  insert into public.hr_application_counters(year, last_seq)
  select (x->>'year')::int, (x->>'last_seq')::int from jsonb_array_elements(p->'application_number_counters') x
  on conflict (year) do update set last_seq = greatest(public.hr_application_counters.last_seq, excluded.last_seq);

  -- legacy visits (kept as history)
  insert into public.hr_legacy_visits(legacy_hrms_id, employee_id, data, created_at)
  select x->>'id', (select me.id from public.hr_employees me where me.legacy_hrms_id = x->>'employee_id'), x,
         coalesce((x->>'created_at')::timestamptz, now())
  from jsonb_array_elements(p->'visits') x
  on conflict (legacy_hrms_id) do update set data = excluded.data, employee_id = excluded.employee_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('visits', n);

  return r;
end $$;
revoke all on function private.hr_import_from_staging(bigint) from public, anon, authenticated;
