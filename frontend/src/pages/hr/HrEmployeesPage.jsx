import { useEffect, useState } from "react";
import { toast } from "sonner";
import { KeyRound, Copy, Check, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Panel, Loading, Empty } from "@/components/hr/hrUi";
import { titleCase } from "@/pages/hr/HrAttendancePage";
import { listEmployees, getCompensation, getBankDetails, setCompensation, setBankDetails, issuePinCode, updateEmployee, inr, todayIST } from "@/services/hrService";

const ROLE = { admin: "Admin", rm: "RM", re: "RE" };
const input = "h-10 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#16213E]/30 focus:border-[#16213E]";
const primary = "h-10 rounded-lg bg-[#16213E] px-4 text-sm font-semibold text-white hover:bg-[#1f2d52] disabled:opacity-50 transition-colors";

export default function HrEmployeesPage() {
  const [list, setList] = useState(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(null);
  const load = () => listEmployees().then(setList).catch((e) => { toast.error(e.message); setList([]); });
  useEffect(() => { load(); }, []);
  const shown = (list || []).filter((e) => !q || `${e.full_name} ${e.email} ${e.designation} ${e.employee_code}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">Employees</h2>
          <p className="text-sm text-slate-500 mt-0.5">Open a person to change pay, bank details or reset their HR PIN.</p>
        </div>
        <label className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" /><span className="sr-only">Search employees</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, code" className={cn(input, "pl-9 w-72")} data-testid="hr-emp-search" /></label>
      </div>
      <Panel bodyClass="p-0">
        {!list ? <Loading /> : shown.length === 0 ? <Empty>No one matches “{q}”.</Empty> : (
          <table className="w-full text-sm" data-testid="hr-emp-table">
            <thead><tr className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800"><th className="px-5 py-2.5 text-left font-medium">Person</th><th className="px-3 py-2.5 text-left font-medium">BMS role</th><th className="px-3 py-2.5 text-left font-medium">Code</th><th className="px-3 py-2.5 text-left font-medium">Joined</th><th className="px-5 py-2.5 text-left font-medium">Status</th></tr></thead>
            <tbody>{shown.map((e) => (
              <tr key={e.id} onClick={() => setOpen(e)} className="border-b last:border-0 border-slate-100 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors" data-testid={`hr-emp-row-${e.id}`}>
                <td className="px-5 py-3"><button className="text-left focus-visible:outline-none focus-visible:underline" onClick={() => setOpen(e)}><div className="font-medium text-slate-900 dark:text-slate-100">{titleCase(e.full_name)}</div><div className="text-xs text-slate-400">{e.profiles?.email || e.email}</div></button></td>
                <td className="px-3 py-3">{e.profiles?.role ? <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:text-slate-300">{ROLE[e.profiles.role] || e.profiles.role}</span> : <span className="text-xs text-amber-600">No BMS login</span>}</td>
                <td className="px-3 py-3 tabular-nums text-slate-600 dark:text-slate-300">{e.employee_code || "—"}</td>
                <td className="px-3 py-3 tabular-nums text-slate-600 dark:text-slate-300">{e.joining_date ? new Date(`${e.joining_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"}</td>
                <td className="px-5 py-3">{e.status === "active" ? <span className="text-emerald-700 dark:text-emerald-400 text-xs font-medium">Active</span> : <span className="text-slate-400 text-xs font-medium">Former staff</span>}</td>
              </tr>))}</tbody>
          </table>)}
      </Panel>
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
          {open && <EmployeeDetail emp={open} onSaved={() => { load(); }} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function EmployeeDetail({ emp, onSaved }) {
  return (
    <>
      <SheetHeader className="text-left">
        <SheetTitle className="font-display text-2xl">{titleCase(emp.full_name)}</SheetTitle>
        <SheetDescription>{[titleCase(emp.designation), emp.profiles?.email || emp.email].filter(Boolean).join(" — ")}</SheetDescription>
      </SheetHeader>
      <Tabs defaultValue="pay" className="mt-6">
        <TabsList><TabsTrigger value="pay">Salary</TabsTrigger><TabsTrigger value="bank">Bank</TabsTrigger><TabsTrigger value="profile">Profile</TabsTrigger><TabsTrigger value="pin">HR PIN</TabsTrigger></TabsList>
        <TabsContent value="pay" className="pt-4"><SalaryTab emp={emp} /></TabsContent>
        <TabsContent value="bank" className="pt-4"><BankTab emp={emp} /></TabsContent>
        <TabsContent value="profile" className="pt-4"><ProfileTab emp={emp} onSaved={onSaved} /></TabsContent>
        <TabsContent value="pin" className="pt-4"><PinTab emp={emp} /></TabsContent>
      </Tabs>
    </>
  );
}

function SalaryTab({ emp }) {
  const [hist, setHist] = useState(null);
  const [f, setF] = useState({ salaryType: "monthly", amount: "", paidLeaves: 4, effectiveFrom: todayIST() });
  const [busy, setBusy] = useState(false);
  const load = () => getCompensation(emp.id).then((h) => { setHist(h); if (h[0]) setF((x) => ({ ...x, salaryType: h[0].salary_type, paidLeaves: h[0].paid_leaves_per_month })); }).catch((e) => toast.error(e.message));
  useEffect(() => { load(); }, [emp.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      await setCompensation({ employeeId: emp.id, salaryType: f.salaryType, monthly: f.salaryType === "monthly" ? Number(f.amount) : null, daily: f.salaryType === "daily" ? Number(f.amount) : null, paidLeaves: Number(f.paidLeaves), effectiveFrom: f.effectiveFrom });
      toast.success("Salary saved"); setF((x) => ({ ...x, amount: "" })); load();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-6">
      {!hist ? <Loading /> : hist.length === 0 ? <p className="text-sm text-slate-500">No salary set yet.</p> : (
        <ol className="space-y-2" data-testid="hr-salary-history">
          {hist.map((c, i) => (
            <li key={c.id} className={cn("flex items-center justify-between rounded-lg px-4 py-3 text-sm", i === 0 ? "bg-[#16213E] text-white" : "bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300")}>
              <div><div className="font-semibold tabular-nums">{c.salary_type === "daily" ? `${inr(c.daily_rate)} a day` : `${inr(c.monthly_salary)} a month`}</div><div className={cn("text-xs", i === 0 ? "text-white/60" : "text-slate-400")}>{c.paid_leaves_per_month} paid leaves a month</div></div>
              <div className={cn("text-xs text-right", i === 0 ? "text-white/70" : "text-slate-400")}>{i === 0 ? "Current, from" : "From"}<div className="tabular-nums">{new Date(`${c.effective_from}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</div></div>
            </li>))}
        </ol>)}
      <form onSubmit={save} className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">Change salary</div>
        <p className="text-xs text-slate-500">The old salary is kept for months before the new date, so past payroll doesn't change.</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-slate-500">Paid by<select value={f.salaryType} onChange={(e) => setF({ ...f, salaryType: e.target.value })} className={cn(input, "mt-1")}><option value="monthly">Month</option><option value="daily">Day</option></select></label>
          <label className="text-xs text-slate-500">{f.salaryType === "daily" ? "Daily rate (₹)" : "Monthly salary (₹)"}<input required type="number" min="0" step="1" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} className={cn(input, "mt-1 tabular-nums")} data-testid="hr-salary-amount" /></label>
          <label className="text-xs text-slate-500">Paid leaves a month<input type="number" min="0" max="31" value={f.paidLeaves} onChange={(e) => setF({ ...f, paidLeaves: e.target.value })} className={cn(input, "mt-1")} /></label>
          <label className="text-xs text-slate-500">Starts from<input type="date" required value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} className={cn(input, "mt-1")} /></label>
        </div>
        <button disabled={busy || !f.amount} className={primary} data-testid="hr-salary-save">{busy ? "Saving…" : "Save salary"}</button>
      </form>
    </div>
  );
}

function BankTab({ emp }) {
  const [f, setF] = useState(null); const [busy, setBusy] = useState(false);
  useEffect(() => { getBankDetails(emp.id).then((b) => setF({ bankName: b?.bank_name || "", account: b?.account_number || "", ifsc: b?.ifsc || "" })).catch((e) => toast.error(e.message)); }, [emp.id]);
  if (!f) return <Loading />;
  const save = async (e) => { e.preventDefault(); setBusy(true); try { await setBankDetails({ employeeId: emp.id, ...f }); toast.success("Bank details saved"); } catch (err) { toast.error(err.message); } finally { setBusy(false); } };
  return (
    <form onSubmit={save} className="space-y-3">
      <label className="block text-xs text-slate-500">Bank<input value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} className={cn(input, "mt-1")} /></label>
      <label className="block text-xs text-slate-500">Account number<input value={f.account} onChange={(e) => setF({ ...f, account: e.target.value.replace(/\s/g, "") })} inputMode="numeric" className={cn(input, "mt-1 tabular-nums")} /></label>
      <label className="block text-xs text-slate-500">IFSC<input value={f.ifsc} onChange={(e) => setF({ ...f, ifsc: e.target.value.toUpperCase() })} maxLength={11} className={cn(input, "mt-1 uppercase tracking-wider")} /></label>
      <p className="text-xs text-slate-400">Viewing and changing bank details is recorded.</p>
      <button disabled={busy} className={primary}>{busy ? "Saving…" : "Save bank details"}</button>
    </form>
  );
}

function ProfileTab({ emp, onSaved }) {
  const [f, setF] = useState({ full_name: emp.full_name || "", phone: emp.phone || "", designation: emp.designation || "", department: emp.department || "", employee_code: emp.employee_code || "", joining_date: emp.joining_date || "", status: emp.status });
  const [busy, setBusy] = useState(false);
  const save = async (e) => { e.preventDefault(); setBusy(true); try { await updateEmployee(emp.id, { ...f, joining_date: f.joining_date || null, employee_code: f.employee_code || null }); toast.success("Profile saved"); onSaved(); } catch (err) { toast.error(err.message); } finally { setBusy(false); } };
  const field = (k, label, props = {}) => <label className="block text-xs text-slate-500">{label}<input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={cn(input, "mt-1")} {...props} /></label>;
  return (
    <form onSubmit={save} className="space-y-3">
      {field("full_name", "Full name", { required: true })}
      <div className="grid grid-cols-2 gap-3">{field("phone", "Phone", { inputMode: "tel" })}{field("employee_code", "Employee code")}{field("designation", "Designation")}{field("department", "Department")}{field("joining_date", "Joined on", { type: "date" })}
        <label className="block text-xs text-slate-500">Status<select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} className={cn(input, "mt-1")}><option value="active">Active</option><option value="inactive">Former staff</option></select></label></div>
      <button disabled={busy} className={primary}>{busy ? "Saving…" : "Save profile"}</button>
    </form>
  );
}

function PinTab({ emp }) {
  const [code, setCode] = useState(null); const [busy, setBusy] = useState(false); const [copied, setCopied] = useState(false);
  if (!emp.profile_id) return <p className="text-sm text-slate-500">This person has no BMS login, so there is no HR PIN to reset.</p>;
  const make = async () => { setBusy(true); try { setCode(await issuePinCode(emp.profile_id)); } catch (e) { toast.error(/recovery/.test(e.message) ? "Use your own recovery codes to reset your PIN." : e.message); } finally { setBusy(false); } };
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600 dark:text-slate-300">Make a one-time code for {titleCase(emp.full_name).split(" ")[0]} to set a new HR PIN. Their old PIN stops working straight away. The code works once and expires in 24 hours — hand it over in person or by phone.</p>
      {code ? (
        <div className="rounded-xl bg-[#16213E] p-5 text-white" data-testid="hr-issued-code">
          <div className="text-xs text-white/60">One-time code</div>
          <div className="mt-1 flex items-center justify-between gap-3"><div className="font-display text-3xl font-bold tracking-[0.3em]">{code}</div>
            <button onClick={async () => { await navigator.clipboard.writeText(code); setCopied(true); }} className="h-9 w-9 grid place-items-center rounded-lg ring-1 ring-white/20 hover:bg-white/10" aria-label="Copy code">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}</button></div>
          <div className="mt-3 text-xs text-white/50">You won't see this code again after closing this panel.</div>
        </div>
      ) : <button onClick={make} disabled={busy} className={cn(primary, "inline-flex items-center gap-2")} data-testid="hr-issue-code"><KeyRound className="h-4 w-4" />{busy ? "Making code…" : "Make one-time code"}</button>}
    </div>
  );
}
