import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ReceiptText, Plus, MessageCircle, Printer, ShieldCheck, Check, User, Search } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { fetchReceipts, fetchReceiptById, createReceipt } from "@/services/receiptService";
import { fetchCustomers } from "@/services/customerService";
import { fetchLeadSegment } from "@/services/leadSegmentService";
import { fetchLeadById } from "@/services/leadService";
import { supabase } from "@/lib/supabase";
import { PAYMENT_MODES } from "@/utils/format";
import { SubHeader, Card, Pill, SkeletonList, Empty, Tabs, SearchInput, Btn, BottomSheet, Field, inputCls, textareaCls, money, matches, fmtDate, todayIST, Spinner } from "@/mobile/ui";
import { cn } from "@/lib/utils";

export const PURPOSES = [["advance", "Advance"], ["token", "Token"], ["part", "Part Payment"], ["visit_charge", "Visit Charge"], ["consultancy_charge", "Consultancy Charge"], ["others", "Others"]];
const purposeLabel = (k) => PURPOSES.find(([x]) => x === k)?.[1] || k || "Payment";
const modeLabel = (k) => PAYMENT_MODES.find((m) => m.key === k)?.label || k;
const who = (r) => r.customer?.name || r.lead?.name || "—";
const whoPhone = (r) => r.customer?.phone || r.lead?.phone || "";
const verifyUrl = (r) => `${window.location.origin}/verify/${r.receipt_uid || r.id}`;

const shareText = (r) => encodeURIComponent(
  `*Payment Receipt — Sankalp Group*\n\nReceipt No: ${r.receipt_no || ""}\nReceived from: ${who(r)}\nAmount: ${money(r.amount)}\nPurpose: ${purposeLabel(r.payment_purpose)}\nMode: ${modeLabel(r.payment_mode)}\nDate: ${fmtDate(r.created_at)}\n\nVerify this receipt: ${verifyUrl(r)}\n\nThank you — Sankalp Group · Business Solutions`
);
const waLink = (r) => {
  const d = String(whoPhone(r)).replace(/\D/g, "");
  const to = d.length === 10 ? `91${d}` : d;
  return `https://wa.me/${to}?text=${shareText(r)}`;
};

const ReceiptActions = ({ r }) => (
  <div className="grid grid-cols-3 gap-2">
    <a href={waLink(r)} target="_blank" rel="noreferrer" className="h-12 rounded-xl bg-green-50 text-green-700 font-semibold text-[13px] inline-flex flex-col items-center justify-center"><MessageCircle className="w-5 h-5" />WhatsApp</a>
    <a href={`/receipts/${r.id}/print`} target="_blank" rel="noreferrer" className="h-12 rounded-xl bg-blue-50 text-[#0F5BD7] font-semibold text-[13px] inline-flex flex-col items-center justify-center"><Printer className="w-5 h-5" />View / PDF</a>
    <a href={verifyUrl(r)} target="_blank" rel="noreferrer" className="h-12 rounded-xl bg-emerald-50 text-emerald-700 font-semibold text-[13px] inline-flex flex-col items-center justify-center"><ShieldCheck className="w-5 h-5" />Verify</a>
  </div>
);

export function MReceipts() {
  const nav = useNavigate();
  const { can } = usePermissions();
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const [range, setRange] = useState("all");
  const [sel, setSel] = useState(null);

  useEffect(() => { fetchReceipts().then(setRows).catch((e) => { toast.error(e.message); setRows([]); }); }, []);
  useEffect(() => {
    const id = params.get("id");
    if (!id) return;
    fetchReceiptById(id).then((r) => r && setSel(r)).catch(() => {});
    const p = new URLSearchParams(params); p.delete("id"); setParams(p, { replace: true });
  }, [params, setParams]);

  const list = useMemo(() => {
    const month = todayIST().slice(0, 7);
    return (rows || [])
      .filter((r) => (range === "month" ? String(r.created_at).slice(0, 7) === month : true))
      .filter((r) => matches(q, r.receipt_no, who(r), whoPhone(r), r.transaction_ref));
  }, [rows, q, range]);
  const total = list.reduce((s, r) => s + Number(r.amount || 0), 0);

  return (
    <div data-screen="1" className="min-h-screen bg-[#F3F6FB] pb-24">
      <SubHeader title="Receipts" subtitle={rows ? `${list.length} receipts · ${money(total)}` : ""} />
      <div className="px-4 py-3 bg-white border-b border-slate-100 space-y-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search receipt no, name, phone…" />
        <Tabs value={range} onChange={setRange} items={[["all", "All"], ["month", "This month"]]} />
      </div>
      <div className="px-4 py-3 space-y-2.5">
        {rows === null ? <SkeletonList /> : list.length === 0 ? <Empty icon={ReceiptText} title="No receipts found" /> : list.map((r) => (
          <Card key={r.id} className="p-3.5 flex items-center gap-3 active:bg-slate-50" onClick={() => setSel(r)} role="button">
            <div className="w-11 h-11 rounded-xl bg-blue-50 grid place-items-center shrink-0"><ReceiptText className="w-5 h-5 text-[#0F5BD7]" /></div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-[15px] text-slate-900 truncate">{who(r)}</div>
              <div className="text-[12px] text-slate-500">{r.receipt_no} · {fmtDate(r.created_at)}</div>
              <div className="flex gap-1.5 mt-1.5"><Pill className="bg-slate-100 text-slate-600">{purposeLabel(r.payment_purpose)}</Pill>{r.lead_id && !r.customer_id && <Pill className="bg-sky-50 text-sky-700">Lead</Pill>}{r.delete_request && <Pill className="bg-rose-50 text-rose-600">Delete pending</Pill>}</div>
            </div>
            <div className="text-[16px] font-bold text-emerald-600">{money(r.amount)}</div>
          </Card>
        ))}
      </div>
      {can("receipts", "create") && (
        <button onClick={() => nav("/m/receipts/new")} aria-label="New receipt" className="fixed right-5 bottom-[calc(24px+env(safe-area-inset-bottom))] z-40 h-14 px-5 rounded-full bg-[#0F5BD7] text-white font-semibold flex items-center gap-2 shadow-[0_8px_20px_rgba(15,91,215,0.45)]">
          <Plus className="w-6 h-6" />New Receipt
        </button>
      )}

      <BottomSheet open={Boolean(sel)} onClose={() => setSel(null)} title={sel?.receipt_no} footer={sel && <ReceiptActions r={sel} />}>
        {sel && (
          <div className="space-y-2 pb-2">
            <div className="text-[30px] font-bold text-emerald-600">{money(sel.amount)}</div>
            {[["Received from", who(sel)], ["Phone", whoPhone(sel)], ["Purpose", purposeLabel(sel.payment_purpose)], ["Mode", modeLabel(sel.payment_mode)], ["Reference", sel.transaction_ref], ["Date", fmtDate(sel.created_at)], ["Note", sel.note]].filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 py-1.5 border-b border-slate-50"><span className="text-[13px] text-slate-500">{k}</span><span className="text-[14px] text-slate-900 font-medium text-right">{v}</span></div>
            ))}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}

// ---------- New receipt ----------
export function MReceiptForm() {
  const nav = useNavigate();
  const { user } = useAuth();
  const { can } = usePermissions();
  const [params] = useSearchParams();
  const [forType, setForType] = useState(params.get("lead") ? "lead" : "customer");
  const [party, setParty] = useState(null); // {id,name,phone}
  const [picker, setPicker] = useState(false);
  const [pq, setPq] = useState("");
  const [options, setOptions] = useState(null);
  const [customers, setCustomers] = useState(null);
  const [projects, setProjects] = useState([]);
  const [v, setV] = useState({ amount: "", payment_purpose: "advance", payment_mode: "upi", project_id: "", transaction_ref: "", note: "", receipt_date: todayIST() });
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null);

  // Pre-fill from a lead or customer screen.
  useEffect(() => {
    const leadId = params.get("lead");
    const custId = params.get("customer");
    if (leadId) fetchLeadById(leadId).then((l) => l && setParty({ id: l.id, name: l.name, phone: l.phone })).catch(() => {});
    if (custId) supabase.from("customers").select("id,name,phone").eq("id", custId).maybeSingle().then(({ data }) => data && setParty(data));
  }, [params]);

  useEffect(() => {
    if (forType !== "customer" || !party?.id) { setProjects([]); return; }
    supabase.from("projects").select("id,project_name").eq("customer_id", party.id).is("deleted_at", null).order("created_at", { ascending: false })
      .then(({ data }) => { setProjects(data || []); if (data?.length === 1) setV((x) => ({ ...x, project_id: data[0].id })); });
  }, [forType, party?.id]);

  // Picker search
  useEffect(() => {
    if (!picker) return undefined;
    if (forType === "customer") {
      if (customers === null) fetchCustomers().then(setCustomers).catch(() => setCustomers([]));
      return undefined;
    }
    setOptions(null);
    const t = setTimeout(() => {
      fetchLeadSegment({ segment: "active", search: pq, pageSize: 30 }).then((r) => setOptions(r.rows)).catch(() => setOptions([]));
    }, 300);
    return () => clearTimeout(t);
  }, [picker, forType, pq, customers]);

  const pickList = forType === "customer" ? (customers || []).filter((c) => matches(pq, c.name, c.phone)).slice(0, 50) : options;
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));

  const save = async () => {
    if (!party) { toast.error(`Select a ${forType}`); return; }
    if (!(Number(v.amount) > 0)) { toast.error("Enter the amount"); return; }
    setSaving(true);
    try {
      const payload = {
        customer_id: forType === "lead" ? null : party.id,
        lead_id: forType === "lead" ? party.id : null,
        project_id: forType === "lead" ? null : (v.project_id || null),
        amount: Number(v.amount),
        payment_mode: v.payment_mode,
        payment_purpose: v.payment_purpose || null,
        transaction_ref: v.transaction_ref || null,
        note: v.note || null,
        created_at: v.receipt_date === todayIST() ? new Date().toISOString() : new Date(`${v.receipt_date}T12:00:00+05:30`).toISOString(),
      };
      const r = await createReceipt(payload, user.id);
      toast.success(`Receipt ${r.receipt_no} created`);
      setCreated({ ...r, customer: forType === "customer" ? party : null, lead: forType === "lead" ? party : null });
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  };

  if (!can("receipts", "create")) return <div data-screen="1" className="min-h-screen bg-[#F3F6FB]"><SubHeader title="New Receipt" /><div className="p-8 text-center text-slate-500">You do not have permission to create receipts.</div></div>;

  if (created) {
    return (
      <div data-screen="1" className="min-h-screen bg-[#F3F6FB]">
        <SubHeader title="Receipt created" onBack={() => nav("/m/receipts", { replace: true })} />
        <div className="px-4 pt-8 text-center">
          <div className="w-20 h-20 mx-auto rounded-full bg-emerald-50 grid place-items-center"><Check className="w-10 h-10 text-emerald-600" /></div>
          <div className="text-[28px] font-bold text-slate-900 mt-4">{money(created.amount)}</div>
          <div className="text-slate-500">{created.receipt_no} · {who(created)}</div>
          <div className="mt-8"><ReceiptActions r={created} /></div>
          <Btn variant="ghost" className="w-full mt-4" onClick={() => nav("/m/receipts", { replace: true })}>Done</Btn>
        </div>
      </div>
    );
  }

  return (
    <div data-screen="1" className="min-h-screen bg-[#F3F6FB] pb-[calc(96px+env(safe-area-inset-bottom))]">
      <SubHeader title="New Receipt" subtitle="Generate payment receipt" />
      <div className="px-4 pt-4 space-y-3">
        <Card className="p-4 space-y-4">
          <Field label="Receipt for">
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
              {[["customer", "Customer"], ["lead", "Lead (before conversion)"]].map(([k, l]) => (
                <button key={k} type="button" onClick={() => { setForType(k); setParty(null); setPq(""); }} className={cn("h-10 rounded-lg text-[13px] font-semibold", forType === k ? "bg-white text-[#0F5BD7] shadow-sm" : "text-slate-500")}>{l}</button>
              ))}
            </div>
          </Field>
          <Field label={forType === "lead" ? "Lead" : "Customer"} required>
            <button type="button" onClick={() => setPicker(true)} className={cn(inputCls, "flex items-center gap-2 text-left")}>
              <User className="w-5 h-5 text-slate-400" />
              {party ? <span className="flex-1 truncate">{party.name} <span className="text-slate-400">· {party.phone}</span></span> : <span className="flex-1 text-slate-400">Select {forType}</span>}
            </button>
          </Field>
          {forType === "customer" && projects.length > 0 && (
            <Field label="Project"><select className={inputCls} value={v.project_id} onChange={set("project_id")}><option value="">— None —</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.project_name}</option>)}</select></Field>
          )}
          <Field label="Amount (₹)" required><input className={cn(inputCls, "text-lg font-semibold")} inputMode="decimal" type="number" value={v.amount} onChange={set("amount")} placeholder="0" /></Field>
          <Field label="Purpose">
            <div className="flex flex-wrap gap-2">{PURPOSES.map(([k, l]) => (
              <button key={k} type="button" onClick={() => setV((x) => ({ ...x, payment_purpose: k }))} className={cn("h-9 px-3.5 rounded-full text-[13px] font-semibold border", v.payment_purpose === k ? "bg-[#0F5BD7] text-white border-[#0F5BD7]" : "bg-white text-slate-600 border-slate-200")}>{l}</button>
            ))}</div>
          </Field>
          <Field label="Payment mode">
            <div className="flex flex-wrap gap-2">{PAYMENT_MODES.map((m) => (
              <button key={m.key} type="button" onClick={() => setV((x) => ({ ...x, payment_mode: m.key }))} className={cn("h-9 px-3.5 rounded-full text-[13px] font-semibold border", v.payment_mode === m.key ? "bg-[#0F5BD7] text-white border-[#0F5BD7]" : "bg-white text-slate-600 border-slate-200")}>{m.label}</button>
            ))}</div>
          </Field>
          <Field label="Transaction / cheque ref"><input className={inputCls} value={v.transaction_ref} onChange={set("transaction_ref")} placeholder="UTR / cheque no." /></Field>
          <Field label="Receipt date"><input type="date" max={todayIST()} className={inputCls} value={v.receipt_date} onChange={set("receipt_date")} /></Field>
          <Field label="Note"><textarea className={textareaCls} value={v.note} onChange={set("note")} /></Field>
        </Card>
      </div>
      <div className="fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-100 px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
        <Btn className="w-full" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save Receipt"}</Btn>
      </div>

      <BottomSheet open={picker} onClose={() => setPicker(false)} title={`Select ${forType}`}>
        <div className="relative mb-3">
          <Search className="w-[18px] h-[18px] text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input autoFocus value={pq} onChange={(e) => setPq(e.target.value)} placeholder="Search name or phone" className="w-full h-11 pl-10 pr-3 rounded-xl bg-slate-100 outline-none text-[15px]" />
        </div>
        {pickList === null || (forType === "customer" && customers === null) ? <div className="py-8 grid place-items-center"><Spinner /></div> : pickList.length === 0 ? <div className="text-center text-sm text-slate-500 py-8">No match</div> : (
          <div className="divide-y divide-slate-100 pb-2">
            {pickList.map((o) => (
              <button key={o.id} onClick={() => { setParty({ id: o.id, name: o.name, phone: o.phone }); setPicker(false); }} className="w-full text-left py-3 active:bg-slate-50">
                <div className="text-[15px] font-semibold text-slate-900">{o.name || "NO NAME"}</div>
                <div className="text-[12px] text-slate-500">{o.phone}</div>
              </button>
            ))}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
