// Data layer for the public careers pages (copied from HRMS), pointed at BMS.
import { supabase } from "@/lib/supabase";
import { compressSelfie } from "@/services/hrService";

const unwrap = ({ data, error }) => { if (error) throw error; return data; };
const newPath = (name) => `applications/${crypto.randomUUID()}/${String(name || "file").replace(/[^\w.-]+/g, "_").slice(-80)}`;

export const listOpenPositions = async () =>
  unwrap(await supabase.from("hr_job_openings").select("id,code,title,department,description,employment_type,experience_required,salary_range,location,work_type,responsibilities,skills,eligibility").eq("status", "open").order("title"));

export async function checkDuplicateApplication(job_opening_id, email, phone) {
  const data = unwrap(await supabase.rpc("hr_check_duplicate_application", { p_job_opening_id: job_opening_id, p_email: email, p_phone: phone }));
  return data?.[0] || null;
}

// CV → private bucket (moved to Drive every night).
export async function uploadFile(file) {
  const path = newPath(file.name);
  unwrap(await supabase.storage.from("hr-cvs").upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false }));
  return path;
}
// Photo (file or camera) → shrunk to ~640 px JPEG, same bucket.
export async function uploadPhoto(fileOrDataUrl) {
  const blob = typeof fileOrDataUrl === "string" ? await (await fetch(fileOrDataUrl)).blob() : fileOrDataUrl;
  const small = await compressSelfie(blob).catch(() => blob);
  const path = newPath("photo.jpg");
  unwrap(await supabase.storage.from("hr-cvs").upload(path, small, { contentType: "image/jpeg", upsert: false }));
  return path;
}

export const submitApplication = async (payload) => unwrap(await supabase.rpc("hr_submit_application_v2", { p: payload }));

export async function checkApplicationStatus(application_number, email, phone) {
  return unwrap(await supabase.rpc("hr_check_application_status", { p_number: application_number.trim(), p_contact: (email || phone || "").trim() })) || null;
}
