-- Audit log, phase 1 (2026-12-03, agreed with Subhendu):
--  * do not record updates where nothing changed
--  * do not record updates that only touch follow-up/bookkeeping fields
--    (those are already in the lead timeline as calls / follow-ups)
--  * close the client INSERT policy: only the trigger (SECURITY DEFINER) writes audit rows
CREATE OR REPLACE FUNCTION public.audit_trigger_fn()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor  uuid  := auth.uid();
  v_email  text;
  v_name   text;
  v_role   text;
  v_action text;
  v_id     uuid;
  v_label  text;
  v_changes jsonb;
  -- Fields whose changes alone are not worth an audit row.
  c_noise constant text[] := array[
    'updated_at','last_contact_date','next_followup_date','reminder_note',
    'estimate_count','estimate_status','last_estimate_id','last_activity_at','drive_folder_id'];
begin
  if (TG_OP = 'INSERT') then
    v_action := 'create';
    v_id := (row_to_json(NEW)->>'id')::uuid;
    v_label := coalesce(row_to_json(NEW)->>'name', row_to_json(NEW)->>'project_name',
                        row_to_json(NEW)->>'receipt_no', row_to_json(NEW)->>'estimate_no',
                        row_to_json(NEW)->>'subject', row_to_json(NEW)->>'title');
    v_changes := to_jsonb(NEW);

  elsif (TG_OP = 'UPDATE') then
    v_id := (row_to_json(NEW)->>'id')::uuid;
    v_label := coalesce(row_to_json(NEW)->>'name', row_to_json(NEW)->>'project_name',
                        row_to_json(NEW)->>'receipt_no', row_to_json(NEW)->>'estimate_no',
                        row_to_json(NEW)->>'subject', row_to_json(NEW)->>'title');
    if (row_to_json(OLD)->>'deleted_at') is null and (row_to_json(NEW)->>'deleted_at') is not null then
      v_action := 'soft_delete';
    elsif (row_to_json(OLD)->>'deleted_at') is not null and (row_to_json(NEW)->>'deleted_at') is null then
      v_action := 'restore';
    else
      v_action := 'update';
    end if;

    begin
      v_changes := (
        select coalesce(jsonb_object_agg(key, jsonb_build_object('old', o.value, 'new', n.value)), '{}'::jsonb)
        from jsonb_each(to_jsonb(NEW)) n
        join jsonb_each(to_jsonb(OLD)) o using (key)
        where n.value is distinct from o.value
          and key not in ('updated_at')
      );
    exception when others then
      v_changes := jsonb_build_object('diff_error', SQLERRM);
    end;

    -- Phase 1: skip empty and noise-only updates.
    if v_action = 'update' and not exists (
      select 1 from jsonb_object_keys(v_changes) k where k <> all (c_noise)
    ) then
      return NEW;
    end if;

  elsif (TG_OP = 'DELETE') then
    v_action := 'delete';
    v_id := (row_to_json(OLD)->>'id')::uuid;
    v_label := coalesce(row_to_json(OLD)->>'name', row_to_json(OLD)->>'project_name',
                        row_to_json(OLD)->>'receipt_no', row_to_json(OLD)->>'estimate_no',
                        row_to_json(OLD)->>'subject', row_to_json(OLD)->>'title');
    v_changes := to_jsonb(OLD);
  end if;

  -- Actor lookup only when we are actually writing a row.
  if v_actor is not null then
    select p.email, p.full_name, p.role into v_email, v_name, v_role
    from public.profiles p where p.id = v_actor;
  end if;

  begin
    insert into public.audit_log (action, entity_type, entity_id, entity_label,
      actor_id, actor_email, actor_name, actor_role, changes)
    values (v_action, TG_TABLE_NAME, v_id, v_label, v_actor, v_email, v_name, v_role, v_changes);
  exception when others then
    null;
  end;

  return coalesce(NEW, OLD);
end;
$function$;

DROP POLICY IF EXISTS audit_log_insert ON public.audit_log;
