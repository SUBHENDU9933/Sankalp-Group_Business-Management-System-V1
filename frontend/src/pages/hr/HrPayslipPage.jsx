import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Printer } from "lucide-react";
import { Loading, Empty, monthName } from "@/components/hr/hrUi";
import { titleCase } from "@/pages/hr/HrAttendancePage";
import { payrollById, ledgerEntries, inr } from "@/services/hrService";
import { supabase } from "@/lib/supabase";

const PRINT_CSS = `@media print {
  @page { size: A4; margin: 14mm; }
  body * { visibility: hidden !important; }
  #payslip, #payslip * { visibility: visible !important; }
  #payslip { position: absolute; inset: 0 auto auto 0; width: 100%; box-shadow: none !important; border: 0 !important; }
}`;

const words = (n) => {
  const a = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  const b = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  const two = (x) => (x < 20 ? a[x] : `${b[Math.floor(x / 10)]}${x % 10 ? `-${a[x % 10]}` : ""}`);
  const three = (x) => (x >= 100 ? `${a[Math.floor(x / 100)]} hundred${x % 100 ? ` ${two(x % 100)}` : ""}` : two(x));
  let r = Math.round(Math.max(0, n)); if (!r) return "zero";
  const parts = [];
  for (const [v, l] of [[1e7, "crore"], [1e5, "lakh"], [1e3, "thousand"]]) if (r >= v) { parts.push(`${three(Math.floor(r / v))} ${l}`); r %= v; }
  if (r) parts.push(three(r));
  return parts.join(" ");
};

export default function HrPayslipPage({ backTo = "/people/payroll" }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [d, setD] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const p = await payrollById(id);
        if (!p) { setD({ none: true }); return; }
        const [{ data: e }, ledger] = await Promise.all([
          supabase.from("hr_employees").select("full_name,employee_code,designation,department,joining_date").eq("id", p.employee_id).maybeSingle(),
          ledgerEntries(p.employee_id),
        ]);
        const pays = (ledger || []).filter((l) => l.entry_type === "disbursement" && l.paid_for_year === p.year && l.paid_for_month === p.month);
        setD({ p, e: e || {}, pays });
      } catch (err) { toast.error(err.message); setD({ none: true }); }
    })();
  }, [id]);

  if (!d) return <Loading />;
  if (d.none) return <Empty>This payslip couldn't be found.</Empty>;
  const { p, e, pays } = d;
  const earn = [["Basic pay for days worked", p.base_salary], ["Incentive", p.incentive], ["Bonus", p.bonus], ["Overtime", p.overtime]].filter(([, v], i) => i === 0 || Number(v) > 0);
  const gross = earn.reduce((s, [, v]) => s + Number(v || 0), 0);
  const advance = Number(p.advance || 0);
  const otherDed = Math.max(0, Number(p.deductions || 0) - advance);
  const ded = [["Advance taken", advance], ["Other deductions", otherDed]].filter(([, v]) => v > 0);
  const paid = pays.reduce((s, l) => s + Number(l.amount || 0), 0);
  const days = new Date(p.year, p.month, 0).getDate();
  const row = "flex justify-between gap-4 py-2 border-b border-slate-100 last:border-0";

  return (
    <div className="space-y-4">
      <style>{PRINT_CSS}</style>
      <div className="flex items-center justify-between gap-3 print:hidden">
        <button onClick={() => navigate(backTo)} className="h-9 inline-flex items-center gap-1.5 rounded-lg px-2 text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"><ArrowLeft className="h-4 w-4" />Back</button>
        <button onClick={() => window.print()} className="h-9 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white" data-testid="payslip-print"><Printer className="h-4 w-4" />Print or save as PDF</button>
      </div>

      <article id="payslip" className="mx-auto max-w-[720px] rounded-xl border border-slate-200 bg-white text-slate-800 shadow-sm" data-testid="payslip">
        <header className="flex items-start justify-between gap-6 border-b-2 border-[#16213E] px-8 pt-8 pb-5">
          <div>
            <div className="font-display text-xl font-bold tracking-tight text-[#16213E]">Sankalp Interior Solution</div>
            <div className="text-xs text-slate-500 mt-0.5">Kolkata · sankalpinterior.com</div>
          </div>
          <div className="text-right">
            <div className="text-sm font-semibold text-[#16213E]">Payslip</div>
            <div className="text-sm text-slate-600">{monthName(p.month)} {p.year}</div>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-x-8 gap-y-1.5 px-8 py-5 text-sm">
          <div><span className="text-slate-500">Name</span><div className="font-semibold text-slate-900">{titleCase(e.full_name)}</div></div>
          <div><span className="text-slate-500">Employee code</span><div className="font-medium tabular-nums">{e.employee_code || "—"}</div></div>
          <div><span className="text-slate-500">Role</span><div>{titleCase(e.designation) || "—"}{e.department ? `, ${titleCase(e.department)}` : ""}</div></div>
          <div><span className="text-slate-500">Days</span><div className="tabular-nums">{Number(p.present_days) + 0.5 * Number(p.half_days)} paid of {days}{Number(p.paid_leave_used) > 0 ? ` (incl. ${Number(p.paid_leave_used)} paid leave)` : ""}{Number(p.absent_days) > 0 ? ` · ${Number(p.absent_days)} unpaid` : ""}</div></div>
        </section>

        <section className="grid md:grid-cols-2 gap-x-8 px-8 text-sm">
          <div>
            <h3 className="text-xs font-semibold text-slate-500 border-b border-slate-200 pb-1.5">Earnings</h3>
            {earn.map(([l, v]) => <div key={l} className={row}><span>{l}</span><span className="tabular-nums">{inr(v)}</span></div>)}
            <div className="flex justify-between py-2 font-semibold"><span>Total earnings</span><span className="tabular-nums">{inr(gross)}</span></div>
          </div>
          <div>
            <h3 className="text-xs font-semibold text-slate-500 border-b border-slate-200 pb-1.5">Deductions</h3>
            {ded.length === 0 ? <div className={row}><span className="text-slate-400">None</span><span /></div> : ded.map(([l, v]) => <div key={l} className={row}><span>{l}</span><span className="tabular-nums">{inr(v)}</span></div>)}
            <div className="flex justify-between py-2 font-semibold"><span>Total deductions</span><span className="tabular-nums">{inr(p.deductions)}</span></div>
          </div>
        </section>

        <section className="mx-8 my-4 rounded-lg bg-[#16213E] px-6 py-4 text-white flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm text-white/70">Net pay</span>
          <span className="font-display text-2xl font-bold tabular-nums">{inr(p.net_salary)}</span>
          <span className="w-full text-xs text-white/70 capitalize">Rupees {words(Number(p.net_salary))} only</span>
        </section>

        <section className="px-8 pb-6 text-sm">
          <h3 className="text-xs font-semibold text-slate-500 border-b border-slate-200 pb-1.5">Payments</h3>
          {pays.length === 0 ? <div className="py-2 text-slate-500">Not paid yet.</div> : pays.map((l) => (
            <div key={l.id} className={row}><span>{new Date(`${l.entry_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} · {String(l.payment_mode || "").toUpperCase()}{l.transfer_ref ? ` · ${l.transfer_ref}` : ""}</span><span className="tabular-nums">{inr(l.amount)}</span></div>))}
          {pays.length > 0 && <div className="flex justify-between py-2 font-semibold"><span>{paid >= Number(p.net_salary) ? "Fully paid" : "Still to pay"}</span><span className="tabular-nums">{paid >= Number(p.net_salary) ? inr(paid) : inr(Number(p.net_salary) - paid)}</span></div>}
          {p.notes && <p className="mt-3 text-slate-600">Note: {p.notes}</p>}
          <p className="mt-6 text-[11px] text-slate-400">Made by the Sankalp business app on {new Date(p.generated_at || p.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}. This payslip doesn't need a signature.</p>
        </section>
      </article>
    </div>
  );
}
