import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import PlanVisitDialog from "@/components/visits/PlanVisitDialog";
import { PageHeader, PageBody } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ArrowLeft, Phone, MapPin, Lock, ReceiptText, Hammer, FileSignature, CalendarDays, History, Calculator, Pencil, FolderOpen } from "lucide-react";
import LeadFilesPanel from "@/components/files/LeadFilesPanel";
import CustomerFormDialog from "@/components/customers/CustomerFormDialog";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { fetchCustomerDetail, fetchCustomerMoney, fetchCustomerRelated } from "@/services/customerService";
import { usePermissions } from "@/hooks/usePermissions";
import { formatDate, formatDateTime, formatINR } from "@/utils/format";
import { cn } from "@/lib/utils";

const PURPOSE_LABEL = { token: "Token", advance: "Advance", part: "Part Payment", visit_charge: "Visit Charge", consultancy_charge: "Consultancy Charge", others: "Others" };

// One page per customer: contact, owner, projects, payments (only for admin, owner and
// co-assignees), estimates, agreements & approvals, meetings, and the full lead timeline.
export default function CustomerDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = usePermissions();
  const [customer, setCustomer] = useState(null);
  const [money, setMoney] = useState(null);
  const [related, setRelated] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [custTab, setCustTab] = useState("overview");
  const [filesSeen, setFilesSeen] = useState(false);
  const [filesCount, setFilesCount] = useState(null);
  const { isAdmin } = useAuth();

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const c = await fetchCustomerDetail(id);
        if (!alive) return;
        if (!c) { setCustomer(null); return; }
        setCustomer(c);
        const [m, r] = await Promise.all([fetchCustomerMoney(id).catch(() => ({ allowed: false })), fetchCustomerRelated(c)]);
        if (!alive) return;
        setMoney(m); setRelated(r);
      } catch (e) { toast.error(e.message || "Could not load customer"); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [id, reloadKey]);

  if (loading) return <PageBody><div className="bg-white border border-stone-200 p-12 text-center text-sm text-stone-500">Loading customer…</div></PageBody>;
  if (!customer) return <PageBody><div className="bg-white border border-stone-200 p-12 text-center"><div className="font-display text-xl font-bold">Customer not found</div><p className="text-sm text-stone-500 mt-2">It may have been removed, or you do not have access.</p><Button className="mt-4 rounded-none" variant="outline" onClick={() => nav("/customers")}><ArrowLeft className="w-4 h-4 mr-1" />Back to Customers</Button></div></PageBody>;

  const co = (customer.assignees || []).map((a) => a.profile).filter(Boolean).filter((p) => p.id !== customer.assigned_to);
  const r = related || { projects: [], agreements: [], approvals: [], schedules: [], timeline: [], estimates: [] };

  return (
    <div data-testid="customer-detail-page">
      <PageHeader subtitle="Customer" title={customer.name} actions={(
        <div className="flex items-center gap-2">
          <Button variant="outline" className="rounded-none" onClick={() => nav("/customers")}><ArrowLeft className="w-4 h-4 mr-1" />Customers</Button>
          <Button variant="outline" className="rounded-none" onClick={() => setPlanOpen(true)} data-testid="customer-plan-visit"><CalendarDays className="w-4 h-4 mr-1" />Visit / Meeting</Button>
          {can("customers", "edit") && <Button variant="outline" className="rounded-none" onClick={() => setEditOpen(true)} data-testid="customer-edit"><Pencil className="w-4 h-4 mr-1" />{isAdmin ? "Edit / Team" : "Edit"}</Button>}
          {can("receipts", "create") && <Button className="rounded-none bg-orange-500 hover:bg-orange-600 text-white" onClick={() => nav(`/receipts?customer=${customer.id}`)}><ReceiptText className="w-4 h-4 mr-1" />New Receipt</Button>}
        </div>
      )} />
      <PlanVisitDialog open={planOpen} onOpenChange={setPlanOpen} who={{ type: "customer", id: customer.id, name: customer.name, phone: customer.phone, address: customer.address }} />
      <CustomerFormDialog open={editOpen} onOpenChange={setEditOpen} customer={customer} onSaved={() => setReloadKey((k) => k + 1)} />
      <PageBody>
        <div className="grid gap-3 md:grid-cols-[2fr_3fr]">
          <div className="bg-white border border-stone-200 p-4 space-y-2 text-sm">
            <div className="flex items-center gap-2"><Phone className="w-4 h-4 text-stone-400" /><a href={`tel:${customer.phone}`} className="hover:underline">{customer.phone}</a></div>
            {customer.address && <div className="flex items-start gap-2"><MapPin className="w-4 h-4 text-stone-400 mt-0.5" /><span>{customer.address}</span></div>}
            {customer.project_details && <div className="text-stone-600">{customer.project_details}</div>}
            <div className="pt-2 border-t border-stone-100 text-xs text-stone-500">Owner: <b className="text-stone-800">{customer.assigned_profile?.full_name || customer.assigned_profile?.email || "No owner — Admin only"}</b>{co.length > 0 && <> · Co-assigned: {co.map((p) => p.full_name || p.email).join(", ")}</>}</div>
            <div className="text-xs text-stone-500">Customer since {formatDate(customer.created_at)}{customer.linked_lead_id ? " · converted from a lead" : ""}</div>
          </div>
          {money?.allowed ? (
            <div className="grid grid-cols-3 gap-3" data-testid="customer-money">
              <Kpi label="Project value" value={formatINR(money.project_value)} />
              <Kpi label="Collected" value={formatINR(money.collected)} tone="emerald" />
              <Kpi label="Outstanding" value={formatINR(money.outstanding)} tone={Number(money.outstanding) > 0 ? "rose" : "stone"} />
            </div>
          ) : (
            <div className="bg-stone-50 border border-stone-200 p-4 text-sm text-stone-500 flex items-center gap-2"><Lock className="w-4 h-4" />Payment details are visible only to admin, the customer's owner and co-assignees.</div>
          )}
        </div>

        <Tabs value={custTab} onValueChange={(v) => { setCustTab(v); if (v === "files") setFilesSeen(true); }} className="mt-5">
          <TabsList className="rounded-none bg-stone-100 p-0 h-auto flex-wrap">
            <Tab value="overview" icon={History} label={`Timeline (${r.timeline.length})`} />
            <Tab value="projects" icon={Hammer} label={`Projects (${r.projects.length})`} />
            {money?.allowed && <Tab value="payments" icon={ReceiptText} label={`Payments (${money.receipts?.length || 0})`} />}
            <Tab value="estimates" icon={Calculator} label={`Estimates (${r.estimates.length})`} />
            <Tab value="documents" icon={FileSignature} label={`Agreements & Approvals (${r.agreements.length + r.approvals.length})`} />
            <Tab value="meetings" icon={CalendarDays} label={`Meetings (${r.schedules.length})`} />
            {customer.linked_lead_id && <Tab value="files" icon={FolderOpen} label={filesCount == null ? "Files" : `Files (${filesCount})`} />}
          </TabsList>

          <TabsContent value="overview"><Panel empty={!r.timeline.length} emptyText={customer.linked_lead_id ? "No timeline entries yet." : "This customer has no lead history."}>
            {r.timeline.map((a) => <Row key={a.id} left={<><div className="text-stone-800">{a.content}</div><div className="text-[11px] text-stone-400 mt-0.5">{a.creator?.full_name || a.creator?.email || "System"} · {a.type?.replace(/_/g, " ")}</div></>} right={formatDateTime(a.created_at)} />)}
          </Panel></TabsContent>

          <TabsContent value="projects"><Panel empty={!r.projects.length} emptyText="No projects yet.">
            {r.projects.map((p) => <Row key={p.id} left={<><Link to={`/projects/${p.id}`} className="font-medium text-stone-900 hover:underline">{p.project_name}</Link><div className="text-[11px] text-stone-500 mt-0.5">{p.location || "—"} · {String(p.status || "").replace(/_/g, " ")}{p.start_date ? ` · starts ${formatDate(p.start_date)}` : ""}</div></>} right={money?.allowed ? formatINR(p.total_value) : ""} />)}
          </Panel></TabsContent>

          {money?.allowed && <TabsContent value="payments"><Panel empty={!money.receipts?.length} emptyText="No receipts yet.">
            {money.receipts.map((x) => <Row key={x.id} left={<><div><span className="font-mono text-xs text-stone-500 mr-2">{x.receipt_no}</span>{PURPOSE_LABEL[x.payment_purpose] || x.payment_purpose || "—"}<span className="text-xs text-stone-400 ml-2 uppercase">{x.payment_mode}</span></div>{(x.transaction_ref || x.note) && <div className="text-[11px] text-stone-400 mt-0.5">{[x.transaction_ref, x.note].filter(Boolean).join(" · ")}</div>}</>} right={<div className="text-right"><div className="font-medium tabular-nums">{formatINR(x.amount)}</div><div className="text-[11px] text-stone-400">{formatDate(x.created_at)}</div></div>} />)}
          </Panel></TabsContent>}

          <TabsContent value="estimates"><Panel empty={!r.estimates.length} emptyText="No estimates for this customer's lead.">
            {r.estimates.map((e) => <Row key={`${e.version}-${e.id}`} left={<><div className="font-medium">{e.estimate_no || "Estimate"} <span className="text-[10px] ml-1 px-1.5 py-0.5 bg-stone-100 text-stone-600">V{e.version}</span></div><div className="text-[11px] text-stone-500 mt-0.5 capitalize">{e.status || "draft"} · {formatDate(e.created_at)}</div></>} right={money?.allowed ? formatINR(e.final_amount) : ""} />)}
          </Panel></TabsContent>

          <TabsContent value="documents"><Panel empty={!r.agreements.length && !r.approvals.length} emptyText="No agreements or approvals yet.">
            {r.agreements.map((a) => <Row key={`a-${a.id}`} left={<><Link to={`/agreements/${a.id}/edit`} className="font-medium hover:underline">{a.title || "Agreement"}</Link><div className="text-[11px] text-stone-500 mt-0.5">Agreement · {a.status}{a.signed_at ? ` · signed ${formatDate(a.signed_at)}` : ""}</div></>} right={formatDate(a.created_at)} />)}
            {r.approvals.map((a) => <Row key={`d-${a.id}`} left={<><div className="font-medium">{a.subject}</div><div className="text-[11px] text-stone-500 mt-0.5">Digital approval · {a.status}</div></>} right={formatDate(a.created_at)} />)}
          </Panel></TabsContent>

          <TabsContent value="meetings"><Panel empty={!r.schedules.length} emptyText="No meetings yet.">
            {r.schedules.map((m) => <Row key={m.id} left={<><div className="font-medium">{m.title || m.meeting_type}</div><div className="text-[11px] text-stone-500 mt-0.5">{String(m.status || "").replace(/_/g, " ")}{m.outcome ? ` · ${m.outcome}` : ""}</div></>} right={formatDateTime(m.start_at)} />)}
          </Panel></TabsContent>

          {/* Files: the same Google Drive files the lead had, plus uploads made from here
              (stored in SANKALP BMS / CUSTOMERS / <customer>). */}
          {customer.linked_lead_id && <TabsContent value="files">
            <div className="bg-white border border-stone-200 p-4 md:p-6">
              <LeadFilesPanel
                leadId={customer.linked_lead_id}
                active={filesSeen}
                isAdmin={isAdmin}
                title="Customer Files"
                subtitle="Everything uploaded while this was a lead, plus files added here — photos, plans, drawings, quotations and documents."
                uploadNote="The file will be uploaded to this customer's Google Drive folder and registered in BMS."
                onCountChange={setFilesCount}
              />
            </div>
          </TabsContent>}
        </Tabs>
      </PageBody>
    </div>
  );
}

function Tab({ value, icon: Icon, label }) {
  return <TabsTrigger value={value} className="rounded-none data-[state=active]:bg-white data-[state=active]:shadow-none px-3 py-2 text-xs"><Icon className="w-3.5 h-3.5 mr-1.5" />{label}</TabsTrigger>;
}
function Kpi({ label, value, tone = "stone" }) {
  const tones = { stone: "text-stone-900", emerald: "text-emerald-700", rose: "text-rose-700" };
  return <div className="bg-white border border-stone-200 p-4"><div className="text-[10px] tracking-[0.12em] uppercase font-semibold text-stone-500">{label}</div><div className={cn("font-display text-2xl font-bold tabular-nums mt-1", tones[tone])}>{value}</div></div>;
}
function Panel({ empty, emptyText, children }) {
  return <div className="bg-white border border-stone-200 mt-3">{empty ? <div className="p-8 text-center text-sm text-stone-500">{emptyText}</div> : children}</div>;
}
function Row({ left, right }) {
  return <div className="flex items-start justify-between gap-4 px-4 py-3 border-b last:border-b-0 border-stone-100 text-sm"><div className="min-w-0">{left}</div><div className="shrink-0 text-xs text-stone-500">{right}</div></div>;
}
