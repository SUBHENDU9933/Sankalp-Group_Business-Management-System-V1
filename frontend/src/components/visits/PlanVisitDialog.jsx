import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { MapPinned, Users, Video, Search, Zap, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { createSchedule, fetchCalendarStatus, syncScheduleToCalendar } from "@/services/scheduleService";
import { PURPOSES, PURPOSE_LABEL, fetchTeam, searchPeople, customerProjects, createUnplannedVisit } from "@/services/visitService";

// One small form for every visit or meeting: who with → how → what about → when / who goes.
// `who` (optional): { type: "lead"|"customer", id, name, phone, address, projectId }
const HOW = [
  ["visit", "Site visit", MapPinned, "Go to the site. Selfie + location prove the visit."],
  ["meeting", "In-person meeting", Users, "Talk at our office or at their home."],
  ["video", "Video call", Video, "Meet online with a link."],
];
const field = "h-11 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-[15px] focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600";
const istDate = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export default function PlanVisitDialog({ open, onOpenChange, who: preset, defaultHow, mobileBase = "" }) {
  const nav = useNavigate();
  const { profile, isAdmin, isRM } = useAuth();
  const [who, setWho] = useState(preset || null);
  const [term, setTerm] = useState(""); const [hits, setHits] = useState([]);
  const [projects, setProjects] = useState([]);
  const [how, setHow] = useState(defaultHow || null);
  const [purpose, setPurpose] = useState(null);
  const [f, setF] = useState({ date: istDate(), time: "11:00", minutes: 60, owner: "", address: "", link: "", projectId: preset?.projectId || "" });
  const [team, setTeam] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!open) return; setWho(preset || null); setHow(defaultHow || null); setPurpose(null); setTerm(""); setHits([]);
    setF((x) => ({ ...x, date: istDate(), owner: profile?.id || "", projectId: preset?.projectId || "", address: "", link: "" })); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && (isAdmin || isRM)) fetchTeam().then(setTeam).catch(() => {}); }, [open, isAdmin, isRM]);
  useEffect(() => { const t = setTimeout(() => searchPeople(term).then(setHits).catch(() => setHits([])), 300); return () => clearTimeout(t); }, [term]);
  useEffect(() => { if (who?.type === "customer") customerProjects(who.id).then((p) => { setProjects(p); if (!f.projectId && p[0]) setF((x) => ({ ...x, projectId: p[0].id })); }).catch(() => {}); else setProjects([]); }, [who?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = useMemo(() => (!who || !how ? [] : how === "visit" ? PURPOSES[who.type].visit : PURPOSES[how]), [who, how]);
  useEffect(() => { setPurpose(options[0] || null); }, [options]);
  const project = projects.find((p) => p.id === f.projectId);
  const autoAddress = how === "visit" ? (project?.location || who?.address || "") : how === "meeting" ? (purpose === "customer_home" ? (who?.address || "") : "Sankalp office") : "";
  const address = f.address || autoAddress;

  const save = async () => {
    if (!who || !how || !purpose) return;
    if (how !== "video" && !address.trim()) { toast.error("Add an address"); return; }
    setBusy(true);
    try {
      const start = new Date(`${f.date}T${f.time}:00+05:30`);
      const end = new Date(start.getTime() + Number(f.minutes) * 60000);
      const created = await createSchedule({
        lead_id: who.type === "lead" ? who.id : null, customer_id: who.type === "customer" ? who.id : null, project_id: who.type === "customer" ? f.projectId || null : null,
        title: `${who.name} — ${PURPOSE_LABEL[purpose]}`, meeting_type: purpose, mode: how === "video" ? "digital" : "physical", status: "scheduled", priority: "normal",
        start_at: start.toISOString(), end_at: end.toISOString(), timezone: "Asia/Kolkata",
        location_address: how === "video" ? null : address, meeting_link: how === "video" ? f.link || null : null,
        arranged_by: f.owner || profile?.id, assigned_by: profile?.id,
      }, [f.owner || profile?.id], [f.owner || profile?.id]);
      try { const cal = await fetchCalendarStatus(); if (cal?.master_calendar_configured) await syncScheduleToCalendar(created.id); } catch { /* calendar sync can be retried from Schedule */ }
      toast.success(how === "visit" ? "Visit planned" : "Meeting planned");
      onOpenChange(false);
    } catch (e) { toast.error(e.message || "Couldn't save"); } finally { setBusy(false); }
  };

  const startNow = async () => {
    setBusy(true);
    try {
      const id = await createUnplannedVisit({ leadId: who.type === "lead" ? who.id : null, customerId: who.type === "customer" ? who.id : null, projectId: f.projectId || null, meetingType: purpose, address });
      onOpenChange(false);
      nav(mobileBase ? `${mobileBase}/visits/${id}` : `/field-visits?kind=${who.type === "lead" ? "lead_visit" : "project_visit"}&visit=${id}`);
    } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[92dvh] overflow-y-auto" data-testid="plan-visit-dialog">
        <DialogHeader className="text-left"><DialogTitle className="font-display text-xl">Plan a visit or meeting</DialogTitle>
          <DialogDescription>Three quick choices, then pick a time.</DialogDescription></DialogHeader>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">1. With whom</h3>
          {who ? (
            <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5">
              <div><div className="font-medium text-slate-900 dark:text-slate-100">{who.name}</div><div className="text-xs text-slate-500">{who.type === "lead" ? "Lead" : "Customer"}{who.phone ? ` · ${who.phone}` : ""}</div></div>
              {!preset && <button onClick={() => { setWho(null); setHow(null); }} className="h-8 w-8 grid place-items-center text-slate-400" aria-label="Change"><X className="h-4 w-4" /></button>}
            </div>
          ) : (
            <div>
              <label className="relative block"><Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" /><span className="sr-only">Find lead or customer</span>
                <input autoFocus value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Name or phone number" className={cn(field, "pl-10")} data-testid="plan-search" /></label>
              {hits.length > 0 && <ul className="mt-2 rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                {hits.map((h) => <li key={`${h.type}${h.id}`}><button onClick={() => setWho({ type: h.type, id: h.id, name: h.name, phone: h.phone, address: h.address || h.location })} className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800">
                  <span className="font-medium text-slate-900 dark:text-slate-100">{h.name}</span><span className="ml-2 text-xs text-slate-500">{h.type === "lead" ? "Lead" : "Customer"} · {h.phone}</span></button></li>)}</ul>}
              {term.trim().length >= 3 && hits.length === 0 && <p className="mt-2 text-sm text-slate-500">No lead or customer found. Add the lead first, then plan the visit.</p>}
            </div>
          )}
          {who?.type === "customer" && projects.length > 0 && (
            <select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })} className={field} aria-label="Project">
              {projects.map((p) => <option key={p.id} value={p.id}>{p.project_name}</option>)}<option value="">No specific project</option></select>
          )}
        </section>

        {who && <section className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">2. How</h3>
          <div className="grid grid-cols-3 gap-2" role="radiogroup">
            {HOW.map(([k, l, Icon, hint]) => (
              <button key={k} role="radio" aria-checked={how === k} onClick={() => setHow(k)} title={hint} data-testid={`plan-how-${k}`}
                className={cn("rounded-xl border p-3 text-left transition-colors", how === k ? "border-[#16213E] bg-[#16213E] text-white" : "border-slate-200 dark:border-slate-700")}>
                <Icon className="h-5 w-5" /><div className="mt-2 text-sm font-semibold leading-tight">{l}</div></button>))}
          </div>
          {how && <p className="text-xs text-slate-500">{HOW.find((h) => h[0] === how)[3]}</p>}
        </section>}

        {who && how && <section className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">3. What about</h3>
          <div className="flex flex-wrap gap-2">{options.map((o) => <button key={o} onClick={() => setPurpose(o)} aria-pressed={purpose === o}
            className={cn("h-9 rounded-full px-3.5 text-sm font-medium ring-1 ring-inset", purpose === o ? "bg-[#16213E] text-white ring-[#16213E]" : "ring-slate-200 dark:ring-slate-700 text-slate-700 dark:text-slate-300")}>{PURPOSE_LABEL[o]}</button>)}</div>
        </section>}

        {who && how && purpose && <section className="space-y-3 border-t border-slate-100 dark:border-slate-800 pt-4">
          <div className="grid grid-cols-[1fr_130px_100px] gap-2">
            <label className="text-xs text-slate-500">Date<input type="date" min={istDate()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={cn(field, "mt-1")} /></label>
            <label className="text-xs text-slate-500">Time<input type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} className={cn(field, "mt-1")} /></label>
            <label className="text-xs text-slate-500">Length<select value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} className={cn(field, "mt-1")}>{[30, 60, 90, 120].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>)}</select></label>
          </div>
          {how !== "video" ? <label className="block text-xs text-slate-500">Address<input value={address} onChange={(e) => setF({ ...f, address: e.target.value })} className={cn(field, "mt-1")} placeholder="Where" /></label>
            : <label className="block text-xs text-slate-500">Meeting link <span className="text-slate-400">(leave empty if Google Calendar adds a Meet link)</span><input value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} className={cn(field, "mt-1")} placeholder="https://" /></label>}
          {(isAdmin || isRM) && team.length > 0 && <label className="block text-xs text-slate-500">{how === "visit" ? "Who goes" : "Who attends"}<select value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} className={cn(field, "mt-1")}>{team.map((p) => <option key={p.id} value={p.id}>{p.full_name}{p.id === profile?.id ? " (me)" : ""}</option>)}</select></label>}
          <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
            {how === "visit" && <button onClick={startNow} disabled={busy} className="h-12 flex-1 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold inline-flex items-center justify-center gap-2" data-testid="plan-start-now"><Zap className="h-4 w-4" />I'm there — start now</button>}
            <button onClick={save} disabled={busy} className="h-12 flex-1 rounded-xl bg-[#16213E] text-white font-semibold disabled:opacity-50" data-testid="plan-save">{busy ? "Saving…" : how === "visit" ? "Plan visit" : "Plan meeting"}</button>
          </div>
        </section>}
      </DialogContent>
    </Dialog>
  );
}
