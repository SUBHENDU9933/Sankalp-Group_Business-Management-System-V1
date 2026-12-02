import { supabase } from "@/lib/supabase";

// Light columns for the list; `changes` (the big JSON) is loaded only when a row is opened.
const LIST_COLUMNS = "id,action,entity_type,entity_id,entity_label,actor_id,actor_name,actor_email,actor_role,created_at";

const applyFilters = (q, { from, to, actorId, entityType, action, search } = {}) => {
  if (from) q = q.gte("created_at", from);
  if (to) q = q.lte("created_at", to);
  if (actorId && actorId !== "all") q = actorId === "system" ? q.is("actor_id", null) : q.eq("actor_id", actorId);
  if (entityType && entityType !== "all") q = q.eq("entity_type", entityType);
  if (action && action !== "all") q = q.eq("action", action);
  const s = (search || "").replace(/[%,()*]/g, " ").trim();
  if (s) q = q.or(`entity_label.ilike.%${s}%,actor_name.ilike.%${s}%,actor_email.ilike.%${s}%`);
  return q;
};

// One page of the audit log, searched on the server (whole table, not just the latest rows).
export const fetchAuditPage = async ({ page = 0, pageSize = 50, ...filters } = {}) => {
  let q = supabase.from("audit_log").select(LIST_COLUMNS, { count: "exact" });
  q = applyFilters(q, filters).order("created_at", { ascending: false }).range(page * pageSize, page * pageSize + pageSize - 1);
  const { data, error, count } = await q;
  if (error) throw error;
  return { rows: data || [], total: count || 0 };
};

export const fetchAuditChanges = async (id) => {
  const { data, error } = await supabase.from("audit_log").select("changes").eq("id", id).maybeSingle();
  if (error) throw error;
  return data?.changes || {};
};

// For CSV export: up to 5000 rows with the current filters, including changes.
export const fetchAuditForExport = async (filters = {}) => {
  let q = supabase.from("audit_log").select(`${LIST_COLUMNS},changes`);
  q = applyFilters(q, filters).order("created_at", { ascending: false }).limit(5000);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
};

// Admin only: what each user did between two dates (IST), from the lead timeline + audit log.
export const fetchDailyActivity = async ({ from, to, userId } = {}) => {
  const { data, error } = await supabase.rpc("get_daily_activity", {
    p_from: from, p_to: to, p_user: userId && userId !== "all" ? userId : null,
  });
  if (error) throw error;
  return data || { users: [], events: [], event_total: 0 };
};

// Months already moved to Google Drive (Admin only).
export const fetchAuditArchives = async () => {
  const { data, error } = await supabase.from("audit_archives").select("*").order("month", { ascending: false });
  if (error) throw error;
  return data || [];
};

// Archive every month older than 3 months now (normally runs by itself on the 2nd of each month).
export const runAuditArchive = async ({ dryRun = false } = {}) => {
  const { data, error } = await supabase.functions.invoke("audit-archive", { body: { dry_run: dryRun } });
  if (error) {
    let msg = error.message;
    try { const b = await error.context?.json?.(); if (b?.error) msg = b.error; } catch { /* ignore */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
};
