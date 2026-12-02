import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PageHeader, PageBody } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Trash2, RotateCcw, Search, X, Inbox, ShieldCheck, Check, ExternalLink, GitMerge, Clock } from "lucide-react";
import { TRASH_ENTITIES, entityOf, fetchTrashCounts, listRequests, listTrash, decideRequests, restoreItems, purgeItems } from "@/services/trashService";
import { toast } from "sonner";
import { formatDateTime } from "@/utils/format";
import { cn } from "@/lib/utils";

// Trash = one place for everything that is being, or has been, deleted (Admin only).
//  * Delete Requests: RE / RM asked to delete these. Delete -> Trash, Keep -> request withdrawn.
//  * Deleted Items:   Admin deleted these. Restore -> back, Delete forever -> gone.
const VIEWS = [
  { key: "requests", label: "Delete Requests", icon: Inbox, hint: "Items your team asked to delete. They are still live until you decide." },
  { key: "trash", label: "Deleted Items", icon: Trash2, hint: "Items in Trash. Restore them, or delete them forever." },
];

const who = (p) => p?.full_name || p?.email || "—";

export default function TrashPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "trash" ? "trash" : "requests";
  const [type, setType] = useState(params.get("type") || null);
  const [counts, setCounts] = useState({});
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(new Set());

  const countOf = (key, v = view) => Number(counts?.[key]?.[v] || 0);
  const totalOf = (v) => TRASH_ENTITIES.reduce((n, e) => n + countOf(e.key, v), 0);

  const loadCounts = useCallback(async () => {
    try { setCounts(await fetchTrashCounts()); } catch (e) { toast.error(e.message); }
  }, []);
  useEffect(() => { loadCounts(); }, [loadCounts]);

  // Pick a tab: the one in the link, else the first type that has something, else the first type.
  useEffect(() => {
    if (!Object.keys(counts).length) return;
    setType((cur) => {
      if (cur && entityOf(cur) && (countOf(cur) > 0 || params.get("type") === cur)) return cur;
      return (TRASH_ENTITIES.find((e) => countOf(e.key) > 0) || TRASH_ENTITIES[0]).key;
    });
  }, [counts, view]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadRows = useCallback(async () => {
    if (!type) return;
    setLoading(true);
    try { setRows(view === "requests" ? await listRequests(type) : await listTrash(type)); }
    catch (e) { toast.error(e.message); setRows([]); }
    finally { setLoading(false); }
  }, [type, view]);
  useEffect(() => { setSelected(new Set()); setSearch(""); loadRows(); }, [loadRows]);

  const refresh = async () => { await Promise.all([loadCounts(), loadRows()]); setSelected(new Set()); };

  const switchView = (v) => { setParams({ view: v }); setType(null); };
  const switchType = (k) => { setType(k); setParams({ view, type: k }); };

  const ent = entityOf(type) || TRASH_ENTITIES[0];
  const visible = useMemo(() => {
    if (!search) return rows;
    const s = search.toLowerCase();
    return rows.filter((r) => JSON.stringify(r).toLowerCase().includes(s));
  }, [rows, search]);
  const name = (r) => r[ent.labelField] || "(no name)";

  const toggle = (id) => setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selectable = visible.filter((r) => !(view === "trash" && r.merged_into));
  const allChecked = selectable.length > 0 && selectable.every((r) => selected.has(r.id));
  const toggleAll = (on) => setSelected(on ? new Set(selectable.map((r) => r.id)) : new Set());

  const act = async (fn, okMsg) => {
    setBusy(true);
    try { const r = await fn(); toast.success(typeof okMsg === "function" ? okMsg(r) : okMsg); }
    catch (e) { toast.error(e.message); }
    finally { setBusy(false); refresh(); }
  };

  const approve = (ids, label) => {
    if (!window.confirm(`Delete ${label}? It will move to Trash (you can still restore it).`)) return;
    act(() => decideRequests(type, ids, true), `${ids.length} moved to Trash`);
  };
  const keep = (ids) => act(() => decideRequests(type, ids, false), ids.length > 1 ? `${ids.length} items kept` : "Kept — request withdrawn");
  const restore = (ids, label) => {
    if (!window.confirm(`Restore ${label}?`)) return;
    act(() => restoreItems(type, ids), `${ids.length} restored`);
  };
  const purge = (ids, label) => {
    const extra = type === "leads" ? "\n\nIts Google Drive folder goes to Drive's trash (recoverable there for 30 days)." : "";
    if (!window.confirm(`Delete ${label} FOREVER? This cannot be undone.${extra}`)) return;
    act(() => purgeItems(type, ids), (r) => `Deleted forever: ${r.deleted}${r.driveWarnings ? ` · ${r.driveWarnings} Drive folder(s) could not be trashed` : ""}`);
  };

  const ids = [...selected];
  const curView = VIEWS.find((v) => v.key === view);

  return (
    <div data-testid="trash-page">
      <PageHeader subtitle="Admin" title="Trash" />
      <PageBody>
        {/* 1. Requests | Deleted */}
        <div className="grid grid-cols-2 gap-3">
          {VIEWS.map((v) => {
            const n = totalOf(v.key);
            const on = view === v.key;
            return (
              <button key={v.key} type="button" onClick={() => switchView(v.key)} data-testid={`trash-view-${v.key}`}
                className={cn("text-left border p-4 transition-colors flex items-center gap-3",
                  on ? "bg-stone-900 border-stone-900 text-white" : "bg-white border-stone-200 hover:bg-stone-50")}>
                <v.icon className={cn("w-5 h-5 shrink-0", on ? "text-white" : v.key === "requests" && n ? "text-rose-600" : "text-stone-400")} />
                <div className="min-w-0">
                  <div className="text-sm font-semibold">{v.label}</div>
                  <div className={cn("text-[11px] truncate", on ? "text-white/70" : "text-stone-500")}>{v.hint}</div>
                </div>
                <span className={cn("ml-auto text-lg font-display font-bold tabular-nums",
                  on ? "text-white" : v.key === "requests" && n ? "text-rose-600" : "text-stone-400")}>{n}</span>
              </button>
            );
          })}
        </div>

        {/* 2. Item types with counts */}
        <div className="mt-4 flex flex-wrap gap-2" data-testid="trash-types">
          {TRASH_ENTITIES.map((e) => {
            const n = countOf(e.key);
            const on = type === e.key;
            return (
              <button key={e.key} type="button" onClick={() => switchType(e.key)} data-testid={`trash-tab-${e.key}`}
                className={cn("inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border transition-colors",
                  on ? "bg-blue-700 border-blue-700 text-white"
                    : n ? "bg-white border-stone-300 text-stone-800 hover:bg-stone-50"
                    : "bg-stone-50 border-stone-200 text-stone-400 hover:text-stone-600")}>
                {e.label}
                <span className={cn("min-w-[18px] px-1 rounded text-[10px] text-center",
                  on ? "bg-white text-blue-700" : n ? (view === "requests" ? "bg-rose-600 text-white" : "bg-stone-800 text-white") : "bg-stone-200 text-stone-500")}>{n}</span>
              </button>
            );
          })}
        </div>

        {/* 3. Search + bulk */}
        <div className="mt-4 bg-white border border-stone-200 px-4 py-2.5 flex items-center gap-2 flex-wrap">
          <Search className="w-4 h-4 text-stone-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${ent.label.toLowerCase()}…`}
            className="border-0 shadow-none focus-visible:ring-0 px-0 rounded-none h-8 max-w-xs" data-testid="trash-search" />
          <div className="ml-auto flex items-center gap-1.5 flex-wrap">
            {ids.length > 0 ? (
              <>
                <span className="text-xs text-stone-500 mr-1">Selected: <b>{ids.length}</b></span>
                {view === "requests" ? (
                  <>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => keep(ids)} className="rounded-none h-8 text-xs border-stone-300"><Check className="w-3.5 h-3.5 mr-1" />Keep all</Button>
                    <Button size="sm" disabled={busy} onClick={() => approve(ids, `${ids.length} item(s)`)} className="rounded-none h-8 text-xs bg-rose-600 hover:bg-rose-700 text-white"><Trash2 className="w-3.5 h-3.5 mr-1" />Delete all</Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => restore(ids, `${ids.length} item(s)`)} className="rounded-none h-8 text-xs border-stone-300"><RotateCcw className="w-3.5 h-3.5 mr-1" />Restore all</Button>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => purge(ids, `${ids.length} item(s)`)} className="rounded-none h-8 text-xs border-rose-300 text-rose-700 hover:bg-rose-50"><Trash2 className="w-3.5 h-3.5 mr-1" />Delete forever</Button>
                  </>
                )}
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} className="rounded-none h-8 text-xs text-stone-500"><X className="w-3.5 h-3.5 mr-1" />Clear</Button>
              </>
            ) : <span className="text-xs text-stone-500">{curView.label} · {ent.label}: <b>{visible.length}</b></span>}
          </div>
        </div>

        {/* 4. List */}
        {loading ? (
          <div className="bg-white border border-stone-200 border-t-0 p-10 text-center text-sm text-stone-500">Loading…</div>
        ) : visible.length === 0 ? (
          <div className="bg-white border border-stone-200 border-t-0 p-12 text-center text-sm text-stone-500" data-testid="trash-empty">
            <ShieldCheck className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
            {view === "requests" ? `No delete requests for ${ent.label.toLowerCase()}.` : `No deleted ${ent.label.toLowerCase()}.`}
          </div>
        ) : (
          <div className="bg-white border border-stone-200 border-t-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 border-b border-stone-200">
                <tr className="text-left">
                  <th className="px-3 py-3 w-8"><input type="checkbox" checked={allChecked} onChange={(e) => toggleAll(e.target.checked)} aria-label="Select all" /></th>
                  <th className="px-3 py-3 label-uppercase">{ent.label.replace(/s$/, "")}</th>
                  {view === "requests" ? (
                    <>
                      <th className="px-3 py-3 label-uppercase">Requested by</th>
                      <th className="px-3 py-3 label-uppercase">Reason</th>
                    </>
                  ) : (
                    <th className="px-3 py-3 label-uppercase">Deleted</th>
                  )}
                  <th className="px-3 py-3 label-uppercase text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="grid-divider-y">
                {visible.map((r) => {
                  const merged = view === "trash" && r.merged_into;
                  return (
                    <tr key={r.id} className={cn("hover:bg-stone-50 align-top", selected.has(r.id) && "bg-blue-50/50")} data-testid={`trash-row-${r.id}`}>
                      <td className="px-3 py-3"><input type="checkbox" disabled={!!merged} checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label="Select" /></td>
                      <td className="px-3 py-3 min-w-[200px]">
                        <div className="font-medium text-stone-900">{name(r)}</div>
                        {ent.info?.(r) && <div className="text-[11px] text-stone-500 mt-0.5 capitalize-first">{ent.info(r)}</div>}
                        {merged && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-violet-700 bg-violet-50 border border-violet-200 px-1.5 py-0.5">
                            <GitMerge className="w-3 h-3" />Merged into {r.merged_into.keep_name || "another lead"}
                          </div>
                        )}
                      </td>
                      {view === "requests" ? (
                        <>
                          <td className="px-3 py-3 text-xs text-stone-700 whitespace-nowrap">
                            <div className="font-medium">{who(r.requester)}</div>
                            <div className="text-stone-500 inline-flex items-center gap-1"><Clock className="w-3 h-3" />{r.delete_requested_at ? formatDateTime(r.delete_requested_at) : "—"}</div>
                          </td>
                          <td className="px-3 py-3 text-xs text-stone-700 max-w-[280px]">{r.delete_reason || <span className="text-stone-400">No reason given</span>}</td>
                        </>
                      ) : (
                        <td className="px-3 py-3 text-xs text-stone-700 whitespace-nowrap">
                          <div>{r.deleted_at ? formatDateTime(r.deleted_at) : "—"}</div>
                          <div className="text-stone-500">by {merged ? "duplicate merge" : who(r.deleted_profile)}</div>
                          {r.delete_reason && <div className="text-stone-500 max-w-[240px] whitespace-normal">“{r.delete_reason}”</div>}
                        </td>
                      )}
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {view === "requests" && ent.open && (
                            <Button size="sm" variant="ghost" asChild className="rounded-none h-7 text-xs text-stone-600"><Link to={ent.open(r)}><ExternalLink className="w-3 h-3 mr-1" />Open</Link></Button>
                          )}
                          {view === "requests" ? (
                            <>
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => keep([r.id])} className="rounded-none h-7 text-xs border-stone-300 hover:bg-emerald-50 hover:text-emerald-700" data-testid={`trash-keep-${r.id}`}><Check className="w-3 h-3 mr-1" />Keep</Button>
                              <Button size="sm" disabled={busy} onClick={() => approve([r.id], `"${name(r)}"`)} className="rounded-none h-7 text-xs bg-rose-600 hover:bg-rose-700 text-white" data-testid={`trash-approve-${r.id}`}><Trash2 className="w-3 h-3 mr-1" />Delete</Button>
                            </>
                          ) : (
                            <>
                              <Button size="sm" variant="outline" disabled={busy || !!merged} title={merged ? "Merged duplicates can't be restored — their history is on the kept lead" : ""} onClick={() => restore([r.id], `"${name(r)}"`)} className="rounded-none h-7 text-xs border-stone-300 hover:bg-emerald-50 hover:text-emerald-700" data-testid={`trash-restore-${r.id}`}><RotateCcw className="w-3 h-3 mr-1" />Restore</Button>
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => purge([r.id], `"${name(r)}"`)} className="rounded-none h-7 text-xs border-rose-300 text-rose-700 hover:bg-rose-50" data-testid={`trash-purge-${r.id}`}><Trash2 className="w-3 h-3 mr-1" />Delete forever</Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </PageBody>
    </div>
  );
}
