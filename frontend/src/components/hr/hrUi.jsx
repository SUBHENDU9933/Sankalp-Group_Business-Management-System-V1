import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { selfieUrl } from "@/services/hrService";
import { cn } from "@/lib/utils";

export const STATUS = {
  present:    { label: "Present",    short: "P",  cell: "bg-emerald-500",  chip: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900" },
  late:       { label: "Late",       short: "L",  cell: "bg-amber-400",    chip: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900" },
  half_day:   { label: "Half day",   short: "H",  cell: "bg-sky-400",      chip: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900" },
  paid_leave: { label: "Paid leave", short: "PL", cell: "bg-violet-400",   chip: "bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-900" },
  leave:      { label: "Leave",      short: "LV", cell: "bg-violet-300",   chip: "bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-900" },
  absent:     { label: "Absent",     short: "A",  cell: "bg-rose-400",     chip: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900" },
  holiday:    { label: "Holiday",    short: "HD", cell: "bg-slate-300",    chip: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700" },
};
export const STATUS_ORDER = ["present", "late", "half_day", "paid_leave", "absent"];

export function StatusChip({ status, className }) {
  const s = STATUS[status] || { label: status, chip: "bg-slate-100 text-slate-600 ring-slate-200" };
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", s.chip, className)}>{s.label}</span>;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (m) => MONTHS[m - 1];

export function MonthPicker({ year, month, onChange, maxYear, maxMonth }) {
  const go = (d) => { let m = month + d, y = year; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } onChange(y, m); };
  const atMax = maxYear && (year > maxYear || (year === maxYear && month >= maxMonth));
  return (
    <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" data-testid="hr-month-picker">
      <button onClick={() => go(-1)} className="h-9 w-9 grid place-items-center text-slate-500 hover:text-slate-900 dark:hover:text-slate-100" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></button>
      <div className="min-w-[132px] text-center text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{monthName(month)} {year}</div>
      <button onClick={() => go(1)} disabled={atMax} className="h-9 w-9 grid place-items-center text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30" aria-label="Next month"><ChevronRight className="h-4 w-4" /></button>
    </div>
  );
}

export function Panel({ title, action, children, className, bodyClass }) {
  return (
    <section className={cn("rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900", className)}>
      {(title || action) && <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
        <h2 className="font-display text-[15px] font-semibold text-slate-900 dark:text-slate-100">{title}</h2>{action}
      </div>}
      <div className={cn("p-5", bodyClass)}>{children}</div>
    </section>
  );
}

export function Figure({ label, value, sub, tone }) {
  return (
    <div>
      <div className="text-[13px] text-slate-500 dark:text-slate-400">{label}</div>
      <div className={cn("mt-1 font-display text-2xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-slate-100", tone)}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-400">{sub}</div>}
    </div>
  );
}

export const Loading = ({ label = "Loading…" }) => <div className="flex items-center gap-2 py-10 justify-center text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" />{label}</div>;
export const Empty = ({ children }) => <div className="py-10 text-center text-sm text-slate-500">{children}</div>;

// Selfie link for an attendance row (signed link for new phone check-ins, public link for old HRMS ones).
export function useSelfie(row) {
  const [url, setUrl] = useState(null);
  const key = row ? `${row.id}|${row.selfie_drive_file_id || ""}|${row.selfie_fallback_path || ""}|${row.legacy_selfie_url || ""}` : "";
  useEffect(() => { let alive = true; setUrl(null); if (row) selfieUrl(row).then((u) => alive && setUrl(u)).catch(() => {}); return () => { alive = false; }; }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return url;
}
