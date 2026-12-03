import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Activity, Download, LogOut, ChevronRight, Mail, Phone, ShieldCheck, Smartphone, UserCheck, Hammer, ReceiptText, Calculator, FileCheck2 } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { enablePush, disablePush, pushPermission } from "@/mobile/push";
import { BellRing } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Card, Avatar } from "@/mobile/ui";

const ROLE = { admin: "Admin", rm: "Relationship Manager", re: "Relationship Executive" };
export const APP_VERSION = "1.0.0";

const isStandalone = () => window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone === true;

const Row = ({ icon: Icon, tone, label, sub, onClick, danger }) => (
  <button onClick={onClick} className="w-full flex items-center gap-3 px-4 py-3.5 text-left rounded-2xl active:bg-slate-50">
    <span className={`w-10 h-10 rounded-xl grid place-items-center ${tone}`}><Icon className="w-5 h-5" /></span>
    <span className="flex-1 min-w-0">
      <span className={`block text-[15px] font-semibold ${danger ? "text-rose-600" : "text-slate-900"}`}>{label}</span>
      {sub && <span className="block text-[12px] text-slate-500">{sub}</span>}
    </span>
    {!danger && <ChevronRight className="w-5 h-5 text-slate-300" />}
  </button>
);

export default function MMore() {
  const { profile, role, isAdmin, signOut } = useAuth();
  const nav = useNavigate();
  const { can } = usePermissions();
  const modules = [
    ["customers", "Customers", UserCheck, "bg-emerald-50 text-emerald-600", "/m/customers"],
    ["projects", "Projects", Hammer, "bg-violet-50 text-violet-600", "/m/projects"],
    ["receipts", "Receipts", ReceiptText, "bg-blue-50 text-[#0F5BD7]", "/m/receipts"],
    ["estimates", "Estimates", Calculator, "bg-orange-50 text-orange-500", "/m/estimates"],
    ["digital_approvals", "Approvals", FileCheck2, "bg-teal-50 text-teal-600", "/m/approvals"],
  ].filter(([r]) => can(r, "view"));
  const [perm, setPerm] = useState(pushPermission());
  const turnOnPush = async () => {
    try { await enablePush(); setPerm(pushPermission()); toast.success("Notifications are on for this phone"); }
    catch (e) { setPerm(pushPermission()); toast.error(e.message); }
  };
  const [canInstall, setCanInstall] = useState(Boolean(window.__mInstallPrompt));

  useEffect(() => {
    const on = () => setCanInstall(Boolean(window.__mInstallPrompt));
    window.addEventListener("m-install-available", on);
    return () => window.removeEventListener("m-install-available", on);
  }, []);

  const install = async () => {
    const p = window.__mInstallPrompt;
    if (!p) {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      toast.info(ios
        ? "iPhone: tap the Share button (□↑) at the bottom of Safari, then “Add to Home Screen”."
        : "Open Chrome's ⋮ menu and tap “Add to Home screen” / “Install app”.", { duration: 8000 });
      return;
    }
    p.prompt();
    const choice = await p.userChoice.catch(() => null);
    window.__mInstallPrompt = null;
    setCanInstall(false);
    if (choice?.outcome === "accepted") toast.success("Sankalp BMS installed");
  };

  const logout = async () => {
    if (!window.confirm("Sign out of Sankalp BMS?")) return;
    await disablePush();
    await signOut();
    nav("/m/login", { replace: true });
  };

  return (
    <div>
      {/* Same plain header as the other tabs (the gradient header misbehaved in the installed iPhone app). */}
      <div className="bg-white pt-[env(safe-area-inset-top)] shadow-[0_1px_0_#eef2f7]">
        <div className="px-4 pt-3 pb-3 text-[22px] font-bold text-slate-900">More</div>
      </div>
      <div id="m-more-content" className="px-4 pt-4 space-y-4 pb-6">
        <Card className="p-4 flex items-center gap-3.5">
          <Avatar name={profile?.full_name} className="w-14 h-14 text-base" />
          <div className="min-w-0">
            <div className="text-[17px] font-bold text-slate-900 truncate">{profile?.full_name || "—"}</div>
            <div className="text-[13px] text-[#0F5BD7] font-semibold">{ROLE[role] || ""}{profile?.designation ? ` · ${profile.designation}` : ""}</div>
            {profile?.email && <div className="text-[12px] text-slate-500 truncate flex items-center gap-1 mt-0.5"><Mail className="w-3 h-3" />{profile.email}</div>}
            {profile?.phone && <div className="text-[12px] text-slate-500 truncate flex items-center gap-1"><Phone className="w-3 h-3" />{profile.phone}</div>}
          </div>
        </Card>

        {modules.length > 0 && (
          <Card className="p-4">
            <div className="text-[12px] font-bold uppercase tracking-wide text-slate-400 mb-3">Modules</div>
            <div className="grid grid-cols-3 gap-3">
              {modules.map(([k, l, Icon, tone, to]) => (
                <button key={k} onClick={() => nav(to)} className="flex flex-col items-center gap-1.5 py-1 rounded-xl active:bg-slate-50">
                  <span className={`w-14 h-14 rounded-2xl grid place-items-center ${tone}`}><Icon className="w-6 h-6" /></span>
                  <span className="text-[13px] font-medium text-slate-700">{l}</span>
                </button>
              ))}
            </div>
          </Card>
        )}

        {isAdmin && (
          <Card>
            <div className="px-4 pt-3 text-[12px] font-bold uppercase tracking-wide text-slate-400">Admin</div>
            <Row icon={Activity} tone="bg-violet-50 text-violet-600" label="Daily Activity" sub="What each team member did" onClick={() => nav("/m/daily-activity")} />
          </Card>
        )}

        <Card className="divide-y divide-slate-100">
          <Row icon={BellRing} tone={perm === "granted" ? "bg-emerald-50 text-emerald-600" : "bg-orange-50 text-orange-500"}
            label={perm === "granted" ? "Notifications are on" : "Turn on notifications"}
            sub={perm === "granted" ? "Alerts reach this phone even when the app is closed" : perm === "denied" ? (/iphone|ipad|ipod/i.test(navigator.userAgent) ? "Blocked — allow in iPhone Settings → Notifications → Sankalp BMS" : "Blocked — allow in Chrome → Site settings → Notifications") : "Get reminders even when the app is closed"}
            onClick={turnOnPush} />
          {!isStandalone() && (
            <Row icon={canInstall ? Download : Smartphone} tone="bg-blue-50 text-[#0F5BD7]" label="Install app on this phone" sub="Open Sankalp BMS from your home screen" onClick={install} />
          )}
          <Row icon={ShieldCheck} tone="bg-emerald-50 text-emerald-600" label="Password help" sub="Passwords are reset by Admin only" onClick={() => toast.info("Please contact Admin to reset your password.")} />
          <Row icon={LogOut} tone="bg-rose-50 text-rose-600" label="Sign out" danger onClick={logout} />
        </Card>

        <div className="text-center pt-2">
          {/* No faded image here: in the installed iPhone app it stopped the whole page from being drawn. */}
          <div className="text-[13px] font-extrabold text-[#0A2E6B] tracking-tight">SANKALP <span className="text-[#FF8A00]">BMS</span></div>
          <div className="text-[12px] text-slate-400 mt-1">Sankalp BMS · Version {APP_VERSION}</div>
          <div className="text-[11px] text-slate-400">© {new Date().getFullYear()} Sankalp Group</div>
        </div>
      </div>
    </div>
  );
}
