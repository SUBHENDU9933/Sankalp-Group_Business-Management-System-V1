import { useState } from "react";
import { Mail, Lock, Eye, EyeOff, ArrowRight, ShieldCheck, Users, Cloud } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Btn } from "@/mobile/ui";

export default function MLogin() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!email || !password) { toast.error("Enter your email and password"); return; }
    setBusy(true);
    try {
      const { error } = await signIn(email.trim(), password);
      if (error) throw error;
    } catch (err) {
      toast.error(err?.message?.includes("Invalid") ? "Wrong email or password" : err?.message || "Sign in failed");
    } finally { setBusy(false); }
  };

  return (
    <div className="m-app min-h-screen bg-gradient-to-b from-[#0A2E6B] via-[#0F5BD7] to-[#3B82F6] flex flex-col">
      <div className="px-7 pt-[calc(48px+env(safe-area-inset-top))] pb-10 text-white">
        <div className="text-[26px] leading-tight font-light">Build <b className="font-bold">Dreams</b></div>
        <div className="text-[26px] leading-tight font-light">Manage <b className="font-bold">Relationships</b></div>
        <div className="w-12 h-1 rounded bg-[#FF8A00] mt-3" />
      </div>
      <div className="flex-1 bg-white rounded-t-[32px] px-6 pt-8 pb-[calc(24px+env(safe-area-inset-bottom))] flex flex-col">
        <img src="/m-icons/icon-192.png" alt="Sankalp BMS" className="w-20 h-20 mx-auto" />
        <div className="text-center mt-4">
          <div className="text-[24px] font-bold text-[#0A2E6B]">Welcome Back</div>
          <div className="text-sm text-slate-500 mt-0.5">Sign in to your account</div>
        </div>
        <form onSubmit={submit} className="mt-7 space-y-3.5">
          <div className="relative">
            <Mail className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input type="email" inputMode="email" autoComplete="username" placeholder="Email Address" value={email} onChange={(e) => setEmail(e.target.value)}
              className="w-full h-14 pl-12 pr-4 rounded-2xl border border-slate-200 bg-slate-50/60 outline-none focus:border-[#0F5BD7] focus:bg-white" />
          </div>
          <div className="relative">
            <Lock className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input type={show ? "text" : "password"} autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)}
              className="w-full h-14 pl-12 pr-12 rounded-2xl border border-slate-200 bg-slate-50/60 outline-none focus:border-[#0F5BD7] focus:bg-white" />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 grid place-items-center text-slate-500" aria-label="Show password">
              {show ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
            </button>
          </div>
          <div className="text-right">
            <button type="button" onClick={() => setHelp((h) => !h)} className="text-sm font-semibold text-[#0F5BD7]">Forgot password?</button>
          </div>
          {help && (
            <div className="text-sm rounded-xl bg-amber-50 text-amber-800 px-4 py-3">
              Passwords are reset by Admin only. Please contact Admin to get a new password.
            </div>
          )}
          <Btn type="submit" disabled={busy} className="w-full h-14 rounded-2xl text-base shadow-[0_8px_20px_rgba(15,91,215,0.35)]">
            {busy ? "Signing in…" : <>Sign In <ArrowRight className="w-5 h-5" /></>}
          </Btn>
        </form>
        <div className="mt-auto pt-8 grid grid-cols-3 gap-2 text-center text-[12px] text-slate-600">
          <div><div className="w-11 h-11 mx-auto rounded-full bg-emerald-50 grid place-items-center mb-1"><ShieldCheck className="w-5 h-5 text-emerald-600" /></div>Secure Access</div>
          <div><div className="w-11 h-11 mx-auto rounded-full bg-violet-50 grid place-items-center mb-1"><Users className="w-5 h-5 text-violet-600" /></div>Role Based</div>
          <div><div className="w-11 h-11 mx-auto rounded-full bg-orange-50 grid place-items-center mb-1"><Cloud className="w-5 h-5 text-orange-500" /></div>Work On The Go</div>
        </div>
        <div className="text-center text-[11px] text-slate-400 mt-6">© {new Date().getFullYear()} Sankalp Group</div>
      </div>
    </div>
  );
}
