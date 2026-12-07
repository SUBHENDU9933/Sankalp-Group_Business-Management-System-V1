import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, X, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { Panel, Loading, Empty } from "@/components/hr/hrUi";
import { titleCase } from "@/pages/hr/HrAttendancePage";
import { leaveRequests, applyLeave, cancelMyLeave, decideLeave, listEmployees, myEmployee, leaveDays, todayIST } from "@/services/hrService";

const input = "h-10 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700/25 focus:border-blue-700";
const fmt = (d) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
export const leaveSpan = (r) => (r.to_date > r.from_date ? `${fmt(r.from_date)} – ${fmt(r.to_date)}` : fmt(r.from_date));
const STATE = {
  pending: ["Waiting", "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900"],
  approved: ["Approved", "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"],
  rejected: ["Not approved", "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900"],
  cancelled: ["Cancelled", "bg-slate-100 text-slate-500 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700"],
};
export const LeaveState = ({ s }) => <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", STATE[s]?.[1])}>{STATE[s]?.[0] || s}</span>;

export function ApplyLeaveForm({ onDone, compact }) {
  const t = todayIST();
  const [f, setF] = useState({ from: t, to: t, type: "paid", reason: "" });
  const [busy, setBusy] = useState(false);
  const days = leaveDays(f.from, f.to);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await applyLeave(f); toast.success("Leave request sent"); setF({ from: t, to: t, type: "paid", reason: "" }); onDone?.(); }
    catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-4" data-testid="leave-form">
      <div className={cn("grid gap-3", compact ? "grid-cols-2" : "grid-cols-2 md:grid-cols-4")}>
        <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">From</span><input type="date" required value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to < e.target.value ? e.target.value : f.to })} className={cn(input, "mt-1")} /></label>
        <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">To</span><input type="date" required min={f.from} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} className={cn(input, "mt-1")} /></label>
        <fieldset className={cn(compact ? "col-span-2" : "col-span-2")}>
          <legend className="text-xs font-medium text-slate-600 dark:text-slate-300">Kind</legend>
          <div className="mt-1 grid grid-cols-2 rounded-lg ring-1 ring-slate-200 dark:ring-slate-700 p-0.5">
            {[["paid", "Paid leave"], ["unpaid", "Without pay"]].map(([k, l]) => (
              <button type="button" key={k} onClick={() => setF({ ...f, type: k })} aria-pressed={f.type === k}
                className={cn("h-9 rounded-md text-sm font-medium transition-colors", f.type === k ? "bg-blue-700 text-white" : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800")}>{l}</button>))}
          </div>
        </fieldset>
      </div>
      <label className="block"><span className="text-xs font-medium text-slate-600 dark:text-slate-300">Reason</span>
        <textarea required rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="For example: sister's wedding in Siliguri" className={cn(input, "mt-1 h-auto py-2")} /></label>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-slate-500 tabular-nums">{days} {days === 1 ? "day" : "days"}{f.type === "paid" ? " · uses your paid leave" : " · salary is cut for these days"}</span>
        <button disabled={busy || !days} className="h-10 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white disabled:opacity-50" data-testid="leave-submit">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Ask for leave</button>
      </div>
    </form>
  );
}

export function DecideRow({ r, name, onDone }) {
  const [mode, setMode] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (approve) => {
    setBusy(true);
    try { await decideLeave(r.id, approve, note); toast.success(approve ? "Leave approved — attendance updated" : "Leave declined"); onDone(); }
    catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <li className="px-5 py-4" data-testid="leave-pending-row">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">{name}</div>
          <div className="text-sm text-slate-600 dark:text-slate-300 tabular-nums">{leaveSpan(r)} · {Number(r.days)} {Number(r.days) === 1 ? "day" : "days"} · {r.leave_type === "unpaid" ? "without pay" : "paid leave"}</div>
          <p className="mt-1 text-sm text-slate-500">{r.reason}</p>
        </div>
        {!mode && <div className="flex gap-2">
          <button onClick={() => go(true)} disabled={busy} className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-sm font-semibold text-white disabled:opacity-50"><Check className="h-4 w-4" />Approve</button>
          <button onClick={() => setMode("no")} className="h-9 inline-flex items-center gap-1.5 rounded-lg px-3.5 text-sm font-medium text-rose-700 ring-1 ring-rose-200 dark:ring-rose-900"><X className="h-4 w-4" />Decline</button>
        </div>}
      </div>
      {mode === "no" && <div className="mt-3 flex flex-wrap gap-2">
        <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Tell them why" className={cn(input, "flex-1 min-w-[220px]")} />
        <button onClick={() => go(false)} disabled={busy || !note.trim()} className="h-10 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white disabled:opacity-50">Decline</button>
        <button onClick={() => setMode(null)} className="h-10 rounded-lg px-3 text-sm text-slate-500">Back</button>
      </div>}
    </li>
  );
}

export default function HrLeavePage() {
  const { isAdmin, isRM, profile } = useAuth();
  const [me, setMe] = useState(undefined);
  const [rows, setRows] = useState(null);
  const [emps, setEmps] = useState([]);
  const canDecide = isAdmin || isRM;

  const load = useCallback(async () => {
    try {
      const [m, all, e] = await Promise.all([myEmployee(profile.id), leaveRequests(), canDecide ? listEmployees() : Promise.resolve([])]);
      setMe(m || null); setRows(all); setEmps(e);
    } catch (err) { toast.error(err.message); setRows([]); }
  }, [profile.id, canDecide]);
  useEffect(() => { load(); }, [load]);

  const nameOf = (id) => titleCase(emps.find((e) => e.id === id)?.full_name || "—");
  const mine = (rows || []).filter((r) => me && r.employee_id === me.id);
  const pending = (rows || []).filter((r) => r.status === "pending" && (!me || r.employee_id !== me.id));
  const decided = (rows || []).filter((r) => r.status !== "pending" && (!me || r.employee_id !== me.id)).slice(0, 30);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">Leave</h2>
        <p className="text-sm text-slate-500 mt-0.5">{canDecide ? "Approve requests from your team. Approved days go straight into attendance." : "Ask for leave and see what was decided."}</p>
      </div>
      {!rows ? <Loading /> : (<>
        {canDecide && (
          <Panel title={`Waiting for you${pending.length ? ` (${pending.length})` : ""}`} bodyClass="p-0">
            {pending.length === 0 ? <Empty>No requests waiting.</Empty> : <ul className="divide-y divide-slate-100 dark:divide-slate-800">{pending.map((r) => <DecideRow key={r.id} r={r} name={nameOf(r.employee_id)} onDone={load} />)}</ul>}
          </Panel>
        )}
        {me && (
          <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
            <Panel title="Ask for leave"><ApplyLeaveForm onDone={load} /></Panel>
            <Panel title="My requests" bodyClass="p-0">
              {mine.length === 0 ? <Empty>You haven't asked for leave yet.</Empty> : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">{mine.map((r) => (
                  <li key={r.id} className="px-5 py-3 flex items-start justify-between gap-3">
                    <div><div className="text-sm font-medium text-slate-900 dark:text-slate-100 tabular-nums">{leaveSpan(r)} · {Number(r.days)}d</div>
                      <div className="text-xs text-slate-500">{r.reason}{r.decision_note ? ` — ${r.decision_note}` : ""}</div></div>
                    <div className="flex items-center gap-2 shrink-0"><LeaveState s={r.status} />
                      {r.status === "pending" && <button onClick={async () => { try { await cancelMyLeave(r.id); load(); } catch (e) { toast.error(e.message); } }} className="text-xs text-slate-500 hover:text-rose-700">Cancel</button>}</div>
                  </li>))}</ul>)}
            </Panel>
          </div>
        )}
        {canDecide && decided.length > 0 && (
          <Panel title="Recently decided" bodyClass="p-0">
            <table className="w-full text-sm"><tbody>{decided.map((r) => (
              <tr key={r.id} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{nameOf(r.employee_id)}</td>
                <td className="px-3 py-3 tabular-nums text-slate-600 dark:text-slate-300">{leaveSpan(r)}</td>
                <td className="px-3 py-3 text-slate-500 hidden md:table-cell">{r.reason}</td>
                <td className="px-5 py-3 text-right"><LeaveState s={r.status} /></td>
              </tr>))}</tbody></table>
          </Panel>
        )}
      </>)}
    </div>
  );
}
