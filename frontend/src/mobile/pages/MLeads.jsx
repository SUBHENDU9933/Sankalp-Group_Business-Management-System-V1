import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Search, Phone, MessageCircle, MapPin, Users, SlidersHorizontal, X } from "lucide-react";
import { fetchLeadSegment } from "@/services/leadSegmentService";
import { LEAD_STATUSES } from "@/utils/format";
import { Card, Avatar, StatusPill, PriorityPill, Pill, SkeletonList, Empty, Tabs, BottomSheet, Btn, fmtDate, todayIST, waNumber } from "@/mobile/ui";
import { cn } from "@/lib/utils";
import { MenuButton } from "@/mobile/MobileLayout";

const PAGE = 30;
const SEGMENTS = [["active", "Active"], ["unassigned", "Unassigned"], ["lost", "Lost"]];
const FOLLOWUPS = [["all", "All"], ["today", "Today"], ["overdue", "Overdue"], ["next7", "Next 7 days"], ["nofollowup", "No follow-up"]];
const STATUS_OPTIONS = LEAD_STATUSES.filter((s) => !["lost", "converted", "not_contacted"].includes(s.key));

export default function MLeads() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const segment = params.get("seg") || "active";
  const followup = params.get("f") || "all";
  const status = params.get("st") || "all";
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [rows, setRows] = useState(null);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const reqId = useRef(0);

  const setParam = (k, v, def) => {
    const p = new URLSearchParams(params);
    if (!v || v === def) p.delete(k); else p.set(k, v);
    if (k === "seg") { p.delete("f"); p.delete("st"); }
    setParams(p, { replace: true });
  };

  useEffect(() => { const t = setTimeout(() => setTerm(search.trim()), 350); return () => clearTimeout(t); }, [search]);

  const query = useMemo(() => ({
    segment,
    search: term,
    followup: segment === "lost" ? "all" : followup,
    status: segment === "lost" ? "all" : status,
  }), [segment, term, followup, status]);

  useEffect(() => {
    const id = ++reqId.current;
    setRows(null); setPage(1);
    fetchLeadSegment({ ...query, page: 1, pageSize: PAGE })
      .then((r) => { if (id === reqId.current) { setRows(r.rows); setCount(r.count); } })
      .catch(() => { if (id === reqId.current) { setRows([]); setCount(0); } });
  }, [query]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const r = await fetchLeadSegment({ ...query, page: page + 1, pageSize: PAGE });
      setRows((prev) => [...(prev || []), ...r.rows]);
      setPage((p) => p + 1);
    } finally { setLoadingMore(false); }
  };

  const today = todayIST();
  const activeFilters = (followup !== "all" ? 1 : 0) + (status !== "all" ? 1 : 0);

  return (
    <div>
      <div className="sticky top-0 z-30 bg-white pt-[env(safe-area-inset-top)] shadow-[0_1px_0_#eef2f7]">
        <div className="px-4 pt-3 pb-1 flex items-center justify-between">
          <div className="flex items-center gap-1"><MenuButton /><div className="text-[22px] font-bold text-slate-900">Leads</div></div>
          <div className="text-[13px] text-slate-500">{rows ? `${count} total` : ""}</div>
        </div>
        <div className="px-4 py-2 flex gap-2">
          <div className="relative flex-1">
            <Search className="w-[18px] h-[18px] text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone, area…" type="search"
              className="w-full h-11 pl-10 pr-9 rounded-xl bg-slate-100 outline-none focus:bg-white focus:ring-2 focus:ring-[#0F5BD7]/20 text-[15px]" />
            {search && <button onClick={() => setSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 grid place-items-center text-slate-400"><X className="w-4 h-4" /></button>}
          </div>
          {segment !== "lost" && (
            <button onClick={() => setFilterOpen(true)} className={cn("relative w-11 h-11 rounded-xl grid place-items-center", activeFilters ? "bg-[#0F5BD7] text-white" : "bg-slate-100 text-slate-600")} aria-label="Filters">
              <SlidersHorizontal className="w-5 h-5" />
              {activeFilters > 0 && <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#FF8A00] text-white text-[11px] font-bold grid place-items-center">{activeFilters}</span>}
            </button>
          )}
        </div>
        <div className="px-4 pb-3"><Tabs value={segment} onChange={(v) => setParam("seg", v, "active")} items={SEGMENTS} /></div>
        {segment !== "lost" && (
          <div className="px-4 pb-3 flex gap-2 overflow-x-auto no-scrollbar">
            {FOLLOWUPS.map(([k, l]) => (
              <button key={k} onClick={() => setParam("f", k, "all")}
                className={cn("h-8 px-3 rounded-lg text-[12px] font-semibold whitespace-nowrap", followup === k ? "bg-blue-50 text-[#0F5BD7] ring-1 ring-[#0F5BD7]/30" : "bg-slate-50 text-slate-500")}>{l}</button>
            ))}
          </div>
        )}
      </div>

      <div className="px-4 pt-3 pb-6">
        {rows === null ? <SkeletonList rows={6} /> : rows.length === 0 ? (
          <Empty icon={Users} title="No leads found" text={term ? "Try a different search" : "Nothing in this list right now"} />
        ) : (
          <div className="space-y-2.5">
            {rows.map((l) => {
              const overdue = l.next_followup_date && l.next_followup_date < today && segment !== "lost";
              const isToday = l.next_followup_date === today;
              return (
                <Card key={l.id} className="p-3.5 active:bg-slate-50" onClick={() => nav(`/m/leads/${l.id}`)} role="button">
                  <div className="flex gap-3">
                    <Avatar name={l.name} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-[15px] text-slate-900 truncate">{l.name || "NO NAME"}</div>
                        <PriorityPill priority={l.priority} />
                      </div>
                      <div className="text-[13px] text-slate-500 mt-0.5">{l.phone}</div>
                      {(l.area || l.location) && <div className="text-[12px] text-slate-500 truncate flex items-center gap-1 mt-0.5"><MapPin className="w-3 h-3 shrink-0" />{[l.area, l.location].filter(Boolean).join(", ")}</div>}
                      <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                        <StatusPill status={l.status} />
                        {l.next_followup_date && segment !== "lost" && (
                          <Pill className={overdue ? "bg-rose-50 text-rose-600" : isToday ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}>
                            {overdue ? "Overdue · " : isToday ? "Today · " : "Next · "}{fmtDate(l.next_followup_date)}
                          </Pill>
                        )}
                        {/website/i.test(l.tag || "") && <Pill className="bg-sky-50 text-sky-700">{/repeat/i.test(l.tag) ? "Website · Repeat" : "Website"}</Pill>}
                      </div>
                      {segment === "active" && l.assigned_profile && <div className="text-[11px] text-slate-400 mt-1.5">Owner: {l.assigned_profile.full_name || l.assigned_profile.email}</div>}
                    </div>
                  </div>
                  {l.phone && (
                    <div className="flex gap-2 mt-3 pt-3 border-t border-slate-100">
                      <a href={`tel:${l.phone}`} onClick={(e) => e.stopPropagation()} className="flex-1 h-10 rounded-xl bg-emerald-50 text-emerald-700 font-semibold text-sm flex items-center justify-center gap-1.5"><Phone className="w-4 h-4" />Call</a>
                      <a href={`https://wa.me/${waNumber(l.phone)}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="flex-1 h-10 rounded-xl bg-green-50 text-green-700 font-semibold text-sm flex items-center justify-center gap-1.5"><MessageCircle className="w-4 h-4" />WhatsApp</a>
                    </div>
                  )}
                </Card>
              );
            })}
            {rows.length < count && (
              <Btn variant="soft" className="w-full" disabled={loadingMore} onClick={loadMore}>{loadingMore ? "Loading…" : `Load more (${count - rows.length} left)`}</Btn>
            )}
          </div>
        )}
      </div>

      <BottomSheet open={filterOpen} onClose={() => setFilterOpen(false)} title="Filter leads"
        footer={<div className="flex gap-2"><Btn variant="ghost" className="flex-1" onClick={() => { const p = new URLSearchParams(params); p.delete("f"); p.delete("st"); setParams(p, { replace: true }); setFilterOpen(false); }}>Clear</Btn><Btn className="flex-1" onClick={() => setFilterOpen(false)}>Show results</Btn></div>}>
        <div className="text-[13px] font-semibold text-slate-700 mb-2">Follow-up</div>
        <div className="flex flex-wrap gap-2 mb-5">
          {FOLLOWUPS.map(([k, l]) => (
            <button key={k} onClick={() => setParam("f", k, "all")} className={cn("h-9 px-3.5 rounded-full text-[13px] font-semibold border", followup === k ? "bg-[#0F5BD7] text-white border-[#0F5BD7]" : "bg-white text-slate-600 border-slate-200")}>{l}</button>
          ))}
        </div>
        <div className="text-[13px] font-semibold text-slate-700 mb-2">Stage</div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setParam("st", "all", "all")} className={cn("h-9 px-3.5 rounded-full text-[13px] font-semibold border", status === "all" ? "bg-[#0F5BD7] text-white border-[#0F5BD7]" : "bg-white text-slate-600 border-slate-200")}>All stages</button>
          {STATUS_OPTIONS.map((s) => (
            <button key={s.key} onClick={() => setParam("st", s.key, "all")} className={cn("h-9 px-3.5 rounded-full text-[13px] font-semibold border", status === s.key ? "bg-[#0F5BD7] text-white border-[#0F5BD7]" : "bg-white text-slate-600 border-slate-200")}>{s.label}</button>
          ))}
        </div>
      </BottomSheet>
    </div>
  );
}
