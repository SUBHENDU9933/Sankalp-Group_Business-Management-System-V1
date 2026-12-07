import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Eye, FileText, Loader2, Wand2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { MonthPicker, Panel, Figure, Loading, Empty, monthName } from "@/components/hr/hrUi";
import { titleCase } from "@/pages/hr/HrAttendancePage";
import { listEmployees, liveSalary, livePayrollTotal, payrollHistory, myEmployee, istNow, inr, todayIST, generatePayroll, generatePayrollAll, payPayroll } from "@/services/hrService";

const input = "h-10 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-700/25 focus:border-blue-700";
const Field = ({ label, children }) => <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">{label}</span><div className="mt-1">{children}</div></label>;

export default function HrPayrollPage() {
  const { isAdmin, profile } = useAuth();
  const now = istNow();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const [data, setData] = useState(null);
  const [tick, setTick] = useState(0);
  const [busyAll, setBusyAll] = useState(false);
  const [extras, setExtras] = useState(null);
  const [pay, setPay] = useState(null);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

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
  }, [isAdmin, profile.id, ym.y, ym.m, tick]);

  const nameOf = (id) => titleCase(data?.emps?.find((e) => e.id === id)?.full_name || "—");
  const monthHistory = (data?.history || []).filter((p) => p.year === ym.y && p.month === ym.m);
  const paidFor = (empId) => Number(data?.lines?.find((l) => l.e.id === empId)?.s?.paid_amount || 0);
  const isCurrent = ym.y === now.getFullYear() && ym.m === now.getMonth() + 1;
  const genAll = async () => {
    if (isCurrent && !window.confirm(`${monthName(ym.m)} isn't over yet. Generate now with attendance so far? You can generate again later.`)) return;
    setBusyAll(true);
    try { const r = await generatePayrollAll(ym.m, ym.y); toast.success(`Payroll ready for ${r.generated} ${r.generated === 1 ? "person" : "people"}${r.already_paid ? ` · ${r.already_paid} already paid, left as is` : ""}`); refresh(); }
    catch (e) { toast.error(e.message); } finally { setBusyAll(false); }
  };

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

        <Panel title={isAdmin ? "Payslips" : "My payslips"} bodyClass="p-0"
          action={isAdmin && <button onClick={genAll} disabled={busyAll} className="h-9 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3.5 text-sm font-semibold text-white disabled:opacity-50" data-testid="hr-generate-all">{busyAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}{monthHistory.length ? "Generate again" : `Generate ${monthName(ym.m)} payroll`}</button>}>
          {monthHistory.length === 0 ? <Empty>{isAdmin ? `No payroll for ${monthName(ym.m)} ${ym.y} yet. Generate it once the month's attendance is checked.` : `Your ${monthName(ym.m)} payslip isn't ready yet.`}</Empty> : (
            <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="hr-payslips-table">
              <thead><tr className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800"><th className="px-5 py-2.5 text-left font-medium">Person</th><th className="px-3 py-2.5 text-right font-medium">Base</th><th className="px-3 py-2.5 text-right font-medium">Incentive + bonus</th><th className="px-3 py-2.5 text-right font-medium">Deductions</th><th className="px-3 py-2.5 text-right font-medium">Net</th><th className="px-3 py-2.5 text-left font-medium">Status</th><th className="px-5 py-2.5" /></tr></thead>
              <tbody>{monthHistory.map((p) => {
                const paid = paidFor(p.employee_id); const left = Math.max(0, Number(p.net_salary) - paid);
                return (
                <tr key={p.id} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                  <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{nameOf(p.employee_id)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(p.base_salary)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(Number(p.incentive) + Number(p.bonus) + Number(p.overtime))}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(p.deductions)}</td>
                  <td className="px-3 py-3 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">{inr(p.net_salary)}</td>
                  <td className="px-3 py-3">{p.status === "paid" ? <span className="text-emerald-700 dark:text-emerald-400 font-medium">Paid</span> : paid > 0 ? <span className="text-amber-700">{inr(left)} left</span> : <span className="text-slate-500">Not paid</span>}</td>
                  <td className="px-5 py-3"><div className="flex justify-end gap-1.5 whitespace-nowrap">
                    {isAdmin && p.status !== "paid" && <button onClick={() => setExtras(p)} className="h-8 rounded-md px-2.5 text-xs font-medium text-slate-600 dark:text-slate-300 ring-1 ring-slate-200 dark:ring-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800">Add extras</button>}
                    {isAdmin && p.status !== "paid" && <button onClick={() => setPay({ p, left })} className="h-8 rounded-md px-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700" data-testid="hr-pay-btn">Pay</button>}
                    <Link to={`/people/payslip/${p.id}`} className="h-8 inline-flex items-center gap-1 rounded-md px-2.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"><FileText className="h-3.5 w-3.5" />Payslip</Link>
                  </div></td>
                </tr>); })}</tbody>
            </table></div>)}
        </Panel>
        {extras && <ExtrasDialog p={extras} name={nameOf(extras.employee_id)} onClose={() => setExtras(null)} onSaved={() => { setExtras(null); refresh(); }} />}
        {pay && <PayDialog {...pay} name={nameOf(pay.p.employee_id)} onClose={() => setPay(null)} onSaved={() => { setPay(null); refresh(); }} />}
      </>)}
    </div>
  );
}

function ExtrasDialog({ p, name, onClose, onSaved }) {
  const [f, setF] = useState({ incentive: p.incentive || "", bonus: p.bonus || "", overtime: p.overtime || "", extraDeductions: "", notes: p.notes || "" });
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await generatePayroll({ employeeId: p.employee_id, month: p.month, year: p.year, ...f }); toast.success("Payslip updated"); onSaved(); }
    catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  const num = (k) => <input type="number" min="0" step="1" inputMode="numeric" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={input} placeholder="0" />;
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Extras for {name}</DialogTitle><DialogDescription>{monthName(p.month)} {p.year}. Attendance and advances are worked out again when you save.</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Incentive (₹)">{num("incentive")}</Field><Field label="Bonus (₹)">{num("bonus")}</Field>
            <Field label="Overtime (₹)">{num("overtime")}</Field><Field label="Other deduction (₹)">{num("extraDeductions")}</Field>
          </div>
          <Field label="Note on payslip"><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className={input} placeholder="Optional" /></Field>
          <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="h-10 rounded-lg px-4 text-sm text-slate-600">Cancel</button>
            <button disabled={busy} className="h-10 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Save payslip</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PayDialog({ p, left, name, onClose, onSaved }) {
  const [f, setF] = useState({ amount: left ? String(Math.round(left * 100) / 100) : "", mode: "bank", ref: "", date: todayIST() });
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const r = await payPayroll({ id: p.id, ...f }); toast.success(r.status === "paid" ? `${name} is fully paid for ${monthName(p.month)}` : "Part payment saved in khata"); onSaved(); }
    catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Pay {name}</DialogTitle><DialogDescription>{monthName(p.month)} {p.year} · net {inr(p.net_salary)} · {inr(left)} still to pay. This goes into the khata.</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (₹)"><input type="number" min="1" step="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} className={input} /></Field>
            <Field label="Paid on"><input type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={input} /></Field>
          </div>
          <fieldset><legend className="text-xs font-medium text-slate-600 dark:text-slate-300">How</legend>
            <div className="mt-1 grid grid-cols-3 rounded-lg ring-1 ring-slate-200 dark:ring-slate-700 p-0.5">
              {[["bank", "Bank"], ["upi", "UPI"], ["cash", "Cash"]].map(([k, l]) => <button type="button" key={k} onClick={() => setF({ ...f, mode: k })} aria-pressed={f.mode === k} className={cn("h-9 rounded-md text-sm font-medium", f.mode === k ? "bg-blue-700 text-white" : "text-slate-600 dark:text-slate-300")}>{l}</button>)}
            </div></fieldset>
          {f.mode !== "cash" && <Field label="UTR / reference"><input value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} className={input} placeholder="Optional" /></Field>}
          <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="h-10 rounded-lg px-4 text-sm text-slate-600">Cancel</button>
            <button disabled={busy} className="h-10 inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 text-sm font-semibold text-white disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Save payment</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
