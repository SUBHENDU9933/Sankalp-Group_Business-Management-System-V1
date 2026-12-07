import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Lock, LogOut, Landmark, ChevronLeft, ChevronRight, KeyRound, CalendarPlus, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { STATUS, STATUS_ORDER, StatusChip, monthName, useSelfie } from "@/components/hr/hrUi";
import { useHrUnlock } from "@/components/hr/HrGate";
import PinDots from "@/components/hr/PinDots";
import { titleCase } from "@/pages/hr/HrAttendancePage";
import HrPayslipPage from "@/pages/hr/HrPayslipPage";
import { ApplyLeaveForm, LeaveState, leaveSpan } from "@/pages/hr/HrLeavePage";
import { myEmployee, attendanceRange, liveSalary, payrollHistory, getCompensation, getBankDetails, ledgerEntries, changePin, leaveRequests, cancelMyLeave, monthRange, istNow, todayIST, inr, timeIST } from "@/services/hrService";

function Top({ title, sub }) {
  const { expiresAt, lock } = useHrUnlock();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = Math.max(0, expiresAt - now);
  return (
    <header className="bg-[#16213E] text-white px-5 pt-[calc(20px+env(safe-area-inset-top))] pb-6">
      <div className="flex items-center justify-between">
        <span className="text-xs text-white/50 tabular-nums">Locks in {Math.floor(left / 60000)}:{String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}</span>
        <button onClick={lock} className="h-8 px-3 rounded-full bg-white/10 text-xs font-medium inline-flex items-center gap-1.5"><Lock className="h-3.5 w-3.5" />Lock</button>
      </div>
      <h1 className="mt-4 font-display text-[26px] font-bold tracking-tight">{title}</h1>
      {sub && <p className="mt-1 text-sm text-white/55">{sub}</p>}
    </header>
  );
}

const Box = ({ children, className }) => <section className={cn("rounded-3xl bg-white p-5 ring-1 ring-slate-200/70", className)}>{children}</section>;
const Spin = () => <div className="py-16 text-center text-sm text-slate-400">Loading…</div>;

function useMe() {
  const { profile } = useAuth();
  const [me, setMe] = useState(undefined);
  useEffect(() => { myEmployee(profile.id).then((e) => setMe(e || null)).catch((e) => { toast.error(e.message); setMe(null); }); }, [profile.id]);
  return me;
}

export function HrMAttendance() {
  const me = useMe();
  const now = istNow();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const r = monthRange(ym.y, ym.m);
  useEffect(() => { if (!me) return; setRows(null); attendanceRange(r.from, r.to, me.id).then(setRows).catch((e) => { toast.error(e.message); setRows([]); }); }, [me, r.from, r.to]);
  const go = (d) => { let m = ym.m + d, y = ym.y; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } setYm({ y, m }); setOpen(null); };
  const atMax = ym.y === now.getFullYear() && ym.m === now.getMonth() + 1;
  const map = new Map((rows || []).map((x) => [x.date, x]));
  const first = new Date(`${r.from}T00:00:00`).getDay();
  const today = todayIST();

  return (
    <div>
      <Top title="Attendance" />
      <div className="px-4 -mt-2 space-y-4 pt-4">
        <Box>
          <div className="flex items-center justify-between mb-4">
            <button onClick={() => go(-1)} className="h-10 w-10 grid place-items-center rounded-full bg-slate-50" aria-label="Previous month"><ChevronLeft className="h-5 w-5" /></button>
            <div className="font-semibold text-slate-900">{monthName(ym.m)} {ym.y}</div>
            <button onClick={() => go(1)} disabled={atMax} className="h-10 w-10 grid place-items-center rounded-full bg-slate-50 disabled:opacity-30" aria-label="Next month"><ChevronRight className="h-5 w-5" /></button>
          </div>
          {me === null ? <p className="text-sm text-slate-500">No HR record is linked to your login.</p> : !rows ? <Spin /> : (<>
            <div className="grid grid-cols-7 gap-1.5" data-testid="hr-app-calendar">
              {["S", "M", "T", "W", "T", "F", "S"].map((w, i) => <div key={i} className="text-center text-[11px] text-slate-400 pb-1">{w}</div>)}
              {Array.from({ length: first }).map((_, i) => <div key={`b${i}`} />)}
              {Array.from({ length: r.days }, (_, i) => {
                const date = `${r.from.slice(0, 8)}${String(i + 1).padStart(2, "0")}`; const a = map.get(date);
                return <button key={date} disabled={!a} onClick={() => setOpen(a)}
                  className={cn("aspect-square rounded-xl grid place-items-center text-[13px] tabular-nums",
                    a ? cn(STATUS[a.status]?.cell, "text-white font-semibold", a.under_review && "opacity-50") : date > today ? "text-slate-300" : "text-slate-500 ring-1 ring-inset ring-slate-200",
                    date === today && "ring-2 ring-[#16213E] ring-offset-2", open?.id && open.id === a?.id && "scale-105 ring-2 ring-blue-600 ring-offset-2")}>{i + 1}</button>;
              })}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              {STATUS_ORDER.map((s) => <span key={s} className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset", STATUS[s].chip)}>{STATUS[s].label}<b className="tabular-nums">{rows.filter((x) => x.status === s).length}</b></span>)}
            </div>
          </>)}
        </Box>
        {open && <DayCard row={open} />}
        {me && <LeaveBox me={me} />}
      </div>
    </div>
  );
}

function LeaveBox({ me }) {
  const [rows, setRows] = useState(null);
  const [asking, setAsking] = useState(false);
  const load = useCallback(() => leaveRequests(me.id).then(setRows).catch(() => setRows([])), [me.id]);
  useEffect(() => { load(); }, [load]);
  return (
    <Box className="p-0" data-testid="hr-app-leave">
      <div className="flex items-center justify-between px-5 pt-5 pb-3">
        <h2 className="font-semibold text-slate-900">Leave</h2>
        {!asking && <button onClick={() => setAsking(true)} className="h-9 inline-flex items-center gap-1.5 rounded-full bg-[#16213E] px-4 text-sm font-semibold text-white"><CalendarPlus className="h-4 w-4" />Ask for leave</button>}
        {asking && <button onClick={() => setAsking(false)} className="h-9 w-9 grid place-items-center rounded-full bg-slate-100" aria-label="Close"><X className="h-4 w-4" /></button>}
      </div>
      {asking && <div className="px-5 pb-5"><ApplyLeaveForm compact onDone={() => { setAsking(false); load(); }} /></div>}
      {rows && rows.length === 0 && !asking && <p className="px-5 pb-5 text-sm text-slate-500">No leave requests yet.</p>}
      {rows && rows.length > 0 && <ul>{rows.slice(0, 8).map((r) => (
        <li key={r.id} className="flex items-start justify-between gap-3 px-5 py-3.5 border-t border-slate-100">
          <div><div className="font-medium text-slate-900 tabular-nums">{leaveSpan(r)}</div><div className="text-xs text-slate-500">{r.reason}{r.decision_note ? ` — ${r.decision_note}` : ""}</div></div>
          <div className="flex flex-col items-end gap-1"><LeaveState s={r.status} />
            {r.status === "pending" && <button onClick={async () => { try { await cancelMyLeave(r.id); load(); } catch (e) { toast.error(e.message); } }} className="text-xs text-slate-500">Cancel</button>}</div>
        </li>))}</ul>}
    </Box>
  );
}

function DayCard({ row }) {
  const selfie = useSelfie(row);
  return (
    <Box>
      <div className="text-sm text-slate-500">{new Date(`${row.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</div>
      <div className="mt-3 flex gap-4">
        {selfie ? <img src={selfie} alt="Check-in selfie" className="h-20 w-20 rounded-2xl object-cover" /> : <div className="h-20 w-20 rounded-2xl bg-slate-100" />}
        <div className="space-y-1.5 text-sm">
          <StatusChip status={row.status} />
          <div className="text-slate-900 font-semibold tabular-nums">{row.check_in_at ? `Checked in ${timeIST(row.check_in_at)}` : "No check-in"}</div>
          {row.location_label && <div className="text-slate-500">{row.location_label}</div>}
          {row.under_review && <div className="text-amber-700">Waiting for admin review</div>}
          {row.is_admin_entry && <div className="text-slate-500">Marked by admin</div>}
        </div>
      </div>
    </Box>
  );
}

export function HrMPay() {
  const me = useMe();
  const now = istNow(); const y = now.getFullYear(); const m = now.getMonth() + 1;
  const [d, setD] = useState(null);
  useEffect(() => {
    if (!me) return;
    Promise.all([liveSalary(me.id, y, m), payrollHistory(me.id), ledgerEntries(me.id)])
      .then(([s, slips, khata]) => setD({ s, slips, khata })).catch((e) => { toast.error(e.message); setD({ slips: [], khata: [] }); });
  }, [me, y, m]);
  return (
    <div>
      <Top title="Pay" sub="Only you and an administrator can see this." />
      <div className="px-4 pt-4 space-y-4">
        {me === null ? <Box><p className="text-sm text-slate-500">No HR record is linked to your login.</p></Box> : !d ? <Spin /> : (<>
          <section className="rounded-3xl bg-white p-5 ring-1 ring-slate-200/70" data-testid="hr-app-pay">
            <div className="text-sm text-slate-500">Earned in {monthName(m)} so far</div>
            <div className="mt-1 font-display text-[40px] leading-none font-bold tracking-tight tabular-nums text-slate-900">{inr(d.s?.net_live)}</div>
            <dl className="mt-5 grid grid-cols-2 gap-4 text-sm border-t border-slate-100 pt-4">
              <div><dt className="text-slate-500">Paid days</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{Number(d.s?.present_days || 0) + 0.5 * Number(d.s?.half_days || 0)}</dd></div>
              <div><dt className="text-slate-500">Advance</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{inr(d.s?.advance)}</dd></div>
              <div><dt className="text-slate-500">Already paid</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{inr(d.s?.paid_amount)}</dd></div>
              <div><dt className="text-slate-500">Still to pay</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{inr(d.s?.outstanding)}</dd></div>
            </dl>
            <p className="mt-4 text-xs text-slate-400">Counted up to today. The final figure is set when payroll is generated.</p>
          </section>
          <Box className="p-0">
            <h2 className="px-5 pt-5 pb-2 font-semibold text-slate-900">Payslips</h2>
            {d.slips.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-500">No payslips yet.</p> : (
              <ul>{d.slips.map((p) => (
                <li key={p.id} className="border-t border-slate-100"><Link to={`/hr/payslip/${p.id}`} className="flex items-center justify-between px-5 py-3.5 active:bg-slate-50">
                  <div><div className="font-medium text-slate-900">{monthName(p.month)} {p.year}</div><div className="text-xs text-slate-400">{Number(p.present_days) + 0.5 * Number(p.half_days || 0)} paid days · {p.status === "paid" ? "paid" : "not paid yet"}</div></div>
                  <div className="flex items-center gap-2"><span className="font-semibold tabular-nums text-slate-900">{inr(p.net_salary)}</span><ChevronRight className="h-4 w-4 text-slate-300" /></div>
                </Link></li>))}</ul>)}
          </Box>
          <Box className="p-0">
            <h2 className="px-5 pt-5 pb-2 font-semibold text-slate-900">Khata</h2>
            {d.khata.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-500">No payments recorded yet.</p> : (
              <ul>{d.khata.slice(0, 12).map((k) => (
                <li key={k.id} className="flex items-center justify-between px-5 py-3.5 border-t border-slate-100">
                  <div><div className="font-medium text-slate-900">{k.entry_type === "disbursement" ? "Salary paid" : titleCase(k.entry_type)}{k.paid_for_month ? ` · ${monthName(k.paid_for_month).slice(0, 3)}` : ""}</div><div className="text-xs text-slate-400">{new Date(`${k.entry_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}{k.payment_mode ? ` · ${String(k.payment_mode).toUpperCase()}` : ""}</div></div>
                  <div className="font-semibold tabular-nums text-slate-900">{inr(k.amount)}</div>
                </li>))}</ul>)}
          </Box>
        </>)}
      </div>
    </div>
  );
}

export function HrMMe() {
  const { signOut } = useAuth();
  const me = useMe();
  const [extra, setExtra] = useState(null);
  const [pinOpen, setPinOpen] = useState(false);
  useEffect(() => { if (!me) return; Promise.all([getCompensation(me.id), getBankDetails(me.id)]).then(([c, b]) => setExtra({ comp: c[0], bank: b })).catch(() => setExtra({})); }, [me]);
  const row = (k, v) => <div className="flex items-center justify-between py-3 border-t border-slate-100 first:border-0"><span className="text-slate-500">{k}</span><span className="text-slate-900 text-right">{v || "—"}</span></div>;
  return (
    <div>
      <Top title={me ? titleCase(me.full_name) : "Me"} sub={me ? titleCase(me.designation) : ""} />
      <div className="px-4 pt-4 space-y-4">
        {me === undefined ? <Spin /> : me === null ? <Box><p className="text-sm text-slate-500">No HR record is linked to your login.</p></Box> : (<>
          <Box className="text-sm">
            {row("Employee code", me.employee_code)}
            {row("Joined", me.joining_date && new Date(`${me.joining_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }))}
            {row("Phone", me.phone)}
            {row("Salary", extra?.comp ? (extra.comp.salary_type === "daily" ? `${inr(extra.comp.daily_rate)} a day` : `${inr(extra.comp.monthly_salary)} a month`) : extra ? "—" : "…")}
            {row("Paid leave", extra?.comp ? `${extra.comp.paid_leaves_per_month} days a month` : null)}
            {row(<span className="inline-flex items-center gap-1.5"><Landmark className="h-3.5 w-3.5" />Bank</span>, extra?.bank?.account_number ? `${extra.bank.bank_name || "Account"} ••••${String(extra.bank.account_number).slice(-4)}` : extra ? "Not added" : "…")}
          </Box>
          <p className="px-2 text-xs text-slate-400">Something wrong? Tell an administrator — only they can change these details.</p>
          <Box className="p-0">
            <button onClick={() => setPinOpen((v) => !v)} className="w-full flex items-center gap-3 px-5 py-4 text-left"><KeyRound className="h-5 w-5 text-slate-500" /><span className="flex-1 font-medium text-slate-900">Change HR PIN</span></button>
            {pinOpen && <ChangePin onDone={() => setPinOpen(false)} />}
            <button onClick={signOut} className="w-full flex items-center gap-3 px-5 py-4 text-left border-t border-slate-100 text-rose-600"><LogOut className="h-5 w-5" /><span className="font-medium">Sign out</span></button>
          </Box>
        </>)}
      </div>
    </div>
  );
}

function ChangePin({ onDone }) {
  const [step, setStep] = useState(0); const [oldPin, setOld] = useState(""); const [a, setA] = useState(""); const [b, setB] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const labels = ["Current PIN", "New PIN", "New PIN again"];
  const vals = [oldPin, a, b]; const sets = [setOld, setA, setB];
  const done = async (v) => {
    setErr("");
    if (step === 0) { setStep(1); return; }
    if (step === 1) { if (/^(\d)\1{5}$/.test(v) || v === "123456" || v === "654321") { setErr("Too easy to guess. Pick another."); setA(""); return; } setStep(2); return; }
    if (v !== a) { setErr("The new PINs don't match."); setA(""); setB(""); setStep(1); return; }
    setBusy(true);
    try { const r = await changePin(oldPin, v); if (r?.ok) { toast.success("HR PIN changed"); onDone(); } else { setErr(r?.reason === "wrong_pin" ? "Current PIN is wrong." : "Couldn't change the PIN."); setOld(""); setA(""); setB(""); setStep(0); } }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="mx-4 mb-4 rounded-2xl bg-[#16213E] p-4 text-white">
      <div className="mb-3 text-sm text-white/70">{labels[step]}</div>
      <PinDots key={step} value={vals[step]} onChange={(v) => { sets[step](v); setErr(""); }} onComplete={done} disabled={busy} error={err} testid={`hr-app-pin-${step}`} />
      <div className="mt-2 min-h-[20px] text-sm text-rose-300" aria-live="polite">{err}</div>
    </div>
  );
}

export function HrMPayslip() {
  return <div className="px-3 pt-[calc(12px+env(safe-area-inset-top))] pb-28 bg-slate-100 min-h-full"><HrPayslipPage backTo="/hr/pay" /></div>;
}
