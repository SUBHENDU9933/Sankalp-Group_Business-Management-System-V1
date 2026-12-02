-- One row per archive file (a month can get a second file if late rows ever appear). Table is empty.
alter table public.audit_archives drop constraint if exists audit_archives_pkey;
alter table public.audit_archives add column if not exists id uuid not null default gen_random_uuid();
alter table public.audit_archives add primary key (id);
alter table public.audit_archives add column if not exists file_name text;
create unique index if not exists audit_archives_drive_file_id_key on public.audit_archives (drive_file_id);
create index if not exists audit_archives_month_idx on public.audit_archives (month desc);
