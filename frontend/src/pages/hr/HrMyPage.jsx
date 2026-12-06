import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Camera, MapPin, Landmark, Wallet, CalendarDays } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { STATUS, STATUS_ORDER, StatusChip, Panel, Loading, Empty, monthName, useSelfie } from "@/components/hr/hrUi";
import { titleCase } from "@/pages/hr/HrAttendancePage";
import { myEmployee, myCheckInToday, liveSalary, getCompensation, getBankDetails, attendanceRange, payrollHistory, monthRange, istNow, todayIST, inr, timeIST } from "@/services/hrService";

export default function HrMyPage() {
  const { profile } = useAuth();
  const now = istNow(); const y = now.getFullYear(); const m = now.getMonth() + 1;
  const [d, setD] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const emp = await myEmployee(profile.id);
        if (!emp) { if (alive) setD({ emp: null }); return; }
        const r = monthRange(y, m);
        const [today, salary, comp, bank, att, slips] = await Promise.all([
          myCheckInToday(), liveSalary(emp.id, y, m), getCompensation(emp.id), getBankDetails(emp.id), attendanceRange(r.from, r.to, emp.id), payrollHistory(emp.id),
        ]);
        if (alive) setD({ emp, today, salary, comp: comp[0], bank, att, slips, days: r.days, from: r.from });
      } catch (e) { toast.error(e.message); if (alive) setD({ emp: null, error: e.message }); }
    })();
    return () => { alive = false; };
  }, [profile.id, y, m]);

  const todaySelfie = useSelfie(d?.today || null);
  if (!d) return <Loading />;
  if (!d.emp) return <Empty>{d.error || "You don't have an HR record yet. Ask an administrator to add you under Employees."}</Empty>;
  const { emp, today, salary, comp, bank, att, slips } = d;
  const counts = STATUS_ORDER.reduce((a, s) => ({ ...a, [s]: att.filter((r) => r.status === s).length }), {});
  const selfie = todaySelfie;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
      <div className="space-y-6 min-w-0">
        {/* this month's pay, so far */}
        <section className="rounded-xl bg-[#16213E] text-white p-6 md:p-7" data-testid="hr-my-pay">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-sm text-white/60">Earned in {monthName(m)} so far</div>
              <div className="mt-1 font-display text-4xl md:text-5xl font-bold tracking-tight tabular-nums">{inr(salary?.net_live)}</div>
              <div className="mt-2 text-sm text-white/60">Counted up to today. The final figure is set when payroll is generated.</div>
            </div>
            <Wallet className="h-6 w-6 text-white/40" aria-hidden />
          </div>
          <dl className="mt-7 grid grid-cols-2 md:grid-cols-4 gap-5 border-t border-white/10 pt-5 text-sm">
            <div><dt className="text-white/50">Paid days</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{Number(salary?.present_days || 0) + 0.5 * Number(salary?.half_days || 0)}</dd></div>
            <div><dt className="text-white/50">Paid leave used</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{Number(salary?.paid_leave_used || 0)} <span className="text-white/40 text-sm font-normal">of {comp?.paid_leaves_per_month ?? 4}</span></dd></div>
            <div><dt className="text-white/50">Already paid</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{inr(salary?.paid_amount)}</dd></div>
            <div><dt className="text-white/50">Still to pay</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{inr(salary?.outstanding)}</dd></div>
          </dl>
        </section>

        <Panel title={`${monthName(m)} attendance`} action={<Link to="/people/attendance" className="text-sm font-medium text-blue-700 dark:text-blue-400 hover:underline">Full view</Link>}>
          <MiniMonth att={att} days={d.days} from={d.from} />
          <div className="mt-5 flex flex-wrap gap-2">
            {STATUS_ORDER.map((s) => <span key={s} className={cn("inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset", STATUS[s].chip)}>{STATUS[s].label}<span className="tabular-nums font-semibold">{counts[s]}</span></span>)}
          </div>
        </Panel>

        <Panel title="Payslips" bodyClass="p-0">
          {slips.length === 0 ? <Empty>No payslips yet.</Empty> : (
            <table className="w-full text-sm">
              <thead><tr className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800"><th className="px-5 py-2.5 text-left font-medium">Month</th><th className="px-3 py-2.5 text-right font-medium">Paid days</th><th className="px-3 py-2.5 text-right font-medium">Base</th><th className="px-3 py-2.5 text-right font-medium">Extras</th><th className="px-3 py-2.5 text-right font-medium">Deductions</th><th className="px-5 py-2.5 text-right font-medium">Net</th></tr></thead>
              <tbody>{slips.map((p) => (
                <tr key={p.id} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                  <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{monthName(p.month)} {p.year}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{Number(p.present_days) + 0.5 * Number(p.half_days || 0)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(p.base_salary)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(Number(p.incentive) + Number(p.bonus) + Number(p.overtime))}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(p.deductions)}</td>
                  <td className="px-5 py-3 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">{inr(p.net_salary)}</td>
                </tr>))}</tbody>
            </table>)}
        </Panel>
      </div>

      <div className="space-y-6 min-w-0">
        <Panel title="Today">
          {today ? (
            <div className="flex gap-4" data-testid="hr-my-today">
              {selfie ? <img src={selfie} alt="Your check-in selfie" className="h-20 w-20 rounded-xl object-cover ring-1 ring-slate-200 dark:ring-slate-700" /> : <div className="h-20 w-20 rounded-xl bg-slate-50 dark:bg-slate-800 grid place-items-center"><Camera className="h-5 w-5 text-slate-300" /></div>}
              <div className="space-y-1.5 text-sm">
                <StatusChip status={today.status} />
                <div className="text-slate-900 dark:text-slate-100 font-semibold tabular-nums">Checked in at {timeIST(today.check_in_at)}</div>
                {today.location_label && <div className="text-slate-500 inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{today.location_label}</div>}
              </div>
            </div>
          ) : <p className="text-sm text-slate-500">You haven't checked in today. Check-in is done from the employee app on your phone.</p>}
        </Panel>

        <Panel title="Pay details">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
            <dt className="text-slate-500">Salary</dt><dd className="text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100">{comp ? (comp.salary_type === "daily" ? `${inr(comp.daily_rate)} a day` : `${inr(comp.monthly_salary)} a month`) : "—"}</dd>
            <dt className="text-slate-500">Paid leave</dt><dd className="text-right text-slate-900 dark:text-slate-100">{comp?.paid_leaves_per_month ?? 4} days a month</dd>
            <dt className="text-slate-500 inline-flex items-center gap-1.5"><Landmark className="h-3.5 w-3.5" />Bank</dt>
            <dd className="text-right text-slate-900 dark:text-slate-100">{bank?.account_number ? <>{bank.bank_name || "Account"} ••••{String(bank.account_number).slice(-4)}<div className="text-xs text-slate-400">{bank.ifsc}</div></> : "Not added"}</dd>
          </dl>
          <p className="mt-4 text-xs text-slate-400">Something wrong here? Tell an administrator — only they can change pay or bank details.</p>
        </Panel>

        <Panel title="Profile">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
            <dt className="text-slate-500">Name</dt><dd className="text-right text-slate-900 dark:text-slate-100">{titleCase(emp.full_name)}</dd>
            <dt className="text-slate-500">Role</dt><dd className="text-right text-slate-900 dark:text-slate-100">{titleCase(emp.designation) || "—"}</dd>
            <dt className="text-slate-500">Employee code</dt><dd className="text-right text-slate-900 dark:text-slate-100 tabular-nums">{emp.employee_code || "—"}</dd>
            <dt className="text-slate-500 inline-flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" />Joined</dt><dd className="text-right text-slate-900 dark:text-slate-100">{emp.joining_date ? new Date(`${emp.joining_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"}</dd>
          </dl>
        </Panel>
      </div>
    </div>
  );
}

function MiniMonth({ att, days, from }) {
  const first = new Date(`${from}T00:00:00`).getDay();
  const map = new Map(att.map((r) => [r.date, r]));
  const today = todayIST();
  return (
    <div className="grid grid-cols-7 gap-1.5 max-w-md" data-testid="hr-mini-month">
      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((w) => <div key={w} className="text-center text-[11px] text-slate-400 pb-1">{w}</div>)}
      {Array.from({ length: first }).map((_, i) => <div key={`b${i}`} />)}
      {Array.from({ length: days }, (_, i) => {
        const date = `${from.slice(0, 8)}${String(i + 1).padStart(2, "0")}`; const r = map.get(date);
        return <div key={date} title={r ? STATUS[r.status]?.label : ""}
          className={cn("aspect-square rounded-lg grid place-items-center text-xs tabular-nums",
            r ? cn(STATUS[r.status]?.cell, "text-white font-semibold") : date > today ? "text-slate-300 dark:text-slate-600" : "text-slate-500 ring-1 ring-inset ring-slate-200 dark:ring-slate-700",
            date === today && "ring-2 ring-[#16213E] dark:ring-blue-400 ring-offset-1 dark:ring-offset-slate-900")}>{i + 1}</div>;
      })}
    </div>
  );
}
