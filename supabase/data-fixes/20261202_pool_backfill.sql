-- Run once on 2026-12-02 after migration 20261201215802 (backup tables:
-- private.backup_20261202_leads_ownership, private.backup_20261202_lead_assignees).

-- a) Active leads with no primary owner but an ACTIVE co-assignee: that person becomes owner.
with cand as (
  select distinct on (l.id) l.id, la.user_id, coalesce(p.full_name, p.email) as name
  from public.leads l
  join public.lead_assignees la on la.lead_id = l.id and la.removed_at is null
  join public.profiles p on p.id = la.user_id and coalesce(p.is_active, true)
  where l.deleted_at is null and l.status not in ('lost','converted') and l.assigned_to is null
  order by l.id, la.added_at asc nulls last
), upd as (
  update public.leads l set assigned_to = c.user_id, updated_at = now()
  from cand c where l.id = c.id
  returning l.id, c.name
)
insert into public.lead_activities(lead_id, type, content, meta, created_by)
select id, 'lead_assigned', format('Lead had no primary owner — co-assignee %s set as owner', name),
       jsonb_build_object('action','pool_backfill_owner_from_coassignee'), null
from upd;

-- b) Leads of already-deactivated employees -> co-assignee or Unassigned pool.
select p.full_name, private.release_user_leads(p.id)
from public.profiles p where coalesce(p.is_active, true) = false;
