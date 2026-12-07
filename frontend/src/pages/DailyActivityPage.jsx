import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { PageHeader, PageBody } from "@/components/layout/PageHeader";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Phone, CalendarClock, StickyNote, ArrowRightLeft, UserPlus, Users, CalendarCheck, Paperclip, ReceiptText, Calculator, UserCheck, Hammer, Wallet, FileSignature, Truck, Trash2, RotateCcw, Pencil, Circle, Clock, Search, X, ExternalLink, MapPin } from "lucide-react";
import { fetchDailyActivity } from "@/services/auditService";
import { fetchLeadById } from "@/services/leadService";
import LeadDetailsSheet from "@/components/leads/LeadDetailsSheet";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

// What each kind of activity looks like. Order = order of the chips.
const KINDS = {
  checkin:   { label: "Check-ins", one: "Check-in",  icon: Clock,          cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  visit:     { label: "Site visits", one: "Site visit", icon: MapPin,        cls: "bg-teal-50 text-teal-800 border-teal-200" },
  call:      { label: "Calls", one: "Call",        icon: Phone,          cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  followup:  { label: "Follow-ups", one: "Follow-up",   icon: CalendarClock,  cls: "bg-sky-50 text-sky-700 border-sky-200" },
  note:      { label: "Notes", one: "Note",        icon: StickyNote,     cls: "bg-amber-50 text-amber-700 border-amber-200" },
  status:    { label: "Status", one: "Status",       icon: ArrowRightLeft, cls: "bg-violet-50 text-violet-700 border-violet-200" },
  lead_new:  { label: "New leads", one: "New lead",    icon: UserPlus,       cls: "bg-blue-50 text-blue-700 border-blue-200" },
  assign:    { label: "Assigned", one: "Assigned",     icon: Users,          cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  meeting:   { label: "Meetings", one: "Meeting",     icon: CalendarCheck,  cls: "bg-teal-50 text-teal-700 border-teal-200" },
  file:      { label: "Files", one: "File",        icon: Paperclip,      cls: "bg-stone-50 text-stone-700 border-stone-200" },
  receipt:   { label: "Receipts", one: "Receipt",     icon: ReceiptText,    cls: "bg-green-50 text-green-800 border-green-200" },
  estimate:  { label: "Estimates", one: "Estimate",    icon: Calculator,     cls: "bg-orange-50 text-orange-700 border-orange-200" },
  customer:  { label: "Customers", one: "Customer",    icon: UserCheck,      cls: "bg-cyan-50 text-cyan-700 border-cyan-200" },
  project:   { label: "Projects", one: "Project",     icon: Hammer,         cls: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200" },
  expense:   { label: "Expenses", one: "Expense",     icon: Wallet,         cls: "bg-lime-50 text-lime-800 border-lime-200" },
  agreement: { label: "Agreements", one: "Agreement",   icon: FileSignature,  cls: "bg-purple-50 text-purple-700 border-purple-200" },
  vendor:    { label: "Vendors", one: "Vendor",      icon: Truck,          cls: "bg-slate-50 text-slate-700 border-slate-200" },
  delete:    { label: "Deletes", one: "Delete",      icon: Trash2,         cls: "bg-rose-50 text-rose-700 border-rose-200" },
  restore:   { label: "Restores", one: "Restore",     icon: RotateCcw,      cls: "bg-teal-50 text-teal-700 border-teal-200" },
  edit:      { label: "Edits", one: "Edit",        icon: Pencil,         cls: "bg-stone-50 text-stone-600 border-stone-200" },
  other:     { label: "Other", one: "Other",        icon: Circle,         cls: "bg-stone-50 text-stone-500 border-stone-200" },
};
const KIND_KEYS = Object.keys(KINDS);
// Kinds shown on the user cards (the "real work" ones first).
const CARD_KINDS = ["call", "followup", "note", "status", "lead_new", "assign", "meeting", "receipt", "estimate"];

const LINKS = {
  customers: (id) => `/customers/${id}`,
  projects: (id) => `/projects/${id}`,
  vendors: (id) => `/vendors/${id}`,
  schedules: (id) => `/field-visits?visit=${id}`,
  hr_attendance: () => "/people/attendance",
  hr_legacy_visits: () => "/field-visits?kind=old",
};

// Dates are handled as IST calendar days (YYYY-MM-DD).
const ist = (d = new Date()) => new Date(d.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00`); d.setDate(d.getDate() + n); return ymd(d); };
const timeOf = (t) => new Date(t).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
const dayOf = (t) => new Date(t).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "2-digit", month: "short" });
const dayKey = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export default function DailyActivityPage() {
  // Admin sees everyone (filter by user); RM / RE see only their own work (enforced in the database too).
  const { isAdmin } = useAuth();
  const today = ymd(ist());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [userId, setUserId] = useState("all");
  const [kind, setKind] = useState("all");
  const [search, setSearch] = useState("");
  const [profiles, setProfiles] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lead, setLead] = useState(null);
  const [leadOpen, setLeadOpen] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    supabase.from("profiles").select("id, full_name, email, role, is_active").order("full_name").then(({ data }) => setProfiles(data || []));
  }, [isAdmin]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchDailyActivity({ from, to: to < from ? from : to, userId })
      .then((d) => alive && setData(d))
      .catch((e) => { toast.error(e.message); if (alive) setData(null); })
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [from, to, userId]);

  const setRange = (f, t) => { setFrom(f); setTo(t); };
  const weekStart = (() => { const d = ist(); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return ymd(d); })();
  const quick = [
    ["Today", today, today],
    ["Yesterday", addDays(today, -1), addDays(today, -1)],
    ["This week", weekStart, today],
    ["Last 7 days", addDays(today, -6), today],
  ];

  const users = useMemo(() => data?.users || [], [data]);
  const totals = useMemo(() => {
    const t = {};
    users.forEach((u) => Object.entries(u.counts || {}).forEach(([k, n]) => { t[k] = (t[k] || 0) + n; }));
    return t;
  }, [users]);

  const events = useMemo(() => {
    let list = data?.events || [];
    if (kind !== "all") list = list.filter((e) => e.kind === kind);
    if (search) {
      const s = search.toLowerCase();
      list = list.filter((e) => [e.title, e.detail, e.user_name].filter(Boolean).join(" ").toLowerCase().includes(s));
    }
    return list;
  }, [data, kind, search]);

  const grouped = useMemo(() => {
    const g = [];
    events.forEach((e) => {
      const k = dayKey(e.at);
      if (!g.length || g[g.length - 1].key !== k) g.push({ key: k, label: dayOf(e.at), items: [] });
      g[g.length - 1].items.push(e);
    });
    return g;
  }, [events]);

  const openLead = async (id) => {
    try {
      const l = await fetchLeadById(id);
      if (!l) { toast.info("This lead is no longer available (deleted or merged)."); return; }
      setLead(l); setLeadOpen(true);
    } catch (e) { toast.error(e.message); }
  };

  const rangeLabel = from === to ? dayOf(`${from}T12:00:00+05:30`) : `${dayOf(`${from}T12:00:00+05:30`)} – ${dayOf(`${to}T12:00:00+05:30`)}`;

  return (
    <div data-testid="daily-activity-page">
      <PageHeader subtitle={isAdmin ? "Admin · what each team member did" : "Your own work — calls, follow-ups, notes and more"} title={isAdmin ? "Daily Activity" : "My Daily Activity"} />
      <PageBody>
        {/* Filters */}
        <div className="bg-white border border-stone-200 p-3 flex flex-wrap items-end gap-3">
          <div className="flex gap-1 flex-wrap">
            {quick.map(([label, f, t]) => (
              <Button key={label} size="sm" variant="outline" onClick={() => setRange(f, t)}
                className={cn("rounded-none h-8 text-xs", from === f && to === t ? "bg-blue-700 text-white border-blue-700 hover:bg-blue-800 hover:text-white" : "border-stone-300")}>{label}</Button>
            ))}
          </div>
          <div>
            <div className="text-[10px] tracking-[0.15em] uppercase font-semibold text-stone-500">From</div>
            <Input type="date" value={from} max={today} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} className="rounded-none h-8 text-xs w-[140px]" data-testid="activity-from" />
          </div>
          <div>
            <div className="text-[10px] tracking-[0.15em] uppercase font-semibold text-stone-500">To</div>
            <Input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="rounded-none h-8 text-xs w-[140px]" data-testid="activity-to" />
          </div>
          {isAdmin && <div className="min-w-[180px]">
            <div className="text-[10px] tracking-[0.15em] uppercase font-semibold text-stone-500">User</div>
            <Select value={userId} onValueChange={setUserId}>
              <SelectTrigger className="rounded-none h-8 text-xs" data-testid="activity-user"><SelectValue /></SelectTrigger>
              <SelectContent className="rounded-none max-h-[300px]">
                <SelectItem value="all">All users</SelectItem>
                {profiles.filter((p) => p.is_active !== false).map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name || p.email}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>}
          <div className="ml-auto text-xs text-stone-500">{rangeLabel} · up to 31 days</div>
        </div>

        {loading ? (
          <div className="mt-4 bg-white border border-stone-200 p-10 text-center text-sm text-stone-500">Loading activity…</div>
        ) : !users.length ? (
          <div className="mt-4 bg-white border border-stone-200 p-12 text-center text-sm text-stone-500">No activity recorded for {rangeLabel}.</div>
        ) : (
          <>
            {/* Team totals */}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={() => setKind("all")} className={cn("px-3 py-1.5 text-xs font-semibold border", kind === "all" ? "bg-stone-900 text-white border-stone-900" : "bg-white border-stone-300")}>
                All <span className="ml-1 tabular-nums">{data.event_total}</span>
              </button>
              {KIND_KEYS.filter((k) => totals[k]).map((k) => {
                const K = KINDS[k];
                return (
                  <button key={k} type="button" onClick={() => setKind(kind === k ? "all" : k)}
                    className={cn("inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border", kind === k ? "ring-2 ring-blue-600" : "", K.cls)}>
                    <K.icon className="w-3.5 h-3.5" />{K.label}<span className="tabular-nums">{totals[k]}</span>
                  </button>
                );
              })}
            </div>

            {/* One card per user */}
            <div className="mt-4 grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3" data-testid="activity-users">
              {users.map((u) => (
                <button key={u.user_id} type="button" onClick={() => setUserId(userId === u.user_id ? "all" : u.user_id)}
                  className={cn("text-left bg-white border p-4 hover:border-blue-400 transition-colors", userId === u.user_id ? "border-blue-600 ring-1 ring-blue-600" : "border-stone-200")}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-stone-900">{u.name}</div>
                      <div className="text-[10px] uppercase tracking-wider text-stone-500">{u.role || "—"}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-2xl font-display font-bold tabular-nums text-stone-900">{u.total}</div>
                      <div className="text-[10px] text-stone-500 inline-flex items-center gap-1"><Clock className="w-3 h-3" />{timeOf(u.first_at)} – {timeOf(u.last_at)}</div>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {CARD_KINDS.filter((k) => u.counts?.[k]).map((k) => {
                      const K = KINDS[k];
                      return <span key={k} className={cn("inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] border", K.cls)}><K.icon className="w-3 h-3" />{K.label} {u.counts[k]}</span>;
                    })}
                    {Object.entries(u.counts || {}).filter(([k]) => !CARD_KINDS.includes(k)).reduce((n, [, v]) => n + v, 0) > 0 && (
                      <span className="inline-flex items-center px-1.5 py-0.5 text-[11px] border bg-stone-50 text-stone-600 border-stone-200">
                        Other {Object.entries(u.counts || {}).filter(([k]) => !CARD_KINDS.includes(k)).reduce((n, [, v]) => n + v, 0)}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>

            {/* Timeline */}
            <div className="mt-4 bg-white border border-stone-200">
              <div className="px-4 py-2.5 border-b border-stone-200 flex items-center gap-2">
                <Search className="w-4 h-4 text-stone-400" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, note, user…" className="border-0 shadow-none focus-visible:ring-0 px-0 rounded-none h-8 max-w-sm" />
                {(search || kind !== "all") && <Button variant="ghost" size="sm" onClick={() => { setSearch(""); setKind("all"); }} className="rounded-none h-7 text-xs"><X className="w-3 h-3 mr-1" />Clear</Button>}
                <span className="ml-auto text-xs text-stone-500">{events.length} shown{data.event_total > (data.events || []).length ? ` · latest ${(data.events || []).length} of ${data.event_total}` : ""}</span>
              </div>
              {grouped.length === 0 ? (
                <div className="p-10 text-center text-sm text-stone-500">Nothing matches.</div>
              ) : grouped.map((g) => (
                <div key={g.key}>
                  {from !== to && <div className="px-4 py-1.5 bg-stone-50 border-b border-stone-200 text-[11px] font-semibold uppercase tracking-wider text-stone-600">{g.label} · {g.items.length}</div>}
                  <ul className="divide-y divide-stone-100">
                    {g.items.map((e, i) => {
                      const K = KINDS[e.kind] || KINDS.other;
                      const link = LINKS[e.entity_type]?.(e.entity_id);
                      return (
                        <li key={`${e.at}-${i}`} className="px-4 py-2.5 flex items-start gap-3 text-sm">
                          <span className="text-xs font-mono text-stone-500 w-16 shrink-0 pt-0.5">{timeOf(e.at)}</span>
                          <span className={cn("inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide border shrink-0", K.cls)}><K.icon className="w-3 h-3" />{K.one}</span>
                          <div className="min-w-0 flex-1">
                            <div>
                              <span className="font-semibold text-stone-900">{e.user_name || "—"}</span>
                              <span className="text-stone-400"> · </span>
                              {e.entity_type === "leads" && e.entity_id ? (
                                <button type="button" onClick={() => openLead(e.entity_id)} className="font-medium text-blue-700 hover:underline">{e.title}</button>
                              ) : link ? (
                                <Link to={link} className="font-medium text-blue-700 hover:underline inline-flex items-center gap-0.5">{e.title}<ExternalLink className="w-3 h-3" /></Link>
                              ) : <span className="font-medium text-stone-800">{e.title}</span>}
                            </div>
                            {e.detail && <div className="text-xs text-stone-600 mt-0.5 break-words">{e.detail}</div>}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </>
        )}
      </PageBody>

      {lead && (
        <LeadDetailsSheet open={leadOpen} onOpenChange={setLeadOpen} lead={lead} profiles={profiles}
          onEdit={() => toast.info("Open this lead from the Leads page to edit it.")}
          onConvert={() => toast.info("Open this lead from the Leads page to convert it.")}
          onAssigneesChanged={() => openLead(lead.id)} onCallOutcome={() => {}} onLeadUpdated={() => {}} />
      )}
    </div>
  );
}
