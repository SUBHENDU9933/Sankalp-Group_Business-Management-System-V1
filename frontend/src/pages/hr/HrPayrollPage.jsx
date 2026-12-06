import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Eye } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { MonthPicker, Panel, Figure, Loading, Empty, monthName } from "@/components/hr/hrUi";
import { titleCase } from "@/pages/hr/HrAttendancePage";
import { listEmployees, liveSalary, livePayrollTotal, payrollHistory, myEmployee, istNow, inr } from "@/services/hrService";

export default function HrPayrollPage() {
  const { isAdmin, profile } = useAuth();
  const now = istNow();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true; setData(null);
    (async () => {
      try {
        if (isAdmin) {
          const emps = (await listEmployees()).filter((e) => e.status === "active");
          const [total, lines, history] = await Promise.all([
            livePayrollTotal(ym.y, ym.m),
            Promise.all(emps.map(async (e) => ({ e, s: await liveSalary(e.id, ym.y, ym.m) }))),
            payrollHistory(),
          ]);
          if (alive) setData({ total, lines, history, emps: await listEmployees() });
        } else {
          const me = await myEmployee(profile.id);
          if (!me) { if (alive) setData({ none: true }); return; }
          const [s, history] = await Promise.all([liveSalary(me.id, ym.y, ym.m), payrollHistory(me.id)]);
          if (alive) setData({ lines: [{ e: me, s }], history, emps: [me] });
        }
      } catch (e) { toast.error(e.message); if (alive) setData({ none: true }); }
    })();
    return () => { alive = false; };
  }, [isAdmin, profile.id, ym.y, ym.m]);

  const nameOf = (id) => titleCase(data?.emps?.find((e) => e.id === id)?.full_name || "—");
  const monthHistory = (data?.history || []).filter((p) => p.year === ym.y && p.month === ym.m);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">{isAdmin ? "Payroll" : "My pay"}</h2>
          <p className="text-sm text-slate-500 mt-0.5 inline-flex items-center gap-1.5"><Eye className="h-3.5 w-3.5" />{isAdmin ? "Opening this page is recorded in the salary view log." : "Only you and an administrator can see this."}</p>
        </div>
        <MonthPicker year={ym.y} month={ym.m} onChange={(y, m) => setYm({ y, m })} maxYear={now.getFullYear()} maxMonth={now.getMonth() + 1} />
      </div>

      {!data ? <Loading /> : data.none ? <Empty>No HR record found for you yet.</Empty> : (<>
        {isAdmin && data.total && (
          <Panel>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6" data-testid="hr-payroll-totals">
              <Figure label={`Earned in ${monthName(ym.m)}`} value={inr(data.total.total_net)} sub={`${data.total.employee_count} active people`} />
              <Figure label="Advances" value={inr(data.total.total_advance)} />
              <Figure label="Paid out" value={inr(data.total.total_paid)} tone="text-emerald-700 dark:text-emerald-400" />
              <Figure label="Still to pay" value={inr(data.total.total_outstanding)} tone={Number(data.total.total_outstanding) > 0 ? "text-amber-600" : undefined} />
            </div>
          </Panel>
        )}

        <Panel title={`${monthName(ym.m)} ${ym.y} — as of today`} bodyClass="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="hr-payroll-table">
              <thead><tr className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
                <th className="px-5 py-2.5 text-left font-medium">Person</th><th className="px-3 py-2.5 text-right font-medium">Paid days</th><th className="px-3 py-2.5 text-right font-medium">Absent</th>
                <th className="px-3 py-2.5 text-right font-medium">Earned</th><th className="px-3 py-2.5 text-right font-medium">Advance</th><th className="px-3 py-2.5 text-right font-medium">Paid</th><th className="px-5 py-2.5 text-right font-medium">Still to pay</th></tr></thead>
              <tbody>{data.lines.map(({ e, s }) => (
                <tr key={e.id} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                  <td className="px-5 py-3"><div className="font-medium text-slate-900 dark:text-slate-100">{titleCase(e.full_name)}</div><div className="text-xs text-slate-400">{titleCase(e.designation)}</div></td>
                  <td className="px-3 py-3 text-right tabular-nums">{s ? Number(s.present_days) + 0.5 * Number(s.half_days) : "—"}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{s ? Number(s.absent_days) : "—"}</td>
                  <td className="px-3 py-3 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">{inr(s?.net_live)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(s?.advance)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(s?.paid_amount)}</td>
                  <td className="px-5 py-3 text-right tabular-nums">{s && Number(s.outstanding) > 0 ? <span className="text-amber-600 font-medium">{inr(s.outstanding)}</span> : inr(s?.outstanding)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Generated payroll" bodyClass="p-0">
          {monthHistory.length === 0 ? <Empty>No payroll generated for {monthName(ym.m)} {ym.y} yet.</Empty> : (
            <table className="w-full text-sm">
              <thead><tr className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800"><th className="px-5 py-2.5 text-left font-medium">Person</th><th className="px-3 py-2.5 text-right font-medium">Base</th><th className="px-3 py-2.5 text-right font-medium">Incentive + bonus</th><th className="px-3 py-2.5 text-right font-medium">Deductions</th><th className="px-5 py-2.5 text-right font-medium">Net</th></tr></thead>
              <tbody>{monthHistory.map((p) => (
                <tr key={p.id} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                  <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{nameOf(p.employee_id)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(p.base_salary)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(Number(p.incentive) + Number(p.bonus) + Number(p.overtime))}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(p.deductions)}</td>
                  <td className="px-5 py-3 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">{inr(p.net_salary)}</td>
                </tr>))}</tbody>
            </table>)}
        </Panel>
      </>)}
    </div>
  );
}
