import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { CalendarDays, MapPin, Video, User, Navigation, ExternalLink, CheckCircle2, XCircle, UserX, Clock, Phone } from "lucide-react";
import { fetchSchedules, fetchScheduleById, lifecycleAction, updateScheduleCalendar } from "@/services/scheduleService";
import { Card, Pill, Tabs, SkeletonList, Empty, BottomSheet, Btn, Field, inputCls, textareaCls, fmtTime, fmtDate, todayIST } from "@/mobile/ui";
import { MEETING_TONE } from "@/mobile/pages/MHome";
import { cn } from "@/lib/utils";
import { MenuButton } from "@/mobile/MobileLayout";

const RANGES = [["today", "Today"], ["tomorrow", "Tomorrow"], ["week", "Next 7 days"], ["previous", "Previous"]];
const OUTCOMES = [["highly_interested", "Highly Interested"], ["interested", "Interested"], ["needs_more_discussion", "Needs More Discussion"], ["estimate_required", "Estimate Required"], ["design_required", "Design Required"], ["site_measurement_required", "Site Measurement Required"], ["follow_up_required", "Follow-up Required"], ["budget_issue", "Budget Issue"], ["customer_not_interested", "Customer Not Interested"], ["project_on_hold", "Project On Hold"], ["converted_booking_expected", "Converted / Booking Expected"], ["other", "Other"]];
const STAGES = [["contacted", "Contacted"], ["site_visit", "Ready for Meeting"], ["floor_plan_site_info", "Meeting / Visit Scheduled"], ["estimate_to_be_created", "Meeting Done · Ready for Estimate"], ["quotation_given", "Estimate Given"], ["need_followup", "Closing Follow-up"]];
const CANCEL = [["customer_cancelled", "Customer Cancelled"], ["customer_not_available", "Customer Not Available"], ["customer_not_interested", "Customer Not Interested"], ["customer_requested_later", "Customer Requested Later"], ["employee_unavailable", "Employee Unavailable"], ["site_not_ready", "Site Not Ready"], ["budget_issue", "Budget Issue"], ["project_on_hold", "Project On Hold"], ["duplicate_meeting", "Duplicate Meeting"], ["wrong_schedule", "Wrong Schedule"], ["internal_reason", "Internal Reason"], ["other", "Other"]];
const STATUS_TONE = { scheduled: "bg-blue-50 text-[#0F5BD7]", rescheduled: "bg-amber-50 text-amber-700", completed: "bg-emerald-50 text-emerald-700", no_show: "bg-violet-50 text-violet-700", customer_no_show: "bg-violet-50 text-violet-700", cancelled: "bg-rose-50 text-rose-600", customer_cancelled: "bg-rose-50 text-rose-600", team_cancelled: "bg-rose-50 text-rose-600" };
const label = (s) => String(s || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const isOpen = (s) => ["scheduled", "rescheduled"].includes(s?.status);

const rangeFor = (key) => {
  const today = todayIST();
  const day = (n) => new Date(new Date(`${today}T00:00:00+05:30`).getTime() + n * 86400000).toISOString();
  if (key === "today") return { from: day(0), to: day(1) };
  if (key === "tomorrow") return { from: day(1), to: day(2) };
  if (key === "week") return { from: day(0), to: day(8) };
  return { from: day(-30), to: day(0) };
};
const dayLabel = (iso) => {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));
  const t = todayIST();
  if (d === t) return "Today";
  return new Date(iso).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
};
const mapUrl = (s) => s.location_map_url || (s.location_lat && s.location_lng ? `https://www.google.com/maps/search/?api=1&query=${s.location_lat},${s.location_lng}` : s.location_address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.location_address)}` : null);

export default function MSchedule() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [range, setRange] = useState("today");
  const [rows, setRows] = useState(null);
  const [sel, setSel] = useState(null);
  const [action, setAction] = useState(null); // complete | cancel | no_show
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({});

  const load = useCallback(async () => {
    setRows(null);
    try {
      const data = await fetchSchedules(rangeFor(range));
      setRows(range === "previous" ? [...data].reverse() : data);
    } catch (e) { toast.error(e.message); setRows([]); }
  }, [range]);
  useEffect(() => { load(); }, [load]);

  // Open a meeting directly from a link (/m/schedule?id=…).
  useEffect(() => {
    const id = params.get("id");
    if (!id) return;
    fetchScheduleById(id).then(setSel).catch(() => {});
    const p = new URLSearchParams(params); p.delete("id"); setParams(p, { replace: true });
  }, [params, setParams]);

  const groups = useMemo(() => {
    const g = [];
    (rows || []).forEach((s) => {
      const k = dayLabel(s.start_at);
      if (!g.length || g[g.length - 1].k !== k) g.push({ k, items: [] });
      g[g.length - 1].items.push(s);
    });
    return g;
  }, [rows]);

  const openAction = (a) => { setF({ outcome: "", stage: sel?.lead_stage_after || "", feedback: "", next_action: "", next_action_date: "", reason: "", reason_text: "", notes: "" }); setAction(a); };
  const submit = async () => {
    let payload;
    if (action === "complete") {
      if (!f.outcome || !f.stage) { toast.error("Outcome and lead stage are required"); return; }
      payload = { outcome_type: f.outcome, lead_stage_after: f.stage, feedback: f.feedback, remarks: "", next_action: f.next_action, next_action_date: f.next_action_date, notes: f.notes };
    } else {
      if (!f.reason) { toast.error("Reason is required"); return; }
      payload = { reason_code: f.reason, reason_text: f.reason_text, notes: f.notes };
    }
    setBusy(true);
    try {
      const u = await lifecycleAction(sel.id, action, payload);
      if (action !== "complete" && sel.google_calendar_event_id) { try { await updateScheduleCalendar(sel.id); } catch (_) {} }
      toast.success(action === "complete" ? "Meeting completed" : action === "cancel" ? "Meeting cancelled" : "No-show recorded");
      setAction(null); setSel({ ...sel, ...(u || {}) }); load();
    } catch (e) { toast.error(e.message || "Could not update meeting"); }
    finally { setBusy(false); }
  };
  const setField = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  return (
    <div>
      <div className="sticky top-0 z-30 bg-white pt-[env(safe-area-inset-top)] shadow-[0_1px_0_#eef2f7]">
        <div className="px-3 pt-3 pb-3 flex items-center gap-1"><MenuButton /><div className="text-[22px] font-bold text-slate-900">Schedule</div></div>
        <div className="px-4 pb-3"><Tabs value={range} onChange={setRange} items={RANGES} /></div>
      </div>

      <div className="px-4 pt-3 pb-6">
        {rows === null ? <SkeletonList rows={4} /> : rows.length === 0 ? (
          <Empty icon={CalendarDays} title="No meetings" text="Nothing scheduled for this period" />
        ) : groups.map((g) => (
          <div key={g.k} className="mb-4">
            <div className="text-[13px] font-bold text-slate-500 uppercase tracking-wide mb-2 px-1">{g.k}</div>
            <div className="space-y-2.5">
              {g.items.map((s) => (
                <Card key={s.id} className="p-3.5 flex gap-3 active:bg-slate-50" onClick={() => setSel(s)} role="button">
                  <div className="w-16 shrink-0 text-center rounded-xl bg-blue-50 py-2">
                    <div className="text-[15px] font-bold text-[#0F5BD7]">{fmtTime(s.start_at).replace(/ ?(am|pm)/i, "")}</div>
                    <div className="text-[11px] font-semibold text-[#0F5BD7]/70 uppercase">{/pm/i.test(fmtTime(s.start_at)) ? "PM" : "AM"}</div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-[15px] text-slate-900 truncate">{s.title}</div>
                    {s.location_address && <div className="text-[12px] text-slate-500 truncate flex items-center gap-1 mt-0.5"><MapPin className="w-3 h-3 shrink-0" />{s.location_address}</div>}
                    {s.owner?.full_name && <div className="text-[12px] text-slate-500 truncate flex items-center gap-1 mt-0.5"><User className="w-3 h-3 shrink-0" />{s.owner.full_name}</div>}
                    <div className="flex gap-1.5 mt-2 flex-wrap">
                      <Pill className={MEETING_TONE[s.meeting_type] || "bg-slate-100 text-slate-600"}>{label(s.meeting_type)}</Pill>
                      <Pill className={STATUS_TONE[s.status] || "bg-slate-100 text-slate-600"}>{label(s.status)}</Pill>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Meeting details */}
      <BottomSheet open={Boolean(sel) && !action} onClose={() => setSel(null)} title={sel?.title}
        footer={sel && isOpen(sel) && (
          <div className="grid grid-cols-3 gap-2">
            <Btn variant="green" className="px-2 text-[13px]" onClick={() => openAction("complete")}><CheckCircle2 className="w-4 h-4" />Done</Btn>
            <Btn variant="ghost" className="px-2 text-[13px]" onClick={() => openAction("no_show")}><UserX className="w-4 h-4" />No-show</Btn>
            <Btn variant="danger" className="px-2 text-[13px]" onClick={() => openAction("cancel")}><XCircle className="w-4 h-4" />Cancel</Btn>
          </div>
        )}>
        {sel && (
          <div className="space-y-3 pb-2">
            <div className="flex gap-1.5 flex-wrap">
              <Pill className={MEETING_TONE[sel.meeting_type] || "bg-slate-100 text-slate-600"}>{label(sel.meeting_type)}</Pill>
              <Pill className={STATUS_TONE[sel.status] || "bg-slate-100 text-slate-600"}>{label(sel.status)}</Pill>
            </div>
            <div className="flex items-center gap-2.5 text-[15px] text-slate-800"><Clock className="w-[18px] h-[18px] text-slate-400" />{fmtDate(sel.start_at)}, {fmtTime(sel.start_at)} – {fmtTime(sel.end_at)}</div>
            {sel.location_address && <div className="flex gap-2.5 text-[15px] text-slate-800"><MapPin className="w-[18px] h-[18px] text-slate-400 mt-0.5 shrink-0" /><span>{sel.location_address}{sel.location_landmark ? ` (${sel.location_landmark})` : ""}</span></div>}
            {sel.owner?.full_name && <div className="flex items-center gap-2.5 text-[15px] text-slate-800"><User className="w-[18px] h-[18px] text-slate-400" />{sel.owner.full_name}{sel.owner.phone && <a href={`tel:${sel.owner.phone}`} className="ml-auto text-[#0F5BD7]"><Phone className="w-5 h-5" /></a>}</div>}
            {sel.description && <div className="text-[14px] text-slate-600 whitespace-pre-line rounded-xl bg-slate-50 p-3">{sel.description}</div>}
            {sel.outcome_type && <div className="text-[14px] rounded-xl bg-emerald-50 text-emerald-800 p-3">Outcome: {label(sel.outcome_type)}{sel.feedback ? ` — ${sel.feedback}` : ""}</div>}
            <div className="grid grid-cols-2 gap-2 pt-1">
              {mapUrl(sel) && <a href={mapUrl(sel)} target="_blank" rel="noreferrer" className="h-11 rounded-xl bg-blue-50 text-[#0F5BD7] font-semibold text-sm inline-flex items-center justify-center gap-1.5"><Navigation className="w-4 h-4" />Directions</a>}
              {sel.meeting_link && <a href={sel.meeting_link} target="_blank" rel="noreferrer" className="h-11 rounded-xl bg-violet-50 text-violet-700 font-semibold text-sm inline-flex items-center justify-center gap-1.5"><Video className="w-4 h-4" />Join</a>}
              {sel.lead_id && <button onClick={() => nav(`/m/leads/${sel.lead_id}`)} className="h-11 rounded-xl bg-slate-100 text-slate-700 font-semibold text-sm inline-flex items-center justify-center gap-1.5"><ExternalLink className="w-4 h-4" />Open lead</button>}
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Complete / cancel / no-show */}
      <BottomSheet open={Boolean(action)} onClose={() => setAction(null)} title={action === "complete" ? "Complete meeting" : action === "cancel" ? "Cancel meeting" : "Record no-show"}
        footer={<Btn className={cn("w-full", action === "cancel" && "!bg-rose-600")} disabled={busy} onClick={submit}>{busy ? "Saving…" : "Save"}</Btn>}>
        {action === "complete" ? (
          <div className="space-y-4">
            <Field label="Outcome" required><select className={inputCls} value={f.outcome} onChange={setField("outcome")}><option value="">Select</option>{OUTCOMES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Lead stage after meeting" required><select className={inputCls} value={f.stage} onChange={setField("stage")}><option value="">Select</option>{STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Customer feedback"><textarea className={textareaCls} value={f.feedback} onChange={setField("feedback")} /></Field>
            <Field label="Next action"><input className={inputCls} value={f.next_action} onChange={setField("next_action")} /></Field>
            <Field label="Next action date"><input type="date" className={inputCls} value={f.next_action_date} onChange={setField("next_action_date")} /></Field>
          </div>
        ) : (
          <div className="space-y-4">
            <Field label="Reason" required><select className={inputCls} value={f.reason} onChange={setField("reason")}><option value="">Select</option>{CANCEL.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Details"><textarea className={textareaCls} value={f.reason_text} onChange={setField("reason_text")} /></Field>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
