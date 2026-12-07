-- Phase 5: public /careers applications + admin recruitment pipeline.
-- CVs go to a private bucket; anyone may upload into applications/<random>/ but nobody outside admin can read.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hr-cvs', 'hr-cvs', false, 5242880,
  array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "hr_cvs_public_upload" on storage.objects;
create policy "hr_cvs_public_upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'hr-cvs' and (storage.foldername(name))[1] = 'applications' and array_length(storage.foldername(name), 1) = 2);
drop policy if exists "hr_cvs_admin_read" on storage.objects;
create policy "hr_cvs_admin_read" on storage.objects for select to authenticated
  using (bucket_id = 'hr-cvs' and private.hr_is_admin() and private.hr_unlocked());

alter table public.hr_job_applications drop constraint if exists hr_app_status_chk;
alter table public.hr_job_applications add constraint hr_app_status_chk
  check (status in ('new','shortlisted','interview_scheduled','interviewed','selected','rejected','joined','withdrawn'));
alter table public.hr_job_applications add column if not exists cv_path text;
alter table public.hr_job_openings drop constraint if exists hr_job_status_chk;
alter table public.hr_job_openings add constraint hr_job_status_chk check (status in ('open','closed','draft'));

-- Every status change is written to history (note comes from hr_set_application_status).
drop trigger if exists hr_app_status_history on public.hr_job_applications;
create or replace function private.hr_app_touch() returns trigger language plpgsql set search_path = '' as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists hr_app_touch on public.hr_job_applications;
create trigger hr_app_touch before update on public.hr_job_applications for each row execute function private.hr_app_touch();
create or replace function private.hr_app_status_history()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- the HRMS import brings its own history; skip rows written by it (no logged-in user)
  if new.legacy_hrms_id is not null and (select auth.uid()) is null then return null; end if;
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.hr_application_status_history(application_id, old_status, new_status, note, changed_by)
    values (new.id, case when tg_op = 'UPDATE' then old.status end, new.status,
            nullif(current_setting('hr.status_note', true), ''), (select auth.uid()));
  end if;
  return null;
end $$;
create trigger hr_app_status_history after insert or update of status on public.hr_job_applications
  for each row execute function private.hr_app_status_history();

-- Public apply. Callable without login.
create or replace function public.hr_submit_application(
  p_job_code text, p_name text, p_email text, p_phone text, p_experience numeric, p_company text,
  p_education text, p_address text, p_expected_salary numeric, p_cover text, p_cv_path text)
returns text language plpgsql security definer set search_path = ''
as $$
declare j public.hr_job_openings; v_phone text := right(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), 10);
  v_no text; v_id uuid;
begin
  select * into j from public.hr_job_openings where code = upper(trim(p_job_code)) and status = 'open';
  if j.id is null then raise exception 'This job is no longer open.'; end if;
  if length(coalesce(trim(p_name), '')) < 2 then raise exception 'Please write your full name.'; end if;
  if length(v_phone) <> 10 or v_phone !~ '^[6-9]' then raise exception 'Please give a 10-digit mobile number.'; end if;
  if coalesce(trim(p_email), '') <> '' and p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email address doesn''t look right.'; end if;
  if p_cv_path is not null and p_cv_path !~ '^applications/[0-9a-f-]{36}/[^/]+$' then raise exception 'Please upload your CV again.'; end if;
  if exists (select 1 from public.hr_job_applications where job_opening_id = j.id and right(regexp_replace(phone,'\D','','g'),10) = v_phone
             and applied_at > now() - interval '30 days') then
    raise exception 'You have already applied for this job. We will call you.';
  end if;
  if (select count(*) from public.hr_job_applications where applied_at > now() - interval '1 hour') > 40 then
    raise exception 'Too many applications right now. Please try again in an hour.';
  end if;
  v_no := 'APP-' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY') || '-' || j.code || '-' || upper(substr(md5(random()::text), 1, 5));
  insert into public.hr_job_applications(application_number, job_opening_id, name, email, phone, experience_years, current_company,
    education, current_address, expected_salary, cover_note, cv_path, status, applied_at, updated_at)
  values (v_no, j.id, initcap(trim(p_name)), nullif(lower(trim(p_email)), ''), v_phone, p_experience, nullif(trim(p_company), ''),
    nullif(trim(p_education), ''), nullif(trim(p_address), ''), p_expected_salary, nullif(left(trim(p_cover), 2000), ''), p_cv_path, 'new', now(), now())
  returning id into v_id;
  insert into public.notifications(user_id, type, title, body, link)
  select id, 'info', 'New job application', initcap(trim(p_name)) || ' applied for ' || j.title, '/people/recruitment?app=' || v_id
  from public.profiles where role = 'admin' and coalesce(is_active, true);
  return v_no;
end $$;
revoke all on function public.hr_submit_application(text,text,text,text,numeric,text,text,text,numeric,text,text) from public;
grant execute on function public.hr_submit_application(text,text,text,text,numeric,text,text,text,numeric,text,text) to anon, authenticated;

-- Admin: change status with an optional note (goes into history).
create or replace function public.hr_set_application_status(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not (private.hr_is_admin() and private.hr_unlocked()) then raise exception 'admin only'; end if;
  perform set_config('hr.status_note', coalesce(p_note, ''), true);
  update public.hr_job_applications set status = p_status where id = p_id;
  if not found then raise exception 'application not found'; end if;
  perform set_config('hr.status_note', '', true);
end $$;
revoke all on function public.hr_set_application_status(uuid,text,text) from public, anon;
grant execute on function public.hr_set_application_status(uuid,text,text) to authenticated;
