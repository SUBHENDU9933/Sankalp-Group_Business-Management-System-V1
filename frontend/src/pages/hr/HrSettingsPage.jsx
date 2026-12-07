import { useEffect, useState } from "react";
import { toast } from "sonner";
import { MapPin, Crosshair, BellRing, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { Panel, Loading } from "@/components/hr/hrUi";
import { officeSettingsHistory, saveOfficeSettings, getSwitch, setSwitch, todayIST } from "@/services/hrService";

const input = "h-10 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#16213E]/30 focus:border-[#16213E] tabular-nums";
const t12 = (t) => (t ? new Date(`2000-01-01T${t}`).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "—");
const addMin = (t, m) => { if (!t) return "—"; const d = new Date(`2000-01-01T${t}`); d.setMinutes(d.getMinutes() + Number(m || 0)); return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }); };
const fmtDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function HrSettingsPage() {
  const [hist, setHist] = useState(null);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [locBusy, setLocBusy] = useState(false);
  const [rem, setRem] = useState(null);

  const load = async () => {
    try {
      const [h, s] = await Promise.all([officeSettingsHistory(), getSwitch("checkin_reminders")]);
      setHist(h); setRem(s);
      const c = h.find((x) => x.effective_from <= todayIST()) || h[0];
      setF({ effectiveFrom: todayIST(), lat: c?.office_lat ?? "", lng: c?.office_lng ?? "", radius: c?.office_radius_m ?? 100,
        inTime: (c?.office_in_time || "09:30:00").slice(0, 5), outTime: (c?.office_out_time || "18:30:00").slice(0, 5),
        late: c?.late_after_min ?? 60, half: c?.half_day_after_min ?? 90, absent: c?.absent_after_min ?? 151,
        paidLeaves: c?.default_paid_leaves_per_month ?? 4, reminder: c?.checkin_reminder_after_min ?? 15, retention: c?.selfie_retention_months ?? 6, mapUrl: c?.map_url || "" });
    } catch (e) { toast.error(e.message); setHist([]); }
  };
  useEffect(() => { load(); }, []);

  if (!hist || !f) return <Loading />;
  const current = hist.find((x) => x.effective_from <= todayIST());
  const upcoming = hist.filter((x) => x.effective_from > todayIST());
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const useHere = () => {
    if (!navigator.geolocation) { toast.error("This browser can't share location."); return; }
    setLocBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setF((x) => ({ ...x, lat: p.coords.latitude.toFixed(7), lng: p.coords.longitude.toFixed(7) })); setLocBusy(false); toast.success(`Location set (±${Math.round(p.coords.accuracy)} m). Stand inside the office when you do this.`); },
      () => { setLocBusy(false); toast.error("Couldn't get your location. Allow location for this site and try again."); },
      { enableHighAccuracy: true, timeout: 20000 });
  };

  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await saveOfficeSettings({ ...f, inTime: `${f.inTime}:00`, outTime: `${f.outTime}:00` }); toast.success(`Settings saved — they apply from ${fmtDate(f.effectiveFrom)}`); await load(); }
    catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  const toggleReminders = async () => {
    const next = !rem?.enabled;
    if (next && !window.confirm("Turn on check-in reminders? Everyone who hasn't checked in through Sankalp HR will get a reminder each morning. Only do this once staff have moved from the old HRMS app.")) return;
    try { const r = await setSwitch("checkin_reminders", next); setRem(r); toast.success(next ? "Check-in reminders on" : "Check-in reminders off"); } catch (e) { toast.error(e.message); }
  };

  const osm = f.lat && f.lng ? `https://www.openstreetmap.org/?mlat=${f.lat}&mlon=${f.lng}#map=18/${f.lat}/${f.lng}` : null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">Office &amp; attendance</h2>
        <p className="text-sm text-slate-500 mt-0.5">Changes start on the date you choose. Earlier days keep the rules that applied then, so past attendance and pay don't change.</p>
      </div>

      {current && (
        <Panel title={`In use now — since ${fmtDate(current.effective_from)}`}>
          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4" data-testid="hr-settings-current">
            <Rule label="Office hours" value={`${t12(current.office_in_time)} – ${t12(current.office_out_time)}`} />
            <Rule label="On time until" value={addMin(current.office_in_time, current.late_after_min)} sub={`Late until ${addMin(current.office_in_time, current.half_day_after_min)}`} />
            <Rule label="Half day until" value={addMin(current.office_in_time, current.absent_after_min)} sub="After that the day counts as absent" />
            <Rule label="Office area" value={`${current.office_radius_m} m around the office`} sub={current.office_lat ? "Outside it, check-ins wait for review" : "Office location not set"} />
            <Rule label="Paid leave" value={`${current.default_paid_leaves_per_month} days a month`} sub="For new staff; each person's salary can differ" />
            <Rule label="Reminder" value={`${current.checkin_reminder_after_min} min after start`} sub={rem?.enabled ? "On" : "Off until staff move from HRMS"} />
            <Rule label="Selfies kept for" value={`${current.selfie_retention_months} months`} sub="Attendance records are kept" />
          </div>
          {upcoming.length > 0 && <p className="mt-5 text-sm text-amber-700">{upcoming.length === 1 ? "A change is" : `${upcoming.length} changes are`} scheduled from {fmtDate(upcoming[upcoming.length - 1].effective_from)}.</p>}
        </Panel>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel title="Change settings">
          <form onSubmit={save} className="space-y-6" data-testid="hr-settings-form">
            <Field label="Start using these from" hint="Pick today or a later date.">
              <input type="date" required min={todayIST()} value={f.effectiveFrom} onChange={set("effectiveFrom")} className={cn(input, "max-w-[200px]")} data-testid="hr-settings-from" />
            </Field>

            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-slate-900 dark:text-slate-100">Office location</legend>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-slate-500">Latitude<input value={f.lat} onChange={set("lat")} inputMode="decimal" className={cn(input, "mt-1")} /></label>
                <label className="text-xs text-slate-500">Longitude<input value={f.lng} onChange={set("lng")} inputMode="decimal" className={cn(input, "mt-1")} /></label>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={useHere} disabled={locBusy} className="h-9 inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"><Crosshair className="h-4 w-4" />{locBusy ? "Finding you…" : "Use where I am now"}</button>
                {osm && <a href={osm} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-blue-700 dark:text-blue-400 hover:underline"><MapPin className="h-4 w-4" />Check on map<ExternalLink className="h-3 w-3" /></a>}
              </div>
              <label className="block text-xs text-slate-500 max-w-[220px]">Office area (metres around this point)<input type="number" min="20" max="2000" required value={f.radius} onChange={set("radius")} className={cn(input, "mt-1")} /></label>
            </fieldset>

            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-slate-900 dark:text-slate-100">Office hours and check-in rules</legend>
              <div className="grid grid-cols-2 gap-3 max-w-md">
                <label className="text-xs text-slate-500">Starts<input type="time" required value={f.inTime} onChange={set("inTime")} className={cn(input, "mt-1")} /></label>
                <label className="text-xs text-slate-500">Ends<input type="time" required value={f.outTime} onChange={set("outTime")} className={cn(input, "mt-1")} /></label>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <label className="text-xs text-slate-500">Late after (min)<input type="number" min="1" required value={f.late} onChange={set("late")} className={cn(input, "mt-1")} /></label>
                <label className="text-xs text-slate-500">Half day after (min)<input type="number" min="2" required value={f.half} onChange={set("half")} className={cn(input, "mt-1")} /></label>
                <label className="text-xs text-slate-500">Absent after (min)<input type="number" min="3" required value={f.absent} onChange={set("absent")} className={cn(input, "mt-1")} /></label>
              </div>
              <RulePreview f={f} />
            </fieldset>

            <fieldset className="grid grid-cols-3 gap-3">
              <legend className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">Leave, reminder and selfies</legend>
              <label className="text-xs text-slate-500">Paid leave a month<input type="number" min="0" max="31" value={f.paidLeaves} onChange={set("paidLeaves")} className={cn(input, "mt-1")} /></label>
              <label className="text-xs text-slate-500">Remind after start (min)<input type="number" min="0" max="240" value={f.reminder} onChange={set("reminder")} className={cn(input, "mt-1")} /></label>
              <label className="text-xs text-slate-500">Keep selfies (months)<input type="number" min="1" max="36" value={f.retention} onChange={set("retention")} className={cn(input, "mt-1")} /></label>
            </fieldset>

            <button disabled={busy} className="h-10 rounded-lg bg-[#16213E] px-5 text-sm font-semibold text-white hover:bg-[#1f2d52] disabled:opacity-50" data-testid="hr-settings-save">{busy ? "Saving…" : "Save settings"}</button>
          </form>
        </Panel>

        <div className="space-y-6">
          <Panel title="Check-in reminder">
            <div className="flex items-start gap-4">
              <span className={cn("mt-0.5 h-10 w-10 shrink-0 rounded-xl grid place-items-center", rem?.enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500 dark:bg-slate-800")}><BellRing className="h-5 w-5" /></span>
              <div className="flex-1">
                <p className="text-sm text-slate-600 dark:text-slate-300">Sends a notification to anyone who hasn't checked in {current?.checkin_reminder_after_min ?? 15} minutes after office starts. People on leave and holidays are skipped.</p>
                <p className="mt-2 text-xs text-slate-400">Keep this off while staff still check in on the old HRMS app.</p>
              </div>
              <button role="switch" aria-checked={!!rem?.enabled} onClick={toggleReminders} data-testid="hr-reminder-switch"
                className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", rem?.enabled ? "bg-emerald-600" : "bg-slate-300 dark:bg-slate-600")}>
                <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", rem?.enabled ? "left-[22px]" : "left-0.5")} /><span className="sr-only">Check-in reminders</span>
              </button>
            </div>
          </Panel>

          <Panel title="History" bodyClass="p-0">
            <ol>
              {hist.map((h) => (
                <li key={h.id} className="flex items-start justify-between gap-4 px-5 py-3.5 border-b last:border-0 border-slate-100 dark:border-slate-800 text-sm">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">From {fmtDate(h.effective_from)}{h.effective_from === current?.effective_from && <span className="ml-2 rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-xs text-emerald-700 dark:text-emerald-300">In use</span>}{h.effective_from > todayIST() && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-700">Scheduled</span>}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{t12(h.office_in_time)}–{t12(h.office_out_time)} · late {h.late_after_min} / half {h.half_day_after_min} / absent {h.absent_after_min} min · {h.office_radius_m} m</div>
                  </div>
                </li>))}
            </ol>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Rule({ label, value, sub }) {
  return (<div><div className="text-[13px] text-slate-500">{label}</div><div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{value}</div>{sub && <div className="text-xs text-slate-400 mt-0.5">{sub}</div>}</div>);
}
function Field({ label, hint, children }) {
  return (<div><div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{label}</div>{hint && <div className="text-xs text-slate-500 mb-2">{hint}</div>}{children}</div>);
}
// Shows the day as bands, so the minute numbers make sense at a glance.
function RulePreview({ f }) {
  const ok = Number(f.late) > 0 && Number(f.late) < Number(f.half) && Number(f.half) < Number(f.absent);
  if (!ok) return <p className="text-xs text-rose-600">Late, half day and absent minutes must go up in that order.</p>;
  const t = `${f.inTime}:00`;
  const bands = [
    { c: "bg-emerald-500", w: Number(f.late), l: `Present until ${addMin(t, f.late)}` },
    { c: "bg-amber-400", w: Number(f.half) - Number(f.late), l: `Late until ${addMin(t, f.half)}` },
    { c: "bg-sky-400", w: Number(f.absent) - Number(f.half), l: `Half day until ${addMin(t, f.absent)}` },
    { c: "bg-rose-400", w: Math.max(30, Number(f.absent) * 0.25), l: "Then absent" },
  ];
  const total = bands.reduce((a, b) => a + b.w, 0);
  return (
    <div className="pt-1" aria-label="How check-in times are counted">
      <div className="flex h-2.5 overflow-hidden rounded-full">{bands.map((b) => <span key={b.l} className={b.c} style={{ width: `${(b.w / total) * 100}%` }} />)}</div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">{bands.map((b) => <span key={b.l} className="inline-flex items-center gap-1.5"><span className={cn("h-2 w-2 rounded-full", b.c)} />{b.l}</span>)}</div>
    </div>
  );
}
