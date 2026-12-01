import { supabase } from "@/lib/supabase";

const BATCH_SIZE = 100;

const attachAssignees = async (rows) => {
  if (!rows.length) return rows;
  const byLead = new Map();
  const ids = rows.map((row) => row.id).filter(Boolean);
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const batch = ids.slice(i, i + BATCH_SIZE);
    const { data, error } = await supabase
      .from("lead_assignees")
      .select("lead_id,user_id,added_at,removed_at,profile:profiles!lead_assignees_user_id_fkey(id,full_name,email)")
      .in("lead_id", batch)
      .is("removed_at", null);
    if (error) throw error;
    for (const item of data || []) {
      const list = byLead.get(item.lead_id) || [];
      list.push(item);
      byLead.set(item.lead_id, list);
    }
  }
  return rows.map((row) => ({ ...row, assignees: byLead.get(row.id) || [] }));
};

// Today's date in India (YYYY-MM-DD), independent of the device's timezone setting.
const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDaysISO = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const fetchAssignedLeadIds = async (userId) => {
  if (!userId) return [];
  const { data, error } = await supabase.from("lead_assignees").select("lead_id").eq("user_id", userId).is("removed_at", null);
  if (error) throw error;
  return (data || []).map((row) => row.lead_id).filter(Boolean);
};

export const fetchLeadSegment = async ({
  segment = "active",
  page = 1,
  pageSize = 100,
  search = "",
  status = "all",
  rm = "all",
  source = "all",
  tag = "all",
  fromDate = "",
  toDate = "",
  followup = "all",
} = {}) => {
  const safePageSize = Math.min(Math.max(Number(pageSize) || 100, 1), 200);
  const safePage = Math.max(Number(page) || 1, 1);
  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;

  let query = supabase
    .from("leads")
    .select("*, assigned_profile:profiles!leads_assigned_to_fkey(id,full_name,email), creator:profiles!leads_created_by_fkey(id,full_name,email), lost_profile:profiles!leads_lost_by_fkey(id,full_name,email)", { count: "exact" })
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (segment === "lost") {
    query = query.eq("status", "lost");
  } else if (segment === "unassigned") {
    // Unassigned pool: live leads with no owner (website leads, deactivated staff's leads).
    query = query.not("status", "in", "(lost,converted)").is("assigned_to", null);
    if (status && status !== "all") query = query.eq("status", status);
  } else if (status === "converted") {
    // Converted leads are only shown on the Active page when explicitly asked for.
    query = query.eq("status", "converted");
  } else {
    // Active Leads = leads someone owns and is working: never lost, never converted,
    // never ownerless (those are in the Unassigned pool).
    query = query.not("status", "in", "(lost,converted)").not("assigned_to", "is", null);
    if (status && status !== "all") query = query.eq("status", status);
  }

  // Follow-up smart views (Active segment only). Dates are India calendar dates.
  if (segment !== "lost" && followup && followup !== "all" && status !== "converted") {
    const today = todayIST();
    if (followup === "nofollowup") query = query.is("next_followup_date", null);
    if (followup === "today") query = query.eq("next_followup_date", today);
    if (followup === "next3") query = query.gte("next_followup_date", today).lt("next_followup_date", addDaysISO(today, 3));
    if (followup === "next7") query = query.gte("next_followup_date", today).lt("next_followup_date", addDaysISO(today, 7));
    if (followup === "overdue") query = query.lt("next_followup_date", today);
  }
  if (source && source !== "all") query = query.eq("source", source);

  if (tag && tag !== "all") {
    if (tag === "website") query = query.ilike("tag", "%website%").not("tag", "ilike", "%repeat%");
    if (tag === "repeat") query = query.ilike("tag", "%repeat%");
    if (tag === "any-website") query = query.ilike("tag", "%website%");
    if (tag === "none") query = query.or("tag.is.null,tag.eq.");
  }

  if (fromDate) query = query.gte("created_at", `${fromDate}T00:00:00`);
  if (toDate) query = query.lte("created_at", `${toDate}T23:59:59.999`);

  const term = String(search || "").trim();
  if (term) {
    // Characters that have meaning inside a PostgREST or() filter are removed so a
    // search like "Flat (2B), Salt Lake" cannot break the query.
    const escaped = term.replace(/[(),"\\]/g, " ").replace(/%/g, "\\%").replace(/\s+/g, " ").trim();
    if (escaped) query = query.or(`name.ilike.%${escaped}%,phone.ilike.%${escaped}%,phone_secondary.ilike.%${escaped}%,location.ilike.%${escaped}%,area.ilike.%${escaped}%,pincode.ilike.%${escaped}%`);
  }

  // Preserve the previous User Wise Filter semantics: primary assignment OR co-assignment.
  // Resolve the selected user's co-assigned lead IDs first, then apply the combined filter
  // in the database query so pagination/count stay correct.
  if (rm && rm !== "all") {
    if (rm === "unassigned") {
      // A primary-unassigned lead is the common case. Exclude co-assigned leads on the
      // returned page after the database filter; no lead data is modified by this path.
      query = query.is("assigned_to", null);
    } else {
      const coAssignedIds = await fetchAssignedLeadIds(rm);
      const primaryFilter = `assigned_to.eq.${rm}`;
      if (coAssignedIds.length) {
        const idFilter = coAssignedIds.join(",");
        query = query.or(`${primaryFilter},id.in.(${idFilter})`);
      } else {
        query = query.eq("assigned_to", rm);
      }
    }
  }

  const { data, count, error } = await query.range(from, to);
  if (error) throw error;

  let rows = await attachAssignees(data || []);
  if (rm === "unassigned") rows = rows.filter((row) => !(row.assignees || []).some((a) => Boolean(a?.user_id || a?.profile?.id)));

  return { rows, count: count || 0, page: safePage, pageSize: safePageSize };
};

// KPI card counts for the Active Leads page, computed in the database (RLS applies).
export const fetchActiveLeadKpis = async () => {
  const { data, error } = await supabase.rpc("get_active_lead_kpis");
  if (error) throw error;
  return data || null;
};

// Every lead matching the current filters, fetched page by page (used for CSV export).
export const fetchAllLeadSegment = async (params = {}) => {
  const pageSize = 200;
  let page = 1;
  let all = [];
  for (;;) {
    const { rows, count } = await fetchLeadSegment({ ...params, page, pageSize });
    all = all.concat(rows);
    if (!rows.length || all.length >= count) break;
    page += 1;
  }
  return all;
};

// Unassigned pool actions (database functions check permissions and write the timeline).
export const claimUnassignedLead = async (leadId) => {
  const { data, error } = await supabase.rpc("claim_unassigned_lead", { p_lead_id: leadId });
  if (error) throw error;
  return data;
};
export const assignUnassignedLead = async (leadId, userId) => {
  const { data, error } = await supabase.rpc("assign_unassigned_lead", { p_lead_id: leadId, p_user_id: userId });
  if (error) throw error;
  return data;
};
export const loseUnassignedLead = async (leadId, reason) => {
  const { data, error } = await supabase.rpc("lose_unassigned_lead", { p_lead_id: leadId, p_reason: reason });
  if (error) throw error;
  return data;
};

export const reviveLostLead = async (leadId, userId, nextStatus = "contacted") => {
  if (!leadId) throw new Error("Lead ID is required");
  const allowed = ["new", "contacted", "site_visit", "quotation_given", "negotiation", "not_contacted", "floor_plan_site_info", "estimate_to_be_created", "need_followup"];
  const status = allowed.includes(nextStatus) ? nextStatus : "contacted";
  const { data, error } = await supabase
    .from("leads")
    .update({ status, is_locked: false, updated_at: new Date().toISOString() })
    .eq("id", leadId)
    .eq("status", "lost")
    .select("*")
    .single();
  if (error) throw error;

  if (userId) {
    const { error: activityError } = await supabase.from("lead_activities").insert([{
      lead_id: leadId,
      type: "status_change",
      content: `Lead revived from lost to ${status.replace(/_/g, " ")}`,
      meta: { from_status: "lost", to_status: status, action: "revive" },
      created_by: userId,
    }]);
    if (activityError) throw activityError;
  }
  return data;
};


export const claimLostLead = async (leadId) => {
  if (!leadId) throw new Error("Lead ID is required");
  const { data, error } = await supabase.rpc("claim_lost_lead", { p_lead_id: leadId });
  if (error) throw error;
  return data;
};
