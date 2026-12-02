-- merge_leads v4: two leads count as the same customer when any phone (main or 2nd) matches.
create or replace function private.merge_leads(p_keep uuid, p_dup uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  k public.leads;
  d public.leads;
  v_moved jsonb := '{}'::jsonb;
  n int;
  v_co uuid;
begin
  if p_keep = p_dup then raise exception 'keep and dup are the same lead'; end if;
  select * into k from public.leads where id = p_keep and deleted_at is null for update;
  if not found then raise exception 'Kept lead % not found', p_keep; end if;
  select * into d from public.leads where id = p_dup and deleted_at is null for update;
  if not found then raise exception 'Duplicate lead % not found', p_dup; end if;
  -- same customer = any of the kept lead's numbers equals any of the duplicate's numbers
  if not exists (
    select 1 from unnest(array[private.phone10(k.phone), private.phone10(k.phone_secondary)]) a(x)
    join unnest(array[private.phone10(d.phone), private.phone10(d.phone_secondary)]) b(y) on a.x = b.y
    where a.x is not null
  ) then
    raise exception 'No shared phone number: % / % vs % / %', k.phone, k.phone_secondary, d.phone, d.phone_secondary;
  end if;
  if exists (select 1 from public.customers where linked_lead_id = p_dup and deleted_at is null) then
    raise exception 'Duplicate % is linked to a customer — keep that one instead', p_dup;
  end if;

  update public.lead_activities   set lead_id = p_keep where lead_id = p_dup; get diagnostics n = row_count; v_moved := v_moved || jsonb_build_object('lead_activities', n);
  update public.estimates         set lead_id = p_keep where lead_id = p_dup; get diagnostics n = row_count; v_moved := v_moved || jsonb_build_object('estimates', n);
  update public.estimates_v2      set lead_id = p_keep where lead_id = p_dup; get diagnostics n = row_count; v_moved := v_moved || jsonb_build_object('estimates_v2', n);
  update public.receipts          set lead_id = p_keep where lead_id = p_dup; get diagnostics n = row_count; v_moved := v_moved || jsonb_build_object('receipts', n);
  update public.digital_approvals set lead_id = p_keep where lead_id = p_dup; get diagnostics n = row_count; v_moved := v_moved || jsonb_build_object('digital_approvals', n);
  update public.agreements        set lead_id = p_keep where lead_id = p_dup; get diagnostics n = row_count; v_moved := v_moved || jsonb_build_object('agreements', n);
  update public.schedules         set lead_id = p_keep where lead_id = p_dup; get diagnostics n = row_count; v_moved := v_moved || jsonb_build_object('schedules', n);
  update public.schedule_files    set lead_id = p_keep where lead_id = p_dup; get diagnostics n = row_count; v_moved := v_moved || jsonb_build_object('schedule_files', n);
  update public.lead_files        set lead_id = p_keep where lead_id = p_dup; get diagnostics n = row_count; v_moved := v_moved || jsonb_build_object('lead_files', n);
  update public.bms_files         set lead_id = p_keep where lead_id = p_dup; get diagnostics n = row_count; v_moved := v_moved || jsonb_build_object('bms_files', n);

  -- Owner / co-assignees of the duplicate become co-assignees of the kept lead (only if it is open).
  if k.status <> 'lost' then
    for v_co in
      select x.uid from (
        select d.assigned_to as uid
        union select la.user_id from public.lead_assignees la where la.lead_id = p_dup and la.removed_at is null
      ) x
      join public.profiles p on p.id = x.uid and coalesce(p.is_active, true)
      where x.uid is not null and x.uid is distinct from k.assigned_to
    loop
      insert into public.lead_assignees(lead_id, user_id, assigned_by, added_at)
      values (p_keep, v_co, (select auth.uid()), now())
      on conflict (lead_id, user_id) do update
        set removed_at = null, added_at = now(), assigned_by = excluded.assigned_by
        where public.lead_assignees.removed_at is not null;
    end loop;
  end if;
  update public.lead_assignees set removed_at = now() where lead_id = p_dup and removed_at is null;

  -- Fill blanks on the kept lead from the duplicate.
  update public.leads set
    name = case when coalesce(trim(name),'') = '' or name ilike 'no name%' then coalesce(nullif(trim(d.name),''), name) else name end,
    email = coalesce(email, d.email),
    phone_secondary = coalesce(phone_secondary, d.phone_secondary),
    location = coalesce(nullif(location,''), d.location),
    area = coalesce(nullif(area,''), d.area),
    pincode = coalesce(nullif(pincode,''), d.pincode),
    project_type = coalesce(nullif(project_type,''), d.project_type),
    property_type = coalesce(nullif(property_type,''), d.property_type),
    area_sqft = coalesce(area_sqft, d.area_sqft),
    budget = coalesce(budget, d.budget),
    requirement = coalesce(nullif(requirement,''), d.requirement),
    source = coalesce(nullif(source,''), d.source),
    drive_folder_id = coalesce(drive_folder_id, d.drive_folder_id)
  where id = p_keep;

  insert into public.lead_activities(lead_id, type, content, meta, created_by)
  values (p_keep, 'note',
          format('Duplicate lead merged into this one: "%s" (created %s, status %s)%s',
                 trim(d.name), to_char(d.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY'), d.status,
                 case when p_reason is not null then ' — ' || p_reason else '' end),
          jsonb_build_object('action', 'merge_leads', 'dup_lead_id', p_dup, 'moved', v_moved),
          (select auth.uid()));

  update public.leads set deleted_at = now(), deleted_by = (select auth.uid()) where id = p_dup;

  insert into private.lead_merge_log(keep_lead_id, dup_lead_id, dup_row, moved, reason, merged_by)
  values (p_keep, p_dup, to_jsonb(d), v_moved, p_reason, (select auth.uid()));

  return jsonb_build_object('keep', p_keep, 'dup', p_dup, 'moved', v_moved);
end;
$$;
revoke all on function private.merge_leads(uuid, uuid, text) from public, anon, authenticated;
