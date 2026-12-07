import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Bell, CheckCheck, AlarmClock, UserPlus, Trash2, Megaphone, FileText } from "lucide-react";
import { fetchNotifications, markRead, markAllRead } from "@/services/notificationService";
import { useMobileAlerts, mobileLink, MenuButton } from "@/mobile/MobileLayout";
import { Card, Tabs, SkeletonList, Empty, timeAgo } from "@/mobile/ui";
import { cn } from "@/lib/utils";

const TYPE_STYLE = {
  reminder_chime: [AlarmClock, "bg-orange-50 text-orange-500"],
  daily_report: [FileText, "bg-blue-50 text-[#0F5BD7]"],
  admin_broadcast: [Megaphone, "bg-violet-50 text-violet-600"],
  delete_request: [Trash2, "bg-rose-50 text-rose-600"],
  lead_assigned: [UserPlus, "bg-emerald-50 text-emerald-600"],
};

export default function MAlerts() {
  const nav = useNavigate();
  const { refreshUnread } = useMobileAlerts();
  const [items, setItems] = useState(null);
  const [tab, setTab] = useState("all");
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    try { setItems(await fetchNotifications(60)); } catch (e) { toast.error(e.message); setItems([]); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const list = useMemo(() => (items || []).filter((n) => (tab === "unread" ? !n.read : tab === "read" ? n.read : true)), [items, tab]);
  const unread = (items || []).filter((n) => !n.read).length;

  const tap = async (n) => {
    if (!n.read) {
      try { await markRead(n.id); } catch (_) {}
      setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      refreshUnread();
    }
    const to = mobileLink(n.link);
    if (to && n.type !== "reminder_chime" && n.type !== "daily_report") { if (/^https?:/i.test(to)) window.open(to, "_blank", "noopener"); else nav(to); }
    else setOpen(open === n.id ? null : n.id);
  };
  const readAll = async () => {
    try { await markAllRead(); setItems((xs) => xs.map((x) => ({ ...x, read: true }))); refreshUnread(); toast.success("All marked as read"); }
    catch (e) { toast.error(e.message); }
  };

  return (
    <div>
      <div className="sticky top-0 z-30 bg-white pt-[env(safe-area-inset-top)] shadow-[0_1px_0_#eef2f7]">
        <div className="px-4 pt-3 pb-3 flex items-center justify-between">
          <div className="flex items-center gap-1"><MenuButton /><div className="text-[22px] font-bold text-slate-900">Notifications</div></div>
          {unread > 0 && <button onClick={readAll} className="text-[13px] font-semibold text-[#0F5BD7] flex items-center gap-1"><CheckCheck className="w-4 h-4" />Mark all read</button>}
        </div>
        <div className="px-4 pb-3"><Tabs value={tab} onChange={setTab} items={[["all", "All", items?.length], ["unread", "Unread", unread], ["read", "Read"]]} /></div>
      </div>
      <div className="px-4 pt-3 pb-6">
        {items === null ? <SkeletonList rows={6} /> : list.length === 0 ? <Empty icon={Bell} title="No notifications" /> : (
          <div className="space-y-2.5">
            {list.map((n) => {
              const [Icon, tone] = TYPE_STYLE[n.type] || [Bell, "bg-slate-100 text-slate-500"];
              return (
                <Card key={n.id} className={cn("p-3.5 flex gap-3 active:bg-slate-50", !n.read && "border-l-4 border-l-[#0F5BD7]")} onClick={() => tap(n)} role="button">
                  <div className={cn("w-11 h-11 rounded-xl grid place-items-center shrink-0", tone)}><Icon className="w-5 h-5" /></div>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between gap-2">
                      <div className={cn("text-[14px] text-slate-900", !n.read ? "font-bold" : "font-medium")}>{n.title}</div>
                      <div className="text-[11px] text-slate-400 whitespace-nowrap">{timeAgo(n.created_at)}</div>
                    </div>
                    {n.body && <div className={cn("text-[13px] text-slate-600 mt-0.5 whitespace-pre-line", open !== n.id && "line-clamp-2")}>{n.body}</div>}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
