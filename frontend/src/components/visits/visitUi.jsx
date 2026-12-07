import { useEffect, useState } from "react";
import { Clock, MapPin, Navigation, Phone, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { getLeadFileThumbUrl } from "@/services/googleDriveService";
import { nameOf, addressOf, mapsLink, phoneOf, PURPOSE } from "@/services/visitService";

export const STAGES = {
  today:     { label: "Today",      chip: "bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:ring-blue-900", bar: "bg-blue-600" },
  upcoming:  { label: "Upcoming",   chip: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700", bar: "bg-slate-400" },
  report:    { label: "Report due", chip: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900", bar: "bg-amber-500" },
  done:      { label: "Done",       chip: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900", bar: "bg-emerald-500" },
  cancelled: { label: "Cancelled",  chip: "bg-rose-50 text-rose-700 ring-rose-200", bar: "bg-rose-300" },
};
export const STAGE_ORDER = ["today", "upcoming", "report", "done"];

export const when = (t) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const timeOnly = (t) => new Date(t).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

// Thumbnail for a Drive file (private) — Google Drive's own small image, through the BMS Drive function
// (~25 KB instead of the full photo). Cached for the session in googleDriveService.
export function useDriveThumb(bmsFileId, size = 400) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let alive = true;
    if (bmsFileId) getLeadFileThumbUrl(bmsFileId, size).then((u) => { if (alive && u) setUrl(u); });
    return () => { alive = false; };
  }, [bmsFileId, size]);
  return url;
}

export function DriveThumb({ fileId, alt = "", className, onClick }) {
  const url = useDriveThumb(fileId);
  return (
    <button type="button" onClick={onClick} className={cn("overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600", className)} aria-label={alt || "Open photo"}>
      {url ? <img src={url} alt={alt} className="h-full w-full object-cover" /> : <span className="block h-full w-full animate-pulse" />}
    </button>
  );
}

export function VisitCard({ v, stage, onOpen, action, compact }) {
  const s = STAGES[stage] || STAGES.upcoming;
  const map = mapsLink(v); const phone = phoneOf(v);
  return (
    <article className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" data-testid={`visit-card-${v.id}`}>
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1", s.bar)} />
      <button onClick={onOpen} className="block w-full text-left pl-5 pr-4 pt-4 pb-3 focus-visible:outline-none focus-visible:bg-slate-50 dark:focus-visible:bg-slate-800/50">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[13px] text-slate-500"><Clock className="h-3.5 w-3.5" /><span className="tabular-nums">{when(v.start_at)}</span>{v.is_unplanned && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">Unplanned</span>}</div>
            <h3 className="mt-1 font-semibold text-[15px] text-slate-900 dark:text-slate-100 truncate">{nameOf(v)}</h3>
            <div className="text-sm text-slate-500 truncate">{PURPOSE[v.meeting_type] || "Visit"}{v.project?.project_name ? ` · ${v.project.project_name}` : ""}</div>
          </div>
          <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", s.chip)}>{s.label}</span>
        </div>
        {!compact && addressOf(v) && <div className="mt-2 flex items-start gap-1.5 text-sm text-slate-600 dark:text-slate-300"><MapPin className="h-4 w-4 mt-0.5 shrink-0 text-slate-400" /><span className="line-clamp-2">{addressOf(v)}</span></div>}
        {!compact && v.owner?.full_name && <div className="mt-1 flex items-center gap-1.5 text-sm text-slate-500"><UserRound className="h-4 w-4 text-slate-400" />{v.owner.full_name}</div>}
      </button>
      <div className="flex items-center gap-2 border-t border-slate-100 dark:border-slate-800 pl-5 pr-3 py-2.5">
        {map && <a href={map} target="_blank" rel="noreferrer" className="h-9 w-9 grid place-items-center rounded-full bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300" aria-label="Directions in Google Maps"><Navigation className="h-4 w-4" /></a>}
        {phone && <a href={`tel:${phone}`} className="h-9 w-9 grid place-items-center rounded-full bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300" aria-label={`Call ${nameOf(v)}`}><Phone className="h-4 w-4" /></a>}
        <div className="flex-1" />
        {action}
      </div>
    </article>
  );
}
