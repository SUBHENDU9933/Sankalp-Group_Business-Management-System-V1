import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, MapPin, RefreshCw, Briefcase, AlertTriangle, CheckCircle2, Loader2, Smartphone } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { StatusChip, useSelfie } from "@/components/hr/hrUi";
import { supabase } from "@/lib/supabase";
import { myCheckInToday, compressSelfie, getPosition, checkIn, istNow, timeIST } from "@/services/hrService";

const isPhone = () => {
  try { return window.matchMedia("(pointer: coarse)").matches && Math.min(window.screen.width, window.screen.height) < 820; } catch { return false; }
};

export default function HrHome() {
  const { profile } = useAuth();
  const [row, setRow] = useState(undefined);
  const [emp, setEmp] = useState(undefined);
  const [office, setOffice] = useState(null);
  const now = istNow();
  const first = (profile?.full_name || "").split(" ")[0];
  const hour = now.getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const load = useCallback(async () => {
    try {
      const [r, s] = await Promise.all([
        myCheckInToday(),
        supabase.from("hr_office_settings").select("office_in_time,late_after_min,office_radius_m").lte("effective_from", now.toISOString().slice(0, 10)).order("effective_from", { ascending: false }).limit(1).maybeSingle(),
      ]);
      setRow(r || null); setOffice(s?.data || null);
    } catch (err) { toast.error(err.message); setRow(null); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);
  // own HR record id (needed to name the selfie file) — available without the PIN
  useEffect(() => {
    supabase.rpc("hr_my_employee").then(({ data }) => setEmp(data || null)).catch(() => setEmp(null));
  }, []);

  return (
    <div data-screen="1" className="bg-[#F3F6FB] pb-[calc(96px+env(safe-area-inset-bottom))]">
      <header className="bg-[#16213E] text-white px-6 pt-[calc(28px+env(safe-area-inset-top))] pb-24">
        <div className="text-sm text-white/55">{now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</div>
        <h1 className="mt-1 font-display text-[28px] font-bold tracking-tight">{greet}{first ? `, ${first}` : ""}</h1>
      </header>
      <div className="-mt-16 px-4 space-y-4">
        {row === undefined ? <Card><div className="py-12 grid place-items-center"><Loader2 className="h-6 w-6 animate-spin text-slate-300" /></div></Card>
          : row ? <CheckedIn row={row} />
          : <CheckInCard emp={emp} office={office} onDone={(r) => setRow(r)} />}
        <a href="/m/" className="flex items-center gap-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200/70" data-testid="hr-app-open-business">
          <span className="h-11 w-11 rounded-xl bg-blue-50 grid place-items-center"><Briefcase className="h-5 w-5 text-blue-700" /></span>
          <span className="flex-1"><span className="block text-[15px] font-semibold text-slate-900">Business app</span><span className="block text-sm text-slate-500">Leads, schedule and site visits</span></span>
        </a>
      </div>
    </div>
  );
}

const Card = ({ children, className, ...rest }) => <section {...rest} className={cn("rounded-3xl bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.06),0_8px_24px_-12px_rgba(15,23,42,0.18)]", className)}>{children}</section>;

function CheckedIn({ row }) {
  const selfie = useSelfie(row);
  return (
    <Card data-testid="hr-app-checked-in">
      <div className="flex items-center gap-2 text-sm font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" />Checked in</div>
      <div className="mt-4 flex items-center gap-4">
        {selfie ? <img src={selfie} alt="Your check-in selfie" className="h-20 w-20 rounded-2xl object-cover" /> : <div className="h-20 w-20 rounded-2xl bg-slate-100" />}
        <div>
          <div className="font-display text-[32px] leading-none font-bold tabular-nums text-slate-900">{timeIST(row.check_in_at)}</div>
          <div className="mt-2 flex flex-wrap items-center gap-2"><StatusChip status={row.status} />{row.location_label && <span className="inline-flex items-center gap-1 text-sm text-slate-500"><MapPin className="h-3.5 w-3.5" />{row.location_label}</span>}</div>
        </div>
      </div>
      {row.under_review && (
        <div className="mt-4 flex gap-2.5 rounded-2xl bg-amber-50 p-3.5 text-sm text-amber-800">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{row.status === "absent" ? "Checked in too late for the day to count. An administrator can change this." : "You were outside the office or location was off. An administrator will check this before it counts in pay."}</span>
        </div>
      )}
      <p className="mt-4 text-xs text-slate-400">No check-out needed.</p>
    </Card>
  );
}

function CheckInCard({ emp, office, onDone }) {
  const fileRef = useRef(null);
  const [shot, setShot] = useState(null); // { blob, url }
  const [pos, setPos] = useState(null);   // { lat, lng, accuracy } | { error }
  const [busy, setBusy] = useState(false);
  const phone = isPhone();

  useEffect(() => () => { if (shot?.url) URL.revokeObjectURL(shot.url); }, [shot]);

  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    try {
      setPos(null);
      const blob = await compressSelfie(f);
      setShot({ blob, url: URL.createObjectURL(blob) });
      setPos(await getPosition());
    } catch (err) { toast.error(err.message); }
  };

  const submit = async () => {
    if (!emp?.id) { toast.error("No HR record is linked to your login. Ask an administrator."); return; }
    setBusy(true);
    try {
      const r = await checkIn({ employeeId: emp.id, blob: shot.blob, pos: pos?.error ? null : pos });
      toast.success("Checked in");
      onDone(r);
    } catch (err) { toast.error(err.message || "Check-in failed. Try again."); }
    finally { setBusy(false); }
  };

  const inTime = office?.office_in_time ? new Date(`2000-01-01T${office.office_in_time}`).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : null;

  if (!phone) return (
    <Card>
      <div className="flex items-center gap-3"><Smartphone className="h-5 w-5 text-slate-400" /><div className="font-semibold text-slate-900">Check in from your phone</div></div>
      <p className="mt-2 text-sm text-slate-500">Check-in needs the phone camera and location. Open this app on your phone.</p>
    </Card>
  );

  return (
    <Card data-testid="hr-app-checkin">
      <input ref={fileRef} type="file" accept="image/*" capture="user" className="hidden" onChange={pick} />
      {!shot ? (
        <>
          <div className="text-sm text-slate-500">Not checked in yet{inTime ? ` · Office starts ${inTime}` : ""}</div>
          <button onClick={() => fileRef.current?.click()} disabled={emp === undefined}
            className="mt-5 w-full rounded-[28px] bg-[#16213E] text-white py-9 flex flex-col items-center gap-3 active:scale-[0.99] transition-transform disabled:opacity-60" data-testid="hr-app-take-selfie">
            <span className="h-16 w-16 rounded-full bg-white/10 ring-1 ring-white/20 grid place-items-center"><Camera className="h-7 w-7" /></span>
            <span className="text-lg font-semibold">Take selfie and check in</span>
            <span className="text-sm text-white/55">Your location is checked at the same time</span>
          </button>
          {emp === null && <p className="mt-3 text-sm text-rose-600">No HR record is linked to your login. Ask an administrator.</p>}
        </>
      ) : (
        <>
          <div className="flex gap-4">
            <img src={shot.url} alt="Your selfie" className="h-28 w-28 rounded-2xl object-cover" />
            <div className="flex-1 text-sm space-y-2 pt-1">
              <div className="font-semibold text-slate-900">Check this looks right</div>
              <div className="flex items-start gap-1.5 text-slate-500"><MapPin className="h-4 w-4 mt-0.5 shrink-0" />
                {!pos ? <span className="inline-flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" />Getting your location…</span>
                  : pos.error ? <span className="text-amber-700">{pos.error}</span>
                  : <span>Location found{pos.accuracy ? ` (±${Math.round(pos.accuracy)} m)` : ""}</span>}
              </div>
            </div>
          </div>
          {pos?.error && <p className="mt-3 text-xs text-slate-500">You can still check in — it will be marked for an administrator to review.</p>}
          <div className="mt-5 grid grid-cols-[auto_1fr] gap-3">
            <button onClick={() => fileRef.current?.click()} disabled={busy} className="h-14 px-4 rounded-2xl ring-1 ring-slate-200 text-slate-700 inline-flex items-center gap-2 font-medium"><RefreshCw className="h-4 w-4" />Retake</button>
            <button onClick={submit} disabled={busy || !pos} className="h-14 rounded-2xl bg-[#16213E] text-white font-semibold disabled:opacity-50" data-testid="hr-app-confirm-checkin">{busy ? "Checking in…" : "Check in now"}</button>
          </div>
        </>
      )}
    </Card>
  );
}
