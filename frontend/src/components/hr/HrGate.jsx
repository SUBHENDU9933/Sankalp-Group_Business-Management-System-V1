import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ShieldCheck, KeyRound, Lock, Copy, Check, Loader2, ArrowLeft } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import PinDots from "@/components/hr/PinDots";
import { pinStatus, unlockPin, touchUnlock, lockNow, setPinWithCode, generateRecoveryCodes } from "@/services/hrService";

// The HR section stays open for 5 minutes after the PIN; any activity inside it keeps it open.
// Leaving the section, closing the tab or 5 idle minutes locks it again (the server enforces the same window).
const WINDOW_MS = 5 * 60 * 1000;
const HrUnlockContext = createContext({ expiresAt: 0, lock: () => {} });
export const useHrUnlock = () => useContext(HrUnlockContext);

export default function HrGate({ children, homePath = "/", homeLabel = "Back to dashboard" }) {
  const nav = useNavigate();
  const [state, setState] = useState({ phase: "loading" });
  const [expiresAt, setExpiresAt] = useState(0);
  const lastActivity = useRef(Date.now());
  const unlocked = state.phase === "open";

  const refresh = useCallback(async () => {
    try {
      const s = await pinStatus();
      const until = s?.unlocked_until ? Date.parse(s.unlocked_until) : 0;
      if (until > Date.now()) { setExpiresAt(until); setState({ phase: "open" }); return; }
      if (s?.locked_until && Date.parse(s.locked_until) > Date.now()) { setState({ phase: "blocked", until: Date.parse(s.locked_until) }); return; }
      if (!s?.has_pin || s?.must_reset) { setState({ phase: "setup", hasPin: !!s?.has_pin }); return; }
      setState({ phase: "pin" });
    } catch (e) {
      setState({ phase: "error", message: e.message });
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const lock = useCallback(async (reason) => {
    setExpiresAt(0);
    setState({ phase: "pin" });
    try { await lockNow(); } catch { /* the server window still expires on its own */ }
    if (reason === "idle") { toast("HR locked after 5 minutes without activity"); nav(homePath, { replace: true }); }
  }, [nav, homePath]);

  // lock when the section is left (component unmount) or the tab is closed
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") lastActivity.current = 0; };
    document.addEventListener("visibilitychange", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); lockNow().catch(() => {}); };
  }, []);

  // activity keeps the window open; check every 15 s
  useEffect(() => {
    if (!unlocked) return undefined;
    const mark = () => { lastActivity.current = Date.now(); };
    const evs = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    evs.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    const t = setInterval(async () => {
      const now = Date.now();
      if (now - lastActivity.current >= WINDOW_MS || now >= expiresAt) { lock("idle"); return; }
      if (now - lastActivity.current < 20000 && expiresAt - now < WINDOW_MS - 20000) {
        try { const until = await touchUnlock(); if (until) setExpiresAt(Date.parse(until)); else lock("idle"); } catch { /* retry next tick */ }
      }
    }, 15000);
    return () => { evs.forEach((e) => window.removeEventListener(e, mark)); clearInterval(t); };
  }, [unlocked, expiresAt, lock]);

  const onUnlocked = (until) => { lastActivity.current = Date.now(); setExpiresAt(Date.parse(until) || Date.now() + WINDOW_MS); setState({ phase: "open" }); };

  if (unlocked) return <HrUnlockContext.Provider value={{ expiresAt, lock: () => lock("manual") }}>{children}</HrUnlockContext.Provider>;
  return <LockScreen state={state} onUnlocked={onUnlocked} onRefresh={refresh} homePath={homePath} homeLabel={homeLabel} />;
}

function LockScreen({ state, onUnlocked, onRefresh, homePath, homeLabel }) {
  const { profile, isAdmin } = useAuth();
  const nav = useNavigate();
  const first = (profile?.full_name || "").split(" ")[0];
  return (
    <div className="min-h-[calc(100dvh-65px)] grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] bg-[#16213E]" data-testid="hr-lock-screen">
      <div className="relative hidden lg:flex flex-col justify-between p-12 text-white/80 overflow-hidden">
        <div aria-hidden className="absolute -left-24 -bottom-24 h-[420px] w-[420px] rounded-full border border-white/[0.06]" />
        <div aria-hidden className="absolute -left-10 -bottom-10 h-[300px] w-[300px] rounded-full border border-white/[0.08]" />
        <div aria-hidden className="absolute left-6 bottom-6 h-[180px] w-[180px] rounded-full border border-white/10" />
        <div className="relative flex items-center gap-2.5 text-sm text-white/60"><ShieldCheck className="h-4 w-4" /> People &amp; HR</div>
        <div className="relative max-w-sm">
          <h2 className="font-display text-[2.6rem] leading-[1.05] font-bold tracking-tight text-white">Salary, attendance and leave stay behind your PIN.</h2>
          <p className="mt-5 text-[15px] leading-relaxed text-white/60">Only you and an administrator can open your pay details. Every salary view is recorded.</p>
        </div>
        <div className="relative text-xs text-white/40">Locks after 5 minutes without activity, or when you leave this section.</div>
      </div>
      <div className="flex items-center justify-center p-6 md:p-12 lg:bg-white/[0.02] lg:border-l lg:border-white/[0.06]">
        <div className="w-full max-w-[380px] text-white">
          <button onClick={() => nav(homePath)} className="mb-10 inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded" data-testid="hr-lock-back"><ArrowLeft className="h-4 w-4" /> {homeLabel}</button>
          {state.phase === "loading" && <div className="flex items-center gap-3 text-white/60"><Loader2 className="h-5 w-5 animate-spin" /> Checking…</div>}
          {state.phase === "error" && <ErrorBlock message={state.message} onRetry={onRefresh} />}
          {state.phase === "blocked" && <Blocked until={state.until} onRefresh={onRefresh} />}
          {state.phase === "pin" && <EnterPin name={first} onUnlocked={onUnlocked} onRefresh={onRefresh} />}
          {state.phase === "setup" && (isAdmin ? <AdminSetup hasPin={state.hasPin} onDone={onRefresh} /> : <CodeSetup onDone={onRefresh} />)}
        </div>
      </div>
    </div>
  );
}

function Title({ icon: Icon, children, sub }) {
  return (
    <div className="mb-8">
      <div className="mb-5 grid h-11 w-11 place-items-center rounded-xl bg-white/[0.07] ring-1 ring-white/10"><Icon className="h-5 w-5 text-white" /></div>
      <h1 className="font-display text-2xl font-bold tracking-tight text-white">{children}</h1>
      {sub && <p className="mt-2 text-sm leading-relaxed text-white/55">{sub}</p>}
    </div>
  );
}

function EnterPin({ name, onUnlocked, onRefresh }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async (v) => {
    setBusy(true); setErr("");
    try {
      const r = await unlockPin(v);
      if (r?.ok) { onUnlocked(r.unlocked_until); return; }
      setPin("");
      if (r?.reason === "locked") { onRefresh(); return; }
      if (r?.reason === "set_pin_required") { onRefresh(); return; }
      setErr(r?.attempts_left != null ? `Wrong PIN. ${r.attempts_left} ${r.attempts_left === 1 ? "try" : "tries"} left before a 15-minute lock.` : "Wrong PIN.");
    } catch (e) { setErr(e.message); setPin(""); }
    finally { setBusy(false); }
  };
  return (
    <>
      <Title icon={Lock} sub="Enter your 6-digit HR PIN to continue.">{name ? `Welcome back, ${name}` : "Enter your PIN"}</Title>
      <PinDots value={pin} onChange={(v) => { setPin(v); if (err) setErr(""); }} onComplete={submit} disabled={busy} error={err} />
      <div className="mt-4 min-h-[20px] text-sm" aria-live="polite">{busy ? <span className="text-white/50">Checking…</span> : err ? <span className="text-rose-300" data-testid="hr-pin-error">{err}</span> : null}</div>
      <p className="mt-8 text-xs leading-relaxed text-white/40">Forgot your PIN? Ask an administrator for a one-time code to set a new one.</p>
    </>
  );
}

function Blocked({ until, onRefresh }) {
  const [left, setLeft] = useState(Math.max(0, until - Date.now()));
  useEffect(() => { const t = setInterval(() => { const l = Math.max(0, until - Date.now()); setLeft(l); if (l === 0) onRefresh(); }, 1000); return () => clearInterval(t); }, [until, onRefresh]);
  const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
  return <Title icon={Lock} sub={`Too many wrong tries. You can try again in ${m}:${String(s).padStart(2, "0")}.`}>PIN locked for now</Title>;
}

function ErrorBlock({ message, onRetry }) {
  return (<><Title icon={Lock} sub={message || "The HR section could not be reached."}>Couldn't open HR</Title>
    <button onClick={onRetry} className="h-11 w-full rounded-xl bg-white text-[#16213E] font-semibold hover:bg-white/90 transition-colors">Try again</button></>);
}

function NewPinFields({ onSubmit, busy, submitLabel }) {
  const [a, setA] = useState(""); const [b, setB] = useState(""); const [step, setStep] = useState(1); const [err, setErr] = useState("");
  const weak = (v) => /^(\d)\1{5}$/.test(v) || v === "123456" || v === "654321";
  if (step === 1) return (<>
    <div className="mb-2 text-sm text-white/70">Choose a new 6-digit PIN</div>
    <PinDots value={a} onChange={(v) => { setA(v); setErr(""); }} onComplete={(v) => { if (weak(v)) { setErr("That PIN is too easy to guess. Pick another."); setA(""); return; } setStep(2); }} error={err} testid="hr-new-pin" />
    <div className="mt-3 min-h-[20px] text-sm text-rose-300" aria-live="polite">{err}</div></>);
  return (<>
    <div className="mb-2 text-sm text-white/70">Type the same PIN again</div>
    <PinDots value={b} onChange={(v) => { setB(v); setErr(""); }} disabled={busy} error={err} testid="hr-confirm-pin"
      onComplete={(v) => { if (v !== a) { setErr("The two PINs don't match. Start again."); setA(""); setB(""); setStep(1); return; } onSubmit(v); }} />
    <div className="mt-3 min-h-[20px] text-sm" aria-live="polite">{busy ? <span className="text-white/50">{submitLabel}…</span> : <span className="text-rose-300">{err}</span>}</div></>);
}

function CodeSetup({ onDone }) {
  const [code, setCode] = useState(""); const [ready, setReady] = useState(false); const [busy, setBusy] = useState(false);
  const submit = async (pin) => {
    setBusy(true);
    try { const r = await setPinWithCode(code, pin); if (r?.ok) { toast.success("HR PIN set"); onDone(); return; }
      toast.error({ invalid_code: "That code is wrong, used or expired. Ask an administrator for a new one.", pin_too_simple: "That PIN is too easy to guess.", pin_must_be_6_digits: "The PIN must be 6 digits." }[r?.reason] || "Couldn't set the PIN"); setReady(false);
    } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (<>
    <Title icon={KeyRound} sub="Ask an administrator for your one-time code. It works once and expires in 24 hours.">Set up your HR PIN</Title>
    {!ready ? (<form onSubmit={(e) => { e.preventDefault(); if (code.trim().length === 8) setReady(true); }}>
      <label className="block text-sm text-white/70 mb-2" htmlFor="hr-code">One-time code</label>
      <input id="hr-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8))} autoFocus autoComplete="off" spellCheck={false}
        className="h-12 w-full rounded-xl bg-white/[0.06] px-4 font-display text-lg tracking-[0.35em] text-white placeholder:text-white/25 ring-1 ring-white/10 focus:outline-none focus:ring-white/40" placeholder="XXXXXXXX" data-testid="hr-code-input" />
      <button disabled={code.length !== 8} className="mt-4 h-11 w-full rounded-xl bg-white text-[#16213E] font-semibold disabled:opacity-40 hover:bg-white/90 transition-colors" data-testid="hr-code-continue">Continue</button>
    </form>) : <NewPinFields onSubmit={submit} busy={busy} submitLabel="Saving" />}
  </>);
}

function AdminSetup({ hasPin, onDone }) {
  const [codes, setCodes] = useState(null); const [saved, setSaved] = useState(false); const [busy, setBusy] = useState(false); const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(hasPin); // a returning admin who lost the PIN types one of their saved codes
  const [code, setCode] = useState("");
  const make = async () => { setBusy(true); try { setCodes(await generateRecoveryCodes()); } catch (e) { toast.error(/unlock/i.test(e.message) ? "Recovery codes already exist. Use one of your saved codes below." : e.message); setManual(true); } finally { setBusy(false); } };
  const submit = async (pin) => {
    setBusy(true);
    try { const r = await setPinWithCode(manual ? code : codes[0], pin); if (r?.ok) { toast.success("HR PIN set"); onDone(); return; } toast.error(r?.reason === "invalid_code" ? "That recovery code is wrong or already used." : "Couldn't set the PIN"); }
    catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  if (manual) return (<>
    <Title icon={KeyRound} sub="Type one of the recovery codes you saved when you first set up your PIN. Each code works once.">Reset your HR PIN</Title>
    {code.length !== 8 || !saved ? (<form onSubmit={(e) => { e.preventDefault(); if (code.length === 8) setSaved(true); }}>
      <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8))} autoFocus placeholder="XXXXXXXX" data-testid="hr-recovery-input"
        className="h-12 w-full rounded-xl bg-white/[0.06] px-4 font-display text-lg tracking-[0.35em] text-white placeholder:text-white/25 ring-1 ring-white/10 focus:outline-none focus:ring-white/40" />
      <button disabled={code.length !== 8} className="mt-4 h-11 w-full rounded-xl bg-white text-[#16213E] font-semibold disabled:opacity-40">Continue</button>
      {!hasPin && <button type="button" onClick={() => setManual(false)} className="mt-3 w-full text-sm text-white/50 hover:text-white">I haven't set up a PIN yet</button>}
    </form>) : <NewPinFields onSubmit={submit} busy={busy} submitLabel="Saving" />}
  </>);
  if (!codes) return (<>
    <Title icon={ShieldCheck} sub="As an administrator you reset your own PIN with recovery codes. We'll make 8 codes now — keep them somewhere safe, outside this app.">Set up your HR PIN</Title>
    <button onClick={make} disabled={busy} className="h-11 w-full rounded-xl bg-white text-[#16213E] font-semibold hover:bg-white/90 disabled:opacity-50 transition-colors" data-testid="hr-make-recovery">{busy ? "Making codes…" : "Make my recovery codes"}</button>
    <button onClick={() => setManual(true)} className="mt-3 w-full text-sm text-white/50 hover:text-white">I already have recovery codes</button>
  </>);
  if (!saved) return (<>
    <Title icon={ShieldCheck} sub="These are shown only once. Write them down or save them in a password manager. The first one will be used now to set your PIN.">Your recovery codes</Title>
    <ol className="grid grid-cols-2 gap-2" data-testid="hr-recovery-codes">
      {codes.map((c, i) => <li key={c} className={cn("rounded-lg px-3 py-2.5 font-display text-[15px] tracking-[0.2em] ring-1", i === 0 ? "bg-white/[0.03] text-white/35 ring-white/5 line-through" : "bg-white/[0.06] text-white ring-white/10")}>{c}</li>)}
    </ol>
    <div className="mt-4 flex gap-2">
      <button onClick={async () => { await navigator.clipboard.writeText(codes.slice(1).join("\n")); setCopied(true); }} className="h-11 flex-1 inline-flex items-center justify-center gap-2 rounded-xl ring-1 ring-white/20 text-white hover:bg-white/[0.06] transition-colors">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? "Copied" : "Copy codes"}</button>
      <button onClick={() => setSaved(true)} className="h-11 flex-1 rounded-xl bg-white text-[#16213E] font-semibold hover:bg-white/90 transition-colors" data-testid="hr-codes-saved">I've saved them</button>
    </div>
  </>);
  return (<><Title icon={KeyRound}>Choose your HR PIN</Title><NewPinFields onSubmit={submit} busy={busy} submitLabel="Saving" /></>);
}
