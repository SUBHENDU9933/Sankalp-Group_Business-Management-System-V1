import { Fragment, useEffect, useState } from "react";
import { PageHeader, PageBody } from "@/components/layout/PageHeader";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Search, X, Activity, Download, ChevronDown, ChevronRight, ChevronLeft, Archive, ExternalLink, Loader2 } from "lucide-react";
import { fetchAuditPage, fetchAuditChanges, fetchAuditForExport, fetchAuditArchives, runAuditArchive } from "@/services/auditService";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { formatDateTime } from "@/utils/format";
import { cn } from "@/lib/utils";

const ACTION_STYLES = {
  create:      { label: "CREATE",      cls: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  update:      { label: "UPDATE",      cls: "bg-blue-100    text-blue-800    border-blue-300" },
  soft_delete: { label: "SOFT-DELETE", cls: "bg-orange-100  text-orange-800  border-orange-300" },
  restore:     { label: "RESTORE",     cls: "bg-teal-100    text-teal-800    border-teal-300" },
  delete:      { label: "PURGE",       cls: "bg-rose-100    text-rose-800    border-rose-300" },
  purge:       { label: "PURGE",       cls: "bg-rose-100    text-rose-800    border-rose-300" },
};
const ACTION_KEYS = Object.keys(ACTION_STYLES);
const ENTITY_TYPES = [
  "leads","customers","projects","vendors","estimates","receipts","expenses","vendor_payments","vendor_bills",
  "agreements","agreement_templates","digital_approvals","project_documents",
];
const PAGE_SIZE = 50;
const pretty = (v) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

export default function AuditLogPage() {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [profiles, setProfiles] = useState([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [actorId, setActorId] = useState("all");
  const [entityType, setEntityType] = useState("all");
  const [action, setAction] = useState("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");   // search text, applied after a short pause
  const [expanded, setExpanded] = useState({});
  const [changes, setChanges] = useState({}); // id -> changes JSON (loaded on open)
  const [archives, setArchives] = useState([]);
  const [showArchive, setShowArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => { fetchAuditArchives().then(setArchives).catch(() => {}); }, []);

  const archiveNow = async () => {
    setArchiving(true);
    try {
      const preview = await runAuditArchive({ dryRun: true });
      const list = preview.archived || [];
      if (!list.length) { toast.info("Nothing to archive — everything is within the last 3 months."); return; }
      const summary = list.map((m) => `${m.month}: ${m.rows} entries`).join("\n");
      if (!window.confirm(`Move these months to Google Drive (SANKALP BMS / AUDIT LOG)?\n\n${summary}\n\nEach file is checked in Drive before the entries are removed here.`)) return;
      const res = await runAuditArchive();
      const failed = (res.archived || []).filter((m) => m.error);
      if (failed.length) toast.error(`${failed[0].month}: ${failed[0].error}`);
      else toast.success(`Archived ${(res.archived || []).length} month(s) to Google Drive`);
      setArchives(await fetchAuditArchives());
      setPage(0); setReload((n) => n + 1);
    } catch (e) { toast.error(e.message); }
    finally { setArchiving(false); }
  };

  useEffect(() => { const t = setTimeout(() => setQuery(search), 350); return () => clearTimeout(t); }, [search]);

  const filters = () => ({
    from: from ? new Date(from).toISOString() : null,
    to: to ? new Date(new Date(to).setHours(23, 59, 59, 999)).toISOString() : null,
    actorId, entityType, action, search: query,
  });

  useEffect(() => { setPage(0); }, [from, to, actorId, entityType, action, query]);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchAuditPage({ page, pageSize: PAGE_SIZE, ...filters() })
      .then(({ rows, total }) => { if (alive) { setRows(rows); setTotal(total); setExpanded({}); } })
      .catch((e) => toast.error(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [page, from, to, actorId, entityType, action, query, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    supabase.from("profiles").select("id, full_name, email, role").order("full_name").then(({ data }) => setProfiles(data || []));
  }, []);

  const toggle = async (r) => {
    const open = !expanded[r.id];
    setExpanded((p) => ({ ...p, [r.id]: open }));
    if (open && changes[r.id] === undefined) {
      try { const c = await fetchAuditChanges(r.id); setChanges((p) => ({ ...p, [r.id]: c })); }
      catch (e) { toast.error(e.message); }
    }
  };

  const clearFilters = () => { setFrom(""); setTo(""); setActorId("all"); setEntityType("all"); setAction("all"); setSearch(""); setQuery(""); };
  const hasFilters = from || to || actorId !== "all" || entityType !== "all" || action !== "all" || search;

  const exportCSV = async () => {
    let rows;
    try { rows = await fetchAuditForExport(filters()); } catch (e) { toast.error(e.message); return; }
    if (!rows.length) { toast.info("Nothing to export"); return; }
    const headers = ["Time","Action","Entity","Entity ID","Label","Actor Name","Actor Email","Actor Role","Changes"];
    const csv = [headers, ...rows.map((r) => [
      formatDateTime(r.created_at), r.action, r.entity_type, r.entity_id || "", r.entity_label || "",
      r.actor_name || "", r.actor_email || "", r.actor_role || "", JSON.stringify(r.changes || {})
    ])].map((row) => row.map((c) => {
      const s = String(c ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `audit-log-${new Date().toISOString().slice(0,10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div data-testid="audit-log-page">
      <PageHeader
        title="Audit Log"
        subtitle="Important create / update / delete changes. Last 3 months here; older months are archived to Google Drive."
        actions={<div className="flex gap-2"><Button variant="outline" onClick={() => setShowArchive((v) => !v)} className="rounded-none border-stone-300 hover:bg-stone-100 hover:text-stone-900 h-9 text-xs font-semibold" data-testid="audit-archive-toggle"><Archive className="w-3.5 h-3.5 mr-1" />Drive Archive{archives.length ? ` (${archives.length})` : ""}</Button><Button variant="outline" onClick={exportCSV} className="rounded-none border-stone-300 hover:bg-stone-100 hover:text-stone-900 h-9 text-xs font-semibold" data-testid="audit-export"><Download className="w-3.5 h-3.5 mr-1" />Export CSV</Button></div>}
      />
      <PageBody>
        {showArchive && (
          <div className="mb-4 bg-white border border-stone-200" data-testid="audit-archive-panel">
            <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-3 flex-wrap">
              <div>
                <div className="font-semibold text-stone-900 text-sm">Archived months (Google Drive)</div>
                <div className="text-xs text-stone-500">The last 3 months stay here. Older months move to <b>SANKALP BMS / AUDIT LOG</b> automatically on the 2nd of every month.</div>
              </div>
              <Button size="sm" variant="outline" disabled={archiving} onClick={archiveNow} className="ml-auto rounded-none h-8 text-xs border-stone-300">
                {archiving ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Archive className="w-3.5 h-3.5 mr-1" />}Archive now
              </Button>
            </div>
            {archives.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-stone-500">No months archived yet.</div>
            ) : (
              <ul className="divide-y divide-stone-100">
                {archives.map((a) => (
                  <li key={a.id} className="px-4 py-2.5 flex items-center gap-3 text-sm">
                    <span className="font-mono font-semibold w-20">{a.month}</span>
                    <span className="text-xs text-stone-600">{a.row_count.toLocaleString("en-IN")} entries · {a.bytes ? `${Math.round(a.bytes / 1024)} KB` : ""} · archived {formatDateTime(a.archived_at)}</span>
                    {a.drive_url && <a href={a.drive_url} target="_blank" rel="noreferrer" className="ml-auto text-xs text-blue-700 hover:underline inline-flex items-center gap-1">{a.file_name || "Open"} <ExternalLink className="w-3 h-3" /></a>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="bg-white border border-stone-200 grid grid-cols-1 md:grid-cols-6 gap-0 grid-divider-x">
          <div className="px-4 py-2 md:col-span-2 flex items-center gap-2">
            <Search className="w-4 h-4 text-stone-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search label / user / action…" className="border-0 shadow-none focus-visible:ring-0 px-0 rounded-none h-8" data-testid="audit-search" />
            {hasFilters && <Button variant="ghost" size="sm" onClick={clearFilters} className="rounded-none text-xs h-7"><X className="w-3 h-3 mr-1" /> Clear</Button>}
          </div>
          <div className="px-4 py-2">
            <div className="text-[10px] tracking-[0.15em] uppercase font-semibold text-stone-500">User</div>
            <Select value={actorId} onValueChange={setActorId}>
              <SelectTrigger className="rounded-none border-0 shadow-none focus:ring-0 h-8 px-0 bg-transparent" data-testid="audit-user-filter"><SelectValue /></SelectTrigger>
              <SelectContent className="rounded-none max-h-[300px]">
                <SelectItem value="all" className="rounded-none">All Users</SelectItem>
                <SelectItem value="system" className="rounded-none">System</SelectItem>
                {profiles.map((p) => <SelectItem key={p.id} value={p.id} className="rounded-none">{p.full_name || p.email}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="px-4 py-2">
            <div className="text-[10px] tracking-[0.15em] uppercase font-semibold text-stone-500">Entity</div>
            <Select value={entityType} onValueChange={setEntityType}>
              <SelectTrigger className="rounded-none border-0 shadow-none focus:ring-0 h-8 px-0 bg-transparent" data-testid="audit-entity-filter"><SelectValue /></SelectTrigger>
              <SelectContent className="rounded-none">
                <SelectItem value="all" className="rounded-none">All Entities</SelectItem>
                {ENTITY_TYPES.map((t) => <SelectItem key={t} value={t} className="rounded-none">{t}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="px-4 py-2">
            <div className="text-[10px] tracking-[0.15em] uppercase font-semibold text-stone-500">Action</div>
            <Select value={action} onValueChange={setAction}>
              <SelectTrigger className="rounded-none border-0 shadow-none focus:ring-0 h-8 px-0 bg-transparent" data-testid="audit-action-filter"><SelectValue /></SelectTrigger>
              <SelectContent className="rounded-none">
                <SelectItem value="all" className="rounded-none">All Actions</SelectItem>
                {ACTION_KEYS.map((k) => <SelectItem key={k} value={k} className="rounded-none">{ACTION_STYLES[k].label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="px-4 py-2">
            <div className="text-[10px] tracking-[0.15em] uppercase font-semibold text-stone-500">Date</div>
            <div className="flex gap-1">
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-none border-0 shadow-none focus-visible:ring-0 px-0 h-8 text-xs" data-testid="audit-from" />
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-none border-0 shadow-none focus-visible:ring-0 px-0 h-8 text-xs" data-testid="audit-to" />
            </div>
          </div>
        </div>

        <div className="mt-4">
          {loading ? (
            <div className="bg-white border border-stone-200 p-8 text-center text-sm text-stone-500">Loading audit log…</div>
          ) : rows.length === 0 ? (
            <div className="bg-white border border-stone-200 p-12 text-center text-sm text-stone-500" data-testid="audit-empty">
              <Activity className="w-8 h-8 text-stone-300 mx-auto mb-2" /> No audit entries match your filters.
            </div>
          ) : (
            <div className="bg-white border border-stone-200 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 border-b border-stone-200">
                  <tr className="text-left">
                    <th className="px-3 py-3 label-uppercase w-8"></th>
                    <th className="px-4 py-3 label-uppercase">Time</th>
                    <th className="px-4 py-3 label-uppercase">Action</th>
                    <th className="px-4 py-3 label-uppercase">Entity</th>
                    <th className="px-4 py-3 label-uppercase">Label</th>
                    <th className="px-4 py-3 label-uppercase">Actor</th>
                  </tr>
                </thead>
                <tbody className="grid-divider-y">
                  {rows.map((r) => {
                    const style = ACTION_STYLES[r.action] || ACTION_STYLES.update;
                    const isExpanded = expanded[r.id];
                    const c = changes[r.id];
                    const isDiff = r.action === "update" || r.action === "soft_delete" || r.action === "restore";
                    return (
                      <Fragment key={r.id}>
                        <tr className={cn("hover:bg-stone-50 cursor-pointer", isExpanded && "bg-stone-50")} onClick={() => toggle(r)} data-testid={`audit-row-${r.id}`}>
                          <td className="px-3 py-3">{isExpanded ? <ChevronDown className="w-4 h-4 text-stone-400" /> : <ChevronRight className="w-4 h-4 text-stone-400" />}</td>
                          <td className="px-4 py-3 text-xs whitespace-nowrap font-mono">{formatDateTime(r.created_at)}</td>
                          <td className="px-4 py-3"><span className={cn("inline-flex items-center px-2 py-0.5 text-[10px] tracking-widest border font-bold", style.cls)}>{style.label}</span></td>
                          <td className="px-4 py-3 text-stone-700 text-xs">{r.entity_type?.replaceAll("_", " ")}</td>
                          <td className="px-4 py-3 font-medium text-stone-900">{r.entity_label || <span className="text-stone-400 font-mono">{r.entity_id?.slice(0, 8) || "—"}</span>}</td>
                          <td className="px-4 py-3">
                            <div className="text-xs font-medium text-stone-900">{r.actor_name || r.actor_email || "System"}</div>
                            <div className="text-[10px] text-stone-500">{r.actor_role || "—"}</div>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-stone-50">
                            <td></td>
                            <td colSpan={5} className="px-4 py-4">
                              {c === undefined ? <div className="text-xs text-stone-500">Loading…</div>
                                : isDiff && Object.values(c).every((v) => v && typeof v === "object" && "new" in v) ? (
                                  <table className="text-xs bg-white border border-stone-200 w-full max-w-3xl">
                                    <thead className="bg-stone-100"><tr className="text-left"><th className="px-3 py-1.5">Field</th><th className="px-3 py-1.5">Before</th><th className="px-3 py-1.5">After</th></tr></thead>
                                    <tbody>
                                      {Object.entries(c).map(([k, v]) => (
                                        <tr key={k} className="border-t border-stone-100 align-top">
                                          <td className="px-3 py-1.5 font-semibold whitespace-nowrap">{k.replaceAll("_", " ")}</td>
                                          <td className="px-3 py-1.5 text-rose-700 break-all">{pretty(v.old)}</td>
                                          <td className="px-3 py-1.5 text-emerald-700 break-all">{pretty(v.new)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                ) : (
                                  <pre className="text-[11px] bg-white border border-stone-200 p-3 overflow-x-auto max-h-64 font-mono">{JSON.stringify(c, null, 2)}</pre>
                                )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              <div className="border-t border-stone-200 px-4 py-2 flex items-center justify-between text-xs text-stone-600">
                <span>{total ? `${page * PAGE_SIZE + 1}–${Math.min(total, (page + 1) * PAGE_SIZE)} of ${total}` : ""}</span>
                <div className="flex gap-1">
                  <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded-none h-7 text-xs"><ChevronLeft className="w-3.5 h-3.5" />Newer</Button>
                  <Button size="sm" variant="outline" disabled={(page + 1) * PAGE_SIZE >= total} onClick={() => setPage((p) => p + 1)} className="rounded-none h-7 text-xs">Older<ChevronRight className="w-3.5 h-3.5" /></Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </PageBody>
    </div>
  );
}
