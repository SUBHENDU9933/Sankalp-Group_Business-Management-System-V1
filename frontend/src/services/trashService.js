import { supabase } from "@/lib/supabase";
import { formatINR } from "@/utils/format";
import { resolveDeleteRequest } from "@/services/deleteService";
import { DRIVE_FN } from "@/services/googleDriveService";

// Every item type that can be deleted. Order = order of the tabs on the Trash page.
// `info(row)` is the small grey line under the name; `open(row)` is where "Open" goes.
const people = (t) =>
  `requester:profiles!${t}_delete_requested_by_fkey(id,full_name,email), deleted_profile:profiles!${t}_deleted_by_fkey(id,full_name,email)`;

export const TRASH_ENTITIES = [
  { key: "leads", label: "Leads", labelField: "name",
    select: `*, ${people("leads")}, creator:profiles!leads_created_by_fkey(id,full_name,email), assigned_profile:profiles!leads_assigned_to_fkey(id,full_name,email)`,
    info: (r) => [r.phone, r.status?.replaceAll("_", " "), r.assigned_profile?.full_name].filter(Boolean).join(" · ") },
  { key: "customers", label: "Customers", labelField: "name",
    select: `*, ${people("customers")}, creator:profiles!customers_created_by_fkey(id,full_name,email)`,
    info: (r) => [r.phone, r.address].filter(Boolean).join(" · "), open: (r) => `/customers/${r.id}` },
  { key: "projects", label: "Projects", labelField: "project_name",
    select: `*, ${people("projects")}, customer:customers!projects_customer_id_fkey(id,name), creator:profiles!projects_created_by_fkey(id,full_name,email)`,
    info: (r) => [r.customer?.name, r.total_value ? formatINR(r.total_value) : null, r.status].filter(Boolean).join(" · "), open: (r) => `/projects/${r.id}` },
  { key: "receipts", label: "Receipts", labelField: "receipt_no",
    select: `*, ${people("receipts")}, creator:profiles!receipts_created_by_fkey(id,full_name,email), customer:customers(id,name)`,
    info: (r) => [formatINR(r.amount), r.payment_purpose, r.customer?.name].filter(Boolean).join(" · ") },
  { key: "estimates", label: "Estimates", labelField: "estimate_no",
    select: `*, ${people("estimates")}, creator:profiles!estimates_created_by_fkey(id,full_name,email), lead:leads(id,name)`,
    info: (r) => [r.lead?.name, r.status].filter(Boolean).join(" · ") },
  { key: "estimates_v2", label: "Estimates V2", labelField: "estimate_no",
    select: `*, ${people("estimates_v2")}, lead:leads(id,name)`,
    info: (r) => [r.lead?.name, r.status].filter(Boolean).join(" · ") },
  { key: "expenses", label: "Expenses", labelField: "note",
    select: `*, ${people("expenses")}, creator:profiles!expenses_created_by_fkey(id,full_name,email), project:projects(id,project_name)`,
    info: (r) => [formatINR(r.amount), r.project?.project_name].filter(Boolean).join(" · ") },
  { key: "vendors", label: "Vendors", labelField: "name",
    select: `*, ${people("vendors")}, creator:profiles!vendors_created_by_fkey(id,full_name,email)`,
    info: (r) => [r.phone, r.category].filter(Boolean).join(" · "), open: (r) => `/vendors/${r.id}` },
  { key: "vendor_payments", label: "Vendor Payments", labelField: "note",
    select: `*, ${people("vendor_payments")}, vendor:vendors(id,name), project:projects(id,project_name), creator:profiles!vendor_payments_created_by_fkey(id,full_name,email)`,
    info: (r) => [formatINR(r.amount), r.vendor?.name, r.project?.project_name].filter(Boolean).join(" · ") },
  { key: "vendor_bills", label: "Vendor Bills", labelField: "title",
    select: `*, ${people("vendor_bills")}, vendor:vendors(id,name), project:projects(id,project_name), creator:profiles!vendor_bills_created_by_fkey(id,full_name,email)`,
    info: (r) => [formatINR(r.amount), r.vendor?.name, r.project?.project_name].filter(Boolean).join(" · ") },
  { key: "agreements", label: "Agreements", labelField: "title",
    select: `*, ${people("agreements")}, creator:profiles!agreements_created_by_fkey(id,full_name,email), customer:customers!agreements_customer_id_fkey(id,name)`,
    info: (r) => [r.customer?.name, r.status].filter(Boolean).join(" · ") },
  { key: "digital_approvals", label: "Digital Approvals", labelField: "subject",
    select: `*, ${people("digital_approvals")}, creator:profiles!digital_approvals_created_by_fkey(id,full_name,email)`,
    info: (r) => [r.status].filter(Boolean).join(" · ") },
  { key: "project_documents", label: "Project Documents", labelField: "name",
    select: `*, ${people("project_documents")}, uploader:profiles!project_documents_uploaded_by_fkey(id,full_name,email)`,
    info: (r) => [r.category].filter(Boolean).join(" · ") },
];

export const entityOf = (key) => TRASH_ENTITIES.find((e) => e.key === key);

const run = async (ent, build) => {
  // Rich select first; if a join is missing on this schema, fall back to the plain row.
  let { data, error } = await build(supabase.from(ent.key).select(ent.select));
  if (error && /column|relationship|schema cache/i.test(error.message)) {
    const r = await build(supabase.from(ent.key).select("*"));
    if (r.error) throw r.error;
    data = r.data;
  } else if (error) throw error;
  return data || [];
};

// Counts for every tab: { leads: { requests, trash }, ... } (Admin only).
export const fetchTrashCounts = async () => {
  const { data, error } = await supabase.rpc("get_trash_counts");
  if (error) throw error;
  return data || {};
};

// Items with a pending delete request (still live).
export const listRequests = async (key) =>
  run(entityOf(key), (q) => q.eq("delete_request", true).is("deleted_at", null).order("delete_requested_at", { ascending: false, nullsFirst: false }));

// Items in Trash.
export const listTrash = async (key) => {
  const rows = await run(entityOf(key), (q) => q.not("deleted_at", "is", null).order("deleted_at", { ascending: false }));
  if (key === "leads" && rows.length) {
    // Duplicates that were merged into another lead can't be restored: say where they went.
    const { data } = await supabase.rpc("get_merged_leads", { p_ids: rows.map((r) => r.id) });
    const merged = Object.fromEntries((data || []).map((m) => [m.dup_lead_id, m]));
    rows.forEach((r) => { if (merged[r.id]) r.merged_into = merged[r.id]; });
  }
  return rows;
};

const notifyChanged = () => window.dispatchEvent(new Event("trash-changed"));

export const decideRequests = async (key, ids, deleteIt) => {
  const failed = [];
  for (const id of ids) {
    try { await resolveDeleteRequest(key, id, deleteIt); } catch (e) { failed.push(e.message); }
  }
  notifyChanged();
  if (failed.length) throw new Error(`${failed.length} of ${ids.length} failed: ${failed[0]}`);
};

export const restoreItems = async (key, ids) => {
  const { data, error } = await supabase.from(key)
    .update({ deleted_at: null, deleted_by: null, delete_request: false })
    .in("id", ids)
    .select("id");
  notifyChanged();
  if (error) throw error;
  if (!data?.length) throw new Error("Nothing was restored.");
};

const friendlyPurgeError = (e) => {
  if (e?.code === "23503" || /foreign key|violates/i.test(e?.message || "")) {
    return new Error("Can't delete permanently: other records still use this item (for example receipts, estimates or a customer). Remove or move those first.");
  }
  return e;
};

// Permanently delete.
// Leads go through the Drive function, which also sends the lead's Drive folder to Drive's own trash
// (recoverable there for 30 days) and puts it back if the delete fails. A converted lead's folder
// belongs to the customer and is never touched.
export const purgeItems = async (key, ids) => {
  if (key === "leads") {
    let deleted = 0, driveWarnings = 0;
    const failed = [];
    for (const id of ids) {
      const { data, error } = await supabase.functions.invoke(DRIVE_FN, { body: { action: "purge_lead", lead_id: id } });
      if (error || data?.error) {
        let msg = data?.error || error?.message;
        try { const b = await error?.context?.json?.(); if (b?.error) msg = b.code === "23503" ? friendlyPurgeError(b).message : b.error; } catch { /* ignore */ }
        failed.push(msg);
      } else {
        deleted += data?.deleted || 0;
        if (data?.drive_warning) driveWarnings += 1;
      }
    }
    notifyChanged();
    if (failed.length && !deleted) throw new Error(failed[0]);
    if (failed.length) throw new Error(`${deleted} deleted, ${failed.length} failed: ${failed[0]}`);
    return { deleted, driveWarnings };
  }
  const { data, error } = await supabase.from(key).delete().in("id", ids).select("id");
  notifyChanged();
  if (error) throw friendlyPurgeError(error);
  if (!data?.length) throw new Error("Nothing was deleted.");
  return { deleted: data.length, driveWarnings: 0 };
};
