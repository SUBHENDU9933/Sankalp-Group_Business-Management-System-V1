// Field Visits — Lead Visits and Project Visits are Schedule entries with category lead_visit / project_visit.
// Photos go to the lead's Drive folder (a customer's folder is its converted lead's folder) and are linked to the visit.
import { supabase } from "@/lib/supabase";
import { uploadLeadFile } from "@/services/googleDriveService";
import { compressSelfie, getPosition } from "@/services/hrService";

const unwrap = ({ data, error }) => { if (error) throw error; return data; };

const VISIT_SELECT = "id,title,meeting_type,mode,status,category,start_at,end_at,location_address,location_map_url,location_landmark,location_lat,location_lng,description,owner_id,lead_id,customer_id,project_id,outcome,next_action,next_action_date,lead_stage_after,completed_at,visit_started_at,visit_started_by,visit_lat,visit_lng,visit_accuracy_m,visit_distance_m,is_unplanned,created_at," +
  "lead:leads!schedules_lead_id_fkey(id,name,phone,location,status)," +
  "customer:customers!schedules_customer_id_fkey(id,name,phone,address,linked_lead_id)," +
  "project:projects!schedules_project_id_fkey(id,project_name,location,status)," +
  "owner:profiles!schedules_owner_id_fkey(id,full_name)," +
  "report:schedule_visit_reports(status,submitted_at,updated_at)";

export const PURPOSE = {
  site_visit: "Site visit", measurement_visit: "Measurement", project_review: "Progress check", material_check: "Material check", handover_snag: "Handover / snag check",
};

export const fetchVisits = async ({ category, from, to } = {}) => {
  let q = supabase.from("schedules").select(VISIT_SELECT).is("deleted_at", null).in("category", category ? [category] : ["lead_visit", "project_visit"]).order("start_at", { ascending: true });
  if (from) q = q.gte("start_at", from);
  if (to) q = q.lte("start_at", to);
  return unwrap(await q) || [];
};
export const fetchVisit = async (id) => unwrap(await supabase.from("schedules").select(VISIT_SELECT).eq("id", id).single());

// Which bucket a visit is in, for the chips: today / upcoming / report due / done.
export const visitStage = (v, todayYmd) => {
  const day = new Date(v.start_at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  if (v.status === "completed") return "done";
  if (["customer_cancelled", "team_cancelled", "customer_no_show"].includes(v.status)) return "cancelled";
  if (v.visit_started_at) return "report";           // started, report not submitted yet
  if (day < todayYmd) return "report";                // date passed, nothing recorded
  if (day === todayYmd) return "today";
  return "upcoming";
};

export const nameOf = (v) => v.customer?.name || v.lead?.name || (v.title || "").split(" — ")[0] || "Visit";
export const phoneOf = (v) => v.customer?.phone || v.lead?.phone || null;
export const addressOf = (v) => v.location_address || v.project?.location || v.customer?.address || v.lead?.location || null;
export const mapsLink = (v) => v.location_map_url || (addressOf(v) ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressOf(v))}` : null);
const driveLeadId = (v) => v.lead_id || v.customer?.linked_lead_id || null;

// ---- start visit: selfie + GPS ------------------------------------------------------------
export async function startVisit(v, file) {
  const leadId = driveLeadId(v);
  if (!leadId) throw new Error("This customer has no Drive folder yet. Ask an administrator to link the customer to its lead.");
  const [blob, pos] = await Promise.all([compressSelfie(file, 960, 0.78), getPosition()]);
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const up = await uploadLeadFile({ file: new File([blob], `${day} Visit selfie.jpg`, { type: "image/jpeg" }), leadId, category: "site_photo" });
  const fileId = up?.bms_file_id || up?.id;
  if (!fileId) throw new Error("Selfie upload didn't finish. Try again.");
  const row = unwrap(await supabase.rpc("start_visit", { p_schedule_id: v.id, p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_accuracy: pos?.accuracy ?? null, p_selfie_file_id: fileId }));
  return { row, pos };
}

// ---- photos -------------------------------------------------------------------------------------
export async function addVisitPhoto(v, file, kind = "site_photo", snagId = null) {
  const leadId = driveLeadId(v);
  if (!leadId) throw new Error("This customer has no Drive folder yet.");
  const isImg = /^image\//.test(file.type);
  const body = isImg ? new File([await compressSelfie(file, 1600, 0.8)], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const named = new File([body], `${day} ${body.name}`, { type: body.type });
  const category = kind === "floor_plan" ? "floor_plan" : "site_photo";
  const up = await uploadLeadFile({ file: named, leadId, category });
  const fileId = up?.bms_file_id || up?.id;
  unwrap(await supabase.rpc("link_visit_file", { p_schedule_id: v.id, p_bms_file_id: fileId, p_kind: kind, p_snag_id: snagId }));
  return up;
}
export const visitFiles = async (scheduleId) =>
  unwrap(await supabase.from("schedule_visit_files").select("id,kind,snag_id,created_at,file:bms_files(id,file_name,file_type,drive_file_id,drive_url,lead_id)").eq("schedule_id", scheduleId).order("created_at")) || [];

// ---- report -------------------------------------------------------------------------------------
export const fetchReport = async (scheduleId) => unwrap(await supabase.from("schedule_visit_reports").select("*").eq("schedule_id", scheduleId).maybeSingle());
export const saveReport = async (v, data, nextVisitDate) => {
  const { data: { user } } = await supabase.auth.getUser();
  return unwrap(await supabase.from("schedule_visit_reports").upsert({ schedule_id: v.id, kind: v.category, data, next_visit_date: nextVisitDate || null, updated_by: user?.id, updated_at: new Date().toISOString() }, { onConflict: "schedule_id" }).select().single());
};
export const submitReport = async (v, { outcome, nextAction, nextActionDate, leadStageAfter }) =>
  unwrap(await supabase.rpc("submit_visit_report", { p_schedule_id: v.id, p_outcome: outcome || null, p_next_action: nextAction || null, p_next_action_date: nextActionDate || null, p_lead_stage_after: leadStageAfter || null }));

// ---- snags (project visits) ---------------------------------------------------------------------
export const fetchSnags = async (scheduleId) => unwrap(await supabase.from("schedule_snags").select("*").eq("schedule_id", scheduleId).order("created_at")) || [];
export const addSnag = async (v, { title, ownerText, dueDate }) =>
  unwrap(await supabase.from("schedule_snags").insert({ schedule_id: v.id, project_id: v.project_id, title, owner_text: ownerText || null, due_date: dueDate || null }).select().single());
export const setSnagStatus = async (id, status) =>
  unwrap(await supabase.from("schedule_snags").update({ status, fixed_at: status === "fixed" ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq("id", id).select().single());
export const deleteSnag = async (id) => unwrap(await supabase.from("schedule_snags").delete().eq("id", id));

export { getPosition };

// ---- plan a visit / meeting ------------------------------------------------------------------
export const PURPOSES = {
  lead: { visit: ["site_visit", "measurement_visit"] },
  customer: { visit: ["project_review", "measurement_visit", "material_check", "handover_snag"] },
  meeting: ["office_meeting", "customer_home", "design_presentation", "estimate_discussion", "material_discussion", "follow_up"],
  video: ["video_meeting", "design_presentation", "estimate_discussion"],
};
export const PURPOSE_LABEL = {
  ...PURPOSE, office_meeting: "At our office", customer_home: "At their home", design_presentation: "Design presentation",
  estimate_discussion: "Estimate discussion", material_discussion: "Material discussion", follow_up: "Follow-up", video_meeting: "Video meeting",
};
export const fetchTeam = async () => unwrap(await supabase.from("profiles").select("id,full_name,role").eq("is_active", true).order("full_name")) || [];
export const searchPeople = async (term) => {
  const t = term.trim(); if (t.length < 3) return [];
  const digits = t.replace(/\D/g, "");
  const leadQ = supabase.from("leads").select("id,name,phone,location,status").is("deleted_at", null).limit(6);
  const custQ = supabase.from("customers").select("id,name,phone,address,linked_lead_id").is("deleted_at", null).limit(6);
  const [l, c] = await Promise.all(digits.length >= 5 ? [leadQ.ilike("phone", `%${digits.slice(-10)}%`), custQ.ilike("phone", `%${digits.slice(-10)}%`)] : [leadQ.ilike("name", `%${t}%`), custQ.ilike("name", `%${t}%`)]);
  return [...(c.data || []).map((x) => ({ type: "customer", ...x })), ...(l.data || []).filter((x) => x.status !== "converted").map((x) => ({ type: "lead", ...x }))];
};
export const customerProjects = async (customerId) => unwrap(await supabase.from("projects").select("id,project_name,location,status").eq("customer_id", customerId).is("deleted_at", null).order("created_at", { ascending: false })) || [];
export const createUnplannedVisit = async ({ leadId, customerId, projectId, meetingType, address }) =>
  unwrap(await supabase.rpc("create_unplanned_visit", { p_lead_id: leadId || null, p_customer_id: customerId || null, p_project_id: projectId || null, p_meeting_type: meetingType, p_address: address || null }));
