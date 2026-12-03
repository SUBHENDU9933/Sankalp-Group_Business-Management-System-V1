import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Home, Users, CalendarDays, Bell, LayoutGrid, Plus, Siren, Menu } from "lucide-react";
import SideMenu from "@/mobile/SideMenu";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { unreadCount, markRead } from "@/services/notificationService";
import { playEmergencySiren } from "@/utils/chime";
import { Btn, ScreenErrorBoundary } from "@/mobile/ui";
import { syncPush } from "@/mobile/push";
import { cn } from "@/lib/utils";

// ---- Alerts: unread count + the siren popup, active on every mobile screen ----
const AlertsCtx = createContext({ unread: 0, refreshUnread: () => {} });
export const useMobileAlerts = () => useContext(AlertsCtx);

// Notification links point at desktop pages; map the ones the phone app has.
export const mobileLink = (link) => {
  if (!link) return null;
  const m = String(link).match(/^\/leads\/?(?:\?.*lead(?:_id)?=([0-9a-f-]{36}))?/i);
  if (m) return m[1] ? `/m/leads/${m[1]}` : "/m/leads";
  if (String(link).startsWith("/schedule")) return "/m/schedule";
  return null;
};

const SNOOZE_MS = 30 * 60 * 1000;
const SIREN_TYPES = ["reminder_chime", "daily_report", "admin_broadcast"];

export function MobileAlertsHost({ children }) {
  const { user } = useAuth();
  const nav = useNavigate();
  const [unread, setUnread] = useState(0);
  const [alert, setAlert] = useState(null);
  const snoozeRef = useRef(null);

  const refreshUnread = useCallback(async () => { if (user) setUnread(await unreadCount()); }, [user]);

  useEffect(() => {
    if (!user) return undefined;
    refreshUnread();
    syncPush();
    const onVisible = () => { if (document.visibilityState === "visible") refreshUnread(); };
    document.addEventListener("visibilitychange", onVisible);
    const ch = supabase
      .channel("m-notif-" + user.id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` }, (payload) => {
        const n = payload.new;
        if (SIREN_TYPES.includes(n?.type)) { playEmergencySiren(); setAlert(n); }
        refreshUnread();
      })
      .subscribe((s) => { if (s === "SUBSCRIBED") refreshUnread(); });
    return () => { document.removeEventListener("visibilitychange", onVisible); supabase.removeChannel(ch); };
  }, [user, refreshUnread]);

  // Siren repeats until the person answers the popup (same as the web app).
  useEffect(() => {
    if (!alert) return undefined;
    const t = setInterval(() => playEmergencySiren(), 2200);
    return () => clearInterval(t);
  }, [alert]);
  useEffect(() => () => clearTimeout(snoozeRef.current), []);

  const gotIt = async () => {
    const n = alert;
    clearTimeout(snoozeRef.current);
    setAlert(null);
    if (n && !n.read) { try { await markRead(n.id); } catch (_) {} refreshUnread(); }
    const to = mobileLink(n?.link);
    if (to) nav(to);
  };
  const snooze = () => {
    const n = alert;
    setAlert(null);
    clearTimeout(snoozeRef.current);
    snoozeRef.current = setTimeout(async () => {
      const { data } = await supabase.from("notifications").select("*").eq("id", n.id).maybeSingle();
      if (data && !data.read) { playEmergencySiren(); setAlert(data); }
    }, SNOOZE_MS);
  };

  return (
    <AlertsCtx.Provider value={{ unread, refreshUnread }}>
      {children}
      {alert && (
        <div className="fixed inset-0 z-[90] bg-slate-900/60 grid place-items-center p-5">
          <div className="bg-white rounded-3xl w-full max-w-sm p-6 text-center shadow-2xl border-2 border-rose-300">
            <div className="w-16 h-16 mx-auto rounded-full bg-rose-50 grid place-items-center mb-3 animate-pulse"><Siren className="w-8 h-8 text-rose-600" /></div>
            <div className="font-bold text-lg text-slate-900">{alert.title}</div>
            {alert.body && <div className="text-sm text-slate-600 mt-2 whitespace-pre-line text-left max-h-[40vh] overflow-y-auto">{alert.body}</div>}
            <div className="mt-5 space-y-2">
              <Btn className="w-full" onClick={gotIt}>Got it, thanks</Btn>
              <Btn variant="ghost" className="w-full" onClick={snooze}>Remind me after 30 minutes</Btn>
            </div>
          </div>
        </div>
      )}
    </AlertsCtx.Provider>
  );
}

// ---- ☰ side menu: any tab header can open it ----
const MenuCtx = createContext({ openMenu: () => {} });
export const MenuButton = ({ className = "" }) => {
  const { openMenu } = useContext(MenuCtx);
  return (
    <button type="button" onClick={openMenu} aria-label="Menu" className={`w-10 h-10 -ml-1 grid place-items-center rounded-full active:bg-slate-100 ${className}`}>
      <Menu className="w-6 h-6 text-slate-800" />
    </button>
  );
};

// ---- Bottom navigation shell for the 5 main tabs ----
const TABS = [
  { to: "/m/", label: "Home", icon: Home, end: true },
  { to: "/m/leads", label: "Leads", icon: Users },
  { to: "/m/schedule", label: "Schedule", icon: CalendarDays },
  { to: "/m/alerts", label: "Alerts", icon: Bell, badge: true },
  { to: "/m/more", label: "More", icon: LayoutGrid },
];

const useOnline = () => {
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  return online;
};

export default function MobileLayout() {
  const { unread } = useMobileAlerts();
  const online = useOnline();
  const [menuOpen, setMenuOpen] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  const showFab = loc.pathname === "/m/" || loc.pathname === "/m" || loc.pathname.startsWith("/m/leads");
  useEffect(() => { setMenuOpen(false); }, [loc.pathname]);
  return (
    <MenuCtx.Provider value={{ openMenu: () => setMenuOpen(true) }}>
    <div className="m-app min-h-screen bg-[#F3F6FB] pb-[calc(76px+env(safe-area-inset-bottom))]">
      {!online && <div className="sticky top-0 z-50 bg-amber-500 text-white text-[13px] font-semibold text-center py-2 pt-[calc(8px+env(safe-area-inset-top))]">You are offline — showing last loaded data</div>}
      <ScreenErrorBoundary resetKey={loc.pathname}><Outlet /></ScreenErrorBoundary>
      {showFab && (
        <button onClick={() => nav("/m/leads/new")} aria-label="New lead"
          className="fixed right-5 z-40 bottom-[calc(88px+env(safe-area-inset-bottom))] w-14 h-14 rounded-full bg-[#0F5BD7] text-white grid place-items-center shadow-[0_8px_20px_rgba(15,91,215,0.45)] active:scale-95 transition-transform">
          <Plus className="w-7 h-7" />
        </button>
      )}
      <nav className="fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-100 shadow-[0_-4px_16px_rgba(15,40,90,0.06)] pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-5 h-[68px]">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} className="flex flex-col items-center justify-center gap-1">
              {({ isActive }) => (
                <>
                  <span className={cn("relative w-14 h-8 rounded-full grid place-items-center transition-colors", isActive ? "bg-blue-50" : "")}>
                    <t.icon className={cn("w-[22px] h-[22px]", isActive ? "text-[#0F5BD7]" : "text-slate-500")} strokeWidth={isActive ? 2.4 : 2} />
                    {t.badge && unread > 0 && (
                      <span className="absolute -top-0.5 right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold grid place-items-center border-2 border-white">{unread > 99 ? "99+" : unread}</span>
                    )}
                  </span>
                  <span className={cn("text-[11px]", isActive ? "text-[#0F5BD7] font-bold" : "text-slate-500 font-medium")}>{t.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
      <SideMenu open={menuOpen} onClose={() => setMenuOpen(false)} unread={unread} />
    </div>
    </MenuCtx.Provider>
  );
}
