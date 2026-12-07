import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { Panel, Loading, Empty } from "@/components/hr/hrUi";
import { titleCase } from "@/pages/hr/HrAttendancePage";
import { accessLog, listEmployees } from "@/services/hrService";

const ACTION = {
  salary_view: "Viewed salary", bank_view: "Viewed bank details", pin_unlock: "Opened HR with PIN", pin_failed: "Wrong PIN",
  pin_set: "Set a new PIN", pin_reset_issued: "Made a one-time PIN code", pin_code_failed: "Wrong one-time code",
  recovery_codes_generated: "Made recovery codes",
};
const LOUD = new Set(["pin_failed", "pin_code_failed", "pin_reset_issued"]);

export default function HrAccessLogPage() {
  const [rows, setRows] = useState(null);
  const [names, setNames] = useState({});
  const [emps, setEmps] = useState({});
  const [kind, setKind] = useState("money");

  useEffect(() => {
    Promise.all([accessLog(300), supabase.from("profiles").select("id,full_name,email"), listEmployees()])
      .then(([log, p, e]) => {
        setRows(log || []);
        setNames(Object.fromEntries((p.data || []).map((x) => [x.id, titleCase(x.full_name || x.email)])));
        setEmps(Object.fromEntries((e || []).map((x) => [x.id, titleCase(x.full_name)])));
      })
      .catch((e) => { toast.error(e.message); setRows([]); });
  }, []);

  const shown = (rows || []).filter((r) => kind === "all" || (kind === "money" ? ["salary_view", "bank_view"].includes(r.action) : !["salary_view", "bank_view"].includes(r.action)));
  const target = (r) => r.employee_id ? emps[r.employee_id] : r.action === "pin_reset_issued" ? names[r.detail] : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">Salary view log</h2>
          <p className="text-sm text-slate-500 mt-0.5">Who opened whose pay or bank details, and every PIN event. Only administrators see this.</p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 text-sm" role="tablist">
          {[["money", "Salary & bank"], ["pin", "PIN events"], ["all", "Everything"]].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={`h-8 rounded-md px-3 font-medium transition-colors ${kind === k ? "bg-[#16213E] text-white" : "text-slate-600 dark:text-slate-300 hover:text-slate-900"}`}>{l}</button>))}
        </div>
      </div>
      <Panel bodyClass="p-0">
        {!rows ? <Loading /> : shown.length === 0 ? <Empty>Nothing recorded yet.</Empty> : (
          <table className="w-full text-sm" data-testid="hr-access-log">
            <thead><tr className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800"><th className="px-5 py-2.5 text-left font-medium">When</th><th className="px-3 py-2.5 text-left font-medium">Who</th><th className="px-3 py-2.5 text-left font-medium">What</th><th className="px-5 py-2.5 text-left font-medium">Whose</th></tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                <td className="px-5 py-2.5 tabular-nums text-slate-500 whitespace-nowrap">{new Date(r.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</td>
                <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-slate-100">{names[r.viewer_id] || "—"}</td>
                <td className={`px-3 py-2.5 ${LOUD.has(r.action) ? "text-amber-700 dark:text-amber-400" : "text-slate-700 dark:text-slate-300"}`}>{ACTION[r.action] || r.action}{r.action === "salary_view" && r.detail ? <span className="text-slate-400"> ({r.detail})</span> : null}</td>
                <td className="px-5 py-2.5 text-slate-700 dark:text-slate-300">{target(r) || "—"}</td>
              </tr>))}</tbody>
          </table>)}
      </Panel>
    </div>
  );
}
