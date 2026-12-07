// Sankalp HR — the employee phone app, everything under /hr. Loaded lazily (desktop bundle unchanged).
// Home (today's check-in) needs no PIN; Attendance, Pay and Me sit behind the HR PIN.
import { useEffect, useState } from "react";
import { Routes, Route, Navigate, NavLink, Outlet } from "react-router-dom";
import { Home, CalendarCheck2, Wallet, UserRound, Mail, Lock, Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import HrGate from "@/components/hr/HrGate";
import HrHome from "@/hrapp/HrHome";
import { HrMAttendance, HrMPay, HrMMe, HrMPayslip } from "@/hrapp/HrScreens";
import "@/mobile/mobile.css";

const usePwaHead = () => {
  useEffect(() => {
    const added = [];
    const add = (tag, attrs) => { const el = document.createElement(tag); Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v)); el.setAttribute("data-hr-app", "1"); document.head.appendChild(el); added.push(el); };
    add("link", { rel: "manifest", href: "/hr-manifest.webmanifest" });
    add("link", { rel: "apple-touch-icon", href: "/hr-icons/apple-touch-180.png" });
    add("meta", { name: "mobile-web-app-capable", content: "yes" });
    add("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
    add("meta", { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" });
    add("meta", { name: "apple-mobile-web-app-title", content: "Sankalp HR" });
    const theme = document.querySelector('meta[name="theme-color"]');
    const prevTheme = theme?.getAttribute("content");
    theme?.setAttribute("content", "#16213E");
    const prevTitle = document.title;
    document.title = "Sankalp HR";
    document.body.classList.add("m-body");
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/hr-sw.js", { scope: "/hr/" }).catch(() => {});
    return () => { added.forEach((el) => el.remove()); if (theme && prevTheme) theme.setAttribute("content", prevTheme); document.title = prevTitle; document.body.classList.remove("m-body"); };
  }, []);
};

const Splash = () => (
  <div className="m-app min-h-[100dvh] grid place-items-center bg-[#16213E]">
    <Loader2 className="h-7 w-7 animate-spin text-white/60" />
  </div>
);

function HrLogin() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [show, setShow] = useState(false); const [busy, setBusy] = useState(false); const [help, setHelp] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!email || !password) { toast.error("Enter your email and password"); return; }
    setBusy(true);
    try { const { error } = await signIn(email.trim(), password); if (error) throw error; }
    catch (err) { toast.error(err?.message?.includes("Invalid") ? "Wrong email or password" : err?.message || "Sign in failed"); }
    finally { setBusy(false); }
  };
  return (
    <div className="m-app min-h-[100dvh] bg-[#16213E] text-white flex flex-col px-7 pt-[calc(64px+env(safe-area-inset-top))] pb-[calc(28px+env(safe-area-inset-bottom))]">
      <div className="h-12 w-12 rounded-2xl bg-white/[0.08] ring-1 ring-white/10 grid place-items-center font-display text-lg font-bold">S</div>
      <h1 className="mt-8 font-display text-[34px] leading-[1.05] font-bold tracking-tight">Sankalp HR</h1>
      <p className="mt-3 text-[15px] text-white/60">Check in, see your attendance and your pay. Use the same login as the business app.</p>
      <form onSubmit={submit} className="mt-10 space-y-3">
        <label className="relative block"><span className="sr-only">Email</span><Mail className="h-5 w-5 text-white/40 absolute left-4 top-1/2 -translate-y-1/2" />
          <input type="email" inputMode="email" autoComplete="username" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full h-14 pl-12 pr-4 rounded-2xl bg-white/[0.06] ring-1 ring-white/10 text-white placeholder:text-white/35 outline-none focus:ring-white/40" /></label>
        <label className="relative block"><span className="sr-only">Password</span><Lock className="h-5 w-5 text-white/40 absolute left-4 top-1/2 -translate-y-1/2" />
          <input type={show ? "text" : "password"} autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full h-14 pl-12 pr-12 rounded-2xl bg-white/[0.06] ring-1 ring-white/10 text-white placeholder:text-white/35 outline-none focus:ring-white/40" />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 h-9 w-9 grid place-items-center text-white/50" aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button></label>
        <button type="submit" disabled={busy} className="w-full h-14 rounded-2xl bg-white text-[#16213E] text-base font-semibold disabled:opacity-60" data-testid="hr-app-signin">{busy ? "Signing in…" : "Sign in"}</button>
        <button type="button" onClick={() => setHelp((h) => !h)} className="w-full pt-2 text-sm text-white/50">Forgot password?</button>
        {help && <p className="text-sm rounded-xl bg-white/[0.06] px-4 py-3 text-white/70">Only an administrator can reset your password. Ask them for a new one.</p>}
      </form>
      <div className="mt-auto pt-10 text-center text-[11px] text-white/30">© {new Date().getFullYear()} Sankalp Group</div>
    </div>
  );
}

const TABS = [
  { to: "/hr", label: "Today", icon: Home, end: true },
  { to: "/hr/attendance", label: "Attendance", icon: CalendarCheck2 },
  { to: "/hr/pay", label: "Pay", icon: Wallet },
  { to: "/hr/me", label: "Me", icon: UserRound },
];

function TabBar() {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 pb-[env(safe-area-inset-bottom)]" aria-label="HR app">
      <div className="grid grid-cols-4">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} data-testid={`hr-app-tab-${t.label.toLowerCase()}`}
            className={({ isActive }) => cn("flex flex-col items-center gap-1 pt-2.5 pb-2 text-[11px] font-medium", isActive ? "text-[#16213E]" : "text-slate-400")}>
            {({ isActive }) => (<><span className={cn("h-8 w-12 grid place-items-center rounded-full transition-colors", isActive && "bg-[#16213E]/[0.08]")}><t.icon className="h-5 w-5" /></span>{t.label}</>)}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

const Frame = () => (
  <div className="m-app">
    <Outlet />
    <TabBar />
  </div>
);

// PIN-protected screens share one gate, so moving between them keeps the 5-minute window.
const Locked = () => (
  <div data-screen="1" className="bg-[#16213E] pb-[calc(84px+env(safe-area-inset-bottom))]">
    <HrGate homePath="/hr" homeLabel="Back to today"><div className="min-h-[100dvh] bg-[#F3F6FB]"><Outlet /></div></HrGate>
  </div>
);

export default function HrApp() {
  usePwaHead();
  const { session, loading } = useAuth();
  if (loading) return <Splash />;
  return (
    <Routes>
      <Route path="login" element={session ? <Navigate to="/hr" replace /> : <HrLogin />} />
      <Route element={session ? <Frame /> : <Navigate to="/hr/login" replace />}>
        <Route index element={<HrHome />} />
        <Route element={<Locked />}>
          <Route path="attendance" element={<HrMAttendance />} />
          <Route path="pay" element={<HrMPay />} />
          <Route path="payslip/:id" element={<HrMPayslip />} />
          <Route path="me" element={<HrMMe />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/hr" replace />} />
    </Routes>
  );
}
