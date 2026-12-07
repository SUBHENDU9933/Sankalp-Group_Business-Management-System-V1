-- HR merge — payroll engine ported from HRMS (generate_payroll + live_salary), same formula:
--   present + late = full day, half_day = 0.5, paid_leave = full day,
--   absent/leave auto-credited as paid up to (paid leaves per month - paid_leave days),
--   monthly: effective days / days in month * monthly salary; daily: effective days * daily rate,
--   rows under review are ignored. Salary comes from hr_compensation effective for that month.

create or replace function private.hr_calc_salary(p_employee_id uuid, p_year int, p_month int, p_live boolean)
returns table(present_days numeric, half_days numeric, absent_days numeric, paid_leave_used numeric,
              base_salary numeric, allowance numeric, deductions numeric, advance numeric,
              net_live numeric, paid_amount numeric, outstanding numeric)
language plpgsql stable security definer set search_path = ''
as $$
declare
  c public.hr_compensation;
  v_start date := make_date(p_year, p_month, 1);
  v_end date;
  v_days int;
  v_present numeric := 0; v_late numeric := 0; v_half numeric := 0; v_absent numeric := 0;
  v_paid_leave numeric := 0; v_non_paid numeric := 0;
  v_cap int; v_auto numeric; v_eff numeric; v_base numeric := 0;
  v_adv numeric := 0; v_allow numeric := 0; v_ded numeric := 0; v_paid numeric := 0;
begin
  v_days := extract(day from (v_start + interval '1 month - 1 day'))::int;
  v_end := (v_start + interval '1 month')::date;
  if p_live then v_end := least(v_end, ((now() at time zone 'Asia/Kolkata')::date + 1)); end if;

  select * into c from public.hr_compensation
   where employee_id = p_employee_id and effective_from <= (v_start + interval '1 month - 1 day')::date
   order by effective_from desc, created_at desc limit 1;
  if c.id is null then
    select * into c from public.hr_compensation where employee_id = p_employee_id
     order by effective_from asc limit 1;
  end if;
  v_cap := coalesce(c.paid_leaves_per_month, 4);

  select coalesce(sum((a.status = 'present')::int), 0), coalesce(sum((a.status = 'late')::int), 0),
         coalesce(sum((a.status = 'half_day')::int), 0), coalesce(sum((a.status in ('absent','leave'))::int), 0),
         coalesce(sum((a.status = 'paid_leave')::int), 0), coalesce(sum((a.status = 'non_paid_leave')::int), 0)
    into v_present, v_late, v_half, v_absent, v_paid_leave, v_non_paid
  from public.hr_attendance a
  where a.employee_id = p_employee_id and a.date >= v_start and a.date < v_end and not a.under_review;

  v_auto := least(v_absent, greatest(v_cap - v_paid_leave, 0));
  v_eff := v_present + v_late + 0.5 * v_half + v_paid_leave + v_auto;

  select coalesce(sum(l.amount) filter (where l.entry_type = 'advance'), 0),
         coalesce(sum(l.amount) filter (where l.entry_type = 'allowance'), 0),
         coalesce(sum(l.amount) filter (where l.entry_type = 'deduction'), 0)
    into v_adv, v_allow, v_ded
  from public.hr_ledger l
  where l.employee_id = p_employee_id and l.entry_date >= v_start and l.entry_date < v_end;

  select coalesce(sum(l.amount), 0) into v_paid from public.hr_ledger l
  where l.employee_id = p_employee_id and l.entry_type = 'disbursement'
    and l.paid_for_year = p_year and l.paid_for_month = p_month;

  if c.salary_type = 'daily' then v_base := v_eff * coalesce(c.daily_rate, 0);
  elsif v_days > 0 then v_base := (v_eff / v_days) * coalesce(c.monthly_salary, 0);
  end if;

  return query select (v_present + v_late + v_paid_leave + v_auto), v_half,
    greatest(v_absent - v_auto, 0) + v_non_paid, v_paid_leave + v_auto,
    round(v_base, 2), v_allow, v_ded, v_adv,
    round(v_base + v_allow - v_adv - v_ded, 2), round(v_paid, 2),
    round(v_base + v_allow - v_adv - v_ded - v_paid, 2);
end $$;
revoke all on function private.hr_calc_salary(uuid, int, int, boolean) from public, anon, authenticated;

-- live salary for the month so far (admin or self, PIN unlocked; logged)
create or replace function public.hr_live_salary(p_employee_id uuid, p_year int, p_month int)
returns table(present_days numeric, half_days numeric, absent_days numeric, paid_leave_used numeric,
              base_salary numeric, allowance numeric, deductions numeric, advance numeric,
              net_live numeric, paid_amount numeric, outstanding numeric)
language plpgsql security definer set search_path = ''
as $$
begin
  if not (private.hr_unlocked() and private.hr_is_self_or_admin(p_employee_id)) then raise exception 'not allowed'; end if;
  insert into public.hr_access_log(viewer_id, employee_id, action, detail)
    values ((select auth.uid()), p_employee_id, 'salary_view', p_year || '-' || p_month);
  return query select * from private.hr_calc_salary(p_employee_id, p_year, p_month, true);
end $$;

-- company totals for a month (admin only)
create or replace function public.hr_live_payroll_total(p_year int, p_month int)
returns table(employee_count int, total_base numeric, total_allowance numeric, total_advance numeric,
              total_deductions numeric, total_net numeric, total_paid numeric, total_outstanding numeric)
language plpgsql security definer set search_path = ''
as $$
begin
  if not (private.hr_is_admin() and private.hr_unlocked()) then raise exception 'admin only'; end if;
  return query
  select count(*)::int, coalesce(sum(s.base_salary),0), coalesce(sum(s.allowance),0), coalesce(sum(s.advance),0),
         coalesce(sum(s.deductions),0), coalesce(sum(s.net_live),0), coalesce(sum(s.paid_amount),0),
         coalesce(sum(s.outstanding),0)
  from public.hr_employees e
  cross join lateral private.hr_calc_salary(e.id, p_year, p_month, true) s
  where e.status = 'active';
end $$;

-- generate / regenerate a month's payroll row (admin)
create or replace function public.hr_generate_payroll(p_employee_id uuid, p_month int, p_year int,
  p_incentive numeric default 0, p_bonus numeric default 0, p_overtime numeric default 0,
  p_extra_deductions numeric default 0, p_notes text default null)
returns public.hr_payroll language plpgsql security definer set search_path = ''
as $$
declare s record; v_ded numeric; res public.hr_payroll;
begin
  if not (private.hr_is_admin() and private.hr_unlocked()) then raise exception 'admin only'; end if;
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
    net_salary = excluded.net_salary, notes = excluded.notes, generated_by = excluded.generated_by,
    generated_at = now()
  returning * into res;
  return res;
end $$;

revoke all on function public.hr_live_salary(uuid, int, int) from public, anon;
revoke all on function public.hr_live_payroll_total(int, int) from public, anon;
revoke all on function public.hr_generate_payroll(uuid, int, int, numeric, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.hr_live_salary(uuid, int, int), public.hr_live_payroll_total(int, int),
  public.hr_generate_payroll(uuid, int, int, numeric, numeric, numeric, numeric, text) to authenticated;
