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
  unwrap(await supabase.from("hr_attendance").select("id,status,check_in_at,legacy_selfie_url,selfie_thumb_url,location_label,is_admin_entry").eq("date", todayIST()).maybeSingle());

// ---- people ------------------------------------------------------------------
export const listEmployees = async () =>
  unwrap(await supabase.from("hr_employees").select("id,profile_id,employee_code,full_name,email,phone,designation,department,joining_date,status,photo_url,profiles:profile_id(role,email,is_active)").order("status").order("full_name"));
export const myEmployee = async (profileId) =>
  unwrap(await supabase.from("hr_employees").select("*").eq("profile_id", profileId).maybeSingle());
export const updateEmployee = async (id, patch) =>
  unwrap(await supabase.from("hr_employees").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select().single());

// ---- attendance --------------------------------------------------------------
export const attendanceRange = async (from, to, employeeId) => {
  let q = supabase.from("hr_attendance").select("id,employee_id,date,status,check_in_at,location_label,distance_m,is_admin_entry,under_review,legacy_selfie_url,selfie_thumb_url,notes").gte("date", from).lte("date", to).order("date");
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
