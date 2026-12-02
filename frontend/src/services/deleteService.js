import { supabase } from "@/lib/supabase";

// One Delete for every item type (agreed with Subhendu 2026-12-03):
//  * Admin  -> the item goes straight to Trash.
//  * RE/RM  -> a delete request (optional reason). The item stays, marked "Deletion pending",
//              until Admin deletes or keeps it from Trash > Delete Requests.
// The database decides (public.delete_or_request) and blocks anyone but Admin from trashing.

let roleCache = null;
supabase.auth.onAuthStateChange(() => { roleCache = null; });

const myRole = async () => {
  if (roleCache) return roleCache;
  const { data: { user } = {} } = await supabase.auth.getUser();
  if (!user) throw new Error("Authentication required");
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  roleCache = String(data?.role || "").toLowerCase();
  return roleCache;
};

// Returns "trashed" (Admin), "requested" (RE/RM) or "cancelled" (the user closed the reason box).
export const deleteItem = async (table, id) => {
  let reason = null;
  if ((await myRole()) !== "admin") {
    reason = window.prompt("Send a delete request to Admin.\nReason (optional):", "");
    if (reason === null) return "cancelled";
  }
  const { data, error } = await supabase.rpc("delete_or_request", { p_table: table, p_id: id, p_reason: reason });
  if (error) throw error;
  return data;
};

export const cancelDeleteRequestFor = async (table, id) => {
  const { error } = await supabase.rpc("cancel_delete_request", { p_table: table, p_id: id });
  if (error) throw error;
};

// Admin: decide a pending request. deleteIt=true -> Trash, false -> keep the item.
export const resolveDeleteRequest = async (table, id, deleteIt) => {
  const { data, error } = await supabase.rpc("resolve_delete_request", { p_table: table, p_id: id, p_delete: !!deleteIt });
  if (error) throw error;
  return data;
};

export const deleteMessage = (result) =>
  result === "requested" ? "Delete request sent to Admin" : "Moved to Trash";

// Many items at once (bulk bar). One reason box for all. Returns { trashed, requested, failed, cancelled }.
export const deleteItems = async (table, ids) => {
  const out = { trashed: 0, requested: 0, failed: [], cancelled: false };
  if (!ids?.length) return out;
  let reason = null;
  if ((await myRole()) !== "admin") {
    reason = window.prompt(`Send a delete request to Admin for ${ids.length} item(s).\nReason (optional):`, "");
    if (reason === null) { out.cancelled = true; return out; }
  }
  for (const id of ids) {
    const { data, error } = await supabase.rpc("delete_or_request", { p_table: table, p_id: id, p_reason: reason });
    if (error) out.failed.push({ id, message: error.message });
    else if (data === "trashed") out.trashed += 1;
    else out.requested += 1;
  }
  return out;
};

export const bulkDeleteMessage = ({ trashed, requested, failed }) =>
  [trashed && `${trashed} moved to Trash`, requested && `${requested} delete request(s) sent to Admin`, failed?.length && `${failed.length} failed`]
    .filter(Boolean).join(" · ") || "Nothing changed";
