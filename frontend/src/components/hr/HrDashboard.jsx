import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck2, UserPlus, ArrowUpRight } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

// HR numbers for the dashboard. Counts only — no salary — so no HR PIN is needed.
export function useHrSummary() {
  const [s, setS] = useState(null);
  useEffect(() => { supabase.rpc("dashboard_hr_summary").then(({ data }) => setS(data || null)); }, []);
  return s;
}

// Extra Action Center rows built from the HR summary.
export function hrActions(s, role) {
  if (!s) return [];
  const out = [];
  if (s.pending_leave > 0) out.push({ type: "hr_leave", priority: "high", title: `${s.pending_leave} leave ${s.pending_leave === 1 ? "request" : "requests"} waiting`, subtitle: "Approve or decline in People & HR → Leave", link: "/people/leave" });
  if (s.review_attendance > 0) out.push({ type: "hr_review", priority: "important", title: `${s.review_attendance} attendance ${s.review_attendance === 1 ? "entry" : "entries"} to review`, subtitle: "Check-ins outside the office or after the cut-off", link: "/people/attendance" });
  if (role === "admin" && s.new_applications > 0) out.push({ type: "hr_apps", priority: "important", title: `${s.new_applications} new job ${s.new_applications === 1 ? "application" : "applications"}`, subtitle: "Shortlist or decline in Recruitment", link: "/people/recruitment" });
  if (s.my_leave && s.my_leave.status !== "pending") out.push({ type: "hr_my_leave", priority: s.my_leave.status === "approved" ? "important" : "high", title: `Your leave was ${s.my_leave.status === "approved" ? "approved" : "not approved"}`, subtitle: s.my_leave.note || `${s.my_leave.from}${s.my_leave.to !== s.my_leave.from ? ` to ${s.my_leave.to}` : ""}`, link: "/people/leave" });
  return out;
}

const SEG = [["present", "Present", "bg-emerald-500"], ["late", "Late", "bg-amber-400"], ["half_day", "Half day", "bg-sky-400"], ["on_leave", "On leave", "bg-violet-400"], ["absent", "Absent", "bg-rose-400"], ["not_in", "Not in yet", "bg-slate-200"]];

export function HrTodayCard({ s }) {
  if (!s || s.scope === "self" || !s.today?.people) return null;
  const t = s.today;
  const inNow = t.present + t.late + t.half_day;
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-[0_14px_45px_-28px_rgba(15,23,42,.32)]" data-testid="dash-hr-today">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-slate-400"><CalendarCheck2 className="h-3.5 w-3.5" />{s.scope === "team" ? "My team today" : "Team today"}</div>
          <div className="text-[28px] font-black tracking-tight text-slate-900 tabular-nums">{inNow}<span className="text-base font-bold text-slate-400">/{t.people} in</span></div>
        </div>
        <Link to="/people/attendance" className="text-[11px] font-bold text-slate-500 hover:text-slate-800">Attendance <ArrowUpRight className="inline h-3.5 w-3.5" /></Link>
      </div>
      <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
        {SEG.map(([k, , c]) => t[k] > 0 && <div key={k} className={c} style={{ width: `${(t[k] / t.people) * 100}%` }} />)}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-slate-600">
        {SEG.filter(([k]) => t[k] > 0).map(([k, l, c]) => <span key={k} className="inline-flex items-center gap-1.5"><i className={cn("h-2 w-2 rounded-full", c)} />{l} <b className="tabular-nums">{t[k]}</b></span>)}
        {t.under_review > 0 && <span className="text-amber-700">{t.under_review} to review</span>}
      </div>
    </section>
  );
}

export function RecruitmentCard({ s }) {
  if (!s || s.scope !== "company") return null;
  const n = s.next_interview;
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-[0_14px_45px_-28px_rgba(15,23,42,.32)]" data-testid="dash-hr-recruit">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="mb-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-slate-400"><UserPlus className="h-3.5 w-3.5" />Recruitment</div>
        <Link to="/people/recruitment" className="text-[11px] font-bold text-slate-500 hover:text-slate-800">Open <ArrowUpRight className="inline h-3.5 w-3.5" /></Link>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-sky-50 p-3"><div className="text-[9px] font-bold uppercase tracking-wider text-sky-700/70">New applications</div><div className="mt-1 text-2xl font-black text-sky-800 tabular-nums">{s.new_applications}</div></div>
        <div className="rounded-xl bg-amber-50 p-3"><div className="text-[9px] font-bold uppercase tracking-wider text-amber-700/70">Interviews this week</div><div className="mt-1 text-2xl font-black text-amber-800 tabular-nums">{s.interviews_week}</div></div>
      </div>
      <p className="mt-3 text-[11px] text-slate-500">{n ? <>Next interview: <b className="text-slate-700">{n.name}</b>, {new Date(`${n.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}{n.time ? ` at ${String(n.time).slice(0, 5)}` : ""}</> : "No interviews fixed yet."}</p>
    </section>
  );
}
