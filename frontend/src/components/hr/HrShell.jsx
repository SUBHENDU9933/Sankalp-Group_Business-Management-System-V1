import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { Lock } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import HrGate, { useHrUnlock } from "@/components/hr/HrGate";

const TABS = [
  { to: "/people", label: "My HR", end: true },
  { to: "/people/attendance", label: "Attendance" },
  { to: "/people/leave", label: "Leave" },
  { to: "/people/payroll", label: "Payroll" },
  { to: "/people/khata", label: "Khata" },
];
const ADMIN_TABS = [
  { to: "/people/employees", label: "Employees" },
  { to: "/people/recruitment", label: "Recruitment" },
  { to: "/people/access-log", label: "Salary view log" },
  { to: "/people/settings", label: "Office & attendance" },
];

function UnlockRing() {
  const { expiresAt, lock } = useHrUnlock();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = Math.max(0, expiresAt - now);
  const frac = Math.min(1, left / (5 * 60 * 1000));
  const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
  const r = 13, c = 2 * Math.PI * r;
  const low = left < 60000;
  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-2.5" title="HR stays open while you're active here" data-testid="hr-unlock-timer">
        <svg width="32" height="32" viewBox="0 0 32 32" className="-rotate-90" aria-hidden>
          <circle cx="16" cy="16" r={r} fill="none" strokeWidth="3" className="stroke-slate-200 dark:stroke-slate-700" />
          <circle cx="16" cy="16" r={r} fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - frac)}
            className={cn("transition-[stroke-dashoffset] duration-1000 ease-linear", low ? "stroke-amber-500" : "stroke-[#16213E] dark:stroke-blue-400")} />
        </svg>
        <div className="leading-tight">
          <div className={cn("text-sm font-semibold tabular-nums", low ? "text-amber-600" : "text-slate-900 dark:text-slate-100")}>{m}:{String(s).padStart(2, "0")}</div>
          <div className="text-[11px] text-slate-500">until HR locks</div>
        </div>
      </div>
      <button onClick={lock} className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors" data-testid="hr-lock-now"><Lock className="h-3.5 w-3.5" /> Lock</button>
    </div>
  );
}

function Shell() {
  const { isAdmin } = useAuth();
  const tabs = isAdmin ? [...TABS, ...ADMIN_TABS] : TABS;
  return (
    <div>
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 md:px-10 pt-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 className="font-display text-3xl md:text-[2.1rem] font-bold tracking-tight text-slate-900 dark:text-slate-100">People &amp; HR</h1>
          <UnlockRing />
        </div>
        <nav className="mt-6 -mb-px flex gap-6 overflow-x-auto" aria-label="HR sections">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} data-testid={`hr-tab-${t.label.toLowerCase().replace(/\s+/g, "-")}`}
              className={({ isActive }) => cn("whitespace-nowrap border-b-2 pb-3 text-sm font-medium transition-colors",
                isActive ? "border-[#16213E] text-slate-900 dark:border-blue-400 dark:text-slate-100" : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200")}>
              {t.label}
            </NavLink>
          ))}
        </nav>
      </div>
      <div className="px-6 md:px-10 py-8"><Outlet /></div>
    </div>
  );
}

export default function HrShell() {
  return <HrGate><Shell /></HrGate>;
}
