import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { MapPinned, Plus } from "lucide-react";
import PlanVisitDialog from "@/components/visits/PlanVisitDialog";
import { cn } from "@/lib/utils";
import { SubHeader, Spinner } from "@/mobile/ui";
import { VisitCard, STAGES, STAGE_ORDER } from "@/components/visits/visitUi";
import VisitFlow from "@/components/visits/VisitFlow";
import OldVisits from "@/components/visits/OldVisits";
import { fetchVisits, fetchVisit, visitStage } from "@/services/visitService";

// Business app: Field Visits list (/m/visits) and one visit (/m/visits/:id).
export function MFieldVisits() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const kind = ["project_visit", "old"].includes(params.get("kind")) ? params.get("kind") : "lead_visit";
  const [stage, setStage] = useState("today");
  const [planOpen, setPlanOpen] = useState(false);
  const [rows, setRows] = useState(null);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  useEffect(() => {
    fetchVisits({ from: new Date(Date.now() - 45 * 86400000).toISOString(), to: new Date(Date.now() + 60 * 86400000).toISOString() })
      .then(setRows).catch((e) => { toast.error(e.message); setRows([]); });
  }, []);
  const list = useMemo(() => (rows || []).filter((v) => v.category === kind).map((v) => ({ v, stage: visitStage(v, today) })), [rows, kind, today]);
  const counts = STAGE_ORDER.reduce((a, s) => ({ ...a, [s]: list.filter((x) => x.stage === s).length }), {});
  const shown = list.filter((x) => x.stage === stage).sort((a, b) => (stage === "done" || stage === "report" ? b.v.start_at.localeCompare(a.v.start_at) : a.v.start_at.localeCompare(b.v.start_at)));

  return (
    <div data-screen="1" className="min-h-screen bg-[#F3F6FB] pb-10">
      <SubHeader title="Field visits" onBack={() => nav("/m/")} right={<button onClick={() => setPlanOpen(true)} className="h-9 mr-1 inline-flex items-center gap-1 rounded-full bg-[#16213E] px-3.5 text-sm font-semibold text-white" data-testid="m-fv-new"><Plus className="h-4 w-4" />New</button>} />
      <PlanVisitDialog open={planOpen} onOpenChange={setPlanOpen} defaultHow="visit" mobileBase="/m" />
      <div className="px-4 pt-3 space-y-3">
        <div className="grid grid-cols-3 rounded-2xl bg-white p-1 ring-1 ring-slate-200/70" role="tablist">
          {[["lead_visit", "Lead"], ["project_visit", "Project"], ["old", "Old visits"]].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={kind === k} onClick={() => { params.set("kind", k); setParams(params, { replace: true }); }}
              className={cn("h-10 rounded-xl text-sm font-semibold", kind === k ? "bg-[#16213E] text-white" : "text-slate-600")}>{l}</button>
          ))}
        </div>
        {kind === "old" ? <div className="-mx-4"><OldVisits mobile /></div> : (<>
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4" role="tablist">
          {STAGE_ORDER.map((s) => (
            <button key={s} role="tab" aria-selected={stage === s} onClick={() => setStage(s)}
              className={cn("shrink-0 h-9 rounded-full px-4 text-sm font-medium ring-1 ring-inset", stage === s ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-600 ring-slate-200")}>
              {STAGES[s].label} <span className="opacity-60 tabular-nums">{counts[s]}</span></button>
          ))}
        </div>
        {!rows ? <div className="py-16 grid place-items-center"><Spinner /></div>
          : shown.length === 0 ? <div className="py-14 text-center text-sm text-slate-500"><MapPinned className="mx-auto mb-3 h-8 w-8 text-slate-300" />{stage === "report" ? "No reports waiting." : "Nothing here."}</div>
          : shown.map((x) => (
            <VisitCard key={x.v.id} v={x.v} stage={x.stage} compact={false} onOpen={() => nav(`/m/visits/${x.v.id}`)}
              action={<button onClick={() => nav(`/m/visits/${x.v.id}`)} className={cn("h-10 rounded-xl px-4 text-sm font-semibold", x.stage === "report" ? "bg-amber-500 text-white" : x.stage === "done" ? "ring-1 ring-slate-200 text-slate-700" : "bg-[#16213E] text-white")}>
                {x.stage === "done" ? "View" : x.v.visit_started_at || x.stage === "report" ? "Write report" : x.stage === "today" ? "Start visit" : "Open"}</button>} />
          ))}
        </>)}
      </div>
    </div>
  );
}

export function MVisit() {
  const { id } = useParams();
  const nav = useNavigate();
  const [v, setV] = useState(null);
  useEffect(() => { fetchVisit(id).then(setV).catch((e) => { toast.error(e.message); setV(false); }); }, [id]);
  return (
    <div data-screen="1" className="min-h-screen bg-[#F3F6FB] pb-[calc(32px+env(safe-area-inset-bottom))]">
      <SubHeader title="Visit" onBack={() => nav("/m/visits")} />
      <div className="px-4 pt-4">
        {v === null ? <div className="py-16 grid place-items-center"><Spinner /></div> : v === false ? <p className="py-16 text-center text-sm text-slate-500">This visit couldn't be opened.</p> : <VisitFlow visit={v} />}
      </div>
    </div>
  );
}
