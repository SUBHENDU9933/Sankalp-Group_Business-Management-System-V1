import { DRIVE_FN } from "@/services/googleDriveService";
import { supabase } from "@/lib/supabase";
import { pushToAllAdmins } from "@/services/notificationService";

const attachLeadAssignees = async (leads) => {
  const rows = leads || [];
  if (!rows.length) return rows;

  const leadIds = rows.map((lead) => lead.id).filter(Boolean);
  const byLead = new Map();

  // Keep each PostgREST request small. Admins can have hundreds/thousands of
  // leads, and one huge `.in("lead_id", leadIds)` request can exceed URL/request
  // limits and return 400 Bad Request. Batching also preserves the co-assignee
  // data required by User Wise Filter without changing RLS or the database.
  const batchSize = 100;
  for (let i = 0; i < leadIds.length; i += batchSize) {
    const batch = leadIds.slice(i, i + batchSize);
    const { data: assignees, error } = await supabase
      .from("lead_assignees")
      .select("lead_id,user_id,added_at,profile:profiles!lead_assignees_user_id_fkey(id,full_name,email)")
      .in("lead_id", batch)
      // Only the current team: people removed from a lead must not show as assignees.
      .is("removed_at", null);

    // Never silently turn an assignment-query failure into an empty assignee list.
    // Doing that makes assigned leads look unassigned and breaks User Wise Filter.
    if (error) throw error;

    for (const row of assignees || []) {
      const list = byLead.get(row.lead_id) || [];
      list.push(row);
      byLead.set(row.lead_id, list);
    }
  }

  return rows.map((lead) => ({
    ...lead,
    assignees: byLead.get(lead.id) || [],
  }));
};

const fetchLeadRows = async (includeDeletedFilter = true, filters = {}) => {
  let q = supabase
    .from("leads")
    .select(
      "*, assigned_profile:profiles!leads_assigned_to_fkey(id,full_name,email), creator:profiles!leads_created_by_fkey(id,full_name,email)"
    )
    .order("created_at", { ascending: false });

  if (includeDeletedFilter) q = q.is("deleted_at", null);
  if (filters.status) q = q.eq("status", filters.status);
  if (filters.includeDeleteRequested === false) q = q.eq("delete_request", false);

  const { data, error } = await q;
  if (error) throw error;
  return data || [];
};

export const fetchLeads = async (filters = {}) => {
  let rows;
  try {
    rows = await fetchLeadRows(true, filters);
  } catch (error) {
    // Keep compatibility with older databases where deleted_at may not exist.
    if (!/deleted_at/i.test(error.message || "")) throw error;
    rows = await fetchLeadRows(false, filters);
  }

  // Fetch lead_assignees separately instead of using a nested PostgREST relation.
  // This keeps assignment state reliable for both the table and User Wise Filter.
  return attachLeadAssignees(rows);
};

export const addLeadAssignee = async (leadId, userId, addedBy) => {
  const { error } = await supabase
    .from("lead_assignees")
    .insert([{ lead_id: leadId, user_id: userId, assigned_by: addedBy }]);
  if (error && !/duplicate key/i.test(error.message)) throw error;
};

export const removeLeadAssignee = async (leadId, userId) => {
  const { error } = await supabase
    .from("lead_assignees")
    .delete()
    .eq("lead_id", leadId)
    .eq("user_id", userId);
  if (error) throw error;
};

export const bulkAddCoAssignee = async (leadIds, userId, addedBy) => {
  if (!leadIds?.length || !userId) return 0;
  const rows = leadIds.map((lead_id) => ({ lead_id, user_id: userId, assigned_by: addedBy }));
  const { error } = await supabase
    .from("lead_assignees")
    .upsert(rows, { onConflict: "lead_id,user_id", ignoreDuplicates: true });
  if (error) throw error;
  return rows.length;
};

// Duplicate-phone check for the New Lead form: where the number already is, and who handles it.
export const checkLeadPhone = async (phone, excludeId = null) => {
  if (!phone || String(phone).replace(/\D/g, "").length < 10) return [];
  const { data, error } = await supabase.rpc("check_lead_phone", { p_phone: phone, p_exclude: excludeId });
  if (error) throw error;
  return data || [];
};

export const createLead = async (payload, _userId) => {
  // Use the live Supabase Auth identity. Do not trust a caller-supplied creator id.
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user?.id) throw authError || new Error("Your login session has expired. Please sign in again.");

  // Do not use INSERT ... RETURNING (.select()) here. The lead SELECT policy
  // delegates to a helper that reads the leads table, and PostgreSQL can evaluate
  // that helper before the just-inserted row is visible. That produces the misleading
  // "new row violates row-level security" error even though INSERT itself is allowed.
  // Insert first, then read the row in a separate authenticated SELECT.
  const leadId = crypto.randomUUID();
  const { error } = await supabase
    .from("leads")
    .insert([{ ...payload, id: leadId, created_by: user.id }]);
  if (error) throw error;

  const { data, error: fetchError } = await supabase
    .from("leads")
    .select("*")
    .eq("id", leadId)
    .single();
  if (fetchError) throw fetchError;
  return data;
};

export const updateLead = async (id, payload) => {
  const { data, error } = await supabase
    .from("leads")
    .update(payload)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data;
};

export const bulkUpdateLeads = async (ids, payload) => {
  if (!ids?.length) return 0;
  const { data, error } = await supabase
    .from("leads")
    .update(payload)
    .in("id", ids)
    .select("id");
  if (error) throw error;
  return data?.length || 0;
};

export const bulkInsertLeads = async (rows, _userId) => {
  if (!rows?.length) return { inserted: 0, skipped: 0, errors: [] };
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user?.id) throw authError || new Error("Your login session has expired. Please sign in again.");

  // Duplicate check against ALL leads (not only the ones this user can see), on the
  // last 10 digits so "+91 98300 12345" and "9830012345" count as the same number.
  const phoneKey = (p) => {
    const d = String(p || "").replace(/\D/g, "");
    return d.length >= 10 ? d.slice(-10) : "";
  };
  const candidates = [...new Set(rows.flatMap((r) => [r.phone, r.phone_secondary]).map(phoneKey).filter(Boolean))];
  const seen = new Set();
  for (let i = 0; i < candidates.length; i += 500) {
    const { data: hits, error: e1 } = await supabase.rpc("find_existing_lead_phones", { p_phones: candidates.slice(i, i + 500) });
    if (e1) throw e1;
    (hits || []).forEach((h) => seen.add(h.phone_key));
  }
  const toInsert = [];
  let skipped = 0;
  for (const r of rows) {
    const keys = [phoneKey(r.phone), phoneKey(r.phone_secondary)].filter(Boolean);
    if (keys.some((k) => seen.has(k))) { skipped += 1; continue; }
    keys.forEach((k) => seen.add(k));
    toInsert.push({ ...r, created_by: user.id });
  }
  if (!toInsert.length) return { inserted: 0, skipped, errors: [] };
  let inserted = 0;
  const errors = [];
  for (let i = 0; i < toInsert.length; i += 100) {
    const slice = toInsert.slice(i, i + 100);
    // Bulk INSERT must also avoid RETURNING because the same lead SELECT RLS
    // helper can reject the response row during the insert statement.
    const { error } = await supabase.from("leads").insert(slice);
    if (error) errors.push(error.message);
    else inserted += slice.length;
  }
  return { inserted, skipped, errors };
};

export const updateLeadStatus = async (id, status, _userId) => {
  // Timeline status events are written by the database trigger so every
  // status change is captured consistently across the BMS.
  return updateLead(id, { status });
};

export const requestDelete = async (id, _userId) => {
  const { error } = await supabase.rpc("request_delete_lead", { p_id: id });
  if (error) throw error;
  const { data: lead } = await supabase.from("leads").select("name").eq("id", id).maybeSingle();
  await pushToAllAdmins({
    type: "delete_request",
    title: `Lead delete request: ${lead?.name || ""}`,
    body: "Awaiting your approval in /approvals",
    link: "/approvals",
  });
};

export const cancelDeleteRequest = async (id) => {
  const { error } = await supabase.rpc("cancel_delete_lead", { p_id: id });
  if (error) throw error;
};

export const adminDeleteLead = async (id, userId) => {
  // Physical Drive deletion must succeed before the Lead is marked deleted.
  // This prevents orphaned customer folders and accidental data loss.
  const { data: driveResult, error: driveError } = await supabase.functions.invoke(DRIVE_FN, {
    body: { action: "delete_lead_folder", lead_id: id },
  });
  if (driveError) {
    let message = driveError.message;
    try { const details = await driveError.context?.json?.(); message = details?.error || message; } catch (_) {}
    throw new Error(message || "Google Drive folder could not be deleted. Lead was not deleted.");
  }
  if (driveResult?.success !== true) {
    throw new Error("Google Drive folder deletion was not confirmed. Lead was not deleted.");
  }

  const { error } = await supabase.from("leads")
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId })
    .eq("id", id);
  if (error) throw error;
};

// Lead → Customer, in ONE database transaction (convert_lead_to_customer):
// customer + project + receipts + lead lock. Requires a Token/Advance receipt on the lead.
// The Google Drive folder move runs afterwards; if it fails the customer still exists and
// the move can be retried, so it is reported as a warning instead of an error.
export const convertLeadToCustomer = async (lead, _userId, { customer = {}, project = {} } = {}) => {
  const { data, error } = await supabase.rpc("convert_lead_to_customer", {
    p_lead_id: lead.id,
    p_customer: customer,
    p_project: project,
  });
  if (error) throw error;
  const result = { ...(data || {}), driveWarning: null };
  try {
    const { data: moveResult, error: moveError } = await supabase.functions.invoke(DRIVE_FN, {
      body: { action: "move_lead_to_customer", lead_id: lead.id, customer_id: result.customer_id },
    });
    if (moveError || moveResult?.success !== true) {
      let message = moveError?.message || "Drive folder move was not confirmed";
      try { const details = await moveError?.context?.json?.(); message = details?.error || message; } catch (_) {}
      result.driveWarning = message;
    }
  } catch (e) {
    result.driveWarning = e.message || "Drive folder move failed";
  }
  return result;
};

// Data the Convert wizard needs: receipts taken while this was a lead, and the
// latest approved/sent estimate value (V1 or V2) to suggest the project value.
export const fetchConversionContext = async (leadId) => {
  const [rec, v1, v2] = await Promise.all([
    supabase.from("receipts").select("id,receipt_no,amount,payment_purpose,payment_mode,created_at").eq("lead_id", leadId).is("deleted_at", null).order("created_at", { ascending: false }),
    supabase.from("estimates").select("id,estimate_no,final_amount,status,created_at").eq("lead_id", leadId).is("deleted_at", null).order("created_at", { ascending: false }),
    supabase.from("estimates_v2").select("id,estimate_no,final_amount,status,created_at").eq("lead_id", leadId).is("deleted_at", null).order("created_at", { ascending: false }),
  ]);
  if (rec.error) throw rec.error;
  const estimates = [...(v1.data || []), ...(v2.data || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const best = estimates.find((e) => String(e.status || "").toLowerCase() === "approved")
    || estimates.find((e) => String(e.status || "").toLowerCase() === "sent")
    || null;
  return { receipts: rec.data || [], estimates, suggestedEstimate: best };
};

// All non-deleted leads without profile joins or assignee look-ups, fetched in
// 1,000-row pages so nothing is cut off. For dropdowns (Receipts, Agreements).
export const fetchLeadsLite = async ({ excludeStatuses = [] } = {}) => {
  const pageSize = 1000;
  let from = 0;
  let all = [];
  for (;;) {
    let q = supabase.from("leads").select("*").is("deleted_at", null).order("created_at", { ascending: false }).range(from, from + pageSize - 1);
    if (excludeStatuses.length) q = q.not("status", "in", `(${excludeStatuses.join(",")})`);
    const { data, error } = await q;
    if (error) throw error;
    all = all.concat(data || []);
    if (!data || data.length < pageSize) break;
    from += pageSize;
  }
  return all;
};

// Lightweight lead list for pickers (e.g. Digital Approvals). Active leads only —
// lost and converted leads are hidden. Visibility is scoped by Supabase RLS.
export const fetchLeadOptions = async () => {
  // Paged in 1,000-row chunks so the list is never silently cut off as leads grow.
  const pageSize = 1000;
  let from = 0;
  let all = [];
  for (;;) {
    const { data, error } = await supabase
      .from("leads")
      .select("id,name,phone,email,location,area,project_type,requirement,status")
      .is("deleted_at", null)
      .not("status", "in", "(lost,converted)")
      .order("created_at", { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    all = all.concat(data || []);
    if (!data || data.length < pageSize) break;
    from += pageSize;
  }
  return all;
};
