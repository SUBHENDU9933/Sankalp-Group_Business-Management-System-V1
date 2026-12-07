// ☰ Side menu (from the design reference): logo, profile, every phone module, Logout.
// Shows only what the person is allowed to see — same permission checks as the web app.
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  X, Home, Users, UserCheck, CalendarDays, Calculator, Hammer, ReceiptText, FileCheck2,
  Bell, Activity, LayoutGrid, LogOut, ChevronRight, MapPinned } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { disablePush } from "@/mobile/push";

const ROLE = { admin: "Admin", rm: "Relationship Manager", re: "Relationship Executive" };
const initials = (name) => String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

export default function SideMenu({ open, onClose, unread = 0 }) {
  const { profile, role, isAdmin, signOut } = useAuth();
  const { can } = usePermissions();
  const nav = useNavigate();
  const loc = useLocation();

  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  const main = [
    ["Dashboard", Home, "/m/", true],
    ["Leads", Users, "/m/leads", can("leads", "view")],
    ["Customers", UserCheck, "/m/customers", can("customers", "view")],
    ["Schedule", CalendarDays, "/m/schedule", true],
    ["Field Visits", MapPinned, "/m/visits", true],
    ["Estimates", Calculator, "/m/estimates", can("estimates", "view")],
    ["Projects", Hammer, "/m/projects", can("projects", "view")],
    ["Receipts", ReceiptText, "/m/receipts", can("receipts", "view")],
    ["Digital Approvals", FileCheck2, "/m/approvals", can("digital_approvals", "view")],
  ].filter((x) => x[3]);
  const extra = [
    ["Notifications", Bell, "/m/alerts", true, unread],
    [isAdmin ? "Daily Activity" : "My Daily Activity", Activity, "/m/daily-activity", true],
    ["More & Settings", LayoutGrid, "/m/more", true],
  ].filter((x) => x[3]);

  const isActive = (to) => (to === "/m/" ? loc.pathname === "/m/" || loc.pathname === "/m" : loc.pathname.startsWith(to));
  const go = (to) => { onClose(); if (!isActive(to) || to !== loc.pathname) nav(to); };
  const logout = async () => {
    if (!window.confirm("Sign out of Sankalp BMS?")) return;
    onClose();
    await disablePush();
    await signOut();
    nav("/m/login", { replace: true });
  };

  const Item = ([label, Icon, to, , badge]) => {
    const active = isActive(to);
    return (
      <button key={to} type="button" onClick={() => go(to)}
        className={`w-full h-12 px-4 rounded-xl flex items-center gap-3.5 text-left text-[15px] ${active ? "bg-[#0F5BD7] text-white font-semibold" : "text-slate-700 font-medium active:bg-slate-100"}`}>
        <Icon className={`w-5 h-5 ${active ? "text-white" : "text-[#0A2E6B]"}`} />
        <span className="flex-1">{label}</span>
        {badge > 0 && <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-rose-500 text-white text-[11px] font-bold grid place-items-center">{badge > 99 ? "99+" : badge}</span>}
      </button>
    );
  };

  return (
    <div className={`fixed inset-0 z-[80] ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div onClick={onClose} className={`absolute inset-0 bg-slate-900/45 transition-opacity duration-200 ${open ? "opacity-100" : "opacity-0"}`} />
      <aside className={`absolute left-0 top-0 bottom-0 w-[84%] max-w-[330px] bg-white flex flex-col border-l-4 border-[#0A2E6B] transition-transform duration-200 ${open ? "translate-x-0" : "-translate-x-full"}`}>
        {/* Logo + close */}
        <div className="pt-[calc(14px+env(safe-area-inset-top))] px-4 pb-2 flex items-center gap-2.5">
          <img src="/m-icons/logo-96.png" alt="" className="w-10 h-10" />
          <div className="flex-1 leading-tight">
            <div className="font-extrabold text-[#0A2E6B] tracking-tight">SANKALP</div>
            <div className="text-[11px] font-bold text-[#FF8A00] tracking-[0.25em] -mt-0.5">BMS</div>
          </div>
          <button onClick={onClose} className="w-10 h-10 grid place-items-center rounded-full active:bg-slate-100" aria-label="Close menu"><X className="w-6 h-6 text-slate-700" /></button>
        </div>

        {/* Profile */}
        <button onClick={() => go("/m/more")} className="mx-4 mt-2 mb-3 p-3 rounded-2xl bg-gradient-to-br from-blue-50 to-orange-50/60 flex items-center gap-3 text-left">
          <div className="w-14 h-14 rounded-full bg-gradient-to-br from-[#0F5BD7] to-[#0A2E6B] text-white grid place-items-center font-bold text-lg shrink-0">{initials(profile?.full_name)}</div>
          <div className="min-w-0 flex-1">
            <div className="font-bold text-[16px] text-slate-900 truncate">{profile?.full_name || "—"}</div>
            <div className="text-[12px] text-slate-500 truncate">{ROLE[role] || ""}</div>
            <div className="text-[12px] font-semibold text-[#0F5BD7] flex items-center">View Profile <ChevronRight className="w-3.5 h-3.5" /></div>
          </div>
        </button>

        {/* Items */}
        <nav className="flex-1 overflow-y-auto px-3 pb-3">
          <div className="space-y-1">{main.map(Item)}</div>
          <div className="h-px bg-slate-100 my-3 mx-2" />
          <div className="space-y-1">{extra.map(Item)}</div>
          <div className="h-px bg-slate-100 my-3 mx-2" />
          <button type="button" onClick={logout} className="w-full h-12 px-4 rounded-xl flex items-center gap-3.5 text-[15px] font-semibold text-rose-600 active:bg-rose-50">
            <LogOut className="w-5 h-5" />Logout
          </button>
        </nav>
        <div className="px-5 pb-[calc(12px+env(safe-area-inset-bottom))] text-[11px] text-slate-400">Sankalp Group · Interiors | Construction | Homes</div>
      </aside>
    </div>
  );
}
