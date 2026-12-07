import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { MapPin, Clock, UserCog, X, Plus, AlertTriangle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { STATUS, STATUS_ORDER, StatusChip, MonthPicker, Panel, Loading, Empty, monthName, useSelfie } from "@/components/hr/hrUi";
import { attendanceRange, listEmployees, holidaysRange, monthRange, istNow, todayIST, timeIST, reviewQueue, reviewAttendance, markAttendance } from "@/services/hrService";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

const WEEKDAY = ["S", "M", "T", "W", "T", "F", "S"];

export default function HrAttendancePage() {
  const { isAdmin, isRM } = useAuth();
  const now = istNow();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const [people, setPeople] = useState(null);
  const [rows, setRows] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [showInactive, setShowInactive] = useState(false);
  const [picked, setPicked] = useState(null);
  const [queue, setQueue] = useState([]);
  const [entry, setEntry] = useState(null); // { employeeId, date } for an admin entry
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((n) => n + 1);
  const range = monthRange(ym.y, ym.m);
  const today = todayIST();

  useEffect(() => {
    let alive = true;
    setPeople(null);
    Promise.all([listEmployees(), attendanceRange(range.from, range.to), holidaysRange(range.from, range.to)])
      .then(([e, a, h]) => { if (!alive) return; setPeople(e || []); setRows(a || []); setHolidays(h || []); })
      .catch((e) => { toast.error(e.message); setPeople([]); });
    if (isAdmin) reviewQueue().then((q) => alive && setQueue(q || [])).catch(() => {});
    return () => { alive = false; };
  }, [range.from, range.to, reload, isAdmin]);

  const byKey = useMemo(() => { const m = new Map(); rows.forEach((r) => m.set(`${r.employee_id}|${r.date}`, r)); return m; }, [rows]);
  const holidaySet = useMemo(() => new Map(holidays.map((h) => [h.holiday_date, h.title])), [holidays]);
  const days = Array.from({ length: range.days }, (_, i) => {
    const date = `${range.from.slice(0, 8)}${String(i + 1).padStart(2, "0")}`;
    return { n: i + 1, date, wd: new Date(`${date}T00:00:00`).getDay(), future: date > today };
  });
  const visible = (people || []).filter((p) => showInactive || p.status === "active" || rows.some((r) => r.employee_id === p.id));
  const totals = (pid) => STATUS_ORDER.reduce((acc, s) => ({ ...acc, [s]: rows.filter((r) => r.employee_id === pid && r.status === s).length }), {});
  const teamView = isAdmin || isRM;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">{teamView ? "Team attendance" : "My attendance"}</h2>
          <p className="text-sm text-slate-500 mt-0.5">{teamView ? (isAdmin ? "Everyone, day by day. Select a day to see the check-in." : "You and the REs in your team. Select a day to see the check-in.") : "Select a day to see your check-in."}</p>
        </div>
        <div className="flex items-center gap-3">
          {isAdmin && <button onClick={() => setEntry({ employeeId: "", date: today })} className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-[#16213E] px-3 text-sm font-semibold text-white hover:bg-[#1f2d52]" data-testid="hr-add-entry"><Plus className="h-4 w-4" />Admin entry</button>}
          {isAdmin && <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="accent-[#16213E]" />Show former staff</label>}
          <MonthPicker year={ym.y} month={ym.m} onChange={(y, m) => setYm({ y, m })} maxYear={now.getFullYear()} maxMonth={now.getMonth() + 1} />
        </div>
      </div>

      {isAdmin && queue.length > 0 && <ReviewQueue queue={queue} people={people || []} onDone={refresh} />}

      <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-300" aria-label="Legend">
        {STATUS_ORDER.map((s) => <span key={s} className="inline-flex items-center gap-1.5"><span className={cn("h-3 w-3 rounded-[3px]", STATUS[s].cell)} />{STATUS[s].label}</span>)}
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-[3px] ring-1 ring-inset ring-slate-300 dark:ring-slate-600" />No entry</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-[3px] bg-emerald-500 grid place-items-center"><span className="h-1 w-1 rounded-full bg-white" /></span>Marked by admin</span>
      </div>

      <Panel bodyClass="p-0">
        {!people ? <Loading /> : visible.length === 0 ? <Empty>No one to show for {monthName(ym.m)}.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm" data-testid="hr-attendance-matrix">
              <thead>
                <tr className="text-[11px] text-slate-500">
                  <th scope="col" className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-5 py-3 text-left font-medium min-w-[200px]">Person</th>
                  {days.map((d) => <th key={d.n} scope="col" className={cn("px-0 py-2 font-medium text-center w-[26px]", (d.wd === 0) && "text-rose-500", d.date === today && "text-[#16213E] dark:text-blue-300")}>
                    <div className="leading-none">{WEEKDAY[d.wd]}</div><div className={cn("mt-1 leading-none tabular-nums", d.date === today && "font-bold")}>{d.n}</div></th>)}
                  {STATUS_ORDER.map((s) => <th key={s} scope="col" className="px-2 py-3 font-medium text-right tabular-nums" title={STATUS[s].label}>{STATUS[s].short}</th>)}
                </tr>
              </thead>
              <tbody>
                {visible.map((p) => {
                  const t = totals(p.id);
                  return (
                    <tr key={p.id} className="border-t border-slate-100 dark:border-slate-800">
                      <th scope="row" className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-5 py-2.5 text-left font-normal">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[180px]">{titleCase(p.full_name)}</div>
                        <div className="text-xs text-slate-400 truncate max-w-[180px]">{p.status === "inactive" ? "Former staff" : (p.designation ? titleCase(p.designation) : "")}</div>
                      </th>
                      {days.map((d) => {
                        const r = byKey.get(`${p.id}|${d.date}`);
                        const hol = holidaySet.get(d.date);
                        return (
                          <td key={d.n} className="p-[3px] text-center">
                            <button
                              disabled={!r && (!isAdmin || d.future)}
                              onClick={() => (r ? setPicked({ person: p, row: r }) : isAdmin && !d.future && setEntry({ employeeId: p.id, date: d.date }))}
                              title={r ? `${STATUS[r.status]?.label || r.status} · ${d.date}` : hol ? hol : d.future ? "" : isAdmin ? "No entry — click to add" : "No entry"}
                              className={cn("block h-[22px] w-[22px] rounded-[4px] mx-auto transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16213E]",
                                r ? cn(STATUS[r.status]?.cell || "bg-slate-300", "hover:scale-110 grid place-items-center", r.under_review && "opacity-50")
                                  : hol ? "bg-slate-200 dark:bg-slate-700" : d.future ? "" : "ring-1 ring-inset ring-slate-200 dark:ring-slate-700",
                                picked?.row?.id && picked.row.id === r?.id && "scale-110 ring-2 ring-blue-600 ring-offset-2 dark:ring-offset-slate-900")}
                              data-testid={`hr-att-cell-${d.n}`}
                            >{r?.is_admin_entry && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-white" />}<span className="sr-only">{r ? `${STATUS[r.status]?.label}${r.is_admin_entry ? ", marked by admin" : ""}` : "No entry"}</span></button>
                          </td>
                        );
                      })}
                      {STATUS_ORDER.map((s) => <td key={s} className="px-2 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300">{t[s] || <span className="text-slate-300 dark:text-slate-600">0</span>}</td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {picked && <CheckInDetail picked={picked} isAdmin={isAdmin} onClose={() => setPicked(null)} onChanged={(row) => { setPicked({ ...picked, row }); refresh(); }} />}
      {entry && <AdminEntryDialog entry={entry} people={(people || []).filter((p) => p.status === "active" || p.id === entry.employeeId)} onClose={() => setEntry(null)} onSaved={() => { setEntry(null); refresh(); }} />}
    </div>
  );
}

function CheckInDetail({ picked, onClose, isAdmin, onChanged }) {
  const { person, row } = picked;
  const selfie = useSelfie(row);
  const [zoom, setZoom] = useState(false);
  return (
    <Panel title={`${titleCase(person.full_name)} · ${new Date(`${row.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}`}
      action={<button onClick={onClose} className="h-8 w-8 grid place-items-center rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800" aria-label="Close"><X className="h-4 w-4" /></button>}>
      <div className="flex flex-col sm:flex-row gap-5" data-testid="hr-checkin-detail">
        {selfie ? <button onClick={() => setZoom(true)} className="shrink-0 h-32 w-32 overflow-hidden rounded-xl ring-1 ring-slate-200 dark:ring-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16213E]" aria-label="Enlarge selfie"><img src={selfie} alt={`Check-in selfie of ${person.full_name}`} className="h-full w-full object-cover" /></button>
          : <div className="shrink-0 h-32 w-32 rounded-xl bg-slate-50 dark:bg-slate-800 grid place-items-center text-xs text-slate-400 text-center px-3">No selfie</div>}
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm content-start">
          <dt className="text-slate-500">Status</dt><dd><StatusChip status={row.status} />{row.under_review && <span className="ml-2 text-xs text-amber-600">Under review — not counted in pay</span>}</dd>
          <dt className="text-slate-500 inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />Check-in</dt><dd className="text-slate-900 dark:text-slate-100 tabular-nums">{timeIST(row.check_in_at)}</dd>
          <dt className="text-slate-500 inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />Place</dt><dd className="text-slate-900 dark:text-slate-100">{row.location_label || "—"}{row.distance_m != null && <span className="text-slate-400"> · {Math.round(row.distance_m)} m from office</span>}</dd>
          {row.is_admin_entry && <><dt className="text-slate-500 inline-flex items-center gap-1.5"><UserCog className="h-3.5 w-3.5" />Entry</dt><dd className="text-slate-900 dark:text-slate-100">Marked by admin</dd></>}
          {row.notes && <><dt className="text-slate-500">Note</dt><dd className="text-slate-700 dark:text-slate-300">{row.notes}</dd></>}
        </dl>
      </div>
      {isAdmin && <AdminRowActions row={row} onChanged={onChanged} />}
      {zoom && selfie && <div role="dialog" aria-modal className="fixed inset-0 z-50 bg-slate-950/80 grid place-items-center p-6" onClick={() => setZoom(false)}>
        <img src={selfie} alt={`Check-in selfie of ${person.full_name}`} className="max-h-[85vh] max-w-[90vw] rounded-2xl shadow-2xl" /></div>}
    </Panel>
  );
}

export const titleCase = (s) => (s || "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

const EDITABLE = ["present", "late", "half_day", "paid_leave", "absent"];

function AdminRowActions({ row, onChanged }) {
  const [status, setStatus] = useState(row.status);
  const [busy, setBusy] = useState(false);
  useEffect(() => setStatus(row.status), [row.id, row.status]);
  const go = async (s) => {
    setBusy(true);
    try { const r = await reviewAttendance(row.id, s === row.status ? null : s); toast.success(row.under_review ? "Counted in pay" : "Status changed"); onChanged(r); }
    catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-slate-100 dark:border-slate-800 pt-4" data-testid="hr-row-actions">
      {row.under_review && <span className="inline-flex items-center gap-1.5 text-sm text-amber-700"><AlertTriangle className="h-4 w-4" />Not counted in pay yet</span>}
      <label className="inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">Status
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-sm">{EDITABLE.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}</select></label>
      <button disabled={busy || (!row.under_review && status === row.status)} onClick={() => go(status)} className="h-9 rounded-lg bg-[#16213E] px-4 text-sm font-semibold text-white disabled:opacity-40">
        {busy ? "Saving…" : row.under_review ? (status === row.status ? "Count it" : `Count as ${STATUS[status].label.toLowerCase()}`) : "Change status"}</button>
    </div>
  );
}

function ReviewQueue({ queue, people, onDone }) {
  const name = (id) => titleCase(people.find((p) => p.id === id)?.full_name || "—");
  const [busy, setBusy] = useState(null);
  const act = async (r, s) => { setBusy(r.id); try { await reviewAttendance(r.id, s); toast.success(`${name(r.employee_id)} — ${s ? STATUS[s].label.toLowerCase() : "counted"}`); onDone(); } catch (e) { toast.error(e.message); } finally { setBusy(null); } };
  return (
    <Panel title={`Waiting for your review · ${queue.length}`} bodyClass="p-0" className="border-amber-200 dark:border-amber-900">
      <p className="px-5 pt-3 text-sm text-slate-500">These check-ins were outside the office area, had no location, or came too late. They don't count in pay until you decide.</p>
      <ul className="mt-2" data-testid="hr-review-queue">
        {queue.slice(0, 8).map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 border-t border-slate-100 dark:border-slate-800">
            <div className="min-w-[180px] flex-1">
              <div className="font-medium text-slate-900 dark:text-slate-100">{name(r.employee_id)}</div>
              <div className="text-xs text-slate-500">{new Date(`${r.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })} · {timeIST(r.check_in_at)} · {r.location_label || "no location"}</div>
            </div>
            <StatusChip status={r.status} />
            <div className="flex gap-2">
              <button disabled={busy === r.id} onClick={() => act(r, null)} className="h-8 rounded-lg bg-[#16213E] px-3 text-xs font-semibold text-white disabled:opacity-50">Count as {STATUS[r.status]?.label.toLowerCase()}</button>
              {r.status !== "absent" && <button disabled={busy === r.id} onClick={() => act(r, "absent")} className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium text-rose-700 dark:text-rose-400 disabled:opacity-50">Mark absent</button>}
            </div>
          </li>))}
      </ul>
      {queue.length > 8 && <p className="px-5 py-3 text-xs text-slate-400 border-t border-slate-100 dark:border-slate-800">{queue.length - 8} more — open a day in the grid to review it.</p>}
    </Panel>
  );
}

function AdminEntryDialog({ entry, people, onClose, onSaved }) {
  const [f, setF] = useState({ employeeId: entry.employeeId, date: entry.date, status: "present", note: "" });
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault(); if (!f.employeeId) { toast.error("Choose a person"); return; }
    setBusy(true);
    try { await markAttendance(f.employeeId, f.date, f.status, f.note); toast.success("Admin entry saved"); onSaved(); } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  const field = "mt-1 h-10 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm";
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle className="font-display">Admin entry</DialogTitle>
          <DialogDescription>For a day someone couldn't check in from their phone. It's marked as an admin entry and counts in pay straight away.</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-3" data-testid="hr-entry-form">
          <label className="block text-xs text-slate-500">Person<select required value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })} className={field}><option value="">Choose…</option>{people.map((p) => <option key={p.id} value={p.id}>{titleCase(p.full_name)}</option>)}</select></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs text-slate-500">Date<input type="date" required max={todayIST()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={field} /></label>
            <label className="block text-xs text-slate-500">Status<select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} className={field}>{EDITABLE.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}</select></label>
          </div>
          <label className="block text-xs text-slate-500">Reason (optional)<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. phone not working" className={field} /></label>
          <p className="text-xs text-slate-400">If the day already has a check-in, this replaces its status.</p>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="h-10 rounded-lg border border-slate-200 dark:border-slate-700 px-4 text-sm font-medium">Cancel</button>
            <button disabled={busy} className="h-10 rounded-lg bg-[#16213E] px-4 text-sm font-semibold text-white disabled:opacity-50" data-testid="hr-entry-save">{busy ? "Saving…" : "Save entry"}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
