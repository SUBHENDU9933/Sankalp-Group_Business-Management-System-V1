import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, History, Loader2, MapPin, Phone, Search, User } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { hrDriveBlobUrl } from "@/services/hrService";

// Site visits recorded in the old HR app (HRMS), read-only. Desktop and phone share this.
const fetchOldVisits = async () => { const { data, error } = await supabase.rpc("old_field_visits"); if (error) throw error; return data || []; };
const when = (t) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const monthKey = (t) => new Date(t).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "long", year: "numeric" });
const tidy = (s) => (s || "").replace(/\s+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\B\w+/g, (w) => w.toLowerCase());
const STATUS = { lost: "Lost lead", converted: "Customer", quotation_given: "Quotation given", floor_plan_site_info: "Floor plan / site info", site_visit: "Site visit", contacted: "Contacted", new: "New", need_followup: "Follow-up", not_contacted: "Not contacted", estimate_to_be_created: "Estimate to make" };

const isPublicDrive = (u) => /googleusercontent\.com\//.test(u || "");
export function OldImg({ visitId, kind, idx, src, alt, className }) {
  const [url, setUrl] = useState(isPublicDrive(src) ? src : null);
  useEffect(() => {
    if (isPublicDrive(src)) return undefined;
    let alive = true;
    hrDriveBlobUrl("old_visit_file", `${visitId}|${kind}|${idx}`).then((u) => alive && setUrl(u || src)).catch(() => alive && setUrl(src));
    return () => { alive = false; };
  }, [visitId, kind, idx, src]);
  return url ? <img src={url} alt={alt} loading="lazy" className={className} /> : <div className={cn(className, "bg-slate-100 dark:bg-slate-800")} />;
}

function Detail({ v, mobile, onBack }) {
  const leadHref = v.customer_id ? (mobile ? `/m/customers/${v.customer_id}` : `/customers/${v.customer_id}`) : v.lead_id ? (mobile ? `/m/leads/${v.lead_id}` : `/leads?lead=${v.lead_id}`) : null;
  const money = (b) => (/^\d+(\.\d+)?$/.test(String(b || "").trim()) ? `₹${Number(b).toLocaleString("en-IN")}` : b);
  const facts = [["Budget", money(v.budget)], ["Requirement", v.requirement], ["Measurements", v.measurement], ["Notes", v.notes]].filter(([, x]) => x);
  return (
    <div className="space-y-5" data-testid="old-visit-detail">
      {onBack && <button onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300"><ArrowLeft className="h-4 w-4" />Old visits</button>}
      <div>
        <div className="text-xs font-medium text-slate-500">Site visit · old HR app</div>
        <h2 className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{tidy(v.name) || "No name"}</h2>
        <div className="mt-1 text-sm text-slate-600 dark:text-slate-300">{when(v.visit_at)} · {v.employee || "—"}</div>
      </div>
      <div className="flex flex-wrap gap-2">
        {v.phone && <a href={`tel:${v.phone.split(/[/,]/)[0].trim()}`} className="h-9 inline-flex items-center gap-1.5 rounded-lg px-3 text-sm font-medium ring-1 ring-slate-200 dark:ring-slate-700"><Phone className="h-4 w-4" />{v.phone}</a>}
        {v.lat != null && <a href={`https://www.google.com/maps?q=${v.lat},${v.lng}`} target="_blank" rel="noreferrer" className="h-9 inline-flex items-center gap-1.5 rounded-lg px-3 text-sm font-medium ring-1 ring-slate-200 dark:ring-slate-700"><MapPin className="h-4 w-4" />Where the selfie was taken</a>}
        {leadHref && <Link to={leadHref} className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-[#16213E] px-3 text-sm font-semibold text-white"><User className="h-4 w-4" />Open {v.customer_id ? "customer" : "lead"}</Link>}
        {v.lead_id && <span className="self-center text-xs text-slate-500">These photos are also in the {v.customer_id ? "customer" : "lead"}'s Files.</span>}
      </div>
      {v.lead_id ? <p className="text-sm text-slate-500">Linked to {v.customer_id ? "customer" : "lead"} <b className="text-slate-700 dark:text-slate-200">{tidy(v.lead_name)}</b>{v.lead_status && !v.customer_id ? ` · ${STATUS[v.lead_status] || v.lead_status}` : ""}</p>
        : <p className="text-sm text-amber-700">Not linked to any lead.</p>}
      {v.place && <p className="text-sm text-slate-700 dark:text-slate-300"><MapPin className="inline h-4 w-4 -mt-0.5 mr-1 text-slate-400" />{v.place}</p>}
      {facts.length > 0 && <dl className="rounded-xl bg-white dark:bg-slate-900 ring-1 ring-slate-200 dark:ring-slate-800 divide-y divide-slate-100 dark:divide-slate-800 text-sm">
        {facts.map(([k, x]) => <div key={k} className="px-4 py-2.5"><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-0.5 whitespace-pre-line text-slate-800 dark:text-slate-200">{x}</dd></div>)}
      </dl>}
      <section>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Photos <span className="font-normal text-slate-400">{(v.photos || []).length}</span></h3>
        <div className={cn("mt-2 grid gap-2", mobile ? "grid-cols-3" : "grid-cols-4")}>
          {v.selfie && <div className="relative block aspect-square overflow-hidden rounded-lg bg-slate-100"><OldImg visitId={v.id} kind="selfie" idx={0} src={v.selfie} alt="Visit selfie" className="h-full w-full object-cover" /><span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 text-[10px] text-white">Selfie</span></div>}
          {(v.photos || []).map((u, i) => <div key={i} className="block aspect-square overflow-hidden rounded-lg bg-slate-100"><OldImg visitId={v.id} kind="photo" idx={i} src={u} alt={`Site photo ${i + 1}`} className="h-full w-full object-cover" /></div>)}
        </div>
      </section>
    </div>
  );
}

export default function OldVisits({ mobile = false }) {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const [who, setWho] = useState("all");
  const [link, setLink] = useState("all");
  const [open, setOpen] = useState(null);
  useEffect(() => { fetchOldVisits().then(setRows).catch((e) => { toast.error(e.message); setRows([]); }); }, []);

  const people = useMemo(() => Array.from(new Set((rows || []).map((r) => r.employee).filter(Boolean))).sort(), [rows]);
  const shown = (rows || []).filter((r) => (who === "all" || r.employee === who) && (link === "all" || (link === "linked" ? r.lead_id : !r.lead_id))
    && (!q || `${r.name} ${r.phone} ${r.place} ${r.lead_name}`.toLowerCase().includes(q.toLowerCase())));
  const groups = shown.reduce((m, r) => { const k = monthKey(r.visit_at); (m[k] = m[k] || []).push(r); return m; }, {});

  if (mobile && open) return <div className="px-4 pt-3 pb-24"><Detail v={open} mobile onBack={() => setOpen(null)} /></div>;

  return (
    <div className={cn(mobile ? "px-4 pt-3 pb-24 space-y-4" : "space-y-5")} data-testid="old-visits">
      <div className="flex items-start gap-3 rounded-xl bg-slate-100 dark:bg-slate-900 px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
        <History className="h-4 w-4 mt-0.5 shrink-0" /><span>Site visits recorded in the old HR app before the move. They can be viewed here but not changed.</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[180px]"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone or place" className="h-10 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 text-sm" /></div>
        {people.length > 1 && <select value={who} onChange={(e) => setWho(e.target.value)} className="h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm" aria-label="Who went"><option value="all">Everyone</option>{people.map((p) => <option key={p}>{p}</option>)}</select>}
        <select value={link} onChange={(e) => setLink(e.target.value)} className="h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm" aria-label="Linked"><option value="all">All</option><option value="linked">Linked to a lead</option><option value="unlinked">Not linked</option></select>
      </div>
      {!rows ? <div className="py-16 grid place-items-center"><Loader2 className="h-6 w-6 animate-spin text-slate-300" /></div>
        : shown.length === 0 ? <p className="py-14 text-center text-sm text-slate-500">No old visits match.</p>
        : Object.entries(groups).map(([m, list]) => (
          <section key={m}>
            <h2 className="mb-2.5 text-sm font-semibold text-slate-500">{m} <span className="font-normal opacity-70">{list.length}</span></h2>
            <div className={cn("grid gap-3", !mobile && "md:grid-cols-2 xl:grid-cols-3")}>
              {list.map((r) => (
                <button key={r.id} onClick={() => setOpen(r)} className="text-left rounded-2xl bg-white dark:bg-slate-900 ring-1 ring-slate-200 dark:ring-slate-800 p-4 hover:ring-slate-300 transition-shadow" data-testid="old-visit-card">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{tidy(r.name) || "No name"}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{when(r.visit_at)} · {r.employee}</div>
                    </div>
                    {r.lead_id ? <span className="shrink-0 rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">{r.customer_id ? "Customer" : STATUS[r.lead_status] || "Lead"}</span>
                      : <span className="shrink-0 rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-500">No lead</span>}
                  </div>
                  {r.place && <div className="mt-2 text-sm text-slate-600 dark:text-slate-300 truncate"><MapPin className="inline h-3.5 w-3.5 -mt-0.5 mr-1 text-slate-400" />{r.place}</div>}
                  {(r.photos || []).length > 0 && <div className="mt-3 flex gap-1.5">
                    {r.photos.slice(0, 4).map((u, i) => <OldImg key={i} visitId={r.id} kind="photo" idx={i} src={u} alt="" className="h-14 w-14 rounded-md object-cover bg-slate-100" />)}
                    {r.photos.length > 4 && <span className="h-14 w-14 grid place-items-center rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-500">+{r.photos.length - 4}</span>}
                  </div>}
                </button>))}
            </div>
          </section>))}
      {!mobile && open && <OldVisitSheet v={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function OldVisitSheet({ v, onClose }) {
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-2xl overflow-y-auto bg-slate-50 dark:bg-slate-950">
        <SheetHeader className="sr-only"><SheetTitle>Old visit</SheetTitle></SheetHeader>
        <Detail v={v} />
      </SheetContent>
    </Sheet>
  );
}
