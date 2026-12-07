-- Old HRMS visits -> the matching lead's timeline (matched by the last 10 digits of the phone).
-- Run once at cutover: select private.link_legacy_visits();  (safe to re-run; skips ones already added)
create or replace function private.link_legacy_visits()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare n_added int := 0; n_unmatched int := 0; v record; v_lead uuid; d jsonb;
begin
  for v in select lv.*, e.profile_id from public.hr_legacy_visits lv left join public.hr_employees e on e.id = lv.employee_id loop
    d := v.data;
    select l.id into v_lead from public.leads l
     where length(regexp_replace(coalesce(d->>'lead_phone', ''), '\D', '', 'g')) >= 10
       and right(regexp_replace(coalesce(l.phone, ''), '\D', '', 'g'), 10) = right(regexp_replace(d->>'lead_phone', '\D', '', 'g'), 10)
     order by l.deleted_at nulls first, l.created_at limit 1;
    if v_lead is null then n_unmatched := n_unmatched + 1; continue; end if;
    if exists (select 1 from public.lead_activities a where a.lead_id = v_lead and a.type = 'legacy_visit' and a.meta->>'legacy_visit_id' = v.legacy_hrms_id) then continue; end if;
    insert into public.lead_activities(lead_id, type, content, meta, created_by, created_at)
    values (v_lead, 'legacy_visit',
      concat_ws(E'\n', 'Site visit (recorded in the old HR app)',
        nullif('Requirement: ' || nullif(trim(d->>'customer_requirement'), ''), 'Requirement: '),
        nullif('Budget: ' || nullif(trim(d->>'budget'), ''), 'Budget: '),
        nullif('Measurements: ' || nullif(trim(d->>'measurement_details'), ''), 'Measurements: '),
        nullif('Notes: ' || nullif(trim(d->>'notes'), ''), 'Notes: ')),
      jsonb_build_object('legacy_visit_id', v.legacy_hrms_id, 'site_photos', coalesce(d->'site_photos', '[]'::jsonb),
        'location', d->>'location_address', 'status', d->>'status'),
      v.profile_id, coalesce((d->>'visit_date')::timestamptz, (d->>'created_at')::timestamptz, now()));
    n_added := n_added + 1;
  end loop;
  return jsonb_build_object('added', n_added, 'no_matching_lead', n_unmatched);
end $$;
revoke all on function private.link_legacy_visits() from public, anon, authenticated;
