import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { UserCheck, Phone, MessageCircle, MapPin, Hammer, ReceiptText, Calculator, FileCheck2, History, ChevronRight, Plus, User } from "lucide-react";
import { fetchCustomers, fetchCustomerDetail, fetchCustomerMoney, fetchCustomerRelated } from "@/services/customerService";
import { usePermissions } from "@/hooks/usePermissions";
import { SubHeader, Card, Avatar, Pill, SkeletonList, Empty, Tabs, Spinner, SearchInput, Stat, Btn, money, moneyShort, matches, fmtDate, timeAgo, waNumber } from "@/mobile/ui";
import { cn } from "@/lib/utils";

const PURPOSE = { token: "Token", advance: "Advance", part: "Part Payment", visit_charge: "Visit Charge", consultancy_charge: "Consultancy Charge", others: "Others" };
const PROJECT_TONE = { planning: "bg-slate-100 text-slate-600", in_progress: "bg-blue-50 text-[#0F5BD7]", on_hold: "bg-amber-50 text-amber-700", completed: "bg-emerald-50 text-emerald-700", cancelled: "bg-rose-50 text-rose-600" };
export const projectTone = (s) => PROJECT_TONE[s] || "bg-slate-100 text-slate-600";
export const label = (s) => String(s || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export function MCustomers() {
  const nav = useNavigate();
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  useEffect(() => { fetchCustomers().then(setRows).catch((e) => { toast.error(e.message); setRows([]); }); }, []);
  const list = useMemo(() => (rows || []).filter((c) => matches(q, c.name, c.phone, c.address)), [rows, q]);
  return (
    <div data-screen="1" className="min-h-screen bg-[#F3F6FB]">
      <SubHeader title="Customers" subtitle={rows ? `${rows.length} customers` : ""} />
      <div className="px-4 py-3 bg-white border-b border-slate-100"><SearchInput value={q} onChange={setQ} placeholder="Search name, phone, address…" /></div>
      <div className="px-4 py-3 space-y-2.5">
        {rows === null ? <SkeletonList /> : list.length === 0 ? <Empty icon={UserCheck} title="No customers found" text="Customers are created when a lead is converted" /> : list.map((c) => (
          <Card key={c.id} className="p-3.5 flex items-center gap-3 active:bg-slate-50" onClick={() => nav(`/m/customers/${c.id}`)} role="button">
            <Avatar name={c.name} />
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-[15px] text-slate-900 truncate">{c.name}</div>
              <div className="text-[13px] text-slate-500">{c.phone}</div>
              {c.address && <div className="text-[12px] text-slate-500 truncate flex items-center gap-1"><MapPin className="w-3 h-3 shrink-0" />{c.address}</div>}
              {c.assigned_profile && <div className="text-[11px] text-slate-400 mt-1">Owner: {c.assigned_profile.full_name || c.assigned_profile.email}</div>}
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </Card>
        ))}
      </div>
    </div>
  );
}

const Row = ({ onClick, title, sub, right }) => (
  <button onClick={onClick} disabled={!onClick} className="w-full flex items-center gap-3 p-3.5 text-left active:bg-slate-50 disabled:active:bg-transparent">
    <div className="flex-1 min-w-0"><div className="text-[14px] font-semibold text-slate-900 truncate">{title}</div>{sub && <div className="text-[12px] text-slate-500 truncate">{sub}</div>}</div>
    {right}
  </button>
);

export function MCustomerDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = usePermissions();
  const [c, setC] = useState(undefined);
  const [m, setM] = useState(null);
  const [r, setR] = useState(null);
  const [tab, setTab] = useState("projects");

  useEffect(() => {
    fetchCustomerDetail(id).then(async (cust) => {
      setC(cust || null);
      if (!cust) return;
      fetchCustomerMoney(id).then(setM).catch(() => setM({ allowed: false }));
      fetchCustomerRelated(cust).then(setR).catch(() => setR({ projects: [], estimates: [], approvals: [], timeline: [] }));
    }).catch((e) => { toast.error(e.message); setC(null); });
  }, [id]);

  if (c === undefined) return <div data-screen="1" className="min-h-screen bg-[#F3F6FB]"><SubHeader title="Customer" /><div className="py-20 grid place-items-center"><Spinner /></div></div>;
  if (c === null) return <div data-screen="1" className="min-h-screen bg-[#F3F6FB]"><SubHeader title="Customer" /><Empty icon={UserCheck} title="Customer not found" /></div>;

  const tabs = [["projects", "Projects", r?.projects?.length], ...(m?.allowed ? [["payments", "Payments", m.receipts?.length || 0]] : []), ["estimates", "Estimates", r?.estimates?.length], ["approvals", "Approvals", r?.approvals?.length], ["timeline", "Timeline"]];
  const co = (c.assignees || []).filter((a) => a.user_id !== c.assigned_to).map((a) => a.profile?.full_name).filter(Boolean);

  return (
    <div data-screen="1" className="min-h-screen bg-[#F3F6FB] pb-8">
      <SubHeader title="Customer Details" />
      <div className="px-4 pt-4 space-y-3">
        <Card className="p-4">
          <div className="flex gap-3.5 items-start">
            <Avatar name={c.name} className="w-14 h-14 text-base" />
            <div className="flex-1 min-w-0">
              <div className="text-lg font-bold text-slate-900 leading-tight">{c.name}</div>
              <div className="text-[14px] text-slate-600">{c.phone}</div>
              {c.address && <div className="text-[13px] text-slate-500 flex gap-1 mt-0.5"><MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" />{c.address}</div>}
              <div className="text-[12px] text-slate-500 mt-1 flex items-center gap-1"><User className="w-3.5 h-3.5" />{c.assigned_profile?.full_name || "Admin only"}{co.length ? ` · with ${co.join(", ")}` : ""}</div>
            </div>
          </div>
          {m?.allowed && (
            <div className="grid grid-cols-3 gap-2 mt-4">
              <Stat label="Project value" value={moneyShort(m.project_value)} />
              <Stat label="Collected" value={moneyShort(m.collected)} tone="text-emerald-600" />
              <Stat label="Outstanding" value={moneyShort(m.outstanding)} tone={Number(m.outstanding) > 0 ? "text-rose-600" : "text-slate-900"} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 mt-4">
            <a href={`tel:${c.phone}`} className="h-11 rounded-xl bg-emerald-50 text-emerald-700 font-semibold text-sm inline-flex items-center justify-center gap-1.5"><Phone className="w-4 h-4" />Call</a>
            <a href={`https://wa.me/${waNumber(c.phone)}`} target="_blank" rel="noreferrer" className="h-11 rounded-xl bg-green-50 text-green-700 font-semibold text-sm inline-flex items-center justify-center gap-1.5"><MessageCircle className="w-4 h-4" />WhatsApp</a>
          </div>
          {can("receipts", "create") && <Btn variant="soft" className="w-full mt-2" onClick={() => nav(`/m/receipts/new?customer=${c.id}`)}><Plus className="w-5 h-5" />New Receipt</Btn>}
        </Card>

        <Tabs value={tab} onChange={setTab} items={tabs} />

        {r === null ? <div className="py-10 grid place-items-center"><Spinner /></div> : (
          <Card className="divide-y divide-slate-100 overflow-hidden">
            {tab === "projects" && (r.projects.length ? r.projects.map((p) => (
              <Row key={p.id} onClick={() => nav(`/m/projects/${p.id}`)} title={p.project_name} sub={[p.location, p.start_date ? `Start ${fmtDate(p.start_date)}` : ""].filter(Boolean).join(" · ")}
                right={<Pill className={projectTone(p.status)}>{label(p.status)}</Pill>} />
            )) : <Empty icon={Hammer} title="No projects" />)}
            {tab === "payments" && (m?.receipts?.length ? m.receipts.map((x) => (
              <Row key={x.id} onClick={() => nav(`/m/receipts?id=${x.id}`)} title={`${money(x.amount)} · ${PURPOSE[x.payment_purpose] || label(x.payment_purpose)}`} sub={`${x.receipt_no || ""} · ${fmtDate(x.created_at)}`} right={<ReceiptText className="w-5 h-5 text-slate-300" />} />
            )) : <Empty icon={ReceiptText} title="No receipts yet" />)}
            {tab === "estimates" && (r.estimates.length ? r.estimates.map((e) => (
              <Row key={`${e.version}-${e.id}`} title={`${e.estimate_no || "Estimate"} · V${e.version}`} sub={fmtDate(e.created_at)}
                right={<div className="text-right"><div className="text-[14px] font-bold text-slate-900">{money(e.final_amount)}</div><div className="text-[11px] text-slate-500">{label(e.status)}</div></div>} />
            )) : <Empty icon={Calculator} title="No estimates" />)}
            {tab === "approvals" && (r.approvals.length ? r.approvals.map((a) => (
              <Row key={a.id} onClick={() => nav(`/m/approvals?id=${a.id}`)} title={a.subject} sub={`${a.project_name || ""} · ${fmtDate(a.created_at)}`} right={<Pill className={a.status === "approved" ? "bg-emerald-50 text-emerald-700" : a.status === "rejected" ? "bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-700"}>{label(a.status)}</Pill>} />
            )) : <Empty icon={FileCheck2} title="No approvals" />)}
            {tab === "timeline" && (
              <div>
                {c.linked_lead_id && <Row onClick={() => nav(`/m/leads/${c.linked_lead_id}`)} title="Open original lead" sub="Full lead timeline and files" right={<ChevronRight className="w-5 h-5 text-slate-300" />} />}
                {(r.timeline || []).slice(0, 60).map((t) => (
                  <div key={t.id} className="p-3.5">
                    <div className="flex justify-between gap-2"><div className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{String(t.type).replace(/_/g, " ")}</div><div className="text-[11px] text-slate-400">{timeAgo(t.created_at)}</div></div>
                    {t.content && <div className={cn("text-[14px] text-slate-800 mt-0.5 whitespace-pre-line")}>{t.content}</div>}
                  </div>
                ))}
                {!c.linked_lead_id && !(r.timeline || []).length && <Empty icon={History} title="No timeline" />}
              </div>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
