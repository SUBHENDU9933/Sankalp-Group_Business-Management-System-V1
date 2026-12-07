-- Phase 4: leave apply/approve, payroll generate (all at once) + mark paid, khata entries.
alter table public.hr_leave_requests drop constraint if exists hr_leave_type_chk;
alter table public.hr_leave_requests add constraint hr_leave_type_chk check (leave_type is null or leave_type in ('paid','unpaid'));
alter table public.hr_ledger drop constraint if exists hr_ledger_type_chk;
alter table public.hr_ledger add constraint hr_ledger_type_chk check (entry_type in ('advance','allowance','deduction','disbursement'));
alter table public.hr_ledger drop constraint if exists hr_ledger_amount_chk;
alter table public.hr_ledger add constraint hr_ledger_amount_chk check (amount > 0);

-- Apply for leave (employee). Days = calendar days minus holidays.
create or replace function public.hr_apply_leave(p_from date, p_to date, p_type text, p_reason text)
returns public.hr_leave_requests language plpgsql security definer set search_path = ''
as $$
declare v_emp uuid := private.hr_my_employee_id(); v_days numeric; r public.hr_leave_requests; v_name text;
begin
  if not private.hr_unlocked() then raise exception 'unlock HR with your PIN first'; end if;
  if v_emp is null then raise exception 'you are not set up as an employee'; end if;
  if p_to < p_from then raise exception 'end date is before start date'; end if;
  if p_to - p_from > 30 then raise exception 'a single request can be at most 31 days'; end if;
  if p_type not in ('paid','unpaid') then raise exception 'choose paid or unpaid leave'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'write a reason'; end if;
  if exists (select 1 from public.hr_leave_requests where employee_id = v_emp and status in ('pending','approved')
             and from_date <= p_to and to_date >= p_from) then raise exception 'you already have leave on some of these days'; end if;
  select count(*) into v_days from generate_series(p_from, p_to, interval '1 day') d
   where not exists (select 1 from public.hr_holidays h where h.holiday_date = d::date);
  insert into public.hr_leave_requests(employee_id, from_date, to_date, days, leave_type, reason, status)
  values (v_emp, p_from, p_to, v_days, p_type, trim(p_reason), 'pending') returning * into r;
  select full_name into v_name from public.hr_employees where id = v_emp;
  insert into public.notifications(user_id, type, title, body, link)
  select x, 'info', 'Leave request', coalesce(v_name,'Someone') || ' asked for ' || v_days || ' day(s) from ' || to_char(p_from,'DD Mon'), '/people/leave'
  from (select id x from public.profiles where role = 'admin' and coalesce(is_active, true)
        union select rm_id from public.rm_re_assignments a join public.hr_employees e on e.profile_id = a.re_id where e.id = v_emp and a.is_active) z
  where x is distinct from (select auth.uid());
  return r;
end $$;

create or replace function public.hr_cancel_my_leave(p_leave_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.hr_unlocked() then raise exception 'unlock HR with your PIN first'; end if;
  update public.hr_leave_requests set status = 'cancelled'
   where id = p_leave_id and employee_id = private.hr_my_employee_id() and status = 'pending';
  if not found then raise exception 'only your own pending requests can be cancelled'; end if;
end $$;

-- Decide: approved leave fills attendance (paid -> paid_leave, unpaid -> leave) on days not already worked.
create or replace function public.hr_decide_leave(p_leave_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare l public.hr_leave_requests; v_profile uuid;
begin
  select * into l from public.hr_leave_requests where id = p_leave_id and status = 'pending';
  if l.id is null then raise exception 'leave request not found or already decided'; end if;
  select profile_id into v_profile from public.hr_employees where id = l.employee_id;
  if not private.hr_unlocked() then raise exception 'unlock HR with your PIN first'; end if;
  if v_profile = (select auth.uid()) then raise exception 'you cannot decide your own leave'; end if;
  if not (private.hr_is_admin() or (private.hr_is_rm() and v_profile is not null and private.can_manage_re(v_profile))) then
    raise exception 'not allowed';
  end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'write a reason for saying no'; end if;
  update public.hr_leave_requests
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = (select auth.uid()), decided_at = now(), decision_note = nullif(trim(p_note), '')
   where id = p_leave_id;
  if p_approve then
    insert into public.hr_attendance(employee_id, date, status, attendance_type, is_admin_entry, marked_by, notes)
    select l.employee_id, d::date, case when l.leave_type = 'unpaid' then 'leave' else 'paid_leave' end, 'office', true, (select auth.uid()), 'Approved leave'
    from generate_series(l.from_date, l.to_date, interval '1 day') d
    where not exists (select 1 from public.hr_holidays h where h.holiday_date = d::date)
    on conflict (employee_id, date) do update set status = excluded.status, marked_by = excluded.marked_by, notes = excluded.notes, updated_at = now()
      where public.hr_attendance.status in ('absent','leave','paid_leave');
  end if;
  insert into public.notifications(user_id, type, title, body, link)
  values (v_profile, 'info', case when p_approve then 'Leave approved' else 'Leave not approved' end,
          to_char(l.from_date,'DD Mon') || case when l.to_date > l.from_date then ' – ' || to_char(l.to_date,'DD Mon') else '' end || coalesce(' · ' || nullif(trim(p_note),''), ''), '/hr/attendance');
end $$;

-- Payroll: refuse to regenerate a paid month.
create or replace function public.hr_generate_payroll(p_employee_id uuid, p_month integer, p_year integer, p_incentive numeric default 0, p_bonus numeric default 0, p_overtime numeric default 0, p_extra_deductions numeric default 0, p_notes text default null)
returns public.hr_payroll language plpgsql security definer set search_path = ''
as $$
declare s record; v_ded numeric; res public.hr_payroll;
begin
  if not (private.hr_is_admin() and private.hr_unlocked()) then raise exception 'admin only'; end if;
  if exists (select 1 from public.hr_payroll where employee_id = p_employee_id and year = p_year and month = p_month and status = 'paid') then
    raise exception 'this month is already marked paid';
  end if;
  select * into s from private.hr_calc_salary(p_employee_id, p_year, p_month, false);
  v_ded := s.deductions + s.advance + coalesce(p_extra_deductions, 0);
  insert into public.hr_payroll(employee_id, month, year, present_days, half_days, absent_days, paid_leave_used,
    base_salary, incentive, bonus, overtime, deductions, advance, net_salary, status, notes, generated_by, generated_at)
  values (p_employee_id, p_month, p_year, s.present_days, s.half_days, s.absent_days, s.paid_leave_used,
    s.base_salary, coalesce(p_incentive,0), coalesce(p_bonus,0), coalesce(p_overtime,0),
    round(v_ded, 2), s.advance,
    round(s.base_salary + coalesce(p_incentive,0) + coalesce(p_bonus,0) + coalesce(p_overtime,0) - v_ded, 2),
    'generated', p_notes, (select auth.uid()), now())
  on conflict (employee_id, year, month) do update set present_days = excluded.present_days,
    half_days = excluded.half_days, absent_days = excluded.absent_days, paid_leave_used = excluded.paid_leave_used,
    base_salary = excluded.base_salary, incentive = excluded.incentive, bonus = excluded.bonus,
    overtime = excluded.overtime, deductions = excluded.deductions, advance = excluded.advance,
    net_salary = excluded.net_salary, notes = excluded.notes, generated_by = excluded.generated_by, generated_at = now()
  returning * into res;
  return res;
end $$;

create or replace function public.hr_generate_payroll_all(p_month integer, p_year integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare e record; n int := 0; skipped int := 0;
begin
  if not (private.hr_is_admin() and private.hr_unlocked()) then raise exception 'admin only'; end if;
  for e in select emp.id from public.hr_employees emp where coalesce(emp.status,'active') = 'active'
           and exists (select 1 from public.hr_compensation c where c.employee_id = emp.id) loop
    if exists (select 1 from public.hr_payroll where employee_id = e.id and year = p_year and month = p_month and status = 'paid') then
      skipped := skipped + 1; continue;
    end if;
    -- keep any incentive/bonus/overtime already entered for that month
    perform public.hr_generate_payroll(e.id, p_month, p_year,
      coalesce(x.incentive, 0), coalesce(x.bonus, 0), coalesce(x.overtime, 0), 0, x.notes)
    from (select 1) one left join public.hr_payroll x on x.employee_id = e.id and x.year = p_year and x.month = p_month;
    n := n + 1;
  end loop;
  return jsonb_build_object('generated', n, 'already_paid', skipped);
end $$;

-- Pay a payroll: writes a khata disbursement; marks paid once fully paid.
create or replace function public.hr_pay_payroll(p_payroll_id uuid, p_amount numeric, p_mode text, p_ref text, p_date date default null)
returns public.hr_payroll language plpgsql security definer set search_path = ''
as $$
declare p public.hr_payroll; v_paid numeric;
begin
  if not (private.hr_is_admin() and private.hr_unlocked()) then raise exception 'admin only'; end if;
  select * into p from public.hr_payroll where id = p_payroll_id;
  if p.id is null then raise exception 'payroll not found'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'enter the amount paid'; end if;
  if p_mode not in ('cash','upi','bank') then raise exception 'choose cash, UPI or bank'; end if;
  select coalesce(sum(amount),0) into v_paid from public.hr_ledger where employee_id = p.employee_id and entry_type = 'disbursement' and paid_for_year = p.year and paid_for_month = p.month;
  insert into public.hr_ledger(employee_id, entry_date, entry_type, category, amount, payment_mode, transfer_ref, paid_for_month, paid_for_year, description, created_by)
  values (p.employee_id, coalesce(p_date, (now() at time zone 'Asia/Kolkata')::date), 'disbursement',
          case when v_paid + p_amount >= p.net_salary then 'fully_paid' else 'partial_paid' end,
          p_amount, p_mode, nullif(trim(p_ref),''), p.month, p.year, 'Salary ' || to_char(make_date(p.year,p.month,1),'Mon YYYY'), (select auth.uid()));
  if v_paid + p_amount >= p.net_salary then update public.hr_payroll set status = 'paid' where id = p.id returning * into p; end if;
  return p;
end $$;

revoke all on function public.hr_apply_leave(date,date,text,text), public.hr_cancel_my_leave(uuid), public.hr_generate_payroll_all(int,int), public.hr_pay_payroll(uuid,numeric,text,text,date) from public, anon;
grant execute on function public.hr_apply_leave(date,date,text,text), public.hr_cancel_my_leave(uuid), public.hr_generate_payroll_all(int,int), public.hr_pay_payroll(uuid,numeric,text,text,date) to authenticated;
