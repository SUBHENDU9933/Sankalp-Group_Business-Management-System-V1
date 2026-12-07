-- Unplanned visit ("Start now"): creates a visit for right now, marked unplanned, owned by the caller.
create or replace function public.create_unplanned_visit(p_lead_id uuid, p_customer_id uuid, p_project_id uuid, p_meeting_type text, p_address text)
returns uuid language plpgsql security definer set search_path = 'public', 'private'
as $$
declare v_uid uuid := auth.uid(); v_id uuid; v_name text; v_addr text;
begin
  if v_uid is null then raise exception 'Login session expired'; end if;
  if p_meeting_type not in ('site_visit','measurement_visit','project_review','material_check','handover_snag') then raise exception 'Pick a visit purpose'; end if;
  if p_lead_id is not null then
    if not private.can_access_lead(p_lead_id) then raise exception 'You can''t open this lead.'; end if;
    select name, location into v_name, v_addr from public.leads where id = p_lead_id;
  elsif p_customer_id is not null then
    if not private.can_access_customer(p_customer_id) then raise exception 'You can''t open this customer.'; end if;
    select name, address into v_name, v_addr from public.customers where id = p_customer_id;
    if p_project_id is not null then select coalesce(location, v_addr) into v_addr from public.projects where id = p_project_id; end if;
  else raise exception 'Choose a lead or a customer'; end if;
  v_addr := coalesce(nullif(trim(p_address), ''), nullif(trim(v_addr), ''), 'Site');
  insert into public.schedules(lead_id, customer_id, project_id, title, meeting_type, mode, status, priority, start_at, end_at, timezone,
    location_address, arranged_by, assigned_by, created_by, is_unplanned)
  values (p_lead_id, p_customer_id, p_project_id,
    coalesce(v_name, 'Visit') || ' — ' || replace(initcap(replace(p_meeting_type, '_', ' ')), 'Snag', 'snag') || ' (unplanned)',
    p_meeting_type, 'physical', 'scheduled', 'normal', now(), now() + interval '1 hour', 'Asia/Kolkata',
    v_addr, v_uid, v_uid, v_uid, true)
  returning id into v_id;
  insert into public.schedule_participants(schedule_id, user_id, participant_role, is_required, added_by)
  values (v_id, v_uid, 'participant', true, v_uid) on conflict do nothing;
  return v_id;
end $$;
revoke all on function public.create_unplanned_visit(uuid, uuid, uuid, text, text) from public, anon;
grant execute on function public.create_unplanned_visit(uuid, uuid, uuid, text, text) to authenticated;
