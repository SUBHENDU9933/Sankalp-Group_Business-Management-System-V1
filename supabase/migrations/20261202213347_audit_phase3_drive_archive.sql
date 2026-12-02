-- Audit log, phase 3 (2026-12-03): monthly archive of audit_log to Google Drive.
-- Keep 3 months in the database; older months go to Drive as CSV (edge function audit-archive).

create table if not exists public.audit_archives (
  month        text primary key,              -- 'YYYY-MM' (IST)
  drive_file_id text not null,
  drive_url    text,
  row_count    integer not null,
  bytes        integer,
  archived_at  timestamptz not null default now(),
  archived_by  uuid references public.profiles(id) on delete set null
);
alter table public.audit_archives enable row level security;
drop policy if exists audit_archives_admin_select on public.audit_archives;
create policy audit_archives_admin_select on public.audit_archives for select to authenticated using (public.is_admin());

-- Secret shared between pg_cron and the edge function.
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'audit_archive_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'audit_archive_token', 'pg_cron -> audit-archive');
  end if;
end $$;

create or replace function public.verify_audit_archive_token(candidate text)
returns boolean language sql stable security definer set search_path to 'public', 'vault' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'audit_archive_token' and decrypted_secret = candidate)
$$;
revoke all on function public.verify_audit_archive_token(text) from public, anon, authenticated;
grant execute on function public.verify_audit_archive_token(text) to service_role;

create or replace function public.invoke_audit_archive()
returns bigint language plpgsql security definer set search_path to 'public', 'extensions', 'vault' as $$
declare request_id bigint; token text;
begin
  select decrypted_secret into token from vault.decrypted_secrets where name = 'audit_archive_token' limit 1;
  if token is null then raise exception 'audit_archive_token is not configured'; end if;
  select net.http_post(
    url := 'https://tbfzxmbvzpszjldupycy.supabase.co/functions/v1/audit-archive',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-cron-token', token),
    body := jsonb_build_object('source', 'supabase_cron'),
    timeout_milliseconds := 120000
  ) into request_id;
  return request_id;
end $$;
revoke all on function public.invoke_audit_archive() from public, anon, authenticated;

-- 2nd of every month, 02:15 IST (20:45 UTC on the 1st).
select cron.unschedule(jobid) from cron.job where jobname = 'sankalp_audit_archive_monthly';
select cron.schedule('sankalp_audit_archive_monthly', '45 20 1 * *', 'select public.invoke_audit_archive()');
