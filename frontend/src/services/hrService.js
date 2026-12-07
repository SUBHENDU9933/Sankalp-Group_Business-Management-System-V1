// People & HR — data access. All money reads go through logged RPCs; the database enforces
// who can see what (admin / self / RM for own REs) and requires an HR PIN unlock.
import { supabase } from "@/lib/supabase";

const unwrap = ({ data, error }) => { if (error) throw error; return data; };

// IST calendar helpers
export const istNow = () => new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const todayIST = () => ymd(istNow());
export const monthRange = (year, month) => {
  const last = new Date(year, month, 0).getDate();
  return { from: `${year}-${String(month).padStart(2, "0")}-01`, to: `${year}-${String(month).padStart(2, "0")}-${String(last).padStart(2, "0")}`, days: last };
};
export const inr = (n) => (n == null || Number.isNaN(Number(n)) ? "—" : `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`);
export const timeIST = (t) => (t ? new Date(t).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }) : "—");

// ---- PIN -------------------------------------------------------------------
export const pinStatus = async () => unwrap(await supabase.rpc("hr_pin_status"));
export const unlockPin = async (pin) => unwrap(await supabase.rpc("hr_unlock", { p_pin: pin }));
export const touchUnlock = async () => unwrap(await supabase.rpc("hr_touch"));
export const lockNow = async () => unwrap(await supabase.rpc("hr_lock"));
export const setPinWithCode = async (code, pin) => unwrap(await supabase.rpc("hr_set_pin_with_code", { p_code: code.trim().toUpperCase(), p_new_pin: pin }));
export const changePin = async (oldPin, newPin) => unwrap(await supabase.rpc("hr_change_pin", { p_old_pin: oldPin, p_new_pin: newPin }));
export const issuePinCode = async (userId) => unwrap(await supabase.rpc("hr_admin_issue_pin_code", { p_user_id: userId }));
export const generateRecoveryCodes = async () => unwrap(await supabase.rpc("hr_admin_generate_recovery_codes"));

// ---- today's check-in (no PIN needed) ----------------------------------------
export const myCheckInToday = async () =>
  unwrap(await supabase.from("hr_attendance").select("id,employee_id,date,status,check_in_at,legacy_selfie_url,selfie_thumb_url,selfie_fallback_path,selfie_drive_file_id,location_label,is_admin_entry,under_review,notes").eq("date", todayIST()).maybeSingle());

// ---- people ------------------------------------------------------------------
export const listEmployees = async () =>
  unwrap(await supabase.from("hr_employees").select("id,profile_id,employee_code,full_name,email,phone,designation,department,joining_date,status,photo_url,profiles:profile_id(role,email,is_active)").order("status").order("full_name"));
export const myEmployee = async (profileId) =>
  unwrap(await supabase.from("hr_employees").select("*").eq("profile_id", profileId).maybeSingle());
export const updateEmployee = async (id, patch) =>
  unwrap(await supabase.from("hr_employees").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select().single());

// ---- attendance --------------------------------------------------------------
export const attendanceRange = async (from, to, employeeId) => {
  let q = supabase.from("hr_attendance").select("id,employee_id,date,status,check_in_at,location_label,distance_m,is_admin_entry,under_review,legacy_selfie_url,selfie_thumb_url,selfie_fallback_path,selfie_drive_file_id,notes").gte("date", from).lte("date", to).order("date");
  if (employeeId) q = q.eq("employee_id", employeeId);
  return unwrap(await q);
};
export const holidaysRange = async (from, to) =>
  unwrap(await supabase.from("hr_holidays").select("holiday_date,title").gte("holiday_date", from).lte("holiday_date", to));

// ---- money (logged) -----------------------------------------------------------
export const liveSalary = async (employeeId, year, month) =>
  (unwrap(await supabase.rpc("hr_live_salary", { p_employee_id: employeeId, p_year: year, p_month: month })) || [])[0] || null;
export const livePayrollTotal = async (year, month) =>
  (unwrap(await supabase.rpc("hr_live_payroll_total", { p_year: year, p_month: month })) || [])[0] || null;
export const getCompensation = async (employeeId) => unwrap(await supabase.rpc("hr_get_compensation", { p_employee_id: employeeId })) || [];
export const getBankDetails = async (employeeId) => (unwrap(await supabase.rpc("hr_get_bank_details", { p_employee_id: employeeId })) || [])[0] || null;
export const setCompensation = async ({ employeeId, salaryType, monthly, daily, paidLeaves, effectiveFrom }) =>
  unwrap(await supabase.rpc("hr_admin_set_compensation", { p_employee_id: employeeId, p_salary_type: salaryType, p_monthly_salary: monthly || null, p_daily_rate: daily || null, p_paid_leaves: paidLeaves, p_effective_from: effectiveFrom, p_working_days: null }));
export const setBankDetails = async ({ employeeId, bankName, account, ifsc }) =>
  unwrap(await supabase.rpc("hr_admin_set_bank_details", { p_employee_id: employeeId, p_bank_name: bankName, p_account: account, p_ifsc: ifsc }));
export const payrollHistory = async (employeeId) => {
  let q = supabase.from("hr_payroll").select("*").order("year", { ascending: false }).order("month", { ascending: false });
  if (employeeId) q = q.eq("employee_id", employeeId);
  return unwrap(await q);
};
export const ledgerEntries = async (employeeId) => {
  let q = supabase.from("hr_ledger").select("*").order("entry_date", { ascending: false }).order("created_at", { ascending: false });
  if (employeeId) q = q.eq("employee_id", employeeId);
  return unwrap(await q);
};
export const accessLog = async (limit = 200) =>
  unwrap(await supabase.from("hr_access_log").select("id,viewer_id,employee_id,action,detail,created_at").order("created_at", { ascending: false }).limit(limit));

// ---- phone check-in -----------------------------------------------------------
// Shrinks the camera photo to ~640 px JPEG (usually 40-90 KB) before upload.
export async function compressSelfie(file, maxSide = 640, quality = 0.72) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Couldn't read the photo. Take it again.")); i.src = url; });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", quality));
    if (!blob) throw new Error("Couldn't prepare the photo. Take it again.");
    return blob;
  } finally { URL.revokeObjectURL(url); }
}

export const getPosition = () => new Promise((resolve) => {
  if (!navigator.geolocation) { resolve({ error: "This phone can't share location." }); return; }
  navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
    (e) => resolve({ error: e.code === 1 ? "Location permission is off. Allow location for this app and try again." : "Couldn't get your location. Move near a window and try again." }),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
});

export async function checkIn({ employeeId, blob, pos }) {
  const today = todayIST();
  const path = `${today.slice(0, 7)}/${employeeId}/${today}.jpg`;
  const up = await supabase.storage.from("hr-selfies").upload(path, blob, { contentType: "image/jpeg", upsert: true });
  if (up.error) throw new Error(up.error.message || "Selfie upload failed. Check your internet and try again.");
  return unwrap(await supabase.rpc("hr_check_in", { p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_accuracy: pos?.accuracy ?? null, p_selfie_path: path }));
}

// A short-lived link to a selfie (private bucket). Older HRMS selfies still use their public link.
const signedCache = new Map();
// Files kept in the company Drive come through the hr-drive function, which checks who is asking.
const driveCache = new Map();
export async function hrDriveBlobUrl(action, id) {
  const k = `${action}:${id}`;
  if (driveCache.has(k)) return driveCache.get(k);
  const p = (async () => {
    const { data: { session } } = await supabase.auth.getSession();
    const base = process.env.REACT_APP_SUPABASE_URL;
    const r = await fetch(`${base}/functions/v1/hr-drive`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token || ""}`, apikey: process.env.REACT_APP_SUPABASE_ANON_KEY || "" }, body: JSON.stringify({ action, id }) });
    if (!r.ok) { driveCache.delete(k); return null; }
    return URL.createObjectURL(await r.blob());
  })();
  driveCache.set(k, p);
  return p;
}

export async function selfieUrl(row) {
  if (!row) return null;
  if (row.selfie_drive_file_id) { const u = await hrDriveBlobUrl("attendance_selfie", row.id); if (u) return u; }
  if (row.selfie_fallback_path) {
    const hit = signedCache.get(row.selfie_fallback_path);
    if (hit && hit.exp > Date.now()) return hit.url;
    const { data } = await supabase.storage.from("hr-selfies").createSignedUrl(row.selfie_fallback_path, 600);
    if (data?.signedUrl) { signedCache.set(row.selfie_fallback_path, { url: data.signedUrl, exp: Date.now() + 540000 }); return data.signedUrl; }
    return null;
  }
  return row.selfie_thumb_url || row.legacy_selfie_url || null;
}

// ---- admin: office settings, review, admin entries, switches -----------------------------
export const officeSettingsHistory = async () =>
  unwrap(await supabase.from("hr_office_settings").select("*").order("effective_from", { ascending: false }));
export const saveOfficeSettings = async (f) =>
  unwrap(await supabase.rpc("hr_admin_save_office_settings", {
    p_effective_from: f.effectiveFrom, p_lat: f.lat === "" ? null : Number(f.lat), p_lng: f.lng === "" ? null : Number(f.lng), p_radius: Number(f.radius),
    p_in: f.inTime, p_out: f.outTime, p_late: Number(f.late), p_half: Number(f.half), p_absent: Number(f.absent),
    p_paid_leaves: Number(f.paidLeaves), p_reminder: Number(f.reminder), p_retention: Number(f.retention), p_map_url: f.mapUrl || null,
  }));
export const settingsAudit = async (table, limit = 50) =>
  unwrap(await supabase.from("hr_settings_audit").select("*").eq("table_name", table).order("changed_at", { ascending: false }).limit(limit));
export const getSwitch = async (key) => (unwrap(await supabase.from("hr_switches").select("enabled,updated_at").eq("key", key).maybeSingle()) || { enabled: false });
export const setSwitch = async (key, enabled) =>
  unwrap(await supabase.from("hr_switches").update({ enabled, updated_at: new Date().toISOString() }).eq("key", key).select().single());
export const reviewQueue = async () =>
  unwrap(await supabase.from("hr_attendance").select("id,employee_id,date,status,check_in_at,location_label,distance_m,notes,under_review,is_admin_entry,legacy_selfie_url,selfie_thumb_url,selfie_fallback_path,selfie_drive_file_id").eq("under_review", true).order("date", { ascending: false }).limit(100));
export const reviewAttendance = async (id, status, note) =>
  unwrap(await supabase.rpc("hr_admin_review_attendance", { p_id: id, p_status: status || null, p_note: note || null }));
export const markAttendance = async (employeeId, date, status, note) =>
  unwrap(await supabase.rpc("hr_admin_mark_attendance", { p_employee_id: employeeId, p_date: date, p_status: status, p_note: note || null }));

// ---- leave -------------------------------------------------------------------
export const leaveRequests = async (employeeId) => {
  let q = supabase.from("hr_leave_requests").select("*").order("created_at", { ascending: false }).limit(200);
  if (employeeId) q = q.eq("employee_id", employeeId);
  return unwrap(await q) || [];
};
export const applyLeave = async ({ from, to, type, reason }) =>
  unwrap(await supabase.rpc("hr_apply_leave", { p_from: from, p_to: to, p_type: type, p_reason: reason }));
export const cancelMyLeave = async (id) => unwrap(await supabase.rpc("hr_cancel_my_leave", { p_leave_id: id }));
export const decideLeave = async (id, approve, note) => unwrap(await supabase.rpc("hr_decide_leave", { p_leave_id: id, p_approve: approve, p_note: note || null }));
export const leaveDays = (from, to) => (from && to && to >= from ? Math.round((new Date(`${to}T00:00:00`) - new Date(`${from}T00:00:00`)) / 864e5) + 1 : 0);

// ---- payroll actions (admin) --------------------------------------------------
export const generatePayroll = async ({ employeeId, month, year, incentive = 0, bonus = 0, overtime = 0, extraDeductions = 0, notes = null }) =>
  unwrap(await supabase.rpc("hr_generate_payroll", { p_employee_id: employeeId, p_month: month, p_year: year, p_incentive: Number(incentive) || 0, p_bonus: Number(bonus) || 0, p_overtime: Number(overtime) || 0, p_extra_deductions: Number(extraDeductions) || 0, p_notes: notes || null }));
export const generatePayrollAll = async (month, year) => unwrap(await supabase.rpc("hr_generate_payroll_all", { p_month: month, p_year: year }));
export const payPayroll = async ({ id, amount, mode, ref, date }) =>
  unwrap(await supabase.rpc("hr_pay_payroll", { p_payroll_id: id, p_amount: Number(amount), p_mode: mode, p_ref: ref || null, p_date: date || null }));
export const payrollById = async (id) => unwrap(await supabase.from("hr_payroll").select("*").eq("id", id).maybeSingle());
export const addLedgerEntry = async ({ employeeId, date, type, amount, mode, ref, description, createdBy }) =>
  unwrap(await supabase.from("hr_ledger").insert({ created_by: createdBy || null, employee_id: employeeId, entry_date: date, entry_type: type, amount: Number(amount), payment_mode: mode || null, transfer_ref: ref || null, description: description || null }).select().single());
