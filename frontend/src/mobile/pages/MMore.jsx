// More tab — redesigned from scratch (v1.1.0).
// The installed iPhone app stopped drawing the old More page about a second after it opened
// (content was in the page, visible, with no errors — a WebKit drawing fault). This version
// uses its own fixed, scrollable panel and plain list rows (borders, no shadows, no
// animations, no images), which takes a different drawing path in iPhone Safari.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  CalendarOff,
  Activity, Download, LogOut, ChevronRight, Mail, Phone, ShieldCheck, Smartphone,
  UserCheck, Hammer, ReceiptText, Calculator, FileCheck2, BellRing,
} from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { enablePush, disablePush, pushPermission } from "@/mobile/push";
import { useAuth } from "@/contexts/AuthContext";
import { MenuButton } from "@/mobile/MobileLayout";

const ROLE = { admin: "Admin", rm: "Relationship Manager", re: "Relationship Executive" };
export const APP_VERSION = "1.1.2";

const isStandalone = () => window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const initials = (name) => String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

const Group = ({ title, children }) => (
  <div style={{ marginTop: 20 }}>
    {title && <div style={{ padding: "0 20px 8px", fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "#94a3b8" }}>{title}</div>}
    <div style={{ margin: "0 16px", background: "#fff", borderRadius: 16, border: "1px solid #e8edf5" }}>{children}</div>
  </div>
);

const Item = ({ icon: Icon, color, bg, label, sub, onClick, last, danger }) => (
  <button type="button" onClick={onClick}
    style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "13px 14px", background: "transparent", border: 0, borderBottom: last ? 0 : "1px solid #eef2f7", textAlign: "left", color: "inherit" }}>
    <span style={{ width: 38, height: 38, borderRadius: 11, background: bg, color, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <Icon size={20} />
    </span>
    <span style={{ flex: 1, minWidth: 0 }}>
      <span style={{ display: "block", fontSize: 15, fontWeight: 600, color: danger ? "#e11d48" : "#0f172a" }}>{label}</span>
      {sub && <span style={{ display: "block", fontSize: 12, color: "#64748b", marginTop: 1 }}>{sub}</span>}
    </span>
    {!danger && <ChevronRight size={18} color="#cbd5e1" />}
  </button>
);

export default function MMore() {
  const { profile, role, isAdmin, signOut } = useAuth();
  const nav = useNavigate();
  const { can } = usePermissions();
  const [perm, setPerm] = useState(pushPermission());
  const [canInstall, setCanInstall] = useState(Boolean(window.__mInstallPrompt));

  useEffect(() => {
    const on = () => setCanInstall(Boolean(window.__mInstallPrompt));
    window.addEventListener("m-install-available", on);
    return () => window.removeEventListener("m-install-available", on);
  }, []);

  const modules = [
    ["customers", "Customers", UserCheck, "#059669", "#ecfdf5", "/m/customers"],
    ["projects", "Projects", Hammer, "#7c3aed", "#f5f3ff", "/m/projects"],
    ["receipts", "Receipts", ReceiptText, "#0F5BD7", "#eff6ff", "/m/receipts"],
    ["estimates", "Estimates", Calculator, "#f97316", "#fff7ed", "/m/estimates"],
    ["digital_approvals", "Digital Approvals", FileCheck2, "#0d9488", "#f0fdfa", "/m/approvals"],
  ].filter(([r]) => can(r, "view"));

  const turnOnPush = async () => {
    try { await enablePush(); toast.success("Notifications are on for this phone"); }
    catch (e) { toast.error(e.message); }
    setPerm(pushPermission());
  };
  const install = async () => {
    const p = window.__mInstallPrompt;
    if (!p) {
      toast.info(isIOS()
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

  const notifSub = perm === "granted"
    ? "Alerts reach this phone even when the app is closed"
    : perm === "denied"
      ? (isIOS() ? "Blocked — allow in iPhone Settings → Notifications → Sankalp BMS" : "Blocked — allow in Chrome → Site settings → Notifications")
      : perm === "unsupported" ? "Install the app on this phone first" : "Get reminders even when the app is closed";

  return (
    // Own fixed scroll panel between the top of the screen and the bottom tab bar.
    <div id="m-more-content"
      style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: "calc(69px + env(safe-area-inset-bottom))", overflowY: "auto", WebkitOverflowScrolling: "touch", background: "#F3F6FB", zIndex: 1 }}>
      <div style={{ background: "#fff", borderBottom: "1px solid #eef2f7", paddingTop: "env(safe-area-inset-top)" }}>
        <div style={{ padding: "12px 12px", display: "flex", alignItems: "center", gap: 4 }}><MenuButton /><span style={{ fontSize: 22, fontWeight: 700, color: "#0f172a" }}>More</span></div>
      </div>

      {/* Profile */}
      <div style={{ margin: "16px 16px 0", background: "#fff", borderRadius: 16, border: "1px solid #e8edf5", padding: 16, display: "flex", alignItems: "center", gap: 14 }}>
        <div style={{ width: 54, height: 54, borderRadius: 27, background: "#0F5BD7", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 18, flexShrink: 0 }}>
          {initials(profile?.full_name)}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{profile?.full_name || "—"}</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "#0F5BD7" }}>{ROLE[role] || ""}{profile?.designation ? ` · ${profile.designation}` : ""}</div>
          {profile?.email && <div style={{ fontSize: 12, color: "#64748b", display: "flex", alignItems: "center", gap: 4, marginTop: 2 }}><Mail size={12} />{profile.email}</div>}
          {profile?.phone && <div style={{ fontSize: 12, color: "#64748b", display: "flex", alignItems: "center", gap: 4 }}><Phone size={12} />{profile.phone}</div>}
        </div>
      </div>

      {modules.length > 0 && (
        <Group title="Modules">
          {modules.map(([k, label, Icon, color, bg, to], i) => (
            <Item key={k} icon={Icon} color={color} bg={bg} label={label} onClick={() => nav(to)} last={i === modules.length - 1} />
          ))}
        </Group>
      )}

      <Group title={isAdmin ? "Admin" : "My work"}>
        <Item icon={Activity} color="#7c3aed" bg="#f5f3ff" label={isAdmin ? "Daily Activity" : "My Daily Activity"} sub={isAdmin ? "What each team member did" : "Your calls, follow-ups and notes"} onClick={() => nav("/m/daily-activity")} last={!(isAdmin || role === "rm")} />
        {(isAdmin || role === "rm") && <Item icon={CalendarOff} color="#0F5BD7" bg="#eff6ff" label="Leave requests" sub="Approve or decline team leave" onClick={() => nav("/m/leave")} last />}
      </Group>

      <Group title="This phone">
        <Item icon={BellRing} color={perm === "granted" ? "#059669" : "#f97316"} bg={perm === "granted" ? "#ecfdf5" : "#fff7ed"}
          label={perm === "granted" ? "Notifications are on" : "Turn on notifications"} sub={notifSub} onClick={turnOnPush} last={isStandalone()} />
        {!isStandalone() && (
          <Item icon={canInstall ? Download : Smartphone} color="#0F5BD7" bg="#eff6ff" label="Install app on this phone" sub="Open Sankalp BMS from your home screen" onClick={install} last />
        )}
      </Group>

      <Group title="Account">
        <Item icon={ShieldCheck} color="#059669" bg="#ecfdf5" label="Password help" sub="Passwords are reset by Admin only" onClick={() => toast.info("Please contact Admin to reset your password.")} />
        <Item icon={LogOut} color="#e11d48" bg="#fff1f2" label="Sign out" danger onClick={logout} last />
      </Group>

      <div style={{ textAlign: "center", padding: "24px 16px 32px" }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: "#0A2E6B" }}>SANKALP <span style={{ color: "#FF8A00" }}>BMS</span></div>
        <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4 }}>Version {APP_VERSION}</div>
        <div style={{ fontSize: 11, color: "#94a3b8" }}>© {new Date().getFullYear()} Sankalp Group</div>
      </div>
    </div>
  );
}
