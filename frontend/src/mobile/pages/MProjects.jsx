import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Hammer, MapPin, Phone, Plus, Camera, Upload, FileText, Wallet, User } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { fetchProjects, fetchProjectById, fetchExpensesByProject, createExpense } from "@/services/projectService";
import { fetchReceiptsByCustomer } from "@/services/receiptService";
import { fetchProjectDocuments, uploadProjectDocument } from "@/services/projectDocumentService";
import { EXPENSE_CATEGORIES, PROJECT_STATUSES } from "@/utils/format";
import { SubHeader, Card, Pill, SkeletonList, Empty, Tabs, Spinner, SearchInput, Stat, Btn, BottomSheet, Field, inputCls, textareaCls, money, matches, fmtDate } from "@/mobile/ui";
import { projectTone, label } from "@/mobile/pages/MCustomers";
import { cn } from "@/lib/utils";

export function MProjects() {
  const nav = useNavigate();
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const [st, setSt] = useState("active");
  useEffect(() => { fetchProjects().then(setRows).catch((e) => { toast.error(e.message); setRows([]); }); }, []);
  const list = useMemo(() => (rows || [])
    .filter((p) => (st === "all" ? true : st === "active" ? ["planning", "in_progress", "on_hold"].includes(p.status) : p.status === st))
    .filter((p) => matches(q, p.project_name, p.location, p.customer?.name, p.customer?.phone)), [rows, q, st]);
  return (
    <div data-screen="1" className="min-h-screen bg-[#F3F6FB]">
      <SubHeader title="Projects" subtitle={rows ? `${rows.length} projects` : ""} />
      <div className="px-4 py-3 bg-white border-b border-slate-100 space-y-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search project, customer, location…" />
        <Tabs value={st} onChange={setSt} items={[["active", "Running"], ["completed", "Completed"], ["all", "All"]]} />
      </div>
      <div className="px-4 py-3 space-y-2.5">
        {rows === null ? <SkeletonList /> : list.length === 0 ? <Empty icon={Hammer} title="No projects found" /> : list.map((p) => (
          <Card key={p.id} className="p-3.5 active:bg-slate-50" onClick={() => nav(`/m/projects/${p.id}`)} role="button">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-violet-50 grid place-items-center shrink-0"><Hammer className="w-5 h-5 text-violet-600" /></div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-[15px] text-slate-900">{p.project_name}</div>
                {p.customer?.name && <div className="text-[13px] text-slate-500 truncate">{p.customer.name}</div>}
                {p.location && <div className="text-[12px] text-slate-500 truncate flex items-center gap-1"><MapPin className="w-3 h-3 shrink-0" />{p.location}</div>}
                <div className="flex items-center justify-between mt-2">
                  <Pill className={projectTone(p.status)}>{label(p.status)}</Pill>
                  {Number(p.total_value) > 0 && <span className="text-[14px] font-bold text-slate-900">{money(p.total_value)}</span>}
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function MProjectDetail() {
  const { id } = useParams();
  const { user, isAdmin } = useAuth();
  const { can } = usePermissions();
  const [p, setP] = useState(undefined);
  const [exp, setExp] = useState(null);
  const [rec, setRec] = useState([]);
  const [docs, setDocs] = useState(null);
  const [tab, setTab] = useState("documents");
  const [sheet, setSheet] = useState(false);
  const [f, setF] = useState({ category: "material", amount: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(null);
  const camRef = useRef(null);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const proj = await fetchProjectById(id);
      setP(proj || null);
      if (!proj) return;
      const [e, r, d] = await Promise.all([
        fetchExpensesByProject(id).catch(() => []),
        proj.customer_id ? fetchReceiptsByCustomer(proj.customer_id).catch(() => []) : Promise.resolve([]),
        fetchProjectDocuments(id).catch(() => []),
      ]);
      setExp(e); setRec(r); setDocs(d);
    } catch (e) { toast.error(e.message); setP(null); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  if (p === undefined) return <div data-screen="1" className="min-h-screen bg-[#F3F6FB]"><SubHeader title="Project" /><div className="py-20 grid place-items-center"><Spinner /></div></div>;
  if (p === null) return <div data-screen="1" className="min-h-screen bg-[#F3F6FB]"><SubHeader title="Project" /><Empty icon={Hammer} title="Project not found" /></div>;

  const totalExp = (exp || []).reduce((s, e) => s + Number(e.amount || 0), 0);
  const totalRec = rec.reduce((s, r) => s + Number(r.amount || 0), 0);
  const pct = Number(p.total_value) > 0 ? Math.min(100, Math.round((totalRec / Number(p.total_value)) * 100)) : 0;
  const catLabel = (k) => EXPENSE_CATEGORIES.find((c) => c.key === k)?.label || k;

  const addExpense = async () => {
    if (!Number(f.amount)) { toast.error("Enter the amount"); return; }
    setBusy(true);
    try {
      await createExpense({ project_id: p.id, category: f.category, amount: Number(f.amount), note: f.note || null }, user.id);
      toast.success("Expense recorded");
      setSheet(false); setF({ category: "material", amount: "", note: "" });
      setExp(await fetchExpensesByProject(id));
    } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  const upload = async (files) => {
    const list = Array.from(files || []);
    for (let i = 0; i < list.length; i += 1) {
      setUploading(`Uploading ${i + 1} of ${list.length}…`);
      try { await uploadProjectDocument(p.id, list[i], user.id); } catch (e) { toast.error(`${list[i].name}: ${e.message}`); }
    }
    setUploading(null);
    if (list.length) { toast.success("Upload finished"); setDocs(await fetchProjectDocuments(id).catch(() => [])); }
  };

  return (
    <div data-screen="1" className="min-h-screen bg-[#F3F6FB] pb-8">
      <SubHeader title="Project Details" />
      <div className="px-4 pt-4 space-y-3">
        <Card className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="text-lg font-bold text-slate-900 leading-tight">{p.project_name}</div>
            <Pill className={projectTone(p.status)}>{PROJECT_STATUSES.find((s) => s.key === p.status)?.label || label(p.status)}</Pill>
          </div>
          {p.customer && <div className="text-[14px] text-slate-600 mt-1 flex items-center gap-1.5"><User className="w-4 h-4 text-slate-400" />{p.customer.name}{p.customer.phone && <a href={`tel:${p.customer.phone}`} className="ml-auto w-9 h-9 rounded-full bg-emerald-50 grid place-items-center"><Phone className="w-4 h-4 text-emerald-600" /></a>}</div>}
          {p.location && <div className="text-[13px] text-slate-500 flex items-center gap-1.5"><MapPin className="w-4 h-4 text-slate-400" />{p.location}</div>}
          <div className="grid grid-cols-2 gap-2 mt-4">
            <Stat label="Project value" value={money(p.total_value)} />
            <Stat label="Received" value={money(totalRec)} tone="text-emerald-600" />
            <Stat label="Start" value={p.start_date ? fmtDate(p.start_date) : "—"} />
            <Stat label="Expected end" value={p.end_date ? fmtDate(p.end_date) : "—"} />
          </div>
          {Number(p.total_value) > 0 && (
            <div className="mt-3">
              <div className="flex justify-between text-[12px] text-slate-500 mb-1"><span>Payment received</span><span className="font-semibold text-slate-700">{pct}%</span></div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-r from-[#0F5BD7] to-[#22C55E]" style={{ width: `${pct}%` }} /></div>
            </div>
          )}
          {isAdmin && (
            <div className={cn("mt-3 rounded-xl px-3 py-2.5 flex justify-between", totalRec - totalExp >= 0 ? "bg-emerald-50" : "bg-rose-50")}>
              <span className="text-[13px] text-slate-600">Net (received − expenses)</span>
              <span className={cn("font-bold", totalRec - totalExp >= 0 ? "text-emerald-700" : "text-rose-600")}>{money(totalRec - totalExp)}</span>
            </div>
          )}
        </Card>

        <Tabs value={tab} onChange={setTab} items={[["documents", "Documents", docs?.length], ["expenses", "Expenses", exp?.length]]} />

        {tab === "documents" && (
          <>
            {can("project_documents", "create") && (
              <Card className="p-4">
                <div className="flex gap-2">
                  <Btn className="flex-1" disabled={!!uploading} onClick={() => camRef.current?.click()}><Camera className="w-5 h-5" />Camera</Btn>
                  <Btn variant="soft" className="flex-1" disabled={!!uploading} onClick={() => fileRef.current?.click()}><Upload className="w-5 h-5" />Files</Btn>
                </div>
                <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
                <input ref={fileRef} type="file" multiple className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
                {uploading && <div className="flex items-center gap-2 text-sm text-slate-600 mt-3"><Spinner className="w-4 h-4" />{uploading}</div>}
              </Card>
            )}
            {docs === null ? <div className="py-8 grid place-items-center"><Spinner /></div> : docs.length === 0 ? <Empty icon={FileText} title="No documents yet" /> : (
              <div className="grid grid-cols-2 gap-2.5">
                {docs.map((d) => (
                  <a key={d.id} href={d.url} target="_blank" rel="noreferrer" className="bg-white rounded-2xl border border-slate-100 overflow-hidden active:opacity-80">
                    {/image/.test(d.file_type || "") ? <img src={d.url} alt={d.name} className="w-full h-28 object-cover" loading="lazy" /> : <div className="h-28 grid place-items-center bg-blue-50"><FileText className="w-10 h-10 text-[#0F5BD7]" /></div>}
                    <div className="p-2.5"><div className="text-[12px] font-medium text-slate-800 truncate">{d.name}</div><div className="text-[11px] text-slate-400">{fmtDate(d.created_at)}</div></div>
                  </a>
                ))}
              </div>
            )}
          </>
        )}

        {tab === "expenses" && (
          <>
            {can("expenses", "create") && <Btn variant="orange" className="w-full" onClick={() => setSheet(true)}><Plus className="w-5 h-5" />Add Expense</Btn>}
            <Card className="p-3.5 flex justify-between"><span className="text-[14px] text-slate-600">Total expenses</span><span className="font-bold text-slate-900">{money(totalExp)}</span></Card>
            {exp === null ? <div className="py-8 grid place-items-center"><Spinner /></div> : exp.length === 0 ? <Empty icon={Wallet} title="No expenses yet" /> : (
              <Card className="divide-y divide-slate-100">
                {exp.map((e) => (
                  <div key={e.id} className="flex items-center gap-3 p-3.5">
                    <div className="w-10 h-10 rounded-xl bg-orange-50 grid place-items-center"><Wallet className="w-5 h-5 text-orange-500" /></div>
                    <div className="flex-1 min-w-0"><div className="text-[14px] font-semibold text-slate-900">{catLabel(e.category)}</div><div className="text-[12px] text-slate-500 truncate">{[e.note, fmtDate(e.created_at), e.creator?.full_name].filter(Boolean).join(" · ")}</div></div>
                    <div className="font-bold text-slate-900">{money(e.amount)}</div>
                  </div>
                ))}
              </Card>
            )}
          </>
        )}
      </div>

      <BottomSheet open={sheet} onClose={() => setSheet(false)} title="Add expense" footer={<Btn className="w-full" disabled={busy} onClick={addExpense}>{busy ? "Saving…" : "Save expense"}</Btn>}>
        <div className="space-y-4">
          <Field label="Category">
            <div className="flex flex-wrap gap-2">{EXPENSE_CATEGORIES.map((c) => (
              <button key={c.key} type="button" onClick={() => setF((x) => ({ ...x, category: c.key }))} className={cn("h-9 px-3.5 rounded-full text-[13px] font-semibold border", f.category === c.key ? "bg-[#0F5BD7] text-white border-[#0F5BD7]" : "bg-white text-slate-600 border-slate-200")}>{c.label}</button>
            ))}</div>
          </Field>
          <Field label="Amount (₹)" required><input className={inputCls} inputMode="decimal" type="number" value={f.amount} onChange={(e) => setF((x) => ({ ...x, amount: e.target.value }))} /></Field>
          <Field label="Note"><textarea className={textareaCls} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} placeholder="What was it for?" /></Field>
        </div>
      </BottomSheet>
    </div>
  );
}

