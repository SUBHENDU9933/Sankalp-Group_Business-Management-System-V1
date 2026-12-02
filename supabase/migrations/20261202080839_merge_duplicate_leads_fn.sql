-- First version of private.merge_leads (budget handling had a needless cast); superseded by
-- 20261202080928_merge_duplicate_leads_fn_v2.sql, which also holds the full function and the log table.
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
