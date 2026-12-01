import { supabase } from "@/lib/supabase";
import { pushToAllAdmins } from "@/services/notificationService";

const CUSTOMER_SELECT = `*, creator:profiles!customers_created_by_fkey(id,full_name,email,role), assigned_profile:profiles!customers_assigned_to_fkey(id,full_name,email,role), assignees:customer_assignees(user_id,assigned_by,added_at,profile:profiles!customer_assignees_user_id_fkey(id,full_name,email,role))`;

export const fetchCustomers = async () => {
  const { data, error } = await supabase
    .from("customers")
    .select(CUSTOMER_SELECT)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error && /deleted_at/i.test(error.message)) {
    const r = await supabase.from("customers")
      .select(CUSTOMER_SELECT)
      .order("created_at", { ascending: false });
    if (r.error) throw r.error; return r.data || [];
  }
  if (error) throw error;
  return data || [];
};

export const createCustomer = async (payload, userId) => {
  const { data, error } = await supabase
    .from("customers")
    .insert([{ ...payload, created_by: userId }])
    .select("*")
    .single();
  if (error) throw error;
  return data;
};

export const updateCustomer = async (id, payload) => {
  const { data, error } = await supabase
    .from("customers")
    .update(payload)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data;
};

export const addCustomerAssignee = async (customerId, userId, assignedBy) => {
  const { data, error } = await supabase
    .from("customer_assignees")
    .insert([{ customer_id: customerId, user_id: userId, assigned_by: assignedBy }])
    .select("*")
    .single();
  if (error) throw error;
  return data;
};

export const removeCustomerAssignee = async (customerId, userId) => {
  const { error } = await supabase
    .from("customer_assignees")
    .delete()
    .eq("customer_id", customerId)
    .eq("user_id", userId);
  if (error) throw error;
};

export const requestDeleteCustomer = async (id, _userId) => {
  const { error } = await supabase.rpc("request_delete_customer", { p_id: id });
  if (error) throw error;
  const { data: cust } = await supabase.from("customers").select("name").eq("id", id).maybeSingle();
  await pushToAllAdmins({
    type: "delete_request",
    title: `Customer delete request: ${cust?.name || ""}`,
    body: "Awaiting your approval in /approvals",
    link: "/approvals",
  });
};

export const cancelDeleteCustomer = async (id) => {
  const { error } = await supabase.rpc("cancel_delete_customer", { p_id: id });
  if (error) throw error;
};

export const adminDeleteCustomer = async (id, userId) => {
  const { error } = await supabase.from("customers")
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId })
    .eq("id", id);
  if (error) throw error;
};

export const fetchCustomerById = async (id) => {
  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
};

// ---- Customer section (2026-12-02) ----

// KPI cards: counts of visible customers; money only for customers the user may see
// (admin, owner, co-assignees) — enforced in the database function.
export const fetchCustomerKpis = async () => {
  const { data, error } = await supabase.rpc("get_customer_kpis");
  if (error) throw error;
  return data || null;
};

export const fetchCustomerDetail = async (id) => {
  const { data, error } = await supabase.from("customers").select(CUSTOMER_SELECT).eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
};

// { allowed:false } or { allowed:true, project_value, collected, outstanding, receipts[] }
export const fetchCustomerMoney = async (id) => {
  const { data, error } = await supabase.rpc("get_customer_money", { p_customer_id: id });
  if (error) throw error;
  return data || { allowed: false };
};

// Everything shown on the Customer details page, fetched in parallel. Each part
// tolerates its own failure so one missing permission does not blank the page.
export const fetchCustomerRelated = async (customer) => {
  const leadId = customer?.linked_lead_id || null;
  const safe = async (p) => { try { const { data, error } = await p; if (error) throw error; return data || []; } catch (_) { return []; } };
  const [projects, agreements, approvals, schedules, timeline, est1, est2] = await Promise.all([
    safe(supabase.from("projects").select("id,project_name,location,status,total_value,start_date,end_date,created_at").eq("customer_id", customer.id).is("deleted_at", null).order("created_at", { ascending: false })),
    safe(supabase.from("agreements").select("id,title,status,signed_at,created_at,project_name").eq("customer_id", customer.id).is("deleted_at", null).order("created_at", { ascending: false })),
    safe(supabase.from("digital_approvals").select("id,subject,status,created_at,response_at,project_name").eq("customer_id", customer.id).is("deleted_at", null).order("created_at", { ascending: false })),
    safe(leadId
      ? supabase.from("schedules").select("id,title,meeting_type,status,start_at,outcome").is("deleted_at", null).or(`customer_id.eq.${customer.id},lead_id.eq.${leadId}`).order("start_at", { ascending: false })
      : supabase.from("schedules").select("id,title,meeting_type,status,start_at,outcome").is("deleted_at", null).eq("customer_id", customer.id).order("start_at", { ascending: false })),
    safe(leadId ? supabase.from("lead_activities").select("id,type,content,created_at,creator:profiles!lead_activities_created_by_fkey(full_name,email)").eq("lead_id", leadId).order("created_at", { ascending: false }).limit(300) : Promise.resolve({ data: [] })),
    safe(leadId ? supabase.from("estimates").select("id,estimate_no,final_amount,status,created_at").eq("lead_id", leadId).is("deleted_at", null) : Promise.resolve({ data: [] })),
    safe(leadId ? supabase.from("estimates_v2").select("id,estimate_no,final_amount,status,created_at").eq("lead_id", leadId).is("deleted_at", null) : Promise.resolve({ data: [] })),
  ]);
  const estimates = [...est1.map((e) => ({ ...e, version: 1 })), ...est2.map((e) => ({ ...e, version: 2 }))]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return { projects, agreements, approvals, schedules, timeline, estimates };
};
