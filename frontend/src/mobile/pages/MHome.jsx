import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bell, CalendarDays, Users, AlarmClock, AlertTriangle, Inbox, UserPlus, ChevronRight, Phone, MapPin, Zap, RefreshCw, ReceiptText, UserCheck, Hammer, Calculator } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { enablePush, pushPermission } from "@/mobile/push";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { fetchLeadSegment } from "@/services/leadSegmentService";
import { fetchSchedules } from "@/services/scheduleService";
import { useMobileAlerts, MenuButton } from "@/mobile/MobileLayout";
import HrTodayCard from "@/mobile/HrTodayCard";
import TodayVisitsCard from "@/mobile/TodayVisitsCard";
import { Card, SectionTitle, StatusPill, Avatar, fmtTime, fmtDate, todayIST, Empty, Pill } from "@/mobile/ui";

const ROLE = { admin: "Admin", rm: "Relationship Manager (RM)", re: "Relationship Executive (RE)" };
const greet = () => {
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good Morning" : h < 17 ? "Good Afternoon" : "Good Evening";
};
export const MEETING_TONE = { site_visit: "bg-orange-50 text-orange-600", customer_home: "bg-orange-50 text-orange-600", follow_up: "bg-blue-50 text-blue-600", phone_discussion: "bg-blue-50 text-blue-600", video_meeting: "bg-violet-50 text-violet-600", office_meeting: "bg-violet-50 text-violet-600" };

export default function MHome() {
  const { profile, role } = useAuth();
  const { unread } = useMobileAlerts();
  const { can } = usePermissions();
  const nav = useNavigate();
  const [stats, setStats] = useState(null);
  const [meetings, setMeetings] = useState(null);
  const [queue, setQueue] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [perm, setPerm] = useState(pushPermission());
  const taps = useRef([]);
  const toggleDebug = () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 3000), now];
    if (taps.current.length < 5) return;
    taps.current = [];
    try {
      const on = window.localStorage.getItem("m_debug") === "1";
      window.localStorage.setItem("m_debug", on ? "0" : "1");
      toast.info(on ? "Diagnostics off" : "Diagnostics on");
      setTimeout(() => window.location.reload(), 600);
    } catch (_) { /* ignore */ }
  };
  const turnOnPush = async () => {
    try { await enablePush(); toast.success("Notifications are on for this phone"); } catch (e) { toast.error(e.message); }
    setPerm(pushPermission());
  };

  const load = useCallback(async () => {
    const today = todayIST();
    const start = `${today}T00:00:00+05:30`;
    const end = new Date(new Date(start).getTime() + 86400000).toISOString();
    const count = (p) => fetchLeadSegment({ ...p, page: 1, pageSize: 1 }).then((r) => r.count).catch(() => null);
    const [active, todayF, overdue, pool, sched, overdueRows, todayRows] = await Promise.all([
      count({ segment: "active" }),
      count({ segment: "active", followup: "today" }),
      count({ segment: "active", followup: "overdue" }),
      count({ segment: "unassigned" }),
      fetchSchedules({ from: start, to: end }).catch(() => []),
      fetchLeadSegment({ segment: "active", followup: "overdue", pageSize: 5 }).then((r) => r.rows).catch(() => []),
      fetchLeadSegment({ segment: "active", followup: "today", pageSize: 10 }).then((r) => r.rows).catch(() => []),
    ]);
    setStats({ active, todayF, overdue, pool });
    setMeetings((sched || []).filter((s) => !/cancel|deleted/.test(String(s.status || ""))));
    setQueue([...overdueRows.map((l) => ({ ...l, _overdue: true })), ...todayRows]);
  }, []);

  useEffect(() => { load(); }, [load]);
  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const firstName = profile?.full_name?.split(" ")[0] || "there";
  const dateLabel = new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

  const STAT_CARDS = [
    { label: "Active Leads", value: stats?.active, icon: Users, tone: "bg-[#0F5BD7] text-white", card: "from-blue-50 to-white border-blue-100", to: "/m/leads" },
    { label: "Today Follow-up", value: stats?.todayF, icon: AlarmClock, tone: "bg-[#22C55E] text-white", card: "from-emerald-50 to-white border-emerald-100", to: "/m/leads?f=today" },
    { label: "Overdue", value: stats?.overdue, icon: AlertTriangle, tone: "bg-[#EF4444] text-white", card: "from-rose-50 to-white border-rose-100", to: "/m/leads?f=overdue" },
    { label: "Unassigned", value: stats?.pool, icon: Inbox, tone: "bg-[#FF8A00] text-white", card: "from-orange-50 to-white border-orange-100", to: "/m/leads?seg=unassigned" },
  ];

  return (
    <div>
      {/* Header */}
      <div className="bg-white pt-[env(safe-area-inset-top)]">
        <div className="h-16 px-3 flex items-center gap-2">
          <MenuButton />
          <img src="/m-icons/logo-96.png" alt="" className="w-10 h-10" onClick={toggleDebug} />
          <div className="flex-1 leading-tight">
            <div className="font-extrabold text-[#0A2E6B] tracking-tight">SANKALP</div>
            <div className="text-[11px] font-bold text-[#FF8A00] tracking-[0.25em] -mt-0.5">BMS</div>
          </div>
          <button onClick={refresh} className="w-10 h-10 grid place-items-center rounded-full active:bg-slate-100" aria-label="Refresh">
            <RefreshCw className={`w-5 h-5 text-slate-600 ${refreshing ? "animate-spin" : ""}`} />
          </button>
          <Link to="/m/alerts" className="relative w-10 h-10 grid place-items-center rounded-full active:bg-slate-100" aria-label="Alerts">
            <Bell className="w-[22px] h-[22px] text-slate-700" />
            {unread > 0 && <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold grid place-items-center">{unread > 99 ? "99+" : unread}</span>}
          </Link>
          <Link to="/m/more"><Avatar name={profile?.full_name} className="w-10 h-10" /></Link>
        </div>
      </div>

      <div className="px-4 pt-3 space-y-5">
        <HrTodayCard />
        <TodayVisitsCard />
        {/* Greeting banner */}
        <div className="rounded-3xl p-5 text-white bg-gradient-to-br from-[#0F5BD7] to-[#0A2E6B] relative overflow-hidden shadow-[0_10px_24px_rgba(15,91,215,0.30)]">
          <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-white/10" />
          <div className="absolute right-6 -bottom-14 w-36 h-36 rounded-full bg-[#FF8A00]/25" />
          <div className="relative">
            <div className="text-sm text-blue-100">{greet()},</div>
            <div className="text-2xl font-bold mt-0.5">{firstName}</div>
            <div className="text-[13px] text-blue-100 mt-0.5">{ROLE[role] || ""}</div>
            <div className="w-10 h-1 rounded bg-[#FF8A00] mt-2.5" />
            <div className="text-[12px] text-blue-100/90 italic mt-2">“Turn Leads into Dream Homes”</div>
            <div className="mt-3 inline-flex items-center gap-1.5 text-xs bg-white/15 rounded-full px-3 py-1.5"><CalendarDays className="w-3.5 h-3.5" />{dateLabel}</div>
          </div>
        </div>

        {perm === "default" && (
          <div className="rounded-2xl bg-orange-50 border border-orange-100 p-4 flex items-center gap-3">
            <Bell className="w-6 h-6 text-orange-500 shrink-0" />
            <div className="flex-1 text-[13px] text-slate-700"><b className="text-slate-900">Turn on notifications</b><br />Get follow-up reminders even when the app is closed.</div>
            <button onClick={turnOnPush} className="h-10 px-4 rounded-xl bg-[#FF8A00] text-white text-[13px] font-semibold">Turn on</button>
          </div>
        )}

        {/* Stat cards */}
        <div className="grid grid-cols-2 gap-3">
          {STAT_CARDS.map((c) => (
            <div key={c.label} className={`p-4 rounded-2xl border bg-gradient-to-br ${c.card} active:opacity-80`} onClick={() => nav(c.to)} role="button">
              <div className={`w-10 h-10 rounded-xl grid place-items-center shadow-sm ${c.tone}`}><c.icon className="w-5 h-5" /></div>
              <div className="text-[26px] font-bold text-slate-900 mt-2 leading-none">{c.value ?? "–"}</div>
              <div className="flex items-center justify-between mt-1"><span className="text-[13px] text-slate-500">{c.label}</span><ChevronRight className="w-4 h-4 text-slate-300" /></div>
            </div>
          ))}
        </div>

        {/* Today's schedule */}
        <div>
          <SectionTitle icon={CalendarDays} action={<Link to="/m/schedule" className="text-[13px] font-semibold text-[#0F5BD7]">View all</Link>}>Today's Schedule</SectionTitle>
          <Card className="p-2">
            {meetings === null ? <div className="h-20 animate-pulse" /> : meetings.length === 0 ? (
              <div className="text-sm text-slate-500 text-center py-6">No meetings today</div>
            ) : meetings.slice(0, 5).map((m, i) => (
              <Link key={m.id} to={`/m/schedule?id=${m.id}`} className="flex gap-3 p-2.5 rounded-xl active:bg-slate-50">
                <div className="w-14 text-right shrink-0">
                  <div className="text-[13px] font-bold text-slate-800">{fmtTime(m.start_at)}</div>
                </div>
                <div className="flex flex-col items-center pt-1">
                  <span className={`w-3 h-3 rounded-full ${["bg-[#0F5BD7]", "bg-[#FF8A00]", "bg-[#8B5CF6]"][i % 3]}`} />
                  {i < Math.min(meetings.length, 5) - 1 && <span className="w-0.5 flex-1 bg-slate-200 mt-1" />}
                </div>
                <div className="flex-1 min-w-0 pb-1">
                  <div className="font-semibold text-[14px] text-slate-900 truncate">{m.title}</div>
                  {m.location_address && <div className="text-xs text-slate-500 truncate flex items-center gap-1 mt-0.5"><MapPin className="w-3 h-3 shrink-0" />{m.location_address}</div>}
                </div>
                <Pill className={MEETING_TONE[m.meeting_type] || "bg-slate-100 text-slate-600"}>{String(m.meeting_type || "meeting").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}</Pill>
              </Link>
            ))}
          </Card>
        </div>

        {/* Quick actions */}
        <div>
          <SectionTitle icon={Zap}>Quick Actions</SectionTitle>
          <div className="grid grid-cols-4 gap-x-2 gap-y-4">
            {[
              { label: "New Lead", icon: UserPlus, tone: "bg-blue-50 text-[#0F5BD7]", to: "/m/leads/new" },
              { label: "New Receipt", icon: ReceiptText, tone: "bg-rose-50 text-rose-500", to: "/m/receipts/new", need: ["receipts", "create"] },
              { label: "Follow-ups", icon: AlarmClock, tone: "bg-emerald-50 text-emerald-600", to: "/m/leads?f=today" },
              { label: "Schedule", icon: CalendarDays, tone: "bg-violet-50 text-violet-600", to: "/m/schedule" },
              { label: "Customers", icon: UserCheck, tone: "bg-teal-50 text-teal-600", to: "/m/customers", need: ["customers", "view"] },
              { label: "Projects", icon: Hammer, tone: "bg-purple-50 text-purple-600", to: "/m/projects", need: ["projects", "view"] },
              { label: "Estimates", icon: Calculator, tone: "bg-orange-50 text-orange-500", to: "/m/estimates", need: ["estimates", "view"] },
              { label: "Unassigned", icon: Inbox, tone: "bg-sky-50 text-sky-600", to: "/m/leads?seg=unassigned" },
            ].filter((a) => !a.need || can(a.need[0], a.need[1])).map((a) => (
              <Link key={a.label} to={a.to} className="flex flex-col items-center gap-1.5 active:scale-95 transition-transform">
                <span className={`w-14 h-14 rounded-2xl grid place-items-center ${a.tone}`}><a.icon className="w-6 h-6" /></span>
                <span className="text-[12px] text-slate-700 font-medium text-center leading-tight">{a.label}</span>
              </Link>
            ))}
          </div>
        </div>

        {/* Follow-up queue */}
        <div className="pb-4">
          <SectionTitle icon={AlarmClock} action={<Link to="/m/leads?f=today" className="text-[13px] font-semibold text-[#0F5BD7]">View all</Link>}>Follow-up Queue</SectionTitle>
          {queue === null ? <Card className="h-24 animate-pulse" /> : queue.length === 0 ? (
            <Card><Empty icon={AlarmClock} title="All caught up" text="No follow-ups due today" /></Card>
          ) : (
            <div className="space-y-2.5">
              {queue.map((l) => (
                <Card key={l.id} className="p-3.5 flex items-center gap-3 active:bg-slate-50" onClick={() => nav(`/m/leads/${l.id}`)} role="button">
                  <Avatar name={l.name} />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{l.name || "NO NAME"}</div>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <StatusPill status={l.status} />
                      {l._overdue ? <Pill className="bg-rose-50 text-rose-600">Overdue · {fmtDate(l.next_followup_date)}</Pill> : <Pill className="bg-emerald-50 text-emerald-700">Today</Pill>}
                    </div>
                  </div>
                  {l.phone && (
                    <a href={`tel:${l.phone}`} onClick={(e) => e.stopPropagation()} className="w-11 h-11 rounded-full bg-emerald-50 grid place-items-center shrink-0" aria-label="Call">
                      <Phone className="w-5 h-5 text-emerald-600" />
                    </a>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
