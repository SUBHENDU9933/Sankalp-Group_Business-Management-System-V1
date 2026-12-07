import { useEffect, useRef, useState } from "react";
import { PageHeader, PageBody } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Plus, Upload, Download, ChevronDown, FileSpreadsheet, ChevronLeft, ChevronRight } from "lucide-react";
import { fetchLeadById, updateLeadStatus, requestDelete, cancelDeleteRequest, bulkUpdateLeads, bulkAddCoAssignee } from "@/services/leadService";
import { fetchProfiles } from "@/services/profileService";
import { fetchLeadPaymentTotals } from "@/services/leadPaymentService";
import { fetchLeadSegment, fetchAllLeadSegment, fetchActiveLeadKpis } from "@/services/leadSegmentService";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import LeadFormDialog from "@/components/leads/LeadFormDialog";
import ConvertLeadWizard from "@/components/leads/ConvertLeadWizard";
import LeadKpiStrip from "@/components/leads/LeadKpiStrip";
import LeadFilters from "@/components/leads/LeadFilters";
import LeadTableView from "@/components/leads/LeadTableView";
import LeadPipelineView from "@/components/leads/LeadPipelineView";
import LeadDetailsSheet from "@/components/leads/LeadDetailsSheet";
import LeadBulkActionBar from "@/components/leads/LeadBulkActionBar";
import LeadImportDialog from "@/components/leads/LeadImportDialog";
import { exportLeadsCSV, downloadLeadTemplate } from "@/utils/leadCsv";
import { toast } from "sonner";
import { useNavigate, useSearchParams } from "react-router-dom";
import { deleteMessage, deleteItems, bulkDeleteMessage } from "@/services/deleteService";

export default function LeadsPage() {
  const { user, isAdmin } = useAuth();
  const { can } = usePermissions();
  const nav = useNavigate();
  const [leads, setLeads] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [rmFilter, setRmFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [followupFilter, setFollowupFilter] = useState("all");
  const [toDate, setToDate] = useState("");
  const [view, setView] = useState("table");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [total, setTotal] = useState(0);
  const [kpis, setKpis] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editLead, setEditLead] = useState(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [activeLead, setActiveLead] = useState(null);
  const [convertLead, setConvertLead] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const loadSeq = useRef(0);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const toggleSelect = (id) => setSelected((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const toggleAll = (checked, list) => setSelected(() => (checked ? new Set(list.map((l) => l.id)) : new Set()));
  const clearSelection = () => setSelected(new Set());

  // Every filter change starts again from page 1.
  const withPageReset = (setter) => (value) => { setPage(1); setter(value); };

  const filterParams = () => ({
    segment: "active", search, status: statusFilter, rm: rmFilter, source: sourceFilter,
    tag: tagFilter, fromDate, toDate, followup: followupFilter,
  });

  // Active Leads are loaded one page at a time from the database and only contain
  // leads that someone owns. Ownerless leads live in Unassigned Leads, lost ones in
  // Lost Leads, and converted ones in Customers.
  const load = async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const [result, kpiData] = await Promise.all([
        fetchLeadSegment({ ...filterParams(), page, pageSize }),
        fetchActiveLeadKpis().catch(() => null),
      ]);
      const paidMap = await fetchLeadPaymentTotals(result.rows.map((l) => l.id)).catch(() => ({}));
      if (seq !== loadSeq.current) return; // a newer load started; ignore this one
      setLeads(result.rows.map((l) => ({ ...l, receiptsTotal: paidMap[l.id] || 0 })));
      setTotal(result.count);
      setKpis(kpiData);
      setSelected(new Set());
      if (page > Math.max(1, Math.ceil(result.count / pageSize))) setPage(1);
    } catch (e) {
      if (seq === loadSeq.current) toast.error(e.message || "Unable to load leads");
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  };

  useEffect(() => { fetchProfiles().then(setProfiles).catch(() => setProfiles([])); }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [page, pageSize, search, statusFilter, rmFilter, sourceFilter, tagFilter, fromDate, toDate, followupFilter]);

  // Search is sent to the database 350 ms after typing stops.
  useEffect(() => {
    const t = setTimeout(() => {
      const next = searchInput.trim();
      if (next !== search) { setPage(1); setSearch(next); }
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput, search]);

  // Keep the open details panel in sync with freshly loaded data.
  useEffect(() => {
    setActiveLead((cur) => (cur ? (leads.find((l) => l.id === cur.id) || cur) : cur));
  }, [leads]);

  const clearAllFilters = () => {
    setPage(1); setSearchInput(""); setSearch(""); setStatusFilter("all"); setRmFilter("all"); setSourceFilter("all");
    setTagFilter("all"); setFromDate(""); setToDate(""); setFollowupFilter("all");
  };

  const handleStatusChange = async (lead, status) => {
    if (!can("leads", "edit")) { toast.error("You do not have permission to edit leads"); return; }
    if (lead.is_locked || lead.status === "converted") { toast.info("This lead is converted and locked"); return; }
    if (status === "converted") { handleConvert(lead); return; }
    try { await updateLeadStatus(lead.id, status, user.id); toast.success(`Status updated to ${status.replace(/_/g, " ")}`); load(); }
    catch (e) { toast.error(e.message); }
  };

  const handleConvert = async (lead) => {
    if (!can("customers", "create")) { toast.error("You do not have permission to convert leads to customers"); return; }
    if (lead.is_locked || lead.status === "converted") { toast.info("This lead is already converted"); return; }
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
    if (!can("leads", "delete")) { toast.error("You do not have permission to delete leads"); return; }
    if (!window.confirm("Delete this lead?")) return;
    try { const _r = await requestDelete(lead.id, user.id); if (_r === "cancelled") return; toast.success(deleteMessage(_r)); load(); }
    catch (e) { toast.error(e.message); }
  };
  const handleCancelDelete = async (lead) => {
    if (!can("leads", "delete")) { toast.error("You do not have permission to cancel this delete request"); return; }
    try { await cancelDeleteRequest(lead.id); toast.success("Delete request cancelled"); load(); }
    catch (e) { toast.error(e.message); }
  };

  const selectedIds = () => Array.from(selected);
  const selectedLeads = () => leads.filter((l) => selected.has(l.id));
  const runBulk = async (actionLabel, payload, excludeIds = []) => {
    if (!can("leads", "edit")) { toast.error("You do not have permission to bulk edit leads"); return; }
    const ids = selectedIds().filter((id) => !excludeIds.includes(id));
    if (!ids.length) return;
    if (!window.confirm(`Apply "${actionLabel}" to ${ids.length} lead${ids.length !== 1 ? "s" : ""}?`)) return;
    try { const n = await bulkUpdateLeads(ids, payload); toast.success(`Updated ${n} lead${n !== 1 ? "s" : ""}`); clearSelection(); load(); }
    catch (e) { toast.error(e.message); }
  };
  const handleBulkStatus = (status) => {
    // Converted (locked) leads keep their stage; only unlocked leads are changed.
    const locked = selectedLeads().filter((l) => l.is_locked || l.status === "converted");
    if (locked.length) {
      setSelected((cur) => { const next = new Set(cur); locked.forEach((l) => next.delete(l.id)); return next; });
      toast.info(`${locked.length} converted lead${locked.length !== 1 ? "s" : ""} skipped`);
      if (locked.length === selected.size) return;
    }
    runBulk(`status → ${status}`, { status }, locked.map((l) => l.id));
  };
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
    try { await bulkAddCoAssignee(ids, userId, user.id); toast.success(`Added ${label} to ${ids.length} lead${ids.length !== 1 ? "s" : ""}`); clearSelection(); load(); }
    catch (e) { toast.error(e.message); }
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
    const rows = selectedLeads(); if (!rows.length) return;
    exportLeadsCSV(rows, `leads-selected-${new Date().toISOString().slice(0, 10)}.csv`); toast.success(`Exported ${rows.length} leads`);
  };
  const handleExportFiltered = async () => {
    if (!can("leads", "view")) return;
    if (!total) { toast.info("No leads to export"); return; }
    try {
      const rows = await fetchAllLeadSegment(filterParams());
      exportLeadsCSV(rows, `leads-${new Date().toISOString().slice(0, 10)}.csv`); toast.success(`Exported ${rows.length} leads`);
    } catch (e) { toast.error(e.message || "Export failed"); }
  };
  const openDetails = (lead) => { setActiveLead(lead); setDetailsOpen(true); };
  // Deep link: /leads?lead=<id> opens that lead (used by Field Visits → Old visits and notifications).
  const [searchParams] = useSearchParams();
  useEffect(() => {
    const id = searchParams.get("lead") || searchParams.get("lead_id");
    if (id) fetchLeadById(id).then((l) => { if (l) openDetails(l); }).catch(() => {});
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps
  const openEdit = (lead) => {
    if (!can("leads", "edit")) { toast.error("You do not have permission to edit leads"); return; }
    setEditLead(lead); setFormOpen(true); setDetailsOpen(false);
  };
  const clearFilters = clearAllFilters;
  const canCreate = can("leads", "create");
  const canView = can("leads", "view");

  return (
    <div data-testid="leads-page">
      <PageHeader subtitle="Phase 2" title="Lead Management" actions={(
        <>
          {canView && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" className="rounded-none border-stone-300 hover:bg-stone-100" data-testid="lead-bulk-menu-btn"><FileSpreadsheet className="w-4 h-4 mr-1" />Bulk<ChevronDown className="w-3 h-3 ml-1" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end" className="rounded-none border-stone-300 w-56">
            {canCreate && <DropdownMenuItem className="rounded-none cursor-pointer" onClick={() => setImportOpen(true)} data-testid="lead-import-open"><Upload className="w-4 h-4 mr-2" />Import from CSV…</DropdownMenuItem>}
            <DropdownMenuItem className="rounded-none cursor-pointer" onClick={downloadLeadTemplate} data-testid="lead-template-download"><Download className="w-4 h-4 mr-2" />Download CSV template</DropdownMenuItem>
            <DropdownMenuSeparator /><DropdownMenuItem className="rounded-none cursor-pointer" onClick={handleExportFiltered} data-testid="lead-export-filtered"><Download className="w-4 h-4 mr-2" />Export filtered ({total})</DropdownMenuItem>
          </DropdownMenuContent></DropdownMenu>}
          {canCreate && <Button onClick={() => { setEditLead(null); setFormOpen(true); }} className="rounded-none bg-orange-500 hover:bg-orange-600 text-white" data-testid="lead-add-button"><Plus className="w-4 h-4" />New Lead</Button>}
        </>
      )} />
      <PageBody>
        <LeadKpiStrip
          stats={kpis}
          selectedFilter={followupFilter === "all" ? (statusFilter === "converted" ? "converted" : "all") : followupFilter}
          onFilterChange={(filter) => {
            if (filter === "unassigned") { nav("/leads/unassigned"); return; }
            setPage(1);
            if (filter === "converted") {
              setFollowupFilter("all");
              setStatusFilter("converted");
              return;
            }
            setStatusFilter("all");
            setFollowupFilter(filter);
          }}
        />
        <div className="mt-4"><LeadBulkActionBar selectedCount={selected.size} totalCount={leads.length} onClear={clearSelection} onSelectAll={() => toggleAll(true, leads)} isAdmin={isAdmin} rmOptions={profiles} onBulkStatus={handleBulkStatus} onBulkPriority={handleBulkPriority} onBulkAssign={handleBulkAssign} onBulkAddCoAssignee={handleBulkAddCoAssignee} onBulkDeleteRequest={handleBulkDeleteRequest} onExportSelected={handleExportSelected} /></div>
        <div className="mt-5">
          <LeadFilters search={searchInput} onSearchChange={setSearchInput} status={statusFilter} onStatusChange={withPageReset(setStatusFilter)} rm={rmFilter} onRmChange={withPageReset(setRmFilter)} source={sourceFilter} onSourceChange={withPageReset(setSourceFilter)} tag={tagFilter} onTagChange={withPageReset(setTagFilter)} fromDate={fromDate} onFromDateChange={withPageReset(setFromDate)} toDate={toDate} onToDateChange={withPageReset(setToDate)} view={view} onViewChange={setView} rmOptions={profiles} isAdmin={isAdmin} onClear={clearFilters} />
          <div className="mt-2 flex items-center justify-between text-xs text-stone-500">
            <div data-testid="leads-total">{total.toLocaleString("en-IN")} {statusFilter === "converted" ? "converted" : "active"} leads</div>
            <select value={pageSize} onChange={(e) => { setPage(1); setPageSize(Number(e.target.value)); }} className="h-8 border border-stone-300 px-2 text-xs bg-white" data-testid="leads-page-size">
              <option value="100">100 / page</option>
              <option value="200">200 / page</option>
            </select>
          </div>
        </div>
        <div className="mt-5">
          {loading && leads.length === 0 ? <div className="bg-white border border-stone-200 p-12 text-center text-sm text-stone-500">Loading leads…</div>
            : leads.length === 0 ? <div className="bg-white border border-stone-200 p-12 text-center" data-testid="leads-empty"><div className="font-display text-xl font-bold tracking-tight text-stone-900">No leads found</div><p className="text-sm text-stone-500 mt-2">{kpis && !kpis.active && !kpis.converted ? "Add your first lead to start tracking enquiries." : "Try clearing filters or changing the search query."}</p>{kpis && !kpis.active && !kpis.converted && canCreate && <Button onClick={() => setFormOpen(true)} className="mt-4 rounded-none bg-stone-900 hover:bg-stone-800 text-white"><Plus className="w-4 h-4" />Create Lead</Button>}</div>
            : <div className={loading ? "opacity-60 pointer-events-none transition-opacity" : "transition-opacity"}>{view === "table" ? <LeadTableView leads={leads} onOpen={openDetails} onEdit={openEdit} onStatusChange={handleStatusChange} onConvert={handleConvert} onRequestDelete={handleRequestDelete} onCancelDelete={handleCancelDelete} selected={selected} onToggleSelect={toggleSelect} onToggleAll={(checked) => toggleAll(checked, leads)} profiles={profiles} onAssigneesChanged={load} />
            : <LeadPipelineView leads={leads} onOpen={openDetails} onStatusChange={handleStatusChange} onConvert={handleConvert} />}</div>}
        </div>
        <div className="mt-4 flex items-center justify-between bg-white border border-stone-200 px-4 py-3" data-testid="leads-pagination">
          <div className="text-xs text-stone-500">Showing {total ? `${((page - 1) * pageSize) + 1}–${Math.min(page * pageSize, total)}` : "0"} of {total.toLocaleString("en-IN")}</div>
          <div className="flex items-center gap-2">
            <Button variant="outline" className="rounded-none" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}><ChevronLeft className="w-4 h-4 mr-1" />Previous</Button>
            <span className="text-sm px-2">Page {page} of {totalPages}</span>
            <Button variant="outline" className="rounded-none" disabled={page >= totalPages || loading} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Next<ChevronRight className="w-4 h-4 ml-1" /></Button>
          </div>
        </div>
      </PageBody>
      <ConvertLeadWizard open={!!convertLead} onOpenChange={(v) => { if (!v) setConvertLead(null); }} lead={convertLead} onConverted={(r) => { setConvertLead(null); load(); if (r?.customer_id && r?.can_open_customer !== false) nav(`/customers/${r.customer_id}`); }} />
      <LeadFormDialog open={formOpen} onOpenChange={setFormOpen} lead={editLead} onSaved={load} />
      <LeadImportDialog open={importOpen} onOpenChange={setImportOpen} rmOptions={profiles} onImported={load} />
      <LeadDetailsSheet open={detailsOpen} onOpenChange={setDetailsOpen} lead={activeLead} onEdit={openEdit} onConvert={handleConvert} profiles={profiles} onAssigneesChanged={load} onLeadUpdated={(updated) => { setActiveLead(updated); load(); }} />
    </div>
  );
}
