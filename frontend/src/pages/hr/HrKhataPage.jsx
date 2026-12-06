import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Panel, Figure, Loading, Empty, monthName } from "@/components/hr/hrUi";
import { titleCase } from "@/pages/hr/HrAttendancePage";
import { ledgerEntries, listEmployees, myEmployee, inr } from "@/services/hrService";

const TYPE = { disbursement: "Salary paid", advance: "Advance", allowance: "Allowance", deduction: "Deduction" };
const CATEGORY = { fully_paid: "Full payment", partial_paid: "Part payment" };
const MODE = { cash: "Cash", upi: "UPI", bank: "Bank transfer", bank_transfer: "Bank transfer", neft: "NEFT", imps: "IMPS", cheque: "Cheque" };

export default function HrKhataPage() {
  const { isAdmin, profile } = useAuth();
  const [rows, setRows] = useState(null);
  const [emps, setEmps] = useState([]);
  const [who, setWho] = useState("all");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (isAdmin) { const [l, e] = await Promise.all([ledgerEntries(), listEmployees()]); if (alive) { setRows(l); setEmps(e); } }
        else { const me = await myEmployee(profile.id); const l = me ? await ledgerEntries(me.id) : []; if (alive) { setRows(l); setEmps(me ? [me] : []); } }
      } catch (e) { toast.error(e.message); if (alive) setRows([]); }
    })();
    return () => { alive = false; };
  }, [isAdmin, profile.id]);

  const shown = useMemo(() => (rows || []).filter((r) => who === "all" || r.employee_id === who), [rows, who]);
  const sum = (t) => shown.filter((r) => r.entry_type === t).reduce((a, r) => a + Number(r.amount || 0), 0);
  const nameOf = (id) => titleCase(emps.find((e) => e.id === id)?.full_name || "—");
  const thisYear = new Date().getFullYear();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">{isAdmin ? "Khata" : "My khata"}</h2>
          <p className="text-sm text-slate-500 mt-0.5">Every salary payment and advance, newest first.</p>
        </div>
        {isAdmin && (
          <select value={who} onChange={(e) => setWho(e.target.value)} className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm" aria-label="Show entries for" data-testid="hr-khata-person">
            <option value="all">Everyone</option>
            {emps.map((e) => <option key={e.id} value={e.id}>{titleCase(e.full_name)}{e.status === "inactive" ? " (former)" : ""}</option>)}
          </select>
        )}
      </div>

      {!rows ? <Loading /> : (<>
        <Panel>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-6">
            <Figure label="Salary paid" value={inr(sum("disbursement"))} sub={`${shown.filter((r) => r.entry_type === "disbursement").length} payments`} />
            <Figure label="Advances" value={inr(sum("advance"))} />
            <Figure label="Allowances" value={inr(sum("allowance"))} />
          </div>
        </Panel>
        <Panel bodyClass="p-0">
          {shown.length === 0 ? <Empty>No entries yet.</Empty> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="hr-khata-table">
                <thead><tr className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
                  <th className="px-5 py-2.5 text-left font-medium">Date</th>{isAdmin && <th className="px-3 py-2.5 text-left font-medium">Person</th>}
                  <th className="px-3 py-2.5 text-left font-medium">Entry</th><th className="px-3 py-2.5 text-left font-medium">For</th><th className="px-3 py-2.5 text-left font-medium">How</th><th className="px-5 py-2.5 text-right font-medium">Amount</th></tr></thead>
                <tbody>{shown.map((r) => (
                  <tr key={r.id} className="border-b last:border-0 border-slate-100 dark:border-slate-800 align-top">
                    <td className="px-5 py-3 tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">{new Date(`${r.entry_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(new Date(r.entry_date).getFullYear() !== thisYear && { year: "numeric" }) })}</td>
                    {isAdmin && <td className="px-3 py-3 font-medium text-slate-900 dark:text-slate-100">{nameOf(r.employee_id)}</td>}
                    <td className="px-3 py-3"><div className="text-slate-900 dark:text-slate-100">{TYPE[r.entry_type] || titleCase(r.entry_type)}</div>{((r.entry_type === "disbursement" && CATEGORY[r.category]) || r.description) && <div className="text-xs text-slate-400">{[r.entry_type === "disbursement" && CATEGORY[r.category], r.description].filter(Boolean).join(" — ")}</div>}</td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">{r.paid_for_month ? `${monthName(r.paid_for_month)} ${r.paid_for_year}` : "—"}</td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-300"><div>{MODE[String(r.payment_mode || "").toLowerCase()] || r.payment_mode || "—"}</div>{r.transfer_ref && <div className="text-xs text-slate-400 tabular-nums">Ref {r.transfer_ref}</div>}</td>
                    <td className="px-5 py-3 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">{inr(r.amount)}</td>
                  </tr>))}</tbody>
              </table>
            </div>)}
        </Panel>
      </>)}
    </div>
  );
}
