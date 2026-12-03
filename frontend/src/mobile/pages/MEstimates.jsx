import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Calculator, FileText, ExternalLink } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { fetchEstimates, updateEstimateStatus, buildEstimatorUrl } from "@/services/estimateService";
import { SubHeader, Card, Pill, SkeletonList, Empty, Tabs, SearchInput, BottomSheet, money, matches, fmtDate } from "@/mobile/ui";
import { cn } from "@/lib/utils";

const STATUS = {
  draft: ["Draft", "bg-slate-100 text-slate-600"],
  sent: ["Sent", "bg-blue-50 text-[#0F5BD7]"],
  approved: ["Approved", "bg-emerald-50 text-emerald-700"],
  rejected: ["Rejected", "bg-rose-50 text-rose-600"],
};

export default function MEstimates() {
  const nav = useNavigate();
  const { can } = usePermissions();
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const [st, setSt] = useState("all");
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => fetchEstimates().then(setRows).catch((e) => { toast.error(e.message); setRows([]); }), []);
  useEffect(() => { load(); }, [load]);

  const list = useMemo(() => (rows || [])
    .filter((e) => st === "all" || e.status === st)
    .filter((e) => matches(q, e.estimate_no, e.customer_name, e.phone, e.lead?.name)), [rows, q, st]);
  const count = (k) => (rows || []).filter((e) => e.status === k).length;

  const setStatus = async (status) => {
    if (!sel || status === sel.status) return;
    setBusy(true);
    try {
      await updateEstimateStatus(sel.id, status, Number(sel.estimator_version || 1));
      toast.success(`Status: ${STATUS[status][0]}`);
      setSel({ ...sel, status }); load();
    } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };

  return (
    <div data-screen="1" className="min-h-screen bg-[#F3F6FB]">
      <SubHeader title="Estimates" subtitle={rows ? `${rows.length} estimates` : ""} />
      <div className="px-4 py-3 bg-white border-b border-slate-100 space-y-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search estimate no, customer, phone…" />
        <Tabs value={st} onChange={setSt} items={[["all", "All"], ["draft", "Draft", count("draft")], ["sent", "Sent", count("sent")], ["approved", "Approved", count("approved")], ["rejected", "Rejected"]]} />
      </div>
      <div className="px-4 py-3 space-y-2.5">
        {rows === null ? <SkeletonList /> : list.length === 0 ? <Empty icon={Calculator} title="No estimates found" /> : list.map((e) => {
          const [l, tone] = STATUS[e.status] || STATUS.draft;
          return (
            <Card key={`${e.estimator_version}-${e.id}`} className="p-3.5 flex items-center gap-3 active:bg-slate-50" onClick={() => setSel(e)} role="button">
              <div className="w-11 h-11 rounded-xl bg-orange-50 grid place-items-center shrink-0"><Calculator className="w-5 h-5 text-orange-500" /></div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-[15px] text-slate-900 truncate">{e.customer_name || e.lead?.name || "—"}</div>
                <div className="text-[12px] text-slate-500">{e.estimate_no} · {fmtDate(e.created_at)}</div>
                <div className="flex gap-1.5 mt-1.5"><Pill className={tone}>{l}</Pill><Pill className="bg-slate-100 text-slate-600">V{Number(e.estimator_version || 1)}</Pill></div>
              </div>
              <div className="text-[15px] font-bold text-slate-900">{money(e.final_amount)}</div>
            </Card>
          );
        })}
      </div>

      <BottomSheet open={Boolean(sel)} onClose={() => setSel(null)} title={sel?.estimate_no}>
        {sel && (
          <div className="space-y-3 pb-3">
            <div className="text-[28px] font-bold text-slate-900">{money(sel.final_amount)}</div>
            {[["Customer", sel.customer_name || sel.lead?.name], ["Phone", sel.phone], ["Lead owner", sel.lead?.assigned_profile?.full_name], ["Created by", sel.creator?.full_name], ["Date", fmtDate(sel.created_at)], ["Version", `V${Number(sel.estimator_version || 1)}`]].filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 py-1 border-b border-slate-50"><span className="text-[13px] text-slate-500">{k}</span><span className="text-[14px] text-slate-900 font-medium text-right">{v}</span></div>
            ))}
            <a href={buildEstimatorUrl({ estimateId: sel.id, version: sel.estimator_version, module: sel.estimator_module })} target="_blank" rel="noreferrer"
              className="h-12 w-full rounded-xl bg-[#0F5BD7] text-white font-semibold inline-flex items-center justify-center gap-2"><FileText className="w-5 h-5" />Open estimate / PDF</a>
            {sel.lead_id && <button onClick={() => nav(`/m/leads/${sel.lead_id}`)} className="h-11 w-full rounded-xl bg-slate-100 text-slate-700 font-semibold inline-flex items-center justify-center gap-2"><ExternalLink className="w-4 h-4" />Open lead</button>}
            {(can("estimates", "edit") || can("estimates", "send")) && (
              <div>
                <div className="text-[13px] font-semibold text-slate-700 mb-2">Set status</div>
                <div className="grid grid-cols-4 gap-2">
                  {Object.entries(STATUS).map(([k, [l]]) => (
                    <button key={k} disabled={busy} onClick={() => setStatus(k)} className={cn("h-10 rounded-xl text-[13px] font-semibold border", sel.status === k ? "bg-[#0F5BD7] text-white border-[#0F5BD7]" : "border-slate-200 text-slate-600")}>{l}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
