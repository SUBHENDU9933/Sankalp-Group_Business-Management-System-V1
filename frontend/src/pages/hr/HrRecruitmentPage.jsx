import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ExternalLink, FileText, Loader2, Phone, Plus, Search, MessageCircle } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { Panel, Loading, Empty } from "@/components/hr/hrUi";
import { hrDriveBlobUrl } from "@/services/hrService";

const unwrap = ({ data, error }) => { if (error) throw error; return data; };
export const STAGES = [
  ["new", "New", "bg-sky-50 text-sky-700 ring-sky-200"],
  ["shortlisted", "Shortlisted", "bg-indigo-50 text-indigo-700 ring-indigo-200"],
  ["interview_scheduled", "Interview fixed", "bg-amber-50 text-amber-800 ring-amber-200"],
  ["interviewed", "Interviewed", "bg-violet-50 text-violet-700 ring-violet-200"],
  ["selected", "Selected", "bg-emerald-50 text-emerald-700 ring-emerald-200"],
  ["joined", "Joined", "bg-emerald-600 text-white ring-emerald-600"],
  ["rejected", "Not selected", "bg-rose-50 text-rose-700 ring-rose-200"],
  ["withdrawn", "Withdrew", "bg-slate-100 text-slate-500 ring-slate-200"],
];
const STAGE = Object.fromEntries(STAGES.map(([k, l, c]) => [k, { l, c }]));
const Stage = ({ s }) => <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap", STAGE[s]?.c)}>{STAGE[s]?.l || s}</span>;
const NEXT = { new: ["shortlisted", "rejected"], shortlisted: ["interview_scheduled", "rejected"], interview_scheduled: ["interviewed", "withdrawn"], interviewed: ["selected", "rejected"], selected: ["joined", "withdrawn"] };
const input = "h-10 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700/25 focus:border-blue-700";
const ago = (t) => { const d = Math.floor((Date.now() - new Date(t)) / 864e5); return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 30 ? `${d} days ago` : new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" }); };

export default function HrRecruitmentPage() {
  const [params, setParams] = useSearchParams();
  const [apps, setApps] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [stage, setStage] = useState("active");
  const [job, setJob] = useState("all");
  const [q, setQ] = useState("");
  const [view, setView] = useState("people");
  const [editJob, setEditJob] = useState(null);
  const openId = params.get("app");

  const load = useCallback(async () => {
    try {
      const [a, j] = await Promise.all([
        supabase.from("hr_job_applications").select("*").order("applied_at", { ascending: false }).then(unwrap),
        supabase.from("hr_job_openings").select("*").order("created_at").then(unwrap),
      ]);
      setApps(a); setJobs(j);
    } catch (e) { toast.error(e.message); setApps([]); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const jobOf = (id) => jobs.find((j) => j.id === id);
  const counts = useMemo(() => Object.fromEntries(STAGES.map(([k]) => [k, (apps || []).filter((a) => a.status === k).length])), [apps]);
  const shown = (apps || []).filter((a) =>
    (stage === "all" || (stage === "active" ? !["rejected", "withdrawn", "joined"].includes(a.status) : a.status === stage)) &&
    (job === "all" || a.job_opening_id === job) &&
    (!q || `${a.name} ${a.phone} ${a.application_number}`.toLowerCase().includes(q.toLowerCase())));
  const open = (apps || []).find((a) => a.id === openId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">Recruitment</h2>
          <p className="text-sm text-slate-500 mt-0.5">People apply at <a href="/careers" target="_blank" rel="noreferrer" className="text-blue-700 dark:text-blue-400 hover:underline">app.sankalpdesign.com/careers</a>. New applications show up here.</p>
        </div>
        <div className="inline-flex rounded-lg ring-1 ring-slate-200 dark:ring-slate-700 p-0.5 bg-white dark:bg-slate-900">
          {[["people", "Applicants"], ["jobs", "Jobs"]].map(([k, l]) => <button key={k} onClick={() => setView(k)} aria-pressed={view === k} className={cn("h-8 px-4 rounded-md text-sm font-medium", view === k ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900" : "text-slate-600 dark:text-slate-300")}>{l}</button>)}
        </div>
      </div>

      {!apps ? <Loading /> : view === "jobs" ? (
        <Panel title="Jobs" bodyClass="p-0" action={<button onClick={() => setEditJob({})} className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-sm font-semibold text-white"><Plus className="h-4 w-4" />New job</button>}>
          <table className="w-full text-sm"><tbody>{jobs.map((j) => (
            <tr key={j.id} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
              <td className="px-5 py-3"><div className="font-medium text-slate-900 dark:text-slate-100">{j.title}</div><div className="text-xs text-slate-400">{j.code} · {j.salary_range}</div></td>
              <td className="px-3 py-3 tabular-nums text-slate-600 dark:text-slate-300">{(apps || []).filter((a) => a.job_opening_id === j.id).length} applied</td>
              <td className="px-3 py-3">{j.status === "open" ? <span className="text-emerald-700 dark:text-emerald-400 font-medium">Open</span> : <span className="text-slate-400">{j.status === "draft" ? "Draft" : "Closed"}</span>}</td>
              <td className="px-5 py-3 text-right whitespace-nowrap">
                <button onClick={async () => { try { unwrap(await supabase.from("hr_job_openings").update({ status: j.status === "open" ? "closed" : "open" }).eq("id", j.id)); load(); } catch (e) { toast.error(e.message); } }} className="h-8 rounded-md px-2.5 text-xs font-medium text-slate-600 dark:text-slate-300 ring-1 ring-slate-200 dark:ring-slate-700 mr-1.5">{j.status === "open" ? "Close" : "Open"}</button>
                <button onClick={() => setEditJob(j)} className="h-8 rounded-md px-2.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40">Edit</button>
              </td>
            </tr>))}</tbody></table>
        </Panel>
      ) : (<>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Stage">
          {[["active", "In progress", (apps || []).filter((a) => !["rejected", "withdrawn", "joined"].includes(a.status)).length], ...STAGES.map(([k, l]) => [k, l, counts[k]]), ["all", "All", apps.length]].map(([k, l, n]) => (
            <button key={k} role="tab" aria-selected={stage === k} onClick={() => setStage(k)} className={cn("h-8 rounded-full px-3.5 text-sm font-medium ring-1 ring-inset", stage === k ? "bg-slate-900 text-white ring-slate-900 dark:bg-slate-100 dark:text-slate-900" : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 ring-slate-200 dark:ring-slate-700")}>{l} <span className="tabular-nums opacity-60">{n}</span></button>))}
        </div>
        <Panel bodyClass="p-0">
          <div className="flex flex-wrap gap-2 border-b border-slate-100 dark:border-slate-800 px-5 py-3">
            <div className="relative flex-1 min-w-[200px]"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone or application no." className={cn(input, "pl-9 h-9")} /></div>
            <select value={job} onChange={(e) => setJob(e.target.value)} className={cn(input, "h-9 w-auto")} aria-label="Job"><option value="all">All jobs</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</select>
          </div>
          {shown.length === 0 ? <Empty>No applicants here.</Empty> : (
            <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="hr-recruit-table">
              <thead><tr className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800"><th className="px-5 py-2.5 text-left font-medium">Applicant</th><th className="px-3 py-2.5 text-left font-medium">Job</th><th className="px-3 py-2.5 text-left font-medium">Experience</th><th className="px-3 py-2.5 text-left font-medium">Applied</th><th className="px-5 py-2.5 text-left font-medium">Stage</th></tr></thead>
              <tbody>{shown.map((a) => (
                <tr key={a.id} onClick={() => setParams({ app: a.id })} className="border-b last:border-0 border-slate-100 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="px-5 py-3"><div className="font-medium text-slate-900 dark:text-slate-100">{a.name}</div><div className="text-xs text-slate-400 tabular-nums">{a.phone}</div></td>
                  <td className="px-3 py-3 text-slate-600 dark:text-slate-300">{jobOf(a.job_opening_id)?.title || "—"}</td>
                  <td className="px-3 py-3 tabular-nums text-slate-600 dark:text-slate-300">{a.experience_years != null ? `${Number(a.experience_years)} yr` : "—"}</td>
                  <td className="px-3 py-3 text-slate-500 whitespace-nowrap">{ago(a.applied_at)}</td>
                  <td className="px-5 py-3"><Stage s={a.status} />{a.status === "interview_scheduled" && a.interview_date && <div className="text-xs text-slate-500 mt-1 tabular-nums">{new Date(`${a.interview_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}{a.interview_time ? ` · ${a.interview_time.slice(0, 5)}` : ""}</div>}</td>
                </tr>))}</tbody>
            </table></div>)}
        </Panel>
      </>)}
      {open && <Applicant a={open} job={jobOf(open.job_opening_id)} onClose={() => setParams({})} onChanged={load} />}
      {editJob && <JobDialog j={editJob} onClose={() => setEditJob(null)} onSaved={() => { setEditJob(null); load(); }} />}
    </div>
  );
}

function Applicant({ a, job, onClose, onChanged }) {
  const [hist, setHist] = useState([]);
  const [f, setF] = useState({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState(null);
  useEffect(() => {
    setPhoto(null);
    if (a.photo_path) supabase.storage.from("hr-cvs").createSignedUrl(a.photo_path, 600).then(({ data }) => setPhoto(data?.signedUrl || null));
    else if (a.photo_url) setPhoto(a.photo_url);
  }, [a.photo_path, a.photo_url]);
  useEffect(() => {
    setF({ interview_date: a.interview_date || "", interview_time: a.interview_time?.slice(0, 5) || "", interview_mode: a.interview_mode || "in_person", interviewer: a.interviewer || "", interview_feedback: a.interview_feedback || "", interview_rating: a.interview_rating || "", hr_notes: a.hr_notes || "", joining_date: a.joining_date || "" });
    supabase.from("hr_application_status_history").select("*").eq("application_id", a.id).order("changed_at").then(({ data }) => setHist(data || []));
  }, [a]);
  const openCv = async () => {
    if (a.cv_drive_file_id) {
      const w = window.open("", "_blank");
      const u = await hrDriveBlobUrl("cv", a.id);
      if (u && w) w.location.href = u; else { w?.close(); toast.error("Couldn't open the CV."); }
      return;
    }
    if (a.cv_path) {
      try { const { signedUrl } = unwrap(await supabase.storage.from("hr-cvs").createSignedUrl(a.cv_path, 300)); window.open(signedUrl, "_blank", "noopener"); }
      catch (e) { toast.error(e.message); }
    } else if (a.cv_url) window.open(a.cv_url, "_blank", "noopener");
  };
  const saveFields = async (extra = {}) => {
    const patch = { ...f, interview_date: f.interview_date || null, interview_time: f.interview_time || null, interview_rating: f.interview_rating ? Number(f.interview_rating) : null, joining_date: f.joining_date || null, ...extra };
    unwrap(await supabase.from("hr_job_applications").update(patch).eq("id", a.id));
  };
  const move = async (to) => {
    if (to === "interview_scheduled" && !f.interview_date) { toast.error("Pick the interview date first"); return; }
    setBusy(true);
    try { await saveFields(); unwrap(await supabase.rpc("hr_set_application_status", { p_id: a.id, p_status: to, p_note: note || null })); setNote(""); toast.success(`Moved to ${STAGE[to].l}`); onChanged(); }
    catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  const save = async () => { setBusy(true); try { await saveFields(); toast.success("Saved"); onChanged(); } catch (e) { toast.error(e.message); } finally { setBusy(false); } };
  const wa = `https://wa.me/91${a.phone}?text=${encodeURIComponent(`Hello ${a.name.split(" ")[0]}, this is Sankalp Group about your application for ${job?.title || "the job"}.${a.interview_date ? ` Your interview is on ${new Date(`${a.interview_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}${a.interview_time ? ` at ${a.interview_time.slice(0, 5)}` : ""}.` : ""}`)}`;
  const row = (l, v) => v ? <div className="flex justify-between gap-4 py-1.5"><dt className="text-slate-500">{l}</dt><dd className="text-right text-slate-800 dark:text-slate-200">{v}</dd></div> : null;
  const showInterview = ["shortlisted", "interview_scheduled", "interviewed", "selected"].includes(a.status);

  return (
    <Sheet open onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto" data-testid="hr-applicant">
        <SheetHeader className="text-left">
          <div className="flex items-center gap-2"><Stage s={a.status} /><span className="text-xs text-slate-400 tabular-nums">{a.application_number}</span></div>
          <div className="flex items-center gap-3">{photo && <img src={photo} alt="" className="h-14 w-14 rounded-full object-cover ring-2 ring-slate-100" />}<SheetTitle className="text-2xl">{a.name}</SheetTitle></div>
          <SheetDescription>{job?.title} · applied {ago(a.applied_at)}</SheetDescription>
        </SheetHeader>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href={`tel:${a.phone}`} className="h-9 inline-flex items-center gap-1.5 rounded-lg px-3 text-sm font-medium ring-1 ring-slate-200 dark:ring-slate-700"><Phone className="h-4 w-4" />{a.phone}</a>
          <a href={wa} target="_blank" rel="noreferrer" className="h-9 inline-flex items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200"><MessageCircle className="h-4 w-4" />WhatsApp</a>
          {(a.cv_drive_file_id || a.cv_path || a.cv_url) && <button onClick={openCv} className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 text-sm font-semibold text-white" data-testid="hr-open-cv"><FileText className="h-4 w-4" />Open CV<ExternalLink className="h-3.5 w-3.5 opacity-70" /></button>}
        </div>
        <dl className="mt-5 text-sm divide-y divide-slate-100 dark:divide-slate-800">
          {row("Experience", a.experience_years != null && (Number(a.experience_years) === 0 ? "Fresher" : `${Number(a.experience_years)} ${Number(a.experience_years) === 1 ? "year" : "years"}`))}
          {row("Education", a.education)}{row("Works at", a.current_company)}{row("Lives in", a.current_address)}
          {row("Expects", a.expected_salary && `₹${Number(a.expected_salary).toLocaleString("en-IN")}/month`)}{row("Email", a.email)}
        </dl>
        {a.last_email_status && <p className={cn("mt-3 text-xs", a.last_email_status === "sent" ? "text-emerald-700" : a.last_email_status === "failed" ? "text-amber-700" : "text-slate-500")}>
          Last email ({String(a.last_emailed_kind || "").replace(/_/g, " ")}): {a.last_email_status === "sent" ? "sent" : a.last_email_status === "failed" ? `not sent — ${a.last_email_error === "SMTP not configured" ? "email sending isn't set up yet" : a.last_email_error}` : "sending…"}</p>}
        {a.cover_note && <blockquote className="mt-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 px-4 py-3 text-sm text-slate-700 dark:text-slate-300">{a.cover_note}</blockquote>}

        {showInterview && <section className="mt-6 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Interview</h3>
          <div className="grid grid-cols-2 gap-3">
            <input type="date" value={f.interview_date} onChange={(e) => setF({ ...f, interview_date: e.target.value })} className={input} aria-label="Interview date" />
            <input type="time" value={f.interview_time} onChange={(e) => setF({ ...f, interview_time: e.target.value })} className={input} aria-label="Interview time" />
            <select value={f.interview_mode} onChange={(e) => setF({ ...f, interview_mode: e.target.value })} className={input} aria-label="How"><option value="in_person">At office</option><option value="phone">Phone</option><option value="video">Video call</option></select>
            <input value={f.interviewer} onChange={(e) => setF({ ...f, interviewer: e.target.value })} placeholder="Who takes it" className={input} />
          </div>
          {["interviewed", "selected"].includes(a.status) && <>
            <textarea rows={2} value={f.interview_feedback} onChange={(e) => setF({ ...f, interview_feedback: e.target.value })} placeholder="How did it go?" className={cn(input, "h-auto py-2")} />
            <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Rating">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" onClick={() => setF({ ...f, interview_rating: n })} aria-checked={Number(f.interview_rating) === n} role="radio" className={cn("h-8 w-8 rounded-md text-sm font-semibold ring-1 ring-inset", Number(f.interview_rating) >= n ? "bg-amber-400 text-white ring-amber-400" : "ring-slate-200 dark:ring-slate-700 text-slate-500")}>{n}</button>)}<span className="ml-2 text-xs text-slate-500">out of 5</span></div>
          </>}
          {a.status === "selected" && <label className="block text-sm"><span className="text-slate-600 dark:text-slate-300">Joining date</span><input type="date" value={f.joining_date} onChange={(e) => setF({ ...f, joining_date: e.target.value })} className={cn(input, "mt-1")} /></label>}
        </section>}

        <section className="mt-6 space-y-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Notes</h3>
          <textarea rows={2} value={f.hr_notes} onChange={(e) => setF({ ...f, hr_notes: e.target.value })} placeholder="Only admins see this" className={cn(input, "h-auto py-2")} />
          <button onClick={save} disabled={busy} className="h-9 rounded-lg px-4 text-sm font-medium ring-1 ring-slate-200 dark:ring-slate-700">Save</button>
        </section>

        {NEXT[a.status] && <section className="mt-6 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Next step</h3>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Short note for the history (optional)" className={input} />
          <div className="flex flex-wrap gap-2">{NEXT[a.status].map((to, i) => (
            <button key={to} onClick={() => move(to)} disabled={busy} className={cn("h-10 inline-flex items-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:opacity-50", i === 0 ? "bg-blue-700 text-white" : "text-rose-700 ring-1 ring-rose-200 dark:ring-rose-900")} data-testid={`hr-move-${to}`}>{busy && i === 0 && <Loader2 className="h-4 w-4 animate-spin" />}{STAGE[to].l}</button>))}</div>
          {a.status === "selected" && <p className="text-xs text-slate-500">After they join, add them in Employees and set their salary.</p>}
        </section>}

        {hist.length > 0 && <section className="mt-6">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">History</h3>
          <ol className="mt-2 space-y-2 border-l border-slate-200 dark:border-slate-700 pl-4">{hist.map((h) => (
            <li key={h.id} className="text-sm"><span className="text-slate-800 dark:text-slate-200">{STAGE[h.new_status]?.l || h.new_status}</span> <span className="text-xs text-slate-400">{new Date(h.changed_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>{h.note && <div className="text-xs text-slate-500">{h.note}</div>}</li>))}</ol>
        </section>}
      </SheetContent>
    </Sheet>
  );
}

function JobDialog({ j, onClose, onSaved }) {
  const isNew = !j.id;
  const [f, setF] = useState({ code: j.code || "", title: j.title || "", department: j.department || "", employment_type: j.employment_type || "Full Time", work_type: j.work_type || "", experience_required: j.experience_required || "", salary_range: j.salary_range || "", location: j.location || "Chinar Park (Jyangra), Kolkata – 700059", description: j.description || "", responsibilities: j.responsibilities || "", eligibility: j.eligibility || "", skills: j.skills || "", status: j.status || "open" });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const row = { ...f, code: f.code.trim().toUpperCase() };
      unwrap(isNew ? await supabase.from("hr_job_openings").insert(row) : await supabase.from("hr_job_openings").update(row).eq("id", j.id));
      toast.success(isNew ? "Job added" : "Job saved"); onSaved();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  const F = ({ l, k, area, hint }) => <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">{l}</span>{area ? <textarea rows={4} value={f[k]} onChange={set(k)} className={cn(input, "mt-1 h-auto py-2")} /> : <input value={f[k]} onChange={set(k)} className={cn(input, "mt-1")} />}{hint && <span className="text-[11px] text-slate-400">{hint}</span>}</label>;
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{isNew ? "New job" : `Edit ${j.title}`}</DialogTitle><DialogDescription>Open jobs show on the careers page straight away.</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <div className="grid grid-cols-[120px_1fr] gap-3">{F({ l: "Code", k: "code", hint: "3 letters, e.g. SKD" })}{F({ l: "Title", k: "title" })}</div>
          <div className="grid grid-cols-2 gap-3">{F({ l: "Pay", k: "salary_range" })}{F({ l: "Experience", k: "experience_required" })}{F({ l: "Type", k: "employment_type" })}{F({ l: "Work", k: "work_type" })}</div>
          {F({ l: "Where", k: "location" })}
          {F({ l: "About the role", k: "description", area: true })}
          {F({ l: "What they'll do", k: "responsibilities", area: true, hint: "One point per line" })}
          {F({ l: "Who can apply", k: "eligibility", area: true, hint: "One point per line" })}
          {F({ l: "Skills", k: "skills", area: true, hint: "One point per line" })}
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={onClose} className="h-10 rounded-lg px-4 text-sm text-slate-600">Cancel</button>
            <button disabled={busy || !f.code || !f.title} className="h-10 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />}{isNew ? "Add job" : "Save job"}</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
