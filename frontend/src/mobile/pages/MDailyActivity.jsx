import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Phone, CalendarClock, StickyNote, ArrowRightLeft, UserPlus, Users, CalendarCheck, Paperclip, ReceiptText, Calculator, UserCheck, Hammer, Wallet, FileSignature, Truck, Trash2, RotateCcw, Pencil, Circle, Activity } from "lucide-react";
import { fetchDailyActivity } from "@/services/auditService";
import { SubHeader, Card, Avatar, Tabs, SkeletonList, Empty, todayIST, fmtTime } from "@/mobile/ui";
import { cn } from "@/lib/utils";

const KINDS = {
  call: ["Calls", Phone, "bg-emerald-50 text-emerald-600"],
  followup: ["Follow-ups", CalendarClock, "bg-sky-50 text-sky-600"],
  note: ["Notes", StickyNote, "bg-amber-50 text-amber-600"],
  status: ["Status", ArrowRightLeft, "bg-violet-50 text-violet-600"],
  lead_new: ["New leads", UserPlus, "bg-blue-50 text-[#0F5BD7]"],
  assign: ["Assigned", Users, "bg-indigo-50 text-indigo-600"],
  meeting: ["Meetings", CalendarCheck, "bg-teal-50 text-teal-600"],
  file: ["Files", Paperclip, "bg-slate-100 text-slate-600"],
  receipt: ["Receipts", ReceiptText, "bg-green-50 text-green-700"],
  estimate: ["Estimates", Calculator, "bg-orange-50 text-orange-500"],
  customer: ["Customers", UserCheck, "bg-cyan-50 text-cyan-600"],
  project: ["Projects", Hammer, "bg-fuchsia-50 text-fuchsia-600"],
  expense: ["Expenses", Wallet, "bg-lime-50 text-lime-700"],
  agreement: ["Agreements", FileSignature, "bg-purple-50 text-purple-600"],
  vendor: ["Vendors", Truck, "bg-slate-100 text-slate-600"],
  delete: ["Deletes", Trash2, "bg-rose-50 text-rose-600"],
  restore: ["Restores", RotateCcw, "bg-teal-50 text-teal-600"],
  edit: ["Edits", Pencil, "bg-slate-100 text-slate-500"],
  other: ["Other", Circle, "bg-slate-100 text-slate-500"],
};
const CARD_KINDS = ["call", "followup", "note", "status", "lead_new", "meeting", "receipt", "estimate"];
const ROLE = { admin: "Admin", rm: "RM", re: "RE" };

const addDays = (s, n) => new Date(new Date(`${s}T12:00:00+05:30`).getTime() + n * 86400000).toISOString().slice(0, 10);

export default function MDailyActivity() {
  const nav = useNavigate();
  const today = todayIST();
  const [range, setRange] = useState("today");
  const [data, setData] = useState(null);
  const [userId, setUserId] = useState("all");
  const [kind, setKind] = useState("all");

  const [from, to] = useMemo(() => {
    if (range === "yesterday") return [addDays(today, -1), addDays(today, -1)];
    if (range === "week") return [addDays(today, -6), today];
    return [today, today];
  }, [range, today]);

  useEffect(() => {
    let alive = true;
    setData(null);
    fetchDailyActivity({ from, to, userId })
      .then((d) => alive && setData(d))
      .catch((e) => { toast.error(e.message); if (alive) setData({ users: [], events: [] }); });
    return () => { alive = false; };
  }, [from, to, userId]);

  const events = useMemo(() => (data?.events || []).filter((e) => kind === "all" || e.kind === kind), [data, kind]);
  const users = data?.users || [];

  return (
    <div className="min-h-screen bg-[#F3F6FB] pb-8">
      <SubHeader title="Daily Activity" subtitle="What each team member did" />
      <div className="px-4 pt-3 space-y-4">
        <Tabs value={range} onChange={setRange} items={[["today", "Today"], ["yesterday", "Yesterday"], ["week", "Last 7 days"]]} />

        {data === null ? <SkeletonList rows={4} /> : (
          <>
            {/* People */}
            <div>
              <div className="flex items-center justify-between mb-2 px-1">
                <div className="text-[15px] font-bold text-slate-900">Team</div>
                {userId !== "all" && <button onClick={() => setUserId("all")} className="text-[13px] font-semibold text-[#0F5BD7]">Show everyone</button>}
              </div>
              {users.length === 0 ? <Card><Empty icon={Activity} title="No activity" text="Nobody recorded any work in this period" /></Card> : (
                <div className="space-y-2.5">
                  {users.map((u) => (
                    <Card key={u.user_id} className={cn("p-3.5 active:bg-slate-50", userId === u.user_id && "ring-2 ring-[#0F5BD7]")} onClick={() => setUserId(userId === u.user_id ? "all" : u.user_id)} role="button">
                      <div className="flex items-center gap-3">
                        <Avatar name={u.name} className="w-10 h-10 text-xs" />
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{u.name}</div>
                          <div className="text-[12px] text-slate-500">{ROLE[u.role] || u.role}{u.first_at ? ` · ${fmtTime(u.first_at)} – ${fmtTime(u.last_at)}` : ""}</div>
                        </div>
                        <div className="text-right"><div className="text-xl font-bold text-[#0F5BD7] leading-none">{u.total}</div><div className="text-[11px] text-slate-500">actions</div></div>
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        {CARD_KINDS.filter((k) => u.counts?.[k]).map((k) => {
                          const [label, Icon, tone] = KINDS[k];
                          return <span key={k} className={cn("inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold", tone)}><Icon className="w-3 h-3" />{u.counts[k]} {label}</span>;
                        })}
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>

            {/* Timeline */}
            {events.length > 0 && (
              <div>
                <div className="text-[15px] font-bold text-slate-900 mb-2 px-1">Activity</div>
                <div className="flex gap-2 overflow-x-auto no-scrollbar mb-3">
                  {[["all", "All"], ...Object.entries(KINDS).filter(([k]) => (data?.events || []).some((e) => e.kind === k)).map(([k, v]) => [k, v[0]])].map(([k, l]) => (
                    <button key={k} onClick={() => setKind(k)} className={cn("h-8 px-3 rounded-lg text-[12px] font-semibold whitespace-nowrap", kind === k ? "bg-blue-50 text-[#0F5BD7] ring-1 ring-[#0F5BD7]/30" : "bg-white text-slate-500")}>{l}</button>
                  ))}
                </div>
                <Card className="divide-y divide-slate-100">
                  {events.slice(0, 200).map((e, i) => {
                    const [, Icon, tone] = KINDS[e.kind] || KINDS.other;
                    const isLead = e.entity_type === "leads" && e.entity_id;
                    return (
                      <div key={`${e.at}-${i}`} className={cn("flex gap-3 p-3", isLead && "active:bg-slate-50")} onClick={() => isLead && nav(`/m/leads/${e.entity_id}`)} role={isLead ? "button" : undefined}>
                        <div className={cn("w-9 h-9 rounded-xl grid place-items-center shrink-0", tone)}><Icon className="w-4 h-4" /></div>
                        <div className="flex-1 min-w-0">
                          <div className="flex justify-between gap-2">
                            <div className={cn("text-[14px] font-semibold truncate", isLead ? "text-[#0F5BD7]" : "text-slate-900")}>{e.title}</div>
                            <div className="text-[11px] text-slate-400 whitespace-nowrap">{fmtTime(e.at)}</div>
                          </div>
                          {(e.detail || e.message) && <div className="text-[13px] text-slate-600 line-clamp-2">{e.detail || e.message}</div>}
                          <div className="text-[11px] text-slate-400 mt-0.5">{e.user_name}</div>
                        </div>
                      </div>
                    );
                  })}
                </Card>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
