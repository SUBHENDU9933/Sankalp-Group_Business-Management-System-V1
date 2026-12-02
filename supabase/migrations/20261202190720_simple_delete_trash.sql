-- Simple delete + Trash (agreed with Subhendu 2026-12-03)
--  * Admin "Delete"  -> straight to Trash.
--  * RE / RM "Delete" -> a delete request (with optional reason). The item stays where it is, marked
--    "Deletion pending"; Admin sees it in Trash > Delete Requests and either deletes it or keeps it.
--  * Only Admin can move anything into or out of Trash (DB guard), so the request cannot be bypassed.
--  * One notification per request (to Admins) and one back to the requester when Admin decides.

-- 1) request columns on every entity that can be trashed
do $$
declare t text;
begin
  foreach t in array array['leads','customers','projects','vendors','estimates','estimates_v2','receipts','expenses',
                           'vendor_payments','vendor_bills','digital_approvals','agreements','project_documents'] loop
    execute format('alter table public.%I add column if not exists delete_request boolean not null default false', t);
    execute format('alter table public.%I add column if not exists delete_requested_at timestamptz', t);
    execute format('alter table public.%I add column if not exists delete_reason text', t);
    if not exists (select 1 from information_schema.columns where table_schema='public' and table_name=t and column_name='delete_requested_by') then
      execute format('alter table public.%I add column delete_requested_by uuid', t);
      execute format('alter table public.%I add constraint %I foreign key (delete_requested_by) references public.profiles(id) on delete set null',
                     t, t || '_delete_requested_by_fkey');
    end if;
  end loop;
end $$;

-- 2) which tables / which column names the item
create or replace function private.trash_label_column(p_table text)
returns text language sql immutable set search_path to '' as $$
  select case p_table
    when 'leads' then 'name' when 'customers' then 'name' when 'projects' then 'project_name'
    when 'vendors' then 'name' when 'estimates' then 'estimate_no' when 'estimates_v2' then 'estimate_no'
    when 'receipts' then 'receipt_no' when 'expenses' then 'note' when 'vendor_payments' then 'note'
    when 'vendor_bills' then 'title' when 'digital_approvals' then 'subject' when 'agreements' then 'title'
    when 'project_documents' then 'name' else null end
$$;

create or replace function private.trash_entity_label(p_table text)
returns text language sql immutable set search_path to '' as $$
  select case p_table
    when 'leads' then 'Lead' when 'customers' then 'Customer' when 'projects' then 'Project'
    when 'vendors' then 'Vendor' when 'estimates' then 'Estimate' when 'estimates_v2' then 'Estimate (V2)'
    when 'receipts' then 'Receipt' when 'expenses' then 'Expense' when 'vendor_payments' then 'Vendor payment'
    when 'vendor_bills' then 'Vendor bill' when 'digital_approvals' then 'Digital approval' when 'agreements' then 'Agreement'
    when 'project_documents' then 'Project document' else p_table end
$$;

-- 3) Delete button for everyone: Admin -> Trash, others -> request. Runs as the caller, so the table's
--    own UPDATE policy decides whether a non-admin may touch this row at all.
create or replace function public.delete_or_request(p_table text, p_id uuid, p_reason text default null)
returns text
language plpgsql
security invoker
set search_path to ''
as $$
declare n int;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required'; end if;
  if private.trash_label_column(p_table) is null then raise exception 'Unsupported item type: %', p_table; end if;

  if public.is_admin() then
    execute format('update public.%I set deleted_at = now(), deleted_by = auth.uid(), delete_request = false where id = $1 and deleted_at is null', p_table)
      using p_id;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'Item not found or already in Trash'; end if;
    return 'trashed';
  end if;

  execute format('update public.%I set delete_request = true, delete_requested_by = auth.uid(), delete_requested_at = now(), delete_reason = nullif(btrim($2), '''') where id = $1 and deleted_at is null', p_table)
    using p_id, p_reason;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'You cannot delete this item'; end if;
  return 'requested';
end;
$$;
revoke all on function public.delete_or_request(text, uuid, text) from public, anon;
grant execute on function public.delete_or_request(text, uuid, text) to authenticated;

-- 4) the requester (or Admin) can withdraw a request
create or replace function public.cancel_delete_request(p_table text, p_id uuid)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare n int;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required'; end if;
  if private.trash_label_column(p_table) is null then raise exception 'Unsupported item type: %', p_table; end if;
  execute format('update public.%I set delete_request = false, delete_requested_by = null, delete_requested_at = null, delete_reason = null where id = $1 and delete_request and (public.is_admin() or delete_requested_by = auth.uid())', p_table)
    using p_id;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'No delete request of yours on this item'; end if;
end;
$$;
revoke all on function public.cancel_delete_request(text, uuid) from public, anon;
grant execute on function public.cancel_delete_request(text, uuid) to authenticated;

-- 5) Admin decides a request: delete (-> Trash) or keep. Tells the requester.
create or replace function public.resolve_delete_request(p_table text, p_id uuid, p_delete boolean)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_row jsonb;
  v_requester uuid;
  v_label text;
begin
  if not public.is_admin() then raise exception 'Only Admin can decide delete requests'; end if;
  if private.trash_label_column(p_table) is null then raise exception 'Unsupported item type: %', p_table; end if;

  execute format('select to_jsonb(t) from public.%I t where id = $1 and deleted_at is null', p_table) into v_row using p_id;
  if v_row is null then raise exception 'Item not found or already in Trash'; end if;
  v_requester := nullif(v_row->>'delete_requested_by', '')::uuid;
  v_label := coalesce(nullif(v_row->>private.trash_label_column(p_table), ''), 'item');

  if p_delete then
    execute format('update public.%I set deleted_at = now(), deleted_by = auth.uid(), delete_request = false where id = $1', p_table) using p_id;
  else
    execute format('update public.%I set delete_request = false, delete_requested_by = null, delete_requested_at = null, delete_reason = null where id = $1', p_table) using p_id;
  end if;

  if v_requester is not null and v_requester is distinct from (select auth.uid()) then
    insert into public.notifications (user_id, type, title, body, link)
    values (v_requester, 'info',
            format('%s %s: %s', private.trash_entity_label(p_table), case when p_delete then 'deleted' else 'kept' end, v_label),
            case when p_delete then 'Admin approved your delete request.' else 'Admin kept this item — your delete request was declined.' end,
            null);
  end if;
  return case when p_delete then 'trashed' else 'kept' end;
end;
$$;
revoke all on function public.resolve_delete_request(text, uuid, boolean) from public, anon;
grant execute on function public.resolve_delete_request(text, uuid, boolean) to authenticated;

-- 6) only Admin moves things into / out of Trash
create or replace function private.guard_soft_delete()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.deleted_at is distinct from old.deleted_at
     and (select auth.uid()) is not null
     and not public.is_admin() then
    raise exception 'Only Admin can move items to or from Trash. Use Delete to send a request.';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_soft_delete() from public, anon, authenticated;

-- 7) one notification to Admins per new request (replaces the old lead/customer/receipt trigger)
create or replace function private.notify_delete_request()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_label text := coalesce(nullif(to_jsonb(new)->>private.trash_label_column(tg_table_name), ''), 'item');
  v_who text;
begin
  if new.delete_request and not coalesce(old.delete_request, false) then
    select coalesce(full_name, email) into v_who from public.profiles where id = new.delete_requested_by;
    insert into public.notifications (user_id, type, title, body, link)
    select p.id, 'delete_request',
           format('%s delete request: %s', private.trash_entity_label(tg_table_name), v_label),
           format('Requested by %s%s', coalesce(v_who, 'a user'), coalesce(' — ' || new.delete_reason, '')),
           '/trash?view=requests&type=' || tg_table_name
    from public.profiles p
    where p.role = 'admin' and coalesce(p.is_active, true) and p.id is distinct from new.delete_requested_by;
  end if;
  return new;
end;
$$;
revoke all on function private.notify_delete_request() from public, anon, authenticated;

drop trigger if exists trg_notify_lead_delete on public.leads;
drop trigger if exists trg_notify_customer_delete on public.customers;
drop trigger if exists trg_notify_receipt_delete on public.receipts;

do $$
declare t text;
begin
  foreach t in array array['leads','customers','projects','vendors','estimates','estimates_v2','receipts','expenses',
                           'vendor_payments','vendor_bills','digital_approvals','agreements','project_documents'] loop
    execute format('drop trigger if exists trg_guard_soft_delete on public.%I', t);
    execute format('create trigger trg_guard_soft_delete before update of deleted_at on public.%I for each row execute function private.guard_soft_delete()', t);
    execute format('drop trigger if exists trg_notify_delete_request on public.%I', t);
    execute format('create trigger trg_notify_delete_request after update of delete_request on public.%I for each row execute function private.notify_delete_request()', t);
  end loop;
end $$;

-- 8) Trash page counts (Admin): pending requests and items in Trash, per type
create or replace function public.get_trash_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare t text; v jsonb := '{}'::jsonb; r int; d int;
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  foreach t in array array['leads','customers','projects','vendors','estimates','estimates_v2','receipts','expenses',
                           'vendor_payments','vendor_bills','digital_approvals','agreements','project_documents'] loop
    execute format('select count(*) filter (where deleted_at is null and delete_request), count(*) filter (where deleted_at is not null) from public.%I', t)
      into r, d;
    v := v || jsonb_build_object(t, jsonb_build_object('requests', r, 'trash', d));
  end loop;
  return v;
end;
$$;
revoke all on function public.get_trash_counts() from public, anon;
grant execute on function public.get_trash_counts() to authenticated;

-- 9) Trash: which deleted leads were merged into another lead (they must not be restored)
create or replace function public.get_merged_leads(p_ids uuid[])
returns table (dup_lead_id uuid, keep_lead_id uuid, keep_name text, merged_at timestamptz)
language sql
stable
security definer
set search_path to ''
as $$
  select m.dup_lead_id, m.keep_lead_id, trim(l.name), m.merged_at
  from private.lead_merge_log m
  left join public.leads l on l.id = m.keep_lead_id
  where public.is_admin() and m.dup_lead_id = any(p_ids);
$$;
revoke all on function public.get_merged_leads(uuid[]) from public, anon;
grant execute on function public.get_merged_leads(uuid[]) to authenticated;

-- 10) a merged duplicate can never come back from Trash (its history lives on the kept lead)
create or replace function private.block_restore_merged_lead()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if old.deleted_at is not null and new.deleted_at is null
     and exists (select 1 from private.lead_merge_log m where m.dup_lead_id = new.id) then
    raise exception 'This lead was merged into another lead and cannot be restored';
  end if;
  return new;
end;
$$;
revoke all on function private.block_restore_merged_lead() from public, anon, authenticated;
drop trigger if exists trg_block_restore_merged_lead on public.leads;
create trigger trg_block_restore_merged_lead before update of deleted_at on public.leads
  for each row execute function private.block_restore_merged_lead();
