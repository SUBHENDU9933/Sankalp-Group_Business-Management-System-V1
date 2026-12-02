import { useEffect, useState } from "react";
import { PageHeader, PageBody } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { AlertTriangle, CalendarClock, CalendarDays, ChevronLeft, ChevronRight, IndianRupee, Plus, RefreshCw, RotateCcw, Users } from "lucide-react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { fetchProfiles } from "@/services/profileService";
import { fetchLeadPaymentTotals } from "@/services/leadPaymentService";
import { fetchLeadSegment, reviveLostLead, claimLostLead, claimUnassignedLead, assignUnassignedLead, loseUnassignedLead } from "@/services/leadSegmentService";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { fetchLostLeadKpis } from "@/services/lostLeadKpiService";
import { updateLeadStatus, requestDelete, cancelDeleteRequest, bulkUpdateLeads, bulkAddCoAssignee } from "@/services/leadService";
import { exportLeadsCSV } from "@/utils/leadCsv";
import LeadFilters from "@/components/leads/LeadFilters";
import LeadBulkActionBar from "@/components/leads/LeadBulkActionBar";
import LeadTableView from "@/components/leads/LeadTableView";
import LeadPipelineView from "@/components/leads/LeadPipelineView";
import LeadDetailsSheet from "@/components/leads/LeadDetailsSheet";
import LeadFormDialog from "@/components/leads/LeadFormDialog";
import ConvertLeadWizard from "@/components/leads/ConvertLeadWizard";
import { deleteMessage, deleteItems, bulkDeleteMessage } from "@/services/deleteService";

export default function LeadSegmentPage({ segment = "active" }) {
  const isLost = segment === "lost";
  const isUnassigned = segment === "unassigned";
  const title = isLost ? "Lost Leads" : isUnassigned ? "Unassigned Leads" : "Active Leads";
  const subtitle = isLost ? "Leads marked as lost · can be revived"
    : isUnassigned ? "Live leads with no owner · website enquiries and leads of deactivated staff · claim to start working"
    : "All non-lost leads · paginated for scale";
  const { user, isAdmin, role } = useAuth();
  const canAssignPool = isAdmin || ["rm", "manager"].includes(String(role || "").toLowerCase());
  const [assignLead, setAssignLead] = useState(null);
  const [assignTo, setAssignTo] = useState("");
  const [loseLead, setLoseLead] = useState(null);
  const [loseReason, setLoseReason] = useState("");
  const [poolBusy, setPoolBusy] = useState(false);
  const { can } = usePermissions();
  const nav = useNavigate();
  const [leads, setLeads] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [rmFilter, setRmFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [view, setView] = useState("table");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState(new Set());
  const [activeLead, setActiveLead] = useState(null);
  const [convertLead, setConvertLead] = useState(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editLead, setEditLead] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [lostKpis, setLostKpis] = useState(null);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const load = async () => {
    setLoading(true);
    try {
      const result = await fetchLeadSegment({
        segment, page, pageSize, search,
        status: statusFilter, rm: rmFilter, source: sourceFilter,
        tag: tagFilter, fromDate, toDate,
      });
      const paymentMap = await fetchLeadPaymentTotals(result.rows.map((l) => l.id));
      setLeads(result.rows.map((l) => ({ ...l, receiptsTotal: paymentMap[l.id] || 0 })));
      setTotal(result.count);
      setSelected(new Set());
      if (page > Math.max(1, Math.ceil(result.count / pageSize))) setPage(1);
    } catch (e) {
      toast.error(e.message || "Unable to load leads");
    } finally { setLoading(false); }
  };

  useEffect(() => { fetchProfiles().then(setProfiles).catch(() => setProfiles([])); }, []);
  useEffect(() => { load(); }, [segment, page, pageSize, search, statusFilter, rmFilter, sourceFilter, tagFilter, fromDate, toDate]);
  useEffect(() => {
    if (!isLost) return;
    fetchLostLeadKpis().then(setLostKpis).catch(() => setLostKpis(null));
  }, [isLost, leads.length, total]);

  const toggleSelect = (id) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAll = (checked) => setSelected(checked ? new Set(leads.map((l) => l.id)) : new Set());
  const clearSelection = () => setSelected(new Set());
  const selectedIds = () => Array.from(selected);

  const openDetails = (lead) => { setActiveLead(lead); setDetailsOpen(true); };
  const openEdit = (lead) => {
    if ((lead?.status === "lost" || isUnassigned) && !lead?.assigned_to) {
      toast.info("Claim this lost lead first to work on it");
      return;
    }
    if (!can("leads", "edit")) { toast.error("You do not have permission to edit leads"); return; }
    setEditLead(lead); setFormOpen(true); setDetailsOpen(false);
  };
  const handleStatusChange = async (lead, status) => {
    if (!can("leads", "edit")) return toast.error("You do not have permission to edit leads");
    try { await updateLeadStatus(lead.id, status, user.id); toast.success(`Status updated to ${status.replace(/_/g, " ")}`); load(); }
    catch (e) { toast.error(e.message); }
  };
  const handleConvert = async (lead) => {
    if (!can("customers", "create")) return toast.error("You do not have permission to convert leads");
    if (lead.is_locked || lead.status === "converted") return toast.info("This lead is already converted");
    if (!lead.assigned_to) { toast.info("Claim or assign this lead before converting"); return; }
    // Only the lead's main owner (or Admin) converts: the customer goes to the owner (agreed 2026-12-02).
    if (!isAdmin && lead.assigned_to !== user?.id) {
      const owner = lead.assigned_profile?.full_name || lead.assigned_profile?.email || "the lead owner";
      toast.error(`Only ${owner} (the lead owner) or Admin can convert this lead to a customer`);
      return;
    }
    setDetailsOpen(false);
    setConvertLead(lead);
  };
  const handleRequestDelete = async (lead) => {
    if (!can("leads", "delete")) return toast.error("You do not have permission to delete leads");
    try { const _r = await requestDelete(lead.id, user.id); if (_r === "cancelled") return; toast.success(deleteMessage(_r)); load(); }
    catch (e) { toast.error(e.message); }
  };
  const handleCancelDelete = async (lead) => {
    if (!can("leads", "delete")) return toast.error("You do not have permission to cancel delete requests");
    try { await cancelDeleteRequest(lead.id); toast.success("Delete request cancelled"); load(); }
    catch (e) { toast.error(e.message); }
  };

  const runBulk = async (actionLabel, payload) => {
    if (!can("leads", "edit")) { toast.error("You do not have permission to bulk edit leads"); return; }
    const ids = selectedIds();
    if (!ids.length) return;
    if (!window.confirm(`Apply "${actionLabel}" to ${ids.length} lead${ids.length !== 1 ? "s" : ""}?`)) return;
    try {
      const n = await bulkUpdateLeads(ids, payload);
      toast.success(`Updated ${n} lead${n !== 1 ? "s" : ""}`);
      clearSelection();
      load();
    } catch (e) { toast.error(e.message); }
  };
  const handleBulkStatus = (status) => runBulk(`status → ${status}`, { status });
  const handleBulkPriority = (priority) => runBulk(`priority → ${priority || "none"}`, { priority });
  const handleBulkAssign = (assigned_to) => {
    if (!can("leads", "assign")) { toast.error("You do not have permission to assign leads"); return; }
    runBulk("assign", { assigned_to });
  };
  const handleBulkAddCoAssignee = async (userId) => {
    if (!can("leads", "assign")) { toast.error("You do not have permission to co-assign leads"); return; }
    const ids = selectedIds();
    if (!ids.length || !userId) return;
    const profile = profiles.find((p) => p.id === userId);
    const label = profile ? (profile.full_name || profile.email) : "selected user";
    if (!window.confirm(`Add ${label} as co-assignee to ${ids.length} lead${ids.length !== 1 ? "s" : ""}?`)) return;
    try {
      await bulkAddCoAssignee(ids, userId, user.id);
      toast.success(`Added ${label} to ${ids.length} lead${ids.length !== 1 ? "s" : ""}`);
      clearSelection();
      load();
    } catch (e) { toast.error(e.message); }
  };
  const handleBulkDeleteRequest = () => {
    if (!can("leads", "delete")) { toast.error("You do not have permission to delete leads"); return; }
    const ids = Array.from(selected);
    if (!ids.length) return;
    if (!window.confirm(`Delete ${ids.length} selected lead(s)?`)) return;
    deleteItems("leads", ids).then((r) => { if (r.cancelled) return; (r.failed.length ? toast.warning : toast.success)(bulkDeleteMessage(r)); clearSelection(); load(); }).catch((e) => toast.error(e.message));
  };
  const handleExportSelected = () => {
    if (!can("leads", "view")) return;
    const rows = leads.filter((l) => selected.has(l.id));
    if (!rows.length) return;
    exportLeadsCSV(rows, `leads-selected-${new Date().toISOString().slice(0, 10)}.csv`);
    toast.success(`Exported ${rows.length} leads`);
  };

  const handleClaimLostLead = async (lead) => {
    if (!isLost || lead?.status !== "lost" || lead?.assigned_to) return;
    if (!window.confirm("Claim this lost lead for yourself? It will leave the Company Lost Pool and become visible through your normal team ownership hierarchy.")) return;
    try {
      await claimLostLead(lead.id);
      toast.success("Lost lead claimed successfully");
      load();
    } catch (e) { toast.error(e.message || "Unable to claim lost lead"); }
  };

  const handleClaimPoolLead = async (lead) => {
    if (!isUnassigned || lead?.assigned_to) return;
    if (!window.confirm(`Claim "${lead.name}"? It will move to your Active Leads with its current stage and full timeline.`)) return;
    try {
      await claimUnassignedLead(lead.id);
      toast.success("Lead claimed — it is now in your Active Leads");
      load();
    } catch (e) { toast.error(e.message || "Unable to claim this lead"); load(); }
  };
  const submitAssign = async () => {
    if (!assignLead || !assignTo) return;
    setPoolBusy(true);
    try {
      await assignUnassignedLead(assignLead.id, assignTo);
      toast.success("Lead assigned");
      setAssignLead(null); setAssignTo("");
      load();
    } catch (e) { toast.error(e.message || "Unable to assign this lead"); }
    finally { setPoolBusy(false); }
  };
  const submitLose = async () => {
    if (!loseLead) return;
    if (loseReason.trim().length < 5) { toast.error("Please write why this lead is lost"); return; }
    setPoolBusy(true);
    try {
      await loseUnassignedLead(loseLead.id, loseReason.trim());
      toast.success("Moved to Lost Leads — reason saved in the timeline");
      setLoseLead(null); setLoseReason("");
      load();
    } catch (e) { toast.error(e.message || "Unable to move this lead to Lost"); }
    finally { setPoolBusy(false); }
  };

  const reviveSelected = async () => {
    if (!can("leads", "edit")) return toast.error("You do not have permission to revive leads");
    const ids = selectedIds();
    if (!ids.length) return;
    if (!window.confirm(`Revive ${ids.length} lost lead${ids.length !== 1 ? "s" : ""} as Contacted?`)) return;
    try {
      for (const id of ids) await reviveLostLead(id, user?.id, "contacted");
      toast.success(`Revived ${ids.length} lead${ids.length !== 1 ? "s" : ""}`);
      clearSelection();
      load();
    } catch (e) { toast.error(e.message || "Revive failed"); }
  };

  const handleClearFilters = () => {
    setSearch(""); setSearchInput(""); setStatusFilter("all"); setRmFilter("all");
    setSourceFilter("all"); setTagFilter("all"); setFromDate(""); setToDate(""); setPage(1);
  };
  const submitSearch = (e) => { e?.preventDefault?.(); setPage(1); setSearch(searchInput.trim()); };
  const handleSearchChange = (value) => {
    setSearchInput(value);
    setPage(1);
    setSearch(value.trim());
  };
  const hasFilters = Boolean(search || statusFilter !== "all" || rmFilter !== "all" || sourceFilter !== "all" || tagFilter !== "all" || fromDate || toDate);

  return (
    <div data-testid={isLost ? "lost-leads-page" : isUnassigned ? "unassigned-leads-page" : "active-leads-page"}>
      <PageHeader subtitle={subtitle} title={title} actions={(
        <div className="flex items-center gap-2">
          {!isLost && !isUnassigned && can("leads", "create") && <Button onClick={() => { setEditLead(null); setFormOpen(true); }} className="rounded-none bg-orange-500 hover:bg-orange-600 text-white"><Plus className="w-4 h-4" />New Lead</Button>}
        </div>
      )} />
      <PageBody>
        {isLost && (
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {[
              ["TOTAL LOST", lostKpis?.totalLost, "All lost leads", AlertTriangle, "rose"],
              ["AVAILABLE POOL", lostKpis?.availablePool, "Ready to claim", Users, "blue"],
              ["LOST TODAY", lostKpis?.lostToday, "Lost today", CalendarClock, "orange"],
              ["LOST THIS MONTH", lostKpis?.lostThisMonth, "Current month", CalendarDays, "amber"],
              ["RECLAIMED", lostKpis?.reclaimed, "Returned from Lost", RefreshCw, "emerald"],
              ["LOST VALUE", lostKpis?.lostValue, "Current lost budgets", IndianRupee, "violet"],
            ].map(([label, value, sub, Icon, tone]) => {
              const tones = {
                rose: {
                  card: "from-rose-50 via-white to-rose-50/60 border-rose-100 hover:from-rose-100 hover:via-rose-50 hover:to-rose-100/80",
                  icon: "bg-rose-500 text-white shadow-rose-200",
                  accent: "text-rose-600",
                },
                blue: {
                  card: "from-blue-50 via-white to-blue-50/60 border-blue-100 hover:from-blue-100 hover:via-blue-50 hover:to-blue-100/80",
                  icon: "bg-blue-500 text-white shadow-blue-200",
                  accent: "text-blue-600",
                },
                orange: {
                  card: "from-orange-50 via-white to-orange-50/60 border-orange-100 hover:from-orange-100 hover:via-orange-50 hover:to-orange-100/80",
                  icon: "bg-orange-500 text-white shadow-orange-200",
                  accent: "text-orange-600",
                },
                amber: {
                  card: "from-amber-50 via-white to-amber-50/60 border-amber-100 hover:from-amber-100 hover:via-amber-50 hover:to-amber-100/80",
                  icon: "bg-amber-500 text-white shadow-amber-200",
                  accent: "text-amber-600",
                },
                emerald: {
                  card: "from-emerald-50 via-white to-emerald-50/60 border-emerald-100 hover:from-emerald-100 hover:via-emerald-50 hover:to-emerald-100/80",
                  icon: "bg-emerald-500 text-white shadow-emerald-200",
                  accent: "text-emerald-600",
                },
                violet: {
                  card: "from-violet-50 via-white to-violet-50/60 border-violet-100 hover:from-violet-100 hover:via-violet-50 hover:to-violet-100/80",
                  icon: "bg-violet-500 text-white shadow-violet-200",
                  accent: "text-violet-600",
                },
              };
              const displayValue = value == null ? "—" : label === "LOST VALUE"
                ? `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Number(value || 0))}`
                : Number(value || 0).toLocaleString("en-IN");
              const style = tones[tone];
              return (
                <div
                  key={label}
                  className={`group relative min-w-0 overflow-hidden rounded-2xl border bg-gradient-to-br p-4 shadow-sm transition-all duration-300 ease-out hover:-translate-y-1 hover:shadow-[0_18px_40px_-20px_rgba(15,23,42,.38)] hover:brightness-[0.98] ${style.card}`}
                >
                  <div className="pointer-events-none absolute -right-6 -bottom-8 h-24 w-24 rounded-full bg-white/50 blur-2xl transition-transform duration-500 group-hover:scale-125" />
                  <div className="relative flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className={`text-[10px] font-extrabold uppercase tracking-[.15em] text-slate-500/80`}>{label}</p>
                      <div className="mt-2 truncate text-[25px] font-black leading-none tracking-[-.045em] text-slate-900">{displayValue}</div>
                      <p className="mt-2 truncate text-[11px] font-medium text-slate-500">{sub}</p>
                    </div>
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-lg transition-all duration-300 group-hover:scale-105 group-hover:shadow-xl ${style.icon}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                  </div>
                  <div className={`relative mt-3 flex h-7 w-7 items-center justify-center rounded-full border bg-white/90 text-xs font-bold shadow-sm transition-all duration-300 group-hover:translate-x-0.5 group-hover:bg-white ${style.accent}`}>
                    <span aria-hidden="true">›</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!isUnassigned && <LeadBulkActionBar
          selectedCount={selected.size}
          totalCount={leads.length}
          onClear={clearSelection}
          onSelectAll={() => toggleAll(true)}
          isAdmin={isAdmin}
          rmOptions={profiles}
          onBulkStatus={handleBulkStatus}
          onBulkPriority={handleBulkPriority}
          onBulkAssign={handleBulkAssign}
          onBulkAddCoAssignee={handleBulkAddCoAssignee}
          onBulkDeleteRequest={handleBulkDeleteRequest}
          onExportSelected={handleExportSelected}
        />}

        <div className="mt-4">
          <LeadFilters
            search={searchInput}
            onSearchChange={handleSearchChange}
            status={statusFilter}
            onStatusChange={(value) => { setPage(1); setStatusFilter(value); }}
            rm={rmFilter}
            onRmChange={(value) => { setPage(1); setRmFilter(value); }}
            source={sourceFilter}
            onSourceChange={(value) => { setPage(1); setSourceFilter(value); }}
            tag={tagFilter}
            onTagChange={(value) => { setPage(1); setTagFilter(value); }}
            fromDate={fromDate}
            onFromDateChange={(value) => { setPage(1); setFromDate(value); }}
            toDate={toDate}
            onToDateChange={(value) => { setPage(1); setToDate(value); }}
            view={view}
            onViewChange={setView}
            rmOptions={profiles}
            isAdmin={isAdmin}
            onClear={handleClearFilters}
            isLost={isLost}
          />
          <div className="mt-2 flex items-center justify-between text-xs text-stone-500">
            <div>{total.toLocaleString("en-IN")} {isLost ? "lost" : isUnassigned ? "unassigned" : "active"} leads{hasFilters ? " matching filters" : ""}</div>
            <select value={pageSize} onChange={(e) => { setPage(1); setPageSize(Number(e.target.value)); }} className="h-8 border border-stone-300 px-2 text-xs bg-white">
              <option value="100">100 / page</option>
              <option value="200">200 / page</option>
            </select>
          </div>
        </div>

        <div className="mt-5">
          {loading ? <div className="bg-white border border-stone-200 p-12 text-center text-sm text-stone-500">Loading {isLost ? "lost" : isUnassigned ? "unassigned" : "active"} leads…</div>
            : leads.length === 0 ? <div className="bg-white border border-stone-200 p-12 text-center text-stone-500">No {isLost ? "lost" : isUnassigned ? "unassigned" : "active"} leads found.</div>
            : (isLost || isUnassigned || view === "table") ? <LeadTableView
                leads={leads} onOpen={openDetails} onEdit={openEdit} onStatusChange={handleStatusChange}
                onConvert={handleConvert} onRequestDelete={handleRequestDelete} onCancelDelete={handleCancelDelete}
                selected={selected} onToggleSelect={toggleSelect} onToggleAll={toggleAll}
                profiles={profiles} onAssigneesChanged={load} isLost={isLost} onClaimLostLead={handleClaimLostLead}
                isUnassigned={isUnassigned} onClaimPoolLead={handleClaimPoolLead} canAssignPool={canAssignPool}
                onAssignPoolLead={(l) => { setAssignTo(""); setAssignLead(l); }} onLosePoolLead={(l) => { setLoseReason(""); setLoseLead(l); }}
              />
            : <LeadPipelineView leads={leads} onOpen={openDetails} onStatusChange={handleStatusChange} onConvert={handleConvert} />}
        </div>

        <div className="mt-4 flex items-center justify-between bg-white border border-stone-200 px-4 py-3">
          <div className="text-xs text-stone-500">Showing {total ? `${((page - 1) * pageSize) + 1}–${Math.min(page * pageSize, total)}` : "0"} of {total.toLocaleString("en-IN")}</div>
          <div className="flex items-center gap-2">
            <Button variant="outline" className="rounded-none" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}><ChevronLeft className="w-4 h-4 mr-1" />Previous</Button>
            <span className="text-sm px-2">Page {page} of {totalPages}</span>
            <Button variant="outline" className="rounded-none" disabled={page >= totalPages || loading} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Next<ChevronRight className="w-4 h-4 ml-1" /></Button>
          </div>
        </div>
      </PageBody>

      {isLost && selected.size > 0 && (
        <div className="fixed bottom-5 right-5 z-40">
          <Button onClick={reviveSelected} className="rounded-none bg-emerald-600 hover:bg-emerald-700 text-white" disabled={!can("leads", "edit")}>
            <RotateCcw className="w-4 h-4 mr-1" />Revive Selected ({selected.size})
          </Button>
        </div>
      )}

      <Dialog open={!!assignLead} onOpenChange={(v) => { if (!v) setAssignLead(null); }}>
        <DialogContent className="rounded-none border-stone-300 max-w-md" data-testid="pool-assign-dialog">
          <DialogHeader>
            <DialogTitle className="font-display text-xl tracking-tight">Assign lead</DialogTitle>
            <DialogDescription className="text-xs text-stone-500">{assignLead?.name} will move to this person's Active Leads with its stage and timeline.</DialogDescription>
          </DialogHeader>
          <Select value={assignTo} onValueChange={setAssignTo}>
            <SelectTrigger className="rounded-none border-stone-300" data-testid="pool-assign-select"><SelectValue placeholder="Choose an employee" /></SelectTrigger>
            <SelectContent className="rounded-none">
              {profiles.filter((p) => p.is_active !== false).map((p) => <SelectItem key={p.id} value={p.id} className="rounded-none">{p.full_name || p.email} <span className="text-stone-500 ml-1">({p.role})</span></SelectItem>)}
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" className="rounded-none" onClick={() => setAssignLead(null)} disabled={poolBusy}>Cancel</Button>
            <Button className="rounded-none bg-stone-900 hover:bg-stone-800 text-white" onClick={submitAssign} disabled={poolBusy || !assignTo} data-testid="pool-assign-confirm">{poolBusy ? "Assigning…" : "Assign"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!loseLead} onOpenChange={(v) => { if (!v) setLoseLead(null); }}>
        <DialogContent className="rounded-none border-stone-300 max-w-md" data-testid="pool-lost-dialog">
          <DialogHeader>
            <DialogTitle className="font-display text-xl tracking-tight">Move to Lost</DialogTitle>
            <DialogDescription className="text-xs text-stone-500">Why is {loseLead?.name} lost? The reason is saved in the lead timeline.</DialogDescription>
          </DialogHeader>
          <Textarea value={loseReason} onChange={(e) => setLoseReason(e.target.value)} placeholder="e.g. Not reachable after 3 calls, budget too low, already hired someone…" className="rounded-none border-stone-300 min-h-[96px]" data-testid="pool-lost-reason" />
          <DialogFooter>
            <Button variant="outline" className="rounded-none" onClick={() => setLoseLead(null)} disabled={poolBusy}>Cancel</Button>
            <Button className="rounded-none bg-rose-600 hover:bg-rose-700 text-white" onClick={submitLose} disabled={poolBusy || loseReason.trim().length < 5} data-testid="pool-lost-confirm">{poolBusy ? "Saving…" : "Move to Lost"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConvertLeadWizard open={!!convertLead} onOpenChange={(v) => { if (!v) setConvertLead(null); }} lead={convertLead} onConverted={(r) => { setConvertLead(null); load(); if (r?.customer_id && r?.can_open_customer !== false) nav(`/customers/${r.customer_id}`); }} />
      <LeadFormDialog open={formOpen} onOpenChange={setFormOpen} lead={editLead} onSaved={load} />
      <LeadDetailsSheet open={detailsOpen} onOpenChange={setDetailsOpen} lead={activeLead} onEdit={openEdit} onConvert={handleConvert} profiles={profiles} onCallOutcome={() => load()} onAssigneesChanged={load} />
    </div>
  );
}
