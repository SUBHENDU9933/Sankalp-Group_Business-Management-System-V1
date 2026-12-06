-- HR merge — phone check-in (same rules as HRMS attendance_guard):
--   minutes after office in-time  < late_after_min      -> present
--                                 < half_day_after_min  -> late
--                                 < absent_after_min    -> half_day
--                                 otherwise             -> absent (+ under review)
--   no GPS, or outside the office radius -> under review (not counted in pay until an admin clears it)
-- Absent rows still under review are released at 8 pm IST (HRMS finalize_late_review).

-- private bucket for compressed check-in selfies: <yyyy-mm>/<employee_id>/<date>.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hr-selfies', 'hr-selfies', false, 1048576, array['image/jpeg','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.hr_selfie_employee(p_name text)
returns uuid language sql immutable
as $$ select case when split_part(p_name, '/', 2) ~ '^[0-9a-f-]{36}$' then split_part(p_name, '/', 2)::uuid end; $$;

drop policy if exists hr_selfies_insert_own on storage.objects;
create policy hr_selfies_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-selfies'
              and private.hr_selfie_employee(name) = private.hr_my_employee_id()
              and split_part(name, '/', 3) = to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD') || '.jpg');

-- re-taking today's selfie before the check-in is saved (upsert)
drop policy if exists hr_selfies_update_own on storage.objects;
create policy hr_selfies_update_own on storage.objects for update to authenticated
  using (bucket_id = 'hr-selfies' and private.hr_selfie_employee(name) = private.hr_my_employee_id()
         and split_part(name, '/', 3) = to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD') || '.jpg'
         and not exists (select 1 from public.hr_attendance a where a.employee_id = private.hr_my_employee_id()
                         and a.date = (now() at time zone 'Asia/Kolkata')::date))
  with check (bucket_id = 'hr-selfies' and private.hr_selfie_employee(name) = private.hr_my_employee_id());

drop policy if exists hr_selfies_read on storage.objects;
create policy hr_selfies_read on storage.objects for select to authenticated
  using (bucket_id = 'hr-selfies' and (
          (private.hr_selfie_employee(name) = private.hr_my_employee_id()
             and split_part(name, '/', 3) = to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD') || '.jpg')
          or (private.hr_unlocked() and private.hr_can_see_people(private.hr_selfie_employee(name)))));

create or replace function private.hr_settings_on(p_date date)
returns public.hr_office_settings language sql stable security definer set search_path = ''
as $$ select * from public.hr_office_settings where effective_from <= p_date order by effective_from desc limit 1; $$;

create or replace function public.hr_check_in(p_lat double precision, p_lng double precision, p_accuracy double precision, p_selfie_path text)
returns public.hr_attendance language plpgsql security definer set search_path = ''
as $$
declare
  v_emp uuid := private.hr_my_employee_id();
  v_now timestamp := (now() at time zone 'Asia/Kolkata');
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  s public.hr_office_settings;
  v_min numeric; v_status text; v_dist numeric; v_review boolean := false; v_label text;
  r public.hr_attendance;
begin
  if v_emp is null then raise exception 'No HR record is linked to your login. Ask an administrator.'; end if;
  if not exists (select 1 from public.hr_employees where id = v_emp and status = 'active') then raise exception 'Your HR record is not active.'; end if;
  if exists (select 1 from public.hr_attendance where employee_id = v_emp and date = v_today) then raise exception 'You have already checked in today.'; end if;
  if p_selfie_path is null or private.hr_selfie_employee(p_selfie_path) is distinct from v_emp
     or split_part(p_selfie_path, '/', 3) <> to_char(v_today, 'YYYY-MM-DD') || '.jpg'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'hr-selfies' and o.name = p_selfie_path) then
    raise exception 'Selfie missing. Take the selfie again.';
  end if;

  s := private.hr_settings_on(v_today);
  v_min := extract(epoch from (v_now - (v_today + coalesce(s.office_in_time, time '09:30')))) / 60;
  v_status := case when v_min < coalesce(s.late_after_min, 60) then 'present'
                   when v_min < coalesce(s.half_day_after_min, 90) then 'late'
                   when v_min < coalesce(s.absent_after_min, 151) then 'half_day'
                   else 'absent' end;

  if p_lat is null or p_lng is null then
    v_review := true; v_label := 'GPS unavailable';
  elsif s.office_lat is not null and s.office_lng is not null then
    v_dist := 2 * 6371000 * asin(sqrt(power(sin(radians(p_lat - s.office_lat) / 2), 2)
              + cos(radians(s.office_lat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - s.office_lng) / 2), 2)));
    if v_dist > coalesce(nullif(s.office_radius_m, 0), 100) then
      v_review := true;
      v_label := case when v_dist >= 1000 then round(v_dist / 1000, 1) || ' km from office' else round(v_dist) || ' m from office' end;
    else v_label := 'At office'; end if;
  end if;
  if v_status = 'absent' then v_review := true; end if;

  insert into public.hr_attendance(employee_id, date, status, check_in_at, attendance_type, latitude, longitude, distance_m,
                                   location_label, selfie_fallback_path, under_review, notes)
  values (v_emp, v_today, v_status, now(), 'office', p_lat, p_lng, round(v_dist), v_label, p_selfie_path, v_review,
          case when p_accuracy is not null and p_accuracy > 150 then 'Weak GPS (±' || round(p_accuracy) || ' m)' end)
  returning * into r;
  return r;
end $$;
revoke all on function public.hr_check_in(double precision, double precision, double precision, text) from public, anon;
grant execute on function public.hr_check_in(double precision, double precision, double precision, text) to authenticated;

-- 8 pm IST: release absent rows still under review (they then count as absent / auto-credited leave)
create or replace function private.hr_finalize_late_review()
returns int language sql security definer set search_path = ''
as $$
  with u as (
    update public.hr_attendance a set under_review = false, updated_at = now()
    where a.status = 'absent' and a.under_review
      and (a.date < (now() at time zone 'Asia/Kolkata')::date
           or ((now() at time zone 'Asia/Kolkata')::time >= time '20:00'))
    returning 1)
  select count(*)::int from u;
$$;
select cron.schedule('hr-finalize-late-review', '35 14 * * *', $$select private.hr_finalize_late_review()$$)
where not exists (select 1 from cron.job where jobname = 'hr-finalize-late-review');

-- own HR record basics (id, name, status) — no money, needed by the phone app before the PIN
create or replace function public.hr_my_employee()
returns jsonb language sql stable security definer set search_path = ''
as $$ select jsonb_build_object('id', e.id, 'full_name', e.full_name, 'status', e.status)
      from public.hr_employees e where e.profile_id = (select auth.uid()) limit 1; $$;
revoke all on function public.hr_my_employee() from public, anon;
grant execute on function public.hr_my_employee() to authenticated;
