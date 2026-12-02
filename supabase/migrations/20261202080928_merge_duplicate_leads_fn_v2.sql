-- Duplicate-lead clean-up (Phase 2, item D), approved by Subhendu 2026-12-02.
-- private.merge_leads(keep, dup): moves everything of the duplicate onto the kept lead,
-- keeps a full log for undo (private.lead_merge_log), soft-deletes the duplicate. Not callable from the app.

create table if not exists private.lead_merge_log (
  id bigserial primary key,
  keep_lead_id uuid not null,
  dup_lead_id uuid not null,
  dup_row jsonb not null,
  moved jsonb not null,
  reason text,
  merged_by uuid,
  merged_at timestamptz not null default now()
);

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
  if right(regexp_replace(coalesce(k.phone,''),'\D','','g'),10) <> right(regexp_replace(coalesce(d.phone,''),'\D','','g'),10) then
    raise exception 'Phones differ: % vs %', k.phone, d.phone;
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
      if not exists (select 1 from public.lead_assignees where lead_id = p_keep and user_id = v_co and removed_at is null) then
        insert into public.lead_assignees(lead_id, user_id, assigned_by, added_at)
        values (p_keep, v_co, (select auth.uid()), now());
      end if;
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
