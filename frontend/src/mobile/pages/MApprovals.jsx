import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { FileCheck2, MessageCircle, Copy, MessageSquare } from "lucide-react";
import { fetchApprovals } from "@/services/digitalApprovalService";
import { SubHeader, Card, Pill, SkeletonList, Empty, Tabs, SearchInput, BottomSheet, matches, fmtDate, fmtDateTime } from "@/mobile/ui";

const STATUS = {
  pending: ["Pending", "bg-amber-50 text-amber-700"],
  approved: ["Approved", "bg-emerald-50 text-emerald-700"],
  rejected: ["Rejected", "bg-rose-50 text-rose-600"],
  expired: ["Expired", "bg-slate-100 text-slate-600"],
};
const linkOf = (a) => `${window.location.origin}/approve/${a.token}`;
const message = (a) => {
  const title = `Approval Info : ${a.subject}${a.customer_name ? ` (${a.customer_name})` : ""}`;
  return `*${title}*\n\n${a.project_name ? `Project: ${a.project_name}${a.project_location ? `, ${a.project_location}` : ""}\n` : ""}${a.description ? `\n${a.description}\n` : ""}\nPlease review & respond:\n${linkOf(a)}\n\n— Sankalp Group · Business Solutions`;
};

export default function MApprovals() {
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const [st, setSt] = useState("all");
  const [sel, setSel] = useState(null);

  useEffect(() => { fetchApprovals().then(setRows).catch((e) => { toast.error(e.message); setRows([]); }); }, []);
  useEffect(() => {
    const id = params.get("id");
    if (!id || !rows) return;
    const a = rows.find((x) => x.id === id);
    if (a) setSel(a);
    const p = new URLSearchParams(params); p.delete("id"); setParams(p, { replace: true });
  }, [params, setParams, rows]);

  const list = useMemo(() => (rows || []).filter((a) => st === "all" || a.status === st).filter((a) => matches(q, a.subject, a.customer_name, a.project_name, a.description)), [rows, q, st]);
  const count = (k) => (rows || []).filter((a) => a.status === k).length;
  const copy = async (a) => { try { await navigator.clipboard.writeText(linkOf(a)); toast.success("Link copied"); } catch (_) { toast.info(linkOf(a)); } };

  return (
    <div data-screen="1" className="min-h-screen bg-[#F3F6FB]">
      <SubHeader title="Digital Approvals" subtitle={rows ? `${rows.length} approvals` : ""} />
      <div className="px-4 py-3 bg-white border-b border-slate-100 space-y-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search subject, customer, project…" />
        <Tabs value={st} onChange={setSt} items={[["all", "All"], ["pending", "Pending", count("pending")], ["approved", "Approved"], ["rejected", "Rejected"]]} />
      </div>
      <div className="px-4 py-3 space-y-2.5">
        {rows === null ? <SkeletonList /> : list.length === 0 ? <Empty icon={FileCheck2} title="No approvals found" /> : list.map((a) => {
          const [l, tone] = STATUS[a.status] || STATUS.pending;
          return (
            <Card key={a.id} className="p-3.5 flex items-center gap-3 active:bg-slate-50" onClick={() => setSel(a)} role="button">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 grid place-items-center shrink-0"><FileCheck2 className="w-5 h-5 text-emerald-600" /></div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-[15px] text-slate-900 truncate">{a.subject}</div>
                <div className="text-[12px] text-slate-500 truncate">{[a.customer_name, a.project_name].filter(Boolean).join(" · ")}</div>
                <div className="flex gap-1.5 mt-1.5 items-center"><Pill className={tone}>{l}</Pill><span className="text-[11px] text-slate-400">{fmtDate(a.created_at)}</span></div>
              </div>
            </Card>
          );
        })}
      </div>

      <BottomSheet open={Boolean(sel)} onClose={() => setSel(null)} title={sel?.subject}
        footer={sel && sel.status === "pending" && (
          <div className="grid grid-cols-3 gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(message(sel))}`} target="_blank" rel="noreferrer" className="h-12 rounded-xl bg-green-50 text-green-700 font-semibold text-[13px] inline-flex flex-col items-center justify-center"><MessageCircle className="w-5 h-5" />WhatsApp</a>
            <a href={`sms:?&body=${encodeURIComponent(message(sel))}`} className="h-12 rounded-xl bg-blue-50 text-[#0F5BD7] font-semibold text-[13px] inline-flex flex-col items-center justify-center"><MessageSquare className="w-5 h-5" />SMS</a>
            <button onClick={() => copy(sel)} className="h-12 rounded-xl bg-slate-100 text-slate-700 font-semibold text-[13px] inline-flex flex-col items-center justify-center"><Copy className="w-5 h-5" />Copy link</button>
          </div>
        )}>
        {sel && (
          <div className="space-y-3 pb-3">
            <Pill className={(STATUS[sel.status] || STATUS.pending)[1]}>{(STATUS[sel.status] || STATUS.pending)[0]}</Pill>
            {[["Customer", sel.customer_name], ["Project", [sel.project_name, sel.project_location].filter(Boolean).join(", ")], ["Created", `${fmtDate(sel.created_at)}${sel.creator?.full_name ? ` · ${sel.creator.full_name}` : ""}`], ["Expires", sel.expires_at ? fmtDate(sel.expires_at) : ""]].filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 py-1 border-b border-slate-50"><span className="text-[13px] text-slate-500">{k}</span><span className="text-[14px] text-slate-900 font-medium text-right">{v}</span></div>
            ))}
            {sel.description && <div className="text-[14px] text-slate-700 whitespace-pre-line rounded-xl bg-slate-50 p-3">{sel.description}</div>}
            {(sel.photo_urls || []).length > 0 && (
              <div className="grid grid-cols-3 gap-2">{sel.photo_urls.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" className="w-full h-24 object-cover rounded-xl" loading="lazy" /></a>)}</div>
            )}
            {sel.response_at && (
              <div className={`rounded-xl p-3 ${sel.status === "approved" ? "bg-emerald-50" : "bg-rose-50"}`}>
                <div className="text-[13px] font-semibold text-slate-800">{(STATUS[sel.status] || [])[0]} by {sel.response_by_name || "customer"} · {fmtDateTime(sel.response_at)}</div>
                {sel.response_comment && <div className="text-[14px] text-slate-700 mt-1 whitespace-pre-line">{sel.response_comment}</div>}
                {sel.response_photo_url && <a href={sel.response_photo_url} target="_blank" rel="noreferrer"><img src={sel.response_photo_url} alt="" className="mt-2 w-24 h-24 object-cover rounded-lg" /></a>}
              </div>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
