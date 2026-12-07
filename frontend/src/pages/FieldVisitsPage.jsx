import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { MapPinned, Loader2, Plus } from "lucide-react";
import PlanVisitDialog from "@/components/visits/PlanVisitDialog";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PageHeader, PageBody } from "@/components/layout/PageHeader";
import { VisitCard, STAGES, STAGE_ORDER } from "@/components/visits/visitUi";
import VisitFlow from "@/components/visits/VisitFlow";
import OldVisits from "@/components/visits/OldVisits";
import { fetchVisits, visitStage, fetchVisit } from "@/services/visitService";

const KINDS = [["lead_visit", "Lead visits", "Before the job — see the site, take measurements"], ["project_visit", "Project visits", "During the job — progress, snags, handover"]];
const dayLabel = (ymd, today) => {
  const d = new Date(`${ymd}T00:00:00`); const t = new Date(`${today}T00:00:00`);
  const diff = Math.round((d - t) / 86400000);
  const base = d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
  return diff === 0 ? `Today · ${base}` : diff === 1 ? `Tomorrow · ${base}` : diff === -1 ? `Yesterday · ${base}` : base;
};

export default function FieldVisitsPage() {
  const { isAdmin, isRM } = useAuth();
  const [params, setParams] = useSearchParams();
  const kind = ["project_visit", "old"].includes(params.get("kind")) ? params.get("kind") : "lead_visit";
  const [stage, setStage] = useState(params.get("stage") || "today");
  const [who, setWho] = useState("all");
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const [planOpen, setPlanOpen] = useState(false);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  const load = () => {
    const from = new Date(Date.now() - 45 * 86400000).toISOString();
    const to = new Date(Date.now() + 60 * 86400000).toISOString();
    fetchVisits({ from, to }).then(setRows).catch((e) => { toast.error(e.message); setRows([]); });
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { const id = params.get("visit"); if (id && !open) fetchVisit(id).then(setOpen).catch(() => {}); }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const withStage = useMemo(() => (rows || []).map((v) => ({ v, stage: visitStage(v, today) })), [rows, today]);
  const ofKind = withStage.filter((x) => x.v.category === kind);
  const owners = useMemo(() => Array.from(new Map(withStage.filter((x) => x.v.owner).map((x) => [x.v.owner.id, x.v.owner.full_name])).entries()), [withStage]);
  const counts = STAGE_ORDER.reduce((a, s) => ({ ...a, [s]: ofKind.filter((x) => x.stage === s).length }), {});
  const shown = ofKind.filter((x) => x.stage === stage && (who === "all" || x.v.owner?.id === who))
    .sort((a, b) => (stage === "done" || stage === "report" ? b.v.start_at.localeCompare(a.v.start_at) : a.v.start_at.localeCompare(b.v.start_at)));
  const groups = shown.reduce((m, x) => { const k = new Date(x.v.start_at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); (m[k] = m[k] || []).push(x); return m; }, {});
  const setKind = (k) => { params.set("kind", k); setParams(params, { replace: true }); };

  const actionFor = (x) => {
    const label = x.stage === "done" ? "View" : x.v.visit_started_at || x.stage === "report" ? "Write report" : "Open";
    return <button onClick={() => setOpen(x.v)} className={cn("h-9 rounded-lg px-4 text-sm font-semibold", x.stage === "report" ? "bg-amber-500 text-white" : x.stage === "done" ? "border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200" : "bg-[#16213E] text-white")}>{label}</button>;
  };

  return (
    <div>
      <PageHeader subtitle="On site" title="Field visits" actions={<button onClick={() => setPlanOpen(true)} className="h-10 inline-flex items-center gap-2 rounded-lg bg-[#16213E] px-4 text-sm font-semibold text-white" data-testid="fv-new"><Plus className="h-4 w-4" />New visit</button>} />
      <PlanVisitDialog open={planOpen} onOpenChange={(o) => { setPlanOpen(o); if (!o) load(); }} defaultHow="visit" />
      <PageBody className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-3" role="tablist" aria-label="Visit type">
          {KINDS.map(([k, label, sub]) => {
            const n = withStage.filter((x) => x.v.category === k && (x.stage === "today" || x.stage === "report")).length;
            return (
              <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)} data-testid={`fv-kind-${k}`}
                className={cn("text-left rounded-2xl border p-4 transition-colors", kind === k ? "border-[#16213E] bg-[#16213E] text-white" : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300")}>
                <div className="flex items-center justify-between"><span className="font-display text-lg font-bold">{label}</span>{n > 0 && <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", kind === k ? "bg-white/15" : "bg-amber-50 text-amber-800")}>{n} need you</span>}</div>
                <div className={cn("mt-0.5 text-sm", kind === k ? "text-white/60" : "text-slate-500")}>{sub}</div>
              </button>
            );
          })}
          <button role="tab" aria-selected={kind === "old"} onClick={() => setKind("old")} data-testid="fv-kind-old"
            className={cn("text-left rounded-2xl border p-4 transition-colors", kind === "old" ? "border-[#16213E] bg-[#16213E] text-white" : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300")}>
            <span className="font-display text-lg font-bold">Old visits</span>
            <div className={cn("mt-0.5 text-sm", kind === "old" ? "text-white/60" : "text-slate-500")}>Recorded in the old HR app, before the move</div>
          </button>
        </div>

        {kind === "old" ? <OldVisits /> : (<>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Visit status">
            {STAGE_ORDER.map((s) => (
              <button key={s} role="tab" aria-selected={stage === s} onClick={() => setStage(s)} data-testid={`fv-stage-${s}`}
                className={cn("h-9 rounded-full px-4 text-sm font-medium ring-1 ring-inset transition-colors", stage === s ? "bg-slate-900 text-white ring-slate-900 dark:bg-white dark:text-slate-900" : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 ring-slate-200 dark:ring-slate-700")}>
                {STAGES[s].label}<span className="ml-1.5 tabular-nums opacity-60">{counts[s]}</span>
              </button>
            ))}
          </div>
          {(isAdmin || isRM) && owners.length > 1 && (
            <select value={who} onChange={(e) => setWho(e.target.value)} className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm" aria-label="Show visits of">
              <option value="all">Everyone</option>{owners.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
            </select>
          )}
        </div>

        {!rows ? <div className="py-16 grid place-items-center"><Loader2 className="h-6 w-6 animate-spin text-slate-300" /></div>
          : shown.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 py-14 text-center">
              <MapPinned className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm text-slate-500">{{ today: "No visits planned for today.", upcoming: "Nothing planned yet. Plan a visit from the lead or project page, or in Schedule.", report: "No reports waiting. Nice.", done: "No finished visits in the last 45 days." }[stage]}</p>
            </div>
          ) : (
            <div className="space-y-7">
              {Object.entries(groups).map(([day, list]) => (
                <section key={day}>
                  <h2 className="mb-3 text-sm font-semibold text-slate-500">{dayLabel(day, today)}</h2>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{list.map((x) => <VisitCard key={x.v.id} v={x.v} stage={x.stage} onOpen={() => setOpen(x.v)} action={actionFor(x)} />)}</div>
                </section>
              ))}
            </div>
          )}
        </>)}
      </PageBody>

      <Sheet open={!!open} onOpenChange={(o) => { if (!o) { setOpen(null); params.delete("visit"); setParams(params, { replace: true }); } }}>
        <SheetContent className="w-full sm:max-w-2xl overflow-y-auto bg-slate-50 dark:bg-slate-950">
          <SheetHeader className="sr-only"><SheetTitle>Visit</SheetTitle></SheetHeader>
          {open && <VisitFlow visit={open} onChanged={(nv) => setRows((rs) => (rs || []).map((r) => (r.id === nv.id ? { ...r, ...nv } : r)))} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}
