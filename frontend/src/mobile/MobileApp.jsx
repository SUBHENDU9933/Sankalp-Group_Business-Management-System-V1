// Sankalp BMS mobile app — everything under /m. Loaded lazily, so the desktop
// web app's bundle and behaviour are unchanged. Same login, same database rules.
import { useEffect, useState } from "react";
import { Routes, Route, Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import MobileLayout, { MobileAlertsHost } from "@/mobile/MobileLayout";
import MLogin from "@/mobile/pages/MLogin";
import MHome from "@/mobile/pages/MHome";
import MLeads from "@/mobile/pages/MLeads";
import MLeadDetail from "@/mobile/pages/MLeadDetail";
import MLeadForm from "@/mobile/pages/MLeadForm";
import MSchedule from "@/mobile/pages/MSchedule";
import MAlerts from "@/mobile/pages/MAlerts";
import MMore from "@/mobile/pages/MMore";
import MDailyActivity from "@/mobile/pages/MDailyActivity";
import { MCustomers, MCustomerDetail } from "@/mobile/pages/MCustomers";
import { MProjects, MProjectDetail } from "@/mobile/pages/MProjects";
import { MReceipts, MReceiptForm } from "@/mobile/pages/MReceipts";
import MEstimates from "@/mobile/pages/MEstimates";
import MApprovals from "@/mobile/pages/MApprovals";
import { usePermissions } from "@/hooks/usePermissions";
import { Spinner, ScreenErrorBoundary } from "@/mobile/ui";
import "@/mobile/mobile.css";

// Adds the install manifest + app icons only while the mobile app is open,
// so the desktop site never offers "Install app".
const usePwaHead = () => {
  useEffect(() => {
    const added = [];
    const add = (tag, attrs) => {
      const el = document.createElement(tag);
      Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
      el.setAttribute("data-mobile-app", "1");
      document.head.appendChild(el);
      added.push(el);
    };
    add("link", { rel: "manifest", href: "/m-manifest.webmanifest" });
    add("link", { rel: "apple-touch-icon", href: "/m-icons/apple-touch-180.png" });
    add("meta", { name: "mobile-web-app-capable", content: "yes" });
    add("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
    add("meta", { name: "apple-mobile-web-app-title", content: "Sankalp BMS" });
    const theme = document.querySelector('meta[name="theme-color"]');
    const prevTheme = theme?.getAttribute("content");
    theme?.setAttribute("content", "#0F5BD7");
    const prevTitle = document.title;
    document.title = "Sankalp BMS";
    document.body.classList.add("m-body");
    const onInstallable = (e) => {
      e.preventDefault();
      window.__mInstallPrompt = e;
      window.dispatchEvent(new Event("m-install-available"));
    };
    window.addEventListener("beforeinstallprompt", onInstallable);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/m-sw.js", { scope: "/m/" }).catch(() => {});
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstallable);
      added.forEach((el) => el.remove());
      if (theme && prevTheme) theme.setAttribute("content", prevTheme);
      document.title = prevTitle;
      document.body.classList.remove("m-body");
    };
  }, []);
};

// Shows unexpected script errors as a small red bar (helps diagnose phone-only problems).
const useErrorBar = () => {
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    const onErr = (e) => setMsg(String(e?.message || e?.error?.message || "Script error"));
    window.addEventListener("error", onErr);
    return () => window.removeEventListener("error", onErr);
  }, []);
  return [msg, setMsg];
};

const Loading = () => (
  <div className="m-app min-h-screen grid place-items-center bg-[#F3F6FB]">
    <div className="text-center">
      <img src="/m-icons/icon-192.png" alt="Sankalp BMS" className="w-20 h-20 mx-auto mb-4" />
      <Spinner className="mx-auto" />
    </div>
  </div>
);

const RequireAuth = () => {
  const { session, loading } = useAuth();
  if (loading) return <Loading />;
  if (!session) return <Navigate to="/m/login" replace />;
  return <MobileAlertsHost><div className="m-app"><Outlet /></div></MobileAlertsHost>;
};

// Same view permissions as the web app's menu.
const Can = ({ resource, action = "view", children }) => {
  const { profile } = useAuth();
  const { can } = usePermissions();
  if (!profile) return <Loading />;
  if (!can(resource, action)) return <Navigate to="/m/" replace />;
  return children;
};

const AdminOnly = ({ children }) => {
  const { profile, isAdmin } = useAuth();
  if (!profile) return <Loading />;
  if (!isAdmin) return <Navigate to="/m/" replace />;
  return children;
};

export default function MobileApp() {
  usePwaHead();
  const { session, loading } = useAuth();
  const loc = useLocation();
  const [errMsg, setErrMsg] = useErrorBar();
  return (
    <ScreenErrorBoundary resetKey={loc.pathname}>
    {errMsg && (
      <button onClick={() => setErrMsg(null)} className="fixed top-0 inset-x-0 z-[100] bg-rose-600 text-white text-[12px] px-3 py-2 pt-[calc(8px+env(safe-area-inset-top))] text-left">
        ⚠ {errMsg} — tap to hide
      </button>
    )}
    <Routes>
      <Route path="login" element={loading ? <Loading /> : session ? <Navigate to="/m/" replace /> : <MLogin />} />
      <Route element={<RequireAuth />}>
        <Route element={<MobileLayout />}>
          <Route index element={<MHome />} />
          <Route path="leads" element={<MLeads />} />
          <Route path="schedule" element={<MSchedule />} />
          <Route path="alerts" element={<MAlerts />} />
          <Route path="more" element={<MMore />} />
        </Route>
        <Route path="leads/new" element={<MLeadForm />} />
        <Route path="leads/:id" element={<MLeadDetail />} />
        <Route path="leads/:id/edit" element={<MLeadForm />} />
        <Route path="customers" element={<Can resource="customers"><MCustomers /></Can>} />
        <Route path="customers/:id" element={<Can resource="customers"><MCustomerDetail /></Can>} />
        <Route path="projects" element={<Can resource="projects"><MProjects /></Can>} />
        <Route path="projects/:id" element={<Can resource="projects"><MProjectDetail /></Can>} />
        <Route path="receipts" element={<Can resource="receipts"><MReceipts /></Can>} />
        <Route path="receipts/new" element={<Can resource="receipts" action="create"><MReceiptForm /></Can>} />
        <Route path="estimates" element={<Can resource="estimates"><MEstimates /></Can>} />
        <Route path="approvals" element={<Can resource="digital_approvals"><MApprovals /></Can>} />
        <Route path="daily-activity" element={<AdminOnly><MDailyActivity /></AdminOnly>} />
      </Route>
      <Route path="*" element={<Navigate to="/m/" replace />} />
    </Routes>
    </ScreenErrorBoundary>
  );
}
