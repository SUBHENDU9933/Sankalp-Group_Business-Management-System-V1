// Shared building blocks for the mobile app (/m). Mobile-only: nothing here is
// used by the desktop web app.
import { Component, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, Loader2 } from "lucide-react";
import { LEAD_STATUSES } from "@/utils/format";
import { cn } from "@/lib/utils";

export const BRAND = {
  blue: "#0F5BD7",
  dark: "#0A2E6B",
  orange: "#FF8A00",
  lightOrange: "#FFE7CC",
  success: "#22C55E",
  danger: "#EF4444",
  warning: "#F59E0B",
  purple: "#8B5CF6",
  gray: "#6B7280",
  bg: "#F3F6FB",
};

// India calendar date (YYYY-MM-DD), independent of the phone's timezone.
export const todayIST = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export const phoneDigits = (p) => String(p || "").replace(/\D/g, "");
export const waNumber = (p) => {
  const d = phoneDigits(p);
  return d.length === 10 ? `91${d}` : d;
};

export const fmtDate = (d) => {
  if (!d) return "";
  const x = new Date(String(d).length === 10 ? `${d}T12:00:00+05:30` : d);
  return x.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
};
export const fmtTime = (d) =>
  d ? new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "";
export const fmtDateTime = (d) => (d ? `${fmtDate(d)}, ${fmtTime(d)}` : "");
export const timeAgo = (d) => {
  if (!d) return "";
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return fmtDate(d);
};

// Status pill colours (concept from the design reference: soft fill + strong text).
const STATUS_TONE = {
  new: "bg-slate-100 text-slate-700",
  not_contacted: "bg-slate-100 text-slate-700",
  contacted: "bg-blue-50 text-blue-700",
  site_visit: "bg-indigo-50 text-indigo-700",
  floor_plan_site_info: "bg-cyan-50 text-cyan-700",
  estimate_to_be_created: "bg-violet-50 text-violet-700",
  quotation_given: "bg-amber-50 text-amber-700",
  estimate_given: "bg-amber-50 text-amber-700",
  need_followup: "bg-orange-50 text-orange-700",
  converted: "bg-emerald-50 text-emerald-700",
  lost: "bg-rose-50 text-rose-700",
};
export const statusLabel = (key) => LEAD_STATUSES.find((s) => s.key === key)?.label || String(key || "").replace(/_/g, " ");

export const Pill = ({ className, children }) => (
  <span className={cn("inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold leading-none whitespace-nowrap", className)}>{children}</span>
);
export const StatusPill = ({ status }) => <Pill className={STATUS_TONE[status] || "bg-slate-100 text-slate-700"}>{statusLabel(status)}</Pill>;

const PRIORITY_TONE = { hot: "bg-rose-50 text-rose-600", warm: "bg-amber-50 text-amber-700", cold: "bg-sky-50 text-sky-700" };
export const PriorityPill = ({ priority }) =>
  priority ? <Pill className={PRIORITY_TONE[priority] || "bg-slate-100 text-slate-600"}>{priority === "hot" ? "🔥 Hot" : priority[0].toUpperCase() + priority.slice(1)}</Pill> : null;

export const Card = ({ className, children, ...rest }) => (
  <div className={cn("bg-white rounded-2xl shadow-[0_1px_3px_rgba(15,40,90,0.08)] border border-slate-100", className)} {...rest}>{children}</div>
);

export const SectionTitle = ({ icon: Icon, children, action }) => (
  <div className="flex items-center justify-between px-1 mb-2">
    <div className="flex items-center gap-2 text-[15px] font-bold text-slate-900">
      {Icon && <Icon className="w-[18px] h-[18px] text-[#0F5BD7]" />}
      {children}
    </div>
    {action}
  </div>
);

export const Avatar = ({ name, className }) => {
  const initials = String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  return (
    <div className={cn("w-11 h-11 rounded-full grid place-items-center font-bold text-sm text-white shrink-0 bg-gradient-to-br from-[#0F5BD7] to-[#0A2E6B]", className)}>
      {initials}
    </div>
  );
};

export const Spinner = ({ className }) => <Loader2 className={cn("w-5 h-5 animate-spin text-[#0F5BD7]", className)} />;

export const SkeletonList = ({ rows = 5 }) => (
  <div className="space-y-3">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="bg-white rounded-2xl p-4 flex gap-3 animate-pulse border border-slate-100">
        <div className="w-11 h-11 rounded-full bg-slate-200" />
        <div className="flex-1 space-y-2 py-1">
          <div className="h-3.5 bg-slate-200 rounded w-1/2" />
          <div className="h-3 bg-slate-100 rounded w-3/4" />
        </div>
      </div>
    ))}
  </div>
);

export const Empty = ({ icon: Icon, title, text }) => (
  <div className="text-center py-14 px-6">
    {Icon && <div className="w-16 h-16 mx-auto rounded-2xl bg-blue-50 grid place-items-center mb-3"><Icon className="w-8 h-8 text-[#0F5BD7]" /></div>}
    <div className="font-semibold text-slate-800">{title}</div>
    {text && <div className="text-sm text-slate-500 mt-1">{text}</div>}
  </div>
);

// Screen header for inner pages (back arrow + title).
export const SubHeader = ({ title, subtitle, right, onBack }) => {
  const nav = useNavigate();
  return (
    <div className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-100 pt-[env(safe-area-inset-top)]">
      <div className="h-14 flex items-center gap-1 px-2">
        <button onClick={() => (onBack ? onBack() : nav(-1))} className="w-10 h-10 grid place-items-center rounded-full active:bg-slate-100" aria-label="Back">
          <ChevronLeft className="w-6 h-6 text-slate-800" />
        </button>
        <div className="flex-1 min-w-0">
          <div className="font-bold text-[17px] text-slate-900 truncate">{title}</div>
          {subtitle && <div className="text-xs text-slate-500 truncate -mt-0.5">{subtitle}</div>}
        </div>
        {right}
      </div>
    </div>
  );
};

export const Btn = ({ variant = "primary", className, children, ...rest }) => {
  const v = {
    primary: "bg-[#0F5BD7] text-white active:bg-[#0A4BB5]",
    orange: "bg-[#FF8A00] text-white active:bg-[#E67A00]",
    outline: "bg-white text-[#0F5BD7] border border-[#0F5BD7]/40 active:bg-blue-50",
    soft: "bg-blue-50 text-[#0F5BD7] active:bg-blue-100",
    green: "bg-[#22C55E] text-white active:bg-[#16A34A]",
    danger: "bg-rose-50 text-rose-600 active:bg-rose-100",
    ghost: "bg-slate-100 text-slate-700 active:bg-slate-200",
  }[variant];
  return (
    <button className={cn("h-12 px-4 rounded-xl font-semibold text-[15px] inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors", v, className)} {...rest}>
      {children}
    </button>
  );
};

export const Field = ({ label, required, children, hint }) => (
  <label className="block">
    <span className="block text-[13px] font-semibold text-slate-700 mb-1.5">{label}{required && <span className="text-rose-500"> *</span>}</span>
    {children}
    {hint && <span className="block text-xs text-slate-500 mt-1">{hint}</span>}
  </label>
);
export const inputCls = "w-full h-12 px-3.5 rounded-xl border border-slate-200 bg-white text-[15px] text-slate-900 outline-none focus:border-[#0F5BD7] focus:ring-2 focus:ring-[#0F5BD7]/15 placeholder:text-slate-400";
export const textareaCls = "w-full min-h-[96px] px-3.5 py-3 rounded-xl border border-slate-200 bg-white text-[15px] text-slate-900 outline-none focus:border-[#0F5BD7] focus:ring-2 focus:ring-[#0F5BD7]/15 placeholder:text-slate-400";

// Bottom sheet: slides up from the bottom, closes on backdrop tap.
export const BottomSheet = ({ open, onClose, title, children, footer }) => {
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70]">
      <div className="absolute inset-0 bg-slate-900/45" onClick={onClose} />
      <div className="absolute inset-x-0 bottom-0 bg-white rounded-t-3xl max-h-[88vh] flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-200">
        <div className="pt-2.5 pb-1 grid place-items-center"><div className="w-10 h-1.5 rounded-full bg-slate-200" /></div>
        {title && <div className="px-5 pb-3 pt-1 font-bold text-[17px] text-slate-900">{title}</div>}
        <div className="overflow-y-auto px-5 pb-4 flex-1">{children}</div>
        {footer && <div className="px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] border-t border-slate-100">{footer}</div>}
      </div>
    </div>
  );
};

// Segmented tabs (All / Unread …).
export const Tabs = ({ value, onChange, items }) => (
  <div className="flex gap-2 overflow-x-auto no-scrollbar">
    {items.map(([key, label, count]) => (
      <button key={key} onClick={() => onChange(key)}
        className={cn("h-9 px-4 rounded-full text-[13px] font-semibold whitespace-nowrap border transition-colors",
          value === key ? "bg-[#0F5BD7] text-white border-[#0F5BD7]" : "bg-white text-slate-600 border-slate-200")}>
        {label}{typeof count === "number" ? ` (${count})` : ""}
      </button>
    ))}
  </div>
);

// Search box used on list screens.
export const SearchInput = ({ value, onChange, placeholder = "Search…" }) => (
  <div className="relative">
    <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
    <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} type="search"
      className="w-full h-11 pl-10 pr-3 rounded-xl bg-slate-100 outline-none focus:bg-white focus:ring-2 focus:ring-[#0F5BD7]/20 text-[15px]" />
  </div>
);

export const money = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
export const matches = (term, ...fields) => !term || fields.filter(Boolean).join(" ").toLowerCase().includes(term.toLowerCase());

// Small stat tile (value + label) for detail pages.
export const Stat = ({ label, value, tone = "text-slate-900" }) => (
  <div className="rounded-xl bg-slate-50 px-3 py-2.5 min-w-0">
    <div className="text-[11px] text-slate-500">{label}</div>
    <div className={`text-[15px] font-bold truncate ${tone}`}>{value}</div>
  </div>
);

// Short Indian format for small tiles: ₹12.5 L, ₹1.2 Cr.
export const moneyShort = (n) => {
  const v = Number(n || 0);
  if (Math.abs(v) >= 1e7) return `₹${(v / 1e7).toFixed(v % 1e7 ? 2 : 0)} Cr`;
  if (Math.abs(v) >= 1e5) return `₹${(v / 1e5).toFixed(v % 1e5 ? 2 : 0).replace(/\.?0+$/, "")} L`;
  return money(v);
};

// If a mobile screen crashes, show what went wrong (and a reload button) instead of a blank page.
export class ScreenErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) {
    try { (window.__mErrors = window.__mErrors || []).push(`boundary: ${error?.message} | ${String(info?.componentStack || "").split("\n").slice(1, 3).join(" ")}`); } catch (_) { /* ignore */ }
  }
  componentDidUpdate(prev) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="m-app min-h-screen bg-[#F3F6FB] p-6 pt-[calc(40px+env(safe-area-inset-top))] text-center">
        <div className="text-lg font-bold text-slate-900">Something went wrong on this screen</div>
        <div className="mt-3 text-[13px] text-rose-700 bg-rose-50 rounded-xl p-3 text-left break-words">{String(this.state.error?.message || this.state.error)}</div>
        <div className="mt-2 text-[11px] text-slate-400">Please send a screenshot of this to Admin.</div>
        <button onClick={() => window.location.reload()} className="mt-5 h-12 px-6 rounded-xl bg-[#0F5BD7] text-white font-semibold">Reload</button>
      </div>
    );
  }
}

