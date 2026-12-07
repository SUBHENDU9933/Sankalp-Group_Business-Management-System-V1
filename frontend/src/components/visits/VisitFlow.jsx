import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, MapPin, Navigation, Phone, ImagePlus, Loader2, CheckCircle2, Plus, Trash2, Check, AlertTriangle, MessageCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { STAGES, DriveThumb, when, timeOnly } from "@/components/visits/visitUi";
import {
  PURPOSE, nameOf, addressOf, mapsLink, phoneOf, visitStage, startVisit, addVisitPhoto, visitFiles,
  fetchReport, saveReport, submitReport, fetchSnags, addSnag, setSnagStatus, deleteSnag,
} from "@/services/visitService";

const ROOMS = ["Living", "Dining", "Kitchen", "Master bedroom", "Bedroom", "Kids room", "Pooja", "Balcony", "Bathroom", "Study", "Full home"];
const WORK_STAGES = ["Civil", "Electrical", "Plumbing", "False ceiling", "Carpentry", "Painting", "Finishing", "Handover"];
const LEAD_NEXT = [
  ["floor_plan_site_info", "Floor plan & site info received"], ["estimate_to_be_created", "Ready for estimate"],
  ["quotation_given", "Quotation given"], ["need_followup", "Needs follow-up"], ["lost", "Not interested"],
];
const field = "w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-[15px] focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600";
const primary = "h-12 rounded-xl bg-[#16213E] px-5 text-[15px] font-semibold text-white disabled:opacity-50 inline-flex items-center justify-center gap-2";

export default function VisitFlow({ visit: initial, onChanged }) {
  const { isAdmin, isRM } = useAuth();
  const [v, setV] = useState(initial);
  const [files, setFiles] = useState([]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const stage = visitStage(v, today);
  const loadFiles = useCallback(() => visitFiles(v.id).then(setFiles).catch(() => {}), [v.id]);
  useEffect(() => { setV(initial); }, [initial]);
  useEffect(() => { loadFiles(); }, [loadFiles]);
  const selfie = files.find((f) => f.kind === "selfie");
  const closed = ["completed", "customer_cancelled", "team_cancelled", "customer_no_show"].includes(v.status);
  const changed = (row) => { const next = { ...v, ...row }; setV(next); onChanged?.(next); };

  return (
    <div className="space-y-5" data-testid="visit-flow">
      <header>
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", STAGES[stage]?.chip)}>{STAGES[stage]?.label}</span>
          <span>{v.category === "project_visit" ? "Project visit" : "Lead visit"} · {PURPOSE[v.meeting_type] || "Visit"}</span>
        </div>
        <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{nameOf(v)}</h2>
        <div className="mt-1 text-sm text-slate-500 tabular-nums">{when(v.start_at)}{v.owner?.full_name ? ` · ${v.owner.full_name}` : ""}</div>
        {addressOf(v) && <p className="mt-3 flex items-start gap-2 text-[15px] text-slate-700 dark:text-slate-300"><MapPin className="h-4 w-4 mt-1 shrink-0 text-slate-400" />{addressOf(v)}</p>}
        <div className="mt-3 flex gap-2">
          {mapsLink(v) && <a href={mapsLink(v)} target="_blank" rel="noreferrer" className="h-10 inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 text-sm font-medium"><Navigation className="h-4 w-4" />Directions</a>}
          {phoneOf(v) && <a href={`tel:${phoneOf(v)}`} className="h-10 inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 text-sm font-medium"><Phone className="h-4 w-4" />Call</a>}
        </div>
      </header>

      {/* step 1 — arrive */}
      {v.visit_started_at ? (
        <Proof v={v} selfie={selfie} showDistance={isAdmin || isRM} />
      ) : !closed && <StartVisit v={v} onStarted={(row) => { changed(row); loadFiles(); }} />}

      {/* step 2 — report */}
      {(v.visit_started_at || v.status === "completed") && (
        v.category === "project_visit"
          ? <ProjectReport v={v} files={files} reloadFiles={loadFiles} readOnly={v.status === "completed"} onDone={changed} />
          : <LeadReport v={v} files={files} reloadFiles={loadFiles} readOnly={v.status === "completed"} onDone={changed} />
      )}
      {!v.visit_started_at && v.status === "completed" && <p className="text-sm text-slate-500">This visit was closed before visit check-in existed.</p>}
    </div>
  );
}

function Step({ n, title, done, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
      <div className="flex items-center gap-3 mb-4">
        <span className={cn("h-7 w-7 rounded-full grid place-items-center text-sm font-semibold", done ? "bg-emerald-600 text-white" : "bg-[#16213E] text-white")}>{done ? <Check className="h-4 w-4" /> : n}</span>
        <h3 className="font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      </div>
      {children}
    </section>
  );
}

function StartVisit({ v, onStarted }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    setBusy(true);
    try { const { row, pos } = await startVisit(v, f); toast.success(pos?.error ? "Visit started — location was off" : "Visit started"); onStarted(row); }
    catch (err) { toast.error(err.message || "Couldn't start the visit"); } finally { setBusy(false); }
  };
  return (
    <Step n={1} title="Reach the site">
      <input ref={ref} type="file" accept="image/*" capture="user" className="hidden" onChange={pick} />
      <p className="text-sm text-slate-500 mb-4">When you're at the site, take a selfie. Your location is saved with it as proof of the visit. If you haven't checked in today, this also counts as your field attendance.</p>
      <button onClick={() => ref.current?.click()} disabled={busy} className={cn(primary, "w-full")} data-testid="visit-start">
        {busy ? <><Loader2 className="h-5 w-5 animate-spin" />Saving selfie and location…</> : <><Camera className="h-5 w-5" />Start visit with selfie</>}
      </button>
    </Step>
  );
}

function Proof({ v, selfie, showDistance }) {
  const far = v.visit_distance_m != null && v.visit_distance_m > 300;
  return (
    <Step n={1} title="Reached the site" done>
      <div className="flex gap-4" data-testid="visit-proof">
        {selfie ? <DriveThumb fileId={selfie.file?.id} alt="Visit selfie" className="h-20 w-20 shrink-0" /> : <div className="h-20 w-20 rounded-xl bg-slate-100 dark:bg-slate-800" />}
        <dl className="text-sm space-y-1">
          <div className="text-slate-900 dark:text-slate-100 font-semibold tabular-nums">Started {timeOnly(v.visit_started_at)}</div>
          <div className="text-slate-500">{v.visit_lat == null ? <span className="inline-flex items-center gap-1 text-amber-700"><AlertTriangle className="h-3.5 w-3.5" />Location was off</span>
            : v.visit_distance_m != null ? <span className={far ? "text-amber-700" : ""}>{v.visit_distance_m < 1000 ? `${Math.round(v.visit_distance_m)} m` : `${(v.visit_distance_m / 1000).toFixed(1)} km`} from the site address</span>
            : <a className="text-blue-700 dark:text-blue-400 hover:underline" href={`https://www.google.com/maps?q=${v.visit_lat},${v.visit_lng}`} target="_blank" rel="noreferrer">See where the selfie was taken</a>}</div>
          {showDistance && v.visit_accuracy_m != null && <div className="text-xs text-slate-400">GPS accuracy ±{Math.round(v.visit_accuracy_m)} m</div>}
        </dl>
      </div>
    </Step>
  );
}

// ---- shared report pieces ------------------------------------------------------------------------
function useReport(v) {
  const [data, setData] = useState(null);
  const [next, setNext] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const t = useRef(null);
  useEffect(() => { fetchReport(v.id).then((r) => { setData(r?.data || {}); setNext(r?.next_visit_date || ""); setSavedAt(r?.updated_at || null); }).catch(() => setData({})); }, [v.id]);
  const persist = useCallback(async (d, nv) => { setSaving(true); try { const r = await saveReport(v, d, nv); setSavedAt(r.updated_at); } catch (e) { toast.error(e.message); } finally { setSaving(false); } }, [v]);
  const set = (patch) => { setData((d) => { const nd = { ...d, ...patch }; clearTimeout(t.current); t.current = setTimeout(() => persist(nd, next), 900); return nd; }); };
  const setNextDate = (val) => { setNext(val); clearTimeout(t.current); t.current = setTimeout(() => persist(data, val), 600); };
  return { data, set, next, setNextDate, saving, savedAt, flush: () => persist(data, next) };
}

function SavedNote({ saving, savedAt }) {
  return <span className="text-xs text-slate-400" aria-live="polite">{saving ? "Saving draft…" : savedAt ? `Draft saved ${timeOnly(savedAt)}` : "Changes save as a draft"}</span>;
}

function Chips({ options, value = [], onChange, disabled }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => { const on = value.includes(o); return (
        <button key={o} type="button" disabled={disabled} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
          className={cn("h-9 rounded-full px-3.5 text-sm font-medium ring-1 ring-inset transition-colors", on ? "bg-[#16213E] text-white ring-[#16213E]" : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 ring-slate-200 dark:ring-slate-700")} aria-pressed={on}>{o}</button>); })}
    </div>
  );
}

function PhotoStrip({ v, files, kinds, addKind, label, reload, readOnly }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(0);
  const list = files.filter((f) => kinds.includes(f.kind));
  const pick = async (e) => {
    const fs = Array.from(e.target.files || []); e.target.value = ""; if (!fs.length) return;
    setBusy(fs.length);
    for (const f of fs) { try { await addVisitPhoto(v, f, addKind); } catch (err) { toast.error(`${f.name}: ${err.message}`); } setBusy((n) => n - 1); }
    reload();
  };
  return (
    <div>
      <div className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-300">{label} <span className="text-slate-400 font-normal">{list.length || ""}</span></div>
      <div className="flex flex-wrap gap-2">
        {list.map((f) => <DriveThumb key={f.id} fileId={f.file?.id} alt={f.file?.file_name} className="h-20 w-20" onClick={() => f.file?.drive_url && window.open(f.file.drive_url, "_blank", "noopener")} />)}
        {!readOnly && <button type="button" onClick={() => ref.current?.click()} className="h-20 w-20 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-600 grid place-items-center text-slate-400" aria-label={`Add ${label.toLowerCase()}`}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}</button>}
      </div>
      <input ref={ref} type="file" accept={addKind === "floor_plan" ? "image/*,application/pdf" : "image/*"} multiple className="hidden" onChange={pick} />
    </div>
  );
}

function Finish({ v, kind, flush, onDone }) {
  const [f, setF] = useState({ outcome: "", nextAction: "", nextActionDate: "", stage: "" });
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { await flush(); const row = await submitReport(v, { outcome: f.outcome, nextAction: f.nextAction, nextActionDate: f.nextActionDate, leadStageAfter: kind === "lead_visit" ? f.stage : null }); toast.success("Visit finished"); onDone(row); }
    catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <Step n={3} title="Finish the visit">
      <div className="space-y-4">
        <label className="block text-sm text-slate-600 dark:text-slate-300">How did it go?<textarea rows={2} value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })} className={cn(field, "mt-1.5")} placeholder={kind === "lead_visit" ? "e.g. Client liked the layout, wants kitchen first" : "e.g. Carpentry on track, two issues found"} /></label>
        {kind === "lead_visit" && (
          <div>
            <div className="text-sm text-slate-600 dark:text-slate-300 mb-2">Where is this lead now? <span className="text-slate-400">(a suggestion for the lead's owner — the stage isn't changed automatically)</span></div>
            <div className="flex flex-wrap gap-2">{LEAD_NEXT.map(([k, l]) => <button type="button" key={k} onClick={() => setF({ ...f, stage: f.stage === k ? "" : k })} aria-pressed={f.stage === k}
              className={cn("h-9 rounded-full px-3.5 text-sm font-medium ring-1 ring-inset", f.stage === k ? "bg-[#16213E] text-white ring-[#16213E]" : "ring-slate-200 dark:ring-slate-700 text-slate-700 dark:text-slate-300")}>{l}</button>)}</div>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
          <label className="block text-sm text-slate-600 dark:text-slate-300">Next step<input value={f.nextAction} onChange={(e) => setF({ ...f, nextAction: e.target.value })} className={cn(field, "mt-1.5")} placeholder={kind === "lead_visit" ? "e.g. Make estimate" : "e.g. Fix snags, next check"} /></label>
          <label className="block text-sm text-slate-600 dark:text-slate-300">By<input type="date" value={f.nextActionDate} onChange={(e) => setF({ ...f, nextActionDate: e.target.value })} className={cn(field, "mt-1.5")} /></label>
        </div>
        <button onClick={go} disabled={busy} className={cn(primary, "w-full")} data-testid="visit-finish">{busy ? "Finishing…" : <><CheckCircle2 className="h-5 w-5" />Finish visit</>}</button>
      </div>
    </Step>
  );
}

function WhatsAppUpdate({ v }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const phone = String(phoneOf(v) || "").replace(/\D/g, "").slice(-10);
  const build = async () => {
    const [r, sn] = await Promise.all([fetchReport(v.id).catch(() => null), fetchSnags(v.id).catch(() => [])]);
    const d = r?.data || {};
    const open = sn.filter((x) => x.status === "open");
    const lines = [
      `Hello ${(nameOf(v) || "").split(" ")[0]}, here is today's update for your ${v.project?.project_name || "home interior"}:`,
      d.progress_pct != null ? `• Work done: about ${d.progress_pct}%` : null,
      d.stages?.length ? `• Going on now: ${d.stages.join(", ")}` : null,
      open.length ? `• Being fixed: ${open.map((x) => x.title).join("; ")}` : null,
      r?.next_visit_date ? `• Next visit: ${new Date(`${r.next_visit_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : null,
      "— Team Sankalp",
    ].filter(Boolean);
    setText(lines.join("\n")); setOpen(true);
  };
  if (!phone) return null;
  return (
    <div className="mt-4">
      {!open ? <button onClick={build} className="h-10 inline-flex items-center gap-2 rounded-xl bg-white dark:bg-slate-900 px-4 text-sm font-semibold text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-200 dark:ring-emerald-900" data-testid="visit-wa-update"><MessageCircle className="h-4 w-4" />Send update to customer on WhatsApp</button>
        : (<div className="space-y-2">
          <label className="block text-xs text-emerald-900/70 dark:text-emerald-200/70">Check the message before sending. You can change anything.</label>
          <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} className={cn(field, "text-sm")} />
          <div className="flex gap-2">
            <a href={`https://wa.me/91${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="h-10 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white"><MessageCircle className="h-4 w-4" />Open WhatsApp</a>
            <button onClick={() => setOpen(false)} className="h-10 rounded-xl px-4 text-sm font-medium text-slate-600">Cancel</button>
          </div>
        </div>)}
    </div>
  );
}

function DoneSummary({ v }) {
  return (
    <section className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 p-5 text-sm text-emerald-900 dark:text-emerald-200" data-testid="visit-done">
      <div className="flex items-center gap-2 font-semibold"><CheckCircle2 className="h-4 w-4" />Finished{v.completed_at ? ` ${when(v.completed_at)}` : ""}</div>
      {v.outcome && <p className="mt-2">{v.outcome}</p>}
      {v.next_action && <p className="mt-1 text-emerald-800/80 dark:text-emerald-300/80">Next: {v.next_action}{v.next_action_date ? ` by ${new Date(`${v.next_action_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}</p>}
      {v.category === "project_visit" && <WhatsAppUpdate v={v} />}
    </section>
  );
}

// ---- Lead visit report ------------------------------------------------------------------------------
function LeadReport({ v, files, reloadFiles, readOnly, onDone }) {
  const r = useReport(v);
  if (!r.data) return <div className="py-8 grid place-items-center"><Loader2 className="h-5 w-5 animate-spin text-slate-300" /></div>;
  const d = r.data;
  return (
    <>
      <Step n={2} title="Site report" done={readOnly}>
        <div className="space-y-5">
          <div><div className="mb-2 text-sm text-slate-600 dark:text-slate-300">Rooms to do</div><Chips options={ROOMS} value={d.rooms || []} onChange={(rooms) => r.set({ rooms })} disabled={readOnly} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm text-slate-600 dark:text-slate-300">Budget<input disabled={readOnly} value={d.budget || ""} onChange={(e) => r.set({ budget: e.target.value })} className={cn(field, "mt-1.5")} placeholder="e.g. ₹6–8 lakh" /></label>
            <label className="block text-sm text-slate-600 dark:text-slate-300">Flat / site size<input disabled={readOnly} value={d.size || ""} onChange={(e) => r.set({ size: e.target.value })} className={cn(field, "mt-1.5")} placeholder="e.g. 3BHK, 1250 sq ft" /></label>
          </div>
          <label className="block text-sm text-slate-600 dark:text-slate-300">What the client wants<textarea disabled={readOnly} rows={3} value={d.requirement || ""} onChange={(e) => r.set({ requirement: e.target.value })} className={cn(field, "mt-1.5")} /></label>
          <label className="block text-sm text-slate-600 dark:text-slate-300">Measurements<textarea disabled={readOnly} rows={3} value={d.measurement || ""} onChange={(e) => r.set({ measurement: e.target.value })} className={cn(field, "mt-1.5 font-mono text-sm")} placeholder="Kitchen 10×8 ft, ceiling 10 ft…" /></label>
          <PhotoStrip v={v} files={files} kinds={["site_photo"]} addKind="site_photo" label="Site photos" reload={reloadFiles} readOnly={readOnly} />
          <PhotoStrip v={v} files={files} kinds={["floor_plan", "measurement"]} addKind="floor_plan" label="Floor plan" reload={reloadFiles} readOnly={readOnly} />
          <label className="block text-sm text-slate-600 dark:text-slate-300">Notes<textarea disabled={readOnly} rows={2} value={d.notes || ""} onChange={(e) => r.set({ notes: e.target.value })} className={cn(field, "mt-1.5")} /></label>
          {!readOnly && <SavedNote saving={r.saving} savedAt={r.savedAt} />}
        </div>
      </Step>
      {readOnly ? <DoneSummary v={v} /> : <Finish v={v} kind="lead_visit" flush={r.flush} onDone={onDone} />}
    </>
  );
}

// ---- Project visit report -------------------------------------------------------------------------
function ProjectReport({ v, files, reloadFiles, readOnly, onDone }) {
  const r = useReport(v);
  const [snags, setSnags] = useState([]);
  const loadSnags = useCallback(() => fetchSnags(v.id).then(setSnags).catch(() => {}), [v.id]);
  useEffect(() => { loadSnags(); }, [loadSnags]);
  if (!r.data) return <div className="py-8 grid place-items-center"><Loader2 className="h-5 w-5 animate-spin text-slate-300" /></div>;
  const d = r.data;
  const pct = Number(d.progress_pct ?? 0);
  return (
    <>
      <Step n={2} title="Progress report" done={readOnly}>
        <div className="space-y-5">
          <div>
            <div className="flex items-baseline justify-between"><span className="text-sm text-slate-600 dark:text-slate-300">Work done</span><span className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{pct}%</span></div>
            <input type="range" min="0" max="100" step="5" disabled={readOnly} value={pct} onChange={(e) => r.set({ progress_pct: Number(e.target.value) })} className="mt-2 w-full accent-[#16213E]" aria-label="Work done, percent" />
          </div>
          <div><div className="mb-2 text-sm text-slate-600 dark:text-slate-300">Work going on now</div><Chips options={WORK_STAGES} value={d.stages || []} onChange={(stages) => r.set({ stages })} disabled={readOnly} /></div>
          <label className="block text-sm text-slate-600 dark:text-slate-300">What you checked<textarea disabled={readOnly} rows={2} value={d.checked || ""} onChange={(e) => r.set({ checked: e.target.value })} className={cn(field, "mt-1.5")} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm text-slate-600 dark:text-slate-300">Material needed<input disabled={readOnly} value={d.material_needed || ""} onChange={(e) => r.set({ material_needed: e.target.value })} className={cn(field, "mt-1.5")} placeholder="None" /></label>
            <label className="block text-sm text-slate-600 dark:text-slate-300">Who was working<input disabled={readOnly} value={d.workers || ""} onChange={(e) => r.set({ workers: e.target.value })} className={cn(field, "mt-1.5")} placeholder="e.g. 2 carpenters (Raju team)" /></label>
          </div>
          <PhotoStrip v={v} files={files} kinds={["before"]} addKind="before" label="Before photos" reload={reloadFiles} readOnly={readOnly} />
          <PhotoStrip v={v} files={files} kinds={["after", "site_photo"]} addKind="after" label="Progress photos" reload={reloadFiles} readOnly={readOnly} />
          <Snags v={v} snags={snags} files={files} reload={() => { loadSnags(); reloadFiles(); }} readOnly={readOnly} />
          <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
            <label className="block text-sm text-slate-600 dark:text-slate-300">Notes<textarea disabled={readOnly} rows={2} value={d.notes || ""} onChange={(e) => r.set({ notes: e.target.value })} className={cn(field, "mt-1.5")} /></label>
            <label className="block text-sm text-slate-600 dark:text-slate-300">Next visit<input type="date" disabled={readOnly} value={r.next} onChange={(e) => r.setNextDate(e.target.value)} className={cn(field, "mt-1.5")} /></label>
          </div>
          {!readOnly && <SavedNote saving={r.saving} savedAt={r.savedAt} />}
        </div>
      </Step>
      {readOnly ? <DoneSummary v={v} /> : <Finish v={v} kind="project_visit" flush={r.flush} onDone={onDone} />}
    </>
  );
}

function Snags({ v, snags, files, reload, readOnly }) {
  const [f, setF] = useState({ title: "", ownerText: "", dueDate: "" });
  const [busy, setBusy] = useState(false);
  const photoRef = useRef(null); const [photoFor, setPhotoFor] = useState(null);
  const add = async (e) => { e.preventDefault(); if (!f.title.trim()) return; setBusy(true); try { await addSnag(v, f); setF({ title: "", ownerText: "", dueDate: "" }); reload(); } catch (err) { toast.error(err.message); } finally { setBusy(false); } };
  const pickPhoto = async (e) => { const file = e.target.files?.[0]; e.target.value = ""; if (!file || !photoFor) return; try { await addVisitPhoto(v, file, "snag", photoFor); reload(); } catch (err) { toast.error(err.message); } };
  const open = snags.filter((s) => s.status === "open").length;
  return (
    <div data-testid="visit-snags">
      <div className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-300">Snags <span className="text-slate-400 font-normal">{snags.length ? `${open} open of ${snags.length}` : ""}</span></div>
      <ul className="space-y-2">
        {snags.map((s) => {
          const ph = files.filter((x) => x.snag_id === s.id);
          return (
            <li key={s.id} className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
              <button disabled={readOnly} onClick={async () => { await setSnagStatus(s.id, s.status === "open" ? "fixed" : "open"); reload(); }} aria-label={s.status === "open" ? "Mark fixed" : "Mark open again"}
                className={cn("mt-0.5 h-6 w-6 shrink-0 rounded-full grid place-items-center ring-1 ring-inset", s.status === "fixed" ? "bg-emerald-600 text-white ring-emerald-600" : "ring-slate-300")}>{s.status === "fixed" && <Check className="h-3.5 w-3.5" />}</button>
              <div className="flex-1 min-w-0">
                <div className={cn("text-[15px] text-slate-900 dark:text-slate-100", s.status === "fixed" && "line-through text-slate-400")}>{s.title}</div>
                <div className="text-xs text-slate-500">{[s.owner_text, s.due_date && `by ${new Date(`${s.due_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`].filter(Boolean).join(" · ") || "No one assigned"}</div>
                {(ph.length > 0 || !readOnly) && <div className="mt-2 flex gap-2">{ph.map((p) => <DriveThumb key={p.id} fileId={p.file?.id} className="h-12 w-12" alt="Snag photo" />)}
                  {!readOnly && <button onClick={() => { setPhotoFor(s.id); photoRef.current?.click(); }} className="h-12 w-12 rounded-lg border border-dashed border-slate-300 grid place-items-center text-slate-400" aria-label="Add snag photo"><Camera className="h-4 w-4" /></button>}</div>}
              </div>
              {!readOnly && <button onClick={async () => { await deleteSnag(s.id); reload(); }} className="h-8 w-8 grid place-items-center text-slate-300 hover:text-rose-600" aria-label="Remove snag"><Trash2 className="h-4 w-4" /></button>}
            </li>);
        })}
      </ul>
      <input ref={photoRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pickPhoto} />
      {!readOnly && (
        <form onSubmit={add} className="mt-2 grid gap-2 sm:grid-cols-[1fr_170px_auto]">
          <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="What's wrong? e.g. Wardrobe shutter not aligned" className={cn(field, "sm:col-span-3")} data-testid="snag-title" />
          <input value={f.ownerText} onChange={(e) => setF({ ...f, ownerText: e.target.value })} placeholder="Who fixes it" className={field} />
          <input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} className={field} aria-label="Fix by" />
          <button disabled={busy || !f.title.trim()} className="h-11 rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40"><Plus className="h-4 w-4" />Add</button>
        </form>
      )}
    </div>
  );
}

