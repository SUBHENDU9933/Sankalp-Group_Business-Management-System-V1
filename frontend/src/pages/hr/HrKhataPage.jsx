import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { Panel, Figure, Loading, Empty, monthName } from "@/components/hr/hrUi";
import { titleCase } from "@/pages/hr/HrAttendancePage";
import { ledgerEntries, listEmployees, myEmployee, inr, addLedgerEntry, todayIST } from "@/services/hrService";

const TYPE = { disbursement: "Salary paid", advance: "Advance", allowance: "Allowance", deduction: "Deduction" };
const CATEGORY = { fully_paid: "Full payment", partial_paid: "Part payment" };
const MODE = { cash: "Cash", upi: "UPI", bank: "Bank transfer", bank_transfer: "Bank transfer", neft: "NEFT", imps: "IMPS", cheque: "Cheque" };

export default function HrKhataPage() {
  const { isAdmin, profile } = useAuth();
  const [rows, setRows] = useState(null);
  const [emps, setEmps] = useState([]);
  const [who, setWho] = useState("all");
  const [adding, setAdding] = useState(false);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (isAdmin) { const [l, e] = await Promise.all([ledgerEntries(), listEmployees()]); if (alive) { setRows(l); setEmps(e); } }
        else { const me = await myEmployee(profile.id); const l = me ? await ledgerEntries(me.id) : []; if (alive) { setRows(l); setEmps(me ? [me] : []); } }
      } catch (e) { toast.error(e.message); if (alive) setRows([]); }
    })();
    return () => { alive = false; };
  }, [isAdmin, profile.id, tick]);

  const shown = useMemo(() => (rows || []).filter((r) => who === "all" || r.employee_id === who), [rows, who]);
  const sum = (t) => shown.filter((r) => r.entry_type === t).reduce((a, r) => a + Number(r.amount || 0), 0);
  const nameOf = (id) => titleCase(emps.find((e) => e.id === id)?.full_name || "—");
  const thisYear = new Date().getFullYear();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">{isAdmin ? "Khata" : "My khata"}</h2>
          <p className="text-sm text-slate-500 mt-0.5">Every salary payment, advance, allowance and deduction, newest first.</p>
        </div>
        {isAdmin && (<div className="flex items-center gap-2">
          <select value={who} onChange={(e) => setWho(e.target.value)} className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm" aria-label="Show entries for" data-testid="hr-khata-person">
            <option value="all">Everyone</option>
            {emps.map((e) => <option key={e.id} value={e.id}>{titleCase(e.full_name)}{e.status === "inactive" ? " (former)" : ""}</option>)}
          </select>
          <button onClick={() => setAdding(true)} className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-sm font-semibold text-white" data-testid="hr-khata-add"><Plus className="h-4 w-4" />Add entry</button>
        </div>)}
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
      {adding && <AddEntryDialog emps={emps.filter((e) => e.status === "active")} preset={who !== "all" ? who : ""} createdBy={profile.id} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); refresh(); }} />}
    </div>
  );
}

const input = "h-10 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700/25 focus:border-blue-700";
const KINDS = [["advance", "Advance", "Cut from this month's salary"], ["allowance", "Allowance", "Added to this month's salary"], ["deduction", "Deduction", "Cut from this month's salary"]];

function AddEntryDialog({ emps, preset, createdBy, onClose, onSaved }) {
  const [f, setF] = useState({ employeeId: preset, type: "advance", amount: "", date: todayIST(), mode: "cash", ref: "", description: "" });
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await addLedgerEntry({ ...f, mode: f.type === "advance" ? f.mode : null, ref: f.type === "advance" ? f.ref : null, createdBy }); toast.success("Entry added to khata"); onSaved(); }
    catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  const kind = KINDS.find((k) => k[0] === f.type);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Add khata entry</DialogTitle><DialogDescription>Salary payments are added from Payroll → Pay.</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-4" data-testid="hr-khata-form">
          <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Person</span>
            <select required value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })} className={cn(input, "mt-1")}>
              <option value="" disabled>Choose…</option>{emps.map((e) => <option key={e.id} value={e.id}>{titleCase(e.full_name)}</option>)}
            </select></label>
          <fieldset><legend className="text-xs font-medium text-slate-600 dark:text-slate-300">Kind</legend>
            <div className="mt-1 grid grid-cols-3 rounded-lg ring-1 ring-slate-200 dark:ring-slate-700 p-0.5">
              {KINDS.map(([k, l]) => <button type="button" key={k} onClick={() => setF({ ...f, type: k })} aria-pressed={f.type === k} className={cn("h-9 rounded-md text-sm font-medium", f.type === k ? "bg-blue-700 text-white" : "text-slate-600 dark:text-slate-300")}>{l}</button>)}
            </div>
            <p className="mt-1 text-xs text-slate-500">{kind[2]} (by the date below).</p></fieldset>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Amount (₹)</span><input type="number" min="1" step="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} className={cn(input, "mt-1 tabular-nums")} /></label>
            <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Date</span><input type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={cn(input, "mt-1")} /></label>
          </div>
          {f.type === "advance" && <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Given by</span><select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })} className={cn(input, "mt-1")}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option></select></label>
            <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Reference</span><input value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} className={cn(input, "mt-1")} placeholder="Optional" /></label>
          </div>}
          <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Note</span><input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={cn(input, "mt-1")} placeholder="For example: travel to Kalyani site" /></label>
          <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="h-10 rounded-lg px-4 text-sm text-slate-600">Cancel</button>
            <button disabled={busy || !f.employeeId} className="h-10 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Add entry</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
