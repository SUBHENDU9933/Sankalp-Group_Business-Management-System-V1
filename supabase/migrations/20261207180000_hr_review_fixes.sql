-- Review fixes (7 Dec): fixed search_path on two helpers; employee is told when a payslip is ready and when salary is paid.
alter function private.hr_selfie_employee(text) set search_path = '';
alter function private.schedule_category(text, uuid, uuid) set search_path = '';

do $$
declare src text;
begin
  src := pg_get_functiondef('public.hr_generate_payroll(uuid,integer,integer,numeric,numeric,numeric,numeric,text)'::regprocedure);
  if position('Payslip ready' in src) = 0 then
    src := replace(src, 'declare s record; v_ded numeric; res public.hr_payroll;', 'declare s record; v_ded numeric; res public.hr_payroll; v_new boolean;');
    src := replace(src, '  select * into s from private.hr_calc_salary(p_employee_id, p_year, p_month, false);',
      '  v_new := not exists (select 1 from public.hr_payroll where employee_id = p_employee_id and year = p_year and month = p_month);
  select * into s from private.hr_calc_salary(p_employee_id, p_year, p_month, false);');
    src := replace(src, '  returning * into res;
  return res;', '  returning * into res;
  if v_new then
    insert into public.notifications(user_id, type, title, body, link)
    select e.profile_id, ''info'', ''Payslip ready'', ''Your '' || to_char(make_date(p_year, p_month, 1), ''FMMonth YYYY'') || '' payslip is ready'', ''/hr/pay''
    from public.hr_employees e where e.id = p_employee_id and e.profile_id is not null;
  end if;
  return res;');
    execute src;
  end if;

  src := pg_get_functiondef('public.hr_pay_payroll(uuid,numeric,text,text,date)'::regprocedure);
  if position('Salary paid' in src) = 0 then
    src := replace(src, '  if v_paid + p_amount >= p.net_salary then update public.hr_payroll set status = ''paid'' where id = p.id returning * into p; end if;',
      '  if v_paid + p_amount >= p.net_salary then update public.hr_payroll set status = ''paid'' where id = p.id returning * into p; end if;
  insert into public.notifications(user_id, type, title, body, link)
  select e.profile_id, ''info'', ''Salary paid'', ''₹'' || to_char(p_amount, ''FM99,99,99,990.00'') || '' for '' || to_char(make_date(p.year, p.month, 1), ''FMMonth YYYY''), ''/hr/pay''
  from public.hr_employees e where e.id = p.employee_id and e.profile_id is not null;');
    execute src;
  end if;
end $$;
