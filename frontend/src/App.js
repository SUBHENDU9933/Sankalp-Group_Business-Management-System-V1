import "@/App.css";
import { useEffect, Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate, Outlet } from "react-router-dom";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { Toaster } from "@/components/ui/sonner";
import { unlockAudioOnFirstInteraction } from "@/utils/chime";
import PermissionRoute from "@/components/auth/PermissionRoute";
import LoginPage from "@/pages/LoginPage";
import DashboardLayout from "@/components/layout/DashboardLayout";
import DashboardPage from "@/pages/DashboardPage";
import LeadsPage from "@/pages/LeadsPage";
import SchedulePage from "@/pages/SchedulePage";
import FieldVisitsPage from "@/pages/FieldVisitsPage";
import LeadSegmentPage from "@/pages/LeadSegmentPage";
import CustomersPage from "@/pages/CustomersPage";
import CustomerDetailPage from "@/pages/CustomerDetailPage";
import ReceiptsPage from "@/pages/ReceiptsPage";
import ReceiptPrintPage from "@/pages/ReceiptPrintPage";
import ProjectsPage from "@/pages/ProjectsPage";
import ProjectDetailPage from "@/pages/ProjectDetailPage";
import VendorsPage from "@/pages/VendorsPage";
import VerifyReceiptPage from "@/pages/VerifyReceiptPage";
import TeamPage from "@/pages/TeamPage";
import EstimatesPage from "@/pages/EstimatesPage";
import ProfileSettingsPage from "@/pages/ProfileSettingsPage";
import AdminCalendarSettingsPage from "@/pages/AdminCalendarSettingsPage";
import VendorDetailPage from "@/pages/VendorDetailPage";
import TrashPage from "@/pages/TrashPage";
import AuditLogPage from "@/pages/AuditLogPage";
import DailyActivityPage from "@/pages/DailyActivityPage";
import DigitalApprovalsPage from "@/pages/DigitalApprovalsPage";
import PublicApprovePage from "@/pages/PublicApprovePage";
import AgreementPrintPage from "@/pages/AgreementPrintPage";
import AgreementsPage from "@/pages/AgreementsPage";
import AgreementEditorPage from "@/pages/AgreementEditorPage";
import AgreementTemplatesPage from "@/pages/AgreementTemplatesPage";
import PublicSignAgreementPage from "@/pages/PublicSignAgreementPage";
import AdminNotifyPage from "@/pages/AdminNotifyPage";
const ReportsPage = lazy(() => import("@/pages/ReportsPage"));
const HrShell = lazy(() => import("@/components/hr/HrShell"));
const HrMyPage = lazy(() => import("@/pages/hr/HrMyPage"));
const HrAttendancePage = lazy(() => import("@/pages/hr/HrAttendancePage"));
const HrPayrollPage = lazy(() => import("@/pages/hr/HrPayrollPage"));
const HrKhataPage = lazy(() => import("@/pages/hr/HrKhataPage"));
const HrRecruitmentPage = lazy(() => import("@/pages/hr/HrRecruitmentPage"));
const CareersApply = lazy(() => import("@/careers/Apply"));
const CareersStatus = lazy(() => import("@/careers/PublicStatus"));
const HrLeavePage = lazy(() => import("@/pages/hr/HrLeavePage"));
const HrPayslipPage = lazy(() => import("@/pages/hr/HrPayslipPage"));
const HrEmployeesPage = lazy(() => import("@/pages/hr/HrEmployeesPage"));
const HrAccessLogPage = lazy(() => import("@/pages/hr/HrAccessLogPage"));
const HrSettingsPage = lazy(() => import("@/pages/hr/HrSettingsPage"));
const hrFallback = <div className="p-16 text-center text-slate-400">Loading…</div>;
// Mobile app (/m) — loaded only when someone opens /m, so the desktop app is unaffected.
const MobileApp = lazy(() => import("@/mobile/MobileApp"));
// Employee phone app (/hr) — check-in, attendance, pay. Loaded only when /hr is opened.
const HrApp = lazy(() => import("@/hrapp/HrApp"));

const ProtectedRoute = () => {
  const { session, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center bg-stone-100"><div className="label-uppercase animate-pulse" data-testid="auth-loading">Loading…</div></div>;
  if (!session) return <Navigate to="/login" replace />;
  return <Outlet />;
};

const PublicOnly = () => {
  const { session, loading } = useAuth();
  if (loading) return null;
  if (session) return <Navigate to="/" replace />;
  return <Outlet />;
};

const AdminOnly = ({ children }) => {
  const { profile, isAdmin, loading } = useAuth();
  if (loading) return null;
  if (!profile) return <div className="min-h-screen flex items-center justify-center bg-stone-100"><div className="label-uppercase animate-pulse">Loading…</div></div>;
  if (!isAdmin) return <Navigate to="/" replace />;
  return children;
};

const SuperAdminOnly = ({ children }) => {
  const { profile, loading } = useAuth();
  if (loading) return null;
  if (!profile) return <div className="min-h-screen flex items-center justify-center bg-stone-100"><div className="label-uppercase animate-pulse">Loading…</div></div>;
  if (profile.email !== "info.subhendu@gmail.com") return <Navigate to="/" replace />;
  return children;
};

function App() {
  useEffect(() => { unlockAudioOnFirstInteraction(); }, []);
  return (
    <div className="App">
      <ThemeProvider><AuthProvider><BrowserRouter><Routes>
        <Route path="/verify/:uid" element={<VerifyReceiptPage />} />
        <Route path="/approve/:token" element={<PublicApprovePage />} />
        <Route path="/approve-app/:token" element={<PublicApprovePage />} />
        <Route path="/sign/:token" element={<PublicSignAgreementPage />} />
        <Route path="/careers" element={<Suspense fallback={<div className="min-h-screen bg-[#F3F6FC]" />}><CareersApply /></Suspense>} />
        <Route path="/careers/status" element={<Suspense fallback={<div className="min-h-screen bg-[#F3F6FC]" />}><CareersStatus /></Suspense>} />
        <Route path="/careers/:code" element={<Suspense fallback={<div className="min-h-screen bg-[#F3F6FC]" />}><CareersApply /></Suspense>} />
        <Route path="/apply" element={<Suspense fallback={<div className="min-h-screen bg-[#F3F6FC]" />}><CareersApply /></Suspense>} />
        <Route path="/status" element={<Suspense fallback={<div className="min-h-screen bg-[#F3F6FC]" />}><CareersStatus /></Suspense>} />
        <Route path="/hr/*" element={<Suspense fallback={<div className="min-h-screen bg-[#16213E]" />}><HrApp /></Suspense>} />
        <Route path="/m/*" element={<Suspense fallback={<div className="min-h-screen bg-[#F3F6FB]" />}><MobileApp /></Suspense>} />
        <Route element={<PublicOnly />}><Route path="/login" element={<LoginPage />} /></Route>
        <Route element={<ProtectedRoute />}>
          <Route element={<PermissionRoute resource="receipts" />}><Route path="/receipts/:id/print" element={<ReceiptPrintPage />} /></Route>
          <Route element={<PermissionRoute resource="agreements" />}><Route path="/agreements/:id/print" element={<AgreementPrintPage />} /></Route>
          <Route element={<DashboardLayout />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/profile" element={<ProfileSettingsPage />} />
            <Route element={<PermissionRoute resource="leads" />}>
              <Route path="/leads" element={<LeadsPage />} />
              <Route path="/leads/unassigned" element={<LeadSegmentPage segment="unassigned" />} />
              <Route path="/leads/lost" element={<LeadSegmentPage segment="lost" />} />
              <Route path="/leads/legacy" element={<LeadsPage />} />
            </Route>
            <Route element={<PermissionRoute resource="schedule" />}><Route path="/schedule" element={<SchedulePage />} /><Route path="/field-visits" element={<FieldVisitsPage />} /></Route>
            <Route element={<PermissionRoute resource="customers" />}><Route path="/customers" element={<CustomersPage />} /><Route path="/customers/:id" element={<CustomerDetailPage />} /></Route>
            <Route element={<PermissionRoute resource="estimates" />}><Route path="/estimates" element={<EstimatesPage />} /><Route path="/estimate-v2" element={<Navigate to="/estimator-v2.html" replace />} /></Route>
            <Route element={<PermissionRoute resource="receipts" />}><Route path="/receipts" element={<ReceiptsPage />} /></Route>
            <Route element={<PermissionRoute resource="projects" />}><Route path="/projects" element={<ProjectsPage />} /><Route path="/projects/:id" element={<ProjectDetailPage />} /></Route>
            <Route element={<PermissionRoute resource="vendors" />}><Route path="/vendors" element={<VendorsPage />} /><Route path="/vendors/:id" element={<VendorDetailPage />} /></Route>
            <Route element={<PermissionRoute resource="digital_approvals" />}><Route path="/digital-approvals" element={<DigitalApprovalsPage />} /></Route>
            <Route element={<PermissionRoute resource="agreements" />}><Route path="/agreements" element={<AgreementsPage />} /><Route path="/agreements/:id/edit" element={<PermissionRoute resource="agreements" action="edit"><AgreementEditorPage /></PermissionRoute>} /></Route>
            <Route path="/agreements/new" element={<PermissionRoute resource="agreements" action="create"><AgreementEditorPage /></PermissionRoute>} />
            <Route path="/team" element={<AdminOnly><TeamPage /></AdminOnly>} />
            <Route path="/approvals" element={<Navigate to="/trash?view=requests" replace />} />
            <Route path="/agreement-templates" element={<AdminOnly><AgreementTemplatesPage /></AdminOnly>} />
            <Route path="/daily-activity" element={<DailyActivityPage />} />
            <Route path="/audit-log" element={<AdminOnly><AuditLogPage /></AdminOnly>} />
            <Route path="/admin-notify" element={<SuperAdminOnly><AdminNotifyPage /></SuperAdminOnly>} />
            <Route path="/admin/calendar-settings" element={<AdminOnly><AdminCalendarSettingsPage /></AdminOnly>} />
            <Route path="/reports" element={<PermissionRoute resource="reports"><Suspense fallback={<div className="p-16 text-center text-slate-400">Loading Reports…</div>}><ReportsPage /></Suspense></PermissionRoute>} />
            <Route path="/trash" element={<AdminOnly><TrashPage /></AdminOnly>} />
            <Route path="/people" element={<Suspense fallback={hrFallback}><HrShell /></Suspense>}>
              <Route index element={<HrMyPage />} />
              <Route path="attendance" element={<HrAttendancePage />} />
              <Route path="payroll" element={<HrPayrollPage />} />
              <Route path="khata" element={<HrKhataPage />} />
              <Route path="leave" element={<HrLeavePage />} />
              <Route path="payslip/:id" element={<HrPayslipPage />} />
              <Route path="employees" element={<AdminOnly><HrEmployeesPage /></AdminOnly>} />
              <Route path="recruitment" element={<AdminOnly><HrRecruitmentPage /></AdminOnly>} />
              <Route path="access-log" element={<AdminOnly><HrAccessLogPage /></AdminOnly>} />
              <Route path="settings" element={<AdminOnly><HrSettingsPage /></AdminOnly>} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes></BrowserRouter><Toaster position="bottom-right" duration={2200} /></AuthProvider></ThemeProvider>
    </div>
  );
}

export default App;
